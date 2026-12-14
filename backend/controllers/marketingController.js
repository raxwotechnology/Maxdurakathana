const dns = require('dns').promises;
const net = require('net');
const SocialMetric = require('../models/SocialMetric');
const MarketingCampaign = require('../models/MarketingCampaign');
const SocialIntegration = require('../models/SocialIntegration');
const { connectPlatform, syncAll, refreshStale, publicIntegration } = require('../services/socialSync');
const { forecastSeries } = require('../utils/forecasting');

// ─── Website Analyzer ────────────────────────────────────────────────────────

// The analyzer fetches arbitrary URLs from the server, so internal addresses are refused.
const privateRanges = new net.BlockList();
[['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.168.0.0', 16], ['224.0.0.0', 4]].forEach(([ip, p]) => privateRanges.addSubnet(ip, p, 'ipv4'));
[['::', 128], ['::1', 128], ['fc00::', 7], ['fe80::', 10]].forEach(([ip, p]) => privateRanges.addSubnet(ip, p, 'ipv6'));

const isPublicAddress = (address, family) => {
  const mapped = address.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i);
  if (mapped) return !privateRanges.check(mapped[1], 'ipv4');
  return !privateRanges.check(address, family === 6 ? 'ipv6' : 'ipv4');
};

// ponytail: checks DNS before fetch, so a DNS-rebinding host could still slip through; pin the resolved IP with a custom agent if this ever runs with sensitive internal services.
const assertPublicUrl = async (url) => {
  if (!['http:', 'https:'].includes(url.protocol)) throw new Error('Only http and https URLs can be analyzed');
  const addresses = await dns.lookup(url.hostname, { all: true });
  if (!addresses.length || !addresses.every((a) => isPublicAddress(a.address, a.family))) {
    throw new Error('That address points to a private network and cannot be analyzed');
  }
};

const MAX_HTML_BYTES = 3 * 1024 * 1024;

const readCapped = async (res) => {
  const reader = res.body.getReader();
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > MAX_HTML_BYTES) { await reader.cancel(); break; }
    chunks.push(value);
  }
  return { html: Buffer.concat(chunks).toString('utf8'), size, truncated: size > MAX_HTML_BYTES };
};

