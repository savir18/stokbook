// Everything the pages show comes from here: your two files (read again whenever they are saved),
// your trades, and prices. Changes to trades and prices are written back into the Excel files.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { cleanSymbol, checkStop, checkTarget, FIELDS, guessColumns, holdings, parseNumber, replay, rowsToTrades, stopLevel, type Field, type Side, type Target, type Trade } from '../stocks.ts';
import { findPrice, findPriceHeader, guessPriceColumns, isIndex, istDay, marketOpen, PFIELDS, readPrices, SheetError, tradingDay, type Bar, type PField, type PriceBook, type PriceRow } from '../prices.ts';
import { changeAccess, deleteSql, engine, insertSql, isAccess, updateSql, type Col, type Step, type Table, type Value } from './access.ts';
import { changeFile, checkKind, keepCopy, newWorkbook, FileError, readBytes, readSheets, type CellValue, type Edit, type Sheet } from './excel.ts';
import { record, recordedDays, recordedSteps } from './history.ts';
import { liveBook, resetLive, whenPricesArrive } from './live.ts';
import { dataDir, readSettings, readState, saveSettings, saveState, type Settings, type Source, type State } from './settings.ts';

export class UserError extends Error {}
const isKnown = (e: unknown) => e instanceof FileError || e instanceof SheetError || e instanceof UserError;
export const messageOf = (e: unknown): string | null => (isKnown(e) ? (e as Error).message : null);
export type Kind = 'list' | 'prices';

export type Loaded = { sheetNames: string[]; sheet: Sheet; head: number; header: string[]; keys: string[]; map: Record<string, number>; savedAt: number; warn: string | null; cols: Col[] | null /* an Access table's own columns */ };
type Slot<T> = { sig: string; info: Loaded | null; data: T | null; error: string | null };
export type List = { trades: Trade[]; problems: { row: number; message: string }[] };
const slots: { list: Slot<List>; prices: Slot<PriceBook> } = { list: { sig: '', info: null, data: null, error: null }, prices: { sig: '', info: null, data: null, error: null } };
let version = 0;
let running: Promise<void> | null = null;

export const today = (now = Date.now()) => istDay(now);

/** Headings as keys: a repeated or empty heading is known by its position. */
const keysOf = (header: string[]) => header.map((h, i) => (h && header.indexOf(h) === i ? h : `#${i + 1}`));

function findListHeader(rows: unknown[][]): number {
	for (let i = 0; i < Math.min(rows.length, 25); i++) {
		const g = guessColumns(rows[i].map((c) => String(c ?? '')));
		if (g.symbol !== undefined && g.qty !== undefined) return i;
	}
	return 0;
}

async function open(kind: Kind, src: Source): Promise<Loaded> {
	const db = isAccess(src.path);
	const savedAt = db ? mark(src.path).at : fs.statSync(src.path).mtimeMs;
	const sheets: Sheet[] = db ? engine.read(src.path, readBytes(src.path)) : await readSheets(src.path);
	const headOf = (s: Sheet) => (db ? 0 : kind === 'list' ? findListHeader(s.rows) : findPriceHeader(s.rows));
	const guess = (h: string[]): Record<string, number> => (kind === 'list' ? guessColumns(h) : guessPriceColumns(h));
	const named = src.sheet ? sheets.find((s) => s.name === src.sheet) : undefined;
	if (src.sheet && !named && path.extname(src.path) !== '.csv' && sheets.length > 1) throw new UserError(`${path.basename(src.path)} has no ${db ? 'table' : 'sheet'} called "${src.sheet}" any more. Pick it in Settings → Your files.`);
	// no sheet chosen: the first one that looks right
	const heads = (x: Sheet) => (x.rows[Math.max(0, headOf(x))] ?? []).map((c) => String(c ?? ''));
	const fits = sheets.filter((x) => {
		if (!x.rows.length || headOf(x) < 0) return false;
		const g = guess(heads(x));
		return g.symbol !== undefined && (kind === 'list' ? g.qty !== undefined : g.price !== undefined);
	});
	// a list of trades has stocks and prices too: for prices, take a sheet that isn't one if there is a choice
	const sheet = named ?? (kind === 'prices' ? fits.find((x) => guessColumns(heads(x)).qty === undefined) : undefined) ?? fits[0] ?? sheets.find((x) => x.rows.length && kind === 'prices' && !db && headOf(x) >= 0) ?? sheets[0];
	if (!sheet || !sheet.rows.length) throw new UserError(`${path.basename(src.path)} is empty.`);
	const head = Math.max(headOf(sheet), 0);
	const header = Array.from(sheet.rows[head] ?? [], (c) => String(c ?? '').trim());
	const keys = keysOf(header);
	let map = guess(header);
	let warn: string | null = null;
	if (src.map) {
		const gone = Object.values(src.map).filter((k) => !keys.includes(k));
		if (gone.length) warn = `The column ${gone.map((g) => `"${g}"`).join(', ')} is gone from ${path.basename(src.path)}, so the columns were guessed again. Check them in Settings → Your files.`;
		else map = Object.fromEntries(Object.entries(src.map).map(([f, k]) => [f, keys.indexOf(k)]));
	}
	return { sheetNames: sheets.map((s) => s.name), sheet, head, header, keys, map, savedAt, warn, cols: db ? (sheet as Table).cols : null };
}

