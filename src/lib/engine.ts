// The analysis engine. Indicators come from trading-signals (MIT), whose results are checked against
// Tulip Indicators' reference data. This file feeds it candles, turns results into chart lines and plain
// sentences, and adds risk and return measures. It describes what prices did; it never says buy or sell.
import { ADX, ATR, BollingerBands, EMA, MACD, RSI, SMA, SuperTrend } from 'trading-signals';

export type Candle = { t: number; o: number; h: number; l: number; c: number; v: number };
type Pt<T = number> = { t: number; v: T };
const run = <I, R>(ind: { add(x: I): R | null }, cs: Candle[], pick: (c: Candle) => I): Pt<R>[] =>
	cs.flatMap((c) => {
		const v = ind.add(pick(c));
		return v === null || v === undefined ? [] : [{ t: c.t, v }];
	});
const close = (c: Candle) => c.c;
const hlc = (c: Candle) => ({ high: c.h, low: c.l, close: c.c });

export const sma = (cs: Candle[], n: number) => run(new SMA(n), cs, close);
export const bollinger = (cs: Candle[]) => run(new BollingerBands(20, 2), cs, close) as Pt<{ lower: number; middle: number; upper: number }>[];
export const superTrend = (cs: Candle[]) => run(new SuperTrend({ interval: 10, multiplier: 3 }), cs, hlc) as Pt<{ supertrend: number; trend: string }>[];
export const rsi = (cs: Candle[]) => run(new RSI(14), cs, close);
export const macd = (cs: Candle[]) => run(new MACD(new EMA(12), new EMA(26), new EMA(9)), cs, close) as Pt<{ macd: number; signal: number; histogram: number }>[];

const round = (n: number, d = 2) => Math.round(n * 10 ** d) / 10 ** d;
const mean = (a: number[]) => a.reduce((s, x) => s + x, 0) / a.length;
const inr = (n: number) => `₹${n.toLocaleString('en-IN', { maximumFractionDigits: n >= 1000 ? 0 : 2 })}`;

export type Reading = { name: string; value: string; says: string; tone: 'up' | 'down' | 'flat' };
/** What the usual measures say about a stock's daily prices, in words. Needs about 60 days; more for some. */
export function readings(cs: Candle[]): Reading[] {
	const out: Reading[] = [];
	const last = cs.at(-1);
	if (!last || cs.length < 60) return out;
	const s50 = sma(cs, 50).at(-1)!.v;
	const s200 = cs.length >= 200 ? sma(cs, 200).at(-1)!.v : null;
	if (s200) {
		const up = last.c > s50 && s50 > s200;
		const down = last.c < s50 && s50 < s200;
		out.push({ name: 'Trend', value: up ? 'Up' : down ? 'Down' : 'Mixed', tone: up ? 'up' : down ? 'down' : 'flat', says: up ? 'The price is above its 50-day average, which is above its 200-day average.' : down ? 'The price is below its 50-day average, which is below its 200-day average.' : 'The price and its 50-day and 200-day averages are not lined up one way.' });
	} else out.push({ name: 'Trend', value: last.c > s50 ? 'Above average' : 'Below average', tone: last.c > s50 ? 'up' : 'down', says: `Against its 50-day average of ${inr(s50)}. The longer trend needs 200 days of prices.` });

	const adx = run(new ADX(14), cs, hlc).at(-1)?.v;
	if (adx !== undefined) out.push({ name: 'Trend strength (ADX)', value: String(round(adx, 0)), tone: 'flat', says: adx >= 25 ? 'Over 25: a real trend, whichever way it points.' : adx < 20 ? 'Under 20: mostly sideways.' : 'Between 20 and 25: no clear trend yet.' });

	const r = rsi(cs).at(-1)!.v;
	out.push({ name: 'Momentum (RSI)', value: String(round(r, 0)), tone: r >= 70 ? 'up' : r <= 30 ? 'down' : 'flat', says: r >= 70 ? 'Over 70: it has risen fast, often called overbought. Strong stocks can stay there for weeks.' : r <= 30 ? 'Under 30: it has fallen fast, often called oversold. Weak stocks can stay there for weeks.' : 'Between 30 and 70: nothing extreme.' });

	const m = macd(cs);
	const now = m.at(-1)?.v;
	if (now) {
		let ago = 0;
		while (ago < m.length - 1 && Math.sign(m[m.length - 1 - ago].v.histogram) === Math.sign(now.histogram)) ago++;
		out.push({ name: 'MACD', value: now.histogram > 0 ? 'Rising' : 'Falling', tone: now.histogram > 0 ? 'up' : 'down', says: `The short-term average is ${now.histogram > 0 ? 'gaining on' : 'losing to'} the longer one${ago > 0 && ago < m.length - 1 ? `, since ${ago === 1 ? 'the last session' : `${ago} sessions ago`}` : ''}.` });
	}
	const st = superTrend(cs).at(-1)?.v;
	if (st) out.push({ name: 'SuperTrend', value: st.trend === 'BULLISH' ? 'Up' : 'Down', tone: st.trend === 'BULLISH' ? 'up' : 'down', says: `It flips if the price closes ${st.trend === 'BULLISH' ? 'below' : 'above'} about ${inr(st.supertrend)}.` });

	const b = bollinger(cs).at(-1)!.v;
	if (b.upper > b.lower) {
		const pos = (last.c - b.lower) / (b.upper - b.lower);
		out.push({ name: 'Bollinger bands', value: `${inr(b.lower)} to ${inr(b.upper)}`, tone: 'flat', says: pos > 1 ? 'Above its usual 20-day range.' : pos < 0 ? 'Below its usual 20-day range.' : pos > 0.8 ? 'Near the top of its usual 20-day range.' : pos < 0.2 ? 'Near the bottom of its usual 20-day range.' : 'Inside its usual 20-day range.' });
	}
	const atr = run(new ATR(14), cs, hlc).at(-1)?.v;
	if (atr) out.push({ name: 'Usual daily swing (ATR)', value: `${inr(round(atr))} (${round((atr / last.c) * 100, 1)}%)`, tone: 'flat', says: `A stop-loss closer than about ${inr(round(last.c - 2 * atr))} (two swings away) can be hit by ordinary ups and downs.` });

	const v = cs.slice(-21, -1).map((c) => c.v).filter((x) => x > 0);
	if (v.length >= 15 && last.v) {
		const x = last.v / mean(v);
		out.push({ name: 'Volume', value: `${round(x, 1)}× usual`, tone: 'flat', says: x >= 1.5 ? 'More shares changed hands than on a normal day.' : x < 0.6 ? 'Quieter than a normal day (or the day is not over).' : 'About a normal day.' });
	}
	const { support, resistance } = levels(cs);
	if (support || resistance) out.push({ name: 'Where it turned before', value: [support && inr(support), resistance && inr(resistance)].filter(Boolean).join(' / '), tone: 'flat', says: [support && `It has bounced near ${inr(support)}`, resistance && `${support ? 'and been' : 'It has been'} turned back near ${inr(resistance)}`].filter(Boolean).join(' ') + '.' });
	return out;
}

