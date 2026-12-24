// What the charts and the engine use: past prices from the internet when that is on, your own prices when it
// is off or fails. Everything about today still comes from your sheet.
import { adjusted, dividendsReceived, ratioAfter, staleFactor, type Dividend, type Paid, type Split } from '../actions.ts';
import { readings, risk, xirr, type Reading, type Risk } from '../engine.ts';
import { addDays } from '../fd.ts';
import { istDay } from '../prices.ts';
import { cleanSymbol, holdings, ordered, replay, type Trade } from '../stocks.ts';
import { history, ownDays, quote, sheetName, today, trades, type Candle, type Range } from './data.ts';
import { join, NetError, netHistory } from './net.ts';
import { readSettings } from './settings.ts';

type Close = { d: string; c: number };
export type Drawn = { candles: Candle[]; source: 'net' | 'sheet'; note: string; wrong: boolean; splits: Split[]; dividends: Dividend[] };
const day = (t: number) => istDay(t * 1000);

export async function chartFor(sym: string, range: Range): Promise<Drawn> {
	const own = (note = ''): Drawn => ({ candles: history(sym, range), source: 'sheet', note, wrong: false, splits: [], dividends: [] });
	if (!readSettings().onlineCharts) return own();
	const name = cleanSymbol(readSettings().netSymbols[sym] ? sym : sheetName(sym));
	try {
		const net = await netHistory(name, range);
		const daily = !['1d', '5d', '5y', 'max'].includes(range);
		const now = quote(sym)?.price;
		const last = net.candles.at(-1)!.c;
		const wrong = !!now && (now / last > 1.5 || now / last < 0.67);
		const note = wrong ? `The last price online (₹${last.toLocaleString('en-IN', { maximumFractionDigits: 2 })}) is far from the one in your sheet. It may be a different company, or your sheet's price is from before a split or bonus.` : '';
		return { ...net, candles: wrong ? net.candles : join(net.candles, ownDays(sym), daily), source: 'net', note, wrong };
	} catch (e) {
		if (!(e instanceof NetError)) throw e;
		return own(e.message);
	}
}
const closesOf = (d: Drawn): Close[] => d.candles.map((c) => ({ d: day(c.t), c: c.c }));

/** A few at a time, so a long list doesn't knock on the price site all at once. */
async function each<T>(list: string[], fn: (s: string) => Promise<T>): Promise<Record<string, T>> {
	const out: Record<string, T> = {};
	const queue = [...list];
	await Promise.all(Array.from({ length: Math.min(5, queue.length) }, async () => {
		for (let s = queue.shift(); s !== undefined; s = queue.shift()) out[s] = await fn(s);
	}));
	return out;
}
const niftyDays = async (range: Range): Promise<Close[]> => (readSettings().onlineCharts ? await netHistory('^NSEI', range).then((h) => h.candles.map((c) => ({ d: day(c.t), c: c.c })), () => []) : []);

// ---------- one stock ----------
export async function insightFor(sym: string): Promise<{ readings: Reading[]; risk: Risk | null; note: string; days: number; high: number | null; low: number | null }> {
	const d = await chartFor(sym, '1y');
	if (d.wrong) return { readings: [], risk: null, note: d.note, days: d.candles.length, high: null, low: null };
	const year = d.candles.length > 200; // enough to call it a year
	return { readings: readings(d.candles), risk: risk(closesOf(d), await niftyDays('1y')), note: d.source === 'sheet' ? d.note : '', days: d.candles.length, high: year ? Math.max(...d.candles.map((c) => c.h)) : null, low: year ? Math.min(...d.candles.map((c) => c.l)) : null };
}

// ---------- the whole portfolio ----------
export type Point = { d: string; value: number; invested: number; index: number | null; booked: number /* gains from sales so far */ };
/**
 * What your shares were worth each day, against what you had put into them, and what the same rupees on the
 * same days would be worth in the index. A stock joins on the day you bought it (one with no buy date counts
 * as held throughout). Stocks with no past prices are left out of every line.
 */
