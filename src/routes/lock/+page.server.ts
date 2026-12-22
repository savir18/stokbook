import { fail, redirect } from '@sveltejs/kit';
import { COOKIE, createSession, endSession, recordFailure, waitSeconds } from '#lib/server/sessions.ts';
import { checkLogin, readLogin, readSettings } from '#lib/server/settings.ts';
import type { Actions, PageServerLoad } from './$types';

/** Only back into the app. */
const safe = (n: string | null) => (n && /^\/(?![/\\])/.test(n) && !n.startsWith('/lock') ? n : '/');

export const load: PageServerLoad = ({ url }) => {
	if (!readLogin()) redirect(303, '/welcome');
	return { next: safe(url.searchParams.get('next')), wait: waitSeconds(), minutes: readSettings().autoLockMinutes };
};
export const actions: Actions = {
	login: async ({ request, cookies }) => {
		const f = await request.formData();
		const user = String(f.get('username') ?? '');
		const wait = waitSeconds();
		if (wait) return fail(429, { message: '', wait, user });
		if (!checkLogin(user, String(f.get('password') ?? ''))) {
			recordFailure();
			return fail(400, { message: 'Wrong username or password', wait: waitSeconds(), user });
		}
		endSession(cookies.get(COOKIE));
		cookies.set(COOKIE, createSession(), { path: '/', httpOnly: true, sameSite: 'strict', secure: false });
		redirect(303, safe(String(f.get('next') ?? '')));
	},
	lock: ({ cookies }) => {
		endSession(cookies.get(COOKIE));
		cookies.delete(COOKIE, { path: '/' });
		redirect(303, '/lock');
	}
};
