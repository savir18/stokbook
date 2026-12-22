// Stocks: your trades, matched first-in-first-out (FIFO) the way Indian brokers and the tax rules do it,
// and an estimate of capital gains tax on listed equity shares (securities transaction tax paid).
//
// Tax rules used (individual, resident, listed equity, STT paid):
//  - Held 12 months or less: short-term (sec 111A; sec 196 of the Income-tax Act 2025 from 1 Apr 2026). 15% on sales before 23 Jul 2024, 20% from that date.
//  - Held more than 12 months: long-term (sec 112A; now sec 198). 10% before 23 Jul 2024, 12.5% from that date, on the
//    long-term gain above a yearly exemption: Rs 1,00,000 up to FY 2023-24, Rs 1,25,000 from FY 2024-25.
//  - Bought and sold on the same day (intraday) is business income at your slab rate, not capital gains:
//    it is listed apart and left out of the estimate.
//  - Losses: a short-term loss can be set off against short-term or long-term gains; a long-term loss only
//    against long-term gains. What is left carries forward for 8 years (only if you file your return on time).
//  - A resident whose other income is below the basic exemption limit can set the unused part against these gains.
//  - 4% health and education cess on the tax; surcharge (depends on your total income, at most 15% on these
//    gains) is a setting, 0 by default.
//  - A holding without a buy date (common in a plain holdings list) counts for value and gain, but its
//    sales are listed apart and left out of the tax, because the term can't be known.
//  - Not handled: grandfathering for shares bought before 1 Feb 2018, bonus/split adjustments, F&O, mutual funds.
// This is an estimate to plan with, not tax advice.

