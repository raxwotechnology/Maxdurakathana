const express = require('express');
const router = express.Router();
const {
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
} = require('../controllers/marketingController');
const { protect, authorize, requirePremium } = require('../middleware/authMiddleware');

router.use(protect);
router.use(authorize('admin', 'manager'));
router.use(requirePremium);

router.post('/website/analyze', analyzeWebsite);

router.route('/social').get(getSocialMetrics).put(upsertSocialMetric);
router.post('/social/sync', syncSocialNow);
router.route('/social/integrations/:platform').put(authorize('admin'), connectSocialIntegration).delete(authorize('admin'), disconnectSocialIntegration);
router.delete('/social/:id', deleteSocialMetric);

router.route('/campaigns').get(getCampaigns).post(createCampaign);
router.route('/campaigns/:id').put(updateCampaign).delete(deleteCampaign);

module.exports = router;
