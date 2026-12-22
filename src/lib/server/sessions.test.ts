import { beforeEach, expect, it } from 'vitest';
import { createSession, endAllSessions, markActive, recordFailure, resetSessions, sessionOpen, waitSeconds } from './sessions.ts';
beforeEach(resetSessions);
const MIN = 60_000;
it('locks after the idle time, and a page refreshing itself does not keep it open', () => {
	const id = createSession(0);
	for (let t = 0; t <= 15; t++) expect(sessionOpen(id, 15, t * MIN)).toBe(true);
	expect(sessionOpen(id, 15, 15 * MIN + 1)).toBe(false);
	expect(sessionOpen(id, 15, 1)).toBe(false); // gone for good
});
it('stays open while you are using it', () => {
	const id = createSession(0);
	markActive(id, 14 * MIN);
	expect(sessionOpen(id, 15, 28 * MIN)).toBe(true);
	endAllSessions();
	markActive(id, 29 * MIN);
	expect(sessionOpen(id, 15, 29 * MIN)).toBe(false);
	expect(sessionOpen(undefined, 15)).toBe(false);
});
it('makes guessing slower and slower', () => {
	const five = (t: number) => { for (let i = 0; i < 5; i++) recordFailure(t); return waitSeconds(t); };
	expect([five(0), five(31_000), five(100_000)]).toEqual([30, 60, 120]);
});
