import axios from 'axios';

const getBaseUrl = () => {
  // Browser: go through the same-origin /api rewrite (next.config.mjs / vercel.json) so the
  // httpOnly auth cookie is first-party; cross-site cookies get blocked and every call 401s.
  if (typeof window !== 'undefined') return '/api';
  const envUrl =
    (typeof process !== 'undefined' && process.env?.NEXT_PUBLIC_API_URL) ||
    (typeof process !== 'undefined' && process.env?.NEXT_PUBLIC_URL) ||
    '';
  const cleanUrl = envUrl.trim().replace(/\/$/, '');
  if (!cleanUrl) return '/api';
  return cleanUrl.endsWith('/api') ? cleanUrl : `${cleanUrl}/api`;
};

const API = axios.create({
  baseURL: getBaseUrl(),
  timeout: 90000, // 90s timeout
  withCredentials: true,
  headers: {
    'Content-Type': 'application/json',
  },
});

// Attach Bearer token from localStorage to support cross-origin and cookie-fallback environments
API.interceptors.request.use((config) => {
  if (typeof window === 'undefined') return config;
  try {
    const userInfo = localStorage.getItem('userInfo');
    let token = localStorage.getItem('token');
    if (userInfo) {
      const parsed = JSON.parse(userInfo);
      if (parsed?.token) {
        token = parsed.token;
      }
    }
    if (token && !config.headers.Authorization) {
      config.headers.Authorization = `Bearer ${token}`;
    }
  } catch (e) {
    console.warn('Corrupted auth data in localStorage, clearing...');
    localStorage.removeItem('userInfo');
    localStorage.removeItem('token');
  }
  return config;
});

// Response interceptor: auto-logout on 401 (expired/invalid token), except for login/credential check endpoints
API.interceptors.response.use(
  (response) => response,
  (error) => {
    if (typeof window !== 'undefined' && error.response?.status === 401) {
      const requestUrl = error.config?.url || '';
      const isAuthCheck = requestUrl.includes('/auth/login') ||
        requestUrl.includes('/auth/pos-login') ||
        requestUrl.includes('/auth/verify-password') ||
        requestUrl.includes('/auth/verify-admin-password') ||
        requestUrl.includes('/auth/register');

      const path = window.location.pathname;

      // Do NOT force logout or redirect if the 401 is simply an invalid password/PIN attempt
      if (!isAuthCheck && path !== '/login' && path !== '/cashier-login' && path !== '/register' && path !== '/pos') {
        localStorage.removeItem('userInfo');
        localStorage.removeItem('token');
        sessionStorage.clear();
        window.location.href = '/login';
      }
    }
    return Promise.reject(error);
  }
);

// Auth
export const loginUser = (data) => API.post('/auth/login', data);
export const logoutUser = () => API.post('/auth/logout');
export const registerUser = (data) => API.post('/auth/register', data);
export const requestRegistrationOtp = (data) => API.post('/auth/register/request-otp', data);
export const verifyRegistrationOtp = (data) => API.post('/auth/register/verify-otp', data);
export const getMe = () => API.get('/auth/me');
export const updateProfile = (data) => API.put('/auth/profile', data);
export const getCashiers = (params) => API.get('/auth/cashiers', { params });
export const posLogin = (data) => API.post('/auth/pos-login', data);
export const verifyPassword = (password) => API.post('/auth/verify-password', { password });
export const verifyAdminPassword = (password) => API.post('/auth/verify-admin-password', { password });
export const requestPasswordReset = (email) => API.post('/auth/forgot-password/request-otp', { email });
export const verifyResetOtp = (email, otp) => API.post('/auth/forgot-password/verify-otp', { email, otp });
export const resetPassword = (email, otp, newPassword) => API.post('/auth/forgot-password/reset', { email, otp, newPassword });

