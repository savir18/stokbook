import { json } from '@sveltejs/kit';
import { cleanSymbol } from '#lib/stocks.ts';
import { insightFor } from '#lib/server/chart.ts';
import { refresh } from '#lib/server/data.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ url }) => {
	const sym = cleanSymbol(url.searchParams.get('sym') ?? '');
	if (!sym || sym.length > 60) return json({ error: 'Which stock?' }, { status: 400 });
	await refresh();
	return json(await insightFor(sym));
};
