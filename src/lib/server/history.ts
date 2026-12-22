// Price history built up from your prices: every time the prices change, each stock's day (open, high, low,
// close) is brought up to date, and five-minute steps are kept for a week for the Today and Week charts.
import type { Bar, PriceBook } from '../prices.ts';
import { tradingDay } from '../prices.ts';
import { readJson, writeJson } from './settings.ts';

type Step = [t: number, o: number, h: number, l: number, c: number];
type Store = Record<string, { days: Bar[]; steps: Step[] }>;
let store: Store | null = null;
let dirty = false;
let lastWrite = 0;
let timer: ReturnType<typeof setTimeout> | null = null;
const get = () => (store ??= readJson<Store>('history.json', {}));

export function flushHistory() {
	if (timer) clearTimeout(timer);
	timer = null;
	if (!dirty || !store) return;
	writeJson('history.json', store);
	dirty = false;
	lastWrite = Date.now();
}
export function resetHistory() {
	flushHistory();
	store = null;
	lastWrite = 0;
}

process.on('exit', flushHistory); // quitting the app keeps the last half-minute too

const STEP = 300;
export function record(book: PriceBook, fileTime: number) {
	const s = get();
	for (const r of book.rows.values()) {
		const at = r.time ?? fileTime;
		const d = tradingDay(at);
		const h = (s[r.symbol] ??= { days: [], steps: [] });
		let i = h.days.findIndex((b) => b.d >= d);
		if (i < 0) i = h.days.length;
		const was = h.days[i]?.d === d ? h.days[i] : null;
		const bar: Bar = { d, o: r.open ?? was?.o ?? r.price, h: Math.max(r.high ?? 0, was?.h ?? 0, r.price), l: Math.min(r.low ?? Infinity, was?.l ?? Infinity, r.price), c: r.price, v: r.volume ?? was?.v ?? 0 };
		h.days.splice(i, was ? 1 : 0, bar);
		if (h.days.length > 6000) h.days.shift();
		// steps only while the market trades (a save at night is still the day's last price)
		const open = Date.parse(`${d}T03:45:00Z`) / 1000;
		const t = Math.min(Math.max(Math.floor(at / 1000 / STEP) * STEP, open), open + 375 * 60);
		const last = h.steps.at(-1);
		if (last && last[0] === t) h.steps[h.steps.length - 1] = [t, last[1], Math.max(last[2], r.price), Math.min(last[3], r.price), r.price];
		else if (!last || t > last[0]) h.steps.push([t, r.price, r.price, r.price, r.price]);
		while (h.steps.length && h.steps[0][0] < t - 8 * 86400) h.steps.shift();
	}
	dirty = true;
	// a feed that saves every few seconds shouldn't rewrite this file every few seconds
	if (Date.now() - lastWrite > 30_000) flushHistory();
	else if (!timer) {
		timer = setTimeout(flushHistory, 30_000);
		timer.unref?.();
	}
}
export const recordedDays = (sym: string): Bar[] => get()[sym]?.days ?? [];
export const recordedSteps = (sym: string): Step[] => get()[sym]?.steps ?? [];
