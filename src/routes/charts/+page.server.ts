import { quotesFor, refresh, today, trades } from '#lib/server/data.ts';
import { readFds } from '#lib/server/money.ts';
import { holdings, replay } from '#lib/stocks.ts';
import { valueOn } from '#lib/fd.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async () => {
	await refresh();
	const held = holdings(replay(trades()), today());
	const q = quotesFor(held.map((h) => h.symbol));
	const deposits = readFds().filter((f) => f.status === 'open').reduce((s, f) => s + valueOn(f, today()), 0);
	return { deposits, rows: held.map((h) => ({ symbol: h.symbol, invested: h.invested, value: q[h.symbol] ? Math.round(q[h.symbol].price * h.qty) : null })) };
};