export type Side = 'buy' | 'sell';
export type Trade = { id: string; symbol: string; date: string; side: Side; qty: number; price: number; charges: number };
/** `date` is '' when your sheet has no buy date for the row. */
export type Lot = { tradeId: string; symbol: string; date: string; qty: number; price: number; chargePerShare: number };
export type Term = 'short' | 'long' | 'intraday' | 'unknown';
export type Realized = {
	symbol: string;
	sellId: string;
	buyId: string;
	buyDate: string;
	sellDate: string;
	qty: number;
	buyPrice: number;
	sellPrice: number;
	cost: number; // qty × buy price + its share of buy charges
	proceeds: number; // qty × sell price − its share of sell charges
	gain: number;
	term: Term;
	fy: string; // "2026-27"
};

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Indian financial year (April to March) of a date: "2026-27". */
export function fyOf(date: string): string {
	const y = Number(date.slice(0, 4));
	const m = Number(date.slice(5, 7));
	const start = m >= 4 ? y : y - 1;
	return `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
}

/** The day after which a holding counts as long-term: held more than 12 months. */
export function longTermFrom(buyDate: string): string {
	const [y, m, d] = buyDate.split('-').map(Number);
	// one year on (29 Feb rolls to 28 Feb); long-term from the day AFTER that
	const t = new Date(Date.UTC(y + 1, m - 1, Math.min(d, m === 2 && d === 29 ? 28 : d)));
	t.setUTCDate(t.getUTCDate() + 1);
	return t.toISOString().slice(0, 10);
}

export const termOf = (buyDate: string, sellDate: string): Term => (!buyDate ? 'unknown' : buyDate === sellDate ? 'intraday' : sellDate >= longTermFrom(buyDate) ? 'long' : 'short');

/** Trades in the order they happened (stable for the same day, buys before sells on a day). */
export function ordered(trades: Trade[]): Trade[] {
	return trades
		.map((t, i) => ({ t, i }))
		.sort((a, b) => a.t.date.localeCompare(b.t.date) || (a.t.side === b.t.side ? a.i - b.i : a.t.side === 'buy' ? -1 : 1))
		.map((x) => x.t);
}

export type Book = { lots: Record<string, Lot[]>; realized: Realized[]; problems: { tradeId: string; message: string }[] };

/** Replays every trade: buys add lots, each sell takes the oldest lots first. */
export function replay(trades: Trade[]): Book {
	const lots: Record<string, Lot[]> = {};
	const realized: Realized[] = [];
	const problems: Book['problems'] = [];
	for (const t of ordered(trades)) {
		const sym = t.symbol;
		if (t.side === 'buy') {
			(lots[sym] ??= []).push({ tradeId: t.id, symbol: sym, date: t.date, qty: t.qty, price: t.price, chargePerShare: t.qty ? t.charges / t.qty : 0 });
			continue;
		}
		let left = t.qty;
		const queue = lots[sym] ?? [];
		const sellChargePerShare = t.qty ? t.charges / t.qty : 0;
		while (left > 0 && queue.length) {
			const lot = queue[0];
			const take = Math.min(lot.qty, left);
			const cost = take * (lot.price + lot.chargePerShare);
			const proceeds = take * (t.price - sellChargePerShare);
			realized.push({
				symbol: sym,
				sellId: t.id,
				buyId: lot.tradeId,
				buyDate: lot.date,
				sellDate: t.date,
				qty: take,
				buyPrice: lot.price,
				sellPrice: t.price,
				cost: round2(cost),
				proceeds: round2(proceeds),
				gain: round2(proceeds - cost),
				term: termOf(lot.date, t.date),
				fy: fyOf(t.date)
			});
			lot.qty = round6(lot.qty - take);
			left = round6(left - take);
			if (lot.qty <= 0) queue.shift();
		}
		if (left > 0) problems.push({ tradeId: t.id, message: `Your list sells ${left} more ${sym} than you held on ${t.date}` });
	}
	for (const k of Object.keys(lots)) if (!lots[k].length) delete lots[k];
	return { lots, realized, problems };
}
const round6 = (n: number) => Math.round(n * 1e6) / 1e6;

/** What a sale would do, without saving it. */
export function previewSell(trades: Trade[], sell: Omit<Trade, 'id' | 'side'>) {
	const id = '__preview__';
	const book = replay([...trades, { ...sell, id, side: 'sell' }]);
	const rows = book.realized.filter((r) => r.sellId === id);
	const problem = book.problems.find((p) => p.tradeId === id)?.message ?? null;
	return { rows, problem, gain: round2(rows.reduce((s, r) => s + r.gain, 0)) };
}

// ---------- holdings ----------
export type Holding = {
	symbol: string;
	qty: number;
	invested: number; // cost of the shares still held, with buy charges
	avg: number;
	firstBuy: string;
	longQty: number; // shares already long-term today
	undatedQty: number; // shares with no buy date in your sheet
	nextLong: { date: string; qty: number } | null; // the next lot to turn long-term
	lots: Lot[];
};

export function holdings(book: Book, today: string): Holding[] {
	return Object.entries(book.lots)
		.map(([symbol, lots]) => {
			const qty = round6(lots.reduce((s, l) => s + l.qty, 0));
			const invested = round2(lots.reduce((s, l) => s + l.qty * (l.price + l.chargePerShare), 0));
			const longQty = round6(lots.filter((l) => l.date && today >= longTermFrom(l.date)).reduce((s, l) => s + l.qty, 0));
			const undatedQty = round6(lots.filter((l) => !l.date).reduce((s, l) => s + l.qty, 0));
			const next = lots.find((l) => l.date && today < longTermFrom(l.date));
			return { symbol, qty, invested, avg: qty ? round2(invested / qty) : 0, firstBuy: lots.find((l) => l.date)?.date ?? '', longQty, undatedQty, nextLong: next ? { date: longTermFrom(next.date), qty: next.qty } : null, lots };
		})
		.sort((a, b) => b.invested - a.invested);
}

// ---------- tax ----------
export const TAX_CHANGE = '2024-07-23';
const STCG = { before: 0.15, after: 0.2 };
const LTCG = { before: 0.1, after: 0.125 };
export const exemptionFor = (fy: string) => (Number(fy.slice(0, 4)) >= 2024 ? 125_000 : 100_000);
export const CESS = 0.04;
/** From 1 April 2026 the Income-tax Act 2025 applies: the same rules under new section numbers. */
export const sectionsFor = (fy: string) => (Number(fy.slice(0, 4)) >= 2026 ? { short: '196', long: '198', act: 'Income-tax Act 2025' } : { short: '111A', long: '112A', act: 'Income-tax Act 1961' });

export type Regime = 'new' | 'old';
/** Income below this is not taxed (resident under 60). */
export function basicLimit(fy: string, regime: Regime): number {
	if (regime === 'old') return 250_000;
	const y = Number(fy.slice(0, 4));
	return y >= 2025 ? 400_000 : y >= 2023 ? 300_000 : 250_000;
}
/** What you earned besides shares that year. Not given: no relief is worked out, so the tax is never understated. */
export type YearInput = { otherIncome: number; regime: Regime };
export type Loss = { fy: string; amount: number };

export type YearTax = {
	fy: string;
	shortGain: number; // net short-term (after own losses), before set-off with long-term
	longGain: number;
	intraday: number;
	unknown: number; // gains on shares with no buy date: not in the estimate
	saleValue: number; // of the sales that count
	cost: number;
	shortLossUsedOnLong: number;
	broughtShort: number; // earlier years' losses used this year
	broughtLong: number;
	exemptionUsed: number;
	basicUsed: number; // unused basic exemption set against the gains
	taxableShort: number;
	taxableLong: number;
	tax: number; // before surcharge and cess
	surcharge: number;
	cess: number;
	total: number;
	carryShort: Loss[]; // losses left after this year, by the year they were made
	carryLong: Loss[];
	byRate: { label: string; amount: number; rate: number; tax: number }[];
	byPeriod: { label: string; short: number; long: number }[]; // when the gains arose, as the return asks
};

const PERIODS: [string, string, string][] = [
	['1 Apr to 15 Jun', '04-01', '06-15'],
	['16 Jun to 15 Sep', '06-16', '09-15'],
	['16 Sep to 15 Dec', '09-16', '12-15'],
	['16 Dec to 15 Mar', '12-16', '03-15'],
	['16 Mar to 31 Mar', '03-16', '03-31']
];
/** Days from 1 April, so months compare in tax-year order. */
const fyKey = (md: string) => ((Number(md.slice(0, 2)) + 8) % 12) * 100 + Number(md.slice(3, 5));

/**
 * One financial year. Order: this year's losses, then losses brought forward (oldest first), then the yearly
 * long-term exemption, then any basic exemption your other income left unused. Each goes against the
 * higher-taxed gains first, as is allowed.
 */
export function taxForYear(realized: Realized[], fy: string, surchargeRate = 0, brought: { short: Loss[]; long: Loss[] } = { short: [], long: [] }, input: YearInput | null = null): YearTax {
	const rows = realized.filter((r) => r.fy === fy);
	const of = (t: Term) => round2(rows.filter((r) => r.term === t).reduce((s, r) => s + r.gain, 0));
	const counted = rows.filter((r) => r.term === 'short' || r.term === 'long');
	const sum = (term: Term, after: boolean, sign: 1 | -1) => rows.filter((r) => r.term === term && r.sellDate >= TAX_CHANGE === after && Math.sign(r.gain) === sign).reduce((s, r) => s + r.gain, 0);

	const st = { after: sum('short', true, 1), before: sum('short', false, 1) };
	const lt = { after: sum('long', true, 1), before: sum('long', false, 1) };
	let stLoss = -(sum('short', true, -1) + sum('short', false, -1));
	let ltLoss = -(sum('long', true, -1) + sum('long', false, -1));
	const shortGain = round2(st.after + st.before - stLoss);
	const longGain = round2(lt.after + lt.before - ltLoss);
	const left = (b: typeof st) => b.after + b.before;
	const takeFrom = (bucket: typeof st, amount: number) => {
		for (const k of ['after', 'before'] as const) {
			const t = Math.min(bucket[k], amount);
			bucket[k] -= t;
			amount -= t;
		}
		return amount; // what could not be used
	};
	ltLoss = takeFrom(lt, ltLoss); // long-term losses only against long-term gains
	stLoss = takeFrom(st, stLoss); // short-term losses against short-term gains first
	const beforeLong = left(lt);
	stLoss = takeFrom(lt, stLoss); // then against long-term gains
	const shortLossUsedOnLong = round2(beforeLong - left(lt));

	// losses from up to eight earlier years
	const alive = (l: Loss) => Number(fy.slice(0, 4)) - Number(l.fy.slice(0, 4)) <= 8 && l.fy < fy;
	const use = (list: Loss[], buckets: (typeof st)[]) => {
		let used = 0;
		const rest = list.filter(alive).sort((a, b) => a.fy.localeCompare(b.fy)).map((l) => {
			let n = l.amount;
			for (const b of buckets) n = takeFrom(b, n);
			used += l.amount - n;
			return { fy: l.fy, amount: round2(n) };
		});
		return { used: round2(used), rest: rest.filter((l) => l.amount > 0) };
	};
	const bl = use(brought.long, [lt]);
	const bs = use(brought.short, [st, lt]);
	// a loss in its eighth year can't go further
	const onward = (list: Loss[]) => list.filter((l) => Number(fy.slice(0, 4)) - Number(l.fy.slice(0, 4)) < 8);

	const exemptionUsed = Math.min(exemptionFor(fy), left(lt));
	takeFrom(lt, exemptionUsed);

	// a resident whose other income is under the basic limit sets the rest of the limit against these gains.
	// The exempt slice of long-term gains is still part of total income, but not taxed here.
	let basicUsed = 0;
	if (input) {
		const room = Math.max(0, basicLimit(fy, input.regime) - Math.max(0, input.otherIncome));
		let n = Math.min(room, left(st) + left(lt));
		basicUsed = n;
		n = takeFrom(st, n);
		takeFrom(lt, n);
	}

	const cut = sectionsFor(fy);
	const byRate = [
		{ label: `Short-term, section ${cut.short}${st.before ? ', sold from 23 Jul 2024' : ''}`, amount: st.after, rate: STCG.after },
		{ label: `Short-term, section ${cut.short}, sold before 23 Jul 2024`, amount: st.before, rate: STCG.before },
		{ label: `Long-term, section ${cut.long}${lt.before ? ', sold from 23 Jul 2024' : ''}`, amount: lt.after, rate: LTCG.after },
		{ label: `Long-term, section ${cut.long}, sold before 23 Jul 2024`, amount: lt.before, rate: LTCG.before }
	]
		.map((b) => ({ ...b, amount: round2(b.amount), tax: round2(b.amount * b.rate) }))
		.filter((b) => b.amount > 0);
	const tax = round2(byRate.reduce((s, b) => s + b.tax, 0));
	const surcharge = round2(tax * Math.min(Math.max(surchargeRate, 0), 0.15));
	const cess = round2((tax + surcharge) * CESS);
	return {
		fy,
		shortGain,
		longGain,
		intraday: of('intraday'),
		unknown: of('unknown'),
		saleValue: round2(counted.reduce((s, r) => s + r.proceeds, 0)),
		cost: round2(counted.reduce((s, r) => s + r.cost, 0)),
		shortLossUsedOnLong,
		broughtShort: bs.used,
		broughtLong: bl.used,
		exemptionUsed: round2(exemptionUsed),
		basicUsed: round2(basicUsed),
		taxableShort: round2(left(st)),
		taxableLong: round2(left(lt)),
		tax,
		surcharge,
		cess,
		total: round2(tax + surcharge + cess),
		carryShort: [...onward(bs.rest), ...(stLoss > 0.005 ? [{ fy, amount: round2(stLoss) }] : [])],
		carryLong: [...onward(bl.rest), ...(ltLoss > 0.005 ? [{ fy, amount: round2(ltLoss) }] : [])],
		byRate,
		byPeriod: PERIODS.map(([label, from, to]) => {
			const inside = counted.filter((r) => fyKey(r.sellDate.slice(5)) >= fyKey(from) && fyKey(r.sellDate.slice(5)) <= fyKey(to));
			const add = (t: Term) => round2(inside.filter((r) => r.term === t).reduce((s, r) => s + r.gain, 0));
			return { label, short: add('short'), long: add('long') };
		})
	};
}

/** Every year from the first sale to `upTo`, newest first, each passing its unused losses to the next. */
export function taxYears(realized: Realized[], surchargeRate = 0, inputs: Record<string, YearInput> = {}, upTo = ''): YearTax[] {
	const seen = [...new Set(realized.map((r) => r.fy))].sort();
	if (!seen.length) return [];
	const last = [seen.at(-1)!, upTo].sort().at(-1)!;
	const out: YearTax[] = [];
	let carry: { short: Loss[]; long: Loss[] } = { short: [], long: [] };
	for (let y = Number(seen[0].slice(0, 4)); y <= Number(last.slice(0, 4)); y++) {
		const fy = `${y}-${String((y + 1) % 100).padStart(2, '0')}`;
		const t = taxForYear(realized, fy, surchargeRate, carry, inputs[fy] ?? null);
		carry = { short: t.carryShort, long: t.carryLong };
		if (seen.includes(fy) || fy === upTo) out.push(t);
	}
	return out.reverse();
}

// ---------- reading imported rows ----------
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/** Dates as brokers write them: 2026-03-14, 14/03/2026, 14-03-26, 14-Mar-2026, 14 Mar 2026 (day first, as in India). */
export function parseDate(v: unknown): string | null {
	if (v instanceof Date && !Number.isNaN(v.getTime())) return v.toISOString().slice(0, 10);
	if (typeof v === 'number' && v > 20000 && v < 80000) {
		// an Excel serial date
		const t = new Date(Date.UTC(1899, 11, 30) + Math.round(v) * 86_400_000);
		return t.toISOString().slice(0, 10);
	}
	const s = String(v ?? '').trim();
	let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
	if (m) return iso(+m[1], +m[2], +m[3]);
	m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/);
	if (m) return iso(year(+m[3]), +m[2], +m[1]);
	m = s.match(/^(\d{1,2})[\s/-]([A-Za-z]{3})[A-Za-z]*[\s/,-]+(\d{2,4})/);
	if (m && MONTHS.includes(m[2].toLowerCase())) return iso(year(+m[3]), MONTHS.indexOf(m[2].toLowerCase()) + 1, +m[1]);
	m = s.match(/^([A-Za-z]{3})[A-Za-z]*\s+(\d{1,2}),?\s+(\d{4})/);
	if (m && MONTHS.includes(m[1].toLowerCase())) return iso(+m[3], MONTHS.indexOf(m[1].toLowerCase()) + 1, +m[2]);
	return null;
}
const year = (y: number) => (y < 100 ? 2000 + y : y);
function iso(y: number, m: number, d: number): string | null {
	if (m < 1 || m > 12 || d < 1 || d > 31 || y < 1990 || y > 2100) return null;
	const t = new Date(Date.UTC(y, m - 1, d));
	if (t.getUTCMonth() !== m - 1) return null;
	return t.toISOString().slice(0, 10);
}

export const parseNumber = (v: unknown): number | null => {
	if (typeof v === 'number') return Number.isFinite(v) ? v : null;
	const s = String(v ?? '')
		.replace(/[₹,\s%]|Rs\.?|INR/gi, '')
		.replace(/^−/, '-')
		.trim();
	if (!s) return null;
	const n = Number(s.replace(/^\((.*)\)$/, '-$1'));
	return Number.isFinite(n) ? n : null;
};

export type Field = 'symbol' | 'date' | 'side' | 'qty' | 'price' | 'charges' | 'amount';
export const FIELDS: { id: Field; label: string; required: boolean }[] = [
	{ id: 'symbol', label: 'Stock', required: true },
	{ id: 'date', label: 'Date', required: false },
	{ id: 'side', label: 'Buy or sell', required: false },
	{ id: 'qty', label: 'Quantity', required: true },
	{ id: 'price', label: 'Price per share', required: false },
	{ id: 'amount', label: 'Total amount', required: false },
	{ id: 'charges', label: 'Charges', required: false }
];
const tidy = (h: string) => String(h).replace(/[_.\n]+/g, ' ').replace(/\s+/g, ' ').trim();
/** For each column, the words that name it: the surest first, so "Avg cost" beats "Current price". */
const HINTS: Record<Field, { yes: RegExp[]; no?: RegExp }> = {
	side: { yes: [/^(type|side|action|trade type|buy ?\/ ?sell|transaction type|b ?\/ ?s|txn type|transaction|txn)\b/i], no: /date|time|id\b/i },
	qty: { yes: [/^(qty|quantity|shares|units|no of shares|number of shares|quantity bought|holding qty)/i, /\b(qty|quantity|shares)\b/i, /^holdings?$/i], no: /pledge|value/i },
	charges: { yes: [/(charges|brokerage|fees|taxes)/i] },
	date: { yes: [/(buy|purchase|trade|transaction|bought).*(date|on|time)/i, /\bdate\b/i, /\btime\b/i], no: /expiry|sell date/i },
	price: { yes: [/(avg|average|buy|cost|purchase|bought|trade).*(price|rate|cost)|^(avg|average|cost)\b/i, /(price|rate)/i], no: /current|last|ltp|cmp|market|live|close|now|value|total/i },
	amount: { yes: [/^(invested|amount|net amount|buy value|cost value|total cost|consideration|investment|total|value)/i], no: /current|market|now|gain|profit|p&l/i },
	symbol: { yes: [/^(symbol|ticker|trading ?symbol|scrip|nse symbol|nse code|stock symbol|stock code|script)/i, /^(stock|instrument|security|share|company|name)/i] }
};

/** Guesses which column holds what from the header row. */
export function guessColumns(header: string[]): Partial<Record<Field, number>> {
	const out: Partial<Record<Field, number>> = {};
	const taken = new Set<number>();
	for (const f of ['side', 'charges', 'date', 'price', 'qty', 'amount', 'symbol'] as Field[]) {
		for (const re of HINTS[f].yes) {
			const i = header.findIndex((h, k) => !taken.has(k) && re.test(tidy(h)) && !HINTS[f].no?.test(tidy(h)));
			if (i < 0) continue;
			out[f] = i;
			taken.add(i);
			break;
		}
	}
	return out;
}

/** Cleans a ticker: "RELIANCE-EQ", "NSE:RELIANCE", "reliance.ns" → "RELIANCE". */
export const cleanSymbol = (s: string) =>
	String(s ?? '')
		.toUpperCase()
		.replace(/^(NSE|BSE)[:\s]/, '')
		.replace(/\.(NS|BO)$/, '')
		.replace(/-(EQ|BE|BZ|SM)$/, '')
		.replace(/\s+/g, ' ')
		.trim();

export type ParsedRow = { row: number; trade?: Omit<Trade, 'id'>; error?: string };
const isTotal = (symbol: string) => /^(GRAND |SUB)?\s?-?TOTALS?\b/.test(symbol);

/**
 * Turns your list's rows into trades. `nums` are the sheet's own row numbers, so a problem can point at the row.
 * `blankSide`: what an empty Type cell means (only once the app itself added that column).
 */
export function rowsToTrades(rows: unknown[][], nums: number[], map: Partial<Record<Field, number>>, blankSide: Side | null = null): ParsedRow[] {
	const out: ParsedRow[] = [];
	rows.forEach((r, i) => {
		const row = nums[i];
		const get = (f: Field) => (map[f] === undefined ? undefined : r[map[f]!]);
		const text = (f: Field) => String(get(f) ?? '').trim();
		const symbol = cleanSymbol(text('symbol'));
		const qty = parseNumber(get('qty'));
		if ((!symbol && !qty) || isTotal(symbol)) return; // blank rows and totals
		const amount = parseNumber(get('amount'));
		let price = parseNumber(get('price'));
		if ((price === null || price === 0) && amount !== null && qty) price = Math.abs(amount) / Math.abs(qty);
		const date = parseDate(get('date'));
		const raw = text('side').toLowerCase();
		const side: Side | null = map.side === undefined ? 'buy' : /^(b$|buy|bought|purchase)/.test(raw) ? 'buy' : /^(s$|sell|sold|sale)/.test(raw) ? 'sell' : raw === '' ? blankSide : null;
		const charges = Math.abs(parseNumber(get('charges')) ?? 0);
		const bad = (error: string) => out.push({ row, error });
		if (!symbol) return bad('no stock name');
		if (qty === 0) return; // sold out: nothing held
		if (!qty) return bad(`no quantity for ${symbol}`);
		if (price === null || price <= 0) return bad(`no buy price for ${symbol}`);
		if (!side) return bad(raw ? `"${text('side')}" is not a buy or a sell` : `is ${symbol} a buy or a sell?`);
		if (!date && text('date')) return bad(`the date "${text('date')}" can't be read`);
		const real: Side = qty < 0 ? (side === 'buy' ? 'sell' : 'buy') : side;
		if (!date && real === 'sell') return bad(`the sale of ${symbol} has no date`);
		out.push({ row, trade: { symbol, date: date ?? '', side: real, qty: Math.abs(qty), price: Math.round(price * 1e4) / 1e4, charges: round2(charges) } });
	});
	return out;
}

