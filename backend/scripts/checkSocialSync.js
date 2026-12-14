// Self-check for social API parsing (mocked responses). Run: node scripts/checkSocialSync.js
const assert = require('assert');
process.env.JWT_SECRET = process.env.JWT_SECRET || 'check-secret';
const { FETCHERS, monthWindow } = require('../services/socialSync');
const { encrypt, decrypt } = require('../utils/secretBox');

const reply = (routes) => async (url) => {
  const hit = Object.entries(routes).find(([k]) => url.includes(k));
  const body = hit ? hit[1] : { error: { message: 'not mocked' } };
  return { ok: !body.error || body.error.code === 'ok', status: body.error && body.error.code !== 'ok' ? 400 : 200, json: async () => body };
};
const win = monthWindow(new Date(2026, 9, 15));

(async () => {
  assert.strictEqual(decrypt(encrypt('token-123')), 'token-123');

  // Facebook: page fields + insights; a deprecated metric falls back to the older name
  global.fetch = reply({
    'fields=id,name,followers_count': { id: '99', name: 'Mobixa', followers_count: 21300 },
    'metric=page_total_media_view_unique': { error: { message: 'deprecated' } },
    'metric=page_impressions_unique': { data: [{ values: [{ value: 100 }, { value: 50 }] }] },
    'metric=page_media_view': { data: [{ values: [{ value: 400 }] }] },
    'metric=page_post_engagements': { data: [{ values: [{ value: 30 }, { value: 12 }] }] },
    '/posts?': { data: [{ id: 1 }, { id: 2 }] },
  });
  let r = await FETCHERS.facebook({ token: 'page-token' }, win);
  assert.deepStrictEqual(r.metrics, { followers: 21300, reach: 150, impressions: 400, engagements: 42, posts: 2 });
  assert.strictEqual(r.accountName, 'Mobixa');

  // A user token (no follower fields) is rejected with a clear hint
  global.fetch = reply({ 'fields=id,name,followers_count': { id: '1', name: 'Some Person' } });
  await assert.rejects(FETCHERS.facebook({ token: 'user-token' }, win), /PAGE access token/);

  // Instagram: found through the page token; total_value metrics
  global.fetch = reply({
    'fields=instagram_business_account': { instagram_business_account: { id: '177' } },
    'fields=id,username': { id: '177', username: 'mobixa.lk', followers_count: 5400, media_count: 80 },
    'metric=reach': { data: [{ values: [{ value: 900 }] }] },
    'metric=views': { data: [{ total_value: { value: 3000 } }] },
    'metric=total_interactions': { data: [{ total_value: { value: 210 } }] },
    '/media?': { data: [{ timestamp: '2026-10-02T10:00:00+0000' }, { timestamp: '2026-09-20T10:00:00+0000' }] },
  });
  r = await FETCHERS.instagram({ token: 'page-token' }, win);
  assert.deepStrictEqual(r.metrics, { followers: 5400, reach: 900, impressions: 3000, engagements: 210, posts: 1 });

  // TikTok reports success as error.code 'ok'
  global.fetch = reply({ 'open.tiktokapis.com': { data: { user: { open_id: 'x', display_name: 'Mobixa', follower_count: 30300, likes_count: 900000, video_count: 120 } }, error: { code: 'ok' } } });
  r = await FETCHERS.tiktok({ token: 't' }, win);
  assert.deepStrictEqual(r.metrics, { followers: 30300, engagements: 900000, posts: 120 });

  console.log('ok');
})().catch((e) => { console.error(e); process.exit(1); });
