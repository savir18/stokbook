import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { deleteSql, engine, insertSql, readAccess, SCRIPT, updateSql, type Answer, type Order, type Table } from './access.ts';
import * as D from './data.ts';
import { resetHistory } from './history.ts';
import { holdings, replay } from '../stocks.ts';

const fix = (n: string) => path.join(import.meta.dirname, '../../../tests/fixtures', n);
const open = (n: string) => readAccess(n, fs.readFileSync(fix(n)));

describe('real Access files', () => {
	it('reads Access 2016: AutoNumber as the row number, currency as a number', () => {
		expect(open('currency.accdb')).toEqual([{ name: 'Table', cols: [{ name: 'ID', type: 'number', auto: true }, { name: 'Money', type: 'number', auto: false }], rows: [['ID', 'Money'], [1, 42]], nums: [0, 1] }]);
	});
	it('reads Access 97, with dates and yes/no fields', () => {
		const t = open('test.mdb')[0];
		expect(t.rows[2].slice(0, 6)).toEqual(['abcdefg', 'hijklmnop', 2, 222, 333333333, 444.555]);
		expect((t.rows[2][6] as Date).toISOString().slice(0, 10)).toBe('1974-09-21');
		expect(t.nums).toEqual([0, 1, 2]);
	});
	it('explains a password, and a file that is not a database', () => {
		expect(() => open('password.accdb')).toThrow(/has a password/);
		expect(() => readAccess('x.accdb', Buffer.from('nope'))).toThrow(/couldn't be read as an Access database/);
	});
	it('goes through the whole app: pick the file, pick the columns, see the values', async () => {
		const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'acc-'));
		process.env.STOKBOOK_DIR = path.join(dir, 'data');
		D.resetData();
		fs.copyFileSync(fix('test.mdb'), path.join(dir, 'mine.mdb'));
		await D.chooseFile('prices', path.join(dir, 'mine.mdb'));
		expect(D.slotInfo('prices').error).toMatch(/needs a column/);
		await D.setColumns('prices', 'Table1', { symbol: 'A', price: 'F' });
		expect(D.quote('ABCDEFG')?.price).toBe(444.555);
	});
});

describe('the orders sent to Access', () => {
	it('keeps every value apart from the SQL', () => {
		const o = insertSql('My trades', [{ name: 'Stock', arg: { type: 'text', value: "x'); DROP TABLE t; --" } }, { name: 'Qty', arg: { type: 'number', value: 5 } }]);
		expect(o).toEqual({ sql: 'INSERT INTO [My trades] ([Stock], [Qty]) VALUES (?, ?)', args: [{ type: 'text', value: "x'); DROP TABLE t; --" }, { type: 'number', value: 5 }] });
		expect(updateSql('P', [{ name: 'Price', arg: { type: 'number', value: 1 } }], { name: 'ID', arg: { type: 'number', value: 9 } }).sql).toBe('UPDATE [P] SET [Price] = ? WHERE [ID] = ?');
		expect(() => deleteSql('a] WHERE 1=1; [b', { name: 'ID', arg: { type: 'number', value: 1 } })).toThrow(/brackets/);
	});
	it('has nothing in the script that a command line could misread', () => expect(SCRIPT).not.toContain('"'));
	// on Windows: the real PowerShell must accept the script and answer in JSON. Without Access's engine it says so.
	it.runIf(process.platform === 'win32')('runs in Windows PowerShell', () => {
		const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', SCRIPT], { input: JSON.stringify({ file: 'C:\\no\\such.accdb', steps: [{ sql: 'DELETE FROM [x] WHERE [ID] = ?', args: [{ type: 'number', value: 1 }] }] }), encoding: 'utf8' });
		expect(['provider', 'sql']).toContain(JSON.parse(r.stdout.trim()).error);
	}, 60_000);
});