// ---------- one stock ----------
export type StockSummary = {
	symbol: string;
	held: number;
	avgHeld: number; // average cost of the shares you still hold (FIFO), with buy charges
	invested: number;
	avgBought: number; // average price of every purchase you made, sold or not
	bought: number; // shares bought, all time
	sold: number;
	spent: number; // on all purchases, with charges
	received: number; // from all sales, after charges
	booked: number; // gain or loss on what you sold
	firstBuy: string | null;
};

export function stockSummary(trades: Trade[], book: Book, symbol: string): StockSummary {
	const mine = trades.filter((t) => t.symbol === symbol);
	const buys = mine.filter((t) => t.side === 'buy');
	const sells = mine.filter((t) => t.side === 'sell');
	const bought = round6(buys.reduce((s, t) => s + t.qty, 0));
	const lots = book.lots[symbol] ?? [];
	const held = round6(lots.reduce((s, l) => s + l.qty, 0));
	const invested = round2(lots.reduce((s, l) => s + l.qty * (l.price + l.chargePerShare), 0));
	return {
		symbol,
		held,
		avgHeld: held ? round2(invested / held) : 0,
		invested,
		avgBought: bought ? round2(buys.reduce((s, t) => s + t.qty * t.price, 0) / bought) : 0,
		bought,
		sold: round6(sells.reduce((s, t) => s + t.qty, 0)),
		spent: round2(buys.reduce((s, t) => s + t.qty * t.price + t.charges, 0)),
		received: round2(sells.reduce((s, t) => s + t.qty * t.price - t.charges, 0)),
		booked: round2(book.realized.filter((r) => r.symbol === symbol).reduce((s, r) => s + r.gain, 0)),
		firstBuy: ordered(buys).find((t) => t.date)?.date ?? null
	};
}

