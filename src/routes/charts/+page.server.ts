import { quotesFor, refresh, today, trades } from '#lib/server/data.ts';
import { openDeposits } from '#lib/server/money.ts';
import { readState } from '#lib/server/settings.ts';
import { holdings, replay } from '#lib/stocks.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async () => {
	await refresh();
	const held = holdings(replay(trades()), today());
	const q = quotesFor(held.map((h) => h.symbol));
	const { groups } = readState();
	return { deposits: openDeposits(), rows: held.map((h) => ({ symbol: h.symbol, group: groups[h.symbol] ?? '', invested: h.invested, value: q[h.symbol] ? Math.round(q[h.symbol].price * h.qty) : null })) };
};
