// One year's sales as a CSV, in the order the capital gains schedules ask for them.
import { refresh } from '#lib/server/data.ts';
import { returns } from '#lib/server/money.ts';
import type { RequestHandler } from './$types';

const cell = (v: string | number) => {
	const s = typeof v === 'number' ? String(v) : /^[=+\-@]/.test(v) ? `'${v}` : v; // a name can never run as a formula
	return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
export const GET: RequestHandler = async ({ url }) => {
	const fy = url.searchParams.get('fy') ?? '';
	if (!/^\d{4}-\d{2}$/.test(fy)) return new Response('Which year?', { status: 400 });
	await refresh();
	const rows = returns().real.filter((r) => r.fy === fy);
	const type = { long: 'Long-term', short: 'Short-term', intraday: 'Same day (business income)', unknown: 'No buy date' };
	const out = [
		['Stock', 'Type', 'Bought', 'Sold', 'Quantity', 'Sale price per share', 'Sale value after charges', 'Buy price per share', 'Cost with charges', 'Gain or loss'],
		...rows.map((r) => [r.symbol, type[r.term], r.buyDate, r.sellDate, r.qty, r.sellPrice, r.proceeds, r.buyPrice, r.cost, r.gain])
	];
	return new Response('\uFEFF' + out.map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n', { headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="Share sales FY ${fy}.csv"` } });
};
