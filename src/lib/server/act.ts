import { fail } from '@sveltejs/kit';
import { messageOf } from './data.ts';

export const field = (f: FormData, name: string) => String(f.get(name) ?? '').trim();
/** Runs a form action; problems the person can fix come back as a message on the page. */
export async function act<T extends object>(fn: () => Promise<T> | T) {
	try {
		return { ok: true as const, ...(await fn()) };
	} catch (e) {
		const message = messageOf(e);
		if (message) return fail(400, { ok: false as const, message });
		throw e;
	}
}