function parseList(l: Loaded, s: Settings): List {
	const m = l.map as Partial<Record<Field, number>>;
	if (m.symbol === undefined || m.qty === undefined) throw new UserError('Your stock list needs a column for the stock and one for the quantity. Pick them in Settings → Your files.');
	if (m.price === undefined && m.amount === undefined) throw new UserError('Your stock list needs a column for what you paid (price per share, or the total). Pick it in Settings → Your files.');
	const parsed = rowsToTrades(l.sheet.rows.slice(l.head + 1), l.sheet.nums.slice(l.head + 1), m, s.blankSide);
	const trades: Trade[] = [];
	const problems: List['problems'] = [];
	for (const p of parsed) {
		if (p.trade) trades.push({ ...p.trade, id: `${p.row}-${crypto.createHash('sha1').update(JSON.stringify(p.trade)).digest('hex').slice(0, 10)}` });
		else problems.push({ row: p.row, message: p.error ?? '' });
	}
	return { trades, problems };
}

/** Windows can be slow to update the time on a database Access has open, so its contents are compared instead. */
const marks = new Map<string, { checked: number; hash: string; at: number }>();
function mark(file: string, now = Date.now()) {
	const was = marks.get(file);
	if (was && now - was.checked < 2500) return was;
	const hash = crypto.createHash('sha1').update(readBytes(file)).digest('hex');
	const time = fs.statSync(file).mtimeMs;
	const next = { checked: now, hash, at: !was ? time : was.hash === hash ? was.at : Math.max(time, now - 3000) };
	marks.set(file, next);
	return next;
}
const sigOf = (src: Source, extra: unknown) => {
	if (isAccess(src.path)) return JSON.stringify([src, extra, mark(src.path).hash]);
	const st = fs.statSync(src.path);
	return JSON.stringify([src, extra, st.mtimeMs, st.size]);
};
const LIVE = 'internet';
let arrived = 0; // goes up when new prices come in
whenPricesArrive(() => {
	arrived++;
	version++;
});
/** Prices from the internet: the stocks you hold, watch or have a level on, and the two indices. */
async function refreshLive() {
	const slot = slots.prices;
	const st = readState();
	const held = holdings(replay(trades()), today()).map((h) => h.symbol);
	const { book, error } = await liveBook([...held, ...st.watch, ...Object.keys(st.stops), ...Object.keys(st.targets), 'NIFTY 50', 'SENSEX']);
	if (slot.sig !== LIVE || slot.error !== error || slot.data?.rows.size !== book.rows.size) version++;
	const fresh = slot.sig !== LIVE || lastArrived !== arrived;
	Object.assign(slot, { sig: LIVE, data: book, error, info: { sheetNames: [], sheet: { name: '', rows: [], nums: [] }, head: 0, header: [], keys: [], map: {}, savedAt: Date.now(), warn: null, cols: null } });
	if (fresh && book.rows.size) record(book, Date.now());
	lastArrived = arrived;
}
let lastArrived = -1;
async function refreshOne(kind: Kind, s: Settings) {
	const slot = slots[kind] as Slot<List | PriceBook>;
	const src = s[kind];
	if (kind === 'prices' && s.priceFrom === 'internet') return refreshLive();
	if (slot.sig === LIVE) Object.assign(slot, { sig: '', info: null, data: null, error: null });
	if (!src) {
		if (slot.sig) version++;
		Object.assign(slot, { sig: '', info: null, data: null, error: null });
		return;
	}
	let sig = '';
	try {
		sig = sigOf(src, kind === 'list' ? s.blankSide : null);
	} catch {
		const error = `${path.basename(src.path)} isn't at ${path.dirname(src.path)}. Was it moved or renamed? Pick it again in Settings → Your files.`;
		if (slot.error !== error) version++;
		slot.error = error;
		slot.sig = 'missing';
		return;
	}
	if (sig === slot.sig) return;
	const samePlace = slot.sig && slot.sig !== 'missing' ? (JSON.parse(slot.sig) as [Source])[0].path === src.path : slot.sig === 'missing';
	try {
		const info = await open(kind, src);
		slot.data = kind === 'list' ? parseList(info, s) : readPrices(info.sheet.rows, info.sheet.nums, info.head, info.map as Partial<Record<PField, number>>);
		slot.info = info;
		slot.error = null;
		if (kind === 'prices') record(slot.data as PriceBook, info.savedAt);
		slot.sig = sig;
		version++;
	} catch (e) {
		// keep showing the last good copy of the same file; a half-saved file is tried again next time
		const error = messageOf(e) ?? `${path.basename(src.path)} couldn't be read: ${e instanceof Error ? e.message : e}`;
		if (!samePlace) {
			slot.data = null;
			slot.info = await open(kind, src).catch(() => null); // so the columns can still be picked
		}
		if (slot.error !== error) version++;
		slot.error = error;
		if (e instanceof SheetError || e instanceof UserError) slot.sig = sig; // reading it again won't help until it is saved again
	}
}
/** Reads your files again if they were saved since last time. Cheap when nothing changed. */
export function refresh(): Promise<void> {
	return (running ??= (async () => {
		const s = readSettings();
		await refreshOne('list', s);
		await refreshOne('prices', s);
	})().finally(() => (running = null)));
}
export const dataVersion = () => version;
export const bump = () => version++;
export const slotInfo = (k: Kind) => ({ info: slots[k].info, error: slots[k].error });
export function resetData() {
	marks.clear();
	resetLive();
	for (const k of ['list', 'prices'] as const) Object.assign(slots[k], { sig: '', info: null, data: null, error: null });
}

export const trades = (): Trade[] => slots.list.data?.trades ?? [];
export const listProblems = () => slots.list.data?.problems ?? [];
export const priceBook = () => slots.prices.data;

