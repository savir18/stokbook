import { act, field } from '#lib/server/act.ts';
import { today } from '#lib/server/data.ts';
import { addFd, closeFd, editFd, readFds, removeFd, renewFd, reopenFd, type FdForm } from '#lib/server/money.ts';
import { daysBetween, interestByBank, interestInYear, maturityAmount, totalInterest, valueOn } from '#lib/fd.ts';
import { fyOf } from '#lib/stocks.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = () => {
	const now = today();
	const fy = fyOf(now);
	const all = readFds();
	return {
		today: now,
		fy,
		banks: interestByBank(all, fy),
		fds: all
			.map((f) => ({ ...f, gets: maturityAmount(f), interest: totalInterest(f), now: valueOn(f, now), thisYear: interestInYear(f, fy), left: daysBetween(now, f.maturity), length: daysBetween(f.start, f.maturity) }))
			.sort((a, b) => a.maturity.localeCompare(b.maturity))
	};
};

const formOf = (f: FormData) => Object.fromEntries(['bank', 'label', 'amount', 'rate', 'start', 'maturity', 'years', 'months', 'days', 'payout', 'matures', 'remind', 'note'].map((k) => [k, field(f, k)])) as FdForm;
const say = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
export const actions: Actions = {
	save: async ({ request }) => {
		const f = await request.formData();
		return act(() => {
			const key = field(f, 'id');
			const mode = field(f, 'mode');
			if (mode === 'edit') {
				editFd(key, formOf(f));
				return { message: 'Deposit updated', saved: true };
			}
			const fd = mode === 'renew' ? renewFd(key, formOf(f)) : addFd(formOf(f));
			return { message: `${mode === 'renew' ? 'Renewed' : 'Added'}. It matures on ${say(fd.maturity)}, and you'll be reminded ${fd.remind ? `${fd.remind} days before` : 'that day'}.`, saved: true };
		});
	},
	close: async ({ request }) => {
		const f = await request.formData();
		return act(() => {
			closeFd(field(f, 'id'), field(f, 'on'));
			return { message: 'Marked as closed. It stays under Past deposits.' };
		});
	},
	reopen: async ({ request }) => {
		const f = await request.formData();
		return act(() => {
			reopenFd(field(f, 'id'));
			return { message: 'Open again' };
		});
	},
	remove: async ({ request }) => {
		const f = await request.formData();
		return act(() => {
			removeFd(field(f, 'id'));
			return { message: 'Removed' };
		});
	}
};