// Products
export const getProducts = (params) => API.get('/products', { params });
export const getProductById = (id) => API.get(`/products/${id}`);
export const searchProducts = (q) => API.get('/products/search', { params: { q } });
export const getFeaturedProducts = () => API.get('/products/featured');
export const getDeals = () => API.get('/products/deals');
export const getMyStoreProducts = () => API.get('/products/my-store');
export const createProduct = (data) => API.post('/products', data);
export const updateProduct = (id, data) => API.put(`/products/${id}`, data);
export const deleteProduct = (id) => API.delete(`/products/${id}`);
export const getPriceHistory = (id) => API.get(`/products/${id}/price-history`);
export const getNextSku = (categoryId) => API.get('/products/next-sku', { params: { categoryId } });

// Categories
export const getCategories = () => API.get('/categories');
export const createCategory = (data) => API.post('/categories', data);
export const updateCategory = (id, data) => API.put(`/categories/${id}`, data);
export const deleteCategory = (id) => API.delete(`/categories/${id}`);

// Stores
export const getStores = () => API.get('/stores');
export const getStoreById = (id) => API.get(`/stores/${id}`);
export const getMyStore = () => API.get('/stores/my');
export const createStore = (data) => API.post('/stores', data);
export const updateStore = (id, data) => API.put(`/stores/${id}`, data);
export const deleteStore = (id) => API.delete(`/stores/${id}`);

// Cart
export const getCart = () => API.get('/cart');
export const addToCart = (data) => API.post('/cart/add', data);
export const updateCartItem = (data) => API.put('/cart/update', data);
export const removeFromCart = (productId) => API.delete(`/cart/remove/${productId}`);
export const clearCart = () => API.delete('/cart/clear');

// Wishlist
export const getWishlist = () => API.get('/wishlist');
export const addToWishlist = (productId) => API.post(`/wishlist/${productId}`);
export const removeFromWishlist = (productId) => API.delete(`/wishlist/${productId}`);

// Reviews
export const getProductReviews = (productId) => API.get(`/reviews/product/${productId}`);
export const createReview = (productId, data) => API.post(`/reviews/product/${productId}`, data);
export const updateReview = (id, data) => API.put(`/reviews/${id}`, data);
export const deleteReview = (id) => API.delete(`/reviews/${id}`);

// Orders
export const createOrder = (data, idempotencyKey) =>
  API.post('/orders', data, idempotencyKey ? { headers: { 'Idempotency-Key': idempotencyKey } } : undefined);
export const getCheckoutQuote = (data) => API.post('/checkout/quote', data);
export const getCheckoutProfile = () => API.get('/me/checkout-profile');
export const addMyAddress = (data) => API.post('/me/addresses', data);
export const getPickupStores = () => API.get('/stores', { params: { pickup: true } });
export const getMyOrders = () => API.get('/orders/my');
export const getOrderById = (id, token) => API.get(`/orders/${id}`, token ? { params: { token } } : undefined);
export const getStoreOrders = () => API.get('/orders/store');
export const updateOrderStatus = (id, data) => API.put(`/orders/${id}/status`, data);
export const getPayHereHash = (orderId) => API.post(`/orders/${orderId}/payhere-hash`);
export const getPosPayHereHash = (data) => API.post('/orders/pos/payhere-hash', data);
export const checkWarrantyByImei = (imei) => API.get(`/orders/warranty-check/${encodeURIComponent(imei)}`);
export const requestOrderPaymentOtp = (orderId) => API.post(`/orders/${orderId}/payment-otp/request`);
export const verifyOrderPaymentOtp = (orderId, data) => API.post(`/orders/${orderId}/payment-otp/verify`, data);
export const cancelMyOrder = (orderId, data) => API.put(`/orders/${orderId}/cancel`, data);