// ---------- prices ----------
export type Quote = { symbol: string; name: string; price: number; prevClose: number; prevKnown: boolean; change: number; changePct: number; open: number | null; dayHigh: number | null; dayLow: number | null; volume: number | null; high52: number | null; low52: number | null };
const round = (n: number) => Math.round(n * 100) / 100;

/** When the prices are from: the sheet's own newest time if it has one, else when the file was saved. */
export function pricesAt(): number | null {
	const { info, data } = slots.prices;
	if (!info || !data) return null;
	const own = [...data.rows.values()].map((r) => r.time).filter((t): t is number => t !== null);
	return own.length ? Math.max(...own) : info.savedAt;
}
const rowTime = (r: PriceRow) => r.time ?? slots.prices.info?.savedAt ?? Date.now();

function daysOf(r: PriceRow): Bar[] {
	const sheet = slots.prices.data?.bars.get(r.symbol) ?? [];
	const all = new Map(recordedDays(r.symbol).map((b) => [b.d, b]));
	for (const b of sheet) all.set(b.d, b); // your sheet's own history wins over what the app saw
	return [...all.values()].sort((a, b) => a.d.localeCompare(b.d));
}

function toQuote(symbol: string, r: PriceRow): Quote {
	const day = tradingDay(rowTime(r));
	const days = daysOf(r);
	const prev = r.prevClose ?? days.filter((b) => b.d < day).at(-1)?.c ?? null;
	const year = days.filter((b) => b.d > `${Number(day.slice(0, 4)) - 1}${day.slice(4)}`);
	const bar = days.find((b) => b.d === day);
	const full = year.length > 200; // enough days to call it a 52-week range
	return { symbol, name: r.name, price: r.price, prevClose: prev ?? r.price, prevKnown: prev !== null, change: prev === null ? 0 : round(r.price - prev), changePct: prev ? round(((r.price - prev) / prev) * 100) : 0, open: r.open, dayHigh: r.high ?? bar?.h ?? null, dayLow: r.low ?? bar?.l ?? null, volume: r.volume, high52: r.high52 ?? (full ? Math.max(...year.map((b) => b.h)) : null), low52: r.low52 ?? (full ? Math.min(...year.map((b) => b.l)) : null) };
}
export function quote(sym: string): Quote | null {
	const book = slots.prices.data;
	const r = book && findPrice(book, sym, readSettings().links);
	return r ? toQuote(sym, r) : null;
}
export const quotesFor = (syms: string[]) => Object.fromEntries(syms.map((s) => [s, quote(s)]).filter(([, q]) => q)) as Record<string, Quote>;
export const indexQuotes = (): Quote[] => [...(slots.prices.data?.rows.values() ?? [])].filter((r) => isIndex(r.symbol)).slice(0, 4).map((r) => toQuote(r.symbol, r));

/** Every stock in the price file, for the full table. */
export const sheetQuotes = (): Quote[] => [...(slots.prices.data?.rows.values() ?? [])].filter((r) => !isIndex(r.symbol)).map((r) => toQuote(r.symbol, r));

export const RANGES = ['1d', '5d', '1mo', '3mo', '1y', '3y', '5y', 'max'] as const;
export type Range = (typeof RANGES)[number];
const SPAN: Record<Range, number> = { '1d': 1, '5d': 7, '1mo': 31, '3mo': 92, '1y': 366, '3y': 1096, '5y': 1827, max: 1e6 };
export type Candle = { t: number; o: number; h: number; l: number; c: number; v: number };
/** The history your own sheet and the app have; charts add past prices from the internet to it (chart.ts). */
export const ownDays = (sym: string): Bar[] => {
	const book = slots.prices.data;
	const r = book && findPrice(book, sym, readSettings().links);
	return r ? daysOf(r) : [];
};
/** The name the price file uses, which is the likelier market symbol. */
export const sheetName = (sym: string) => {
	const book = slots.prices.data;
	return (book && findPrice(book, sym, readSettings().links)?.symbol) ?? sym;
};
export function history(sym: string, range: Range): Candle[] {
	const book = slots.prices.data;
	const r = book && findPrice(book, sym, readSettings().links);
	if (!r) return [];
	const end = Date.parse(tradingDay(rowTime(r)));
	if (range === '1d' || range === '5d') {
		const from = (end - (SPAN[range] - 1) * 86_400_000) / 1000;
		return recordedSteps(r.symbol).filter((s) => s[0] >= from).map(([t, o, h, l, c]) => ({ t, o, h, l, c, v: 0 }));
	}
	const from = new Date(end - SPAN[range] * 86_400_000);
	const first = range === 'max' ? '' : from.toISOString().slice(0, 10);
	return daysOf(r).filter((b) => b.d >= first).map((b) => ({ t: Date.parse(`${b.d}T03:45:00Z`) / 1000, o: b.o, h: b.h, l: b.l, c: b.c, v: b.v }));
}

export type Freshness = { at: number | null; minutes: number; stale: boolean; open: boolean };
export function freshness(now = Date.now()): Freshness {
	const at = pricesAt();
	const { staleMinutes } = readSettings();
	const open = marketOpen(now);
	const minutes = at === null ? 0 : Math.max(0, Math.floor((now - at) / 60_000));
	// give the first prices of the day time to arrive
	const settled = marketOpen(now - staleMinutes * 60_000);
	return { at, minutes, open, stale: !!at && staleMinutes > 0 && open && settled && minutes >= staleMinutes };
}

