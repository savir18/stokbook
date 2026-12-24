// Fixed deposits, your own dates, and the yearly figures the tax needs. Kept in the app's data folder.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { dueReminders, inWords, nextOf, upcoming, type Item, type OwnDate } from '../dates.ts';
import { addDays, addMonths, daysBetween, interestInYear, maturityAmount, valueOn, type Fd, type Payout } from '../fd.ts';
import { fyOf, holdings, parseNumber, replay, taxYears, type Regime, type YearInput } from '../stocks.ts';
import { today, trades, UserError, type Alert } from './data.ts';
import { dataDir, readJson, readSettings, readState, saveState, writeJson } from './settings.ts';

const id = () => crypto.randomBytes(5).toString('hex');
const isDay = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d));
/** Saves, keeping the last 20 versions: this data has no other copy. */
function keep(name: string, data: unknown) {
	const dir = path.join(dataDir(), 'backups');
	const now = path.join(dataDir(), name);
	if (fs.existsSync(now)) {
		fs.mkdirSync(dir, { recursive: true });
		fs.copyFileSync(now, path.join(dir, `${new Date().toISOString().replace(/[:.]/g, '-')} ${name}`));
		const old = fs.readdirSync(dir).filter((f) => f.endsWith(` ${name}`)).sort();
		for (const f of old.slice(0, Math.max(0, old.length - 20))) fs.rmSync(path.join(dir, f), { force: true });
	}
	writeJson(name, data);
}

// ---------- fixed deposits ----------
export const readFds = (): Fd[] => readJson<Fd[]>('deposits.json', []);
export type FdForm = { bank: string; label: string; amount: string; rate: string; start: string; maturity: string; years: string; months: string; days: string; payout: string; matures: string; remind: string; note: string };
export function checkFd(f: FdForm): Omit<Fd, 'id' | 'status' | 'doneOn' | 'from'> {
	const bank = f.bank.trim().slice(0, 60);
	const label = f.label.trim().slice(0, 40);
	const amount = parseNumber(f.amount);
	const rate = parseNumber(f.rate);
	if (!bank) throw new UserError('Which bank is it with?');
	if (/\d{7,}/.test(label.replace(/[\s-]/g, '')) || /\d{7,}/.test(f.note.replace(/[\s-]/g, ''))) throw new UserError("Leave out the full account number: the last 4 digits are enough to tell deposits apart.");
	if (!amount || amount <= 0) throw new UserError('Enter the amount');
	if (rate === null || rate <= 0 || rate > 20) throw new UserError('Enter the interest rate, e.g. 7.1');
	if (!isDay(f.start)) throw new UserError('Pick the start date');
	const n = (s: string) => Math.max(0, Math.round(parseNumber(s) ?? 0));
	const months = n(f.years) * 12 + n(f.months);
	const maturity = f.maturity || (months || n(f.days) ? addDays(addMonths(f.start, months), n(f.days)) : '');
	if (!isDay(maturity)) throw new UserError('Give the maturity date, or how long it runs');
	if (maturity <= f.start) throw new UserError('It must mature after it starts');
	if (daysBetween(f.start, maturity) > 366 * 20) throw new UserError('That is over 20 years: check the dates');
	const payout = (['maturity', 'monthly', 'quarterly', 'yearly'].includes(f.payout) ? f.payout : 'maturity') as Payout;
	const matures = parseNumber(f.matures) || null;
	if (matures !== null && payout === 'maturity' && matures < amount) throw new UserError('The maturity amount is less than what you put in');
	const remind = parseNumber(f.remind);
	return { bank, label, amount, rate, start: f.start, maturity, payout, matures: payout === 'maturity' ? matures : null, remind: remind === null ? 15 : Math.min(Math.max(Math.round(remind), 0), 180), note: f.note.trim().slice(0, 200) };
}
export function addFd(f: FdForm): Fd {
	const fd: Fd = { ...checkFd(f), id: id(), status: 'open', doneOn: null, from: null };
	keep('deposits.json', [...readFds(), fd]);
	return fd;
}
const find = (list: Fd[], key: string) => {
	const f = list.find((x) => x.id === key);
	if (!f) throw new UserError('That deposit is gone');
	return f;
};
export function editFd(key: string, f: FdForm) {
	const list = readFds();
	Object.assign(find(list, key), checkFd(f));
	keep('deposits.json', list);
}
/** The old deposit is marked renewed and a new one starts. */
export function renewFd(key: string, f: FdForm): Fd {
	const list = readFds();
	const old = find(list, key);
	if (old.status !== 'open') throw new UserError('That deposit was already renewed or closed');
	const fd: Fd = { ...checkFd(f), id: id(), status: 'open', doneOn: null, from: old.id };
	old.status = 'renewed';
	old.doneOn = fd.start;
	keep('deposits.json', [...list, fd]);
	return fd;
}
export function closeFd(key: string, on: string) {
	const list = readFds();
	const f = find(list, key);
	if (!isDay(on) || on < f.start) throw new UserError('Pick the day you took the money out');
	f.status = 'closed';
	f.doneOn = on;
	keep('deposits.json', list);
}
export function reopenFd(key: string) {
	const list = readFds();
	const f = find(list, key);
	if (list.some((x) => x.from === key)) throw new UserError('It was renewed: remove the new deposit first');
	f.status = 'open';
	f.doneOn = null;
	keep('deposits.json', list);
}
export function removeFd(key: string) {
	const list = readFds();
	find(list, key);
	keep('deposits.json', list.filter((f) => f.id !== key));
}

