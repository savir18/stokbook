// The real thing: a database made by Microsoft's own Access engine, changed by the app through that engine, and
// read back. Runs only where the engine is (Windows, STOKBOOK_ACCESS=1); GitHub does this on every upload.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import * as D from './data.ts';
import { resetHistory } from './history.ts';
import { holdings, replay } from '../stocks.ts';

const ps = (script: string) => {
	const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `$ErrorActionPreference = 'Stop'; ${script}`], { encoding: 'utf8' });
	if (r.status) throw new Error(r.stderr || r.stdout);
	return r.stdout.trim();
};
describe.runIf(process.platform === 'win32' && process.env.STOKBOOK_ACCESS === '1')('a real Access database', () => {
	let file = '';
	const open = () => `$c = New-Object System.Data.OleDb.OleDbConnection 'Provider=Microsoft.ACE.OLEDB.16.0;Data Source=${file}'; $c.Open(); $q = $c.CreateCommand();`;
	const sql = (...list: string[]) => ps(`${open()} foreach ($s in @(${list.map((s) => `'${s.replace(/'/g, "''")}'`).join(', ')})) { $q.CommandText = $s; [void]$q.ExecuteNonQuery() }; $c.Close()`);
	const ask = (s: string) => ps(`${open()} $q.CommandText = '${s.replace(/'/g, "''")}'; $r = $q.ExecuteReader(); while ($r.Read()) { $v = @(); for ($i = 0; $i -lt $r.FieldCount; $i++) { if ($r[$i] -is [datetime]) { $v += $r[$i].ToString('yyyy-MM-dd') } else { $v += [string]$r[$i] } }; $v -join '|' }; $c.Close()`).split(/\r?\n/);
	const held = () => holdings(replay(D.trades()), D.today()).map((h) => [h.symbol, h.qty]);

	beforeAll(async () => {
		const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'real access '));
		process.env.STOKBOOK_DIR = path.join(dir, 'data');
		D.resetData();
		resetHistory();
		file = path.join(dir, 'My shares.accdb');
		ps(`$x = New-Object -ComObject ADOX.Catalog; [void]$x.Create('Provider=Microsoft.ACE.OLEDB.16.0;Data Source=${file};Jet OLEDB:Engine Type=5'); $x.ActiveConnection.Close()`);
		sql(
			'CREATE TABLE [My trades] ([ID] COUNTER PRIMARY KEY, [Stock] TEXT(50) NOT NULL, [Trade Date] DATETIME, [Type] TEXT(10), [Quantity] LONG, [Price] CURRENCY, [Charges] DOUBLE)',
			"INSERT INTO [My trades] ([Stock], [Trade Date], [Type], [Quantity], [Price], [Charges]) VALUES ('TCS', #2026-01-05#, 'BUY', 10, 3000.55, 5)",
			"INSERT INTO [My trades] ([Stock], [Trade Date], [Type], [Quantity], [Price], [Charges]) VALUES ('ITC', #2026-02-05#, 'BUY', 50, 400, 0)",
			'CREATE TABLE [Prices] ([Symbol] TEXT(50), [Last Price] CURRENCY, [Previous Close] CURRENCY, [Updated] DATETIME)',
			"INSERT INTO [Prices] VALUES ('TCS', 3100, 3050, #2026-12-22 10:00:00#)"
		);
		await D.chooseFile('list', file);
		await D.chooseFile('prices', file);
	}, 120_000);

	it('reads both tables', () => {
		expect([D.slotInfo('list').error, D.slotInfo('prices').error]).toEqual([null, null]);
		expect(held()).toEqual([['TCS', 10], ['ITC', 50]]);
		expect(D.quote('TCS')).toMatchObject({ price: 3100, prevClose: 3050 });
	});
	it('adds several trades in one go, with names that would break a careless program', async () => {
		await D.addTrades([{ symbol: "O'NEIL & CO", date: '2026-12-22', side: 'buy', qty: 5, price: 120.25 }, { symbol: 'TCS', date: '2026-12-23', side: 'sell', qty: 4, price: 3150.5, charges: 12.4 }]);
		expect(ask('SELECT * FROM [My trades] ORDER BY [ID]').slice(2)).toEqual(["3|O'NEIL & CO|2026-12-22|BUY|5|120.25|0", '4|TCS|2026-12-23|SELL|4|3150.5|12.4']);
		expect(held()).toEqual([['ITC', 50], ['TCS', 6], ["O'NEIL & CO", 5]]);
	}, 90_000);
	it('corrects one record and deletes another, and touches nothing else', async () => {
		await D.editTrade(D.trades().find((t) => t.symbol === 'ITC')!.id, { symbol: 'ITC', date: '2026-02-06', side: 'buy', qty: 55, price: 401.75 });
		await D.removeTrade(D.trades().find((t) => t.symbol.startsWith('O'))!.id);
		expect(ask('SELECT * FROM [My trades] ORDER BY [ID]')).toEqual(['1|TCS|2026-01-05|BUY|10|3000.55|5', '2|ITC|2026-02-06|BUY|55|401.75|0', '4|TCS|2026-12-23|SELL|4|3150.5|12.4']);
	}, 90_000);
	it('writes a price, and a stock that was not there', async () => {
		await D.writePrice('TCS', 3222.2);
		await D.writePrice('SBIN', 801);
		expect(ask('SELECT [Symbol], [Last Price] FROM [Prices] ORDER BY [Symbol]')).toEqual(['SBIN|801', 'TCS|3222.2']);
		expect(D.quote('TCS')?.price).toBe(3222.2);
	}, 90_000);
	it('saves none of a batch if Access refuses one of them', async () => {
		const before = ask('SELECT COUNT(*) FROM [My trades]');
		await expect(D.addTrades([{ symbol: 'LT', date: '2026-12-22', side: 'buy', qty: 1, price: 1 }, { symbol: 'X'.repeat(60), date: '2026-12-22', side: 'buy', qty: 1, price: 1 }])).rejects.toThrow(/didn't accept that change.*Nothing was changed/);
		expect(ask('SELECT COUNT(*) FROM [My trades]')).toEqual(before);
	}, 90_000);
	it('works while another program has the database open to share', async () => {
		const lock = file.replace(/accdb$/, 'laccdb');
		const p = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `$ErrorActionPreference = 'Stop'; $c = New-Object System.Data.OleDb.OleDbConnection 'Provider=Microsoft.ACE.OLEDB.16.0;Mode=Share Deny None;Data Source=${file}'; $c.Open(); $q = $c.CreateCommand(); $q.CommandText = 'SELECT * FROM [My trades]'; $r = $q.ExecuteReader(); [void]$r.Read(); 'open'; Start-Sleep 60`]);
		try {
			let said = '';
			p.stderr.on('data', (d) => (said += d));
			await new Promise<void>((ok, no) => {
				p.stdout.on('data', (d) => String(d).includes('open') && ok());
				p.on('exit', () => no(new Error(`it never opened: ${said}`)));
			});
			console.log('beside the database while it is open:', fs.readdirSync(path.dirname(file)).join(', '));
			await D.addTrade({ symbol: 'WIPRO', date: '2026-12-22', side: 'buy', qty: 7, price: 240 });
			expect(held()).toContainEqual(['WIPRO', 7]);
			await expect(D.restoreCopy(D.copies()[0].id)).rejects.toThrow(/open in (Access|another program)/);
			expect(held()).toContainEqual(['WIPRO', 7]);
		} finally {
			const gone = new Promise((r) => p.once('exit', r));
			p.kill();
			await gone;
			await new Promise((r) => setTimeout(r, 500));
			fs.rmSync(lock, { force: true }); // left behind by a program that was stopped, not closed
		}
	}, 120_000);
	it('brings back an earlier copy that Access can still open', async () => {
		await D.restoreCopy(D.copies().at(-1)!.id);
		expect(ask('SELECT [Stock] FROM [My trades] ORDER BY [ID]')).toEqual(['TCS', 'ITC']);
	}, 90_000);
});
