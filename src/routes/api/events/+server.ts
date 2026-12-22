// Tells open pages to reload when either file was saved. Looks at the files' times every 3 seconds.
import { dataVersion, refresh } from '#lib/server/data.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = () => {
	let timer: ReturnType<typeof setInterval>;
	const stream = new ReadableStream({
		start(c) {
			const enc = new TextEncoder();
			const send = (t: string) => {
				try {
					c.enqueue(enc.encode(t));
				} catch {
					clearInterval(timer); // the page has gone
				}
			};
			let seen = dataVersion();
			let n = 0;
			send(`event: ready\ndata: ${seen}\n\n`); // the page checks this against what it was drawn from
			timer = setInterval(async () => {
				await refresh().catch(() => {});
				if (dataVersion() !== seen) {
					seen = dataVersion();
					send('event: changed\ndata: {}\n\n');
				} else if (++n % 8 === 0) send(': ping\n\n');
			}, 3000);
		},
		cancel() {
			clearInterval(timer);
		}
	});
	return new Response(stream, { headers: { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' } });
};
