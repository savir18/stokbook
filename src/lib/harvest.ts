// What a sale before 31 March would do to this year's tax: facts for you to weigh, not a suggestion to sell.
import { exemptionFor, longTermFrom, type Holding, type YearTax } from './stocks.ts';

export type Harvest = {
	left: number; // of the yearly tax-free long-term amount
	gains: { symbol: string; qty: number; gain: number }[]; // long-term gains you hold
	losses: { symbol: string; qty: number; loss: number; term: 'short' | 'long' }[];
	taxedGains: number; // booked this year and taxable, which a loss could reduce
};
export function harvest(held: Holding[], prices: Record<string, { price: number } | undefined>, today: string, y: YearTax | null, fy: string): Harvest {
	const gains: Harvest['gains'] = [];
	const losses: Harvest['losses'] = [];
	for (const h of held) {
		const p = prices[h.symbol]?.price;
		if (!p) continue;
		const sum = { long: { qty: 0, gain: 0 }, short: { qty: 0, gain: 0 } };
		for (const l of h.lots) {
			if (!l.date) continue;
			const s = sum[today >= longTermFrom(l.date) ? 'long' : 'short'];
			s.qty += l.qty;
			s.gain += l.qty * (p - l.price - l.chargePerShare);
		}
		if (sum.long.gain > 0) gains.push({ symbol: h.symbol, qty: sum.long.qty, gain: Math.round(sum.long.gain) });
		for (const term of ['short', 'long'] as const) if (sum[term].gain < 0) losses.push({ symbol: h.symbol, qty: sum[term].qty, loss: Math.round(-sum[term].gain), term });
	}
	return { left: Math.max(0, exemptionFor(fy) - (y?.exemptionUsed ?? 0)), gains: gains.sort((a, b) => b.gain - a.gain), losses: losses.sort((a, b) => b.loss - a.loss), taxedGains: (y?.taxableShort ?? 0) + (y?.taxableLong ?? 0) };
}
