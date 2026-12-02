export function money(cents: number): string {
  const whole = Math.floor(cents / 100).toLocaleString('en-US');
  return `$${whole}.${String(cents % 100).padStart(2, '0')}`;
}
export function parsePrice(value: string): number | undefined {
  const clean = value.trim(); if (!clean) return undefined;
  if (!/^\d+(?:\.\d{1,2})?$/.test(clean)) throw new Error('Enter a price in USD with at most two decimal places.');
  const [whole, fraction = ''] = clean.split('.'); const cents = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  if (!Number.isSafeInteger(cents) || cents > 999_999_999) throw new Error('Price must be between $0.00 and $9,999,999.99.');
  return cents;
}
export function parseQuantity(value: string): number {
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value)) || Number(value) > 99) throw new Error('Quantity must be a whole number from 0 to 99.');
  return Number(value);
}
export const orderDate = (value: string) => new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'UTC' }).format(new Date(value));
