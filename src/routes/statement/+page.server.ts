import { redirect } from '@sveltejs/kit';
import { quotesFor, refresh, today, trades } from '#lib/server/data.ts';
import { fdInterest, readFds, returns } from '#lib/server/money.ts';
import { hasPrices, readSettings } from '#lib/server/settings.ts';
import { maturityAmount, valueOn } from '#lib/fd.ts';
import { fyOf, holdings, replay } from '#lib/stocks.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ url }) => {
	const s = readSettings();
	if (!s.list || !hasPrices(s)) redirect(303, '/setup');
	await refresh();
	const now = today();
	const { years, real } = returns();
	const list = [...new Set([fyOf(now), ...years.map((y) => y.fy)])].sort().reverse();
	const fy = list.includes(url.searchParams.get('fy') ?? '') ? url.searchParams.get('fy')! : list[0];
	const held = holdings(replay(trades()), now);
	const q = quotesFor(held.map((h) => h.symbol));
	return {
		today: now,
		fy,
		list,
		rows: held.map((h) => ({ symbol: h.symbol, qty: h.qty, avg: h.avg, invested: h.invested, price: q[h.symbol]?.price ?? null })),
		year: years.find((y) => y.fy === fy) ?? null,
		sales: real.filter((r) => r.fy === fy),
		deposits: readFds().filter((f) => f.status === 'open').map((f) => ({ id: f.id, bank: f.bank, amount: f.amount, rate: f.rate, maturity: f.maturity, now: valueOn(f, now), matures: maturityAmount(f) })),
		interest: fdInterest(fy)
	};
};