// Admin
export const getAdminStats = (storeId, range = {}) => API.get('/admin/stats', { params: { storeId, ...range } });
export const getAdminUsers = (params) => API.get('/admin/users', { params });
export const createUser = (data) => API.post('/admin/users', data);
export const updateUser = (id, data) => API.put(`/admin/users/${id}`, data);
export const updateUserRole = (id, data) => API.put(`/admin/users/${id}/role`, data);
export const toggleUserStatus = (id) => API.put(`/admin/users/${id}/toggle-status`);
export const deleteUser = (id) => API.delete(`/admin/users/${id}`);
export const getAdminStores = () => API.get('/admin/stores');
export const getAdminStoreSummaries = () => API.get('/admin/stores/summaries');
export const toggleStoreStatus = (id) => API.put(`/admin/stores/${id}/toggle`);
export const getAdminOrders = (params) => API.get('/admin/orders', { params });
export const getKokoOrders = () => API.get('/orders/koko');
export const updateKokoSettlement = (orderId, data) => API.put(`/orders/${orderId}/koko/settlement`, data);
export const bulkKokoSettlement = (data) => API.put('/orders/koko/settlement/bulk', data);
export const getAdminInvoices = (params) => API.get('/admin/invoices', { params });
export const recordInvoicePayment = (id, data) => API.post(`/admin/invoices/${id}/payments`, data);
export const getInvoicePdf = (id) => API.get(`/admin/invoices/${id}/pdf`, { responseType: 'blob' });
export const getAdminProducts = (params) => API.get('/admin/products', { params });
export const approveOrder = (id) => API.put(`/admin/orders/${id}/approve`);
export const cancelOrder = (id, data) => API.put(`/admin/orders/${id}/cancel`, data);
export const updateOrderAdmin = (id, data) => API.put(`/admin/orders/${id}`, data);
export const deleteAdminOrder = (id, data) => API.delete(`/admin/orders/${id}`, { data });

// POS (Cashier)
export const getPosProducts = (params) => API.get('/pos/products', { params });
export const getProductByBarcode = (code) => API.get(`/pos/products/barcode/${code}`);
export const posCheckout = (data) => API.post('/pos/checkout', data);
export const getPosOrders = (params) => API.get('/pos/orders', { params });
export const getPosOrderById = (id) => API.get(`/pos/orders/${id}`);
export const getActivePosSession = () => API.get('/pos/session/active');
export const getPosSessions = (params) => API.get('/pos/sessions', { params });
export const savePosDraftCount = (id, data) => API.put(`/pos/sessions/${id}/draft-count`, data);
export const startPosSession =(data) => API.post('/pos/session/start', data);
export const endPosSession = (data) => API.post('/pos/session/end', data);
export const getCreditOrders = (params) => API.get('/pos/credit-orders', { params });
export const getCustomerCreditSummary = (phone) => API.get(`/pos/customer-credit/${phone}`);
export const getCustomerByPhone = (phone) => API.get(`/pos/customer-lookup/${phone}`);
export const settleCreditOrder = (id, data) => API.put(`/pos/credit-orders/${id}/settle`, data);
export const createQuotation = (data) => API.post('/pos/quotation', data);
export const getPosOrderByInvoice = (invoiceNumber) => API.get(`/pos/orders/invoice/${invoiceNumber}`);

// Notifications
export const getNotifications = (params) => API.get('/notifications', { params });
export const getUnreadCount = () => API.get('/notifications/unread-count');
export const markNotificationRead = (id) => API.put(`/notifications/${id}/read`);
export const markAllNotificationsRead = () => API.put('/notifications/read-all');

// Currency
export const getExchangeRate = () => API.get('/currency/rate');

// Loyalty
export const getMyLoyaltyPoints = () => API.get('/loyalty/points');
export const getLoyaltyHistory = () => API.get('/loyalty/history');
export const redeemPoints = (data) => API.post('/loyalty/redeem', data);
export const issueBonusPoints = (data) => API.post('/loyalty/bonus', data);
export const applyVoucher = (data) => API.post('/loyalty/voucher/apply', data);
export const applyPromoCode = (data) => API.post('/loyalty/promo/apply', data);
export const getAvailableVouchers = () => API.get('/loyalty/vouchers');
export const claimVoucher = (code) => API.post(`/loyalty/vouchers/${code}/claim`);

// Delivery
export const getDeliveryOrders = () => API.get('/delivery/orders');
export const updateDeliveryStatus = (id, data) => API.put(`/delivery/orders/${id}/status`, data);
export const getDeliveryHistory = () => API.get('/delivery/history');
export const getDeliveryEarnings = () => API.get('/delivery/earnings');
export const assignDeliveryGuy = (orderId, data) => API.post(`/delivery/assign/${orderId}`, data);
export const getAvailableDeliveryGuys = (params) => API.get('/delivery/available', { params });
export const markDeliveryPaymentSuccess = (id) => API.put(`/delivery/orders/${id}/payment-success`);

