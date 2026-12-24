import path from 'node:path';
import { dataVersion, freshness, listProblems, priceBook, refresh, slotInfo, trades } from '#lib/server/data.ts';
import { importantDates } from '#lib/server/money.ts';
import { readSettings } from '#lib/server/settings.ts';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = async ({ url }) => {
	if (url.pathname === '/lock' || url.pathname === '/welcome') return { version: 0, names: [] as string[], soon: 0, status: null };
	await refresh();
	const s = readSettings();
	const list = slotInfo('list');
	const prices = slotInfo('prices');
	return {
		version: dataVersion(),
		names: [...new Set([...trades().map((t) => t.symbol), ...(priceBook()?.rows.keys() ?? [])])].sort(),
		soon: s.list ? importantDates(Date.now(), 7).filter((i) => i.kind !== 'market').length : 0, // shown beside Important dates
		status:
			s.list || s.prices
				? { ...freshness(), listName: s.list && path.basename(s.list.path), live: s.priceFrom === 'internet', pricesName: s.priceFrom === 'internet' ? 'Yahoo Finance' : s.prices && path.basename(s.prices.path), errors: [list.error, list.info?.warn, prices.error, prices.info?.warn].filter((x): x is string => !!x), skipped: listProblems() }
				: null
	};
};
