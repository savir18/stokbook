// How amounts, dates and gains are written, the same on every page.
export const inr = (n: number, d = 0) => `₹${Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: d, maximumFractionDigits: d })}`;
/** With its sign, and the sign before the ₹. */
export const signed = (n: number, d = 0) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${inr(Math.abs(n), d)}`;
export const pct = (n: number, d = 2) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n).toFixed(d)}%`;
export const tone = (n: number) => (n > 0 ? 'text-green-500' : n < 0 ? 'text-red-500' : '');
export const day = (d: string) => (d ? new Date(`${d.slice(0, 10)}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : 'No date');
export const stockPage = (sym: string) => `/stock/${encodeURIComponent(sym)}`;
/** The look of a text box. */
export const field = 'w-full rounded-lg border border-line bg-night px-3 py-2 text-sm outline-none focus:border-signal';
