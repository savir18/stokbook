// The desktop app asks this every 10 seconds, window open or not: it reads your files if they were saved,
// and answers with anything to notify. Only the app itself can ask (a token made fresh at each start).
import { json } from '@sveltejs/kit';
import { checkAlerts, freshness, pricesAt, refresh, today, type Alert } from '#lib/server/data.ts';
import { dateAlerts } from '#lib/server/money.ts';
import { stockDay } from '#lib/server/day.ts';
import { readSettings, readState, saveState } from '#lib/server/settings.ts';
import { tradingDay } from '#lib/prices.ts';
import { speakable } from '#lib/speech.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ request }) => {
	if (!process.env.STOKBOOK_TOKEN || request.headers.get('x-app-token') !== process.env.STOKBOOK_TOKEN) return new Response('Not allowed', { status: 403 });
	await refresh();
	const s = readSettings();
	const now = Date.now();
	const day = today(now);
	const alerts = checkAlerts(now);
	const notes: Alert[] = [];
	const state = readState();
	const f = freshness(now);
	if (f.stale && state.staleDay !== day) {
		notes.push({ title: 'Your prices are getting old', body: `${s.priceFrom === 'internet' ? 'No new prices' : "The price file hasn't changed"} for ${f.minutes >= 120 ? `${Math.floor(f.minutes / 60)} hours` : `${f.minutes} minutes`}, so stop-losses can't see the market. If today is a market holiday, ignore this.`, page: '/' });
		saveState({ ...readState(), staleDay: day });
	}
	const ist = new Date(now + 330 * 60_000);
	if (s.summaryOn && ist.getUTCHours() * 60 + ist.getUTCMinutes() >= 940 && state.summaryDay !== day && tradingDay(pricesAt() ?? 0) === day) {
		const d = stockDay(now);
		if (d) notes.push({ title: d.title, body: d.lines.join(' '), page: '/' });
		saveState({ ...readState(), summaryDay: day });
	}
	const all = [...alerts, ...notes, ...dateAlerts(now)];
	return json({ notes: all, speak: s.speakAlerts && all.length ? { text: speakable(all.map((a) => `${a.title}. ${a.body}`).join(' ')), rate: s.voiceRate } : null });
};