// A stand-in for Access's engine: the "database" is a JSON file, and the orders are carried out on it.
describe('changing a database', () => {
	const real = { ...engine };
	let file = '';
	let mode: Answer | null = null;
	type Db = { name: string; cols: Table['cols']; data: Record<string, unknown>[] }[];
	const load = (): Db => JSON.parse(fs.readFileSync(file, 'utf8'));
	const save = (db: Db) => fs.writeFileSync(file, JSON.stringify(db));
	beforeEach(() => {
		const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'acc-'));
		process.env.STOKBOOK_DIR = path.join(dir, 'data');
		D.resetData();
		resetHistory();
		file = path.join(dir, 'Shares.accdb');
		mode = null;
		const c = (name: string, type: 'text' | 'number' | 'date', auto = false) => ({ name, type, auto });
		save([
			{ name: 'Clients', cols: [c('Name', 'text')], data: [{ Name: 'x' }] },
			{ name: 'Trades', cols: [c('ID', 'number', true), c('Stock', 'text'), c('Trade Date', 'date'), c('Type', 'text'), c('Quantity', 'number'), c('Price', 'number'), c('Charges', 'number')], data: [{ ID: 7, Stock: 'TCS', 'Trade Date': '2026-01-05T00:00:00Z', Type: 'BUY', Quantity: 10, Price: 3000, Charges: 0 }, { ID: 9, Stock: 'TCS', 'Trade Date': '2026-01-05T00:00:00Z', Type: 'BUY', Quantity: 10, Price: 3000, Charges: 0 }] },
			{ name: 'Prices', cols: [c('Symbol', 'text'), c('Last Price', 'number'), c('Prev Close', 'number'), c('Updated', 'date')], data: [{ Symbol: 'TCS', 'Last Price': 3100, 'Prev Close': 3050, Updated: '2026-12-22T10:00:00Z' }] }
		]);
		engine.read = (_f, bytes) => (JSON.parse(bytes.toString()) as Db).map((t) => ({ name: t.name, cols: t.cols, rows: [t.cols.map((x) => x.name), ...t.data.map((r) => t.cols.map((x) => (x.type === 'date' && r[x.name] ? new Date(r[x.name] as string) : (r[x.name] ?? ''))))], nums: [0, ...t.data.map((r, i) => (t.cols.some((x) => x.auto) ? Number(r.ID) : i + 1))] }));
		engine.run = async (order: Order) => {
			if (mode) return mode;
			const db = load();
			let rows = 1;
			for (const o of order.steps) {
			const names = [...o.sql.matchAll(/\[([^\]]+)\]/g)].map((m) => m[1]);
			const t = db.find((x) => x.name === names[0])!;
			const val = (i: number) => (o.args[i].type === 'date' ? `${String(o.args[i].value).replace(' ', 'T')}Z` : o.args[i].value);
			rows = 1;
			if (o.sql.startsWith('INSERT')) t.data.push({ ...(t.cols.some((c) => c.auto) ? { ID: Math.max(0, ...t.data.map((r) => Number(r.ID))) + 1 } : {}), ...Object.fromEntries(names.slice(1).map((n, i) => [n, val(i)])) });
			else {
				const hit = t.data.filter((r) => r[names.at(-1)!] === val(o.args.length - 1));
				rows = hit.length;
				if (rows === 1) o.sql.startsWith('DELETE') ? t.data.splice(t.data.indexOf(hit[0]), 1) : names.slice(1, -1).forEach((n, i) => (hit[0][n] = val(i)));
			}
			if (rows !== 1) return { rows }; // nothing is saved unless every step was right
			}
			save(db);
			return { rows };
		};
	});
	afterEach(() => void Object.assign(engine, real));
	const held = () => holdings(replay(D.trades()), D.today()).map((h) => [h.symbol, h.qty]);

	it('finds the right tables by itself, both in one database', async () => {
		await D.chooseFile('list', file);
		await D.chooseFile('prices', file);
		expect([D.slotInfo('list').info?.sheet.name, D.slotInfo('prices').info?.sheet.name]).toEqual(['Trades', 'Prices']);
		expect([held(), D.quote('TCS')?.price, D.quote('TCS')?.changePct]).toEqual([[['TCS', 20]], 3100, 1.64]);
		expect(D.pricesAt()).toBe(Date.parse('2026-12-22T04:30:00Z'));
	});
	it('adds, sells and deletes the right record, even between two alike', async () => {
		await D.chooseFile('list', file);
		await D.addTrade({ symbol: 'itc', date: '2026-12-22', side: 'buy', qty: 5, price: 400.5 });
		await D.addTrade({ symbol: 'TCS', date: '2026-12-22', side: 'sell', qty: 4, price: 3100, charges: 9 });
		expect(load()[1].data.slice(2)).toEqual([{ ID: 10, Stock: 'ITC', 'Trade Date': '2026-12-22T00:00:00Z', Type: 'BUY', Quantity: 5, Price: 400.5, Charges: 0 }, { ID: 11, Stock: 'TCS', 'Trade Date': '2026-12-22T00:00:00Z', Type: 'SELL', Quantity: 4, Price: 3100, Charges: 9 }]);
		expect(held()).toEqual([['TCS', 16], ['ITC', 5]]);
		await D.removeTrade(D.trades()[1].id);
		expect(load()[1].data.map((r) => r.ID)).toEqual([7, 10, 11]);
		expect(fs.readdirSync(path.join(process.env.STOKBOOK_DIR!, 'backups'))).toHaveLength(3);
	});
	it('updates a price, and adds a stock that is not there', async () => {
		await D.chooseFile('prices', file);
		expect(await D.writePrice('TCS', '3,150')).toEqual({ price: 3150, added: false });
		expect(await D.writePrice('SBIN', 800)).toEqual({ price: 800, added: true });
		expect(load()[2].data.map((r) => [r.Symbol, r['Last Price']])).toEqual([['TCS', 3150], ['SBIN', 800]]);
	});
	it('says what to do when Access is missing, refuses, or lacks a column', async () => {
		await D.chooseFile('list', file);
		const add = () => D.addTrade({ symbol: 'ITC', date: '2026-12-22', side: 'sell', qty: 1, price: 1 });
		mode = { error: 'provider' };
		await expect(add()).rejects.toThrow(/Make this change in Access itself/);
		mode = { error: 'sql', detail: 'The field Broker cannot contain a Null value.' };
		await expect(add()).rejects.toThrow(/Broker cannot contain a Null value/);
		mode = { rows: 2 };
		await expect(add()).rejects.toThrow(/More than one record/);
		mode = null;
		const db = load();
		db[1].cols = db[1].cols.filter((c) => c.name !== 'Type');
		save(db);
		await new Promise((r) => setTimeout(r, 2600)); // it looks at the contents every 2.5 seconds
		await expect(add()).rejects.toThrow(/no Type column/);
		expect(held()).toEqual([['TCS', 20]]);
	});
	it('notices a change even when the file keeps its old time, as Windows can do while Access is open', async () => {
		await D.chooseFile('prices', file);
		const t = fs.statSync(file).mtime;
		const db = load();
		db[2].data[0]['Last Price'] = 3333;
		save(db);
		fs.utimesSync(file, t, t);
		await new Promise((r) => setTimeout(r, 2600));
		await D.refresh();
		expect(D.quote('TCS')?.price).toBe(3333);
	});
});
