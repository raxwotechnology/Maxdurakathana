const mongoose = require('mongoose');

const marketingCampaignSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true },
  channel: {
    type: String,
    enum: ['facebook', 'instagram', 'tiktok', 'linkedin', 'youtube', 'google', 'email', 'sms', 'other'],
    default: 'facebook',
  },
  status: { type: String, enum: ['planned', 'active', 'completed', 'paused'], default: 'active' },
  startDate: { type: Date },
  endDate: { type: Date },
  spend: { type: Number, default: 0, min: 0 },
  impressions: { type: Number, default: 0, min: 0 },
  clicks: { type: Number, default: 0, min: 0 },
  leads: { type: Number, default: 0, min: 0 },
  conversions: { type: Number, default: 0, min: 0 },
  revenue: { type: Number, default: 0, min: 0 },
  notes: { type: String, default: '' },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
}, { timestamps: true });

module.exports = mongoose.model('MarketingCampaign', marketingCampaignSchema);
