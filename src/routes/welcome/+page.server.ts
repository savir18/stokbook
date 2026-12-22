import { redirect } from '@sveltejs/kit';
import { act, field } from '#lib/server/act.ts';
import { UserError } from '#lib/server/data.ts';
import { COOKIE, createSession } from '#lib/server/sessions.ts';
import { loginProblem, readLogin, saveLogin } from '#lib/server/settings.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = () => {
	if (readLogin()) redirect(303, '/');
};
export const actions: Actions = {
	default: async ({ request, cookies }) => {
		if (readLogin()) redirect(303, '/lock');
		const f = await request.formData();
		const pass = String(f.get('password') ?? '');
		const r = await act(() => {
			const p = loginProblem(field(f, 'username'), pass) ?? (pass === String(f.get('again') ?? '') ? null : "The two passwords don't match");
			if (p) throw new UserError(p);
			saveLogin(field(f, 'username'), pass);
			return {};
		});
		if (!('ok' in r)) return r;
		cookies.set(COOKIE, createSession(), { path: '/', httpOnly: true, sameSite: 'strict', secure: false });
		redirect(303, '/');
	}
};