/** Every trade in a stock, oldest first, with the shares held after it. */
export function withRunning(trades: Trade[], symbol: string): (Trade & { after: number })[] {
	let q = 0;
	return ordered(trades.filter((t) => t.symbol === symbol)).map((t) => {
		q = round6(q + (t.side === 'buy' ? t.qty : -t.qty));
		return { ...t, after: Math.max(q, 0) };
	});
}

// ---------- stop-loss ----------
// A reminder only: the app never places an order. (To sell automatically, set a stop-loss or GTT order with your broker.)
export type Stop = {
	kind: 'price' | 'percent' | 'trailing'; // a price; % below your average cost; % below the highest price since it was set
	value: number;
	armed: boolean; // false after it fires, until the price climbs back over the level
	peak: number | null; // trailing only
	setOn: string;
	firedAt: string | null;
	firedPrice: number | null;
};

/** The price that sets the stop off. */
export function stopLevel(s: Pick<Stop, 'kind' | 'value' | 'peak'>, avgCost: number): number | null {
	if (s.kind === 'price') return s.value > 0 ? s.value : null;
	const from = s.kind === 'percent' ? avgCost : s.peak;
	if (!from || s.value <= 0 || s.value >= 100) return null;
	return round2(from * (1 - s.value / 100));
}

