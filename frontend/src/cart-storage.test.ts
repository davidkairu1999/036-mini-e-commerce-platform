import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api, ApiError, cartSchema } from './api';
import { CART_STORAGE_KEY, loadCart } from './cart-storage';
import fixture from './test-fixtures.json';
const cart = cartSchema.parse(fixture.cart);
beforeEach(() => localStorage.clear()); afterEach(() => vi.restoreAllMocks());
describe('nonsecret demo cart persistence', () => {
  it('deduplicates simultaneous initial creation and stores only the returned cart ID', async () => {
    const create = vi.spyOn(api, 'createCart').mockResolvedValue(cart);
    const [one, two] = await Promise.all([loadCart(), loadCart()]);
    expect(one).toBe(two); expect(create).toHaveBeenCalledTimes(1); expect(localStorage.length).toBe(1); expect(localStorage.getItem(CART_STORAGE_KEY)).toBe(cart.id);
  });
  it('loads an existing cart without creating another', async () => {
    localStorage.setItem(CART_STORAGE_KEY, cart.id); const get = vi.spyOn(api, 'cart').mockResolvedValue(cart); const create = vi.spyOn(api, 'createCart');
    expect(await loadCart()).toBe(cart); expect(get).toHaveBeenCalledWith(cart.id); expect(create).not.toHaveBeenCalled();
  });
  it('replaces a missing old demo cart but retains IDs on temporary failures', async () => {
    localStorage.setItem(CART_STORAGE_KEY, 'expired'); vi.spyOn(api, 'cart').mockRejectedValueOnce(new ApiError('Not found', 404)).mockRejectedValueOnce(new ApiError('Unavailable', 503)); const create = vi.spyOn(api, 'createCart').mockResolvedValue(cart);
    expect(await loadCart()).toBe(cart); await expect(loadCart()).rejects.toThrow('Unavailable');
    expect(create).toHaveBeenCalledTimes(1); expect(localStorage.getItem(CART_STORAGE_KEY)).toBe(cart.id);
  });
});