export function worthOverTime(all: Trade[], closes: Record<string, Close[]>, index: Close[], from: string): Point[] {
	const list = ordered(all).filter((t) => closes[t.symbol]?.length);
	const days = [...new Set(Object.values(closes).flat().map((x) => x.d))].sort();
	const syms = [...new Set(list.map((t) => t.symbol))];
	const at: Record<string, number> = {};
	const last: Record<string, number> = {};
	const out: Point[] = [];
	let held: { symbol: string; qty: number; invested: number }[] = [];
	let done = 0;
	let booked = 0;
	let units = 0;
	let ix = 0;
	let level = 0;
	// the index on the day of a trade, even one from before these days start
	const levelOn = (d: string) => (index.filter((x) => x.d <= d).at(-1) ?? index[0])?.c ?? 0;
	for (const d of days) {
		while (ix < index.length && index[ix].d <= d) level = index[ix++].c;
		const before = done;
		while (done < list.length && list[done].date <= d) done++;
		if (done !== before) {
			const book = replay(list.slice(0, done));
			held = holdings(book, d);
			booked = book.realized.reduce((s, r) => s + r.gain, 0);
			// each rupee in or out buys or sells the index at that day's level
			if (index.length) for (const t of list.slice(before, done)) units += ((t.side === 'buy' ? 1 : -1) * t.qty * t.price) / levelOn(t.date);
		}
		for (const s of syms) {
			let i = at[s] ?? 0;
			while (i < closes[s].length && closes[s][i].d <= d) last[s] = closes[s][i++].c;
			at[s] = i;
		}
		if (d < from || (!held.length && !out.length)) continue;
		// before a stock's first known price it is worth what it cost, so the line doesn't jump
		const value = held.reduce((sum, h) => sum + (last[h.symbol] ? last[h.symbol] * h.qty : h.invested), 0);
		out.push({ d, value: Math.round(value), invested: Math.round(held.reduce((s, h) => s + h.invested, 0)), index: level ? Math.round(units * level) : null, booked: Math.round(booked) });
	}
	return out;
}

export async function portfolioChart(range: Range) {
	const all = trades();
	// the lines need every day since the first buy to be right, so short ranges are cut from a longer one
	const oldest = all.filter((t) => t.date).map((t) => t.date).sort()[0] ?? today();
	const span = { '1d': 1, '5d': 7, '1mo': 31, '3mo': 92, '1y': 366, '3y': 1096, '5y': 1827, max: 40_000 }[range];
	const from = addDays(today(), -span);
	const drawn = await each([...new Set(all.map((t) => t.symbol))], (s) => chartFor(s, range));
	// the comparison starts at your first buy, which can be long before the days shown
	let index = await niftyDays(range);
	if (index.length && index[0].d > oldest) {
		const longer = await niftyDays(oldest > addDays(today(), -1090) ? '3y' : 'max');
		index = [...longer.filter((x) => x.d < index[0].d), ...index];
	}
	const ok = Object.entries(drawn).filter(([, d]) => d.candles.length && !d.wrong);
	const closes = Object.fromEntries(ok.map(([s, d]) => [s, closesOf(d)]));
	const facts = Object.fromEntries(ok.map(([s, d]) => [s, { splits: d.splits, closes: closes[s] }]));
	const points = worthOverTime(adjusted(all, facts), closes, index, from);
	// comparing with the index is only fair when it covers all the buying
	const fair = index.length > 0 && index[0].d <= addDays(oldest, 31) && all.every((t) => t.date);
	return { points: points.map((p) => ({ ...p, index: fair ? p.index : null })), missing: Object.keys(drawn).filter((s) => !closes[s]) };
}

