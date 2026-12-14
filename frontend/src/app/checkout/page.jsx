"use client";

import React, { useState, useEffect, useMemo, useRef } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Truck,
  Store,
  CreditCard,
  Building2,
  Banknote,
  ShieldCheck,
  Lock,
  Package,
  ArrowRight,
  Tag,
  AlertCircle,
  MapPin,
  ChevronRight,
  Wallet,
} from "lucide-react";
import { toast } from "react-toastify";
import { useCart } from "@/context/CartContext";
import useAuthStore from "@/store/authStore";
import useCartStore from "@/store/cartStore";
import {
  getCheckoutProfile,
  getCheckoutQuote,
  getPickupStores,
  createOrder,
  addMyAddress,
  requestOrderPaymentOtp,
  verifyOrderPaymentOtp,
  getPayHereHash,
} from "@/services/api";
import { getImageUrl, handleImageError } from "@/utils/imageHelper";

const DISTRICTS = [
  "Ampara", "Anuradhapura", "Badulla", "Batticaloa", "Colombo", "Galle", "Gampaha", "Hambantota",
  "Jaffna", "Kalutara", "Kandy", "Kegalle", "Kilinochchi", "Kurunegala", "Mannar", "Matale",
  "Matara", "Monaragala", "Mullaitivu", "Nuwara Eliya", "Polonnaruwa", "Puttalam", "Ratnapura",
  "Trincomalee", "Vavuniya",
];

// Every field starts empty; placeholders are hints only (never values)
const EMPTY_FORM = {
  fullName: "", phone: "", email: "",
  line1: "", line2: "", city: "", district: "",
  notes: "",
};

const PAYMENT_OPTIONS = [
  { id: "payhere", label: "Credit / Debit Card", desc: "Visa, Mastercard via PayHere (sign in required)", icon: CreditCard, for: ["COURIER", "PICKUP"] },
  { id: "koko", label: "Buy Now Pay Later (Koko)", desc: "Split into 3 monthly payments", icon: Wallet, for: ["COURIER", "PICKUP"] },
  { id: "bank_transfer", label: "Direct Bank Transfer", desc: "Bank details are emailed after you place the order", icon: Building2, for: ["COURIER", "PICKUP"] },
  { id: "cod", label: "Cash on Delivery", desc: "Pay securely upon receiving your package", icon: Banknote, for: ["COURIER"] },
  { id: "pay_at_branch", label: "Pay at Branch", desc: "Pay when you collect your order", icon: Store, for: ["PICKUP"] },
];

// Koko / card surcharge rate for a method, from the server quote (Admin → Settings → Payments)
const methodRate = (quote, id) => (id === "koko" ? quote?.paymentRates?.koko : id === "payhere" ? quote?.paymentRates?.card : 0) || 0;
const priceForMethod = (quote, id) => {
  const base = Number(quote?.totalBeforeFee || 0);
  return Math.round((base + (base * methodRate(quote, id)) / 100) * 100) / 100;
};