// HR
export const checkIn = (employeeId, notes) =>
  API.post('/hr/attendance/check-in', {
    ...(employeeId ? { employeeId } : {}),
    ...(notes ? { notes } : {}),
  });
export const checkOut = (employeeId, notes) =>
  API.post('/hr/attendance/check-out', {
    ...(employeeId ? { employeeId } : {}),
    ...(notes ? { notes } : {}),
  });
export const getMyAttendance = (params) => API.get('/hr/attendance', { params });
export const getAttendanceReport = (params) => API.get('/hr/attendance/report', { params });
export const getLateDeductions = (params) => API.get('/hr/attendance/late-deductions', { params });
export const requestLeave = (data) => API.post('/hr/leaves', data);
export const getMyLeaves = () => API.get('/hr/leaves');
export const approveLeave = (id) => API.put(`/hr/leaves/${id}/approve`);
export const rejectLeave = (id, data) => API.put(`/hr/leaves/${id}/reject`, data);
export const cancelLeaveDecision = (id, data) => API.put(`/hr/leaves/${id}/cancel`, data);
export const getAttendanceSummary = (employeeId, params) => API.get(`/hr/attendance-summary/${employeeId}`, { params });
export const getEmployees = (params) => API.get('/hr/employees', { params });
export const addEmployee = (data) => API.post('/hr/employees', data);
export const updateEmployee = (id, data) => API.put(`/hr/employees/${id}`, data);
export const deleteEmployee = (id) => API.delete(`/hr/employees/${id}`);
export const getStoreLeaves = (params) => API.get('/hr/leaves/store', { params });
export const adminMarkAttendance = (data) => API.post('/hr/attendance/mark', data);
export const adminCreateLeave = (data) => API.post('/hr/leaves/create-for-employee', data);

// HR Policies
export const getLeavePolicies = () => API.get('/hr/policies/leave');
export const createLeavePolicy = (data) => API.post('/hr/policies/leave', data);
export const updateLeavePolicy = (id, data) => API.put(`/hr/policies/leave/${id}`, data);
export const deleteLeavePolicy = (id) => API.delete(`/hr/policies/leave/${id}`);

export const getAttendancePolicies = () => API.get('/hr/policies/attendance');
export const createAttendancePolicy = (data) => API.post('/hr/policies/attendance', data);
export const updateAttendancePolicy = (id, data) => API.put(`/hr/policies/attendance/${id}`, data);
export const deleteAttendancePolicy = (id) => API.delete(`/hr/policies/attendance/${id}`);

export const assignPoliciesToEmployee = (data) => API.post('/hr/policies/assign', data);
export const assignPoliciesToAllEmployees = (data) => API.post('/hr/policies/assign-all', data);

// Trade-In & Refurbish
export const calculateTradeInValuation = (data) => API.post('/trade-in/calculate', data);
export const createTradeInRecord = (data) => API.post('/trade-in', data);
export const getTradeIns = () => API.get('/trade-in');
export const getPopularTradeInModels = () => API.get('/trade-in/models');
export const convertToRefurbishedStock = (id, data) => API.post(`/trade-in/${id}/add-to-inventory`, data);

// Breaks
export const startBreak = (data = {}) => API.post('/hr/breaks/start', data || {});
export const endBreak = (data = {}) => API.post('/hr/breaks/end', data || {});
export const getActiveBreak = () => API.get('/hr/breaks/active');
export const getBreakHistory = (params) => API.get('/hr/breaks', { params });

// Targets & Performance
export const createTarget = (data) => API.post('/hr/targets', data);
export const getTargets = (params) => API.get('/hr/targets', { params });
export const getMyTargets = () => API.get('/hr/targets/me');
export const updateTargetProgress = (id, data) => API.put(`/hr/targets/${id}/progress`, data);
export const payTargetBonus = (id) => API.put(`/hr/targets/${id}/pay-bonus`);
export const deleteTarget = (id) => API.delete(`/hr/targets/${id}`);
export const getEmployeePerformance = (employeeId) => API.get(`/hr/performance/${employeeId}`);

