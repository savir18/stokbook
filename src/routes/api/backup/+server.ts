import { makeBackup } from '#lib/server/backup.ts';
import { flushHistory } from '#lib/server/history.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = () => {
	flushHistory();
	return new Response(JSON.stringify(makeBackup()), { headers: { 'content-type': 'application/json', 'content-disposition': `attachment; filename="Stokbook backup ${new Date(Date.now() + 19_800_000).toISOString().slice(0, 10)}.json"` } });
};