const formatLKR = (n) =>
  Number(n || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// Same rules as the server (spec section 8); the server re-checks everything
const validate = (f, deliveryMethod, storeId, paymentMethod) => {
  const e = {};
  if (!/^[\p{L}\s.'-]{2,80}$/u.test(f.fullName.trim())) e.fullName = "Please enter your full name";
  if (!/^(?:\+94|0)7\d{8}$/.test(f.phone.replace(/[\s\-()]/g, ""))) e.phone = "Enter a valid mobile number (e.g. 0771234567)";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email.trim()) || f.email.length > 120) e.email = "Enter a valid email address";
  if (deliveryMethod === "COURIER") {
    if (f.line1.trim().length < 5) e.line1 = "Please enter your address";
    if (f.city.trim().length < 2) e.city = "Please enter your city";
    if (!DISTRICTS.includes(f.district)) e.district = "Please select your district";
  } else if (!storeId) {
    e.storeId = "Please select a pickup branch";
  }
  if (f.notes.length > 300) e.notes = "Maximum 300 characters";
  if (!paymentMethod) e.paymentMethod = "Please choose a payment method";
  return e;
};

const inputCls =
  "w-full px-4 py-2.5 rounded-xl border border-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500/30 text-xs sm:text-sm text-slate-900 bg-slate-50/50";

function Field({ id, label, error, children }) {
  return (
    <div>
      <label htmlFor={id} className="text-xs font-bold text-slate-700 block mb-1.5">
        {label}
      </label>
      {children}
      {error && (
        <p id={`${id}-err`} className="text-xs text-rose-600 mt-1">
          {error}
        </p>
      )}
    </div>
  );
}

const Skeleton = () => <div className="h-10 rounded-xl bg-slate-100 animate-pulse" />;

export default function CheckoutPage() {
  const router = useRouter();
  const { cartItems, clearCart } = useCart();
  const user = useAuthStore((s) => s.user);
  const isHydrated = useAuthStore((s) => s.isHydrated);
  const cartSynced = useCartStore((s) => s.synced);

  const [deliveryMethod, setDeliveryMethod] = useState("COURIER");
  const [form, setForm] = useState(EMPTY_FORM);
  const [errors, setErrors] = useState({});
  const [orderError, setOrderError] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("");

  // Prefill (logged-in users only, from their own profile)
  const [profileLoading, setProfileLoading] = useState(false);
  const [addresses, setAddresses] = useState([]);
  const [addressChoice, setAddressChoice] = useState("new");
  const [saveAddress, setSaveAddress] = useState(false);

  // Pickup
  const [stores, setStores] = useState([]);
  const [storeId, setStoreId] = useState("");

  // Server-calculated totals
  const [quote, setQuote] = useState(null);
  const [promoInput, setPromoInput] = useState("");
  const [promoCode, setPromoCode] = useState("");
  const [promoError, setPromoError] = useState("");

  const [placing, setPlacing] = useState(false);
  const idemKey = useRef(null);
  const ordered = useRef(false);

  // OTP + PayHere (existing gateway flow, unchanged)
  const [otp, setOtp] = useState({ open: false, orderId: "", code: "", busy: false, token: "" });

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  useEffect(() => {
    idemKey.current = crypto.randomUUID();
  }, []);

  // Empty cart -> back to the cart page
  useEffect(() => {
    if (!isHydrated || ordered.current) return;
    if (user && !cartSynced) return;
    if (cartItems.length === 0) router.replace("/cart");
  }, [isHydrated, user, cartSynced, cartItems.length, router]);

  // Load the signed-in customer's own details
  useEffect(() => {
    if (!isHydrated || !user) return;
    let cancelled = false;
    setProfileLoading(true);
    getCheckoutProfile()
      .then(({ data }) => {
        if (cancelled) return;
        const def = data.addresses?.[0];
        setAddresses(data.addresses || []);
        setForm((f) => ({
          ...f,
          fullName: f.fullName || data.fullName || "",
          phone: f.phone || data.phone || "",
          email: f.email || data.email || "",
          ...(def && !f.line1 ? { line1: def.line1, line2: def.line2, city: def.city, district: def.district } : {}),
        }));
        if (def) setAddressChoice(String(def.id));
      })
      .catch(() => {})
      .finally(() => !cancelled && setProfileLoading(false));
    return () => {
      cancelled = true;
    };
  }, [isHydrated, user?._id]);

  useEffect(() => {
    if (deliveryMethod !== "PICKUP" || stores.length) return;
    getPickupStores()
      .then(({ data }) => setStores(data || []))
      .catch(() => toast.error("Could not load pickup branches"));
  }, [deliveryMethod, stores.length]);

  const itemsKey = JSON.stringify(cartItems.map((i) => [i.id, i.quantity]));
  useEffect(() => {
    if (cartItems.length === 0) return;
    let cancelled = false;
    getCheckoutQuote({
      items: cartItems.map((i) => ({ productId: i.id, quantity: i.quantity })),
      deliveryMethod,
      promoCode: promoCode || undefined,
      paymentMethod: paymentMethod || undefined,
    })
      .then(({ data }) => {
        if (cancelled) return;
        setQuote(data);
        if (promoCode && data.promo && !data.promo.valid) {
          setPromoError(data.promo.reason || "Invalid code");
          setPromoCode("");
        }
      })
      .catch(() => !cancelled && setOrderError("Could not calculate your totals. Please try again."));
    return () => {
      cancelled = true;
    };
  }, [itemsKey, deliveryMethod, promoCode, paymentMethod]);

  const options = PAYMENT_OPTIONS.filter((o) => o.for.includes(deliveryMethod));
  useEffect(() => {
    if (paymentMethod && !options.some((o) => o.id === paymentMethod)) setPaymentMethod("");
  }, [deliveryMethod]);

  const selectedStore = useMemo(() => stores.find((s) => s._id === storeId), [stores, storeId]);
  const stockIssues = quote?.errors || [];

  const chooseAddress = (value) => {
    setAddressChoice(value);
    const a = addresses.find((x) => String(x.id) === value);
    setForm((f) => ({
      ...f,
      line1: a?.line1 || "", line2: a?.line2 || "", city: a?.city || "", district: a?.district || "",
    }));
  };

  const applyPromo = () => {
    setPromoError("");
    if (promoInput.trim()) setPromoCode(promoInput.trim().toUpperCase());
  };

  const startPayHere = (orderId, orderToken, payData) => {
    const FRONTEND = "https://smart.mobilehub.lk";
    const BACKEND = "https://mobilehub.mobilehub.lk";
    const go = () => {
      window.payhere.onCompleted = () => {
        clearCart();
        router.push(`/order-confirmation/${orderId}`);
      };
      window.payhere.onDismissed = () => toast.info("Payment cancelled");
      window.payhere.onError = (err) => toast.error("Payment error: " + err);
      window.payhere.startPayment({
        sandbox: payData.sandbox,
        merchant_id: payData.merchant_id,
        return_url: `${FRONTEND}/order-confirmation/${orderId}`,
        cancel_url: `${FRONTEND}/checkout`,
        notify_url: `${BACKEND}/api/orders/payhere-notify`,
        order_id: payData.order_id,
        items: quote?.lines?.map((l) => l.name).join(", ") || "Order",
        amount: payData.amount,
        currency: payData.currency,
        hash: payData.hash,
        first_name: form.fullName.split(" ")[0],
        last_name: form.fullName.split(" ").slice(1).join(" "),
        email: form.email,
        phone: form.phone,
        address: form.line1,
        city: form.city,
        country: "Sri Lanka",
      });
    };
    if (window.payhere) return go();
    const s = document.createElement("script");
    s.src = "https://www.payhere.lk/lib/payhere.js";
    s.onload = go;
    s.onerror = () => toast.error("Could not load the payment gateway");
    document.body.appendChild(s);
  };

  const verifyOtp = async () => {
    if (otp.code.trim().length !== 6) return toast.error("Enter the 6-digit OTP");
    setOtp((o) => ({ ...o, busy: true }));
    try {
      await verifyOrderPaymentOtp(otp.orderId, { otp: otp.code.trim() });
      const { data } = await getPayHereHash(otp.orderId);
      setOtp({ open: false, orderId: "", code: "", busy: false, token: "" });
      startPayHere(otp.orderId, otp.token, data);
    } catch (err) {
      toast.error(err.response?.data?.message || "OTP verification failed");
      setOtp((o) => ({ ...o, busy: false }));
    }
  };

  const handlePlaceOrder = async () => {
    setOrderError("");
    const e = validate(form, deliveryMethod, storeId, paymentMethod);
    setErrors(e);
    if (Object.keys(e).length) return;
    if (stockIssues.length) {
      setOrderError("Some items in your cart are unavailable. Please review your cart.");
      return;
    }

    setPlacing(true);
    try {
      const body = {
        deliveryMethod,
        contact: { fullName: form.fullName, phone: form.phone, email: form.email },
        notes: form.notes,
        paymentMethod,
        promoCode: promoCode || undefined,
        expectedTotal: quote?.total,
        items: cartItems.map((i) => ({ productId: i.id, quantity: i.quantity })),
        ...(deliveryMethod === "PICKUP"
          ? { storeId }
          : { shipping: { line1: form.line1, line2: form.line2, city: form.city, district: form.district } }),
      };
      const { data: order } = await createOrder(body, idemKey.current);
      ordered.current = true;

      if (user && saveAddress && addressChoice === "new" && deliveryMethod === "COURIER") {
        addMyAddress({ line1: form.line1, line2: form.line2, city: form.city, district: form.district }).catch(() => {});
      }

      const token = order.guestToken ? `?token=${order.guestToken}` : "";
      if (order.next === "PAYHERE") {
        await requestOrderPaymentOtp(order._id);
        toast.success("Payment OTP sent to your phone");
        setOtp({ open: true, orderId: order._id, code: "", busy: false, token });
      } else {
        clearCart();
        router.push(`/order-confirmation/${order._id}${token}`);
      }
    } catch (err) {
      const d = err.response?.data;
      if (err.response?.status === 422 && d?.fieldErrors) setErrors(d.fieldErrors);
      else if (d?.code === "PRICE_CHANGED" || d?.code === "PROMO_INVALID") {
        if (d.totals) setQuote(d.totals);
        setOrderError(`${d.message}. The total is now Rs ${formatLKR(d.totals?.total)} — please review and place your order again.`);
      } else setOrderError(d?.message || "We could not place your order. Please try again.");
    } finally {
      setPlacing(false);
    }
  };

  const lines = quote?.lines || [];
  const prefilling = profileLoading;

  return (
    <div className="min-h-screen bg-[#f8fafc] text-slate-900 pb-24">
      <div className="max-w-7xl mx-auto px-4 md:px-8 py-10">
        <div className="space-y-3 pb-6 border-b border-slate-200/80">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-400 overflow-x-auto pb-1">
            <Link href="/cart" className="hover:text-blue-600 transition-colors">Cart</Link>
            <ChevronRight className="w-3.5 h-3.5 text-slate-300" />
            <span className="text-blue-600 font-bold flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-blue-600" />
              Shipping & Details
            </span>
            <ChevronRight className="w-3.5 h-3.5 text-slate-300" />
            <span>Payment</span>
            <ChevronRight className="w-3.5 h-3.5 text-slate-300" />
            <span>Confirmation</span>
          </div>
          <h1 className="text-3xl sm:text-4xl font-bold text-slate-900 tracking-tight">Checkout</h1>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start mt-8">
          <div className="lg:col-span-7 space-y-6">
            {/* Delivery method */}
            <div className="bg-white border border-slate-200/90 rounded-[28px] p-2 sm:p-3 shadow-sm flex flex-col sm:flex-row gap-2">
              {[
                { id: "COURIER", label: "Islandwide Courier Delivery (1-3 Days)", icon: Truck },
                { id: "PICKUP", label: "Branch Pickup (Express Collection)", icon: Store },
              ].map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setDeliveryMethod(id)}
                  className={`flex-1 py-3 px-5 rounded-2xl text-xs sm:text-sm font-bold flex items-center justify-center gap-2.5 transition-all cursor-pointer ${
                    deliveryMethod === id
                      ? "bg-blue-600 text-white shadow-md shadow-blue-500/20"
                      : "bg-slate-50 text-slate-700 hover:bg-slate-100"
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  <span>{label}</span>
                </button>
              ))}
            </div>

            {/* Step 1 */}
            <div className="bg-white border border-slate-200/90 rounded-[28px] p-6 sm:p-8 shadow-sm space-y-5">
              <h3 className="text-base sm:text-lg font-bold text-slate-900 pb-3 border-b border-slate-100">
                {deliveryMethod === "COURIER" ? "Shipping & Contact Details" : "Pickup & Contact Details"}
              </h3>

              {user && addresses.length > 0 && deliveryMethod === "COURIER" && (
                <Field id="saved-address" label="Saved address">
                  <select
                    id="saved-address"
                    value={addressChoice}
                    onChange={(e) => chooseAddress(e.target.value)}
                    className={inputCls}
                  >
                    {addresses.map((a) => (
                      <option key={a.id} value={String(a.id)}>
                        {[a.label, a.line1, a.city].filter(Boolean).join(" — ")}
                      </option>
                    ))}
                    <option value="new">Use a new address</option>
                  </select>
                </Field>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Field id="fullName" label="Full Name *" error={errors.fullName}>
                  {prefilling ? <Skeleton /> : (
                    <input id="fullName" type="text" autoComplete="name" value={form.fullName} onChange={set("fullName")}
                      placeholder="e.g. Nimal Perera" aria-describedby="fullName-err" className={inputCls} />
                  )}
                </Field>
                <Field id="phone" label="Phone Number *" error={errors.phone}>
                  {prefilling ? <Skeleton /> : (
                    <input id="phone" type="tel" autoComplete="tel" value={form.phone} onChange={set("phone")}
                      placeholder="077 123 4567" aria-describedby="phone-err" className={inputCls} />
                  )}
                </Field>
              </div>
              <Field id="email" label="Email Address *" error={errors.email}>
                {prefilling ? <Skeleton /> : (
                  <input id="email" type="email" autoComplete="email" value={form.email} onChange={set("email")}
                    placeholder="you@example.com" aria-describedby="email-err" className={inputCls} />
                )}
              </Field>

              {deliveryMethod === "COURIER" ? (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <Field id="line1" label="Address Line 1 *" error={errors.line1}>
                      {prefilling ? <Skeleton /> : (
                        <input id="line1" type="text" autoComplete="address-line1" value={form.line1} onChange={set("line1")}
                          placeholder="Street address, house no." aria-describedby="line1-err" className={inputCls} />
                      )}
                    </Field>
                    <Field id="line2" label="Address Line 2 (Optional)" error={errors.line2}>
                      {prefilling ? <Skeleton /> : (
                        <input id="line2" type="text" autoComplete="address-line2" value={form.line2} onChange={set("line2")}
                          placeholder="Apartment, suite, unit" className={inputCls} />
                      )}
                    </Field>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <Field id="city" label="City / Town *" error={errors.city}>
                      {prefilling ? <Skeleton /> : (
                        <input id="city" type="text" autoComplete="address-level2" value={form.city} onChange={set("city")}
                          placeholder="e.g. Colombo" aria-describedby="city-err" className={inputCls} />
                      )}
                    </Field>
                    <Field id="district" label="District *" error={errors.district}>
                      {prefilling ? <Skeleton /> : (
                        <select id="district" value={form.district} onChange={set("district")}
                          aria-describedby="district-err" className={`${inputCls} cursor-pointer`}>
                          <option value="">Select district</option>
                          {DISTRICTS.map((d) => <option key={d} value={d}>{d}</option>)}
                        </select>
                      )}
                    </Field>
                  </div>
                  {user && addressChoice === "new" && (
                    <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                      <input type="checkbox" checked={saveAddress} onChange={(e) => setSaveAddress(e.target.checked)} />
                      Save this address for next time
                    </label>
                  )}
                </>
              ) : (
                <Field id="storeId" label="Select Branch for Express Pickup *" error={errors.storeId}>
                  <select id="storeId" value={storeId} onChange={(e) => setStoreId(e.target.value)}
                    aria-describedby="storeId-err" className={`${inputCls} cursor-pointer`}>
                    <option value="">Select branch</option>
                    {stores.map((s) => <option key={s._id} value={s._id}>{s.name}</option>)}
                  </select>
                  {selectedStore && (
                    <p className="text-xs text-slate-500 mt-2 flex items-start gap-1">
                      <MapPin className="w-3.5 h-3.5 text-blue-600 mt-0.5 flex-shrink-0" />
                      <span>
                        {[selectedStore.address, selectedStore.city].filter(Boolean).join(", ")}
                        {selectedStore.operatingHours?.open && (
                          <> · Open {selectedStore.operatingHours.open} – {selectedStore.operatingHours.close}</>
                        )}
                      </span>
                    </p>
                  )}
                </Field>
              )}

              {deliveryMethod === "COURIER" && (
                <Field id="notes" label="Delivery Instructions / Special Notes" error={errors.notes}>
                  <textarea id="notes" rows={2} value={form.notes} onChange={set("notes")}
                    placeholder="Gate code, landmark, or preferred delivery time..."
                    className={`${inputCls} resize-none`} />
                </Field>
              )}
            </div>

            {/* Step 2 */}
            <div className="bg-white border border-slate-200/90 rounded-[28px] p-6 sm:p-8 shadow-sm space-y-4">
              <h3 className="text-base sm:text-lg font-bold text-slate-900 pb-3 border-b border-slate-100 flex items-center justify-between">
                <span>Select Payment Method</span>
                <span className="text-xs font-semibold text-emerald-700 bg-emerald-50 px-2.5 py-0.5 rounded-full flex items-center gap-1">
                  <Lock className="w-3 h-3" /> Encrypted SSL
                </span>
              </h3>
              <div role="radiogroup" aria-describedby="paymentMethod-err" className="space-y-3">
                {options.map(({ id, label, desc, icon: Icon }) => (
                  <label
                    key={id}
                    className={`border rounded-2xl p-4 transition-all cursor-pointer flex items-center justify-between ${
                      paymentMethod === id
                        ? "border-blue-600 bg-blue-50/30 ring-1 ring-blue-600/30"
                        : "border-slate-200 hover:border-slate-300 bg-white"
                    }`}
                  >
                    <span className="flex items-center gap-3">
                      <input type="radio" name="payment" value={id} checked={paymentMethod === id}
                        onChange={() => setPaymentMethod(id)} />
                      <span>
                        <span className="text-xs sm:text-sm font-bold text-slate-900 block">{label}</span>
                        <span className="text-xs text-slate-500">{desc}</span>
                        {id === "koko" && quote && (
                          <span className="text-xs font-bold text-pink-700 block mt-0.5">
                            3 × Rs {formatLKR(Math.ceil(priceForMethod(quote, "koko") / 3))} / month
                          </span>
                        )}
                      </span>
                    </span>
                    <span className="flex items-center gap-3 flex-shrink-0">
                      {quote && (
                        <span className="text-right">
                          <span className="text-xs sm:text-sm font-bold text-slate-900 block">Rs {formatLKR(priceForMethod(quote, id))}</span>
                          {methodRate(quote, id) > 0 && (
                            <span className="text-[0.7rem] font-bold text-amber-600 block">+{Math.round(methodRate(quote, id) * 100) / 100}% charge</span>
                          )}
                        </span>
                      )}
                      <Icon className="w-4 h-4 text-slate-400" />
                    </span>
                  </label>
                ))}
              </div>
              {errors.paymentMethod && (
                <p id="paymentMethod-err" className="text-xs text-rose-600">{errors.paymentMethod}</p>
              )}
            </div>
          </div>

          {/* Summary */}
          <div className="lg:col-span-5">
            <div className="bg-white border border-slate-200/90 rounded-[32px] p-6 sm:p-8 shadow-sm sticky top-24 space-y-6">
              <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                <h3 className="text-lg font-bold text-slate-900">Order Summary</h3>
                <span className="text-xs font-bold text-slate-600 bg-slate-100 px-2.5 py-0.5 rounded-full">
                  {lines.length} {lines.length === 1 ? "Item" : "Items"}
                </span>
              </div>

              <div className="space-y-3.5 max-h-72 overflow-y-auto pr-1">
                {!quote && <Skeleton />}
                {lines.map((l) => (
                  <div key={l.productId} className="flex items-center gap-3.5 p-3 rounded-2xl bg-slate-50/70 border border-slate-200/60">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={getImageUrl(l.image)} alt={l.name} onError={(e) => handleImageError(e, "Product")}
                      className="w-12 h-12 rounded-xl border border-slate-200 bg-white object-contain flex-shrink-0" />
                    <div className="flex-1 min-w-0">
                      <h4 className="text-xs font-bold text-slate-900 truncate">{l.name}</h4>
                      <div className="text-xs font-semibold text-slate-700 mt-0.5">Qty: {l.quantity}</div>
                    </div>
                    <div className="text-xs font-bold text-slate-900 text-right">Rs {formatLKR(l.lineTotal)}</div>
                  </div>
                ))}
              </div>

              {stockIssues.length > 0 && (
                <div className="flex items-start gap-2 text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-xl p-3">
                  <AlertCircle className="w-4 h-4 flex-shrink-0" />
                  <span>
                    {stockIssues.map((e) => e.name || "An item").join(", ")} is no longer available in the requested quantity.{" "}
                    <Link href="/cart" className="underline font-semibold">Review cart</Link>
                  </span>
                </div>
              )}

              {/* Promo */}
              <div>
                <label htmlFor="promo" className="text-xs font-bold text-slate-700 block mb-1.5">Have a Promo Code?</label>
                {promoCode ? (
                  <div className="flex items-center justify-between p-2.5 px-4 bg-emerald-50 border border-emerald-200 rounded-full text-xs font-bold text-emerald-700">
                    <span className="flex items-center gap-1.5"><Tag className="w-3.5 h-3.5" /> {promoCode}</span>
                    <button type="button" onClick={() => { setPromoCode(""); setPromoInput(""); }}
                      className="text-slate-500 hover:text-slate-700 text-xs cursor-pointer ml-2">Remove</button>
                  </div>
                ) : (
                  <div className="flex items-center gap-2">
                    <input id="promo" type="text" value={promoInput} onChange={(e) => setPromoInput(e.target.value)}
                      placeholder="Enter code"
                      className="flex-1 px-4 py-2 rounded-full border border-slate-200 text-xs uppercase placeholder:normal-case focus:outline-none focus:ring-2 focus:ring-blue-500/30" />
                    <button type="button" onClick={applyPromo}
                      className="bg-slate-900 hover:bg-black text-white text-xs font-bold px-5 py-2 rounded-full cursor-pointer">Apply</button>
                  </div>
                )}
                {promoError && <span className="text-xs text-rose-600 block mt-1">{promoError}</span>}
              </div>

              {/* Totals (all from the server) */}
              <div className="space-y-2.5 pt-4 border-t border-slate-100 text-xs text-slate-600">
                <div className="flex justify-between">
                  <span>Subtotal</span>
                  <span className="font-semibold text-slate-900">Rs {formatLKR(quote?.subtotal)}</span>
                </div>
                {quote?.discount > 0 && (
                  <div className="flex justify-between text-emerald-700 font-semibold">
                    <span>Discount ({promoCode})</span>
                    <span>- Rs {formatLKR(quote.discount)}</span>
                  </div>
                )}
                <div className="flex justify-between items-center">
                  <span>{deliveryMethod === "PICKUP" ? "Branch Pickup" : "Islandwide Shipping"}</span>
                  <span className="font-bold text-slate-900">
                    {quote ? (quote.shipping === 0 ? <span className="text-emerald-600 uppercase">Free</span> : `Rs ${formatLKR(quote.shipping)}`) : "—"}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span>Tax & Duty</span>
                  <span className="text-slate-500 font-medium">
                    {quote?.taxIncluded === false ? `Rs ${formatLKR(quote.tax)}` : "Included"}
                  </span>
                </div>
                {quote?.paymentFee > 0 && (
                  <div className="flex justify-between">
                    <span>{paymentMethod === "koko" ? "Koko" : "Card"} Charge ({Math.round(quote.paymentFeeRate * 100) / 100}%)</span>
                    <span className="font-bold text-slate-900">Rs {formatLKR(quote.paymentFee)}</span>
                  </div>
                )}
                <div className="flex justify-between items-baseline pt-3 border-t border-slate-100">
                  <span className="text-sm font-bold text-slate-900">Total Payable</span>
                  <span className="text-2xl font-bold text-slate-950">Rs {formatLKR(quote?.total)}</span>
                </div>
                {paymentMethod === "koko" && quote && (
                  <div className="rounded-xl bg-pink-50 border border-pink-100 p-3 text-xs text-pink-800">
                    <p className="font-bold m-0 mb-1">Koko: 3 monthly payments</p>
                    {[0, 1, 2].map((i) => {
                      const first = Math.ceil(quote.total / 3);
                      const amount = i < 2 ? first : Math.max(0, quote.total - first * 2);
                      return (
                        <div key={i} className="flex justify-between">
                          <span>{i === 0 ? "Today" : `In ${i * 30} days`}</span>
                          <span className="font-bold">Rs {formatLKR(amount)}</span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {orderError && (
                <div role="alert" className="flex items-start gap-2 text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-xl p-3">
                  <AlertCircle className="w-4 h-4 flex-shrink-0" />
                  <span>{orderError}</span>
                </div>
              )}

              <button
                type="button"
                disabled={placing || !quote || stockIssues.length > 0}
                onClick={handlePlaceOrder}
                className="w-full bg-[#1967d2] hover:bg-blue-700 disabled:opacity-60 disabled:cursor-not-allowed text-white font-bold py-4 rounded-full text-base shadow-lg shadow-blue-500/20 transition-all flex items-center justify-center gap-2 cursor-pointer"
              >
                {placing ? (
                  <>
                    <span className="w-4 h-4 border-2 border-white/40 border-t-white rounded-full animate-spin" />
                    <span>Securing Order...</span>
                  </>
                ) : (
                  <>
                    <span>Complete & Place Order</span>
                    <ArrowRight className="w-5 h-5" />
                  </>
                )}
              </button>

              <div className="pt-4 border-t border-slate-100 grid grid-cols-3 gap-2 text-center text-xs text-slate-500">
                <div className="flex flex-col items-center gap-1"><Lock className="w-3.5 h-3.5 text-blue-600" /><span>256-Bit SSL</span></div>
                <div className="flex flex-col items-center gap-1"><ShieldCheck className="w-3.5 h-3.5 text-emerald-600" /><span>1 Year Warranty</span></div>
                <div className="flex flex-col items-center gap-1"><Package className="w-3.5 h-3.5 text-indigo-600" /><span>Insured Courier</span></div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {otp.open && (
        <div className="fixed inset-0 bg-slate-900/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl p-6 w-full max-w-sm space-y-4">
            <h3 className="text-lg font-bold text-slate-900">Verify payment</h3>
            <p className="text-xs text-slate-500">Enter the 6-digit code sent to your phone.</p>
            <input aria-label="Payment OTP" inputMode="numeric" maxLength={6} value={otp.code}
              onChange={(e) => setOtp((o) => ({ ...o, code: e.target.value }))} className={inputCls} />
            <button type="button" disabled={otp.busy} onClick={verifyOtp}
              className="w-full bg-blue-600 text-white font-bold py-3 rounded-full disabled:opacity-60">
              {otp.busy ? "Verifying..." : "Verify & Pay"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