// Payroll
export const calculateSalary = (data) => API.post('/payroll/calculate', data);
export const processSalaryPayment = (data) => API.post('/payroll/pay', data);
export const getSalaryHistory = (employeeId) => API.get(`/payroll/history/${employeeId}`);
export const getPayrollReport = (params) => API.get('/payroll/report', { params });
export const downloadPaysheet = (id) => API.get(`/payroll/paysheet/${id}`, { responseType: 'blob' });
export const addPayrollAdjustment = (id, data) => API.post(`/payroll/${id}/adjustments`, data);
export const exportSalaryHistory = (employeeId, params) =>
  API.get(`/payroll/history/${employeeId}/export`, { params, responseType: 'blob' });

// Salary Advances
export const getSalaryAdvances = (params) => API.get('/payroll/advances', { params });
export const recordSalaryAdvance = (data) => API.post('/payroll/advances', data);
export const deleteSalaryAdvance = (id) => API.delete(`/payroll/advances/${id}`);

// Letters
export const getIssuedLetters = (params) => API.get('/letters', { params });
export const issueLetter = (data) => API.post('/letters', data);
export const deleteLetter = (id) => API.delete(`/letters/${id}`);

// Settings & Uploads
export const uploadImage = (formData) => API.post('/upload/image', formData, { headers: { 'Content-Type': 'multipart/form-data' } });
export const uploadDocument = (formData) => API.post('/upload/document', formData, { headers: { 'Content-Type': 'multipart/form-data' } });

export const getSettings = () => API.get('/settings');
export const updateSettings = (data) => API.put('/settings', data);
export const addHpProviderApi = (name) => API.post('/settings/hp-providers', { name });
export const uploadLogo = (formData) => API.post('/settings/logo', formData, { headers: { 'Content-Type': 'multipart/form-data' } });

// Expenses
export const getExpenses = (params) => API.get('/expenses', { params });
export const getExpenseSummary = (params) => API.get('/expenses/summary', { params });
export const createExpense = (data) => API.post('/expenses', data);
export const updateExpense = (id, data) => API.put(`/expenses/${id}`, data);
export const deleteExpense = (id) => API.delete(`/expenses/${id}`);

// Finance
export const getFinancialDashboard = (params) => API.get('/finance/dashboard', { params });
export const getBalanceReport = (params) => API.get('/finance/balance-report', { params });
export const getTransactions = (params) => API.get('/finance/transactions', { params });
export const createTransaction = (data) => API.post('/finance/transactions', data);
export const updateTransaction = (id, data) => API.put(`/finance/transactions/${id}`, data);
export const deleteTransaction = (id) => API.delete(`/finance/transactions/${id}`);
export const getCheques = (params) => API.get('/finance/cheques', { params });
export const updateChequeStatus = (id, data) => API.put(`/finance/cheques/${id}/status`, data);
export const getPettyCashLog = (params) => API.get('/finance/petty-cash', { params });
export const createPettyCashEntry = (data) => API.post('/finance/petty-cash', data);
export const getTaxPayments = (params) => API.get('/finance/tax-payments', { params });
export const createTaxPayment = (data) => API.post('/finance/tax-payments', data);
export const getProfitReport = (params) => API.get('/finance/profit-report', { params });

// Suppliers & Stock
export const getSuppliers = (params) => API.get('/suppliers', { params });
export const createSupplier = (data) => API.post('/suppliers', data);
export const updateSupplier = (id, data) => API.put(`/suppliers/${id}`, data);
export const deleteSupplier = (id) => API.delete(`/suppliers/${id}`);

export const getStockReceipts = (params) => API.get('/stock/receipts', { params });
export const createStockReceipt = (data) => API.post('/stock/receipts', data);
export const getReceiptByGRN = (grnNumber) => API.get(`/stock/receipts/grn/${encodeURIComponent(grnNumber)}`);
export const deleteStockReceipt = (id) => API.delete(`/stock/receipts/${id}`);
export const getNextGrn = () => API.get('/stock/next-grn');
export const searchGrnNumbers = (q) => API.get('/stock/grn-search', { params: { q } });
export const getSupplierReturns = (params) => API.get('/stock/supplier-returns', { params });
export const createSupplierReturn = (data) => API.post('/stock/supplier-returns', data);

