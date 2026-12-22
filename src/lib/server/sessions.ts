// Unlocked sessions, kept in memory: restarting the app locks it again.
import crypto from 'node:crypto';

const sessions = new Map<string, number>(); // id -> last activity (ms)
let failures = 0;
let rounds = 0; // how many times in a row the password got blocked; each block lasts twice as long
let blockedUntil = 0;

export const COOKIE = 'stocks_session';
const MAX_FAILURES = 5;
const BLOCK_MS = 30_000;
const MAX_BLOCK_MS = 30 * 60_000;

export function createSession(now = Date.now()): string {
	const id = crypto.randomBytes(32).toString('hex');
	sessions.set(id, now);
	failures = 0;
	rounds = 0;
	return id;
}

/** True if the session exists and hasn't been idle too long. Looking doesn't count as activity: open pages
 *  refresh themselves in the background, and that must not keep the app unlocked. */
export function sessionOpen(id: string | undefined, autoLockMinutes: number, now = Date.now()): boolean {
	const last = id ? sessions.get(id) : undefined;
	if (last === undefined) return false;
	if (now - last <= autoLockMinutes * 60_000) return true;
	sessions.delete(id!);
	return false;
}
/** You did something: the idle time starts again. */
export function markActive(id: string | undefined, now = Date.now()) {
	if (id && sessions.has(id)) sessions.set(id, now);
}

export function endSession(id: string | undefined) {
	if (id) sessions.delete(id);
}

export function endAllSessions() {
	sessions.clear();
}

/** Seconds to wait before another password attempt is allowed (0 = go ahead). */
export function waitSeconds(now = Date.now()): number {
	return blockedUntil > now ? Math.ceil((blockedUntil - now) / 1000) : 0;
}

export function recordFailure(now = Date.now()) {
	failures += 1;
	if (failures >= MAX_FAILURES) {
		// 30 s, then 1, 2, 4 … minutes, up to 30 minutes, until the right password is entered
		blockedUntil = now + Math.min(MAX_BLOCK_MS, BLOCK_MS * 2 ** rounds);
		rounds += 1;
		failures = 0;
	}
}

/** For tests. */
export function resetSessions() {
	sessions.clear();
	failures = 0;
	rounds = 0;
	blockedUntil = 0;
}

