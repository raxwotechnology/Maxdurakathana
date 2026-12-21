const express = require('express');
const { protect, authorize } = require('../middleware/authMiddleware');
const c = require('../controllers/balanceController');

const router = express.Router();
// Store scoping and per-action role checks happen in the controller/service.
router.use(protect, authorize('cashier', 'manager', 'admin'));

router.get('/stores', c.getStores);
router.get('/', c.getBalance);
router.get('/transactions', c.getTransactions);
router.post('/reconcile', c.postReconcile);
router.post('/finalize', c.postFinalize);
router.post('/correct', c.postCorrect);

module.exports = router;
