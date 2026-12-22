import { describe, expect, it } from 'vitest';
import { worthOverTime } from './chart.ts';
import { join } from './net.ts';
import type { Trade } from '../stocks.ts';

const t = (side: 'buy' | 'sell', symbol: string, date: string, qty: number, price: number): Trade => ({ id: symbol + date + side, symbol, date, side, qty, price, charges: 0 });
const C = (o: Record<string, number>) => Object.entries(o).map(([d, c]) => ({ d, c }));

describe('worth over time', () => {
	const closes = { A: C({ '2026-01-01': 10, '2026-01-02': 11, '2026-01-05': 12 }), B: C({ '2026-01-02': 100, '2026-01-05': 90 }) };
	it('adds each stock from the day it was bought and drops it when sold', () => {
		const p = worthOverTime([t('buy', 'A', '2026-01-01', 10, 10), t('buy', 'B', '2026-01-02', 1, 100), t('sell', 'A', '2026-01-05', 10, 12)], closes, [], '2026-01-01');
		expect(p.map((x) => [x.d, x.value, x.invested])).toEqual([['2026-01-01', 100, 100], ['2026-01-02', 210, 200], ['2026-01-05', 90, 100]]);
	});
	it('puts the same money in the index on the same days, even from before the days shown', () => {
		const index = C({ '2025-06-01': 50, '2026-01-01': 100, '2026-01-02': 110, '2026-01-05': 120 });
		const p = worthOverTime([t('buy', 'A', '2025-06-02', 10, 5)], closes, index, '2026-01-02');
		expect(p.map((x) => [x.d, x.value, x.index])).toEqual([['2026-01-02', 110, 110], ['2026-01-05', 120, 120]]); // ₹50 at 50 = 1 unit
	});
	it('counts a stock with no buy date throughout, and one with no prices not at all', () => {
		const p = worthOverTime([t('buy', 'A', '', 1, 8), t('buy', 'ZZ', '2026-01-01', 5, 5)], closes, [], '2026-01-01');
		expect(p[0]).toMatchObject({ value: 10, invested: 8 });
	});
});
it('puts your newer prices on the end of the fetched ones', () => {
	const at = (d: string) => Date.parse(`${d}T03:45:00Z`) / 1000;
	const net = [{ t: at('2026-12-21'), o: 1, h: 2, l: 1, c: 2, v: 5 }];
	const bar = (d: string, c: number) => ({ d, o: c, h: c, l: c, c, v: 0 });
	expect(join(net, [bar('2026-12-20', 9), bar('2026-12-21', 3), bar('2026-12-22', 4)], true).map((c) => [c.c, c.h])).toEqual([[3, 3], [4, 4]]);
	expect(join(net, [bar('2026-12-22', 4)], false)).toBe(net);
});