// Follows up to 5 redirects, re-checking every hop against the private-network guard.
const fetchPage = async (startUrl) => {
  let url = startUrl;
  const started = Date.now();
  for (let hop = 0; hop < 6; hop++) {
    await assertPublicUrl(url);
    const res = await fetch(url, {
      redirect: 'manual',
      signal: AbortSignal.timeout(15000),
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; MobixaWebsiteAnalyzer/1.0)', Accept: 'text/html,*/*' },
    });
    const location = res.headers.get('location');
    if (res.status >= 300 && res.status < 400 && location) {
      url = new URL(location, url);
      continue;
    }
    const responseTime = Date.now() - started;
    const body = await readCapped(res);
    return { res, finalUrl: url, responseTime, redirects: hop, ...body };
  }
  throw new Error('Too many redirects');
};

const attrsOf = (tag) => {
  const attrs = {};
  for (const m of tag.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/g)) {
    attrs[m[1].toLowerCase()] = m[2] ?? m[3] ?? m[4] ?? '';
  }
  return attrs;
};
const tagsOf = (html, name) => [...html.matchAll(new RegExp(`<${name}\\b[^>]*>`, 'gi'))].map((m) => attrsOf(m[0]));
const textOf = (s) => s.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();

// @desc    Analyze a public website for SEO, performance, mobile and social-sharing basics
// @route   POST /api/marketing/website/analyze
const analyzeWebsite = async (req, res, next) => {
  try {
    let raw = String(req.body.url || '').trim();
    if (!raw) { res.status(400); throw new Error('Please enter a website URL'); }
    if (!/^[a-z][a-z\d+.-]*:\/\//i.test(raw)) raw = `https://${raw}`;
    let url;
    try { url = new URL(raw); } catch { res.status(400); throw new Error('That does not look like a valid URL'); }

    let page;
    try {
      page = await fetchPage(url);
    } catch (err) {
      res.status(422);
      throw new Error(err.name === 'TimeoutError' ? 'The website took longer than 15 seconds to respond' : `Could not reach the website: ${err.message}`);
    }

    const { html, finalUrl } = page;
    const head = html.match(/<head\b[^>]*>([\s\S]*?)<\/head>/i)?.[1] || html;
    const metas = tagsOf(head, 'meta');
    const meta = (key) => metas.find((m) => (m.name || m.property || '').toLowerCase() === key)?.content?.trim() || '';
    const links = tagsOf(head, 'link');
    const linkRel = (rel) => links.find((l) => (l.rel || '').toLowerCase().split(/\s+/).includes(rel));

    const title = textOf(html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1] || '');
    const description = meta('description');
    const h1s = [...html.matchAll(/<h1\b[^>]*>([\s\S]*?)<\/h1>/gi)].map((m) => textOf(m[1])).filter(Boolean);
    const h2Count = (html.match(/<h2\b/gi) || []).length;
    const images = tagsOf(html, 'img');
    const imagesMissingAlt = images.filter((i) => !('alt' in i)).length;
    const anchors = tagsOf(html, 'a').map((a) => a.href).filter((h) => h && !/^(#|javascript:|mailto:|tel:)/i.test(h));
    let internalLinks = 0;
    let externalLinks = 0;
    anchors.forEach((h) => {
      try { new URL(h, finalUrl).hostname === finalUrl.hostname ? internalLinks++ : externalLinks++; } catch { /* ignore malformed */ }
    });
    const bodyText = textOf((html.match(/<body\b[^>]*>([\s\S]*)<\/body>/i)?.[1] || html)
      .replace(/<(script|style|noscript)\b[\s\S]*?<\/\1>/gi, ' '));
    const wordCount = bodyText ? bodyText.split(' ').length : 0;
    const scripts = (html.match(/<script\b/gi) || []).length;
    const stylesheets = links.filter((l) => (l.rel || '').toLowerCase() === 'stylesheet').length;
    const lang = attrsOf(html.match(/<html\b[^>]*>/i)?.[0] || '').lang || '';
    const robots = meta('robots').toLowerCase();
    const socialProfiles = ['facebook.com', 'instagram.com', 'tiktok.com', 'linkedin.com', 'youtube.com', 'x.com', 'twitter.com']
      .filter((d) => anchors.some((h) => h.includes(d)));

    const checks = [
      { id: 'https', group: 'Security', label: 'Served over HTTPS', weight: 10, pass: finalUrl.protocol === 'https:', detail: finalUrl.protocol === 'https:' ? 'Secure connection' : 'Visitors see a "Not secure" warning' },
      { id: 'status', group: 'Performance', label: 'Page loads successfully', weight: 10, pass: page.res.ok, detail: `HTTP ${page.res.status}` },
      { id: 'speed', group: 'Performance', label: 'Fast server response (< 1.5s)', weight: 10, pass: page.responseTime < 1500, detail: `${page.responseTime} ms` },
      { id: 'size', group: 'Performance', label: 'HTML page size under 500 KB', weight: 5, pass: page.size < 500 * 1024, detail: `${Math.round(page.size / 1024)} KB` },
      { id: 'compression', group: 'Performance', label: 'Compression enabled (gzip/brotli)', weight: 5, pass: /gzip|br|deflate|zstd/i.test(page.res.headers.get('content-encoding') || ''), detail: page.res.headers.get('content-encoding') || 'None reported' },
      { id: 'title', group: 'SEO', label: 'Title tag 10–60 characters', weight: 10, pass: title.length >= 10 && title.length <= 60, detail: title ? `${title.length} chars: "${title}"` : 'Missing title tag' },
      { id: 'description', group: 'SEO', label: 'Meta description 50–160 characters', weight: 10, pass: description.length >= 50 && description.length <= 160, detail: description ? `${description.length} chars` : 'Missing meta description' },
      { id: 'h1', group: 'SEO', label: 'Exactly one H1 heading', weight: 8, pass: h1s.length === 1, detail: h1s.length ? `${h1s.length} found: "${h1s[0].slice(0, 80)}"` : 'No H1 found' },
      { id: 'canonical', group: 'SEO', label: 'Canonical URL set', weight: 4, pass: Boolean(linkRel('canonical')?.href), detail: linkRel('canonical')?.href || 'Missing' },
      { id: 'indexable', group: 'SEO', label: 'Indexable by search engines', weight: 8, pass: !robots.includes('noindex'), detail: robots || 'No robots restrictions' },
      { id: 'lang', group: 'SEO', label: 'Page language declared', weight: 3, pass: Boolean(lang), detail: lang || 'Missing <html lang>' },
      { id: 'content', group: 'SEO', label: 'At least 300 words of content', weight: 5, pass: wordCount >= 300, detail: `${wordCount} words` },
      { id: 'viewport', group: 'Mobile', label: 'Mobile viewport configured', weight: 10, pass: Boolean(meta('viewport')), detail: meta('viewport') || 'Missing — page will not scale on phones' },
      { id: 'alt', group: 'Accessibility', label: 'All images have alt text', weight: 5, pass: imagesMissingAlt === 0, detail: images.length ? `${images.length - imagesMissingAlt}/${images.length} images` : 'No images' },
      { id: 'favicon', group: 'Branding', label: 'Favicon present', weight: 2, pass: Boolean(linkRel('icon') || linkRel('shortcut')), detail: (linkRel('icon') || linkRel('shortcut'))?.href || 'Missing' },
      { id: 'og', group: 'Social', label: 'Open Graph title & image (link previews)', weight: 5, pass: Boolean(meta('og:title') && meta('og:image')), detail: meta('og:title') && meta('og:image') ? 'Ready for Facebook/WhatsApp/LinkedIn previews' : 'Shared links show no rich preview' },
    ];

    const total = checks.reduce((s, c) => s + c.weight, 0);
    const score = Math.round((checks.filter((c) => c.pass).reduce((s, c) => s + c.weight, 0) / total) * 100);

    res.json({
      url: finalUrl.href,
      analyzedAt: new Date(),
      score,
      checks,
      stats: {
        status: page.res.status,
        responseTime: page.responseTime,
        sizeKb: Math.round(page.size / 1024),
        truncated: page.truncated,
        redirects: page.redirects,
        server: page.res.headers.get('server') || '',
        title,
        description,
        h1Count: h1s.length,
        h2Count,
        wordCount,
        images: images.length,
        imagesMissingAlt,
        internalLinks,
        externalLinks,
        scripts,
        stylesheets,
        ogImage: meta('og:image'),
        socialProfiles,
      },
    });
  } catch (error) { next(error); }
};

