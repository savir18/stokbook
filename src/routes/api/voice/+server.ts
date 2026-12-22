import { json } from '@sveltejs/kit';
import { refresh } from '#lib/server/data.ts';
import { stockDay } from '#lib/server/day.ts';
import { speakable } from '#lib/speech.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async () => {
	await refresh();
	const d = stockDay();
	return json({ spoken: d ? speakable(d.lines.join(' ')) : 'There are no stocks with a price to report.' });
};
