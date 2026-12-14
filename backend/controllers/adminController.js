const User = require('../models/User');
const Store = require('../models/Store');
const Order = require('../models/Order');
const Product = require('../models/Product');
const Account = require('../models/Account');
const { sendNotification } = require('../utils/notificationService');
const { syncInvoice } = require('../services/invoiceService');
const { hashPinFromRequest, logEvent } = require('../utils/posPin');

// @desc Get all users
// @route GET /api/admin/users
const getUsers = async (req, res, next) => {
  try {
    const { storeId } = req.query;
    const filter = {};
    if (storeId) filter.assignedStore = storeId;
    
    const users = await User.find(filter).select('-password').sort({ createdAt: -1 });
    res.json(users);
  } catch (error) { next(error); }
};

// @desc Update user role (legacy)
// @route PUT /api/admin/users/:id/role
const updateUserRole = async (req, res, next) => {
  try {
    const user = await User.findById(req.params.id);
    if (!user) { res.status(404); return next(new Error('User not found')); }
    user.role = req.body.role;
    await user.save();
    res.json({ _id: user._id, name: user.name, email: user.email, role: user.role });
  } catch (error) { next(error); }
};

// @desc Create new user (employee/admin)
// @route POST /api/admin/users
const createUser = async (req, res, next) => {
  try {
    const { name, email, password, phone, role, assignedStore, avatar, employeeInfo, permissions, addresses } = req.body;
    
    const userExists = await User.findOne({ email });
    if (userExists) { res.status(400); return next(new Error('User already exists')); }

    // Validate/hash the PIN before creating anything so a bad PIN never leaves a half-created user
    const hasPin = req.body.posPin !== undefined && req.body.posPin !== '';
    const posPinHash = hasPin ? await hashPinFromRequest(req.user, role, req.body) : undefined;

    const user = await User.create({
      name, email, password, phone, role, assignedStore, avatar, employeeInfo, permissions, addresses,
      ...(hasPin && { posPinHash, posPinSetAt: new Date() }),
    });
    if (hasPin) logEvent('pin_set', { actor: req.user._id, target: user._id, ip: req.ip });

    res.status(201).json(user);
  } catch (error) {
    if (error.status) { res.status(error.status); return next(new Error(error.message)); }
    next(error);
  }
};

// @desc Update user details (employee/admin)
// @route PUT /api/admin/users/:id
const updateUser = async (req, res, next) => {
  try {
    const user = await User.findById(req.params.id);
    if (!user) { res.status(404); return next(new Error('User not found')); }

    user.name = req.body.name || user.name;
    user.email = req.body.email || user.email;
    if (req.body.password) user.password = req.body.password;
    user.phone = req.body.phone !== undefined ? req.body.phone : user.phone;
    user.role = req.body.role || user.role;
    user.assignedStore = req.body.assignedStore || user.assignedStore;
    user.avatar = req.body.avatar !== undefined ? req.body.avatar : user.avatar;
    user.employeeInfo = req.body.employeeInfo || user.employeeInfo;
    user.permissions = req.body.permissions || user.permissions;
    user.agreements = req.body.agreements || user.agreements;

    // Blank PIN fields = keep current PIN. Checked against the final role of the target.
    const hasPin = req.body.posPin !== undefined && req.body.posPin !== '';
    if (hasPin) {
      user.posPinHash = await hashPinFromRequest(req.user, user.role, req.body);
      user.posPinSetAt = new Date();
      user.posPinFailedAttempts = 0;
      user.posPinLockedUntil = undefined;
    }

    const updatedUser = await user.save();
    if (hasPin) logEvent('pin_set', { actor: req.user._id, target: user._id, ip: req.ip });
    res.json(updatedUser);
  } catch (error) {
    if (error.status) { res.status(error.status); return next(new Error(error.message)); }
    next(error);
  }
};

