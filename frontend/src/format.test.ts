import { describe, expect, it } from 'vitest';
import { money, orderDate, parsePrice, parseQuantity } from './format';
describe('exact USD and quantity boundaries', () => {
  it('formats cents without losing zeroes or precision', () => {
    expect(money(6400)).toBe('$64.00'); expect(money(1)).toBe('$0.01'); expect(money(999999999)).toBe('$9,999,999.99'); expect(money(0)).toBe('$0.00');
  });
  it('parses inclusive price bounds as exact cents and preserves unset versus zero', () => {
    expect(parsePrice('')).toBeUndefined(); expect(parsePrice('0')).toBe(0); expect(parsePrice('18.01')).toBe(1801); expect(parsePrice(' 9999999.99 ')).toBe(999999999);
  });
  it.each(['.5', '1.001', '-1', '1e2', '1,000', '10000000', '9007199254740992'])('rejects unsupported price %j', value => expect(() => parsePrice(value)).toThrow());
  it('accepts zero as removal while keeping quantities whole and bounded', () => {
    expect(parseQuantity('0')).toBe(0); expect(parseQuantity('99')).toBe(99);
    for (const value of ['', '-1', '1.5', '1e1', '100']) expect(() => parseQuantity(value)).toThrow('0 to 99');
  });
  it('formats order timestamps in a deterministic UTC timezone', () => expect(orderDate('2026-12-02T15:00:00+00:00')).toBe('Dec 2, 2026, 3:00 PM'));
});