// ─── Social Media Analytics ──────────────────────────────────────────────────

const SOCIAL_FIELDS = ['followers', 'reach', 'impressions', 'engagements', 'posts', 'clicks'];

// Next month's followers / engagements per platform from its monthly history
function socialForecasts(metrics) {
  const out = {};
  [...new Set(metrics.map((m) => m.platform))].forEach((platform) => {
    const rows = metrics.filter((m) => m.platform === platform);
    const f = (field) => forecastSeries(rows.map((r) => r[field] || 0), 1);
    const followers = f('followers');
    const engagements = f('engagements');
    const last = rows[rows.length - 1];
    out[platform] = {
      followers: Math.round(followers.values[0]),
      followersLow: Math.round(followers.lower[0]),
      followersHigh: Math.round(followers.upper[0]),
      engagements: Math.round(engagements.values[0]),
      growthPct: last?.followers > 0 ? Math.round(((followers.values[0] - last.followers) / last.followers) * 1000) / 10 : null,
      model: followers.model.name,
      accuracy: followers.model.accuracy,
      months: rows.length,
    };
  });
  return out;
}

// @route   GET /api/marketing/social
const getSocialMetrics = async (req, res, next) => {
  try {
    refreshStale().catch(() => {}); // connected platforms older than 6h update in the background
    const [metrics, integrations] = await Promise.all([
      SocialMetric.find().sort({ period: 1 }).lean(),
      SocialIntegration.find().lean(),
    ]);
    res.json({ metrics, integrations: integrations.map(publicIntegration), forecasts: socialForecasts(metrics) });
  } catch (error) { next(error); }
};

