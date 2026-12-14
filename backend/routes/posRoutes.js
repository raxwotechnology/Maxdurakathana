const express = require('express');
const router = express.Router();
const {
  getSoldImeis,
  getPosProducts,
  getProductByBarcode,
  posCheckout,
  getPosOrders,
  getPosOrderById,
  getPosOrderByInvoice,
  getActiveSession,
  listSessions,
  saveDraftCount,
  startSession,
  endSession,
  getCashierSalesReport,
  getCreditOrders,
  getCustomerCreditSummary,
  getCustomerByPhone,
  settleCreditOrder,
  createQuotation,
  sendReceipt,
} = require('../controllers/posController');
const { protect, authorize } = require('../middleware/authMiddleware');

// POS routes: cashier, manager, admin, plus stock employee / delivery guy
router.use(protect, authorize('cashier', 'manager', 'admin', 'stockEmployee', 'deliveryGuy'));

router.get('/sold-imeis', getSoldImeis);
router.get('/products', getPosProducts);
router.get('/products/barcode/:code', getProductByBarcode);
router.post('/checkout', posCheckout);
router.get('/orders', getPosOrders);
router.get('/orders/invoice/:invoiceNumber', getPosOrderByInvoice);
router.get('/orders/:id', getPosOrderById);
router.post('/orders/:id/send-receipt', sendReceipt);
router.get('/session/active', getActiveSession);
router.get('/sessions', authorize('manager', 'admin'), listSessions);
router.put('/sessions/:id/draft-count', saveDraftCount);
router.post('/session/start', startSession);
router.post('/session/end', endSession);
router.post('/quotation', createQuotation);
router.get('/cashier-report', getCashierSalesReport);

router.get('/credit-orders', getCreditOrders);
router.get('/customer-credit/:phone', getCustomerCreditSummary);
router.get('/customer-lookup/:phone', getCustomerByPhone);
router.put('/credit-orders/:id/settle', settleCreditOrder);

module.exports = router;
