import { restoreBackup } from '#lib/server/backup.ts';
import { act, field } from '#lib/server/act.ts';
import { bump, copies, priceBook, quote, refresh, restoreCopy, today, trades, UserError } from '#lib/server/data.ts';
import { clearNet } from '#lib/server/net.ts';
import { fileActions, filesView } from '#lib/server/pages.ts';
import { COOKIE, createSession, endAllSessions, recordFailure, waitSeconds } from '#lib/server/sessions.ts';
import { checkLogin, cleanDesign, dataDir, loginProblem, readLogin, readSettings, saveLogin, saveSettings } from '#lib/server/settings.ts';
import { cleanSymbol, holdings, replay } from '#lib/stocks.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async () => {
	await refresh();
	const s = readSettings();
	const held = holdings(replay(trades()), today()).map((h) => h.symbol);
	return {
		files: filesView(),
		copies: copies(),
		design: s.design,
		surcharge: s.surcharge,
		staleMinutes: s.staleMinutes,
		summaryOn: s.summaryOn,
		speakAlerts: s.speakAlerts,
		voiceRate: s.voiceRate,
		autoLockMinutes: s.autoLockMinutes,
		user: readLogin()?.user ?? '',
		onlineCharts: s.onlineCharts,
		// names that need help finding their price, and the ones already linked
		links: held.filter((h) => s.links[h] || !quote(h)).map((h) => ({ symbol: h, to: s.links[h] ?? '' })),
		priceNames: [...(priceBook()?.rows.keys() ?? [])].sort(),
		version: __VERSION__,
		dataDir: dataDir()
	};
};

export const actions: Actions = {
	...fileActions,
	bringBack: async ({ request }) => {
		const f = await request.formData();
		return act(async () => {
			const c = await restoreCopy(field(f, 'id'));
			return { message: `${c.name} is back to how it was.` };
		});
	},
	link: async ({ request }) => {
		const f = await request.formData();
		return act(() => {
			const links = { ...readSettings().links };
			const sym = cleanSymbol(field(f, 'symbol'));
			const to = cleanSymbol(field(f, 'to'));
			if (to && !priceBook()?.rows.has(to)) throw new UserError(`${to} isn't in your price file.`);
			if (to) links[sym] = to;
			else delete links[sym];
			saveSettings({ links });
			bump();
			return { message: 'Saved' };
		});
	},
	alerts: async ({ request }) => {
		const f = await request.formData();
		return act(() => {
			const stale = Number(field(f, 'staleMinutes'));
			if (!(stale >= 0 && stale <= 1440)) throw new UserError('Minutes must be 0 to 1440');
			saveSettings({ staleMinutes: Math.round(stale), summaryOn: field(f, 'summaryOn') === '1', speakAlerts: field(f, 'speakAlerts') === '1', voiceRate: Number(field(f, 'voiceRate')) || 1.25, surcharge: Math.min(Math.max(Number(field(f, 'surcharge')) || 0, 0), 15) / 100 });
			return { message: 'Saved' };
		});
	},
	design: async ({ request }) => {
		const f = await request.formData();
		return act(() => {
			saveSettings({ design: cleanDesign(Object.fromEntries(f)) });
			return { message: 'Look saved' };
		});
	},
	restore: async ({ request }) => {
		const f = await request.formData();
		return act(async () => {
			const file = f.get('file');
			if (!(file instanceof File) || !file.size) throw new UserError('Choose the backup file');
			if (file.size > 60 * 1024 * 1024) throw new UserError('That file is too big to be a backup');
			const message = restoreBackup(await file.text());
			bump();
			await refresh();
			return { message };
		});
	},
	charts: async ({ request }) => {
		const f = await request.formData();
		return act(() => {
			saveSettings({ onlineCharts: field(f, 'onlineCharts') === '1' });
			clearNet();
			return { message: 'Saved' };
		});
	},
	login: async ({ request, cookies }) => {
		const f = await request.formData();
		return act(() => {
			const now = readLogin();
			const raw = (k: string) => String(f.get(k) ?? '');
			const wait = waitSeconds();
			if (wait) throw new UserError(`Too many wrong tries. Try again in ${wait} seconds.`);
			if (!now || !checkLogin(now.user, raw('current'))) {
				recordFailure();
				throw new UserError('The current password is wrong');
			}
			const user = field(f, 'username') || now.user;
			const pass = raw('password') || raw('current');
			const p = loginProblem(user, pass) ?? (raw('password') === raw('again') ? null : "The two new passwords don't match");
			if (p) throw new UserError(p);
			const mins = Number(field(f, 'autoLockMinutes'));
			saveSettings({ autoLockMinutes: mins >= 1 && mins <= 1440 ? Math.round(mins) : 15 });
			saveLogin(user, pass);
			endAllSessions();
			cookies.set(COOKIE, createSession(), { path: '/', httpOnly: true, sameSite: 'strict', secure: false });
			return { message: 'Login saved' };
		});
	}
};
