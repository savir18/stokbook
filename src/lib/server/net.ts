// Past prices for the charts, from Yahoo Finance's free chart data (no key). Only the stock's symbol is sent.
// Today's price comes from your price file, unless you chose the internet for that too (live.ts).
import type { Dividend, Split } from '../actions.ts';
import type { Bar, PriceRow } from '../prices.ts';
import { istDay } from '../prices.ts';
import { readSettings } from './settings.ts';

export type Candle = { t: number; o: number; h: number; l: number; c: number; v: number };
export type Range = '1d' | '5d' | '1mo' | '3mo' | '1y' | '3y' | '5y' | 'max';
const STEP: Record<Range, string> = { '1d': '5m', '5d': '15m', '1mo': '1d', '3mo': '1d', '1y': '1d', '3y': '1d', '5y': '1wk', max: '1mo' };
const KEEP: Record<Range, number> = { '1d': 60_000, '5d': 5 * 60_000, '1mo': 30 * 60_000, '3mo': 3_600_000, '1y': 3_600_000, '3y': 3 * 3_600_000, '5y': 6 * 3_600_000, max: 12 * 3_600_000 };
const base = () => process.env.STOKBOOK_NET_URL || 'https://query1.finance.yahoo.com';

export type History = { candles: Candle[]; splits: Split[]; dividends: Dividend[] };
export class NetError extends Error {}
const cache = new Map<string, { at: number; keep: number; value: Promise<History> }>();

/** The symbol Yahoo knows: yours if you set one, else the NSE one. */
export const netSymbol = (sym: string) => readSettings().netSymbols[sym] ?? (/^\^/.test(sym) ? sym : ({ 'NIFTY 50': '^NSEI', NIFTY: '^NSEI', SENSEX: '^BSESN', 'BANK NIFTY': '^NSEBANK', BANKNIFTY: '^NSEBANK', 'NIFTY BANK': '^NSEBANK' } as Record<string, string>)[sym] ?? `${sym}.NS`);

type Q = Record<'open' | 'high' | 'low' | 'close' | 'volume', (number | null)[] | undefined>;
type Meta = { regularMarketPrice?: number; regularMarketTime?: number; previousClose?: number; chartPreviousClose?: number; regularMarketDayHigh?: number; regularMarketDayLow?: number; regularMarketVolume?: number; fiftyTwoWeekHigh?: number; fiftyTwoWeekLow?: number; longName?: string; shortName?: string };
type Reply = { chart?: { result?: { meta?: Meta; timestamp?: number[]; indicators?: { quote?: Q[] }; events?: { dividends?: Record<string, { date?: number; amount?: number }>; splits?: Record<string, { date?: number; numerator?: number; denominator?: number }> } }[] } };
async function ask(symbol: string, query: string): Promise<Reply> {
	let res: Response;
	try {
		res = await fetch(`${base()}/v8/finance/chart/${encodeURIComponent(symbol)}?${query}&includePrePost=false`, { headers: { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)', accept: 'application/json' }, signal: AbortSignal.timeout(12_000) });
	} catch {
		throw new NetError('Prices could not be fetched: no internet, or the price site did not answer.');
	}
	if (res.status === 404) throw new NetError(`The price site has no stock called ${symbol}.`);
	if (!res.ok) throw new NetError(res.status === 429 ? 'The price site is busy; try again in a minute.' : `The price site answered with an error (${res.status}).`);
	try {
		return (await res.json()) as Reply;
	} catch {
		throw new NetError('The price site sent an answer that makes no sense.');
	}
}

/** The price now, with the previous close and the day's and year's range when the site gives them. */
export async function latest(symbol: string): Promise<Omit<PriceRow, 'symbol'>> {
	const r = (await ask(symbol, 'range=1d&interval=1d')).chart?.result?.[0];
	const m = r?.meta ?? {};
	const q = r?.indicators?.quote?.[0];
	const pos = (n: unknown) => (typeof n === 'number' && Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null);
	const price = pos(m.regularMarketPrice) ?? pos(q?.close?.at(-1));
	const time = m.regularMarketTime ?? r?.timestamp?.at(-1);
	if (!price || !time) throw new NetError(`The price site has no price for ${symbol}.`);
	return { name: m.longName || m.shortName || symbol.replace(/\.(NS|BO)$/, ''), price, prevClose: pos(m.previousClose) ?? pos(m.chartPreviousClose), open: pos(q?.open?.at(-1)), high: pos(m.regularMarketDayHigh), low: pos(m.regularMarketDayLow), volume: m.regularMarketVolume || null, high52: pos(m.fiftyTwoWeekHigh), low52: pos(m.fiftyTwoWeekLow), time: time * 1000, row: 0 };
}

async function load(symbol: string, range: Range): Promise<History> {
	const now = Math.floor(Date.now() / 1000);
	const span = range === '3y' ? `period1=${now - 3 * 365 * 86400}&period2=${now}` : `range=${range}`; // Yahoo has no 3-year range
	const j = await ask(symbol, `${span}&interval=${STEP[range]}&events=div%2Csplit`);
	const r = j.chart?.result?.[0];
	const q = r?.indicators?.quote?.[0];
	const out: Candle[] = [];
	(r?.timestamp ?? []).forEach((t, i) => {
		const c = q?.close?.[i];
		if (c == null) return; // nothing traded
		out.push({ t, o: q?.open?.[i] ?? c, h: q?.high?.[i] ?? c, l: q?.low?.[i] ?? c, c, v: q?.volume?.[i] ?? 0 });
	});
	if (!out.length) throw new NetError(`The price site has no history for ${symbol}.`);
	const byDay = <T extends { d: string }>(a: T[]) => a.sort((x, y) => x.d.localeCompare(y.d));
	return {
		candles: out,
		dividends: byDay(Object.values(r?.events?.dividends ?? {}).flatMap((x) => (x.date && x.amount && x.amount > 0 ? [{ d: istDay(x.date * 1000), amount: x.amount }] : []))),
		splits: byDay(Object.values(r?.events?.splits ?? {}).flatMap((x) => (x.date && x.numerator && x.denominator ? [{ d: istDay(x.date * 1000), ratio: x.numerator / x.denominator }] : [])))
	};
}
export function netHistory(sym: string, range: Range): Promise<History> {
	const symbol = netSymbol(sym);
	const key = `${symbol} ${range}`;
	const hit = cache.get(key);
	if (hit && Date.now() - hit.at < hit.keep) return hit.value;
	const value = load(symbol, range);
	cache.set(key, { at: Date.now(), keep: KEEP[range], value });
	// a failure is remembered for a minute, so a page with many stocks doesn't hammer the site
	value.catch(() => cache.set(key, { at: Date.now(), keep: 60_000, value }));
	if (cache.size > 400) cache.delete(cache.keys().next().value!);
	return value;
}
export const clearNet = () => cache.clear();

/** Fetched history with your own newer prices on the end. */
export function join(net: Candle[], own: Bar[], daily: boolean): Candle[] {
	if (!net.length || !daily) return net;
	const last = istDay(net.at(-1)!.t * 1000);
	const newer = own.filter((b) => b.d > last).map((b) => ({ t: Date.parse(`${b.d}T03:45:00Z`) / 1000, o: b.o, h: b.h, l: b.l, c: b.c, v: b.v }));
	const same = own.find((b) => b.d === last);
	const out = [...net];
	if (same) {
		const n = out.at(-1)!;
		out[out.length - 1] = { ...n, h: Math.max(n.h, same.c), l: Math.min(n.l, same.c), c: same.c };
	}
	return [...out, ...newer];
}
