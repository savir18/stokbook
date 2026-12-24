import { json } from '@sveltejs/kit';
import { months, portfolioChart, summary } from '#lib/server/chart.ts';
import { RANGES, refresh, type Range } from '#lib/server/data.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ url }) => {
	const r = url.searchParams.get('range') ?? '';
	await refresh();
	if (r === 'summary') return json(await summary());
	if (r === 'months') return json(await months());
	return json(await portfolioChart((RANGES as readonly string[]).includes(r) ? (r as Range) : '1y'));
};
