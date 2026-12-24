// The app's own settings and state, in its data folder (%APPDATA%\Stokbook). Your trades are not here:
// they live only in your Excel list.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Side, Stop, Target } from '../stocks.ts';

export const dataDir = () => process.env.STOKBOOK_DIR || path.join(os.homedir(), '.stokbook');
export function readJson<T>(name: string, fallback: T): T {
	try {
		return JSON.parse(fs.readFileSync(path.join(dataDir(), name), 'utf8')) as T;
	} catch {
		return fallback;
	}
}
export function writeJson(name: string, data: unknown) {
	fs.mkdirSync(dataDir(), { recursive: true });
	const f = path.join(dataDir(), name);
	fs.writeFileSync(`${f}.tmp`, JSON.stringify(data));
	fs.renameSync(`${f}.tmp`, f);
}

export const THEMES = ['light', 'dark', 'system'] as const;
export const SIZES = ['small', 'normal', 'large'] as const;
export type Design = { theme: (typeof THEMES)[number]; textSize: (typeof SIZES)[number] };
export const DEFAULT_DESIGN: Design = { theme: 'light', textSize: 'normal' };

/** One of your files. `map` remembers columns by their heading, so moving a column in Excel does no harm. */
export type Source = { path: string; sheet: string | null; map: Record<string, string> | null };
export type Settings = {
	list: Source | null;
	prices: Source | null;
	priceFrom: 'file' | 'internet'; // your price file, or (your choice) current prices from the internet
	links: Record<string, string>; // a name in your list → its name in the price file
	blankSide: Side | null; // set to 'buy' once the app adds a Type column to a list that had none
	onlineCharts: boolean; // fetch past prices for charts
	netSymbols: Record<string, string>; // a stock → its symbol on the price site, when it isn't SYMBOL.NS
	surcharge: number; // 0 to 0.15
	staleMinutes: number; // warn when prices are older than this in market hours; 0 = never
	summaryOn: boolean; // the 3:40 pm summary
	speakAlerts: boolean;
	voiceRate: number;
	autoLockMinutes: number;
	design: Design;
};
const pick = <T extends readonly string[]>(list: T, v: unknown, d: T[number]): T[number] => (list.includes(v as string) ? (v as T[number]) : d);
const num = (v: unknown, lo: number, hi: number, d: number) => (typeof v === 'number' && v >= lo && v <= hi ? v : d);
const source = (v: unknown): Source | null => {
	const s = v as Partial<Source> | null;
	return s && typeof s.path === 'string' && s.path ? { path: s.path, sheet: typeof s.sheet === 'string' ? s.sheet : null, map: s.map && typeof s.map === 'object' ? s.map : null } : null;
};
export function cleanDesign(raw: unknown): Design {
	const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
	const d = DEFAULT_DESIGN;
	return { theme: pick(THEMES, r.theme, d.theme), textSize: pick(SIZES, r.textSize, d.textSize) };
}
export function readSettings(): Settings {
	const r = readJson<Partial<Settings>>('settings.json', {});
	return {
		list: source(r.list),
		prices: source(r.prices),
		priceFrom: r.priceFrom === 'internet' ? 'internet' : 'file',
		links: r.links && typeof r.links === 'object' ? r.links : {},
		blankSide: r.blankSide === 'buy' ? 'buy' : null,
		onlineCharts: r.onlineCharts !== false,
		netSymbols: r.netSymbols && typeof r.netSymbols === 'object' ? r.netSymbols : {},
		surcharge: num(r.surcharge, 0, 0.15, 0),
		staleMinutes: num(r.staleMinutes, 0, 1440, 15),
		summaryOn: r.summaryOn !== false,
		speakAlerts: r.speakAlerts === true,
		voiceRate: num(r.voiceRate, 0.6, 2, 1.25),
		autoLockMinutes: num(r.autoLockMinutes, 1, 1440, 15),
		design: cleanDesign(r.design)
	};
}
export function saveSettings(patch: Partial<Settings>): Settings {
	const next = { ...readSettings(), ...patch };
	writeJson('settings.json', next);
	return readSettings();
}
/** Is there somewhere to get prices from? */
export const hasPrices = (s: Settings) => s.priceFrom === 'internet' || !!s.prices;
export const designAttrs = (d: Design) => `data-theme="${d.theme}" data-size="${d.textSize}"`;

// ---------- login ----------
// One login for the app, in its own file. The password itself is never stored, only a salted scrypt hash.
type Login = { user: string; salt: string; hash: string };
const scrypt = (pass: string, salt: string) => crypto.scryptSync(pass.normalize('NFKC'), salt, 32, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }).toString('hex');
export function readLogin(): Login | null {
	const l = readJson<Partial<Login>>('login.json', {});
	return l.user && l.salt && l.hash ? (l as Login) : null;
}
export function loginProblem(user: string, pass: string): string | null {
	if (!user.trim() || user.trim().length > 60) return 'Enter a username';
	if (pass.length < 8) return 'The password needs at least 8 characters';
	if (pass.length > 200) return 'That password is too long';
	if (pass.toLowerCase() === user.trim().toLowerCase()) return 'The password must differ from the username';
	return null;
}
export function saveLogin(user: string, pass: string) {
	const salt = crypto.randomBytes(16).toString('hex');
	writeJson('login.json', { user: user.trim(), salt, hash: scrypt(pass, salt) });
}
export function checkLogin(user: string, pass: string): boolean {
	const l = readLogin();
	// the same work whether or not the name is right, so timing says nothing
	const got = Buffer.from(scrypt(pass.slice(0, 200), l?.salt ?? 'none'), 'hex');
	const want = l ? Buffer.from(l.hash, 'hex') : Buffer.alloc(32);
	const same = got.length === want.length && crypto.timingSafeEqual(got, want);
	return !!l && same && l.user.toLowerCase() === user.trim().toLowerCase();
}

// ---------- stop-losses, targets and what was already said ----------
export type State = { stops: Record<string, Stop>; targets: Record<string, Target[]>; staleDay: string; summaryDay: string; told: string[] /* date reminders already given */; watch: string[]; notes: Record<string, string>; groups: Record<string, string> };
export const readState = (): State => ({ stops: {}, targets: {}, staleDay: '', summaryDay: '', told: [], watch: [], notes: {}, groups: {}, ...readJson<Partial<State>>('state.json', {}) });
export const saveState = (s: State) => writeJson('state.json', s);
