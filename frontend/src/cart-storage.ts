import { api, ApiError } from './api';
import type { Cart } from './api';
export const CART_STORAGE_KEY = 'project036.demo-cart-id';
let pending: Promise<Cart> | null = null;
export function loadCart(): Promise<Cart> {
  // Share the initial create across React Strict Mode's repeated mount effects.
  if (pending) return pending;
  pending = (async () => {
    const stored = localStorage.getItem(CART_STORAGE_KEY);
    if (stored) {
      try { return await api.cart(stored); }
      catch (error) { if (!(error instanceof ApiError) || error.status !== 404) throw error; }
    }
    const cart = await api.createCart(); localStorage.setItem(CART_STORAGE_KEY, cart.id); return cart;
  })().finally(() => { pending = null; });
  return pending;
}
