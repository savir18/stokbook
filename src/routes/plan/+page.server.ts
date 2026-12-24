import { act, field } from '#lib/server/act.ts';
import { addTarget, priceBook, quote, quotesFor, refresh, setStop, today, trades } from '#lib/server/data.ts';
import { readState } from '#lib/server/settings.ts';
import { isIndex } from '#lib/prices.ts';
import { cleanSymbol, holdings, replay } from '#lib/stocks.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ url }) => {
	await refresh();
	const held = holdings(replay(trades()), today());
	const names = [...new Set([...held.map((h) => h.symbol), ...readState().watch, ...(priceBook()?.rows.keys() ?? [])])].filter((s) => !isIndex(s)).sort();
	const q = quotesFor(names);
	return {
		symbol: cleanSymbol(url.searchParams.get('sym') ?? ''),
		prices: Object.fromEntries(Object.entries(q).map(([s, x]) => [s, x.price])),
		held: held.map((h) => ({ symbol: h.symbol, qty: h.qty, invested: h.invested, worth: (q[h.symbol] ?? quote(h.symbol))?.price ? (q[h.symbol] ?? quote(h.symbol))!.price * h.qty : h.invested })),
		stops: Object.keys(readState().stops)
	};
};
export const actions: Actions = {
	levels: async ({ request }) => {
		const f = await request.formData();
		return act(async () => {
			await refresh();
			const sym = cleanSymbol(field(f, 'symbol'));
			const [stop, target] = [field(f, 'stop'), field(f, 'target')];
			if (stop) setStop(sym, 'price', stop);
			if (target) addTarget(sym, 'sell', target, '');
			return { message: `Set for ${sym}: ${[stop && `stop-loss ₹${stop}`, target && `sell target ₹${target}`].filter(Boolean).join(' and ')}.` };
		});
	}
};
