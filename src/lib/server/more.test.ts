// Prices from the internet, adding many, editing, bringing back a copy, and month-by-month results.
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import ExcelJS from 'exceljs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { byMonth, type Point } from './chart.ts';
import * as D from './data.ts';
import { resetHistory } from './history.ts';
import { readState, saveSettings } from './settings.ts';
import { holdings, replay } from '../stocks.ts';

let dir = '';
let site: http.Server | null = null;
beforeEach(() => {
	dir = fs.mkdtempSync(path.join(os.tmpdir(), 'more-'));
	process.env.STOKBOOK_DIR = path.join(dir, 'data');
	D.resetData();
	resetHistory();
});
afterEach(() => {
	site?.close();
	site = null;
	delete process.env.STOKBOOK_NET_URL;
});
const csv = async (name: string, text: string) => {
	fs.writeFileSync(path.join(dir, name), text);
	await D.chooseFile('list', path.join(dir, name));
	return path.join(dir, name);
};
const held = () => holdings(replay(D.trades()), D.today()).map((h) => [h.symbol, h.qty, h.avg]);
const LIST = 'Stock,Date,Type,Quantity,Price,Charges\r\nTCS,2026-01-05,Buy,10,3000,5\r\nITC,2026-02-05,Buy,50,400,0\r\n';

describe('prices from the internet', () => {
	let price = 3100;
	let up = true;
	let asked: string[] = [];
	beforeEach(async () => {
		price = 3100;
		up = true;
		asked = [];
		site = http.createServer((q, r) => {
			const sym = decodeURIComponent(new URL(q.url!, 'http://x').pathname.split('/').pop()!);
			asked.push(sym);
			if (!up) return r.writeHead(500).end();
			if (sym !== 'TCS.NS') return r.writeHead(404).end('{}');
			r.end(JSON.stringify({ chart: { result: [{ meta: { regularMarketPrice: price, regularMarketTime: Math.floor(Date.now() / 1000) - 60, chartPreviousClose: 3000, fiftyTwoWeekHigh: 4000, fiftyTwoWeekLow: 2500, longName: 'Tata Consultancy' }, indicators: { quote: [{}] } }] } }));
		});
		await new Promise<void>((ok) => site!.listen(0, '127.0.0.1', ok));
		process.env.STOKBOOK_NET_URL = `http://127.0.0.1:${(site.address() as { port: number }).port}`;
	});
	it('needs no price file, asks only for your stocks, and leaves out what it cannot find', async () => {
		saveSettings({ priceFrom: 'internet' });
		await csv('l.csv', LIST);
		expect(D.quote('TCS')).toMatchObject({ price: 3100, change: 100, changePct: 3.33, high52: 4000, name: 'Tata Consultancy' });
		expect(D.quote('ITC')).toBeNull();
		expect([...new Set(asked)].sort()).toEqual(['ITC.NS', 'TCS.NS', '^BSESN', '^NSEI']);
		const n = asked.length;
		await D.refresh();
		expect(asked.length).toBe(n); // not again straight away
		await expect(D.writePrice('TCS', 5)).rejects.toThrow(/come from the internet/);
		D.watch('sbin', true);
		await D.refresh();
		await new Promise((r) => setTimeout(r, 200));
		expect(asked).toContain('SBIN.NS');
	});
	it('keeps the last prices when the internet goes, even after a restart', async () => {
		saveSettings({ priceFrom: 'internet' });
		await csv('l.csv', LIST);
		D.resetData();
		up = false;
		await D.refresh();
		expect(D.quote('TCS')?.price).toBe(3100);
	});
	it('says what is wrong when nothing can be fetched, and picking a file goes back to the file', async () => {
		up = false;
		saveSettings({ priceFrom: 'internet' });
		await csv('l.csv', LIST);
		await D.refresh();
		expect(D.slotInfo('prices').error).toMatch(/answered with an error \(500\)/);
		fs.writeFileSync(path.join(dir, 'p.csv'), 'Stock,Price\nTCS,3200\n');
		await D.chooseFile('prices', path.join(dir, 'p.csv'));
		expect([D.quote('TCS')?.price, D.slotInfo('prices').error]).toEqual([3200, null]);
	});
});

