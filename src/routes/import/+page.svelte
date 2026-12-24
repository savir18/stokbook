<script lang="ts">
	// Your broker's downloaded trade history, compared with your list, and the missing trades added.
	import { enhance, type SubmitFunction } from '$app/forms';
	import type { Compared } from '#lib/broker.ts';
	import { day, field, inr } from '#lib/money.ts';
	import { cleanSymbol } from '#lib/stocks.ts';
	import type { PageProps } from './$types';
	let { data, form }: PageProps = $props();

	type Row = Compared & { on: boolean };
	let read = $state<{ name: string; rows: Row[]; derivatives: number; notDone: number; problems: { row: number; message: string }[] } | null>(null);
	let busy = $state(false);
	const chosen = $derived(read?.rows.filter((r) => r.on) ?? []);
	const have = $derived(read?.rows.filter((r) => r.status === 'have').length ?? 0);
	const shown = $derived(read?.rows.filter((r) => r.status !== 'have') ?? []);
	const reading: SubmitFunction = () => {
		busy = true;
		read = null;
		return async ({ result, update }) => {
			busy = false;
			if (result.type === 'success' && result.data?.read) read = { ...result.data.read, rows: result.data.read.rows.map((r: Compared) => ({ ...r, on: r.status === 'new' })) };
			await update({ reset: true, navigate: false });
		};
	};
	const adding: SubmitFunction = () => {
		busy = true;
		return async ({ result, update }) => {
			busy = false;
			if (result.type === 'success') read = null;
			await update({ reset: false, navigate: false });
		};
	};
	const why = (r: Row) => (r.status === 'part' ? `Your list has ${r.have} that day` : r.status === 'undated' ? `Your list has ${r.have} with no date` : '');
</script>

<svelte:head><title>Import trades · Stokbook</title></svelte:head>

<main class="app-wide mx-auto max-w-6xl px-4 pt-3 pb-10 sm:px-6">
	<a href="/?tab=trades" class="text-sm text-muted hover:text-ink">Back to Trades</a>
	<h1 class="mt-1 mb-1 text-[2rem] leading-tight font-semibold">Import from your broker</h1>
	<p class="mb-5 max-w-2xl text-sm text-muted">Download your trade history from your broker's website as CSV or Excel (Zerodha calls it the Tradebook, Groww the stocks order history), then choose it here. You see what is missing from your list before anything is added. The file stays on this computer.</p>
	{#if form?.message}<p class="mb-4 rounded-lg border px-3 py-2 text-sm {form.ok ? 'border-signal/40 text-signal' : 'border-warn/40 text-warn'}" role="status">{form.message}{#if form.ok && 'added' in form}{' '}<a href="/" class="underline">See your holdings</a>{/if}</p>{/if}
	<form method="POST" action="?/read" enctype="multipart/form-data" use:enhance={reading} class="mb-6">
		<label class="inline-block cursor-pointer rounded-lg px-4 py-2 text-sm font-medium focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-signal {read ? 'border border-line hover:border-signal' : 'bg-signal text-night'}">{busy ? 'Reading…' : read ? 'Choose another file' : 'Choose the file'}<input type="file" name="file" accept=".csv,.xlsx" class="sr-only" disabled={busy} onchange={(e) => e.currentTarget.files?.length && e.currentTarget.form?.requestSubmit()} /></label>
	</form>
	{#if read}
		<p class="mb-3 text-sm">{read.name}: {read.rows.length} {read.rows.length === 1 ? 'trade' : 'trades'} in shares.{have ? ` ${have} already in your list.` : ''}{read.derivatives ? ` ${read.derivatives} F&O or commodity ${read.derivatives === 1 ? 'row' : 'rows'} left out.` : ''}{read.notDone ? ` ${read.notDone} ${read.notDone === 1 ? 'order' : 'orders'} that didn't go through left out.` : ''}</p>
		{#if read.problems.length}<details class="mb-3 rounded-lg border border-soon/50 px-3 py-2 text-sm text-soon"><summary>{read.problems.length} rows couldn't be read</summary><ul class="mt-1 text-muted">{#each read.problems as p (p.row)}<li>Row {p.row}: {p.message}</li>{/each}</ul></details>{/if}
		{#if shown.length}
			<div class="sheet max-h-[34rem] overflow-auto">
				<table class="w-full min-w-[42rem] text-sm">
					<thead class="sticky top-0 bg-panel text-left text-xs text-muted"><tr class="border-b border-line"><th class="px-3 py-2"><input type="checkbox" aria-label="Choose all" checked={chosen.length === shown.length} onchange={(e) => shown.forEach((r) => (r.on = e.currentTarget.checked))} /></th><th class="px-3 py-2 font-medium">Date</th><th class="px-3 py-2 font-medium">Stock</th><th class="px-3 py-2 font-medium">Side</th><th class="px-3 py-2 text-right font-medium">Quantity</th><th class="px-3 py-2 text-right font-medium">Average price</th><th class="px-3 py-2 font-medium"></th></tr></thead>
					<tbody>{#each shown as r (r.symbol + r.date + r.side)}<tr class="border-b border-line/70 last:border-0"><td class="px-3 py-1.5"><input type="checkbox" bind:checked={r.on} aria-label="Add {r.side} of {r.qty} {r.symbol} on {r.date}" /></td><td class="px-3 py-1.5 tabular-nums">{day(r.date)}</td><td class="px-3 py-1.5 font-medium">{r.symbol}{#if !data.known.includes(cleanSymbol(r.symbol))}<span class="ml-2 text-xs font-normal text-muted">new to your list</span>{/if}</td><td class="px-3 py-1.5 {r.side === 'buy' ? 'text-green-500' : 'text-red-500'}">{r.side === 'buy' ? 'Buy' : 'Sell'}</td><td class="px-3 py-1.5 text-right tabular-nums">{r.qty}</td><td class="px-3 py-1.5 text-right tabular-nums">{inr(r.price, 2)}</td><td class="px-3 py-1.5 text-xs text-soon">{why(r)}</td></tr>{/each}</tbody>
				</table>
			</div>
			{@const long = [...new Set(shown.filter((r) => /\s/.test(r.symbol)).map((r) => r.symbol))]}
			{#if long.length}
				<div class="mt-4 max-w-xl rounded-xl border border-line bg-panel p-4 text-sm"><p class="mb-2 font-medium">Your broker's file has company names here</p><p class="mb-3 text-muted">Type each one's symbol so it matches your list and its price.</p>
					{#each long as name (name)}<label class="mb-2 grid grid-cols-[minmax(0,1fr)_10rem] items-center gap-3"><span class="truncate">{name}</span><input placeholder="Symbol" class={field} onchange={(e) => { const to = cleanSymbol(e.currentTarget.value); if (to && read) for (const r of read.rows) if (r.symbol === name) r.symbol = to; }} /></label>{/each}
				</div>
			{/if}
			<form method="POST" action="?/add" use:enhance={adding} class="mt-4 flex flex-wrap items-center gap-3 text-sm">
				<input type="hidden" name="trades" value={JSON.stringify(chosen.map(({ symbol, date, side, qty, price, charges }) => ({ symbol, date, side, qty, price, charges })))} />
				<button class="rounded-lg bg-signal px-4 py-2 font-medium text-night" disabled={busy || !chosen.length}>Add {chosen.length} to your list</button>
				<p class="text-muted">Brokers leave charges out of this file, so gains come out slightly high. You can add charges later with Edit.</p>
			</form>
		{:else}<p class="text-sm text-muted">Your list already has every trade in this file.</p>{/if}
	{/if}
</main>
