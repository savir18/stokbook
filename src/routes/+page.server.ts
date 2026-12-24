import { redirect } from '@sveltejs/kit';
import { act, field } from '#lib/server/act.ts';
import { addTrade, checkTrade, editTrade, indexQuotes, movers, priceBook, quotesFor, refresh, sheetQuotes, removeTrade, stopsView, today, trades, UserError, writePrice } from '#lib/server/data.ts';
import { harvest } from '#lib/harvest.ts';
import { basicLimit } from '#lib/stocks.ts';
import { fdInterest, openDeposits, readTaxInputs, returns, saveTaxInput } from '#lib/server/money.ts';
import { hasPrices, readSettings, readState } from '#lib/server/settings.ts';
import { fyOf, holdings, previewSell, replay, type Side } from '#lib/stocks.ts';
import type { Actions, PageServerLoad } from './$types';

const TABS = ['holdings', 'sell', 'trades', 'tax', 'movers'];
export const load: PageServerLoad = async ({ url }) => {
	const s = readSettings();
	if (!s.list || !hasPrices(s)) redirect(303, '/setup');
	await refresh();
	const now = today();
	const all = trades();
	const book = replay(all);
	const held = holdings(book, now);
	const state = readState();
	const fy = fyOf(now);
	const { years } = returns();
	const inputs = readTaxInputs();
	const t = url.searchParams.get('tab') ?? '';
	const tab = TABS.includes(t) ? t : 'holdings';
	const prices = quotesFor(held.map((h) => h.symbol));
	return {
		tab,
		today: now,
		fy,
		trades: all.map((x, i) => ({ x, i })).sort((a, b) => b.x.date.localeCompare(a.x.date) || b.i - a.i).map(({ x }) => x),
		holdings: held.map(({ lots, ...h }) => ({ ...h, lots: lots.map((l) => ({ date: l.date, qty: l.qty, price: l.price })) })),
		realized: book.realized,
		problems: book.problems,
		thisYear: years.find((y) => y.fy === fy) ?? null,
		years: years.map((y) => ({ ...y, input: inputs[y.fy] ?? { otherIncome: null, regime: 'new' as const }, fdInterest: fdInterest(y.fy), limits: { new: basicLimit(y.fy, 'new'), old: basicLimit(y.fy, 'old') } })),
		surcharge: s.surcharge,
		stops: stopsView(state, (sym) => held.find((h) => h.symbol === sym)?.avg ?? 0),
		targets: state.targets,
		groups: state.groups,
		deposits: tab === 'holdings' ? openDeposits() : 0,
		indices: indexQuotes(),
		prices,
		unpriced: held.filter((h) => !prices[h.symbol]).map((h) => h.symbol),
		canType: priceBook()?.layout === 'now',
		harvest: tab === 'tax' ? harvest(held, prices, now, years.find((y) => y.fy === fy) ?? null, fy) : null,
		movers: tab === 'movers' ? movers() : null,
		sheet: tab === 'movers' ? sheetQuotes() : []
	};
};

const tradeFrom = (f: FormData, side: Side) => ({ symbol: field(f, 'symbol'), date: field(f, 'date'), side, qty: field(f, 'qty'), price: field(f, 'price'), charges: field(f, 'charges') || '0' });
const rupees = (n: number) => `₹${Math.abs(n).toLocaleString('en-IN')}`;

export const actions: Actions = {
	buy: async ({ request }) => {
		const f = await request.formData();
		return act(async () => {
			const { trade: t, row, note } = await addTrade(tradeFrom(f, 'buy'));
			return { message: `Added to ${row ? `row ${row} of ` : ''}your list: bought ${t.qty} ${t.symbol} at ${rupees(t.price)}. ${note}`.trim() };
		});
	},
	preview: async ({ request }) => {
		const f = await request.formData();
		return act(async () => {
			await refresh();
			const t = checkTrade(tradeFrom(f, 'sell'));
			const all = trades();
			const fy = fyOf(t.date);
			const tax = (list: typeof all) => returns(list, fy).years.find((y) => y.fy === fy)?.total ?? 0;
			return { preview: { ...previewSell(all, t), taxChange: Math.round((tax([...all, { ...t, id: 'x' }]) - tax(all)) * 100) / 100, fy } };
		});
	},
	sell: async ({ request }) => {
		const f = await request.formData();
		return act(async () => {
			await refresh();
			const t = checkTrade(tradeFrom(f, 'sell'));
			const p = previewSell(trades(), t);
			if (p.problem) throw new UserError(p.problem);
			const { row, note } = await addTrade(tradeFrom(f, 'sell'));
			return { sold: true, message: `Sale added to ${row ? `row ${row} of ` : ''}your list: ${t.qty} ${t.symbol}, ${p.gain >= 0 ? 'gain' : 'loss'} of ${rupees(p.gain)}. ${note}`.trim() };
		});
	},
	edit: async ({ request }) => {
		const f = await request.formData();
		return act(async () => {
			const { trade: t, note } = await editTrade(field(f, 'id'), tradeFrom(f, field(f, 'side') === 'sell' ? 'sell' : 'buy'));
			return { message: note.startsWith('Nothing') ? note : `Corrected in your list: ${t.side} of ${t.qty} ${t.symbol} at ${rupees(t.price)}. ${note}`.trim() };
		});
	},
	remove: async ({ request }) => {
		const f = await request.formData();
		return act(async () => {
			const t = await removeTrade(field(f, 'id'));
			return { message: `Removed from your list: ${t.side} of ${t.qty} ${t.symbol}. To undo it, bring back the earlier copy in Settings.` };
		});
	},
	taxInput: async ({ request }) => {
		const f = await request.formData();
		return act(() => {
			saveTaxInput(field(f, 'fy'), field(f, 'otherIncome'), field(f, 'regime'));
			return { message: `Tax for ${field(f, 'fy')} worked out again` };
		});
	},
	price: async ({ request }) => {
		const f = await request.formData();
		return act(async () => {
			const r = await writePrice(field(f, 'symbol'), field(f, 'price'));
			return { message: `${field(f, 'symbol')} is now ${rupees(r.price)} in your price file${r.added ? ' (added as a new row)' : ''}.` };
		});
	}
};