export type Month = { m: string; gain: number; pct: number | null };
/** What each month brought: the change in what you hold, plus gains booked, without money you put in or took out. */
export function byMonth(points: Point[], fromStart: boolean): Month[] {
	const last = new Map<string, Point>();
	for (const p of points) last.set(p.d.slice(0, 7), p);
	const profit = (p: Point) => p.value - p.invested + p.booked;
	const months = [...last];
	return months.flatMap(([m, p], i) => {
		// the first month only counts if the lines begin with your first buy; otherwise its start isn't known
		if (!i && !fromStart) return [];
		const was = i ? months[i - 1][1] : null;
		const base = (was?.value ?? 0) + Math.max(0, p.invested - (was?.invested ?? 0));
		const gain = Math.round(profit(p) - (was ? profit(was) : 0));
		return [{ m, gain, pct: base > 0 ? gain / base : null }];
	});
}
export async function months(): Promise<{ months: Month[]; missing: string[] }> {
	const { points, missing } = await portfolioChart('3y');
	const oldest = trades().filter((t) => t.date && !missing.includes(t.symbol)).map((t) => t.date).sort()[0] ?? '';
	const undated = trades().some((t) => !t.date);
	return { months: byMonth(points, !undated && !!points.length && oldest >= addDays(today(), -1090)), missing };
}

export type Summary = { rate: number | null; rateLeftOut: string[]; mix: Risk | null; mixLeftOut: string[] };
/** Your yearly return, and how today's mix of shares behaved over the past year. */
export async function summary(): Promise<Summary> {
	const all = trades();
	const now = today();
	const held = holdings(replay(all), now);
	// XIRR needs every rupee's date and today's price for what is still held
	const bad = new Set([...all.filter((t) => !t.date).map((t) => t.symbol), ...held.filter((h) => !quote(h.symbol)).map((h) => h.symbol)]);
	const flows = [
		...all.filter((t) => !bad.has(t.symbol)).map((t) => ({ d: t.date, amount: t.side === 'buy' ? -(t.qty * t.price + t.charges) : t.qty * t.price - t.charges })),
		...held.filter((h) => !bad.has(h.symbol)).map((h) => ({ d: now, amount: h.qty * quote(h.symbol)!.price }))
	];
	const drawn = await each(held.map((h) => h.symbol), (s) => chartFor(s, '1y'));
	const use = held.filter((h) => !drawn[h.symbol].wrong && drawn[h.symbol].candles.length >= 200 && quote(h.symbol));
	const days = new Map<string, number>();
	const count = new Map<string, number>();
	for (const h of use) for (const { d, c } of closesOf(drawn[h.symbol])) {
		days.set(d, (days.get(d) ?? 0) + c * h.qty);
		count.set(d, (count.get(d) ?? 0) + 1);
	}
	const mix = [...days].filter(([d]) => count.get(d) === use.length).sort(([a], [b]) => a.localeCompare(b)).map(([d, c]) => ({ d, c }));
	return { rate: xirr(flows), rateLeftOut: [...bad], mix: risk(mix, await niftyDays('1y')), mixLeftOut: held.filter((h) => !use.includes(h)).map((h) => h.symbol) };
}

export type Checks = { stale: { symbol: string; row: number; date: string; ratio: number; splitOn: string }[]; dividends: Paid[]; failed: string[]; on: boolean };
/** Rows from before a split or bonus that still have the old quantity, and dividends you should have got. */
export async function checks(): Promise<Checks> {
	const on = readSettings().onlineCharts;
	const all = trades();
	const out: Checks = { stale: [], dividends: [], failed: [], on };
	if (!on) return out;
	const syms = [...new Set(all.map((t) => t.symbol))];
	const drawn = await each(syms, (s) => chartFor(s, 'max'));
	for (const s of syms) {
		const d = drawn[s];
		if (d.source !== 'net') {
			out.failed.push(s);
			continue;
		}
		const closes = closesOf(d);
		const mine = all.filter((t) => t.symbol === s);
		for (const t of mine) {
			const f = staleFactor(t, d.splits, closes);
			if (f !== 1) out.stale.push({ symbol: s, row: Number(t.id.split('-')[0]), date: t.date, ratio: ratioAfter(d.splits, t.date), splitOn: d.splits.filter((x) => x.d > t.date).at(-1)!.d });
		}
		if (d.wrong && !out.stale.some((x) => x.symbol === s)) out.failed.push(s);
		else out.dividends.push(...dividendsReceived(adjusted(mine, { [s]: { splits: d.splits, closes } }), s, d.dividends, today()));
	}
	out.dividends.sort((a, b) => b.d.localeCompare(a.d));
	return out;
}
