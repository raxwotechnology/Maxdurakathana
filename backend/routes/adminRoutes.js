const express = require('express');
const router = express.Router();
const {
  getUsers,
  createUser,
  updateUser,
  updateUserRole,
  toggleUserStatus,
  deleteUser,
  getAllStores,
  getStoreSummaries,
  toggleStore,
  getAllOrders,
  getAllProducts,
  approveOrder,
  cancelOrder,
  deleteOrder,
  getStats,
  updateOrderAdmin,
} = require('../controllers/adminController');
const { listInvoices, recordPayment, invoicePdf } = require('../controllers/invoiceController');
const { protect, authorize, requirePermission } = require('../middleware/authMiddleware');

router.use(protect);
router.use(authorize('admin', 'manager', 'cashier'));

router.get('/stats', getStats); // General overview

// Employees / Users (requires 'employees' permission)
router.route('/users')
  .get(requirePermission('employees'), getUsers)
  .post(requirePermission('employees'), createUser);

router.route('/users/:id')
  .put(requirePermission('employees'), updateUser)
  .delete(requirePermission('employees'), deleteUser);

router.put('/users/:id/role', requirePermission('employees'), updateUserRole);
router.put('/users/:id/toggle-status', requirePermission('employees'), toggleUserStatus);

// Stores / Settings (requires 'settings' permission)
router.get('/stores/summaries', requirePermission('settings'), getStoreSummaries);
router.get('/stores', (req, res, next) => {
  if (['admin', 'manager', 'cashier'].includes(req.user.role)) return next();
  return requirePermission('settings')(req, res, next);
}, getAllStores);
router.put('/stores/:id/toggle', requirePermission('settings'), toggleStore);

// Orders / Sales (requires 'sales' permission)
router.get('/orders', requirePermission('sales'), getAllOrders);
router.put('/orders/:id', requirePermission('sales'), updateOrderAdmin);
router.put('/orders/:id/approve', requirePermission('sales'), approveOrder);
router.put('/orders/:id/cancel', requirePermission('sales'), cancelOrder);
router.delete('/orders/:id', requirePermission('sales'), deleteOrder);

// Billing (invoices)
router.get('/invoices', requirePermission('sales'), listInvoices);
router.get('/invoices/:id/pdf', requirePermission('sales'), invoicePdf);
router.post('/invoices/:id/payments', requirePermission('sales'), recordPayment);

// Products (requires 'products' or 'suppliers' permission for GRN)
router.get('/products', (req, res, next) => {
  if (['admin', 'manager', 'cashier'].includes(req.user.role) || req.user.email === 'admin@mobilehub.com' || req.user.isSuperAdmin) return next();
  if (req.user.permissions && (req.user.permissions.products || req.user.permissions.suppliers)) return next();
  res.status(403);
  return next(new Error('Access denied. You need products or suppliers permission.'));
}, getAllProducts);


module.exports = router;
