// Before every page: the chosen look goes on <html>, other websites can't post here, and the login.
import { redirect } from '@sveltejs/kit';
import type { Handle, HandleServerError } from '@sveltejs/kit/hooks';
import { errorLine, logError } from '#lib/server/errorlog.ts';
import { COOKIE, markActive, sessionOpen } from '#lib/server/sessions.ts';
import { designAttrs, readLogin, readSettings } from '#lib/server/settings.ts';

const OPEN = ['/lock', '/api/tick']; // /api/tick checks the desktop app's own token
const isOpen = (p: string) => p.startsWith('/_app/') || OPEN.includes(p);

export const handle: Handle = async ({ event, resolve }) => {
	const path = event.url.pathname;
	// only this computer's own address: a website that points its name at 127.0.0.1 gets nothing
	const host = (event.request.headers.get('host') ?? '').replace(/:\d+$/, '');
	if (host !== '127.0.0.1' && host !== 'localhost') return new Response('Not available', { status: 403 });
	if (event.request.method !== 'GET' && event.request.method !== 'HEAD') {
		const origin = event.request.headers.get('origin');
		if (origin && origin !== `http://${event.request.headers.get('host')}`) return new Response('Cross-site request blocked', { status: 403 });
	}
	const s = readSettings();
	const page = () => resolve(event, { transformPageChunk: ({ html }) => html.replace('%app.design%', designAttrs(s.design)) });
	if (isOpen(path)) return page();
	if (!readLogin()) {
		if (path === '/welcome') return page();
		if (path.startsWith('/api/')) return new Response('Locked', { status: 401 });
		redirect(303, '/welcome'); // first start: make your login
	}
	const sid = event.cookies.get(COOKIE);
	if (sessionOpen(sid, s.autoLockMinutes)) {
		if (event.request.method !== 'GET') markActive(sid);
		return page();
	}
	if (path.startsWith('/api/')) return new Response('Locked', { status: 401 });
	redirect(303, `/lock?next=${encodeURIComponent(path.replace(/\/__data\.json$/, '') + event.url.search)}`);
};

export const handleError: HandleServerError = ({ error, event, kind }) => {
	if (kind === 'framework' && (error as { status: number }).status === 404) return { message: 'Not found' };
	console.error(error);
	logError(error, `${event.request.method} ${event.url.pathname}`);
	return { message: `Something went wrong: ${errorLine(error)}. The details are in the error log (tray → Open the error log).` };
};
