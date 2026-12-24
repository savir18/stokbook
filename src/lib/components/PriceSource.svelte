<script lang="ts">
	// Prices from your own file, or from the internet for someone who keeps no such file.
	import { enhance } from '$app/forms';
	import type { filesView } from '#lib/server/pages.ts';
	import FileCard from './FileCard.svelte';
	let { files }: { files: ReturnType<typeof filesView> } = $props();
	const net = $derived(files.priceFrom === 'internet');
	const keep = () => async ({ update }: { update: (o?: { reset?: boolean; navigate?: boolean }) => Promise<void> }) => update({ reset: false, navigate: false });
</script>

{#if net}
	<section class="rounded-xl border border-line bg-panel p-5 text-sm">
		<h2 class="text-base font-semibold">Your share prices</h2>
		<p class="text-muted">From the internet (Yahoo Finance, free): about every two minutes while the market is open. They can run a few minutes behind. Only each stock's symbol is sent.</p>
		{#if files.liveError}<p class="mt-3 rounded-lg border border-warn/40 px-3 py-2 text-warn" role="alert">{files.liveError}</p>{:else if files.livePrices}<p class="mt-3 text-green-500">{files.livePrices} prices found.</p>{/if}
		{#if files.liveMissing.length && !files.liveError}<p class="mt-2 text-soon">None for {files.liveMissing.slice(0, 12).join(', ')}{files.liveMissing.length > 12 ? ` and ${files.liveMissing.length - 12} more` : ''}. Open the stock and set its NSE symbol under the chart.</p>{/if}
		<form method="POST" action="?/priceFrom" use:enhance={keep} class="mt-3"><input type="hidden" name="from" value="file" /><button class="rounded-lg border border-line px-3 py-2 hover:border-signal hover:text-signal">Use my own price file instead</button></form>
	</section>
{:else}
	<div>
		<FileCard file={files.prices} native={files.native} title="Your share prices" hint="Each stock with its price. A previous close or change column shows today's move from day one." />
		<form method="POST" action="?/priceFrom" use:enhance={keep} class="mt-2 px-1 text-sm text-muted"><input type="hidden" name="from" value="internet" />{files.prices.path ? 'Or' : 'No price file?'} <button class="text-signal underline">Get prices from the internet</button></form>
	</div>
{/if}
