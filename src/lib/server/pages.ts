// Shared by the setup and settings pages: the two files, their columns, and choosing them.
import path from 'node:path';
import { act, field } from './act.ts';
import { chooseFile, fieldsOf, makeStarters, setColumns, slotInfo, UserError, trades, priceBook, type Kind } from './data.ts';
import { readSettings } from './settings.ts';

const kindOf = (f: FormData): Kind => (field(f, 'kind') === 'prices' ? 'prices' : 'list');
export function filesView() {
	const s = readSettings();
	const view = (kind: Kind) => {
		const { info, error } = slotInfo(kind);
		const src = s[kind];
		return {
			kind,
			path: src?.path ?? '',
			name: src ? path.basename(src.path) : '',
			error,
			access: !!info?.cols,
			sheet: info?.sheet.name ?? '',
			sheetNames: info?.sheetNames ?? [],
			header: (info?.keys ?? []).map((key, i) => ({ key, label: info?.header[i] || `Column ${i + 1}` })),
			map: Object.fromEntries(Object.entries(info?.map ?? {}).map(([f, i]) => [f, info!.keys[i]])) as Record<string, string>,
			fields: fieldsOf(kind),
			count: kind === 'list' ? trades().length : (priceBook()?.rows.size ?? 0),
			layout: kind === 'prices' ? (priceBook()?.layout ?? null) : null
		};
	};
	return { list: view('list'), prices: view('prices'), native: !!globalThis.stokbook };
}
export type FileView = ReturnType<typeof filesView>['list'];

export const fileActions = {
	choose: async ({ request }: { request: Request }) => {
		const f = await request.formData();
		return act(async () => {
			const kind = kindOf(f);
			let file = field(f, 'path');
			if (field(f, 'browse') && globalThis.stokbook) {
				const picked = await globalThis.stokbook.pickFile(kind === 'list' ? 'Choose your stock list' : 'Choose your price sheet');
				if (!picked) return { message: '' };
				file = picked;
			}
			await chooseFile(kind, file);
			return { message: '' };
		});
	},
	columns: async ({ request }: { request: Request }) => {
		const f = await request.formData();
		return act(async () => {
			const kind = kindOf(f);
			const sheet = field(f, 'sheet') || null;
			// another sheet has other columns: guess them afresh
			if (sheet !== field(f, 'wasSheet') || field(f, 'guess')) await setColumns(kind, sheet, null);
			else {
				const map: Record<string, string> = {};
				for (const x of fieldsOf(kind)) {
					const v = field(f, `col_${x.id}`);
					if (v) map[x.id] = v;
				}
				if (new Set(Object.values(map)).size < Object.values(map).length) throw new UserError('Two fields use the same column. Give each its own.');
				await setColumns(kind, sheet, map);
			}
			return { message: 'Columns saved' };
		});
	},
	starters: async () =>
		act(async () => {
			const base = globalThis.stokbook?.documents ?? process.env.STOKBOOK_STARTERS;
			if (!base) throw new UserError('This works in the desktop app.');
			const s = await makeStarters(path.join(base, 'Stokbook'));
			const cur = readSettings();
			if (!cur.list) await chooseFile('list', s.list);
			if (!cur.prices) await chooseFile('prices', s.prices);
			return { message: `Made in Documents → Stokbook: My stocks.xlsx and Stock prices.xlsx.` };
		}),
	open: async ({ request }: { request: Request }) => {
		const f = await request.formData();
		return act(async () => {
			const p = readSettings()[kindOf(f)]?.path;
			if (!p || !globalThis.stokbook) throw new UserError('Open the file from its folder.');
			const err = await globalThis.stokbook.open(p);
			if (err) throw new UserError(`Windows couldn't open it: ${err}`);
			return { message: '' };
		});
	}
};