// @desc Toggle user active status (activate/deactivate)
// @route PUT /api/admin/users/:id/toggle-status
const toggleUserStatus = async (req, res, next) => {
  try {
    const user = await User.findById(req.params.id);
    if (!user) { res.status(404); return next(new Error('User not found')); }

    // Prevent deactivating yourself
    if (user._id.toString() === req.user._id.toString()) {
      res.status(400);
      return next(new Error('You cannot deactivate your own account'));
    }

    user.isActive = !user.isActive;
    await user.save();

    // Notify user
    await sendNotification({
      userId: user._id,
      type: 'account_update',
      title: user.isActive ? 'Account Activated' : 'Account Deactivated',
      message: user.isActive
        ? 'Your account has been reactivated. You can now log in again.'
        : 'Your account has been deactivated by an administrator.',
    });

    res.json({
      _id: user._id,
      name: user.name,
      email: user.email,
      role: user.role,
      isActive: user.isActive,
      message: `User ${user.isActive ? 'activated' : 'deactivated'} successfully`,
    });
  } catch (error) { next(error); }
};

// @desc Delete user
// @route DELETE /api/admin/users/:id
const deleteUser = async (req, res, next) => {
  try {
    const user = await User.findById(req.params.id);
    if (!user) { res.status(404); return next(new Error('User not found')); }
    await user.deleteOne();
    res.json({ message: 'User removed' });
  } catch (error) { next(error); }
};

// @desc Get all stores (including inactive)
// @route GET /api/admin/stores
const getAllStores = async (req, res, next) => {
  try {
    const stores = await Store.find({}).populate('managerId', 'name email').sort({ createdAt: -1 });
    res.json(stores);
  } catch (error) { next(error); }
};

// @desc Get store summaries with stats
// @route GET /api/admin/stores/summaries
const getStoreSummaries = async (req, res, next) => {
  try {
    const stores = await Store.find({}).populate('managerId', 'name email').sort({ createdAt: -1 });
    
    const productStats = await Product.aggregate([
      {
        $group: {
          _id: '$storeId',
          totalProducts: { $sum: 1 },
          totalStock: { $sum: '$stock' },
          totalStockValue: { $sum: { $multiply: ['$stock', { $ifNull: ['$costPrice', 0] }] } }
        }
      }
    ]);

    const accountStats = await Account.aggregate([
      {
        $group: {
          _id: '$storeId',
          totalAssets: { $sum: '$balance' }
        }
      }
    ]);

    const statsByStore = {};
    stores.forEach(s => {
      statsByStore[s._id] = { totalProducts: 0, totalStock: 0, totalStockValue: 0, totalAssets: 0 };
    });

    productStats.forEach(stat => {
      if (statsByStore[stat._id]) {
        statsByStore[stat._id].totalProducts = stat.totalProducts;
        statsByStore[stat._id].totalStock = stat.totalStock;
        statsByStore[stat._id].totalStockValue = stat.totalStockValue || 0;
      }
    });

    accountStats.forEach(stat => {
      if (statsByStore[stat._id]) {
        statsByStore[stat._id].totalAssets = stat.totalAssets || 0;
      }
    });

    const summaries = stores.map(s => ({
      ...s.toObject(),
      ...statsByStore[s._id]
    }));

    res.json(summaries);
  } catch (error) { next(error); }
};

// @desc Toggle store active status
// @route PUT /api/admin/stores/:id/toggle
const toggleStore = async (req, res, next) => {
  try {
    const store = await Store.findById(req.params.id);
    if (!store) { res.status(404); return next(new Error('Store not found')); }
    store.isActive = !store.isActive;
    await store.save();
    res.json(store);
  } catch (error) { next(error); }
};