// @desc    Connect a platform with its API key / access token (validated by a live sync before saving)
// @route   PUT /api/marketing/social/integrations/:platform   body: { accessToken, accountId? }
const connectSocialIntegration = async (req, res, next) => {
  try {
    const { integration, metric } = await connectPlatform(req.params.platform, req.body, req.user._id);
    res.json({ integration: publicIntegration(integration), metric });
  } catch (error) {
    if (res.statusCode === 200) res.status(400);
    next(error);
  }
};

// @route   DELETE /api/marketing/social/integrations/:platform
const disconnectSocialIntegration = async (req, res, next) => {
  try {
    await SocialIntegration.deleteOne({ platform: req.params.platform });
    res.json({ message: 'Disconnected — synced numbers are kept' });
  } catch (error) { next(error); }
};

// @desc    Refresh every connected platform now
// @route   POST /api/marketing/social/sync
const syncSocialNow = async (req, res, next) => {
  try {
    const results = await syncAll();
    res.json({ integrations: results.map(publicIntegration) });
  } catch (error) { next(error); }
};

// @desc    Create or update one platform's numbers for one month
// @route   PUT /api/marketing/social
const upsertSocialMetric = async (req, res, next) => {
  try {
    const { platform, period } = req.body;
    const update = { source: 'manual', notes: String(req.body.notes || '') };
    SOCIAL_FIELDS.forEach((f) => { update[f] = Math.max(0, Number(req.body[f]) || 0); });
    const metric = await SocialMetric.findOneAndUpdate(
      { platform, period },
      { $set: update },
      { new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true },
    );
    res.json(metric);
  } catch (error) {
    if (error.name === 'ValidationError') res.status(400);
    next(error);
  }
};

// @route   DELETE /api/marketing/social/:id
const deleteSocialMetric = async (req, res, next) => {
  try {
    await SocialMetric.findByIdAndDelete(req.params.id);
    res.json({ message: 'Deleted' });
  } catch (error) { next(error); }
};

// ─── Marketing Campaigns ─────────────────────────────────────────────────────

const CAMPAIGN_FIELDS = ['name', 'channel', 'status', 'startDate', 'endDate', 'spend', 'impressions', 'clicks', 'leads', 'conversions', 'revenue', 'notes'];
// A cleared form field resets the value: dates to none, numbers to 0.
const blankValue = (f) => (f.endsWith('Date') ? null : ['name', 'channel', 'status', 'notes'].includes(f) ? '' : 0);
const pickCampaign = (body) => Object.fromEntries(CAMPAIGN_FIELDS.filter((f) => body[f] !== undefined).map((f) => [f, body[f] === '' ? blankValue(f) : body[f]]));

// @route   GET /api/marketing/campaigns
const getCampaigns = async (req, res, next) => {
  try {
    res.json(await MarketingCampaign.find().sort({ createdAt: -1 }).lean());
  } catch (error) { next(error); }
};

// @route   POST /api/marketing/campaigns
const createCampaign = async (req, res, next) => {
  try {
    const campaign = await MarketingCampaign.create({ ...pickCampaign(req.body), createdBy: req.user._id });
    res.status(201).json(campaign);
  } catch (error) {
    if (error.name === 'ValidationError') res.status(400);
    next(error);
  }
};

// @route   PUT /api/marketing/campaigns/:id
const updateCampaign = async (req, res, next) => {
  try {
    const campaign = await MarketingCampaign.findByIdAndUpdate(req.params.id, { $set: pickCampaign(req.body) }, { new: true, runValidators: true });
    if (!campaign) { res.status(404); throw new Error('Campaign not found'); }
    res.json(campaign);
  } catch (error) {
    if (error.name === 'ValidationError') res.status(400);
    next(error);
  }
};

// @route   DELETE /api/marketing/campaigns/:id
const deleteCampaign = async (req, res, next) => {
  try {
    await MarketingCampaign.findByIdAndDelete(req.params.id);
    res.json({ message: 'Deleted' });
  } catch (error) { next(error); }
};

module.exports = {
  analyzeWebsite,
  getSocialMetrics,
  upsertSocialMetric,
  deleteSocialMetric,
  connectSocialIntegration,
  disconnectSocialIntegration,
  syncSocialNow,
  getCampaigns,
  createCampaign,
  updateCampaign,
  deleteCampaign,
  isPublicAddress,
};
