import { describe, expect, it } from 'vitest';
import { cleanSymbol, fyOf, guessColumns, holdings, longTermFrom, parseDate, parseNumber, previewSell, replay, rowsToTrades, taxForYear, taxYears, termOf, type Realized, type Trade } from './stocks.ts';

let n = 0;
const t = (side: 'buy' | 'sell', symbol: string, date: string, qty: number, price: number, charges = 0): Trade => ({ id: `t${++n}`, side, symbol, date, qty, price, charges });

describe('dates and terms', () => {
	it('financial years run April to March', () => {
		expect(fyOf('2026-03-31')).toBe('2025-26');
		expect(fyOf('2026-04-01')).toBe('2026-27');
		expect(fyOf('2099-12-01')).toBe('2099-00');
	});
	it('long-term means held more than 12 months', () => {
		expect(longTermFrom('2025-01-10')).toBe('2026-01-11');
		expect(termOf('2025-01-10', '2026-01-10')).toBe('short'); // exactly 12 months
		expect(termOf('2025-01-10', '2026-01-11')).toBe('long');
		expect(termOf('2024-02-29', '2025-02-28')).toBe('short');
		expect(termOf('2024-02-29', '2025-03-01')).toBe('long');
		expect(termOf('2026-05-04', '2026-05-04')).toBe('intraday');
	});
});

describe('FIFO', () => {
	it('sells the oldest shares first, across lots', () => {
		const trades = [t('buy', 'INFY', '2025-01-01', 10, 1000), t('buy', 'INFY', '2025-06-01', 10, 1500), t('sell', 'INFY', '2026-03-01', 15, 2000)];
		const b = replay(trades);
		expect(b.realized).toHaveLength(2);
		expect(b.realized[0]).toMatchObject({ qty: 10, buyPrice: 1000, gain: 10000, term: 'long', fy: '2025-26' });
		expect(b.realized[1]).toMatchObject({ qty: 5, buyPrice: 1500, gain: 2500, term: 'short' });
		expect(b.lots.INFY).toEqual([expect.objectContaining({ qty: 5, price: 1500 })]);
		expect(b.problems).toEqual([]);
	});

	it('orders trades by date even if the file is not, and keeps stocks apart', () => {
		const b = replay([t('sell', 'TCS', '2026-02-01', 5, 4000), t('buy', 'TCS', '2025-12-01', 5, 3500), t('buy', 'INFY', '2025-01-01', 3, 1000)]);
		expect(b.realized[0]).toMatchObject({ symbol: 'TCS', gain: 2500 });
		expect(b.lots.TCS).toBeUndefined();
		expect(b.lots.INFY[0].qty).toBe(3);
	});

	it('spreads charges: buy charges add to cost, sell charges come off the proceeds', () => {
		const b = replay([t('buy', 'ITC', '2026-01-01', 100, 400, 50), t('sell', 'ITC', '2026-02-01', 40, 450, 20)]);
		expect(b.realized[0]).toMatchObject({ qty: 40, cost: 16020, proceeds: 17980, gain: 1960 });
		expect(holdings(b, '2026-02-01')[0]).toMatchObject({ qty: 60, invested: 24030, avg: 400.5 });
	});

	it('flags selling more than held, and still matches what there was', () => {
		const b = replay([t('buy', 'SBIN', '2026-01-01', 5, 800), t('sell', 'SBIN', '2026-01-05', 8, 820)]);
		expect(b.realized[0].qty).toBe(5);
		expect(b.problems[0].message).toMatch(/sells 3 more SBIN/);
	});

	it('handles fractional quantities without drift', () => {
		const b = replay([t('buy', 'GOLDBEES', '2026-01-01', 0.3, 60), t('buy', 'GOLDBEES', '2026-01-02', 0.1, 61), t('sell', 'GOLDBEES', '2026-01-05', 0.4, 62)]);
		expect(b.lots.GOLDBEES).toBeUndefined();
		expect(b.problems).toEqual([]);
	});

	it('previews a sale without saving it', () => {
		const trades = [t('buy', 'HDFCBANK', '2024-01-01', 10, 1500), t('buy', 'HDFCBANK', '2026-01-01', 10, 1700)];
		const p = previewSell(trades, { symbol: 'HDFCBANK', date: '2026-04-10', qty: 12, price: 1800, charges: 0 });
		expect(p.rows.map((r) => [r.qty, r.term])).toEqual([
			[10, 'long'],
			[2, 'short']
		]);
		expect(p.gain).toBe(3000 + 200);
		expect(trades).toHaveLength(2);
	});

	it('knows when the next lot turns long-term', () => {
		const h = holdings(replay([t('buy', 'LT', '2025-01-01', 4, 3000), t('buy', 'LT', '2025-12-15', 6, 3500)]), '2026-03-01');
		expect(h[0]).toMatchObject({ qty: 10, longQty: 4, nextLong: { date: '2026-12-16', qty: 6 } });
	});
});

