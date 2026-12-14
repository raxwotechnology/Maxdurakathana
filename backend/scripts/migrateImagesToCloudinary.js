/*
 * Move stored images (base64 data URLs and local /uploads paths) to Cloudinary.
 *   node scripts/migrateImagesToCloudinary.js           (dry run, default)
 *   node scripts/migrateImagesToCloudinary.js --apply   (uploads + writes)
 * Safe to re-run: values already on https://res.cloudinary.com are skipped.
 */
const path = require('path');
const fs = require('fs');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const mongoose = require('mongoose');
const cloudinary = require('../utils/cloudinary');

const APPLY = process.argv.includes('--apply');
// [model file, fields]; array fields are handled per element
const TARGETS = [
  ['Product', ['images']],
  ['MasterProduct', ['images']],
  ['Category', ['image']],
  ['Store', ['bannerImage', 'logo']],
  ['User', ['avatar']],
  ['Review', ['images']],
];
const stats = { found: 0, uploaded: 0, skipped: 0, failed: 0 };

const isMigratable = (v) => typeof v === 'string' && (v.startsWith('data:image/') || v.startsWith('/uploads/'));

async function toCloudinary(v) {
  const buf = v.startsWith('data:')
    ? Buffer.from(v.split(',')[1], 'base64')
    : fs.readFileSync(path.join(__dirname, '..', v)); // throws if the file is gone
  return (await cloudinary.uploadBuffer(buf)).secure_url;
}

async function convert(v) {
  if (!isMigratable(v)) {
    if (v) stats.skipped++; // already Cloudinary / external URL
    return v;
  }
  stats.found++;
  if (!APPLY) return v;
  try {
    const url = await toCloudinary(v);
    stats.uploaded++;
    return url;
  } catch (e) {
    stats.failed++;
    console.warn('  failed:', e.message);
    return v;
  }
}

(async () => {
  if (APPLY && !cloudinary.enabled) throw new Error('Set CLOUDINARY_* env vars before using --apply');
  await mongoose.connect(process.env.MONGO_URI);
  for (const [name, fields] of TARGETS) {
    const Model = require(`../models/${name}`);
    const before = stats.found;
    const filter = { $or: fields.map((f) => ({ [f]: /^(data:image\/|\/uploads\/)/ })) };
    for await (const doc of Model.find(filter).lean()) {
      const $set = {};
      for (const f of fields) {
        if (Array.isArray(doc[f])) {
          const next = [];
          for (const v of doc[f]) next.push(await convert(v));
          if (next.some((v, i) => v !== doc[f][i])) $set[f] = next;
        } else if (doc[f]) {
          const next = await convert(doc[f]);
          if (next !== doc[f]) $set[f] = next;
        }
      }
      if (APPLY && Object.keys($set).length) await Model.updateOne({ _id: doc._id }, { $set });
    }
    console.log(`${name}: ${stats.found - before} image(s) ${APPLY ? 'processed' : 'to migrate'}`);
  }
  console.log(APPLY ? 'APPLIED' : 'DRY RUN (use --apply)', stats);
  await mongoose.disconnect();
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
