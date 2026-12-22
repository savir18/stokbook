<script lang="ts">
	import { enhance } from '$app/forms';
	import FileCard from '#lib/components/FileCard.svelte';
	import Mark from '#lib/components/Mark.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	const f = $derived(data.files);
	const done = $derived(!!f.list.path && !!f.prices.path && !f.list.error && !f.prices.error);
</script>

<svelte:head><title>Set up Stokbook</title></svelte:head>

<main class="mx-auto max-w-3xl px-5 py-12">
	<Mark size={52} />
	<h1 class="mt-5 text-3xl font-semibold tracking-tight">Choose your two files</h1>
	<p class="mt-2 mb-7 max-w-xl text-muted">Each can be a Microsoft Access database, an Excel workbook or a CSV. They can even be two tables in one database. The app reads them again whenever they change, and keeps a copy before it writes to one.</p>
	{#if form?.message}<p class="mb-4 rounded-lg border px-3 py-2 text-sm {form.ok ? 'border-signal/40 text-signal' : 'border-warn/40 text-warn'}" role="status">{form.message}</p>{/if}
	<div class="space-y-4">
		<FileCard file={f.list} native={f.native} title="Your stock list" hint="The stocks you own: name, quantity and what you paid. Buy dates are needed for tax." />
		<FileCard file={f.prices} native={f.native} title="Your share prices" hint="Each stock with its price. A previous close or change column shows today's move from day one." />
	</div>
	<div class="mt-6 flex flex-wrap items-center gap-4">
		<a href="/" aria-disabled={!done} class="rounded-lg px-5 py-2.5 font-medium {done ? 'bg-signal text-night' : 'pointer-events-none bg-line text-muted'}">Open my stocks</a>
		{#if !f.list.path || !f.prices.path}
			<form method="POST" action="?/starters" use:enhance><button class="text-sm text-muted underline hover:text-ink">I don't have these files: make empty Excel ones for me</button></form>
		{/if}
	</div>
</main>
