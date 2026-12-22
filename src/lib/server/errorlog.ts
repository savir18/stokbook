// Errors are written to a log on this laptop (the data folder's errors.log), so "something went wrong"
// can be traced: open it from the tray (Open the error log).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const errorLogPath = () => path.join(process.env.STOKBOOK_DIR || path.join(os.homedir(), '.stokbook'), 'errors.log');
const MAX = 256 * 1024;

export function logError(error: unknown, where: string) {
	try {
		const f = errorLogPath();
		fs.mkdirSync(path.dirname(f), { recursive: true });
		const detail = error instanceof Error ? (error.stack ?? `${error.name}: ${error.message}`) : String(error);
		const entry = `\n[${new Date().toISOString()}] ${where}\n${detail}\n`;
		let old = '';
		try {
			old = fs.readFileSync(f, 'utf8');
		} catch {
			/* first error */
		}
		fs.writeFileSync(f, (old + entry).slice(-MAX));
	} catch {
		// the log must never cause a second error
	}
}

/** One line about the error, for the error page on this laptop. */
export function errorLine(error: unknown): string {
	if (!(error instanceof Error)) return String(error).slice(0, 300);
	const at = error.stack?.split('\n').find((l) => /\.(m?js|ts|svelte)/.test(l) && !l.includes('node_modules'))?.trim() ?? '';
	return `${error.name}: ${error.message}`.slice(0, 300) + (at ? ` (${at.replace(/^at /, '').slice(0, 160)})` : '');
}