const r = (term: Realized['term'], gain: number, sellDate = '2026-06-01'): Realized => ({ symbol: 'X', sellId: 's', buyId: 'b', buyDate: '2025-01-01', sellDate, qty: 1, buyPrice: 0, sellPrice: 0, cost: 0, proceeds: 0, gain, term, fy: fyOf(sellDate) });

describe('tax', () => {
	it('short-term at 20% and cess at 4%', () => {
		const y = taxForYear([r('short', 50000)], '2026-27');
		expect(y).toMatchObject({ taxableShort: 50000, tax: 10000, cess: 400, total: 10400 });
	});

	it('long-term above the Rs 1.25 lakh exemption at 12.5%', () => {
		expect(taxForYear([r('long', 100000)], '2026-27')).toMatchObject({ exemptionUsed: 100000, taxableLong: 0, total: 0 });
		const y = taxForYear([r('long', 225000)], '2026-27');
		expect(y).toMatchObject({ exemptionUsed: 125000, taxableLong: 100000, tax: 12500, cess: 500, total: 13000 });
	});

	it('a short-term loss is set off against short-term, then long-term gains', () => {
		const y = taxForYear([r('short', 30000), r('short', -80000), r('long', 300000)], '2026-27');
		expect(y.shortGain).toBe(-50000);
		expect(y.shortLossUsedOnLong).toBe(50000);
		expect(y).toMatchObject({ taxableShort: 0, taxableLong: 300000 - 50000 - 125000, carryShort: [] });
		expect(y.tax).toBe(15625);
	});

	it('a long-term loss is never set off against short-term gains', () => {
		const y = taxForYear([r('short', 40000), r('long', -60000)], '2026-27');
		expect(y).toMatchObject({ taxableShort: 40000, taxableLong: 0, carryLong: [{ fy: '2026-27', amount: 60000 }], tax: 8000 });
	});

	it('uses the older rates and Rs 1 lakh exemption for older years', () => {
		// a sale in May 2024 belongs to FY 2024-25, not 2023-24
		expect(taxForYear([r('short', 10000, '2024-05-01')], '2023-24').byRate).toEqual([]);
		const old = taxForYear([r('short', 10000, '2023-05-01'), r('long', 150000, '2023-08-01')], '2023-24');
		expect(old).toMatchObject({ exemptionUsed: 100000, taxableLong: 50000, tax: 1500 + 5000 });
	});

	it('splits FY 2024-25 at 23 July 2024, putting the exemption on the higher rate first', () => {
		const y = taxForYear([r('short', 10000, '2024-07-22'), r('short', 10000, '2024-07-23'), r('long', 100000, '2024-06-01'), r('long', 100000, '2024-09-01')], '2024-25');
		expect(y.byRate.map((b) => [b.label, b.amount, b.rate])).toEqual([
			['Short-term, section 111A, sold from 23 Jul 2024', 10000, 0.2],
			['Short-term, section 111A, sold before 23 Jul 2024', 10000, 0.15],
			['Long-term, section 112A, sold before 23 Jul 2024', 75000, 0.1]
		]);
		expect(y.tax).toBe(2000 + 1500 + 7500);
	});

	it('leaves intraday out of capital gains and adds a capped surcharge before cess', () => {
		const y = taxForYear([r('intraday', 5000), r('short', 100000)], '2026-27', 0.5);
		expect(y.intraday).toBe(5000);
		expect(y).toMatchObject({ tax: 20000, surcharge: 3000, cess: 920, total: 23920 });
	});

	it('lists every year with a sale, newest first', () => {
		expect(taxYears([r('short', 1, '2025-05-01'), r('short', 1, '2026-05-01')]).map((y) => y.fy)).toEqual(['2026-27', '2025-26']);
	});
});

