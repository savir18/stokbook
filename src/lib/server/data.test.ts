// The whole path with real files on disk: read, change, read again.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import ExcelJS from 'exceljs';
import JSZip from 'jszip';
import { beforeEach, describe, expect, it } from 'vitest';
import * as D from './data.ts';
import { resetHistory } from './history.ts';
import { readSettings, saveSettings } from './settings.ts';
import { holdings, replay } from '../stocks.ts';

let dir = '';
const at = (n: string) => path.join(dir, n);
async function book(file: string, sheets: Record<string, unknown[][]>, tweak?: (wb: ExcelJS.Workbook) => void) {
	const wb = new ExcelJS.Workbook();
	for (const [name, rows] of Object.entries(sheets)) wb.addWorksheet(name).addRows(rows as never);
	tweak?.(wb);
	fs.writeFileSync(at(file), Buffer.from(await wb.xlsx.writeBuffer()));
	// a new save always has a new time, even on a coarse clock
	const t = new Date(Date.now() + Math.floor(Math.random() * 1000));
	fs.utimesSync(at(file), t, t);
	return at(file);
}
const cells = async (file: string, sheet = 0) => {
	const wb = new ExcelJS.Workbook();
	await wb.xlsx.readFile(at(file));
	return wb.worksheets[sheet];
};
const held = () => holdings(replay(D.trades()), D.today()).map((h) => [h.symbol, h.qty, h.avg]);

beforeEach(() => {
	resetHistory();
	D.resetData();
	dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stocks-'));
	process.env.STOKBOOK_DIR = path.join(dir, 'data');
	resetHistory();
});