const getAllOrders = async (req, res, next) => {
  try {
    const { startDate, endDate, storeId, status, category, brand, cashierId, source } = req.query;
    const filter = {};
    // Default: all sources. Orders saved before 'source' existed are told apart by isPosOrder.
    if (source === 'WEB') filter.isPosOrder = { $ne: true };
    if (source === 'POS') filter.isPosOrder = true;
    if (storeId) filter.storeId = storeId;
    if (status) filter.orderStatus = status;
    if (cashierId) filter.cashierId = cashierId;
    if (startDate || endDate) {
      filter.createdAt = {};
      if (startDate) filter.createdAt.$gte = new Date(startDate);
      if (endDate) filter.createdAt.$lte = new Date(endDate);
    }

    // Combined category & brand filtering
    if (category || brand) {
      const Category = require('../models/Category');
      const Product = require('../models/Product');
      const productFilter = {};
      if (brand && brand !== 'all') productFilter.brand = brand;
      if (category && category !== 'all') {
        if (category === 'mobiles') {
          const categories = await Category.find({ name: /mobile|phone|tablet|smartphone/i });
          const catIds = categories.map(c => c._id);
          productFilter.$or = [
            { categoryId: { $in: catIds } },
            { ram: { $exists: true, $ne: '' } },
            { storage: { $exists: true, $ne: '' } }
          ];
        } else if (category === 'accessories') {
          const categories = await Category.find({ name: { $not: /mobile|phone|tablet|smartphone/i } });
          const catIds = categories.map(c => c._id);
          productFilter.categoryId = { $in: catIds };
          productFilter.ram = { $exists: false };
          productFilter.storage = { $exists: false };
        } else {
          productFilter.categoryId = category;
        }
      }

      const products = await Product.find(productFilter).select('_id');
      const matchingProductIds = products.map(p => p._id);
      filter['items.productId'] = { $in: matchingProductIds };
    }

    const orders = await Order.find(filter)
      .populate('userId', 'name email phone')
      .populate('storeId', 'name')
      .populate('deliveryGuyId', 'name email phone')
      .sort({ createdAt: -1 });
    res.json(orders);
  } catch (error) { next(error); }
};

// @desc Get all products for admin
// @route GET /api/admin/products
const getAllProducts = async (req, res, next) => {
  try {
    const { storeId } = req.query;
    const filter = {};
    if (storeId) filter.storeId = storeId;

    const products = await Product.find(filter)
      .populate('categoryId', 'name')
      .populate('storeId', 'name')
      .populate('supplierId', 'name')
      .sort({ createdAt: -1 });
    res.json(products);
  } catch (error) { next(error); }
};

// @desc Approve order
// @route PUT /api/admin/orders/:id/approve
const approveOrder = async (req, res, next) => {
  try {
    const order = await Order.findById(req.params.id);
    if (!order) { res.status(404); return next(new Error('Order not found')); }

    if (order.orderStatus !== 'pending') {
      res.status(400);
      return next(new Error(`Cannot approve order with status "${order.orderStatus}"`));
    }

    order.orderStatus = 'confirmed';
    order.statusHistory.push({ status: 'confirmed', changedBy: req.user._id });
    const updated = await order.save();

    // Notify customer (guests have no account)
    if (order.userId) await sendNotification({
      userId: order.userId,
      type: 'order_update',
      title: 'Order Confirmed',
      message: `Your order #${order._id.toString().slice(-8).toUpperCase()} has been approved and confirmed.`,
      link: '/orders',
    });

    res.json(updated);
  } catch (error) { next(error); }
};

// @desc Cancel order
// @route PUT /api/admin/orders/:id/cancel
const cancelOrder = async (req, res, next) => {
  try {
    const order = await Order.findById(req.params.id);
    if (!order) { res.status(404); return next(new Error('Order not found')); }

    if (['delivered', 'completed', 'cancelled'].includes(order.orderStatus)) {
      res.status(400);
      return next(new Error(`Cannot cancel order with status "${order.orderStatus}"`));
    }

    // Restore stock
    for (const item of order.items) {
      await Product.findByIdAndUpdate(item.productId, {
        $inc: { stock: item.quantity },
        ...(item.imei?.length ? { $addToSet: { imei: { $each: item.imei } } } : {}),
      });
    }

    order.orderStatus = 'cancelled';
    order.paymentStatus = order.paymentStatus === 'completed' ? 'refunded' : 'failed';
    order.statusHistory.push({ status: 'cancelled', changedBy: req.user._id });
    const updated = await order.save();
    await syncInvoice(updated);

    // Notify customer (guests have no account)
    if (order.userId) await sendNotification({
      userId: order.userId,
      type: 'order_update',
      title: 'Order Cancelled',
      message: `Your order #${order._id.toString().slice(-8).toUpperCase()} has been cancelled.${req.body.reason ? ' Reason: ' + req.body.reason : ''}`,
      link: '/orders',
    });

    res.json(updated);
  } catch (error) { next(error); }
};

