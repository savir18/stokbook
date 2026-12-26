// Goes through the whole app in a real browser with real Excel files.   npm run e2e   (after npm run build)
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import ExcelJS from 'exceljs';
import { chromium } from 'playwright';
import { PRICES, writeList, writePrices } from '../sample.mjs';
import { start } from './prices-server.mjs';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'stokbook-e2e-'));
const dir = path.join(root, 'Documents and investments', 'Shares held with the family since 2019'); // as long as real paths get
fs.mkdirSync(dir, { recursive: true });
const shots = process.env.SHOTS;
if (shots) fs.mkdirSync(shots, { recursive: true });
const list = path.join(dir, 'My stocks.xlsx');
const prices = path.join(dir, 'Stock prices.xlsx');
await writeList(list);
await writePrices(prices);
const site = await start();
const PORT = 47391;
const base = `http://127.0.0.1:${PORT}`;
const TOKEN = 'e2e-token';
const server = spawn(process.execPath, ['build'], { env: { ...process.env, PORT, HOST: '127.0.0.1', ORIGIN: base, STOKBOOK_DIR: path.join(dir, 'data'), STOKBOOK_TOKEN: TOKEN, STOKBOOK_NET_URL: site.url, STOKBOOK_STARTERS: dir, BODY_SIZE_LIMIT: '64M' }, stdio: ['ignore', 'pipe', 'pipe'] });
let log = '';
server.stdout.on('data', (d) => (log += d));
server.stderr.on('data', (d) => (log += d));
for (let i = 0; i < 100 && !(await fetch(base).catch(() => null)); i++) await new Promise((r) => setTimeout(r, 100));

const browser = await chromium.launch({ channel: process.env.CI ? undefined : 'chrome' });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, timezoneId: 'Asia/Kolkata' });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(`${page.url()} ${e.message}`));
page.on('console', (m) => m.type() === 'error' && !/status of (400|429|401)/.test(m.text()) && errors.push(`${page.url()} ${m.text()}`));
page.on('dialog', (d) => d.accept());
const shot = async (name) => shots && (await page.waitForTimeout(350), page.screenshot({ path: path.join(shots, `${name}.png`), fullPage: true }));
const text = (sel = 'main') => page.locator(sel).first().innerText();
const has = async (re, sel) => { for (let i = 0; i < 60; i++) { if (re.test((await text(sel).catch(() => '')).replace(/\s+/g, ' '))) return; await page.waitForTimeout(100); } assert.match((await text(sel)).replace(/\s+/g, ' '), re); };
const tick = () => fetch(`${base}/api/tick`, { headers: { 'x-app-token': TOKEN } }).then((r) => r.json());
const cells = async (f) => { const wb = new ExcelJS.Workbook(); await wb.xlsx.readFile(f); return wb.worksheets[0]; };
let n = 0;
const step = async (name, fn) => { try { await fn(); n++; console.log(`ok   ${name}`); } catch (e) { await page.screenshot({ path: path.join(shots ?? dir, 'FAILED.png'), fullPage: true }).catch(() => {}); console.log(`FAIL ${name}\n${e.stack}\n--- server\n${log.slice(-2000)}`); process.exitCode = 1; throw e; } };

