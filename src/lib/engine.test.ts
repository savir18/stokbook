import { describe, expect, it } from 'vitest';
import { bollinger, drawdown, levels, macd, readings, risk, rsi, sma, superTrend, xirr, type Candle } from './engine.ts';
import { adjusted, dividendsReceived, staleFactor } from './actions.ts';
import type { Trade } from './stocks.ts';

const make = (closes: number[]): Candle[] => closes.map((c, i) => ({ t: 1_700_000_000 + i * 86400, o: c, h: c * 1.01, l: c * 0.99, c, v: 1000 }));
// Wilder's own RSI example (New Concepts, 1978, as published by StockCharts): first value 70.46 (70.53 with its rounding)
const WILDER = [44.34, 44.09, 44.15, 43.61, 44.33, 44.83, 45.1, 45.42, 45.84, 46.08, 45.89, 46.03, 45.61, 46.28, 46.28, 46.0, 46.03, 46.41, 46.22, 45.64];

describe('the engine against known answers', () => {
	it("gives Wilder's RSI", () => {
		const r = rsi(make(WILDER)).map((x) => x.v);
		expect(r[0]).toBeCloseTo(70.46, 1);
		expect(r[1]).toBeCloseTo(66.25, 1);
	});
	it('matches the textbook sums for averages and bands', () => {
		const cs = make(Array.from({ length: 60 }, (_, i) => 100 + ((i * 7) % 13)));
		const win = cs.slice(-20).map((c) => c.c);
		const m = win.reduce((a, b) => a + b) / 20;
		const s = Math.sqrt(win.reduce((a, b) => a + (b - m) ** 2, 0) / 20);
		expect(sma(cs, 20).at(-1)!.v).toBeCloseTo(m, 8);
		expect(bollinger(cs).at(-1)!.v.upper).toBeCloseTo(m + 2 * s, 6);
		const x = macd(cs).at(-1)!.v;
		expect(x.histogram).toBeCloseTo(x.macd - x.signal, 8);
	});
	it('reads a rise as a rise and a fall as a fall', () => {
		const up = readings(make(Array.from({ length: 260 }, (_, i) => 100 * 1.003 ** i * (1 + 0.004 * Math.sin(i)))));
		const down = readings(make(Array.from({ length: 260 }, (_, i) => 200 * 0.997 ** i * (1 + 0.004 * Math.sin(i)))));
		const get = (r: typeof up, n: string) => r.find((x) => x.name === n)?.value;
		expect([get(up, 'Trend'), get(up, 'SuperTrend'), get(down, 'Trend'), get(down, 'SuperTrend')]).toEqual(['Up', 'Up', 'Down', 'Down']);
		expect(superTrend(make([1, 2, 3]))).toEqual([]);
	});
	it('copes with short, flat and odd data', () => {
		expect(readings([])).toEqual([]);
		expect(readings(make(Array(30).fill(10)))).toEqual([]);
		for (const r of readings(make(Array(250).fill(10)))) expect(r.value + r.says).not.toMatch(/NaN|Infinity|undefined/);
	});
	it('finds where the price turned', () => {
		const wave = make(Array.from({ length: 200 }, (_, i) => 100 + 10 * Math.sin(i / 8)));
		const l = levels([...wave, ...make([100])]);
		expect(l.support).toBeCloseTo(89.1, 0);
		expect(l.resistance).toBeCloseTo(111.1, 0);
	});
	it('measures risk', () => {
		expect(drawdown([100, 120, 60, 90])).toBe(-0.5);
		const d = (i: number) => new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10);
		const bench = Array.from({ length: 100 }, (_, i) => ({ d: d(i), c: 100 * (1 + 0.01 * Math.sin(i)) }));
		const twice: { d: string; c: number }[] = [{ d: d(0), c: 50 }];
		for (let i = 1; i < 100; i++) twice.push({ d: d(i), c: twice[i - 1].c * (1 + 2 * (bench[i].c / bench[i - 1].c - 1)) });
		expect(risk(twice, bench)!.beta).toBeCloseTo(2, 6);
		expect(risk(twice.slice(0, 5), bench)).toBe(null);
	});
	it('works out XIRR like Excel does', () => {
		// the example in Excel's own help for XIRR: 37.34%
		const f = [['2008-01-01', -10000], ['2008-03-01', 2750], ['2008-10-30', 4250], ['2009-02-15', 3250], ['2009-04-01', 2750]].map(([d, amount]) => ({ d: d as string, amount: amount as number }));
		expect(xirr(f)).toBeCloseTo(0.373362535, 6);
		expect(xirr([{ d: '2026-01-01', amount: -100 }, { d: '2027-01-01', amount: 50 }])).toBeCloseTo(-0.5, 6);
		expect(xirr([{ d: '2026-01-01', amount: -100 }])).toBe(null);
		expect(xirr([{ d: '2026-01-01', amount: -100 }, { d: '2026-01-03', amount: 101 }])).toBe(null);
	});
});

const t = (side: 'buy' | 'sell', date: string, qty: number, price: number): Trade => ({ id: date + side, symbol: 'X', date, side, qty, price, charges: 0 });
describe('splits, bonuses and dividends', () => {
	const splits = [{ d: '2025-06-01', ratio: 2 }];
	const closes = [{ d: '2025-01-10', c: 500 }, { d: '2025-07-10', c: 520 }];
	it('spots a row from before a split by the price paid', () => {
		expect(staleFactor(t('buy', '2025-01-10', 10, 1010), splits, closes)).toBe(2); // still the old way
		expect(staleFactor(t('buy', '2025-01-10', 20, 505), splits, closes)).toBe(1); // already changed
		expect(staleFactor(t('buy', '2025-07-10', 10, 520), splits, closes)).toBe(1); // after it
		expect(staleFactor(t('buy', '', 10, 1010), splits, closes)).toBe(1);
		expect(adjusted([t('buy', '2025-01-10', 10, 1010)], { X: { splits, closes } })[0]).toMatchObject({ qty: 20, price: 505 });
	});
	it('counts only shares held before the ex-date', () => {
		const list = [t('buy', '2025-01-10', 10, 100), t('buy', '2025-08-01', 5, 100), t('sell', '2025-12-01', 12, 100)];
		const divs = [{ d: '2025-01-10', amount: 9 }, { d: '2025-08-01', amount: 4 }, { d: '2025-09-01', amount: 2 }, { d: '2026-05-01', amount: 1 }, { d: '2030-01-01', amount: 5 }];
		expect(dividendsReceived(list, 'X', divs, '2026-12-22').map((x) => [x.d, x.qty, x.amount, x.fy])).toEqual([['2025-08-01', 10, 40, '2025-26'], ['2025-09-01', 15, 30, '2025-26'], ['2026-05-01', 3, 3, '2026-27']]);
	});
});
