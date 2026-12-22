import { json } from '@sveltejs/kit';
import { cleanSymbol } from '#lib/stocks.ts';
import { chartFor } from '#lib/server/chart.ts';
import { quote, RANGES, refresh, type Range } from '#lib/server/data.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ url }) => {
	const sym = cleanSymbol(url.searchParams.get('sym') ?? '');
	if (!sym || sym.length > 60) return json({ error: 'Which stock?' }, { status: 400 });
	const r = url.searchParams.get('range') ?? '';
	await refresh();
	return json({ ...(await chartFor(sym, (RANGES as readonly string[]).includes(r) ? (r as Range) : '1y')), quote: quote(sym) });
};
