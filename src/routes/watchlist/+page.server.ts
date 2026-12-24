import { act, field } from '#lib/server/act.ts';
import { quote, refresh, today, trades, UserError, watch } from '#lib/server/data.ts';
import { readState } from '#lib/server/settings.ts';
import { cleanSymbol, holdings, replay } from '#lib/stocks.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async () => {
	await refresh();
	const s = readState();
	const held = new Map(holdings(replay(trades()), today()).map((h) => [h.symbol, h.qty]));
	return { rows: s.watch.map((symbol) => ({ symbol, q: quote(symbol), held: held.get(symbol) ?? 0, targets: s.targets[symbol] ?? [], note: s.notes[symbol] ?? '' })) };
};
export const actions: Actions = {
	add: async ({ request }) => {
		const f = await request.formData();
		return act(async () => {
			const symbol = cleanSymbol(field(f, 'symbol'));
			if (readState().watch.includes(symbol)) throw new UserError(`${symbol} is already on your watchlist`);
			watch(symbol, true);
			return { message: `Watching ${symbol}. Open it to set a price to be told about.` };
		});
	},
	remove: async ({ request }) => {
		const f = await request.formData();
		return act(() => ({ message: `${watch(field(f, 'symbol'), false)} is off your watchlist` }));
	}
};
