<script lang="ts">
	// Stocks you are thinking about: their price, how far they are from the year's high, and your own levels.
	import { enhance } from '$app/forms';
	import { field, inr, pct, stockPage, tone } from '#lib/money.ts';
	import type { PageProps } from './$types';
	let { data, form }: PageProps = $props();
	const fromHigh = (q: { price: number; high52: number | null }) => (q.high52 ? (q.price / q.high52 - 1) * 100 : null);
	const stays = () => async ({ update }: { update: (o?: { reset?: boolean; navigate?: boolean }) => Promise<void> }) => update({ reset: false, navigate: false });
</script>

<svelte:head><title>Watchlist · Stokbook</title></svelte:head>

<main class="app-wide mx-auto max-w-6xl px-4 pt-3 pb-10 sm:px-6">
	<header class="mb-5 flex flex-wrap items-end gap-3">
		<h1 class="mr-auto text-[2rem] leading-tight font-semibold">Watchlist</h1>
		<form method="POST" action="?/add" use:enhance class="flex gap-2"><input name="symbol" required placeholder="Stock, e.g. TITAN" aria-label="Stock to watch" class={field} /><button class="rounded-lg bg-signal px-4 py-2 text-sm font-medium text-night">Watch</button></form>
	</header>
	{#if form?.message}<p class="mb-4 rounded-lg border px-3 py-2 text-sm {form.ok ? 'border-signal/40 text-signal' : 'border-warn/40 text-warn'}" role="status">{form.message}</p>{/if}
	{#if data.rows.length}
		<div class="sheet overflow-x-auto">
			<table class="w-full min-w-[44rem] text-sm">
				<thead class="text-left text-xs text-muted"><tr class="border-b border-line"><th class="px-3 py-2 font-medium">Stock</th><th class="px-3 py-2 text-right font-medium">Price</th><th class="px-3 py-2 text-right font-medium">Today</th><th class="px-3 py-2 text-right font-medium">From the year's high</th><th class="px-3 py-2 font-medium">Tell me at</th><th class="px-3 py-2 font-medium">Your note</th><th></th></tr></thead>
				<tbody>
					{#each data.rows as { symbol, q, held, targets, note } (symbol)}
						<tr class="border-b border-line/70 align-top last:border-0 hover:bg-night">
							<td class="px-3 py-2.5"><a href={stockPage(symbol)} class="font-semibold hover:text-signal">{symbol}</a><span class="block text-xs text-muted">{held ? `You hold ${held}` : q && q.name !== symbol ? q.name : ''}</span></td>
							<td class="px-3 py-2.5 text-right tabular-nums">{#if q}{inr(q.price, 2)}{:else}<span class="text-soon">No price</span>{/if}</td>
							<td class="px-3 py-2.5 text-right tabular-nums {tone(q?.change ?? 0)}">{q?.prevKnown ? pct(q.changePct) : '—'}</td>
							<td class="px-3 py-2.5 text-right tabular-nums">{q && fromHigh(q) !== null ? pct(fromHigh(q)!, 1) : '—'}</td>
							<td class="px-3 py-2.5 text-xs leading-5 tabular-nums">{#each targets as t (t.id)}<span class="block {t.armed ? '' : 'text-muted'}">{t.side === 'buy' ? 'Buy' : 'Sell'} {inr(t.price, 2)}{t.armed ? '' : ', reached'}</span>{:else}<a href={stockPage(symbol)} class="text-muted hover:text-signal">Set a price</a>{/each}</td>
							<td class="max-w-[18rem] px-3 py-2.5 text-xs leading-5 text-muted"><span class="line-clamp-2">{note}</span></td>
							<td class="px-3 py-2.5 text-right whitespace-nowrap"><a href="/plan?sym={encodeURIComponent(symbol)}" class="mr-3 text-xs text-muted hover:text-signal">Plan a buy</a><form method="POST" action="?/remove" use:enhance={stays} class="inline"><input type="hidden" name="symbol" value={symbol} /><button class="text-xs text-muted hover:text-warn" aria-label="Stop watching {symbol}">Remove</button></form></td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
		{#if data.rows.some((r) => !r.q)}<p class="mt-3 text-sm text-soon">{data.status?.live ? 'A stock with no price needs its NSE symbol: open it and set it under the chart.' : 'Prices come from your price file, so a stock has none here until it is in that file.'}</p>{/if}
	{:else}
		<div class="rounded-xl border border-dashed border-line p-10 text-center text-sm text-muted"><p class="mb-1 font-serif text-lg text-ink">Nothing on your watchlist</p><p>Add a stock you're thinking of buying. Open it to set the price you'd buy at, and you'll be told when it gets there.</p></div>
	{/if}
</main>
