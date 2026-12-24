// Reads the trade history a broker lets you download (Zerodha, Groww, Upstox and most others) and works out
// which of those trades your list doesn't have yet. Pure logic: nothing is written here.
import { cleanSymbol, guessColumns, parseNumber, rowsToTrades, type Side, type Trade } from './stocks.ts';

export type Found = { symbol: string; date: string; side: Side; qty: number; price: number; charges: number; fills: number /* rows in the broker's file */ };
export type Read = { found: Found[]; derivatives: number; notDone: number; problems: { row: number; message: string }[] };
export type Compared = Found & { status: 'new' | 'have' | 'part' | 'undated'; have: number };

const tidy = (v: unknown) => String(v ?? '').replace(/[_.\n]+/g, ' ').replace(/\s+/g, ' ').trim();
/** Columns that would be mistaken for the ones that matter. */
const NOISE = /strike|expiry|trigger|limit price|\b(order|trade|exchange|settlement)\b.*\b(id|no|num|number)\b|trade num|isin|scrip code|scripcode|closing|market price|ltp|series|auction/i;

function headerOf(rows: unknown[][]): { at: number; head: string[]; map: ReturnType<typeof guessColumns> } | null {
	for (let i = 0; i < Math.min(rows.length, 40); i++) {
		const names = Array.from(rows[i] ?? [], tidy);
		const hasDay = names.some((n) => /\bdate\b/i.test(n));
		const head = names.map((n) => (NOISE.test(n) || (hasDay && /\btime\b/i.test(n) && !/\bdate\b/i.test(n)) ? '' : n));
		const map = guessColumns(head);
		if (map.symbol !== undefined && map.qty !== undefined && map.date !== undefined && map.side !== undefined && (map.price !== undefined || map.amount !== undefined)) return { at: i, head: names, map };
	}
	return null;
}

/** Returns null when no sheet looks like a list of trades. */
export function readBroker(sheets: { rows: unknown[][]; nums: number[] }[]): Read | null {
	for (const s of sheets) {
		const h = headerOf(s.rows);
		if (!h) continue;
		const col = (re: RegExp) => h.head.findIndex((n) => re.test(n));
		const [segment, kind, strike, status] = [col(/^segment$/i), col(/^instrument( type)?$|^product type$/i), col(/strike/i), col(/status/i)];
		const read: Read = { found: [], derivatives: 0, notDone: 0, problems: [] };
		const rows: unknown[][] = [];
		const nums: number[] = [];
		s.rows.slice(h.at + 1).forEach((r, i) => {
			if (!r.some((c) => tidy(c))) return;
			const text = (c: number) => (c < 0 ? '' : tidy(r[c]));
			// options, futures, currency and commodities don't belong in a list of shares
			if (/^(n?fo|f&o|fno|nfo|bfo|cds|bcd|mcx|com|cur|nse_fo|bse_fo)\b|deriv|option|future|commod|currency/i.test(text(segment)) || /option|future|^(ce|pe|fut|opt)/i.test(text(kind)) || (parseNumber(strike < 0 ? null : r[strike]) ?? 0) > 0) return void read.derivatives++;
			if (text(status) && !/exec|complete|trad|success|fill/i.test(text(status))) return void read.notDone++;
			rows.push(r);
			nums.push(s.nums[h.at + 1 + i]);
		});
		const by = new Map<string, Found & { value: number }>();
		for (const p of rowsToTrades(rows, nums, h.map)) {
			if (!p.trade) {
				read.problems.push({ row: p.row, message: p.error ?? '' });
				continue;
			}
			// one order is often filled in pieces: a day's buys of a stock become one row at their average price
			const t = p.trade;
			const key = `${t.symbol}|${t.date}|${t.side}`;
			const was = by.get(key) ?? { ...t, qty: 0, charges: 0, value: 0, fills: 0 };
			was.qty += t.qty;
			was.value += t.qty * t.price;
			was.charges = Math.round((was.charges + t.charges) * 100) / 100;
			was.fills++;
			by.set(key, was);
		}
		read.found = [...by.values()].map(({ value, ...t }) => ({ ...t, price: Math.round((value / t.qty) * 1e4) / 1e4 })).sort((a, b) => a.date.localeCompare(b.date) || a.symbol.localeCompare(b.symbol));
		return read;
	}
	return null;
}

/** Marks what the list already has: the same stock, day and side, whatever the split into rows. */
export function compare(found: Found[], list: Trade[]): Compared[] {
	return found.map((f) => {
		const same = list.filter((t) => t.symbol === cleanSymbol(f.symbol) && t.side === f.side);
		const have = same.filter((t) => t.date === f.date).reduce((s, t) => s + t.qty, 0);
		const undated = same.filter((t) => !t.date).reduce((s, t) => s + t.qty, 0);
		return { ...f, have: have || undated, status: have >= f.qty - 1e-6 ? 'have' : have ? 'part' : undated ? 'undated' : 'new' };
	});
}
