// Current prices from the internet, for someone who keeps no price file. Only used when chosen in Settings.
// Yahoo Finance's free chart data, one small request per stock; only the stock's symbol is sent.
import { isIndex, marketOpen, type PriceBook, type PriceRow } from '../prices.ts';
import { latest, NetError, netSymbol } from './net.ts';
import { readJson, writeJson } from './settings.ts';

const EVERY = { open: 2 * 60_000, closed: 30 * 60_000, failed: 5 * 60_000 };
type Got = { row: PriceRow | null; asked: number; from: string; error: string };
let got: Map<string, Got> | null = null;
let busy: Promise<void> | null = null;
let onNew: () => void = () => {};
export const whenPricesArrive = (fn: () => void) => (onNew = fn);
const load = () => (got ??= new Map(Object.entries(readJson<Record<string, Got>>('live.json', {}))));
export function resetLive() {
	got = null;
	busy = null;
}

const due = (sym: string, now: number) => {
	const g = load().get(sym);
	if (!g || g.from !== netSymbol(sym)) return true;
	return now - g.asked >= (g.error ? EVERY.failed : marketOpen(now) || marketOpen(g.asked) ? EVERY.open : EVERY.closed);
};
async function fetchAll(syms: string[], now: number) {
	const queue = [...syms];
	const all = load();
	let changed = false;
	await Promise.all(
		Array.from({ length: Math.min(5, queue.length) }, async () => {
			for (let s = queue.shift(); s !== undefined; s = queue.shift()) {
				const from = netSymbol(s);
				const was = all.get(s);
				try {
					const found = await latest(from);
					const row = { ...found, symbol: s, name: isIndex(s) ? s : found.name };
					if (JSON.stringify(row) !== JSON.stringify(was?.row)) changed = true;
					all.set(s, { row, asked: now, from, error: '' });
				} catch (e) {
					if (!(e instanceof NetError)) throw e;
					if (was?.error !== e.message) changed = true;
					// the last price stays, unless the symbol was changed to another company's
					all.set(s, { row: was && was.from === from ? was.row : null, asked: now, from, error: e.message });
				}
			}
		})
	);
	if (changed) {
		writeJson('live.json', Object.fromEntries(all));
		onNew();
	}
}
/** What is known now. New prices are fetched behind the page; only the very first ones are waited for. */
export async function liveBook(syms: string[], now = Date.now()): Promise<{ book: PriceBook; error: string | null }> {
	const list = [...new Set(syms)];
	const want = list.filter((s) => due(s, now));
	if (want.length && !busy) busy = fetchAll(want, now).finally(() => (busy = null));
	if (busy && list.length && !list.some((s) => load().get(s)?.row)) await busy;
	const rows = new Map<string, PriceRow>();
	const errors: string[] = [];
	for (const s of list) {
		const g = load().get(s);
		if (g?.row) rows.set(s, g.row);
		if (g?.error) errors.push(g.error);
	}
	const down = list.length > 0 && errors.length === list.length;
	return { book: { layout: 'internet', rows, bars: new Map(), missing: list.filter((s) => !rows.has(s)) }, error: down ? `${errors[0]}${rows.size ? ' Showing the last prices it got.' : ''}` : null };
}
