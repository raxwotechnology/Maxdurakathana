const express = require('express');
const router = express.Router();
const { quote } = require('../controllers/checkoutController');
const { optionalProtect } = require('../middleware/authMiddleware');
const { promoLimiter } = require('../middleware/rateLimitMiddleware');

router.post('/quote', optionalProtect, promoLimiter, quote);

module.exports = router;