/** The nearest prices below and above where the stock turned at least twice in the last year. */
export function levels(cs: Candle[]): { support: number | null; resistance: number | null } {
	const a = cs.slice(-250);
	const last = a.at(-1)?.c ?? 0;
	const turns: number[] = [];
	const W = 5;
	for (let i = W; i < a.length - W; i++) {
		const near = a.slice(i - W, i + W + 1);
		if (a[i].h === Math.max(...near.map((c) => c.h))) turns.push(a[i].h);
		if (a[i].l === Math.min(...near.map((c) => c.l))) turns.push(a[i].l);
	}
	turns.sort((x, y) => x - y);
	const groups: number[][] = [];
	for (const p of turns) {
		const g = groups.at(-1);
		if (g && p <= g[0] * 1.02) g.push(p);
		else groups.push([p]);
	}
	const firm = groups.filter((g) => g.length >= 2).map((g) => round(mean(g)));
	return { support: firm.filter((p) => p < last * 0.995).at(-1) ?? null, resistance: firm.find((p) => p > last * 1.005) ?? null };
}

// ---------- risk and return ----------
export const dailyReturns = (closes: number[]) => closes.slice(1).map((c, i) => c / closes[i] - 1);
export function drawdown(closes: number[]): number {
	let top = -Infinity;
	let worst = 0;
	for (const c of closes) {
		top = Math.max(top, c);
		worst = Math.min(worst, c / top - 1);
	}
	return worst;
}
const sd = (a: number[]) => {
	const m = mean(a);
	return Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / (a.length - 1));
};
export type Risk = { days: number; change: number; swing: number; worst: number; beta: number | null; bench: number | null };
/** Over the days both have a price: total change, yearly volatility, deepest fall, and beta against the index. */
export function risk(days: { d: string; c: number }[], bench: { d: string; c: number }[]): Risk | null {
	if (days.length < 30) return null;
	const closes = days.map((x) => x.c);
	const own = dailyReturns(closes);
	const by = new Map(bench.map((x) => [x.d, x.c]));
	const both = days.filter((x) => by.has(x.d));
	let beta: number | null = null;
	let change: number | null = null;
	if (both.length >= 30) {
		const a = dailyReturns(both.map((x) => x.c));
		const b = dailyReturns(both.map((x) => by.get(x.d)!));
		const [ma, mb] = [mean(a), mean(b)];
		const vb = b.reduce((s, x) => s + (x - mb) ** 2, 0);
		if (vb) beta = a.reduce((s, x, i) => s + (x - ma) * (b[i] - mb), 0) / vb;
		change = by.get(both.at(-1)!.d)! / by.get(both[0].d)! - 1;
	}
	return { days: days.length, change: closes.at(-1)! / closes[0] - 1, swing: sd(own) * Math.sqrt(252), worst: drawdown(closes), beta, bench: change };
}

/** The yearly return that explains money put in (negative) and taken out or held now (positive), by date. */
export function xirr(flows: { d: string; amount: number }[]): number | null {
	if (!flows.some((f) => f.amount < 0) || !flows.some((f) => f.amount > 0)) return null;
	const t0 = Math.min(...flows.map((f) => Date.parse(f.d)));
	const years = flows.map((f) => (Date.parse(f.d) - t0) / (365 * 86_400_000));
	if (Math.max(...years) < 30 / 365) return null; // a few days blown up to a year says nothing
	const npv = (r: number) => flows.reduce((s, f, i) => s + f.amount / (1 + r) ** years[i], 0);
	let lo = -0.9999;
	let hi = 10;
	while (npv(hi) > 0 && hi < 1e6) hi *= 10;
	if (npv(lo) < 0 || npv(hi) > 0) return null;
	for (let i = 0; i < 200; i++) {
		const mid = (lo + hi) / 2;
		if (npv(mid) > 0) lo = mid;
		else hi = mid;
	}
	return (lo + hi) / 2;
}
