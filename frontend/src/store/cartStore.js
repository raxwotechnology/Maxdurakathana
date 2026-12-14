import { create } from 'zustand';
import * as api from '../services/api';

const getUserInfo = () => {
  if (typeof window === 'undefined') return null;
  try {
    return localStorage.getItem('userInfo');
  } catch (e) {
    return null;
  }
};

const GUEST_KEY = 'guest_cart';

const useCartStore = create((set, get) => ({
  items: [],
  loading: false,
  synced: false,

  // Restore the guest cart after a refresh (guests have no server cart)
  loadGuest: () => {
    if (getUserInfo()) return;
    try {
      const saved = JSON.parse(localStorage.getItem(GUEST_KEY) || '[]');
      if (Array.isArray(saved) && saved.length) set({ items: saved });
    } catch (e) {
      /* ignore corrupt data */
    }
  },

  // Fetch cart from server (merging any guest cart into it first)
  fetchCart: async () => {
    try {
      set({ loading: true });
      try {
        const guest = JSON.parse(localStorage.getItem(GUEST_KEY) || '[]');
        localStorage.removeItem(GUEST_KEY);
        for (const it of Array.isArray(guest) ? guest : []) {
          const productId = it.productId?._id || it.productId;
          if (productId) await api.addToCart({ productId, quantity: it.quantity }).catch(() => {});
        }
      } catch (e) {
        /* nothing to merge */
      }
      const { data } = await api.getCart();
      set({ items: data.items || [], synced: true, loading: false });
    } catch (error) {
      console.error('Error fetching cart:', error);
      set({ loading: false });
    }
  },

  // Add item to cart
  addItem: async (product, quantity = 1) => {
    const userInfo = getUserInfo();
    if (userInfo) {
      try {
        const { data } = await api.addToCart({
          productId: product._id,
          quantity,
        });
        set({ items: data.items || [] });
      } catch (error) {
        console.error('Error adding to cart:', error);
        throw error;
      }
    } else {
      // Guest cart (local only)
      const currentItems = get().items;
      const existing = currentItems.find(
        (item) => (item.productId?._id || item.productId) === product._id
      );

      if (existing) {
        set({
          items: currentItems.map((item) =>
            (item.productId?._id || item.productId) === product._id
              ? { ...item, quantity: item.quantity + quantity }
              : item
          ),
        });
      } else {
        set({
          items: [
            ...currentItems,
            {
              productId: {
                _id: product._id,
                name: product.name,
                price: product.price,
                mrp: product.mrp,
                discount: product.discount,
                unit: product.unit,
                images: product.images,
                stock: product.stock,
              },
              name: product.name,
              image: product.images?.[0] || product.productLink || '',
              price: product.price,
              quantity,
            },
          ],
        });
      }
    }
  },

  // Update item quantity
  updateQuantity: async (productId, quantity) => {
    const userInfo = getUserInfo();
    if (userInfo) {
      try {
        const { data } = await api.updateCartItem({ productId, quantity });
        set({ items: data.items || [] });
      } catch (error) {
        console.error('Error updating cart:', error);
      }
    } else {
      if (quantity <= 0) {
        set({
          items: get().items.filter(
            (item) => (item.productId?._id || item.productId) !== productId
          ),
        });
      } else {
        set({
          items: get().items.map((item) =>
            (item.productId?._id || item.productId) === productId
              ? { ...item, quantity }
              : item
          ),
        });
      }
    }
  },

  // Remove item
  removeItem: async (productId) => {
    const userInfo = getUserInfo();
    if (userInfo) {
      try {
        const { data } = await api.removeFromCart(productId);
        set({ items: data.items || [] });
      } catch (error) {
        console.error('Error removing from cart:', error);
      }
    } else {
      set({
        items: get().items.filter(
          (item) => (item.productId?._id || item.productId) !== productId
        ),
      });
    }
  },

  // Clear cart
  clearItems: async () => {
    const userInfo = getUserInfo();
    if (userInfo) {
      try {
        await api.clearCart();
      } catch (error) {
        console.error('Error clearing cart:', error);
      }
    }
    set({ items: [] });
  },

  // Get total count
  getCount: () => {
    return get().items.reduce((total, item) => total + item.quantity, 0);
  },

  // Get subtotal
  getSubtotal: () => {
    return get().items.reduce((total, item) => {
      const price = item.productId?.price || item.price;
      return total + price * item.quantity;
    }, 0);
  },
}));

// Guests: keep the cart in localStorage so a refresh does not lose it
if (typeof window !== 'undefined') {
  useCartStore.subscribe((state) => {
    try {
      if (!getUserInfo()) localStorage.setItem(GUEST_KEY, JSON.stringify(state.items));
    } catch (e) {
      /* storage unavailable */
    }
  });
}

export default useCartStore;