describe('reading a spreadsheet', () => {
	it('reads broker date styles, day first', () => {
		expect(parseDate('2026-03-14')).toBe('2026-03-14');
		expect(parseDate('14/03/2026')).toBe('2026-03-14');
		expect(parseDate('05-04-26')).toBe('2026-04-05');
		expect(parseDate('14-Mar-2026')).toBe('2026-03-14');
		expect(parseDate('14 March 2026')).toBe('2026-03-14');
		expect(parseDate('Mar 14, 2026')).toBe('2026-03-14');
		expect(parseDate(46095)).toBe('2026-03-14'); // Excel serial
		expect(parseDate(new Date('2026-03-14T00:00:00Z'))).toBe('2026-03-14');
		expect(parseDate('31/02/2026')).toBeNull();
		expect(parseDate('soon')).toBeNull();
	});

	it('reads numbers with rupee signs, commas and brackets', () => {
		expect(parseNumber('₹1,23,456.50')).toBe(123456.5);
		expect(parseNumber('Rs. 900')).toBe(900);
		expect(parseNumber('(250)')).toBe(-250);
		expect(parseNumber('')).toBeNull();
	});

	it('cleans tickers', () => {
		expect(cleanSymbol('NSE:RELIANCE')).toBe('RELIANCE');
		expect(cleanSymbol('reliance.ns')).toBe('RELIANCE');
		expect(cleanSymbol('IRFC-EQ')).toBe('IRFC');
	});

	it('guesses a Zerodha-style tradebook', () => {
		const head = ['symbol', 'isin', 'trade_date', 'exchange', 'segment', 'series', 'trade_type', 'quantity', 'price', 'trade_id'];
		const map = guessColumns(head);
		expect(map).toMatchObject({ symbol: 0, date: 2, side: 6, qty: 7, price: 8 });
		const rows = rowsToTrades(
			[
				['TATAMOTORS', 'INE155A01022', '2025-11-03', 'NSE', 'EQ', 'EQ', 'buy', '10', '700.5', '1'],
				['TATAMOTORS', 'INE155A01022', '2026-01-03', 'NSE', 'EQ', 'EQ', 'sell', '4', '760', '2'],
				['', '', '', '', '', '', '', '', '', '']
			],
			[2, 3, 4],
			map
		);
		expect(rows).toHaveLength(2); // the blank row is skipped
		expect(rows[0].trade).toEqual({ symbol: 'TATAMOTORS', date: '2025-11-03', side: 'buy', qty: 10, price: 700.5, charges: 0 });
		expect(rows[1].trade?.side).toBe('sell');
	});

	it('reads a holdings list with no dates or sides, and works out price from the amount', () => {
		const head = ['Stock Name', 'Quantity', 'Avg. Buy Price', 'Invested Value'];
		const map = guessColumns(head);
		expect(map).toMatchObject({ symbol: 0, qty: 1, price: 2, amount: 3 });
		const rows = rowsToTrades([['IRCTC', 20, '', '15,000']], [2], map);
		expect(rows[0].trade).toEqual({ symbol: 'IRCTC', date: '', side: 'buy', qty: 20, price: 750, charges: 0 });
		expect(rowsToTrades([['TOTAL', 20, 750]], [3], { symbol: 0, qty: 1, price: 2 })).toHaveLength(0);
		expect(rowsToTrades([['IRCTC', 'x', 750]], [9], { symbol: 0, qty: 1, price: 2 })[0]).toEqual({ row: 9, error: 'no quantity for IRCTC' });
	});

	it('takes the average cost, not the current price, as what you paid', () => {
		expect(guessColumns(['Instrument', 'Qty.', 'LTP', 'Avg. cost', 'Cur. val', 'P&L'])).toMatchObject({ symbol: 0, qty: 1, price: 3 });
		expect(guessColumns(['Company Name', 'Symbol', 'Current Price', 'Buy Price', 'Shares', 'Buy Date'])).toMatchObject({ symbol: 1, price: 3, qty: 4, date: 5 });
	});

	it('keeps sales of undated shares out of the tax', () => {
		const b = replay([t('buy', 'ITC', '', 10, 400), t('sell', 'ITC', '2026-06-01', 4, 500)]);
		expect(b.realized[0]).toMatchObject({ term: 'unknown', gain: 400, fy: '2026-27' });
		expect(taxForYear(b.realized, '2026-27')).toMatchObject({ unknown: 400, total: 0, shortGain: 0 });
		expect(holdings(b, '2026-06-02')[0]).toMatchObject({ qty: 6, undatedQty: 6, longQty: 0, nextLong: null });
	});
});

describe('one stock', () => {
	const trades = [t('buy', 'ITC', '2025-01-01', 10, 400, 10), t('buy', 'ITC', '2025-06-01', 10, 500), t('sell', 'ITC', '2025-08-01', 12, 520, 6), t('buy', 'OTHER', '2025-01-01', 1, 1)];
	it('sums what you bought, sold, booked and still hold', async () => {
		const { stockSummary } = await import('./stocks.ts');
		const s = stockSummary(trades, replay(trades), 'ITC');
		expect(s).toMatchObject({ held: 8, avgHeld: 500, invested: 4000, avgBought: 450, bought: 20, sold: 12, spent: 9010, received: 6234, firstBuy: '2025-01-01' });
		// 10 at 401 (charges in) and 2 at 500, sold at 520 less 0.5 a share in charges
		expect(s.booked).toBe(round(10 * (519.5 - 401) + 2 * (519.5 - 500)));
	});
	it('lists trades with the shares held after each', async () => {
		const { withRunning } = await import('./stocks.ts');
		expect(withRunning(trades, 'ITC').map((x) => [x.side, x.after])).toEqual([
			['buy', 10],
			['buy', 20],
			['sell', 8]
		]);
	});
});
const round = (n: number) => Math.round(n * 100) / 100;

