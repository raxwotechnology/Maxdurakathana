import { create } from 'zustand';

const usePosStore = create((set, get) => ({
  cart: [],
  discount: 0,
  discountType: 'percentage', // 'percentage' or 'fixed'
  paymentMethod: 'cash',
  tenderedAmount: '',
  taxRate: 0, // 0% default, can be updated from settings
  coupon: null, // { code, value, type, description }
  customerName: '',
  customerPhone: '',
  customerNic: '',
  customerAddress: '',
  sendReceiptEmail: false,
  receiptEmail: '',
  sendWhatsappReceipt: false,
  sendSmsReceipt: false,
  printReceipt: true,
  loyaltyPointsToRedeem: 0,
  loyaltyDiscount: 0,
  accountId: '',
  chequeDetails: { number: '', bank: '', dueDate: '' },
  hirePurchaseData: null, // { customer: { nic, ... }, downPayment, ... }



  addItem: (product, initialImei = null) => {
    const { cart } = get();
    const existing = cart.find((item) => item.productId === product._id);

    if (existing) {
      if (existing.quantity >= product.stock) return;
      const updatedImeis = initialImei && !existing.imei?.includes(initialImei)
        ? [...(existing.imei || []), initialImei]
        : (existing.imei || []);

      set({
        cart: cart.map((item) =>
          item.productId === product._id
            ? { ...item, quantity: item.quantity + 1, imei: updatedImeis }
            : item
        ),
      });
    } else {
      if (product.stock <= 0) return;
      set({
        cart: [
          ...cart,
          {
            productId: product._id,
            name: product.name,
            image: product.images?.[0] || '',
            price: product.price,
            stock: product.stock,
            unit: product.unit,
            barcode: product.barcode || '',
            warranty: product.warranty || '',
            quantity: 1,
            imei: initialImei ? [initialImei] : [],
          },
        ],
      });
    }
  },

  removeItem: (productId) => {
    set({ cart: get().cart.filter((item) => item.productId !== productId) });
  },

  updateQuantity: (productId, quantity) => {
    if (quantity <= 0) {
      get().removeItem(productId);
      return;
    }
    set({
      cart: get().cart.map((item) => {
        if (item.productId !== productId) return item;
        const newQty = Math.min(quantity, item.stock);
        // A Rs discount is per unit: 300 off one item becomes 600 off two
        const discount = item.discountType === 'fixed' && item.discount > 0
          ? (item.discount / item.quantity) * newQty
          : item.discount;
        return { ...item, quantity: newQty, discount };
      }),
    });
  },

  setCartItemImeis: (productId, imeis) => {
    set({
      cart: get().cart.map((item) =>
        item.productId === productId ? { ...item, imei: imeis } : item
      ),
    });
  },

  setCartItemBarcode: (productId, barcode) => {
    set({
      cart: get().cart.map((item) =>
        item.productId === productId ? { ...item, barcode, verifiedBarcode: barcode } : item
      ),
    });
  },

  setDiscount: (value, type) => {
    set({ discount: value, discountType: type });
  },

  // Per-product discount (applies to the whole line: price x qty)
  setItemDiscount: (productId, value, type) => {
    set({
      cart: get().cart.map((item) =>
        item.productId === productId ? { ...item, discount: value, discountType: type } : item
      ),
    });
  },

  clearAllDiscounts: () => {
    set({
      discount: 0,
      discountType: 'percentage',
      cart: get().cart.map(({ discount, discountType, ...item }) => item),
    });
  },

  setCoupon: (coupon) => {
    set({ coupon });
  },

  clearCoupon: () => {
    set({ coupon: null });
  },

  setPaymentMethod: (method) => {
    set({ paymentMethod: method });
  },

  setTenderedAmount: (amount) => {
    set({ tenderedAmount: amount });
  },

  setTaxRate: (rate) => {
    set({ taxRate: rate });
  },

  setCustomerInfo: (name, phone, nic = '', address = '') => {
    const { hirePurchaseData } = get();
    const updates = { customerName: name, customerPhone: phone, customerNic: nic, customerAddress: address };
    if (hirePurchaseData) {
      updates.hirePurchaseData = {
        ...hirePurchaseData,
        customer: { ...hirePurchaseData.customer, name, phone, nic, address }
      };
    }
    set(updates);
  },

  setReceiptOptions: (opts) => {
    set({
      sendWhatsappReceipt: !!opts.sendWhatsappReceipt,
      sendSmsReceipt: !!opts.sendSmsReceipt,
      sendReceiptEmail: !!opts.sendReceiptEmail,
      receiptEmail: opts.receiptEmail !== undefined ? opts.receiptEmail : get().receiptEmail,
      printReceipt: opts.printReceipt !== false,
    });
  },

  setLoyaltyRedemption: (points, discount) => {
    set({ loyaltyPointsToRedeem: points || 0, loyaltyDiscount: discount || 0 });
  },

  clearLoyaltyRedemption: () => {
    set({ loyaltyPointsToRedeem: 0, loyaltyDiscount: 0 });
  },

  setAccountId: (id) => {
    set({ accountId: id });
  },

  setHirePurchaseData: (data) => {
    set({ hirePurchaseData: data });
  },

  setChequeDetails: (details) => {

    set({ chequeDetails: { ...get().chequeDetails, ...details } });
  },


  clearCart: () => {
    set({
      cart: [],
      discount: 0,
      discountType: 'percentage',
      paymentMethod: 'cash',
      tenderedAmount: '',
      coupon: null,
      customerName: '',
      customerPhone: '',
      customerNic: '',
      customerAddress: '',
      sendReceiptEmail: false,
      receiptEmail: '',
      sendWhatsappReceipt: false,
      sendSmsReceipt: false,
      printReceipt: true,
      loyaltyPointsToRedeem: 0,
      loyaltyDiscount: 0,
      accountId: '',
      chequeDetails: { number: '', bank: '', dueDate: '' },
      hirePurchaseData: null,
    });


  },

  // Computed values
  getSubtotal: () => {
    return get().cart.reduce((sum, item) => sum + item.price * item.quantity, 0);
  },

  // Rs discount on one cart line
  getItemDiscount: (item) => {
    const lineTotal = item.price * item.quantity;
    if (!item.discount || item.discount <= 0) return 0;
    return item.discountType === 'percentage'
      ? (lineTotal * item.discount) / 100
      : Math.min(item.discount, lineTotal);
  },

  // Bill-level discount (trade-in / F6 modal) — kept alongside the per-product ones
  getBillDiscountAmount: () => {
    const subtotal = get().getSubtotal();
    const { discount, discountType } = get();
    if (!discount || discount <= 0) return 0;
    if (discountType === 'percentage') {
      return (subtotal * discount) / 100;
    }
    return Math.min(discount, subtotal);
  },

  getDiscountAmount: () => {
    const items = get().cart.reduce((sum, item) => sum + get().getItemDiscount(item), 0);
    return items + get().getBillDiscountAmount();
  },

  getCouponDiscount: () => {
    const subtotal = get().getSubtotal();
    const { coupon } = get();
    if (!coupon) return 0;
    if (coupon.type === 'percentage') {
      const raw = (subtotal * coupon.value) / 100;
      return coupon.maxDiscount ? Math.min(raw, coupon.maxDiscount) : raw;
    }
    return Math.min(coupon.value, subtotal);
  },

  getTotalDiscount: () => {
    return get().getDiscountAmount() + get().getCouponDiscount() + (get().loyaltyDiscount || 0);
  },

  getTax: () => {
    const subtotal = get().getSubtotal();
    const totalDiscount = get().getTotalDiscount();
    const { taxRate } = get();
    return parseFloat(((subtotal - totalDiscount) * taxRate).toFixed(2));
  },

  getGrandTotal: () => {
    const subtotal = get().getSubtotal();
    const totalDiscount = get().getTotalDiscount();
    const tax = get().getTax();
    return parseFloat(Math.max(0, subtotal - totalDiscount + tax).toFixed(2));
  },

  getTotal: () => {
    return get().getGrandTotal();
  },

  getChange: () => {
    const { tenderedAmount } = get();
    const total = get().getGrandTotal();
    const tendered = parseFloat(tenderedAmount);
    if (isNaN(tendered) || tendered < total) return 0;
    return parseFloat((tendered - total).toFixed(2));
  },
}));

export default usePosStore;