/**
 * One check against the latest price. Fires once when the price is at or below the level, then re-arms
 * once the price is back more than 1% above it, so a stock that recovers and falls again fires again.
 */
export function checkStop(s: Stop, price: number, avgCost: number, at: string): { stop: Stop; fired: boolean; level: number | null } {
	const next: Stop = { ...s };
	if (s.kind === 'trailing') next.peak = Math.max(s.peak ?? price, price);
	const level = stopLevel(next, avgCost);
	if (level === null) return { stop: next, fired: false, level };
	if (next.armed && price <= level) return { stop: { ...next, armed: false, firedAt: at, firedPrice: price }, fired: true, level };
	if (!next.armed && price > level * 1.01) return { stop: { ...next, armed: true }, fired: false, level };
	return { stop: next, fired: false, level };
}

// ---------- target prices ----------
/** A price you want to act at: sell when it rises to it, or buy more when it falls to it. A reminder, never an order. */
export type Target = { id: string; side: 'sell' | 'buy'; price: number; note: string; armed: boolean; firedAt: string | null; firedPrice: number | null };

/** Fires once when the price reaches the target, and re-arms after it moves 1% back. */
export function checkTarget(t: Target, price: number, at: string): { target: Target; fired: boolean } {
	const reached = t.side === 'sell' ? price >= t.price : price <= t.price;
	const away = t.side === 'sell' ? price < t.price * 0.99 : price > t.price * 1.01;
	if (t.armed && reached) return { target: { ...t, armed: false, firedAt: at, firedPrice: price }, fired: true };
	if (!t.armed && away) return { target: { ...t, armed: true }, fired: false };
	return { target: t, fired: false };
}

