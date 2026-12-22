// Hundreds of random changes to real files in random layouts, each compared with a plain list kept beside it.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import ExcelJS from 'exceljs';
import { beforeEach, describe, expect, it } from 'vitest';
import * as D from './data.ts';
import { resetHistory } from './history.ts';
import { colName } from './excel.ts';

let dir = '';
beforeEach(() => {
	resetHistory();
	D.resetData();
	dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stress-'));
	process.env.STOKBOOK_DIR = path.join(dir, 'data');
	resetHistory();
});
// a repeatable random, so a failure can be run again
const rng = (seed: number) => () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
const NAMES = ['TCS', 'M&M', 'BAJAJ-AUTO', 'L&TFH', 'ITC', 'Tata Motors', '3MINDIA', "O'REILLY"];

describe('random changes', () => {
	for (let seed = 1; seed <= 25; seed++)
		it(`layout ${seed}`, async () => {
			const r = rng(seed * 7919);
			const pick = <T>(a: T[]) => a[Math.floor(r() * a.length)];
			// columns in a random order, some missing, some that aren't ours, title rows above
			const cols = [{ k: 'symbol', h: pick(['Stock', 'Symbol', 'Company Name', 'Scrip']) }, { k: 'qty', h: pick(['Qty', 'Quantity', 'No. of shares', 'Shares']) }, { k: 'price', h: pick(['Avg. Price', 'Buy Price', 'Price', 'Average cost']) }];
			if (r() < 0.6) cols.push({ k: 'date', h: pick(['Date', 'Buy Date', 'Trade Date']) });
			if (r() < 0.5) cols.push({ k: 'side', h: pick(['Type', 'Buy/Sell', 'Trade Type']) });
			for (const h of ['LTP', 'Notes', 'Sector']) if (r() < 0.5) cols.push({ k: '', h });
			cols.sort(() => r() - 0.5);
			const csv = r() < 0.25;
			const file = path.join(dir, csv ? 'l.csv' : 'l.xlsx');
			const model: { symbol: string; side: string; qty: number; price: number }[] = [];
			const rows = Array.from({ length: Math.floor(r() * 6) + 1 }, () => {
				const t = { symbol: pick(NAMES).toUpperCase(), side: 'buy', qty: Math.ceil(r() * 100), price: Math.ceil(r() * 1e5) / 20 };
				model.push(t);
				return cols.map((c) => ({ symbol: t.symbol, qty: t.qty, price: t.price, date: csv ? '2025-03-04' : new Date('2025-03-04'), side: 'Buy' })[c.k] ?? (c.h === 'LTP' ? 99999 : 'x, "y"'));
			});
			if (csv) fs.writeFileSync(file, [cols.map((c) => c.h), ...rows].map((x) => x.map((v) => (/[",]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : v)).join(',')).join('\n'));
			else {
				const wb = new ExcelJS.Workbook();
				const ws = wb.addWorksheet('My & "list"');
				for (let i = Math.floor(r() * 3); i > 0; i--) ws.addRow([`Title ${i}`]);
				ws.addRow(cols.map((c) => c.h));
				ws.addRows(rows);
				fs.writeFileSync(file, Buffer.from(await wb.xlsx.writeBuffer()));
			}
			await D.chooseFile('list', file);
			const plain = () => D.trades().map((t) => ({ symbol: t.symbol, side: t.side, qty: t.qty, price: t.price }));
			expect(D.slotInfo('list').error).toBe(null);
			expect(plain()).toEqual(model);
			for (let i = 0; i < 12; i++) {
				if (r() < 0.7 || model.length < 2) {
					const t = { symbol: pick(NAMES), side: r() < 0.3 ? ('sell' as const) : ('buy' as const), qty: Math.ceil(r() * 50), price: Math.ceil(r() * 1e5) / 20 };
					await D.addTrade({ ...t, date: '2026-12-22', charges: r() < 0.3 ? 12.5 : 0 });
					model.push({ ...t, symbol: t.symbol.toUpperCase() });
				} else {
					const at = Math.floor(r() * model.length);
					await D.removeTrade(D.trades()[at].id);
					model.splice(at, 1);
				}
				expect(plain()).toEqual(model);
				expect(D.listProblems()).toEqual([]);
			}
		});

	it('many changes asked for at once all land', async () => {
		const s = await D.makeStarters(dir);
		await D.chooseFile('list', s.list);
		await Promise.all(Array.from({ length: 20 }, (_, i) => D.addTrade({ symbol: `S${i}`, date: '2026-12-22', side: 'buy', qty: i + 1, price: 10 })));
		expect(D.trades().map((t) => t.qty)).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
	});

	it('a sheet of 3,000 stocks is read quickly, and again only when it is saved', async () => {
		const f = path.join(dir, 'big.xlsx');
		const wb = new ExcelJS.Workbook();
		wb.addWorksheet('P').addRows([['SYMBOL', 'LTP', 'PREV. CLOSE', 'OPEN', 'HIGH', 'LOW', 'VOLUME'], ...Array.from({ length: 3000 }, (_, i) => [`S${i}`, 100 + i, 99 + i, 99 + i, 105 + i, 95 + i, 1000])]);
		fs.writeFileSync(f, Buffer.from(await wb.xlsx.writeBuffer()));
		let t = performance.now();
		await D.chooseFile('prices', f);
		expect(D.priceBook()!.rows.size).toBe(3000);
		expect(performance.now() - t).toBeLessThan(5000);
		t = performance.now();
		for (let i = 0; i < 100; i++) await D.refresh();
		expect(performance.now() - t).toBeLessThan(500);
	});
	it('names columns past Z', () => expect([0, 25, 26, 51, 52, 701, 702].map(colName)).toEqual(['A', 'Z', 'AA', 'AZ', 'BA', 'ZZ', 'AAA']));
});
