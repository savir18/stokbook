// Your stocks today, in a few sentences: for the Listen button and the 3:40 pm summary.
import { dayLines, holdings, portfolioDay, replay, stopLevel } from '../stocks.ts';
import { freshness, pricesAt, quote, quotesFor, today, trades } from './data.ts';
import { tradingDay } from '../prices.ts';
import { readState } from './settings.ts';

export function stockDay(now = Date.now()): { title: string; lines: string[] } | null {
	const held = holdings(replay(trades()), today(now));
	const d = portfolioDay(held, quotesFor(held.map((h) => h.symbol)));
	if (!d.rows.length) return null;
	const f = freshness(now);
	const isToday = tradingDay(pricesAt() ?? now) === today(now);
	const near: string[] = [];
	const s = readState();
	for (const sym of new Set([...Object.keys(s.stops), ...Object.keys(s.targets)])) {
		const price = quote(sym)?.price;
		if (!price) continue;
		const stop = s.stops[sym];
		const level = stop?.armed ? stopLevel(stop, held.find((h) => h.symbol === sym)?.avg ?? 0) : null;
		if (level && price > level && (price - level) / price < 0.03) near.push(`${sym} is ${(((price - level) / price) * 100).toFixed(1)}% above its stop-loss`);
		for (const t of s.targets[sym] ?? []) if (t.armed && Math.abs(t.price - price) / price < 0.03) near.push(`${sym} is ${((Math.abs(t.price - price) / price) * 100).toFixed(1)}% from its ${t.side === 'sell' ? 'sell' : 'buy-more'} target`);
	}
	const lines = [...dayLines(d, !isToday ? 'at the last close' : f.open ? 'so far today' : 'today'), ...(near.length ? [`Close to a level: ${near.join('; ')}.`] : [])];
	return { title: d.moves ? `Your stocks: ${d.change >= 0 ? '+' : '−'}${Math.abs(d.changePct).toFixed(2)}% today` : 'Your stocks today', lines };
}
