import { act, field } from '#lib/server/act.ts';
import { today } from '#lib/server/data.ts';
import { addDate, doneDate, importantDates, removeDate } from '#lib/server/money.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = () => ({ today: today(), items: importantDates() });
export const actions: Actions = {
	add: async ({ request }) => {
		const f = await request.formData();
		return act(() => {
			addDate({ title: field(f, 'title'), date: field(f, 'date'), repeat: field(f, 'repeat'), remind: field(f, 'remind'), note: field(f, 'note') });
			return { message: 'Date added' };
		});
	},
	done: async ({ request }) => {
		const f = await request.formData();
		return act(() => {
			doneDate(field(f, 'id'));
			return { message: 'Done' };
		});
	},
	remove: async ({ request }) => {
		const f = await request.formData();
		return act(() => {
			removeDate(field(f, 'id'));
			return { message: 'Removed' };
		});
	}
};