// ---------- movers ----------
export type Mover = Quote & { heldQty: number; notes: string[] };
const paise = (n: number) => `₹${n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const inr = (n: number) => `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
export function moverNotes(q: Quote, o: { volRatio: number | null; heldQty: number }): string[] {
	const out = [`${paise(q.prevClose)} to ${paise(q.price)}.`];
	if (q.open && q.prevClose) {
		const gap = ((q.open - q.prevClose) / q.prevClose) * 100;
		if (Math.abs(gap) >= 1.5) out.push(`Opened ${Math.abs(gap).toFixed(1)}% ${gap > 0 ? 'higher' : 'lower'}, so much of the move came with the open.`);
	}
	if (o.volRatio !== null && o.volRatio >= 1.5) out.push(`Traded ${o.volRatio.toFixed(1)}× its usual daily volume.`);
	if (q.high52 && q.price >= q.high52 * 0.98) out.push('At or near its 52-week high.');
	if (q.low52 && q.price <= q.low52 * 1.02) out.push('At or near its 52-week low.');
	if (q.dayHigh && q.dayLow && q.dayHigh > q.dayLow) {
		const pos = (q.price - q.dayLow) / (q.dayHigh - q.dayLow);
		if (q.change > 0 && pos < 0.4) out.push('Gave back much of the day’s gain from its high.');
		if (q.change < 0 && pos > 0.6) out.push('Recovered from the day’s low.');
	}
	if (o.heldQty) out.push(`That is ${q.change >= 0 ? '+' : '−'}₹${Math.round(Math.abs(q.change * o.heldQty)).toLocaleString('en-IN')} on your ${o.heldQty}.`);
	return out;
}
export function movers(count = 5) {
	const book = slots.prices.data;
	if (!book) return { gainers: [], losers: [], mine: [], known: false, total: 0 };
	const links = readSettings().links;
	const held = new Map<string, number>();
	for (const h of holdings(replay(trades()), today())) {
		const r = findPrice(book, h.symbol, links);
		if (r) held.set(r.symbol, (held.get(r.symbol) ?? 0) + h.qty);
	}
	const all = [...book.rows.values()].filter((r) => !isIndex(r.symbol)).map((r) => ({ r, q: toQuote(r.symbol, r) })).filter((x) => x.q.prevKnown);
	const view = ({ r, q }: (typeof all)[number]): Mover => {
		const vols = daysOf(r).slice(-21, -1).map((b) => b.v).filter((v) => v > 0);
		const heldQty = held.get(r.symbol) ?? 0;
		return { ...q, heldQty, notes: moverNotes(q, { heldQty, volRatio: vols.length >= 5 && q.volume ? q.volume / (vols.reduce((a, b) => a + b, 0) / vols.length) : null }) };
	};
	const sorted = [...all].sort((a, b) => b.q.changePct - a.q.changePct);
	return {
		gainers: sorted.filter((x) => x.q.changePct > 0 && !held.has(x.r.symbol)).slice(0, count).map(view),
		losers: sorted.filter((x) => x.q.changePct < 0 && !held.has(x.r.symbol)).slice(-count).reverse().map(view),
		mine: all.filter((x) => held.has(x.r.symbol)).sort((a, b) => Math.abs(b.q.changePct) - Math.abs(a.q.changePct)).map(view),
		known: all.length > 0,
		total: [...book.rows.keys()].filter((k) => !isIndex(k)).length
	};
}

// ---------- writing to your files ----------
const backups = () => path.join(dataDir(), 'backups');
/** One record in an Access table, with each value in the kind its column holds. */
const forAccess = (l: Loaded, col: number, v: string | number | { day: string; mins?: number }): Value => {
	const c = l.cols![col];
	if (c.auto) throw new UserError(`"${c.name}" is numbered by Access itself, so the app can't fill it in. Check the columns in Settings → Your files.`);
	if (typeof v === 'object') {
		const t = `${String(Math.floor((v.mins ?? 0) / 60)).padStart(2, '0')}:${String((v.mins ?? 0) % 60).padStart(2, '0')}`;
		return { name: c.name, arg: c.type === 'date' ? { type: 'date', value: `${v.day} ${t}:00` } : { type: 'text', value: v.day } };
	}
	return { name: c.name, arg: c.type === 'number' ? { type: 'number', value: Number(v) } : { type: 'text', value: String(v) } };
};
async function changeRecord(file: string, ...steps: Step[]) {
	await changeAccess(file, steps, backups());
	marks.delete(file); // look at it again at once
}
let queue: Promise<unknown> = Promise.resolve();
/** One change at a time, always on top of the file as it is now. */
function serially<T>(fn: () => Promise<T>): Promise<T> {
	const run = queue.then(async () => {
		await refresh();
		return fn();
	});
	queue = run.catch(() => {});
	return run;
}
function ready(kind: Kind): { src: Source; l: Loaded } {
	const src = readSettings()[kind];
	const { info, error } = slots[kind];
	if (kind === 'prices' && readSettings().priceFrom === 'internet') throw new UserError('Prices come from the internet, so there is no price file to write to.');
	if (!src) throw new UserError(kind === 'list' ? 'Choose your stock list first.' : 'Choose your price file first.');
	if (error || !info) throw new UserError(error ?? 'That file has not been read yet.');
	return { src, l: info };
}