// ---------- the day for your portfolio ----------
export type DayRow = { symbol: string; qty: number; price: number; prevClose: number; changePct: number; dayChange: number; value: number; gain: number };
export type PortfolioDay = {
	value: number;
	prevValue: number;
	change: number;
	changePct: number;
	invested: number;
	gain: number; // unrealised, on what is priced
	up: number;
	down: number;
	best: DayRow | null;
	worst: DayRow | null;
	rows: DayRow[];
	missing: string[];
	moves: boolean; // false when no stock has a previous close yet, so today's change isn't known
};

/** How your holdings did today, from each stock's price and yesterday's close. */
export function portfolioDay(held: { symbol: string; qty: number; invested: number }[], prices: Record<string, { price: number; prevClose: number; prevKnown?: boolean } | undefined>): PortfolioDay {
	const rows: DayRow[] = [];
	const missing: string[] = [];
	for (const h of held) {
		const q = prices[h.symbol];
		if (!q) {
			missing.push(h.symbol);
			continue;
		}
		const value = round2(q.price * h.qty);
		rows.push({ symbol: h.symbol, qty: h.qty, price: q.price, prevClose: q.prevClose, changePct: q.prevClose ? round2(((q.price - q.prevClose) / q.prevClose) * 100) : 0, dayChange: round2((q.price - q.prevClose) * h.qty), value, gain: round2(value - h.invested) });
	}
	const value = round2(rows.reduce((s, r) => s + r.value, 0));
	const prevValue = round2(rows.reduce((s, r) => s + r.prevClose * r.qty, 0));
	const invested = round2(held.filter((h) => !missing.includes(h.symbol)).reduce((s, h) => s + h.invested, 0));
	const byPct = [...rows].sort((a, b) => b.changePct - a.changePct);
	return {
		value,
		prevValue,
		change: round2(value - prevValue),
		changePct: prevValue ? round2(((value - prevValue) / prevValue) * 100) : 0,
		invested,
		gain: round2(value - invested),
		up: rows.filter((r) => r.changePct > 0).length,
		down: rows.filter((r) => r.changePct < 0).length,
		best: byPct[0] && byPct[0].changePct > 0 ? byPct[0] : null,
		worst: byPct.at(-1) && byPct.at(-1)!.changePct < 0 ? byPct.at(-1)! : null,
		rows,
		missing,
		moves: rows.some((r) => prices[r.symbol]?.prevKnown !== false)
	};
}

