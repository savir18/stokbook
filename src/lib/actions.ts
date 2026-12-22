// Splits, bonuses and dividends. Past prices from the internet are already adjusted for splits and bonuses, so
// a row in your list from before one is only right if you changed its quantity too. The price you paid shows
// which: if it is about 2× the adjusted price that day and there was a 2-for-1 later, the row is still the old way.
import { fyOf, ordered, type Trade } from './stocks.ts';

export type Split = { d: string; ratio: number }; // 2 = each share became two
export type Dividend = { d: string; amount: number }; // per share, in today's shares

export const ratioAfter = (splits: Split[], day: string) => splits.filter((s) => s.d > day).reduce((r, s) => r * s.ratio, 1);

/** The factor a row still needs to be in today's shares (1 = already right, or can't tell). */
export function staleFactor(t: Trade, splits: Split[], closes: { d: string; c: number }[]): number {
	if (!t.date) return 1;
	const f = ratioAfter(splits, t.date);
	if (f === 1) return 1;
	const near = closes.filter((c) => c.d <= t.date).at(-1) ?? closes[0];
	if (!near || Math.abs(Date.parse(near.d) - Date.parse(t.date)) > 40 * 86_400_000) return 1;
	const paid = t.price / near.c;
	return Math.abs(Math.log(paid / f)) < Math.abs(Math.log(paid)) ? f : 1;
}
/** Your trades in today's shares, for drawing them against adjusted prices. Your list is not changed. */
export const adjusted = (list: Trade[], facts: Record<string, { splits: Split[]; closes: { d: string; c: number }[] }>): Trade[] =>
	list.map((t) => {
		const f = facts[t.symbol] ? staleFactor(t, facts[t.symbol].splits, facts[t.symbol].closes) : 1;
		return f === 1 ? t : { ...t, qty: t.qty * f, price: t.price / f };
	});

export type Paid = { symbol: string; d: string; fy: string; qty: number; perShare: number; amount: number };
/** Dividends for the shares you held the evening before each ex-date. Shares with no buy date are left out. */
export function dividendsReceived(list: Trade[], symbol: string, dividends: Dividend[], today: string): Paid[] {
	const mine = ordered(list.filter((t) => t.symbol === symbol && t.date));
	return dividends
		.filter((x) => x.d <= today)
		.flatMap((x) => {
			const qty = Math.max(0, mine.filter((t) => t.date < x.d).reduce((s, t) => s + (t.side === 'buy' ? t.qty : -t.qty), 0));
			return qty > 0 ? [{ symbol, d: x.d, fy: fyOf(x.d), qty: Math.round(qty * 1e4) / 1e4, perShare: x.amount, amount: Math.round(qty * x.amount * 100) / 100 }] : [];
		});
}
