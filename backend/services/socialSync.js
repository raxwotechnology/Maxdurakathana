// Pulls this month's numbers from each platform's official API into SocialMetric (source: 'api').
// Every metric is fetched on its own: a permission or deprecated metric only blanks that field.

const SocialMetric = require('../models/SocialMetric');
const SocialIntegration = require('../models/SocialIntegration');
const { encrypt, decrypt, preview } = require('../utils/secretBox');

const GRAPH = 'https://graph.facebook.com/v21.0';
const LINKEDIN_VERSION = process.env.LINKEDIN_API_VERSION || '202509';
const STALE_MS = 6 * 60 * 60 * 1000; // auto-refresh connected platforms every 6 hours

async function getJson(url, headers = {}) {
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(15000) });
  const data = await res.json().catch(() => ({}));
  const apiError = data.error && data.error.code !== 'ok' ? data.error : null; // TikTok sends error.code 'ok' on success
  if (!res.ok || apiError) throw new Error(apiError?.message || data.message || `HTTP ${res.status}`);
  return data;
}
const optional = (p) => p.catch(() => null);

const monthWindow = (now = new Date()) => {
  const start = new Date(now.getFullYear(), now.getMonth(), 1);
  return { start, since: Math.floor(start / 1000), until: Math.floor(now / 1000), period: `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, '0')}` };
};

// Sum of a daily insights series, or its total_value; tries metric names in order (Meta renames metrics)
async function graphInsight(id, names, token, { since, until }, extra = '') {
  for (const name of names) {
    const d = await optional(getJson(`${GRAPH}/${id}/insights?metric=${name}&period=day&since=${since}&until=${until}${extra}&access_token=${encodeURIComponent(token)}`));
    const row = d?.data?.[0];
    if (!row) continue;
    if (row.total_value) return Number(row.total_value.value) || 0;
    return (row.values || []).reduce((s, v) => s + (Number(v.value) || 0), 0);
  }
  return null;
}

const FETCHERS = {
  // Page access token (pages_read_engagement + read_insights)
  async facebook({ token, accountId }, win) {
    const page = await getJson(`${GRAPH}/${accountId || 'me'}?fields=id,name,followers_count,fan_count&access_token=${encodeURIComponent(token)}`);
    if (page.followers_count === undefined && page.fan_count === undefined) {
      throw new Error('This looks like a user token. Paste a Facebook PAGE access token (Graph API Explorer → select your Page).');
    }
    const [reach, impressions, engagements, posts] = await Promise.all([
      graphInsight(page.id, ['page_total_media_view_unique', 'page_impressions_unique'], token, win),
      graphInsight(page.id, ['page_media_view', 'page_impressions'], token, win),
      graphInsight(page.id, ['page_post_engagements'], token, win),
      optional(getJson(`${GRAPH}/${page.id}/posts?since=${win.since}&limit=100&fields=id&access_token=${encodeURIComponent(token)}`)).then((d) => (d ? d.data.length : null)),
    ]);
    return { accountId: page.id, accountName: page.name, metrics: { followers: page.followers_count ?? page.fan_count, reach, impressions, engagements, posts } };
  },

  // Page access token of the Facebook Page linked to an Instagram Business/Creator account
  async instagram({ token, accountId }, win) {
    let igId = accountId;
    if (!igId) {
      const page = await getJson(`${GRAPH}/me?fields=instagram_business_account&access_token=${encodeURIComponent(token)}`);
      igId = page.instagram_business_account?.id;
      if (!igId) throw new Error('No Instagram Business account is linked to this Facebook Page token.');
    }
    const ig = await getJson(`${GRAPH}/${igId}?fields=id,username,followers_count,media_count&access_token=${encodeURIComponent(token)}`);
    const [reach, impressions, engagements, posts] = await Promise.all([
      graphInsight(ig.id, ['reach'], token, win),
      graphInsight(ig.id, ['views'], token, win, '&metric_type=total_value'),
      graphInsight(ig.id, ['total_interactions'], token, win, '&metric_type=total_value'),
      optional(getJson(`${GRAPH}/${ig.id}/media?fields=timestamp&limit=100&access_token=${encodeURIComponent(token)}`))
        .then((d) => (d ? d.data.filter((m) => new Date(m.timestamp) >= win.start).length : null)),
    ]);
    return { accountId: ig.id, accountName: `@${ig.username}`, metrics: { followers: ig.followers_count, reach, impressions, engagements, posts } };
  },

  // API key (YouTube Data API v3) + channel ID
  async youtube({ token, accountId }) {
    if (!/^UC[\w-]{22}$/.test(accountId || '')) throw new Error('Enter your YouTube channel ID (starts with "UC", 24 characters).');
    const d = await getJson(`https://www.googleapis.com/youtube/v3/channels?part=statistics,snippet&id=${accountId}&key=${encodeURIComponent(token)}`);
    const ch = d.items?.[0];
    if (!ch) throw new Error('No YouTube channel found for that ID.');
    return {
      accountId,
      accountName: ch.snippet?.title || accountId,
      metrics: { followers: Number(ch.statistics.subscriberCount) || 0, impressions: Number(ch.statistics.viewCount) || 0, posts: Number(ch.statistics.videoCount) || 0 },
    };
  },

  // TikTok Display API user access token (scopes user.info.basic + user.info.stats)
  async tiktok({ token }) {
    const d = await getJson('https://open.tiktokapis.com/v2/user/info/?fields=open_id,display_name,follower_count,likes_count,video_count', { Authorization: `Bearer ${token}` });
    const u = d.data?.user || {};
    // likes_count is the account's all-time total likes
    return { accountId: u.open_id || '', accountName: u.display_name || 'TikTok account', metrics: { followers: u.follower_count, engagements: u.likes_count, posts: u.video_count } };
  },

  // LinkedIn access token with r_organization_social / rw_organization_admin + organization ID
  async linkedin({ token, accountId }) {
    if (!/^\d+$/.test(accountId || '')) throw new Error('Enter your LinkedIn organization ID (the number in your company admin URL).');
    const headers = { Authorization: `Bearer ${token}`, 'LinkedIn-Version': LINKEDIN_VERSION, 'X-Restli-Protocol-Version': '2.0.0' };
    const urn = encodeURIComponent(`urn:li:organization:${accountId}`);
    const size = await getJson(`https://api.linkedin.com/rest/networkSizes/${urn}?edgeType=COMPANY_FOLLOWED_BY_MEMBER`, headers);
    const [org, shares] = await Promise.all([
      optional(getJson(`https://api.linkedin.com/rest/organizations/${accountId}`, headers)),
      optional(getJson(`https://api.linkedin.com/rest/organizationalEntityShareStatistics?q=organizationalEntity&organizationalEntity=${urn}`, headers)),
    ]);
    const st = shares?.elements?.[0]?.totalShareStatistics || {};
    return {
      accountId,
      accountName: org?.localizedName || `Organization ${accountId}`,
      metrics: {
        followers: size.firstDegreeSize,
        reach: st.uniqueImpressionsCount ?? null,
        impressions: st.impressionCount ?? null,
        engagements: st.likeCount !== undefined ? (st.likeCount || 0) + (st.commentCount || 0) + (st.shareCount || 0) : null,
        clicks: st.clickCount ?? null,
      },
    };
  },
};