export const getStockAdjustments = (params) => API.get('/stock/adjustments', { params });
export const createStockAdjustment = (data) => API.post('/stock/adjustments', data);

export const getStockTransfers = (params) => API.get('/stock/transfers', { params });
export const createStockTransfer = (data) => API.post('/stock/transfers', data);
export const updateStockTransferStatus = (id, data) => API.put(`/stock/transfers/${id}/status`, data);

// Customer Returns
export const createCustomerReturn = (data) => API.post('/returns/customer', data);
export const getCustomerReturns = (params) => API.get('/returns/customer', { params });
export const approveCustomerReturn = (id, data) => API.put(`/returns/customer/${id}/approve`, data);
export const rejectCustomerReturn = (id, data) => API.put(`/returns/customer/${id}/reject`, data);
export const getReturnOrder = (id) => API.get(`/returns/orders/${id}`);
export const managerApproveCustomerReturn = (id, data) => API.put(`/returns/customer/${id}/manager-approve`, data);
export const managerRejectCustomerReturn = (id, data) => API.put(`/returns/customer/${id}/manager-reject`, data);
export const deleteCustomerReturn = (id) => API.delete(`/returns/customer/${id}`);
export const exportCustomerReturnsReport = (params) =>
  API.get('/returns/customer/export', { params, responseType: 'blob' });

// Barcode
export const logBarcodeGeneration = (data) => API.post('/barcodes/generate', data);
export const getBarcodeLogs = (params) => API.get('/barcodes/logs', { params });

// Supplier Payments
export const getSupplierPaymentSummary = (params) => API.get('/supplier-payments/summary', { params });
export const getSupplierPayments = (params) => API.get('/supplier-payments/payments', { params });
export const getSupplierLedger = (supplierId, params) => API.get(`/supplier-payments/${supplierId}/ledger`, { params });
export const recordSupplierPayment = (supplierId, data) => API.post(`/supplier-payments/${supplierId}/pay`, data);
export const recordSupplierPurchase = (supplierId, data) => API.post(`/supplier-payments/${supplierId}/purchase`, data);
export const updateSupplierTransaction = (id, data) => API.put(`/supplier-payments/transaction/${id}`, data);
export const deleteSupplierTransaction = (id) => API.delete(`/supplier-payments/transaction/${id}`);
export const updateSupplierChequeStatus = (id, data) => API.put(`/supplier-payments/cheque-status/${id}`, data);

// Sales & Predictions
export const getCashierSalesReport = (params) => API.get('/pos/cashier-report', { params });
export const getSalesPredictions = (params) => API.get('/predictions/sales', { params });
export const getAIInsights = () => API.get('/predictions/insights');

// Marketing (premium): website analyzer, social media analytics, campaigns
export const analyzeWebsite = (url) => API.post('/marketing/website/analyze', { url });
export const getSocialMetrics = () => API.get('/marketing/social');
export const saveSocialMetric = (data) => API.put('/marketing/social', data);
export const deleteSocialMetric = (id) => API.delete(`/marketing/social/${id}`);
export const connectSocialApi = (platform, data) => API.put(`/marketing/social/integrations/${platform}`, data);
export const disconnectSocialApi = (platform) => API.delete(`/marketing/social/integrations/${platform}`);
export const syncSocialNow = () => API.post('/marketing/social/sync');
export const getCampaigns = () => API.get('/marketing/campaigns');
export const createCampaign = (data) => API.post('/marketing/campaigns', data);
export const updateCampaign = (id, data) => API.put(`/marketing/campaigns/${id}`, data);
export const deleteCampaign = (id) => API.delete(`/marketing/campaigns/${id}`);

