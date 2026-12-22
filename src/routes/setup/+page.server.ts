import { refresh } from '#lib/server/data.ts';
import { fileActions, filesView } from '#lib/server/pages.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async () => {
	await refresh();
	return { files: filesView() };
};
export const actions: Actions = fileActions;