// @desc Delete order
// @route DELETE /api/admin/orders/:id
const deleteOrder = async (req, res, next) => {
  try {
    const order = await Order.findById(req.params.id);
    if (!order) { res.status(404); return next(new Error('Order not found')); }

    if (req.body?.restoreStock === true && order.orderStatus !== 'cancelled') {
      for (const item of order.items || []) {
        await Product.findByIdAndUpdate(item.productId, {
          $inc: { stock: Number(item.quantity || 0) },
          ...(item.imei?.length ? { $addToSet: { imei: { $each: item.imei } } } : {}),
        });
      }
    }

    await order.deleteOne();
    res.json({ message: 'Order deleted successfully' });
  } catch (error) { next(error); }
};

// @desc Get platform stats
// @route GET /api/admin/stats
const getStats = async (req, res, next) => {
  try {
    const { storeId, startDate, endDate } = req.query;
    const userFilter = storeId ? { assignedStore: storeId } : {};
    const productFilter = storeId ? { storeId } : {};
    const orderFilter = { ...(storeId ? { storeId } : {}), orderStatus: { $ne: 'cancelled' } };
    if (startDate || endDate) {
      orderFilter.createdAt = {};
      if (startDate) orderFilter.createdAt.$gte = new Date(startDate);
      if (endDate) orderFilter.createdAt.$lte = new Date(endDate);
    }
    const storeFilter = storeId ? { _id: storeId } : {};

    const [users, stores, products, orders] = await Promise.all([
      User.countDocuments(userFilter),
      Store.countDocuments(storeFilter),
      Product.countDocuments(productFilter),
      Order.find(orderFilter),
    ]);

    const totalRevenue = orders.reduce((sum, o) => sum + (o.totalAmount || 0), 0);
    const pendingOrders = orders.filter((o) => o.orderStatus === 'pending').length;
    const completedOrders = orders.filter((o) => ['delivered', 'completed'].includes(o.orderStatus)).length;
    const cancelledOrders = orders.filter((o) => o.orderStatus === 'cancelled').length;
    const activeUsers = await User.countDocuments({ ...userFilter, isActive: true });
    const deactivatedUsers = await User.countDocuments({ ...userFilter, isActive: false });

    res.json({
      users,
      activeUsers,
      deactivatedUsers,
      stores,
      products,
      totalOrders: orders.length,
      totalRevenue,
      pendingOrders,
      completedOrders,
      cancelledOrders,
    });
  } catch (error) { next(error); }
};

const updateOrderAdmin = async (req, res, next) => {
  try {
    const order = await Order.findById(req.params.id);
    if (!order) {
      res.status(404);
      return next(new Error('Order not found'));
    }
    const {
      invoiceNumber,
      customerName,
      customerPhone,
      orderStatus,
      paymentStatus,
      paymentMethod,
      amountPaid,
      items,
      notes
    } = req.body;

    if (invoiceNumber !== undefined) order.invoiceNumber = invoiceNumber;
    if (customerName !== undefined) order.customerName = customerName;
    if (customerPhone !== undefined) order.customerPhone = customerPhone;
    if (orderStatus !== undefined) order.orderStatus = orderStatus;
    if (paymentStatus !== undefined) order.paymentStatus = paymentStatus;
    if (paymentMethod !== undefined) order.paymentMethod = paymentMethod;
    if (amountPaid !== undefined) {
      order.amountPaid = Number(amountPaid);
      // keep the credit balance shown on invoices/reports in step with what was paid
      if (order.isCredit) order.creditBalance = Math.max(0, Number(order.totalAmount || 0) - order.amountPaid);
    }
    if (items !== undefined && Array.isArray(items)) order.items = items;
    if (notes !== undefined) order.notes = notes;

    const saved = await order.save();
    res.json(saved);
  } catch (error) {
    next(error);
  }
};

module.exports = {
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
};
