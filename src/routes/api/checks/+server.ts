import { json } from '@sveltejs/kit';
import { checks } from '#lib/server/chart.ts';
import { refresh } from '#lib/server/data.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async () => {
	await refresh();
	return json(await checks());
};
