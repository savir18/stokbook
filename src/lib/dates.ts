// The Important dates list: tax dates, deposits maturing, shares turning long-term, market holidays and
// the dates you add yourself. Pure logic, so what reminds you and what you see are the same list.
import { addDays, addMonths, daysBetween, maturityAmount, type Fd } from './fd.ts';
import type { Holding, YearTax } from './stocks.ts';
import { fyOf } from './stocks.ts';

export type OwnDate = { id: string; title: string; date: string; repeat: 'no' | 'monthly' | 'yearly'; remind: number; note: string; doneTo: string | null /* occurrences up to here are done */ };
export type Kind = 'tax' | 'fd' | 'stock' | 'market' | 'own';
export type Item = { key: string; kind: Kind; title: string; detail: string; date: string; days: number; remind: number; page: string; ownId?: string };

// Christmas 2026 is on NSE's 2026 list. NSE had not published its 2027 list when this was written (Dec 2026),
// so 2027 is the expected list and says so. Republic Day is a trading holiday every year.
export const HOLIDAYS: [day: string, name: string, sure: boolean][] = [
	['2026-12-25', 'Christmas', true],
	['2027-01-26', 'Republic Day', true],
	['2027-03-10', 'Id-ul-Fitr', false],
	['2027-03-22', 'Holi', false],
	['2027-03-26', 'Good Friday', false],
	['2027-04-14', 'Dr Ambedkar Jayanti', false],
	['2027-04-15', 'Ram Navami', false],
	['2027-04-19', 'Mahavir Jayanti', false],
	['2027-05-17', 'Bakri Id', false],
	['2027-06-15', 'Muharram', false],
	['2027-10-29', 'Diwali', false]
];
export const isHoliday = (day: string) => HOLIDAYS.some(([d, , sure]) => sure && d === day);

const inr = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

/** The next time a date of yours comes round, skipping the ones marked done. */
export function nextOf(o: OwnDate): string | null {
	if (o.repeat === 'no') return o.doneTo && o.doneTo >= o.date ? null : o.date;
	const step = o.repeat === 'monthly' ? 1 : 12;
	for (let n = 0; n < 1200; n++) {
		const d = addMonths(o.date, n * step);
		if (!o.doneTo || d > o.doneTo) return d;
	}
	return null;
}

