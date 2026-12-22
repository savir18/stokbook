import { describe, expect, it } from 'vitest';
import { cellTime, findPrice, findPriceHeader, guessPriceColumns, isIndex, marketOpen, readPrices, tradingDay } from './prices.ts';

const read = (rows: unknown[][]) => {
	const h = findPriceHeader(rows);
	return readPrices(rows, rows.map((_, i) => i + 1), Math.max(h, 0), guessPriceColumns(rows[Math.max(h, 0)].map(String)));
};

describe('the price sheet', () => {
	it('reads an NSE market-watch download', () => {
		const b = read([['Market watch'], ['SYMBOL', 'OPEN', 'HIGH', 'LOW', 'PREV. CLOSE', 'LTP', 'CHNG', '%CHNG', 'VOLUME (shares)', '52W H', '52W L'], ['TCS', '3,100.00', '3,150', '3,080', '3,090', '3,140.50', '50.5', '1.63', '12,34,567', '4,200', '2,900']]);
		expect(b.layout).toBe('now');
		expect(b.rows.get('TCS')).toMatchObject({ price: 3140.5, prevClose: 3090, open: 3100, high: 3150, low: 3080, volume: 1234567, high52: 4200, low52: 2900, row: 3 });
	});
	it('works out the previous close from a change or a percentage', () => {
		expect(read([['Stock', 'Price', 'Change'], ['ITC', 410, -10]]).rows.get('ITC')?.prevClose).toBe(420);
		expect(read([['Stock', 'CMP', 'Change %'], ['ITC', 420, 5]]).rows.get('ITC')?.prevClose).toBe(400);
		expect(read([['Stock', 'Price'], ['ITC', 420]]).rows.get('ITC')?.prevClose).toBe(null);
	});
	it('names stocks with no usable price (formula errors, blanks) and never treats them as zero', () => {
		const b = read([['Stock', 'Price'], ['ITC', 420], ['TCS', ''], ['INFY', '#N/A'], ['SBIN', 0]]);
		expect([...b.rows.keys()]).toEqual(['ITC']);
		expect(b.missing).toEqual(['TCS', 'INFY', 'SBIN']);
	});
	it('reads a history of stock, date and price', () => {
		const b = read([['Date', 'Symbol', 'Close'], ['18-Dec-2026', 'TCS', 3000], ['21-Dec-2026', 'TCS', 3060], ['21-Dec-2026', 'ITC', 400]]);
		expect(b.layout).toBe('history');
		expect(b.rows.get('TCS')).toMatchObject({ price: 3060, prevClose: 3000 });
		expect(b.bars.get('TCS')).toHaveLength(2);
	});
	it('reads a grid of dates by stock', () => {
		const b = read([['Date', 'TCS', 'ITC'], ['2026-12-18', 3000, 400], ['2026-12-21', 3060, '']]);
		expect(b.layout).toBe('grid');
		expect(b.rows.get('TCS')).toMatchObject({ price: 3060, prevClose: 3000 });
		expect(b.rows.get('ITC')?.price).toBe(400);
	});
	it('says what is wrong with a sheet it cannot use', () => {
		expect(() => read([['Foo', 'Bar'], ['a', 'b']])).toThrow(/needs a column for the stock/);
		expect(() => read([['Date', 'Open', 'High', 'Low', 'Close'], ['2026-12-18', 1, 2, 1, 2]])).toThrow(/no stock name/);
	});
	it('finds a stock by symbol, link or company name, but never guesses between two', () => {
		const b = read([['Symbol', 'Company Name', 'LTP'], ['RELIANCE', 'Reliance Industries Ltd', 2900], ['A1', 'Alpha Ltd', 1], ['A2', 'Alpha Limited', 2]]);
		expect(findPrice(b, 'RELIANCE', {})?.price).toBe(2900);
		expect(findPrice(b, 'RELIANCE INDUSTRIES', {})?.price).toBe(2900);
		expect(findPrice(b, 'RIL', {})).toBe(null);
		expect(findPrice(b, 'RIL', { RIL: 'RELIANCE' })?.price).toBe(2900);
		expect(findPrice(b, 'ALPHA', {})).toBe(null);
	});
	it('knows index rows', () => expect(['NIFTY 50', 'SENSEX', '^NSEI', 'TCS', 'NIFTYBEES'].map(isIndex)).toEqual([true, true, true, false, false]));
});

describe('times', () => {
	it('reads Excel times as Indian time', () => {
		expect(cellTime(new Date('2026-12-22T10:30:00Z'))).toBe(Date.parse('2026-12-22T05:00:00Z'));
		expect(cellTime('22/12/2026 2:15 PM')).toBe(Date.parse('2026-12-22T08:45:00Z'));
		expect(cellTime('22-Dec-2026')).toBe(Date.parse('2026-12-22T10:00:00Z'));
		expect(cellTime('soon')).toBe(null);
	});
	it('puts early-morning and weekend prices on the last trading day', () => {
		expect(tradingDay(Date.parse('2026-12-22T03:00:00Z'))).toBe('2026-12-21'); // Tue 08:30
		expect(tradingDay(Date.parse('2026-12-22T05:00:00Z'))).toBe('2026-12-22');
		expect(tradingDay(Date.parse('2026-12-20T06:00:00Z'))).toBe('2026-12-18'); // Sunday
		expect(tradingDay(Date.parse('2026-12-21T03:00:00Z'))).toBe('2026-12-18'); // Mon 08:30
		expect(marketOpen(Date.parse('2026-12-22T05:00:00Z'))).toBe(true);
		expect(marketOpen(Date.parse('2026-12-22T11:00:00Z'))).toBe(false);
	});
});