describe('many at once, corrections and copies', () => {
	it('adds several trades in one save, or none at all', async () => {
		const f = await csv('l.csv', LIST);
		await D.addTrades([{ symbol: 'SBIN', date: '2026-03-02', side: 'buy', qty: 5, price: 800 }, { symbol: 'TCS', date: '2026-03-03', side: 'sell', qty: 4, price: 3200, charges: 7 }]);
		expect(held()).toEqual([['ITC', 50, 400], ['TCS', 6, 3000.5], ['SBIN', 5, 800]]);
		const now = fs.readFileSync(f, 'utf8');
		await expect(D.addTrades([{ symbol: 'LT', date: '2026-03-02', side: 'buy', qty: 5, price: 800 }, { symbol: 'LT', date: '2026-03-02', side: 'buy', qty: 0, price: 1 }])).rejects.toThrow(/how many shares/);
		expect(fs.readFileSync(f, 'utf8')).toBe(now);
		expect(D.copies()).toHaveLength(1);
	});
	it('corrects one trade, writing only what differs, and leaves a formula alone', async () => {
		const wb = new ExcelJS.Workbook();
		const ws = wb.addWorksheet('Mine');
		ws.addRows([['Stock', 'Date', 'Qty', 'Price', 'Total amount'], ['TCS', '2026-01-05', 10, 3000], ['ITC', '2026-01-06', 5, 400]]);
		ws.getCell('E2').value = { formula: 'C2*D2', result: 30000 };
		const f = path.join(dir, 'l.xlsx');
		await wb.xlsx.writeFile(f);
		await D.chooseFile('list', f);
		const r = await D.editTrade(D.trades()[0].id, { symbol: 'TCS', date: '2026-01-07', side: 'buy', qty: 12, price: 3000 });
		expect(r.note).toMatch(/Total amount/);
		const back = new ExcelJS.Workbook();
		await back.xlsx.readFile(f);
		const s = back.worksheets[0];
		expect([s.getCell('C2').value, s.getCell('E2').formula, s.getCell('B2').value, s.getCell('A3').value]).toEqual([12, 'C2*D2', '2026-01-07', 'ITC']);
		expect(D.trades()[0]).toMatchObject({ qty: 12, date: '2026-01-07' });
		expect((await D.editTrade(D.trades()[1].id, { symbol: 'ITC', date: '2026-01-06', side: 'buy', qty: 5, price: 400 })).note).toMatch(/Nothing was different/);
		await expect(D.editTrade('2-gone', { symbol: 'ITC', date: '2026-01-06', side: 'buy', qty: 5, price: 400 })).rejects.toThrow(/changed since/);
		// turning a buy into a sale adds the Type column, and the others still count as buys
		await D.editTrade(D.trades()[1].id, { symbol: 'TCS', date: '2026-02-06', side: 'sell', qty: 5, price: 3300 });
		expect(held()).toEqual([['TCS', 7, 3000]]);
	});
	it('brings back an earlier copy, and that can be undone', async () => {
		const f = await csv('l.csv', LIST);
		await D.removeTrade(D.trades()[1].id);
		expect(held()).toHaveLength(1);
		const [c] = D.copies();
		await new Promise((r) => setTimeout(r, 5));
		await D.restoreCopy(c.id);
		expect(fs.readFileSync(f, 'utf8')).toBe(LIST);
		expect(held()).toHaveLength(2);
		await D.restoreCopy(D.copies()[0].id);
		expect(held()).toHaveLength(1);
		fs.writeFileSync(path.join(dir, '~$l.csv'), '');
		await expect(D.restoreCopy(c.id)).rejects.toThrow(/Close it there/);
		await expect(D.restoreCopy('../../settings.json')).rejects.toThrow(/no longer there/);
	});
	it('keeps notes, groups and the watchlist', () => {
		D.saveNote('TCS', ' strong cash ', 'IT  services');
		D.saveNote('INFY', '', 'it services');
		D.watch('nse:lt', true);
		D.watch('LT', true);
		expect(readState()).toMatchObject({ notes: { TCS: 'strong cash' }, groups: { TCS: 'IT services', INFY: 'IT services' }, watch: ['LT'] });
		D.watch('LT', false);
		D.saveNote('TCS', '', '');
		expect(readState()).toMatchObject({ notes: {}, watch: [] });
	});
});

it('month by month: money put in or taken out is not a gain', () => {
	const p = (d: string, value: number, invested: number, booked = 0): Point => ({ d, value, invested, booked, index: null });
	const points = [p('2026-01-10', 1000, 1000), p('2026-01-30', 1100, 1000), p('2026-02-27', 2150, 2000), p('2026-03-30', 600, 500, 300)];
	expect(byMonth(points, true)).toEqual([{ m: '2026-01', gain: 100, pct: 0.1 }, { m: '2026-02', gain: 50, pct: 50 / 2100 }, { m: '2026-03', gain: 250, pct: 250 / 2150 }]);
	expect(byMonth(points, false).map((x) => x.m)).toEqual(['2026-02', '2026-03']);
	expect(byMonth([], true)).toEqual([]);
});