// ---------- your own dates ----------
export const readDates = (): OwnDate[] => readJson<OwnDate[]>('dates.json', []);
export function addDate(o: { title: string; date: string; repeat: string; remind: string; note: string }) {
	const title = o.title.trim().slice(0, 100);
	if (!title) throw new UserError('What is the date for?');
	if (!isDay(o.date)) throw new UserError('Pick the date');
	const remind = parseNumber(o.remind) ?? 1;
	keep('dates.json', [...readDates(), { id: id(), title, date: o.date, repeat: o.repeat === 'monthly' || o.repeat === 'yearly' ? o.repeat : 'no', remind: Math.min(Math.max(Math.round(remind), 0), 180), note: o.note.trim().slice(0, 200), doneTo: null } satisfies OwnDate]);
}
export function doneDate(key: string) {
	const list = readDates();
	const d = list.find((x) => x.id === key);
	if (!d) throw new UserError('That date is gone');
	d.doneTo = nextOf(d) ?? d.doneTo;
	keep('dates.json', list);
}
export const removeDate = (key: string) => keep('dates.json', readDates().filter((d) => d.id !== key));

// ---------- the tax return ----------
export type TaxInput = { otherIncome: number | null; regime: Regime };
export const readTaxInputs = () => readJson<Record<string, TaxInput>>('tax.json', {});
export function saveTaxInput(fy: string, other: string, regime: string) {
	if (!/^\d{4}-\d{2}$/.test(fy)) throw new UserError('Which year?');
	const n = parseNumber(other);
	if (n !== null && n < 0) throw new UserError('Income cannot be negative');
	keep('tax.json', { ...readTaxInputs(), [fy]: { otherIncome: n, regime: regime === 'old' ? 'old' : 'new' } });
}
export const fdInterest = (fy: string) => Math.round(readFds().reduce((s, f) => s + interestInYear(f, fy), 0) * 100) / 100;
export function returns(list = trades(), upTo = fyOf(today())) {
	const inputs: Record<string, YearInput> = {};
	// deposit interest is income too: it is added to what you type
	for (const [fy, i] of Object.entries(readTaxInputs())) if (i.otherIncome !== null) inputs[fy] = { otherIncome: i.otherIncome + fdInterest(fy), regime: i.regime };
	const real = replay(list).realized;
	return { real, years: taxYears(real, readSettings().surcharge, inputs, upTo) };
}

// ---------- reminders ----------
export function importantDates(now = Date.now(), ahead = 366): Item[] {
	const day = today(now);
	const { real, years } = returns();
	return upcoming({ today: day, fds: readFds(), own: readDates(), held: holdings(replay(trades()), day), years, hasIntraday: (fy) => real.some((r) => r.fy === fy && r.term === 'intraday'), ahead });
}
/** Reminders to show now (from 9 in the morning), each only once. */
export function dateAlerts(now = Date.now()): Alert[] {
	if (new Date(now + 330 * 60_000).getUTCHours() < 9) return [];
	const s = readState();
	const due = dueReminders(importantDates(now), s.told);
	if (!due.length) return [];
	saveState({ ...s, told: [...s.told, ...due.map((d) => d.mark)].slice(-500) });
	const out = due.map(({ item }) => ({ title: `${item.title} ${inWords(item.days)}`, body: item.detail, page: item.page }));
	return out.length > 3 ? [{ title: `${out.length} dates to look at`, body: out.map((o) => o.title).join('. ').slice(0, 400), page: '/dates' }] : out;
}
/** What your open deposits are worth today, with the interest so far. */
export const openDeposits = () => Math.round(readFds().filter((f) => f.status === 'open').reduce((sum, f) => sum + valueOn(f, today()), 0));
export { maturityAmount };