describe('your stock list', () => {
	it('adds a buy to a plain holdings list, in the look of the sheet, and leaves the rest alone', async () => {
		const f = await book('list.xlsx', { Mine: [['Stock', 'Qty', 'Avg price', 'Value'], ['TCS', 10, 3000], ['ITC', 50, 400]], Other: [['keep me']] }, (wb) => {
			const ws = wb.getWorksheet('Mine')!;
			ws.getCell('D2').value = { formula: 'B2*C2', result: 30000 };
			ws.getColumn(3).numFmt = '#,##0.00';
		});
		await D.chooseFile('list', f);
		expect(held()).toEqual([['TCS', 10, 3000], ['ITC', 50, 400]]);
		const r = await D.addTrade({ symbol: 'infy', date: '2026-12-22', side: 'buy', qty: '5', price: '1,500.50' });
		expect(r.note).toBe('Added the column Date to your list.');
		expect(held()).toContainEqual(['INFY', 5, 1500.5]);
		const ws = await cells('list.xlsx');
		expect([ws.getCell('A4').value, ws.getCell('B4').value, ws.getCell('C4').value, ws.getCell('E1').value]).toEqual(['INFY', 5, 1500.5, 'Date']);
		expect(ws.getCell('C4').numFmt).toBe('#,##0.00');
		expect((ws.getCell('E4').value as Date).toISOString().slice(0, 10)).toBe('2026-12-22');
		expect(ws.getCell('D2').formula).toBe('B2*C2');
		expect((await cells('list.xlsx', 1)).getCell('A1').value).toBe('keep me');
		expect(fs.readdirSync(path.join(dir, 'data', 'backups'))).toHaveLength(1);
	});

	it('records a sale as its own row, and old rows with an empty Type still count as buys', async () => {
		await D.chooseFile('list', await book('list.xlsx', { Mine: [['Stock', 'Qty', 'Avg price'], ['TCS', 10, 3000]] }));
		await D.addTrade({ symbol: 'TCS', date: '2026-12-22', side: 'sell', qty: 4, price: 3100, charges: 12 });
		expect(readSettings().blankSide).toBe('buy');
		expect(held()).toEqual([['TCS', 6, 3000]]);
		expect(replay(D.trades()).realized[0]).toMatchObject({ gain: 388, term: 'unknown' });
	});

	it('writes sides and dates the way the list already does', async () => {
		await D.chooseFile('list', await book('t.xlsx', { T: [['symbol', 'trade_date', 'trade_type', 'quantity', 'price'], ['TCS', '01/04/2026', 'BUY', 10, 3000]] }));
		await D.addTrade({ symbol: 'TCS', date: '2026-12-22', side: 'sell', qty: 1, price: 3100 });
		const ws = await cells('t.xlsx');
		expect([ws.getCell('C3').value, ws.getCell('B3').value]).toEqual(['SELL', '2026-12-22']);
		expect(D.trades().at(-1)).toMatchObject({ side: 'sell', date: '2026-12-22' });
	});

	it('grows an Excel table when a row is added under it', async () => {
		const f = await book('table.xlsx', { T: [] }, (wb) => wb.getWorksheet('T')!.addTable({ name: 'Mine', ref: 'A1', headerRow: true, columns: [{ name: 'Stock' }, { name: 'Date' }, { name: 'Quantity' }, { name: 'Price' }], rows: [['TCS', new Date('2026-01-05'), 10, 3000]] }));
		await D.chooseFile('list', f);
		await D.addTrade({ symbol: 'ITC', date: '2026-12-22', side: 'buy', qty: 1, price: 400 });
		const zip = await JSZip.loadAsync(fs.readFileSync(f));
		expect(await zip.file('xl/tables/table1.xml')!.async('string')).toContain('ref="A1:D3"');
		expect(held()).toHaveLength(2);
	});

	it('clears a removed trade without moving other rows, and refuses a row that changed meanwhile', async () => {
		const f = await book('list.xlsx', { T: [['Stock', 'Qty', 'Price'], ['TCS', 10, 3000], ['ITC', 5, 400]] });
		await D.chooseFile('list', f);
		const [tcs, itc] = D.trades();
		await D.removeTrade(tcs.id);
		expect(held()).toEqual([['ITC', 5, 400]]);
		expect((await cells('list.xlsx')).getCell('A3').value).toBe('ITC');
		await book('list.xlsx', { T: [['Stock', 'Qty', 'Price'], [], ['ITC', 7, 400]] });
		await expect(D.removeTrade(itc.id)).rejects.toThrow(/changed since/);
	});

	it('reads a list again after it is saved, and keeps the last good copy when it breaks', async () => {
		const f = await book('list.xlsx', { T: [['Stock', 'Qty', 'Price'], ['TCS', 10, 3000]] });
		await D.chooseFile('list', f);
		await book('list.xlsx', { T: [['Stock', 'Qty', 'Price'], ['TCS', 25, 3000]] });
		await D.refresh();
		expect(held()).toEqual([['TCS', 25, 3000]]);
		fs.writeFileSync(f, 'half a file');
		await D.refresh();
		expect(held()).toEqual([['TCS', 25, 3000]]);
		expect(D.slotInfo('list').error).toMatch(/couldn't be read/);
		await expect(D.addTrade({ symbol: 'ITC', date: '2026-12-22', side: 'buy', qty: 1, price: 1 })).rejects.toThrow(/couldn't be read/);
		expect(fs.readFileSync(f, 'utf8')).toBe('half a file');
		fs.rmSync(f);
		await D.refresh();
		expect(D.slotInfo('list').error).toMatch(/moved or renamed/);
	});

	it('works with a CSV list too', async () => {
		fs.writeFileSync(at('l.csv'), 'Stock,Date,Type,Qty,Price\r\n"M&M",2026-01-05,Buy,3,"2,900.00"\r\n');
		await D.chooseFile('list', at('l.csv'));
		await D.addTrade({ symbol: 'ITC', date: '2026-12-22', side: 'buy', qty: 2, price: 400 });
		expect(fs.readFileSync(at('l.csv'), 'utf8')).toBe('Stock,Date,Type,Qty,Price\r\nM&M,2026-01-05,Buy,3,"2,900.00"\r\nITC,2026-12-22,Buy,2,400\r\n');
	});

	it('says plainly which files it cannot use', async () => {
		fs.writeFileSync(at('old.xls'), 'x');
		await expect(D.chooseFile('list', at('old.xls'))).rejects.toThrow(/Save As/);
		await expect(D.chooseFile('list', at('nope.xlsx'))).rejects.toThrow(/no file/);
	});
});

describe('your price sheet', () => {
	const list = () => book('list.xlsx', { T: [['Stock', 'Qty', 'Price', 'Date'], ['TCS', 10, 3000, '2025-01-10']] });
	it('fires a stop-loss once when a new price reaches it', async () => {
		await D.chooseFile('list', await list());
		await D.chooseFile('prices', await book('p.xlsx', { P: [['Stock', 'LTP'], ['TCS', 3100]] }));
		D.setStop('TCS', 'percent', '5');
		D.addTarget('TCS', 'sell', 3300, 'half');
		expect(D.checkAlerts()).toEqual([]);
		await book('p.xlsx', { P: [['Stock', 'LTP'], ['TCS', 2840]] });
		await D.refresh();
		const a = D.checkAlerts();
		expect(a.map((x) => x.title)).toEqual(['TCS hit your stop-loss']);
		expect(a[0].body).toContain('loss of ₹1,600');
		expect(D.checkAlerts()).toEqual([]);
		await book('p.xlsx', { P: [['Stock', 'LTP'], ['TCS', 3310]] });
		await D.refresh();
		expect(D.checkAlerts().map((x) => x.title)).toEqual(['TCS reached your sell target']);
	});

	it('builds a chart from the prices it has seen', async () => {
		const mk = (d: string, p: number) => book('p.xlsx', { P: [['Stock', 'LTP', 'Time'], ['TCS', p, d]] });
		await D.chooseFile('prices', await mk('2026-12-18 14:00', 3000));
		for (const [d, p] of [['2026-12-21 10:00', 3050], ['2026-12-21 11:00', 3020], ['2026-12-21 15:00', 3090]] as const) {
			await mk(d, p);
			await D.refresh();
		}
		expect(D.history('TCS', 'max').map((c) => [c.o, c.h, c.l, c.c])).toEqual([[3000, 3000, 3000, 3000], [3050, 3090, 3020, 3090]]);
		expect(D.history('TCS', '1d')).toHaveLength(3);
		expect(D.quote('TCS')).toMatchObject({ price: 3090, prevClose: 3000, changePct: 3, prevKnown: true, high52: null });
	});

	it('types a price into the sheet, adds a missing stock, and leaves formulas alone', async () => {
		await D.chooseFile('prices', await book('p.xlsx', { P: [['Stock', 'Price'], ['TCS', 3000], ['ITC', 0]] }, (wb) => (wb.getWorksheet('P')!.getCell('B3').value = { formula: '400+1', result: 401 })));
		expect(await D.writePrice('TCS', '3,111')).toEqual({ price: 3111, added: false });
		expect(D.quote('TCS')?.price).toBe(3111);
		expect(await D.writePrice('SBIN', 800)).toEqual({ price: 800, added: true });
		expect(D.quote('SBIN')?.price).toBe(800);
		await expect(D.writePrice('ITC', 5)).rejects.toThrow(/formula/);
		expect(D.quote('ITC')?.price).toBe(401);
	});

	it('warns about old prices only while the market is open, and after the morning has settled', async () => {
		await D.chooseFile('prices', await book('p.xlsx', { P: [['Stock', 'LTP', 'Time'], ['TCS', 1, '2026-12-22 10:00']] }));
		const f = (t: string) => D.freshness(Date.parse(`2026-12-22T${t}:00+05:30`));
		expect(f('10:10').stale).toBe(false);
		expect(f('10:20')).toMatchObject({ stale: true, minutes: 20, open: true });
		expect(f('16:00').stale).toBe(false);
		expect(D.freshness(Date.parse('2026-12-23T09:20:00+05:30')).stale).toBe(false);
	});

	it('remembers columns by heading, so a new column in Excel does no harm', async () => {
		await D.chooseFile('prices', await book('p.xlsx', { P: [['Stock', 'Mine', 'Price'], ['TCS', 5, 9]] }));
		await D.setColumns('prices', 'P', { symbol: 'Stock', price: 'Mine' });
		expect(D.quote('TCS')?.price).toBe(5);
		await book('p.xlsx', { P: [['Stock', 'New', 'Mine', 'Price'], ['TCS', 1, 6, 9]] });
		await D.refresh();
		expect(D.quote('TCS')?.price).toBe(6);
	});

	it('makes empty starter files that work straight away', async () => {
		const s = await D.makeStarters(at('new'));
		await D.chooseFile('list', s.list);
		await D.chooseFile('prices', s.prices);
		expect([D.slotInfo('list').error, D.slotInfo('prices').error]).toEqual([null, null]);
		await D.addTrade({ symbol: 'TCS', date: '2026-12-22', side: 'buy', qty: 2, price: 3000 });
		await D.writePrice('TCS', 3050);
		expect(held()).toEqual([['TCS', 2, 3000]]);
		expect(D.quote('TCS')?.price).toBe(3050);
	});

	it('takes the price sheet, not the trades, whichever comes first in the workbook', async () => {
		const f = await book('one.xlsx', { Trades: [['Stock', 'Qty', 'Price'], ['TCS', 2, 3000]], Live: [['Stock', 'LTP'], ['TCS', 3100]] });
		await D.chooseFile('prices', f);
		expect(D.quote('TCS')?.price).toBe(3100);
	});

	it('both sheets can sit in one workbook', async () => {
		const f = await book('one.xlsx', { Prices: [['Stock', 'LTP'], ['TCS', 3100]], Holdings: [['Stock', 'Quantity', 'Avg cost'], ['TCS', 2, 3000]] });
		await D.chooseFile('list', f);
		await D.chooseFile('prices', f);
		expect([held(), D.quote('TCS')?.price]).toEqual([[['TCS', 2, 3000]], 3100]);
		await D.writePrice('TCS', 3200);
		expect(D.slotInfo('list').error).toBe(null);
	});
	void saveSettings;
});