// Writes only the fields the API returned, so manual numbers for other fields survive
async function saveMonth(platform, metrics, period) {
  const set = { source: 'api' };
  Object.entries(metrics).forEach(([k, v]) => { if (v !== null && v !== undefined && Number.isFinite(Number(v))) set[k] = Math.max(0, Number(v)); });
  return SocialMetric.findOneAndUpdate({ platform, period }, { $set: set }, { new: true, upsert: true, setDefaultsOnInsert: true });
}

// Validate + save a new token (only stored if the first sync works)
async function connectPlatform(platform, { accessToken, accountId }, userId) {
  const fetcher = FETCHERS[platform];
  if (!fetcher) throw new Error('Unknown platform');
  const token = String(accessToken || '').trim();
  if (token.length < 10) throw new Error('Paste the full API key / access token');
  const win = monthWindow();
  const result = await fetcher({ token, accountId: String(accountId || '').trim() }, win);
  const metric = await saveMonth(platform, result.metrics, win.period);
  const integration = await SocialIntegration.findOneAndUpdate(
    { platform },
    { $set: {
      tokenEnc: encrypt(token), tokenPreview: preview(token), accountId: result.accountId, accountName: result.accountName,
      status: 'active', lastError: '', lastSyncedAt: new Date(), connectedBy: userId,
    } },
    { new: true, upsert: true },
  );
  return { integration, metric };
}

// Re-sync one stored integration; records the error on it instead of throwing
async function syncIntegration(integration) {
  const win = monthWindow();
  try {
    const result = await FETCHERS[integration.platform]({ token: decrypt(integration.tokenEnc), accountId: integration.accountId }, win);
    await saveMonth(integration.platform, result.metrics, win.period);
    Object.assign(integration, { status: 'active', lastError: '', lastSyncedAt: new Date(), accountName: result.accountName || integration.accountName });
  } catch (err) {
    Object.assign(integration, { status: 'error', lastError: err.message, lastSyncedAt: new Date() });
  }
  await integration.save();
  return integration;
}

async function syncAll() {
  const list = await SocialIntegration.find();
  return Promise.all(list.map(syncIntegration));
}

// Called on page load: refresh anything older than 6 hours in the background
async function refreshStale() {
  const list = await SocialIntegration.find({ $or: [{ lastSyncedAt: { $lt: new Date(Date.now() - STALE_MS) } }, { lastSyncedAt: null }] });
  list.forEach((i) => { syncIntegration(i).catch(() => {}); });
}

const publicIntegration = (i) => ({
  platform: i.platform,
  tokenPreview: i.tokenPreview,
  accountId: i.accountId,
  accountName: i.accountName,
  status: i.status,
  lastSyncedAt: i.lastSyncedAt,
  lastError: i.lastError,
});

module.exports = { connectPlatform, syncIntegration, syncAll, refreshStale, publicIntegration, FETCHERS, saveMonth, monthWindow };
