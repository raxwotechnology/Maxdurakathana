const express = require('express');
const router = express.Router();
const { getSalesPredictions } = require('../controllers/predictionController');
const { getAIInsights } = require('../controllers/aiInsightsController');
const { protect, authorize, requirePremium } = require('../middleware/authMiddleware');

router.use(protect);

router.get('/sales', authorize('admin', 'manager'), requirePremium, getSalesPredictions);
router.get('/insights', authorize('admin', 'manager'), requirePremium, getAIInsights);

module.exports = router;
