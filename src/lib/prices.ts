// Reading your price file, whichever way it is laid out:
//  - "now":     one row per stock with its current price (the usual one)
//  - "history": rows of stock + date + price, many dates per stock
//  - "grid":    dates down the side, one column per stock
import { isHoliday } from './dates.ts';
import { cleanSymbol, parseDate, parseNumber } from './stocks.ts';

export type PField = 'symbol' | 'name' | 'price' | 'prevClose' | 'change' | 'changePct' | 'open' | 'high' | 'low' | 'volume' | 'high52' | 'low52' | 'time';
export const PFIELDS: { id: PField; label: string; required: boolean }[] = [
	{ id: 'symbol', label: 'Stock', required: true },
	{ id: 'price', label: 'Price now', required: true },
	{ id: 'prevClose', label: 'Previous close', required: false },
	{ id: 'change', label: 'Change (₹)', required: false },
	{ id: 'changePct', label: 'Change (%)', required: false },
	{ id: 'open', label: 'Open', required: false },
	{ id: 'high', label: 'Day high', required: false },
	{ id: 'low', label: 'Day low', required: false },
	{ id: 'volume', label: 'Volume', required: false },
	{ id: 'high52', label: '52-week high', required: false },
	{ id: 'low52', label: '52-week low', required: false },
	{ id: 'time', label: 'Date or time', required: false },
	{ id: 'name', label: 'Company name', required: false }
];
// the surest word first; the order of fields matters (each column is used once)
const HINTS: [PField, RegExp[], RegExp?][] = [
	['high52', [/52.*h/i]],
	['low52', [/52.*l/i]],
	['prevClose', [/prev|yesterday|prvsclsg/i]],
	['changePct', [/(chg|chng|change|gain|move).*(%|pct|percent)|(%|pct|percent).*(chg|chng|change|gain)|^%$/i]],
	['change', [/^(net |day |today'?s? )?(chg|chng|change)\b/i]],
	['open', [/^(day )?open|^opnpric/i], /interest/i],
	['high', [/^(day'?s? |today'?s? )?high|^hghpric/i]],
	['low', [/^(day'?s? |today'?s? )?low\b|^lwpric/i]],
	['volume', [/^(vol\b|volume|traded qty|ttltradgvol)/i], /avg|average/i],
	['price', [/^(ltp|cmp|last traded price|last price|current price|live price|market price|price now|lastpric)\b/i, /^(price|close|last|rate|close price|clspric|current|adj close)\b/i, /price|ltp|cmp/i], /avg|average|buy|cost|target|stop/i],
	['time', [/^(date|time|timestamp|updated|last updated|as of|traddt|datetime)/i, /\b(date|time)\b/i], /buy|purchase|expiry/i],
	['symbol', [/^(symbol|ticker|trading ?symbol|tckrsymb|scrip|nse symbol|nse code|stock symbol|stock code|script)/i, /^(stock|instrument|security|share)/i, /^(company|name)/i]],
	['name', [/^(company|name|security name|stock name)/i, /name/i]]
];
const tidy = (h: string) => String(h).replace(/[_.\n]+/g, ' ').replace(/\s+/g, ' ').trim();

export function guessPriceColumns(header: string[]): Partial<Record<PField, number>> {
	const out: Partial<Record<PField, number>> = {};
	const taken = new Set<number>();
	for (const [f, yes, no] of HINTS) {
		for (const re of yes) {
			const i = header.findIndex((h, k) => !taken.has(k) && re.test(tidy(h)) && !no?.test(tidy(h)));
			if (i < 0) continue;
			out[f] = i;
			taken.add(i);
			break;
		}
	}
	return out;
}

export type Bar = { d: string; o: number; h: number; l: number; c: number; v: number };
export type PriceRow = {
	symbol: string;
	name: string;
	price: number;
	prevClose: number | null;
	open: number | null;
	high: number | null;
	low: number | null;
	volume: number | null;
	high52: number | null;
	low52: number | null;
	time: number | null; // when the sheet says the price is from (ms), if it says
	row: number; // the row in the sheet
};
export type Layout = 'now' | 'history' | 'grid' | 'internet';
export type PriceBook = { layout: Layout; rows: Map<string, PriceRow>; bars: Map<string, Bar[]>; missing: string[] };

const IST = 330 * 60_000;
export const istDay = (ms: number) => new Date(ms + IST).toISOString().slice(0, 10);
/** 15:30 IST on a day. */
export const closeOf = (day: string) => Date.parse(`${day}T10:00:00Z`);

/** A date, a date and time, or null. Excel stores wall-clock time with no zone: it is read as Indian time. */
export function cellTime(v: unknown): number | null {
	if (v instanceof Date && !Number.isNaN(v.getTime())) {
		if (v.getUTCFullYear() < 1990) return null; // a time with no day
		const ms = v.getTime();
		return ms % 86_400_000 === 0 ? closeOf(v.toISOString().slice(0, 10)) : ms - IST;
	}
	if (typeof v === 'number' && v > 20000 && v < 80000) return cellTime(new Date(Date.UTC(1899, 11, 30) + Math.round(v * 86_400) * 1000));
	const day = parseDate(v);
	if (!day) return null;
	const t = String(v).match(/[T\s](\d{1,2}):(\d{2})(?::(\d{2}))?\s*(am|pm)?/i);
	if (!t) return closeOf(day);
	const h = (Number(t[1]) % (t[4] ? 12 : 24)) + (/pm/i.test(t[4] ?? '') ? 12 : 0);
	return Date.parse(`${day}T00:00:00Z`) + (h * 3600 + Number(t[2]) * 60 + Number(t[3] ?? 0)) * 1000 - IST;
}

/** The header row: the first of the top 25 that names a stock and a price, or a date followed by stock names. */
export function findPriceHeader(rows: unknown[][]): number {
	for (let i = 0; i < Math.min(rows.length, 25); i++) {
		const g = guessPriceColumns(rows[i].map((c) => String(c ?? '')));
		if (g.symbol !== undefined && g.price !== undefined) return i;
	}
	for (let i = 0; i < Math.min(rows.length, 25); i++) if (isGrid(rows[i], rows[i + 1])) return i;
	return -1;
}
const isGrid = (head: unknown[] | undefined, next: unknown[] | undefined) =>
	!!head && !!next && /^(date|day|time|timestamp)?$/i.test(String(head[0] ?? '').trim()) && cellTime(next[0]) !== null && head.slice(1).some((h, i) => String(h ?? '').trim() && parseNumber(next[i + 1]) !== null);

export class SheetError extends Error {}

export function readPrices(rows: unknown[][], nums: number[], h: number, map: Partial<Record<PField, number>>): PriceBook {
	const head = rows[h] ?? [];
	const body = rows.slice(h + 1);
	const bodyNums = nums.slice(h + 1);
	const book: PriceBook = { layout: 'now', rows: new Map(), bars: new Map(), missing: [] };

	if (map.symbol === undefined && isGrid(head, body[0])) {
		if (map.price !== undefined && !head.slice(1).some((x, i) => i + 1 !== map.price && String(x ?? '').trim() && !/open|high|low|close|vol|price|change/i.test(String(x)))) throw new SheetError('This sheet has dates and prices but no stock name. Use one with a column for the stock, or a column per stock.');
		book.layout = 'grid';
		head.forEach((name, col) => {
			const symbol = cleanSymbol(String(name ?? ''));
			if (!col || !symbol) return;
			const bars = body.flatMap((r) => {
				const t = cellTime(r[0]);
				const p = parseNumber(r[col]);
				return t === null || p === null || p <= 0 ? [] : [{ t, bar: flat(istDay(t), p) }];
			});
			addSeries(book, symbol, symbol, bars, h);
		});
	} else {
		if (map.symbol === undefined || map.price === undefined) throw new SheetError(`The price file needs a column for the stock and one for its price. Pick them in Settings → Your files.`);
		const get = (r: unknown[], f: PField) => (map[f] === undefined ? null : r[map[f]!]);
		const n = (r: unknown[], f: PField) => parseNumber(get(r, f));
		const parsed: PriceRow[] = [];
		body.forEach((r, i) => {
			const symbol = cleanSymbol(String(get(r, 'symbol') ?? ''));
			if (!symbol) return;
			const price = n(r, 'price');
			if (price === null || price <= 0) return void book.missing.push(symbol);
			const change = n(r, 'change');
			const pct = n(r, 'changePct');
			const prev = n(r, 'prevClose') ?? (change !== null ? price - change : pct !== null && pct > -100 ? price / (1 + pct / 100) : null);
			parsed.push({ symbol, name: String(get(r, 'name') ?? '').trim() || symbol, price, prevClose: prev && prev > 0 ? Math.round(prev * 100) / 100 : null, open: n(r, 'open') || null, high: n(r, 'high') || null, low: n(r, 'low') || null, volume: n(r, 'volume'), high52: n(r, 'high52') || null, low52: n(r, 'low52') || null, time: cellTime(get(r, 'time')), row: bodyNums[i] });
		});
		const days = new Map<string, Set<string>>();
		for (const p of parsed) if (p.time !== null) days.set(p.symbol, (days.get(p.symbol) ?? new Set()).add(istDay(p.time)));
		if ([...days.values()].some((s) => s.size > 1)) {
			book.layout = 'history';
			const groups = new Map<string, PriceRow[]>();
			for (const p of parsed) if (p.time !== null) groups.set(p.symbol, [...(groups.get(p.symbol) ?? []), p]);
			for (const [sym, list] of groups)
				addSeries(book, sym, list.at(-1)!.name, list.map((p) => ({ t: p.time!, bar: { d: istDay(p.time!), o: p.open ?? p.price, h: Math.max(p.high ?? 0, p.price), l: Math.min(p.low ?? p.price, p.price), c: p.price, v: p.volume ?? 0 } })), list.at(-1)!.row);
		} else for (const p of parsed) book.rows.set(p.symbol, p);
	}
	book.missing = [...new Set(book.missing)].filter((s) => !book.rows.has(s));
	if (!book.rows.size && body.length) throw new SheetError('No prices were found in the price file. If they come from Excel formulas, open the file in Excel and save it once.');
	return book;
}
const flat = (d: string, p: number): Bar => ({ d, o: p, h: p, l: p, c: p, v: 0 });

function addSeries(book: PriceBook, symbol: string, name: string, pts: { t: number; bar: Bar }[], row: number) {
	if (!pts.length) return void book.missing.push(symbol);
	pts.sort((a, b) => a.t - b.t);
	const byDay = new Map<string, Bar>();
	for (const { bar } of pts) {
		const was = byDay.get(bar.d);
		byDay.set(bar.d, was ? { d: bar.d, o: was.o, h: Math.max(was.h, bar.h), l: Math.min(was.l, bar.l), c: bar.c, v: Math.max(was.v, bar.v) } : bar);
	}
	const bars = [...byDay.values()];
	const last = bars.at(-1)!;
	const year = bars.filter((b) => b.d > `${Number(last.d.slice(0, 4)) - 1}${last.d.slice(4)}`);
	book.bars.set(symbol, bars);
	book.rows.set(symbol, { symbol, name, price: last.c, prevClose: bars.at(-2)?.c ?? null, open: last.o, high: last.h, low: last.l, volume: last.v || null, high52: Math.max(...year.map((b) => b.h)), low52: Math.min(...year.map((b) => b.l)), time: pts.at(-1)!.t, row });
}

/** Index rows ("NIFTY 50", "^BSESN", "SENSEX"): shown at the top, not among the movers. */
export const isIndex = (sym: string) => /^\^|^NIFTY\b|^SENSEX$|^BANK ?NIFTY$|^INDIA VIX$/.test(sym);
const plainName = (s: string) => s.toUpperCase().replace(/&/g, ' AND ').replace(/[^A-Z0-9 ]/g, ' ').replace(/\b(LTD|LIMITED|THE|CO|COMPANY|CORPORATION|CORP|INDIA)\b/g, ' ').replace(/\s+/g, ' ').trim();

/** Finds a stock from your list in the price file: by your own link, its symbol, or its company name. */
export function findPrice(book: PriceBook, sym: string, links: Record<string, string>): PriceRow | null {
	const direct = book.rows.get(links[sym] ?? sym);
	if (direct) return direct;
	if (links[sym]) return null;
	const want = plainName(sym);
	if (!want) return null;
	const hits = [...book.rows.values()].filter((r) => plainName(r.name) === want || plainName(r.symbol) === want);
	return hits.length === 1 ? hits[0] : null; // two companies with the same plain name: ask, don't guess
}

/** NSE trades 09:15 to 15:30 IST, Monday to Friday, except the holidays that are certain (dates.ts). */
export function marketOpen(now = Date.now()): boolean {
	const t = new Date(now + IST);
	const mins = t.getUTCHours() * 60 + t.getUTCMinutes();
	return t.getUTCDay() >= 1 && t.getUTCDay() <= 5 && !isHoliday(istDay(now)) && mins >= 555 && mins <= 930;
}
/** The trading day a price belongs to: before the open it is still the last session's, and weekends count as Friday. */
export function tradingDay(ms: number): string {
	let t = ms + IST;
	const at = new Date(t);
	if (at.getUTCHours() * 60 + at.getUTCMinutes() < 555) t -= 86_400_000;
	while ([0, 6].includes(new Date(t).getUTCDay()) || isHoliday(new Date(t).toISOString().slice(0, 10))) t -= 86_400_000;
	return new Date(t).toISOString().slice(0, 10);
}