describe('stop-loss', () => {
	const base = { armed: true, peak: null, setOn: '2026-11-01', firedAt: null, firedPrice: null };
	it('works out the level three ways', async () => {
		const { stopLevel } = await import('./stocks.ts');
		expect(stopLevel({ kind: 'price', value: 950, peak: null }, 1000)).toBe(950);
		expect(stopLevel({ kind: 'percent', value: 8, peak: null }, 1000)).toBe(920);
		expect(stopLevel({ kind: 'trailing', value: 10, peak: 1200 }, 1000)).toBe(1080);
		expect(stopLevel({ kind: 'percent', value: 120, peak: null }, 1000)).toBeNull();
	});
	it('fires once, then re-arms after a 1% recovery', async () => {
		const { checkStop } = await import('./stocks.ts');
		let s: import('./stocks.ts').Stop = { ...base, kind: 'price', value: 950 };
		let r = checkStop(s, 960, 1000, 'a');
		expect(r.fired).toBe(false);
		r = checkStop(r.stop, 949, 1000, 'b');
		expect(r).toMatchObject({ fired: true, stop: { armed: false, firedAt: 'b', firedPrice: 949 } });
		r = checkStop(r.stop, 940, 1000, 'c');
		expect(r.fired).toBe(false); // still below: no repeat
		r = checkStop(r.stop, 955, 1000, 'd');
		expect(r.stop.armed).toBe(false); // within 1% of the level
		r = checkStop(r.stop, 960, 1000, 'e');
		expect(r.stop.armed).toBe(true);
		s = r.stop;
		expect(checkStop(s, 950, 1000, 'f').fired).toBe(true); // at the level counts
	});
	it('a trailing stop follows the highest price', async () => {
		const { checkStop } = await import('./stocks.ts');
		let r = checkStop({ ...base, kind: 'trailing', value: 10 }, 100, 90, 'a');
		expect(r.level).toBe(90);
		r = checkStop(r.stop, 130, 90, 'b');
		expect(r).toMatchObject({ level: 117, stop: { peak: 130 } });
		r = checkStop(r.stop, 118, 90, 'c');
		expect(r.fired).toBe(false);
		r = checkStop(r.stop, 116, 90, 'd');
		expect(r).toMatchObject({ fired: true, level: 117 });
	});
});

describe('targets and the day', () => {
	it('a sell target fires on the way up, a buy target on the way down', async () => {
		const { checkTarget } = await import('./stocks.ts');
		const sell = { id: 'a', side: 'sell' as const, price: 3000, note: '', armed: true, firedAt: null, firedPrice: null };
		expect(checkTarget(sell, 2990, 'x').fired).toBe(false);
		const hit = checkTarget(sell, 3005, 'y');
		expect(hit).toMatchObject({ fired: true, target: { armed: false, firedPrice: 3005 } });
		expect(checkTarget(hit.target, 2985, 'z').target.armed).toBe(false); // within 1%
		expect(checkTarget(hit.target, 2960, 'z').target.armed).toBe(true);
		const buy = { ...sell, side: 'buy' as const, price: 2400 };
		expect(checkTarget(buy, 2410, 'x').fired).toBe(false);
		expect(checkTarget(buy, 2400, 'x').fired).toBe(true);
	});

	it('sums the day for your holdings', async () => {
		const { portfolioDay, dayLines } = await import('./stocks.ts');
		const d = portfolioDay(
			[
				{ symbol: 'A', qty: 10, invested: 1000 },
				{ symbol: 'B', qty: 5, invested: 1000 },
				{ symbol: 'C', qty: 1, invested: 50 }
			],
			{ A: { price: 110, prevClose: 100 }, B: { price: 190, prevClose: 200 } }
		);
		expect(d).toMatchObject({ value: 2050, prevValue: 2000, change: 50, changePct: 2.5, invested: 2000, gain: 50, up: 1, down: 1, missing: ['C'] });
		expect(d.best?.symbol).toBe('A');
		expect(d.worst?.symbol).toBe('B');
		expect(dayLines(d, 'today')).toEqual(['Your stocks are up ₹50 (+2.50%) today, worth ₹2,050.', '1 up, 1 down. Best: A +10.00%. Worst: B -5.00%.', 'Overall you are up ₹50 on ₹2,000 invested.']);
		expect(dayLines(portfolioDay([], {}), 'today')).toEqual([]);
	});
});
