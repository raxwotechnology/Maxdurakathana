const mongoose = require('mongoose');

// One connected API account per platform. The token is encrypted (utils/secretBox) and never sent to the browser.
const socialIntegrationSchema = new mongoose.Schema({
  platform: { type: String, enum: ['facebook', 'instagram', 'tiktok', 'linkedin', 'youtube'], required: true, unique: true },
  tokenEnc: { type: String, required: true },
  tokenPreview: { type: String, default: '' },
  accountId: { type: String, default: '' }, // page / IG business / channel / organization id
  accountName: { type: String, default: '' },
  status: { type: String, enum: ['active', 'error'], default: 'active' },
  lastSyncedAt: { type: Date },
  lastError: { type: String, default: '' },
  connectedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
}, { timestamps: true });

module.exports = mongoose.model('SocialIntegration', socialIntegrationSchema);
