import { describe, expect, it } from 'vitest';
import { compare, readBroker } from './broker.ts';
const sheet = (rows: unknown[][]) => [{ rows, nums: rows.map((_, i) => i + 1) }];
const csv = (t: string) => sheet(t.trim().split('\n').map((l) => l.split(',')));

describe('broker files', () => {
	it('Zerodha tradebook: fills of a day become one row at their average, F&O is left out', () => {
		const r = readBroker(csv(`symbol,isin,trade_date,exchange,segment,series,trade_type,auction,quantity,price,trade_id,order_id,order_execution_time
TCS,INE467B01029,2026-04-06,NSE,EQ,EQ,buy,false,4,3000,1,9,2026-04-06T09:20:11
TCS,INE467B01029,2026-04-06,NSE,EQ,EQ,buy,false,6,3010,2,9,2026-04-06T09:20:12
ITC,INE154A01025,2026-05-04,BSE,EQ,A,sell,false,20,410.5,3,10,2026-05-04T10:00:00
NIFTY26APR24000CE,,2026-04-06,NSE,FO,,buy,false,75,100,4,11,2026-04-06T09:30:00`))!;
		expect(r.found).toEqual([
			{ symbol: 'TCS', date: '2026-04-06', side: 'buy', qty: 10, price: 3006, charges: 0, fills: 2 },
			{ symbol: 'ITC', date: '2026-05-04', side: 'sell', qty: 20, price: 410.5, charges: 0, fills: 1 }
		]);
		expect([r.derivatives, r.problems]).toEqual([1, []]);
	});
	it('Groww order history: a title above the headings, the value instead of a price, cancelled orders', () => {
		const r = readBroker(sheet([['Name', 'X'], [], ['Order history for stocks'], ['Stock name', 'Symbol', 'ISIN', 'Type', 'Quantity', 'Value', 'Exchange', 'Exchange Order Id', 'Execution date and time', 'Order status'],
			['ITC LTD', 'ITC', 'INE154A01025', 'BUY', 5, 2052.5, 'NSE', '1200000001', '15-05-2026 10:20 AM', 'Executed'],
			['WIPRO LTD', 'WIPRO', 'INE075A01022', 'SELL', 3, 720, 'NSE', '1200000002', '16-05-2026 11:20 AM', 'Cancelled']]))!;
		expect(r.found).toEqual([{ symbol: 'ITC', date: '2026-05-15', side: 'buy', qty: 5, price: 410.5, charges: 0, fills: 1 }]);
		expect(r.notDone).toBe(1);
	});
	it('Upstox trades: the day is the Date column, not the time, and the price is not the strike', () => {
		const r = readBroker(csv(`Date,Company,Amount,Exchange,Segment,Scrip Code,Instrument Type,Strike Price,Expiry,Trade Num,Trade Time,Side,Quantity,Price
12-06-2026,TATA MOTORS LTD,6600.00,NSE,EQ,3456,Equity,,,123,10:15:12,Buy,10,660.00
12-06-2026,NIFTY,5000.00,NSE,FO,35001,European Call,24000,25-06-2026,124,10:15:12,Buy,75,66.00`))!;
		expect(r.found).toEqual([{ symbol: 'TATA MOTORS LTD', date: '2026-06-12', side: 'buy', qty: 10, price: 660, charges: 0, fills: 1 }]);
		expect(r.derivatives).toBe(1);
	});
	it('says so when a file is not a list of trades', () => {
		expect(readBroker(csv('Stock,Price\nTCS,3000'))).toBeNull();
		expect(readBroker(sheet([]))).toBeNull();
	});
	it('knows what the list already has', () => {
		const t = (o: object) => ({ id: 'x', symbol: 'TCS', date: '2026-04-06', side: 'buy' as const, qty: 10, price: 3006, charges: 0, ...o });
		const f = { symbol: 'TCS', date: '2026-04-06', side: 'buy' as const, qty: 10, price: 3006, charges: 0, fills: 2 };
		const s = (list: ReturnType<typeof t>[]) => compare([f], list).map((x) => [x.status, x.have])[0];
		expect(s([])).toEqual(['new', 0]);
		expect(s([t({ qty: 4 }), t({ qty: 6 })])).toEqual(['have', 10]);
		expect(s([t({ qty: 4 })])).toEqual(['part', 4]);
		expect(s([t({ date: '' })])).toEqual(['undated', 10]);
		expect(s([t({ side: 'sell' })])).toEqual(['new', 0]);
	});
});
