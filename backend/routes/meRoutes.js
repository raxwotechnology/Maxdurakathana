const express = require('express');
const router = express.Router();
const { getCheckoutProfile, addAddress } = require('../controllers/checkoutController');
const { protect } = require('../middleware/authMiddleware');

router.use(protect);
router.get('/checkout-profile', getCheckoutProfile);
router.post('/addresses', addAddress);

module.exports = router;
