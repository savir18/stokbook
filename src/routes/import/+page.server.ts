import { redirect } from '@sveltejs/kit';
import { compare, readBroker } from '#lib/broker.ts';
import { act } from '#lib/server/act.ts';
import { addTrades, refresh, trades, UserError, type NewTrade } from '#lib/server/data.ts';
import { parseCsv, readXlsx } from '#lib/server/excel.ts';
import { readSettings } from '#lib/server/settings.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async () => {
	if (!readSettings().list) redirect(303, '/setup');
	await refresh();
	return { known: [...new Set(trades().map((t) => t.symbol))].sort() };
};
export const actions: Actions = {
	read: async ({ request }) => {
		const f = await request.formData();
		return act(async () => {
			const file = f.get('file');
			if (!(file instanceof File) || !file.size) throw new UserError('Choose the file you downloaded from your broker');
			if (file.size > 20 * 1024 * 1024) throw new UserError('That file is too big to be a trade history');
			const bytes = new Uint8Array(await file.arrayBuffer());
			let sheets: { rows: unknown[][]; nums: number[] }[];
			if (/\.xlsx$/i.test(file.name)) {
				try {
					sheets = await readXlsx(bytes);
				} catch {
					throw new UserError(`${file.name} couldn't be read as an Excel file.`);
				}
			} else if (/\.csv$/i.test(file.name)) sheets = [parseCsv(new TextDecoder().decode(bytes))];
			else throw new UserError('Choose a .csv or .xlsx file. An older .xls can be saved as .xlsx in Excel.');
			const r = readBroker(sheets);
			if (!r) throw new UserError(`${file.name} doesn't look like a trade history: it needs columns for the stock, date, buy or sell, quantity and price.`);
			await refresh();
			return { read: { name: file.name, rows: compare(r.found, trades()), derivatives: r.derivatives, notDone: r.notDone, problems: r.problems.slice(0, 50) } };
		});
	},
	add: async ({ request }) => {
		const f = await request.formData();
		return act(async () => {
			let list: NewTrade[];
			try {
				const raw = JSON.parse(String(f.get('trades')));
				if (!Array.isArray(raw)) throw new Error();
				list = raw.map((t) => ({ symbol: String(t.symbol), date: String(t.date), side: t.side === 'sell' ? 'sell' : 'buy', qty: t.qty, price: t.price, charges: t.charges }));
			} catch {
				throw new UserError('Read the file again, then choose the trades');
			}
			if (list.length > 2000) throw new UserError('Up to 2,000 trades at a time');
			const { trades: added, note } = await addTrades(list);
			return { added: added.length, message: `Added ${added.length} ${added.length === 1 ? 'trade' : 'trades'} to your list. ${note}`.trim() };
		});
	}
};
