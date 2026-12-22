// Fixed deposits: what one is worth on a day, its maturity amount, and the interest that falls in a tax year.
// Indian banks add interest every quarter: whole quarters compound, and the odd days left earn simple interest
// (days / 365). Your receipt is the final word, so its maturity amount can be typed in and is then used instead.
import { fyOf } from './stocks.ts';

export type Payout = 'maturity' | 'monthly' | 'quarterly' | 'yearly'; // when interest is paid to you; 'maturity' = it compounds
export type Fd = {
	id: string;
	bank: string;
	label: string; // a nickname or the last 4 digits, never a full account number
	amount: number;
	rate: number; // % a year
	start: string;
	maturity: string;
	payout: Payout;
	matures: number | null; // the amount printed on the receipt, if given
	remind: number; // days before
	note: string;
	status: 'open' | 'renewed' | 'closed';
	doneOn: string | null;
	from: string | null; // the deposit this one renewed
};

const DAY = 86_400_000;
export const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / DAY);
export const addDays = (d: string, n: number) => new Date(Date.parse(d) + n * DAY).toISOString().slice(0, 10);
/** The same day some months on; 31 Jan + 1 month is the last day of February. */
export function addMonths(d: string, n: number): string {
	const [y, m, day] = d.split('-').map(Number);
	const last = new Date(Date.UTC(y, m - 1 + n + 1, 0)).getUTCDate();
	return new Date(Date.UTC(y, m - 1 + n, Math.min(day, last))).toISOString().slice(0, 10);
}
const round2 = (n: number) => Math.round(n * 100) / 100;

/** Interest earned from the start to a day, by the quarterly rule. */
function earned(f: Fd, day: string): number {
	const to = day < f.start ? f.start : day > f.maturity ? f.maturity : day;
	const r = f.rate / 100;
	if (f.payout !== 'maturity') return (f.amount * r * daysBetween(f.start, to)) / 365; // paid out, so it doesn't compound
	let q = 0;
	while (addMonths(f.start, (q + 1) * 3) <= to) q++;
	const at = f.amount * (1 + r / 4) ** q;
	return at * (1 + (r * daysBetween(addMonths(f.start, q * 3), to)) / 365) - f.amount;
}
export const estimate = (f: Fd) => round2(f.amount + (f.payout === 'maturity' ? earned(f, f.maturity) : 0));
/** What you get on the day it matures. */
export const maturityAmount = (f: Fd) => f.matures ?? estimate(f);
export const totalInterest = (f: Fd) => (f.payout === 'maturity' ? round2(maturityAmount(f) - f.amount) : round2(earned(f, f.maturity)));

/** Interest up to a day, scaled so it ends at the receipt's amount. */
export function interestTo(f: Fd, day: string): number {
	const all = earned(f, f.maturity);
	return all ? round2((earned(f, day) * totalInterest(f)) / all) : 0;
}
export const valueOn = (f: Fd, day: string) => round2(f.amount + (f.payout === 'maturity' ? interestTo(f, day) : 0));

/** Interest that belongs to a tax year (April to March). It is taxable year by year, even if paid at the end. */
export function interestInYear(f: Fd, fy: string): number {
	const y = Number(fy.slice(0, 4));
	const stop = f.status === 'closed' && f.doneOn && f.doneOn < f.maturity ? f.doneOn : f.maturity;
	const cap = (d: string) => (d > stop ? stop : d);
	// value at the close of 31 March to the close of the next 31 March
	return round2(Math.max(0, interestTo(f, cap(`${y + 1}-04-01`)) - interestTo(f, cap(`${y}-04-01`))));
}
/** Banks deduct 10% tax when a year's interest from them goes over this (₹1,00,000 for those 60 and over). */
export const TDS_LIMIT = 50_000;
export function interestByBank(list: Fd[], fy: string): { bank: string; interest: number; tds: boolean }[] {
	const by = new Map<string, { bank: string; interest: number }>();
	for (const f of list) {
		const k = f.bank.trim().toLowerCase();
		const was = by.get(k) ?? { bank: f.bank.trim(), interest: 0 };
		was.interest = round2(was.interest + interestInYear(f, fy));
		by.set(k, was);
	}
	return [...by.values()].filter((b) => b.interest > 0).sort((a, b) => b.interest - a.interest).map((b) => ({ ...b, tds: b.interest > TDS_LIMIT }));
}
export const yearOf = fyOf;