const rupees = (n: number) => `₹${Math.abs(n).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
/** The day in a few sentences, for the page, the notification and the voice. */
export function dayLines(d: PortfolioDay, when: 'today' | 'so far today' | 'at the last close'): string[] {
	if (!d.rows.length) return [];
	if (!d.moves) return [`Your stocks are worth ${rupees(d.value)}.`, 'Today’s change shows once there is a previous close to compare with.', `Overall you are ${d.gain >= 0 ? 'up' : 'down'} ${rupees(d.gain)} on ${rupees(d.invested)} invested.`];
	const lines = [`Your stocks are ${d.change >= 0 ? 'up' : 'down'} ${rupees(d.change)} (${d.changePct >= 0 ? '+' : '−'}${Math.abs(d.changePct).toFixed(2)}%) ${when}, worth ${rupees(d.value)}.`];
	lines.push(`${d.up} up, ${d.down} down.${d.best ? ` Best: ${d.best.symbol} ${d.best.changePct >= 0 ? '+' : ''}${d.best.changePct.toFixed(2)}%.` : ''}${d.worst ? ` Worst: ${d.worst.symbol} ${d.worst.changePct.toFixed(2)}%.` : ''}`);
	lines.push(`Overall you are ${d.gain >= 0 ? 'up' : 'down'} ${rupees(d.gain)} on ${rupees(d.invested)} invested.`);
	return lines;
}