// Promotions
export const getPromotions = (params) => API.get('/promotions', { params });
export const getActivePromotions = () => API.get('/promotions/active');
export const createPromotion = (data) => API.post('/promotions', data);
export const updatePromotion = (id, data) => API.put(`/promotions/${id}`, data);
export const togglePromotion = (id) => API.put(`/promotions/${id}/toggle`);
export const deletePromotion = (id) => API.delete(`/promotions/${id}`);

// Overtime
export const getOvertimeRecords = (params) => API.get('/overtime', { params });
export const getOvertimeSummary = (params) => API.get('/overtime/summary', { params });
export const createOvertimeRecord = (data) => API.post('/overtime', data);
export const markOvertimePaid = (id) => API.put(`/overtime/${id}/pay`);
export const rejectOvertimeRecord = (id) => API.put(`/overtime/${id}/reject`);
export const deleteOvertimeRecord = (id) => API.delete(`/overtime/${id}`);
export const getEmployeeOTReport = (employeeId, params) => API.get(`/overtime/employee/${employeeId}`, { params });
export const getMyOvertime = (params) => API.get('/overtime/my', { params });

// Cashier Cash Accountability
export const getCashierShortageSummary = (params) => API.get('/cashier-accountability/summary', { params });
export const getCashierShortageLedger = (params) => API.get('/cashier-accountability/shortages', { params });
export const reassignCashierShortage = (id, data) => API.put(`/cashier-accountability/shortages/${id}/reassign`, data);
export const getCashierRecoveries = (params) => API.get('/cashier-accountability/recoveries', { params });
export const recordCashierDeduction = (data) => API.post('/cashier-accountability/recoveries', data);
export const getAccountabilityCashiersList = (params) => API.get('/cashier-accountability/cashiers', { params });

// Accounts
export const getAccounts = (params) => API.get('/accounts', { params });
export const createAccount = (data) => API.post('/accounts', data);
export const updateAccount = (id, data) => API.put(`/accounts/${id}`, data);
export const deleteAccount = (id) => API.delete(`/accounts/${id}`);
export const getAccountTransactions = (id) => API.get(`/accounts/${id}/transactions`);

// Hire Purchase
export const getHPRecords = (params) => API.get('/hp', { params });
export const getNextHpCode = () => API.get('/hp/next-code');
export const getHPById = (id) => API.get(`/hp/${id}`);
export const recordHPPayment = (id, data) => API.post(`/hp/${id}/payments`, data);
export const getCustomerHistory = (phone) => API.get(`/hp/customer/${phone}/history`);
export const getAllCustomers = () => API.get('/hp/customers/all');
export const deleteHPRecord = (id) => API.delete(`/hp/${id}`);
export const updateHPRecord = (id, data) => API.put(`/hp/${id}`, data);

// Reloads & Stock API (existing)
export const createReload = (data) => API.post('/reloads', data);
export const getReloads = (params) => API.get('/reloads', { params });
export const settleCreditReload = (id, data) => API.put(`/reloads/${id}/settle`, data);
export const getReloadStocks = (params) => API.get('/reloads/stocks', { params });
export const clearReloadStocks = (params, password) => API.delete('/reloads/stocks', { params, data: { password } });
export const addReloadStock =(data) => API.post('/reloads/stocks/add', data);
export const closeReloadStock = (data) => API.post('/reloads/stocks/close', data);
export const adjustReloadStock = (data) => API.post('/reloads/stocks/adjust', data);
export const saveReloadDailySheet = (data) => API.post('/reloads/stocks/save-sheet', data);
export const addReloadSupplierPayment = (data) => API.post('/reloads/supplier-payment', data);
export const getReloadHistoryApi = (params) => API.get('/reloads/history', { params });


// Repairs
export const getRepairs = (params) => API.get('/repairs', { params });
export const getRepairById = (id) => API.get(`/repairs/${id}`);
export const createRepair = (data) => API.post('/repairs', data);
export const updateRepair = (id, data) => API.put(`/repairs/${id}`, data);
export const deliverRepair = (id, data) => API.put(`/repairs/${id}/deliver`, data);
export const deleteRepair = (id) => API.delete(`/repairs/${id}`);

// Send Receipt
export const sendInvoiceReceipt = (id, data) => API.post(`/pos/orders/${id}/send-receipt`, data);

export default API;