export type NewTrade = { symbol: string; date: string; side: Side; qty: unknown; price: unknown; charges?: unknown };
export function checkTrade(t: NewTrade): Omit<Trade, 'id'> {
	const symbol = cleanSymbol(t.symbol);
	if (!symbol || symbol.length > 60 || /[<>"\\/]/.test(symbol)) throw new UserError('Enter the stock, e.g. RELIANCE');
	if (!/^\d{4}-\d{2}-\d{2}$/.test(t.date)) throw new UserError('Pick a date');
	const qty = parseNumber(t.qty);
	const price = parseNumber(t.price);
	const charges = parseNumber(t.charges) ?? 0;
	if (!qty || qty <= 0) throw new UserError('Enter how many shares');
	if (!price || price <= 0) throw new UserError('Enter the price per share');
	if (charges < 0) throw new UserError('Charges cannot be negative');
	return { symbol, date: t.date, side: t.side, qty, price, charges };
}

type Checked = Omit<Trade, 'id'>;
/** Which column each part of a trade goes in, adding the headings a spreadsheet still lacks. */
function plan(l: Loaded, list: Checked[]) {
	const map = { ...l.map } as Partial<Record<Field, number>>;
	let next = Math.max(...l.sheet.rows.map((r) => r.length));
	const added: string[] = [];
	const headCells: Edit['cells'] = [];
	const need = (f: Field, label: string) => {
		if (map[f] !== undefined) return;
		if (l.cols) {
			if (f === 'date' && list.every((t) => t.side === 'buy')) return; // still a holding, only without its tax date
			throw new UserError(`Your Access table has no ${label} column, which this needs. In Access, open the table in Design View and add a field called ${label}${f === 'date' ? ' (Date/Time)' : f === 'side' ? ' (Short Text)' : ' (Number)'}, then try again.`);
		}
		map[f] = next++;
		headCells.push({ col: map[f]!, value: label });
		added.push(label);
	};
	need('date', 'Date');
	if (list.some((t) => t.side === 'sell')) need('side', 'Type');
	if (list.some((t) => t.charges)) need('charges', 'Charges');
	if (map.price === undefined && map.amount === undefined) need('price', 'Price');

	// type words written the way the list already writes them
	const words = map.side === undefined ? [] : l.sheet.rows.slice(l.head + 1).map((r) => String(r[map.side!] ?? '').trim()).filter(Boolean);
	const upper = words.length > 0 && words.every((w) => w === w.toUpperCase());
	const lower = words.length > 0 && words.every((w) => w === w.toLowerCase());
	const wordFor = (side: Side) => {
		const plain = words.length && words.every((w) => w.length === 1) ? side[0] : side;
		return words.find((w) => (side === 'buy' ? /^b/i : /^s/i).test(w)) ?? (upper ? plain.toUpperCase() : lower ? plain : plain[0].toUpperCase() + plain.slice(1));
	};
	const cells = (t: Checked): { field: Field; col: number; value: CellValue }[] => {
		const out: { field: Field; col: number; value: CellValue }[] = [];
		const put = (field: Field, value: CellValue) => map[field] !== undefined && out.push({ field, col: map[field]!, value });
		put('symbol', t.symbol);
		put('qty', t.qty);
		if (t.date) put('date', { day: t.date });
		put('price', t.price);
		put('amount', round(t.price * t.qty));
		put('side', wordFor(t.side));
		put('charges', t.charges);
		return out;
	};
	/** After headings were added: remember them, and that a blank Type now means a buy. */
	const keepMap = (src: Source) => {
		const patch: Partial<Settings> = {};
		if (added.includes('Type')) patch.blankSide = 'buy';
		if (src.map) patch.list = { ...src, map: { ...src.map, ...Object.fromEntries((['date', 'side', 'charges', 'price'] as const).filter((f) => l.map[f] === undefined && map[f] !== undefined).map((f) => [f, { date: 'Date', side: 'Type', charges: 'Charges', price: 'Price' }[f]])) } };
		if (Object.keys(patch).length) saveSettings(patch);
	};
	const headEdit: Edit[] = headCells.length ? [{ row: l.sheet.nums[l.head], cells: headCells }] : [];
	return { map, added, cells, headEdit, keepMap };
}

/** Adds buys and sales as new rows at the bottom of your list, all of them or none. */
export function addTrades(inputs: NewTrade[]): Promise<{ trades: Checked[]; row: number | null; note: string }> {
	return serially(async () => {
		const list = inputs.map(checkTrade);
		if (!list.length) throw new UserError('Nothing to add');
		const { src, l } = ready('list');
		const p = plan(l, list);
		if (l.cols) {
			const before = trades().length;
			await changeRecord(src.path, ...list.map((t) => insertSql(l.sheet.name, p.cells(t).map((c) => forAccess(l, c.col, c.value as string)))));
			await refresh();
			if (trades().length !== before + list.length) throw new UserError('Access took the change, but it did not show up as expected. Check the table in Access before trying again.');
			return { trades: list, row: null, note: p.map.date === undefined ? 'Your table has no date column, so the buy date was not kept. Tax needs it.' : '' };
		}
		const row = l.sheet.nums.at(-1)! + 1;
		const lastTrade = Math.max(0, ...trades().map((x) => Number(x.id.split('-')[0])));
		const underTotal = l.sheet.rows.slice(l.head + 1).some((r, i) => l.sheet.nums[l.head + 1 + i] > lastTrade && /total/i.test(String(r[p.map.symbol!] ?? '') + String(r[0] ?? '')));
		await changeFile(src.path, { sheet: l.sheet.name, styleRow: lastTrade || undefined, edits: [...p.headEdit, ...list.map((t, i) => ({ row: row + i, cells: p.cells(t) }))] }, backups());
		p.keepMap(src);
		await refresh();
		const notes = [];
		if (p.added.length) notes.push(`Added the column ${p.added.join(' and ')} to your list.`);
		if (underTotal) notes.push(`Your sheet has a total row, so the new ${list.length === 1 ? 'row' : 'rows'} went below it; check that the total still covers every row.`);
		return { trades: list, row, note: notes.join(' ') };
	});
}
export const addTrade = (input: NewTrade) => addTrades([input]).then(({ trades: [trade], ...rest }) => ({ trade, ...rest }));

/** Corrects a trade where it stands. Only the cells that differ are written. */
export function editTrade(id: string, input: NewTrade): Promise<{ trade: Checked; note: string }> {
	return serially(async () => {
		const { src, l } = ready('list');
		const was = trades().find((x) => x.id === id);
		if (!was) throw new UserError('That row changed since the page loaded. Look at the list again.');
		const t = !input.date && !was.date ? { ...checkTrade({ ...input, date: '2000-01-01' }), date: '' } : checkTrade(input);
		if (t.side === 'sell' && !t.date) throw new UserError('A sale needs its date');
		const p = plan(l, [t]);
		const same = { symbol: was.symbol === t.symbol, qty: was.qty === t.qty && was.side === t.side, date: was.date === t.date, price: was.price === t.price, side: was.side === t.side, charges: was.charges === t.charges, amount: was.price === t.price && was.qty === t.qty };
		const total = p.map.price !== undefined && p.map.amount !== undefined && !same.amount;
		// in a spreadsheet the total beside a price is often a formula, so it is left alone
		const cells = p.cells(t).filter((c) => !same[c.field] && !(c.field === 'amount' && total && !l.cols));
		if (!cells.length) return { trade: t, note: 'Nothing was different, so nothing was written.' };
		if (l.cols) {
			const key = l.cols.find((c) => c.auto);
			if (!key) throw new UserError("Your Access table has no AutoNumber field, so the app can't be sure which record to change. Change it in Access.");
			await changeRecord(src.path, updateSql(l.sheet.name, cells.map((c) => forAccess(l, c.col, c.value as string)), { name: key.name, arg: { type: 'number', value: Number(id.split('-')[0]) } }));
		} else {
			await changeFile(src.path, { sheet: l.sheet.name, edits: [...p.headEdit, { row: Number(id.split('-')[0]), cells }] }, backups());
			p.keepMap(src);
		}
		await refresh();
		return { trade: t, note: [p.added.length ? `Added the column ${p.added.join(' and ')} to your list.` : '', total && !l.cols ? `Check the "${l.header[p.map.amount!]}" column on that row: the app doesn't change it, in case it is a formula.` : ''].filter(Boolean).join(' ') };
	});
}

/** Clears a trade's cells in your list (the row stays, blank, so nothing else in the sheet moves). */
export function removeTrade(id: string): Promise<Trade> {
	return serially(async () => {
		const { src, l } = ready('list');
		const t = trades().find((x) => x.id === id);
		if (!t) throw new UserError('That row changed since the page loaded. Look at the list again.');
		const m = l.map as Partial<Record<Field, number>>;
		if (l.cols) {
			const key = l.cols.find((c) => c.auto);
			if (!key) throw new UserError('Your Access table has no AutoNumber field, so the app can\'t be sure which record to delete. Delete it in Access.');
			await changeRecord(src.path, deleteSql(l.sheet.name, { name: key.name, arg: { type: 'number', value: Number(id.split('-')[0]) } }));
			await refresh();
			return t;
		}
		const cols = (['symbol', 'qty', 'date', 'side', 'charges', 'price', 'amount'] as Field[]).flatMap((f) => (m[f] === undefined ? [] : [m[f]!]));
		await changeFile(src.path, { sheet: l.sheet.name, edits: [{ row: Number(id.split('-')[0]), cells: [...new Set(cols)].map((col) => ({ col, value: null })) }] }, backups());
		await refresh();
		return t;
	});
}

/** Types a price into your price file, adding the stock as a new row if it isn't there. */
export function writePrice(sym: string, value: unknown): Promise<{ price: number; added: boolean }> {
	return serially(async () => {
		const { src, l } = ready('prices');
		const book = slots.prices.data!;
		const price = parseNumber(value);
		if (!price || price <= 0) throw new UserError('Enter the price');
		if (book.layout !== 'now') throw new UserError('Your price file keeps a history, so add new prices to it there.');
		const m = l.map as Partial<Record<PField, number>>;
		const symbol = cleanSymbol(sym);
		if (!symbol) throw new UserError('Which stock?');
		const r = findPrice(book, symbol, readSettings().links);
		const at = l.sheet.rows.findIndex((x, i) => i > l.head && cleanSymbol(String(x[m.symbol!] ?? '')) === symbol); // listed, but with no price yet
		if (l.cols) {
			const known = l.sheet.rows.findIndex((x, i) => i > 0 && cleanSymbol(String(x[m.symbol!] ?? '')) === (r?.symbol ?? symbol));
			const ist = new Date(Date.now() + 330 * 60_000);
			const vals = [forAccess(l, m.price!, price), ...(m.time === undefined ? [] : [forAccess(l, m.time, { day: today(), mins: ist.getUTCHours() * 60 + ist.getUTCMinutes() })])];
			await changeRecord(src.path, known < 0 ? insertSql(l.sheet.name, [forAccess(l, m.symbol!, symbol), ...vals]) : updateSql(l.sheet.name, vals, { name: l.cols[m.symbol!].name, arg: { type: 'text', value: String(l.sheet.rows[known][m.symbol!]) } }));
			await refresh();
			return { price, added: known < 0 };
		}
		const rowNo = r?.row ?? (at < 0 ? undefined : l.sheet.nums[at]);
		const row = rowNo ?? l.sheet.nums.at(-1)! + 1;
		const cells: { col: number; value: CellValue }[] = [{ col: m.price!, value: price }];
		if (!rowNo) cells.push({ col: m.symbol!, value: symbol });
		if (m.time !== undefined) {
			const ist = new Date(Date.now() + 330 * 60_000);
			cells.push({ col: m.time, value: { day: today(), mins: ist.getUTCHours() * 60 + ist.getUTCMinutes() } });
		}
		await changeFile(src.path, { sheet: l.sheet.name, styleRow: l.sheet.nums.at(-1), edits: [{ row, cells }] }, backups());
		await refresh();
		return { price, added: !rowNo };
	});
}

// ---------- earlier copies of your files ----------
export type Copy = { id: string; kind: Kind; name: string; at: number; bytes: number };
/** The copies kept before each change, newest first. */
export function copies(): Copy[] {
	const s = readSettings();
	const mine = (['list', 'prices'] as const).flatMap((kind) => (s[kind] && (kind === 'list' || s.priceFrom === 'file') ? [{ kind, path: s[kind]!.path, name: path.basename(s[kind]!.path) }] : []));
	if (mine.length === 2 && mine[0].path !== mine[1].path && mine[0].name === mine[1].name) return []; // two files of one name: no telling them apart
	let files: string[] = [];
	try {
		files = fs.readdirSync(backups());
	} catch {
		/* none yet */
	}
	return files
		.flatMap((id) => {
			const m = id.match(/^(\d{4}-\d\d-\d\d)T(\d\d)-(\d\d)-(\d\d)-(\d{3})Z (.+)$/);
			const f = m && mine.find((x) => x.name === m[6]);
			return f ? [{ id, kind: f.kind, name: f.name, at: Date.parse(`${m[1]}T${m[2]}:${m[3]}:${m[4]}.${m[5]}Z`), bytes: fs.statSync(path.join(backups(), id)).size }] : [];
		})
		.sort((a, b) => b.at - a.at);
}
/** Puts an earlier copy back. The file as it is now is kept as a copy too, so this can be undone. */
export function restoreCopy(id: string): Promise<Copy> {
	return serially(async () => {
		const c = copies().find((x) => x.id === id);
		if (!c) throw new UserError('That copy is no longer there.');
		const file = readSettings()[c.kind]!.path;
		// Excel's lock file, or Access's (which depends on the program that opened the database)
		const base = file.slice(0, -path.extname(file).length);
		const open = (isAccess(file) ? [`${base}.laccdb`, `${base}.ldb`] : [path.join(path.dirname(file), `~$${c.name}`)]).some((f) => fs.existsSync(f));
		if (open) throw new UserError(`${c.name} is open in ${isAccess(file) ? 'Access' : 'Excel'}. Close it there, then try again. Nothing was changed.`);
		const bytes = fs.readFileSync(path.join(backups(), id));
		const tmp = path.join(path.dirname(file), `.${c.name}.stokbook-tmp`);
		if (fs.existsSync(file)) keepCopy(file, readBytes(file), backups());
		try {
			fs.writeFileSync(tmp, bytes);
			fs.renameSync(tmp, file);
		} catch {
			fs.rmSync(tmp, { force: true });
			throw new UserError(`${c.name} is open in another program. Close it there, then try again. Nothing was changed.`);
		}
		marks.delete(file);
		await refresh();
		return c;
	});
}

// ---------- choosing files ----------
export async function chooseFile(kind: Kind, file: string) {
	const p = file.trim().replace(/^"(.*)"$/, '$1');
	if (!p) throw new UserError('Pick a file');
	if (!path.isAbsolute(p)) throw new UserError('Give the full path, e.g. C:\\Users\\you\\Documents\\stocks.xlsx');
	checkKind(p);
	if (!fs.existsSync(p) || !fs.statSync(p).isFile()) throw new UserError(`There is no file at ${p}`);
	const cur = readSettings()[kind];
	if (cur?.path !== p) saveSettings({ [kind]: { path: p, sheet: null, map: null }, ...(kind === 'list' ? { blankSide: null } : {}) });
	if (kind === 'prices') saveSettings({ priceFrom: 'file' });
	await refresh();
}
export async function setColumns(kind: Kind, sheet: string | null, map: Record<string, string> | null) {
	const cur = readSettings()[kind];
	if (!cur) throw new UserError('Pick the file first');
	saveSettings({ [kind]: { ...cur, sheet, map } });
	await refresh();
}
export const fieldsOf = (k: Kind) => (k === 'list' ? FIELDS : PFIELDS) as { id: string; label: string; required: boolean }[];

/** Two empty, ready-made files for someone who has none yet. Never replaces a file. */
export async function makeStarters(dir: string) {
	fs.mkdirSync(dir, { recursive: true });
	const make = async (name: string, sheet: string, heads: [string, number, string?][]) => {
		const f = path.join(dir, name);
		if (fs.existsSync(f)) return f;
		fs.writeFileSync(f, await newWorkbook(sheet, heads.map(([name, width, format]) => ({ name, width, format }))));
		return f;
	};
	const list = await make('My stocks.xlsx', 'Trades', [['Stock', 18], ['Date', 14, 'dd-mmm-yyyy'], ['Type', 10], ['Quantity', 12], ['Price', 14, '#,##0.00'], ['Charges', 12, '#,##0.00']]);
	const prices = await make('Stock prices.xlsx', 'Prices', [['Stock', 18], ['Price', 14, '#,##0.00'], ['Previous close', 16, '#,##0.00']]);
	return { list, prices };
}

// ---------- stop-losses and targets ----------
export function setStop(sym: string, kind: string, value: unknown) {
	const v = parseNumber(value);
	if (kind !== 'price' && kind !== 'percent' && kind !== 'trailing') throw new UserError('Pick how the stop-loss is set');
	if (!v || v <= 0) throw new UserError(kind === 'price' ? 'Enter the stop-loss price' : 'Enter the percentage');
	if (kind !== 'price' && v >= 100) throw new UserError('The percentage must be under 100');
	const price = quote(sym)?.price ?? null;
	if (kind === 'trailing' && price === null) throw new UserError('A trailing stop needs a current price, and this stock has none.');
	const s = readState();
	s.stops[sym] = { kind, value: v, armed: true, peak: kind === 'trailing' ? price : null, setOn: today(), firedAt: null, firedPrice: null };
	saveState(s);
}
export function clearStop(sym: string) {
	const s = readState();
	delete s.stops[sym];
	saveState(s);
}
export function addTarget(sym: string, side: string, price: unknown, note: string): Target {
	const p = parseNumber(price);
	if (side !== 'sell' && side !== 'buy') throw new UserError('Sell or buy more?');
	if (!p || p <= 0) throw new UserError('Enter the target price');
	const s = readState();
	const list = s.targets[sym] ?? [];
	if (list.length >= 10) throw new UserError('Up to 10 targets per stock');
	const t: Target = { id: crypto.randomBytes(5).toString('hex'), side, price: p, note: note.trim().slice(0, 120), armed: true, firedAt: null, firedPrice: null };
	s.targets[sym] = [...list, t].sort((a, b) => b.price - a.price);
	saveState(s);
	return t;
}
export function removeTarget(sym: string, id: string) {
	const s = readState();
	s.targets[sym] = (s.targets[sym] ?? []).filter((t) => t.id !== id);
	if (!s.targets[sym].length) delete s.targets[sym];
	saveState(s);
}
export function watch(sym: string, on: boolean) {
	const symbol = cleanSymbol(sym);
	if (!symbol || symbol.length > 60 || /[<>"\\/]/.test(symbol)) throw new UserError('Enter the stock, e.g. RELIANCE');
	const s = readState();
	if (on && s.watch.length >= 100 && !s.watch.includes(symbol)) throw new UserError('The watchlist holds up to 100 stocks');
	s.watch = on ? [...new Set([...s.watch, symbol])] : s.watch.filter((x) => x !== symbol);
	saveState(s);
	version++;
	return symbol;
}
export function saveNote(sym: string, note: string, group: string) {
	const s = readState();
	const text = note.trim().slice(0, 4000);
	const g = group.trim().replace(/\s+/g, ' ').slice(0, 40);
	if (text) s.notes[sym] = text;
	else delete s.notes[sym];
	if (g) s.groups[sym] = Object.values(s.groups).find((x) => x.toLowerCase() === g.toLowerCase()) ?? g; // one spelling per group
	else delete s.groups[sym];
	saveState(s);
	version++;
}
export const stopsView = (s: State, avgOf: (sym: string) => number) => Object.fromEntries(Object.entries(s.stops).map(([sym, x]) => [sym, { ...x, level: stopLevel(x, avgOf(sym)) }]));

export type Alert = { title: string; body: string; page: string };
/** Checks every stop-loss and target against the sheet's prices; each goes off once per crossing. */
export function checkAlerts(now = Date.now()): Alert[] {
	if (!slots.prices.data) return [];
	const s = readState();
	const held = new Map(holdings(replay(trades()), today(now)).map((h) => [h.symbol, h]));
	const at = new Date(now).toISOString();
	const out: Alert[] = [];
	let changed = false;
	const from = pricesAt() ?? now;
	const asOf = now - from > 60 * 60_000 ? ` Price from ${new Date(from).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' })}.` : '';
	for (const sym of new Set([...Object.keys(s.stops), ...Object.keys(s.targets)])) {
		const price = quote(sym)?.price;
		if (price === undefined) continue;
		const h = held.get(sym);
		const qty = h?.qty ?? 0;
		const pl = h ? Math.round((price - h.avg) * qty) : 0;
		const result = `${pl >= 0 ? 'gain' : 'loss'} of ${inr(Math.abs(pl))}`;
		const page = `/stock/${encodeURIComponent(sym)}`;
		if (s.stops[sym]) {
			const r = checkStop(s.stops[sym], price, h?.avg ?? 0, at);
			if (JSON.stringify(r.stop) !== JSON.stringify(s.stops[sym])) {
				s.stops[sym] = r.stop;
				changed = true;
			}
			if (r.fired) out.push({ title: `${sym} hit your stop-loss`, body: `Now ${inr(price)}, stop ${inr(r.level!)}.${qty ? ` You hold ${qty}: ${result} at this price.` : ''}${asOf} Nothing was sold: place the order with your broker.`, page });
		}
		(s.targets[sym] ?? []).forEach((t, i) => {
			const r = checkTarget(t, price, at);
			if (r.target === t) return;
			s.targets[sym][i] = r.target;
			changed = true;
			if (r.fired) out.push({ title: `${sym} reached your ${t.side === 'sell' ? 'sell' : 'buy-more'} target`, body: `Now ${inr(price)}, target ${inr(t.price)}.${t.note ? ` ${t.note}.` : ''}${t.side === 'sell' && qty ? ` Selling your ${qty} here: ${result}.` : ''}${asOf} Place the order with your broker if you still want to.`, page });
		});
	}
	if (changed) {
		saveState(s);
		version++;
	}
	return out;
}
