import { error } from '@sveltejs/kit';
import { act, field } from '#lib/server/act.ts';
import { addTarget, clearStop, quote, refresh, removeTarget, saveNote, setStop, stopsView, today, trades, UserError, watch } from '#lib/server/data.ts';
import { readSettings, readState, saveSettings } from '#lib/server/settings.ts';
import { cleanSymbol, holdings, longTermFrom, replay, stockSummary, withRunning } from '#lib/stocks.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ params }) => {
	const symbol = cleanSymbol(params.symbol);
	if (!symbol || symbol.length > 60) error(404, 'No such stock');
	await refresh();
	const now = today();
	const all = trades();
	const book = replay(all);
	const summary = stockSummary(all, book, symbol);
	const state = readState();
	return {
		symbol,
		summary,
		trades: withRunning(all, symbol).reverse(),
		lots: (book.lots[symbol] ?? []).map((l) => ({ date: l.date, qty: l.qty, price: l.price, longFrom: l.date && longTermFrom(l.date), long: !!l.date && now >= longTermFrom(l.date) })),
		realized: book.realized.filter((r) => r.symbol === symbol).reverse(),
		longQty: holdings(book, now).find((h) => h.symbol === symbol)?.longQty ?? 0,
		stop: stopsView(state, () => summary.avgHeld)[symbol] ?? null,
		targets: state.targets[symbol] ?? [],
		quote: quote(symbol),
		note: state.notes[symbol] ?? '',
		group: state.groups[symbol] ?? '',
		groupNames: [...new Set(Object.values(state.groups))].sort(),
		watched: state.watch.includes(symbol),
		netSymbol: readSettings().netSymbols[symbol] ?? ''
	};
};

export const actions: Actions = {
	netSymbol: async ({ request, params }) => {
		const f = await request.formData();
		return act(() => {
			const symbol = cleanSymbol(params.symbol);
			let s = field(f, 'netSymbol').toUpperCase();
			if (s && !/^[A-Z0-9&^._-]{1,30}$/.test(s)) throw new UserError('It looks like RELIANCE, or 500325.BO for a BSE code');
			if (s && !/[.^]/.test(s)) s += '.NS';
			const { [symbol]: _old, ...rest } = readSettings().netSymbols;
			saveSettings({ netSymbols: s ? { ...rest, [symbol]: s } : rest });
			return { message: s ? `Charts for ${symbol} now use ${s}` : 'Back to the usual symbol' };
		});
	},
	stop: async ({ request, params }) => {
		const f = await request.formData();
		return act(async () => {
			await refresh();
			setStop(cleanSymbol(params.symbol), field(f, 'kind'), field(f, 'value'));
			return { message: 'Stop-loss set. It is checked each time prices change.' };
		});
	},
	watch: async ({ request, params }) => {
		const f = await request.formData();
		return act(() => {
			const sym = watch(params.symbol, !!field(f, 'on'));
			return { message: field(f, 'on') ? `${sym} is on your watchlist` : `${sym} is off your watchlist` };
		});
	},
	note: async ({ request, params }) => {
		const f = await request.formData();
		return act(() => {
			saveNote(cleanSymbol(params.symbol), field(f, 'note'), field(f, 'group'));
			return { message: 'Notes saved' };
		});
	},
	clearStop: ({ params }) =>
		act(() => {
			clearStop(cleanSymbol(params.symbol));
			return { message: 'Stop-loss removed' };
		}),
	addTarget: async ({ request, params }) => {
		const f = await request.formData();
		return act(() => {
			const t = addTarget(cleanSymbol(params.symbol), field(f, 'side'), field(f, 'price'), field(f, 'note'));
			return { message: `Target set: ${t.side === 'sell' ? 'sell' : 'buy more'} at ₹${t.price.toLocaleString('en-IN')}. It shows on the chart.` };
		});
	},
	removeTarget: async ({ request, params }) => {
		const f = await request.formData();
		return act(() => {
			removeTarget(cleanSymbol(params.symbol), field(f, 'id'));
			return { message: 'Target removed' };
		});
	}
};
