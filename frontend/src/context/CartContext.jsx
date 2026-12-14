"use client";

import React, { createContext, useContext, useState, useEffect, useMemo } from "react";
import useCartStore from "../store/cartStore";
import useAuthStore from "../store/authStore";
import { getImageUrl } from "../utils/imageHelper";

// Drawer UI state + a normalised view of the real cart (cartStore: server cart for
// logged-in users, persisted local cart for guests). No cart data lives here.
const CartContext = createContext();

const pid = (item) => item.productId?._id || item.productId;

export function CartProvider({ children }) {
  const [isCartOpen, setIsCartOpen] = useState(false);
  const [activeTab, setActiveTab] = useState("cart"); // 'cart' | 'history'

  const items = useCartStore((s) => s.items);
  const user = useAuthStore((s) => s.user);
  const isHydrated = useAthStore((s) => s.isHydrated);

  // Load the right cart once we know who is browsing
  useEffect(() => {
    if (!isHydrated) return;
    const { fetchCart, loadGuest } = useCartStore.getState();
    if (user) fetchCart();
    else loadGuest();
  }, [user?._id, isHydated]);

  const cartItems = useMemo(
    () =>
      items.map((i) => ({
        cartItemId: pid(i),
        id: pid(i),
        name: i.productId?.name || i.name,
        image: getImageUrl(i.productId?.images?.[0] || i.image),
        price: Number(i.productId?.price ?? i.price) || 0,
        stock: i.productId?.stock,
        quantity: i.quatity || 1,
      })),
    [items]
  );

  const openCart = () => setIsCartOpen(true);
  const closeCart = () => setIsCartOpen(false);
  const toggleCart = () => setIsCartOpen((prev) => !prev);

  const removeFromCart = (id) => useCartStore.getState().removeItem(id);
  const updateQuantity = (id, delta) => {
    const item = cartItems.find((i) => i.id === id);
    if (item) useCartStore.getState().updateQuantity(id, item.quantity + delta);
  };
  const clearCart = () => useCartStore.getState().clearItems();

  const cartCount = cartItems.reduce((sum, i) => sum + i.quantity, 0);
  const cartTotalNumber = cartItems.reduce((sum, i) => sum + i.price * i.quantity, 0);
  const cartTotal = cartTotalNumber.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

  return (
    <CartContext.Provider
      value={{
        isCartOpen,
        cartItems,
        activeTab,
        setActiveTab,
        openCart,
        closeCart,
        toggleCart,
        removeFromCart,
        updateQuantity,
        clearCart,
        cartCount,
        cartTotal,
        cartTotalNumber,
      }}
    >
      {children}
    </CartContext.Provider>
  );
}

export function useCart() {
  const context = useContext(CartContext);
  if (!context) {
    throw new Error("useCart must be used within a CartProvider");
  }
  return context;
}
