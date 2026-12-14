const mongoose = require('mongoose');

// One row per platform per month — entered manually or synced from a platform API.
const socialMetricSchema = new mongoose.Schema({
  platform: { type: String, enum: ['facebook', 'instagram', 'tiktok', 'linkedin', 'youtube'], required: true },
  period: { type: String, required: true, match: /^\d{4}-\d{2}$/ }, // YYYY-MM
  followers: { type: Number, default: 0, min: 0 },
  reach: { type: Number, default: 0, min: 0 },
  impressions: { type: Number, default: 0, min: 0 }, // YouTube sync stores total channel views here
  engagements: { type: Number, default: 0, min: 0 },
  posts: { type: Number, default: 0, min: 0 },
  clicks: { type: Number, default: 0, min: 0 },
  source: { type: String, enum: ['manual', 'api'], default: 'manual' },
  notes: { type: String, default: '' },
}, { timestamps: true });

socialMetricSchema.index({ platform: 1, period: 1 }, { unique: true });

module.exports = mongoose.model('SocialMetric', socialMetricSchema);