export function upcoming(o: { today: string; fds: Fd[]; own: OwnDate[]; held: Holding[]; years: YearTax[]; hasIntraday: (fy: string) => boolean; ahead?: number }): Item[] {
	const { today } = o;
	const out: Item[] = [];
	const until = addDays(today, o.ahead ?? 366);
	const add = (i: Omit<Item, 'days'>) => out.push({ ...i, days: daysBetween(today, i.date) });
	const inside = (d: string) => d >= today && d <= until;

	const y0 = Number(fyOf(today).slice(0, 4));
	for (const y of [y0 - 1, y0, y0 + 1]) {
		const fy = `${y}-${String((y + 1) % 100).padStart(2, '0')}`;
		const t = o.years.find((x) => x.fy === fy);
		const due = t?.total ?? 0;
		for (const [md, share, next] of [['06-15', 15, 0], ['09-15', 45, 0], ['12-15', 75, 0], ['03-15', 100, 1]] as const) {
			const date = `${y + next}-${md}`;
			if (inside(date)) add({ key: `adv-${date}`, kind: 'tax', title: `Advance tax: ${share}% of the year's tax due`, detail: due >= 10_000 ? `Your shares alone come to about ${inr(due)} for ${fy} so far, so ${inr((due * share) / 100)} of it should be paid by now.` : 'Only needed if your whole tax bill for the year, after TDS, is ₹10,000 or more.', date, remind: 7, page: '/?tab=tax' });
		}
		// the return for a year is filed in the summer after it
		const form = o.hasIntraday(fy) ? { d: `${y + 1}-08-31`, f: 'ITR-3' } : { d: `${y + 1}-07-31`, f: 'ITR-2' };
		if (inside(form.d)) add({ key: `itr-${fy}`, kind: 'tax', title: `File your income tax return for ${fy}`, detail: `${form.f}, because you ${o.hasIntraday(fy) ? 'have same-day trades, which count as business income' : 'sold or hold shares'}. File on time to carry losses forward.`, date: form.d, remind: 30, page: '/?tab=tax' });
		if (inside(`${y + 1}-12-31`)) add({ key: `late-${fy}`, kind: 'tax', title: `Last day for a late return for ${fy}`, detail: 'If you have already filed, ignore this.', date: `${y + 1}-12-31`, remind: 7, page: '/?tab=tax' });
		if (inside(`${y + 1}-03-31`)) add({ key: `end-${fy}`, kind: 'tax', title: `Tax year ${fy} ends`, detail: t && t.exemptionUsed < 125_000 ? `${inr(125_000 - t.exemptionUsed)} of this year's tax-free long-term gains is still unused.` : 'Sales after today count for the next year.', date: `${y + 1}-03-31`, remind: 14, page: '/?tab=tax' });
	}

	for (const f of o.fds) {
		if (f.status !== 'open' || f.maturity > until) continue; // an overdue one stays until it is renewed or closed
		add({ key: `fd-${f.id}`, kind: 'fd', title: `${f.bank}${f.label ? ` (${f.label})` : ''} deposit matures`, detail: `${inr(maturityAmount(f))} at ${f.rate}%. Renew it or take the money.`, date: f.maturity, remind: f.remind, page: '/deposits' });
	}
	if (o.fds.some((f) => f.status === 'open'))
		for (const y of [y0 + 1]) if (inside(`${y}-04-01`)) add({ key: `121-${y}`, kind: 'tax', title: 'Give your bank Form 121 for the new tax year', detail: 'Only if you expect to owe no tax this year: it stops the bank taking tax out of your deposit interest. It replaced Forms 15G and 15H.', date: `${y}-04-01`, remind: 0, page: '/deposits' });

	for (const h of o.held) if (h.nextLong && inside(h.nextLong.date) && daysBetween(today, h.nextLong.date) <= 120) add({ key: `lt-${h.symbol}-${h.nextLong.date}`, kind: 'stock', title: `${h.nextLong.qty} ${h.symbol} turn long-term`, detail: 'From this day a gain on them is taxed at 12.5% above ₹1.25 lakh, instead of 20%.', date: h.nextLong.date, remind: 3, page: `/stock/${encodeURIComponent(h.symbol)}` });

	for (const [date, name, sure] of HOLIDAYS) if (inside(date)) add({ key: `hol-${date}`, kind: 'market', title: `Market closed: ${name}`, detail: sure ? '' : "Expected date. NSE's own 2027 list decides.", date, remind: -1, page: '/dates' });

	for (const x of o.own) {
		const date = nextOf(x);
		if (date && date <= until) add({ key: `own-${x.id}`, kind: 'own', title: x.title, detail: x.note, date, remind: x.remind, page: '/dates', ownId: x.id });
	}
	return out.sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title));
}

export const inWords = (days: number) => (days === 0 ? 'today' : days === 1 ? 'tomorrow' : days > 0 ? `in ${plural(days, 'day')}` : `${plural(-days, 'day')} ago`);

/**
 * What to remind about now. Each item speaks up at its own lead time, the day before, on the day, and once
 * after it is missed. If the laptop was off, the latest one due is said once; `told` remembers.
 */
export function dueReminders(items: Item[], told: string[]): { item: Item; mark: string }[] {
	return items.flatMap((item) => {
		if (item.remind < 0) return [];
		const step = [-1, 0, 1, item.remind].filter((s) => s <= item.remind || s <= 0).sort((a, b) => a - b).find((s) => (s === -1 ? item.days < 0 : item.days <= s && item.days >= 0));
		if (step === undefined) return [];
		const mark = `${item.key}|${item.date}|${step}`;
		return told.includes(mark) ? [] : [{ item, mark }];
	});
}