try {
	await step('first start asks for a login, and checks it', async () => {
		await page.goto(base);
		assert.equal(new URL(page.url()).pathname, '/welcome');
		await page.fill('[name=username]', 'tester');
		await page.fill('[name=password]', 'correct horse');
		await page.fill('[name=again]', 'different one');
		await page.click('text=Create login');
		await has(/don't match/);
		await shot('01-welcome');
		await page.fill('[name=again]', 'correct horse');
		await page.click('text=Create login');
		await page.waitForURL('**/setup');
	});
	await step('nothing is served without the login', async () => {
		for (const p of ['/', '/api/chart?sym=TCS', '/api/backup', '/api/tax?fy=2026-27', '/deposits', '/api/checks']) {
			const r = await fetch(base + p, { redirect: 'manual' });
			assert.ok([401, 303].includes(r.status), `${p} ${r.status}`);
		}
		assert.equal((await fetch(`${base}/api/tick`)).status, 403);
		assert.equal((await fetch(`${base}/lock?/login`, { method: 'POST', headers: { origin: 'https://evil.example', 'content-type': 'application/x-www-form-urlencoded' }, body: 'username=a' })).status, 403);
	});
	await step('choosing the two files', async () => {
		const box = page.locator('input[name=path]');
		await box.nth(0).fill(path.join(dir, 'nothing.xlsx'));
		await page.locator('button:text-is("Use")').nth(0).click();
		await has(/There is no file at/);
		await box.nth(0).fill(`"${list}"`);
		await page.locator('button:text-is("Use")').nth(0).click();
		await has(/11 rows read/);
		await box.nth(1).fill(prices);
		await page.locator('button:text-is("Use")').nth(1).click();
		await has(/14 prices read/);
		await shot('02-setup');
		await page.click('text=Open my stocks');
		await page.waitForURL(base + '/');
	});
	await step('holdings add up', async () => {
		await has(/Holdings/);
		const qty = { TCS: 16, INFY: 25, ITC: 150, HDFCBANK: 30, SUNPHARMA: 20, 'M&M': 10, TATAPOWER: 60 };
		const px = Object.fromEntries(PRICES.map((p) => [p[0], p[1]]));
		const worth = Object.entries(qty).reduce((s, [k, q]) => s + q * px[k], 0);
		await has(new RegExp(`Worth now ₹${worth.toLocaleString('en-IN', { maximumFractionDigits: 0 })}`));
		await has(/split or bonus: Row 6: HDFCBANK/);
		await shot('03-holdings');
	});
	await step('adding a buy writes it into the Excel list', async () => {
		await page.goto(`${base}/?tab=trades`);
		await page.fill('form[action="?/buy"] [name=symbol]', 'sbin');
		await page.fill('form[action="?/buy"] [name=qty]', '25');
		await page.fill('form[action="?/buy"] [name=price]', '801.25');
		await page.click('form[action="?/buy"] button');
		await has(/Added to row 13 of your list: bought 25 SBIN/);
		const ws = await cells(list);
		assert.deepEqual([ws.getCell('A13').value, ws.getCell('C13').value, ws.getCell('D13').value, ws.getCell('E13').value], ['SBIN', 'Buy', 25, 801.25]);
		assert.ok(ws.getCell('B13').value instanceof Date);
		await shot('04-trades');
	});
	await step('selling: too many is refused, a preview shows the tax, the sale is written', async () => {
		await page.goto(`${base}/?tab=sell&sym=ITC`);
		await page.fill('[name=qty]', '999');
		await page.fill('[name=price]', '340');
		await page.click('button:text-is("Preview")');
		await has(/sells 849 more ITC than you held/);
		assert.equal(await page.locator('text=Confirm sale').count(), 0);
		await page.fill('[name=qty]', '50');
		await page.click('button:text-is("Preview")');
		await has(/Gain on this sale \+₹1,088/);
		await shot('05-sell');
		await page.click('text=Confirm sale');
		await has(/Sale added to row 14/);
		assert.equal((await cells(list)).getCell('C14').value, 'Sell');
	});
	await step('removing a trade clears its row', async () => {
		await page.goto(`${base}/?tab=trades`);
		await page.locator('tr', { hasText: 'SBIN' }).locator('text=Remove').click();
		await has(/Removed from your list: buy of 25 SBIN/);
		assert.equal((await cells(list)).getCell('A13').value ?? null, null);
		assert.equal((await cells(list)).getCell('A14').value, 'ITC');
	});
	await step('correcting a trade, and bringing back an earlier copy', async () => {
		await page.locator('tr', { hasText: 'SUNPHARMA' }).locator('text=Edit').click();
		await page.fill('form[action="?/edit"] [name=qty]', '22');
		await page.click('form[action="?/edit"] button:text-is("Save")');
		await has(/Corrected in your list: buy of 22 SUNPHARMA/);
		assert.equal((await cells(list)).getCell('D7').value, 22);
		await shot('17-trades-edit');
		await page.goto(`${base}/settings`);
		await page.locator('li', { hasText: 'My stocks.xlsx' }).first().locator('text=Bring back').click();
		await has(/My stocks\.xlsx is back to how it was/);
		assert.equal((await cells(list)).getCell('D7').value, 20);
	});
	await step('importing a broker file adds only what is missing', async () => {
		await page.goto(`${base}/import`);
		const f = path.join(dir, 'tradebook.csv');
		fs.writeFileSync(f, 'symbol,isin,trade_date,exchange,segment,series,trade_type,auction,quantity,price,trade_id,order_id,order_execution_time\nTCS,X,2024-02-12,NSE,EQ,EQ,buy,false,12,2050,1,1,2024-02-12T10:00:00\nWIPRO,X,2026-08-03,NSE,EQ,EQ,buy,false,30,230,2,2,2026-08-03T10:00:00\nWIPRO,X,2026-08-03,NSE,EQ,EQ,buy,false,10,234,3,2,2026-08-03T10:00:01\nNIFTY26AUGFUT,X,2026-08-03,NSE,FO,,buy,false,75,24000,4,3,2026-08-03T10:00:01\n');
		await page.setInputFiles('input[type=file]', path.join(dir, 'Stock prices.xlsx'));
		await has(/doesn't look like a trade history/);
		await page.setInputFiles('input[type=file]', f);
		await has(/2 trades in shares\. 1 already in your list\. 1 F&O/);
		await has(/3 Aug 2026 WIPRO ?new to your list Buy 40 ₹231\.00/);
		await shot('18-import');
		await page.click('text=Add 1 to your list');
		await has(/Added 1 trade to your list/);
		const ws = await cells(list);
		assert.deepEqual([ws.getCell('A15').value, ws.getCell('D15').value, ws.getCell('E15').value], ['WIPRO', 40, 231]);
		await page.setInputFiles('input[type=file]', f);
		await has(/already has every trade in this file/);
	});
	await step('watchlist and planning a buy', async () => {
		await page.goto(`${base}/watchlist`);
		for (const s of ['titan', 'LT']) { await page.fill('[name=symbol]', s); await page.click('button:text-is("Watch")'); await has(new RegExp(`Watching ${s.toUpperCase()}`)); }
		await has(/TITAN .*₹3,460\.10/);
		await page.locator('tr', { hasText: 'TITAN' }).locator('text=Plan a buy').click();
		await page.waitForURL('**/plan?sym=TITAN');
		await page.waitForTimeout(300);
		await page.click('text=What I could lose');
		await page.fill('input[placeholder="e.g. 2,000"]', '2,000');
		await has(/needs a stop-loss/);
		const f = page.locator('label', { hasText: 'Stop-loss' }).locator('input');
		await f.fill('3300');
		await page.locator('label', { hasText: 'Sell target' }).locator('input').fill('3900');
		await has(/Buy 12 shares of TITAN It costs ₹41,521/);
		await has(/2\.7× what you could lose/);
		await shot('19-plan');
		await page.click('text=Remind me at these prices');
		await has(/Set for TITAN: stop-loss ₹3300 and sell target ₹3900/);
		await page.click('text=I bought it: add the trade');
		await page.waitForURL('**/?tab=trades&**');
		assert.equal(await page.inputValue('form[action="?/buy"] [name=qty]'), '12');
		await page.goto(`${base}/watchlist`);
		await has(/Sell ₹3,900\.00/);
		await shot('20-watchlist');
	});
	await step('notes and groups', async () => {
		for (const [s, g] of [['INFY', 'IT'], ['TCS', 'it'], ['HDFCBANK', 'Banks']]) {
			await page.goto(`${base}/stock/${s}`);
			await page.fill('[name=note]', `Why I hold ${s}`);
			await page.fill('[name=group]', g);
			await page.click('text=Save notes');
			await has(/Notes saved/);
		}
		await page.goto(`${base}/charts`);
		await page.click('text=By group');
		await has(/IT ₹[\d,]+ \d+%/);
	});
	await step('a stock page: every chart kind, overlays, target, stop-loss', async () => {
		await page.goto(`${base}/stock/TCS`);
		await page.waitForSelector('main canvas');
		for (const r of ['Today', 'Week', 'Month', 'Quarter', '3 years', '5 years', 'All', 'Year']) { await page.locator('[aria-label="Time range"] button', { hasText: new RegExp(`^${r}$`) }).click(); await page.waitForTimeout(120); }
		for (const k of ['Line', 'Candles', 'Heikin-Ashi', 'Bars', 'vs my cost', 'Area', 'Candles']) { await page.locator('[aria-label="Chart type"] button', { hasText: new RegExp(`^${k}$`) }).click(); await page.waitForTimeout(80); }
		for (const l of ['Bollinger bands', 'SuperTrend', '50-day average']) await page.locator('label', { hasText: l }).locator('input').check();
		const pane = page.locator('label', { hasText: 'Below' }).locator('select');
		await pane.selectOption('macd');
		await page.waitForTimeout(150);
		await pane.selectOption('rsi');
		await page.fill('form[action="?/addTarget"] [name=price]', '2700');
		await page.click('text=Add target');
		await has(/Target set: sell at ₹2,700/);
		await page.fill('form[action="?/stop"] [name=value]', '5');
		await page.click('text=Set reminder');
		await has(/Stop-loss set/);
		await has(/What the prices show/);
		await has(/Momentum \(RSI\)/);
		await shot('06-stock');
	});
	await step('saving new prices in Excel updates the open page and sets off the alert once', async () => {
		await page.goto(`${base}/stock/TCS`);
		await tick();
		await writePrices(prices, PRICES.map((p) => (p[0] === 'TCS' ? ['TCS', 2712.3, 2513.7] : p)));
		await has(/₹2,712\.30 /);
		const a = await tick();
		await has(/target of ₹2,700\.00 reached on/);
		assert.ok(a.notes.some((x) => /TCS reached your sell target/.test(x.title)), JSON.stringify(a));
		assert.equal((await tick()).notes.filter((x) => /TCS/.test(x.title)).length, 0);
	});
	await step('typing a price writes it into the price sheet', async () => {
		await page.goto(base);
		await page.locator('tr', { hasText: 'ITC' }).locator('button[title^="Type a price"]').click();
		await page.fill('[aria-label="Price of ITC"]', '301.5');
		await page.click('button:text-is("Save")');
		await has(/ITC is now ₹301\.5 in your price file/);
		assert.equal((await cells(prices)).getCell('B6').value, 301.5);
	});
	await step('the tax return', async () => {
		await page.goto(`${base}/?tab=tax`);
		await has(/FY 2026-27/);
		await has(/Dividends you should have received/);
		await has(/150 × ₹7\.85/);
		await page.locator('form[action="?/taxInput"]').first().locator('[name=otherIncome]').fill('100000');
		await page.locator('form[action="?/taxInput"] button').first().click();
		await has(/worked out again/);
		const csv = await (await ctx.request.get(`${base}/api/tax?fy=2026-27`)).text();
		assert.match(csv, /INFY,Long-term,2023-11-20,2026-07-14,15/);
		await shot('07-tax');
	});
	await step('charts for the whole portfolio', async () => {
		await page.goto(`${base}/charts`);
		await has(/Your yearly return [+−]\d/);
		await has(/Same money in the Nifty 50/);
		await has(/Month by month .* 2026 [+−]?₹/);
		await page.locator('[aria-label="Time range"]').first().locator('text=3 years').click();
		await page.waitForTimeout(500);
		await page.fill('[aria-label="Add a stock to compare"]', 'NIFTY 50');
		await page.keyboard.press('Enter');
		await page.waitForTimeout(500);
		await shot('08-charts');
	});
	await step('the statement prints without the menus', async () => {
		await page.goto(`${base}/statement`);
		await has(/Statement of investments/);
		await has(/Shares sold in FY 2026-27/);
		await shot('21-statement');
		await page.emulateMedia({ media: 'print' });
		assert.equal(await page.locator('.app-sidebar').isVisible(), false);
		if (shots) await page.pdf({ path: path.join(shots, 'statement.pdf'), preferCSSPageSize: true });
		await page.emulateMedia({ media: 'screen' });
	});
	await step('market today', async () => {
		await page.goto(`${base}/?tab=movers`);
		await has(/Other gainers/);
		await has(/Everything in your price file/);
		await page.click('th >> text=Price');
		await page.fill('[aria-label="Find a stock"]', 'zzz');
		await has(/Nothing matches/);
		await page.fill('[aria-label="Find a stock"]', '');
		await shot('09-market');
	});
	await step('deposits: add, refuse an account number, renew, close', async () => {
		await page.goto(`${base}/deposits`);
		const add = async (o) => { for (const [k, v] of Object.entries(o)) await page.fill(`form[action="?/save"] [name=${k}]`, v); await page.click('form[action="?/save"] button:not([type=button])'); };
		await page.click('text=Add a deposit');
		const soon = new Date(Date.now() + 330 * 60e3 + 5 * 864e5).toISOString().slice(0, 10);
		await add({ bank: 'SBI', label: '123456789012', amount: '1,00,000', rate: '7', start: '2025-12-27', maturity: soon });
		await has(/last 4 digits/);
		await add({ label: '9012' });
		await has(/Added\. It matures on/);
		await has(/5 days left/);
		await page.click('text=Add a deposit');
		await add({ bank: 'HDFC Bank', amount: '900000', rate: '6.6', start: '2026-05-01', years: '2', months: '3' });
		await has(/1 Aug 2028/);
		await has(/Over ₹50,000, so the bank takes 10% as TDS/);
		await shot('10-deposits');
		await page.locator('article', { hasText: 'SBI' }).locator('text=Renew').click();
		await page.click('form[action="?/save"] button:text-is("Renew")');
		await has(/Renewed\. It matures on/);
		await has(/Past deposits \(1\)/);
		await page.locator('article', { hasText: 'HDFC' }).locator('text=Took the money').click();
		await page.click('text=Close it');
		await has(/Marked as closed/);
		await page.click('summary:has-text("Past deposits")');
		await page.click('text=Reopen');
		await has(/Open again/);
	});
	await step('important dates and their reminders', async () => {
		await page.goto(`${base}/dates`);
		const day = new Date(Date.now() + 330 * 60e3 + 864e5).toISOString().slice(0, 10);
		await page.fill('[name=title]', 'SIP <b>instalment</b>');
		await page.fill('[name=date]', day);
		await page.selectOption('[name=repeat]', 'monthly');
		await page.click('button:text-is("Add")');
		await has(/SIP <b>instalment<\/b>/);
		await has(/Advance tax: 100%/);
		await has(/File your income tax return for 2026-27/);
		await shot('11-dates');
		const hour = new Date(Date.now() + 330 * 60e3).getUTCHours();
		const a = await tick();
		if (hour >= 9) { assert.ok(a.notes.some((x) => /SIP|dates to look at/.test(x.title + x.body)), JSON.stringify(a)); assert.equal((await tick()).notes.length, 0); }
		await page.click('button:text-is("Done")');
		await has(/Done/);
	});
	await step('light and dark, settings, backup and restore', async () => {
		await page.goto(`${base}/settings`);
		await shot('12-settings');
		await page.locator('label', { hasText: /^Dark$/ }).click();
		await page.click('text=Save look');
		await has(/Look saved/);
		await page.goto(base);
		assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark');
		await shot('15-dark');
		await page.goto(`${base}/stock/TCS`);
		await page.waitForSelector('main canvas');
		await shot('16-dark-stock');
		await page.goto(`${base}/settings`);
		await page.locator('label', { hasText: /^Light$/ }).click();
		await page.click('text=Save look');
		await has(/Look saved/);
		const b = await (await ctx.request.get(`${base}/api/backup`)).body();
		assert.ok(!b.toString().includes('hash'), 'no login in the backup');
		const file = path.join(dir, 'b.json');
		await page.goto(`${base}/deposits`);
		await page.click('summary:has-text("Past deposits")');
		await page.goto(`${base}/settings`);
		fs.writeFileSync(path.join(dir, 'bad.json'), '{"app":"stokbook","version":1}');
		await page.setInputFiles('input[type=file]', path.join(dir, 'bad.json'));
		await has(/damaged, so nothing was changed/);
		const big = JSON.parse(b);
		big.history = { ...big.history, BIG: { days: Array.from({ length: 30_000 }, () => ({ d: '2020-01-01', o: 1, h: 1, l: 1, c: 1, v: 1 })), steps: [] } }; // well over 512 KB
		fs.writeFileSync(file, JSON.stringify(big));
		await page.setInputFiles('input[type=file]', file);
		await has(/Restored from .*: deposits 3, dates 1/);
	});
	await step('quick jump', async () => {
		await page.goto(base);
		await page.waitForTimeout(400); // the page has to be live before keys work
		await page.keyboard.press('Control+k');
		await page.keyboard.type('m&');
		await page.keyboard.press('Enter');
		await page.waitForURL('**/stock/M%26M');
		await has(/M&M/);
		await page.waitForSelector('main canvas');
	});
	await step('a stock you do not own, and one nobody knows', async () => {
		await page.goto(`${base}/stock/RELIANCE`);
		await has(/No trades in RELIANCE/);
		await page.goto(`${base}/stock/NOSUCH`);
		await has(/Not in your price file/);
		await has(/no stock called NOSUCH\.NS/);
	});
	await step('a broken file is explained and the last figures stay', async () => {
		const good = fs.readFileSync(list);
		fs.writeFileSync(list, 'oops');
		await page.goto(base);
		await has(/couldn't be read as an Excel workbook/, 'body');
		await has(/Worth now ₹\d/);
		fs.writeFileSync(list, good);
		await page.waitForTimeout(3500);
		assert.ok(!/couldn't be read/.test(await text('body')));
	});
	await step('prices from the internet instead of a file, and back', async () => {
		await page.goto(`${base}/settings`);
		await page.click('text=Get prices from the internet');
		await has(/Prices now come from the internet/);
		await has(/\d+ prices found/);
		await page.goto(base);
		await has(/from Yahoo Finance/, 'body');
		await has(/NIFTY 50 25,120/);
		await has(/TCS TCS Limited, IT 16 ₹2,232\.13 ₹2,507\.40/);
		assert.equal(await page.locator('button[title^="Type a price"]').count(), 0);
		await shot('22-live');
		await page.goto(`${base}/settings`);
		await page.click('text=Use my own price file instead');
		await has(/Prices now come from your file/);
		await page.goto(base);
		await has(/from Stock prices\.xlsx/, 'body');
	});
	await step('narrow window', async () => {
		await page.setViewportSize({ width: 460, height: 800 });
		for (const p of ['/', '/charts', '/?tab=tax', '/deposits', '/dates', '/settings', '/stock/TCS', '/?tab=movers', '/?tab=trades', '/?tab=sell', '/watchlist', '/plan', '/import', '/statement', '/setup']) {
			await page.goto(base + p);
			await page.waitForTimeout(200);
			const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
			assert.ok(over <= 1, `${p} is ${over}px too wide`);
		}
		await shot('13-narrow');
		await page.setViewportSize({ width: 1440, height: 900 });
	});
	await step('locking, wrong passwords, logging back in', async () => {
		await page.goto(`${base}/deposits`);
		await page.click('text=Lock now');
		await page.waitForURL('**/lock');
		await page.goto(`${base}/deposits`);
		assert.match(page.url(), /\/lock\?next=%2Fdeposits/);
		await shot('14-login');
		const go = async (u, p) => { await page.fill('[name=username]', u); await page.fill('[name=password]', p); await Promise.all([page.waitForResponse((r) => r.request().method() === 'POST' && r.url().includes('login')), page.click('button:text-is("Log in")')]); await page.waitForTimeout(80); };
		await go('someone', 'correct horse');
		await has(/Wrong username or password/);
		await go('Tester', 'correct horse');
		await page.waitForURL('**/deposits');
		await page.click('text=Lock now');
		await page.waitForURL('**/lock');
		for (let i = 0; i < 5; i++) { await go('tester', `wrong pass ${i}`); await has(/Wrong username|Too many/); }
		await has(/Too many wrong tries/);
	});
	await step('no errors in the browser or the server', async () => {
		assert.deepEqual(errors, []);
		assert.equal(log.replace(/^Listening on.*$/m, '').trim(), '');
		assert.equal(fs.existsSync(path.join(dir, 'data', 'errors.log')), false);
		assert.ok(!site.seen.includes('tester'));
	});
	console.log(`\n${n} checks passed`);
} catch { /* reported above */ } finally {
	await browser.close();
	server.kill();
	site.stop();
	fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
