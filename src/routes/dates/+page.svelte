<script lang="ts">
	import { enhance } from '$app/forms';
	import { inWords, type Item, type Kind } from '#lib/dates.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	const input = 'w-full rounded-lg border border-line bg-night px-3 py-2 text-sm outline-none focus:border-signal';
	const KINDS: [Kind | 'all', string][] = [['all', 'All'], ['tax', 'Tax'], ['fd', 'Deposits'], ['stock', 'Shares'], ['own', 'Mine'], ['market', 'Market holidays']];
	const NAME: Record<Kind, string> = { tax: 'Tax', fd: 'Deposit', stock: 'Shares', own: 'Mine', market: 'Market' };
	let kind = $state<Kind | 'all'>('all');
	const shown = $derived(data.items.filter((i) => kind === 'all' || i.kind === kind));
	const groups = $derived<[string, Item[]][]>([
		['Overdue', shown.filter((i) => i.days < 0)],
		['Next 7 days', shown.filter((i) => i.days >= 0 && i.days <= 7)],
		['Next 30 days', shown.filter((i) => i.days > 7 && i.days <= 30)],
		['Later', shown.filter((i) => i.days > 30)]
	]);
	const part = (d: string, o: Intl.DateTimeFormatOptions) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { ...o, timeZone: 'UTC' });
	const keep = () => async ({ update }: { update: (o?: { reset?: boolean }) => Promise<void> }) => update({ reset: false });
</script>

<svelte:head><title>Important dates · Stokbook</title></svelte:head>

<main class="app-wide mx-auto max-w-6xl px-4 pt-3 pb-10 sm:px-6">
	<h1 class="mb-4 text-[2rem] leading-tight font-semibold">Important dates</h1>
	{#if form?.message}<p class="mb-4 rounded-lg border px-3 py-2 text-sm {form.ok ? 'border-signal/40 text-signal' : 'border-warn/40 text-warn'}" role="status">{form.message}</p>{/if}
	<div class="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
		<div class="min-w-0">
			<div class="mb-4 flex flex-wrap gap-1.5 text-sm" role="group" aria-label="Show">{#each KINDS as [id, label] (id)}<button onclick={() => (kind = id)} aria-pressed={kind === id} class="rounded-full px-3 py-1 {kind === id ? 'bg-signal/15 font-medium text-signal' : 'text-muted hover:text-ink'}">{label}</button>{/each}</div>
			{#each groups as [title, list] (title)}
				{#if list.length}
					<h2 class="mt-5 mb-2 text-sm font-semibold {title === 'Overdue' ? 'text-warn' : ''}">{title}</h2>
					<ul class="divide-y divide-line/60 rounded-xl border border-line bg-panel text-sm">
						{#each list as i (i.key + i.date)}
							<li class="flex items-start gap-4 px-4 py-3">
								<time datetime={i.date} class="w-14 shrink-0 text-center"><span class="block text-lg leading-tight font-semibold tabular-nums">{part(i.date, { day: 'numeric' })}</span><span class="text-xs text-muted">{part(i.date, { month: 'short', year: i.date.slice(0, 4) === data.today.slice(0, 4) ? undefined : '2-digit' })}</span></time>
								<div class="min-w-0 flex-1">
									<p class="font-medium">{#if i.page === '/dates'}{i.title}{:else}<a href={i.page} class="hover:text-signal">{i.title}</a>{/if}</p>
									{#if i.detail}<p class="text-muted">{i.detail}</p>{/if}
									<p class="mt-0.5 text-xs text-muted">{NAME[i.kind]} · <span class={i.days < 0 ? 'text-warn' : i.days <= 7 ? 'text-soon' : ''}>{inWords(i.days)}</span></p>
								</div>
								{#if i.ownId}
									<form method="POST" action="?/done" use:enhance={keep}><input type="hidden" name="id" value={i.ownId} /><button class="rounded-lg border border-line px-2.5 py-1 text-xs hover:border-signal">Done</button></form>
									<form method="POST" action="?/remove" use:enhance={keep} onsubmit={(e) => !confirm(`Remove "${i.title}"?`) && e.preventDefault()}><input type="hidden" name="id" value={i.ownId} /><button class="px-1 py-1 text-xs text-muted hover:text-warn">Remove</button></form>
								{/if}
							</li>
						{/each}
					</ul>
				{/if}
			{/each}
			{#if !shown.length}<p class="rounded-xl border border-dashed border-line p-8 text-center text-sm text-muted">Nothing here in the next year.</p>{/if}
		</div>
		<form method="POST" action="?/add" use:enhance class="space-y-3 self-start rounded-xl border border-line bg-panel p-5 text-sm">
			<h2 class="font-semibold">Add a date</h2>
			<label class="block text-muted">What for<input name="title" required maxlength="100" placeholder="e.g. SIP instalment" class={input} /></label>
			<label class="block text-muted">Date<input name="date" type="date" required value={data.today} class={input} /></label>
			<label class="block text-muted">Repeats<select name="repeat" class={input}><option value="no">No</option><option value="monthly">Every month</option><option value="yearly">Every year</option></select></label>
			<label class="block text-muted">Remind me, days before<input name="remind" type="number" min="0" max="180" value="1" class={input} /></label>
			<label class="block text-muted">Note<input name="note" maxlength="200" class={input} /></label>
			<div class="flex justify-end"><button class="rounded-lg bg-signal px-4 py-2 font-medium text-night">Add</button></div>
			<p class="text-xs text-muted">Reminders come as Windows notifications from 9 am: at the days you set, the day before, and on the day.</p>
		</form>
	</div>
</main>
