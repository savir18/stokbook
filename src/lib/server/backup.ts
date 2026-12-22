// Everything the app itself keeps, as one file: deposits, dates, targets, tax figures, settings and the price
// history it recorded. Not your login, and not your Excel files, which are yours to back up as usual.
import { cleanDesign, readJson, readSettings, readState, saveSettings, writeJson, type Settings } from './settings.ts';
import { resetHistory } from './history.ts';
import { UserError } from './data.ts';

const PARTS = ['state', 'deposits', 'dates', 'tax', 'history'] as const;
export const makeBackup = () => ({ app: 'stokbook', version: 1, made: new Date().toISOString(), settings: readSettings(), ...Object.fromEntries(PARTS.map((p) => [p, p === 'state' ? readState() : readJson(`${p}.json`, p === 'deposits' || p === 'dates' ? [] : {})])) });

export function restoreBackup(text: string): string {
	let b: Record<string, unknown>;
	try {
		b = JSON.parse(text);
	} catch {
		throw new UserError("That file isn't a Stokbook backup");
	}
	const isObj = (v: unknown) => !!v && typeof v === 'object' && !Array.isArray(v);
	if (!isObj(b) || b.app !== 'stokbook' || b.version !== 1) throw new UserError("That file isn't a Stokbook backup");
	const rows = (v: unknown, keys: string[]) => Array.isArray(v) && v.every((x) => isObj(x) && keys.every((k) => k in x));
	if (!rows(b.deposits, ['id', 'bank', 'amount', 'rate', 'start', 'maturity', 'status']) || !rows(b.dates, ['id', 'title', 'date', 'repeat']) || !isObj(b.state) || !isObj(b.tax) || !isObj(b.history) || !isObj(b.settings)) throw new UserError('That backup is damaged, so nothing was changed');
	// keep what is here now, in case this was the wrong file
	writeJson('before-restore.json', makeBackup());
	resetHistory();
	for (const p of PARTS) writeJson(`${p}.json`, b[p]);
	resetHistory();
	const now = readSettings();
	const s = b.settings as Partial<Settings>;
	// the files' places stay as they are on this computer if they are already chosen
	saveSettings({ ...s, list: now.list ?? s.list ?? null, prices: now.prices ?? s.prices ?? null, design: cleanDesign(s.design) });
	return `Restored from ${new Date(String(b.made)).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}: deposits ${(b.deposits as unknown[]).length}, dates ${(b.dates as unknown[]).length}.`;
}
