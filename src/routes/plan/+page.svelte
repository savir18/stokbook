<script lang="ts">
	// Before you buy: how many shares, what it does to your average and your mix, and what is at stake.
	import { enhance } from '$app/forms';
	import Figures from '#lib/components/Figures.svelte';
	import { field, inr, signed } from '#lib/money.ts';
	import { planBuy } from '#lib/plan.ts';
	import { cleanSymbol } from '#lib/stocks.ts';
	import type { PageProps } from './$types';
	let { data, form }: PageProps = $props();

	// svelte-ignore state_referenced_locally
	let symbol = $state(data.symbol);
	const sym = $derived(cleanSymbol(symbol));
	const now = $derived(data.prices[sym] ?? null);
	let typed = $state<string | null>(null); // null follows the current price
	const price = $derived(typed ?? (now === null ? '' : String(now)));
	let by = $state<'money' | 'loss'>('money');
	let amount = $state('');
	let stop = $state('');
	let target = $state('');
	const num = (v: string) => (v.trim() ? Number(v.replace(/[₹,\s]/g, '')) : null);
	const mine = $derived(data.held.find((h) => h.symbol === sym));
	const total = $derived(data.held.reduce((s, h) => s + h.worth, 0));
	const plan = $derived(planBuy({ price: num(price) ?? NaN, by, amount: num(amount) ?? NaN, stop: num(stop), target: num(target), heldQty: mine?.qty ?? 0, heldCost: mine?.invested ?? 0, portfolio: total, stockWorth: mine?.worth ?? 0 }));
	const share = (n: number) => `${(n * 100).toFixed(1)}%`;
</script>

<svelte:head><title>Plan a buy · Stokbook</title></svelte:head>

<main class="app-wide mx-auto max-w-6xl px-4 pt-3 pb-10 sm:px-6">
	<h1 class="mb-1 text-[2rem] leading-tight font-semibold">Plan a buy</h1>
	<p class="mb-5 max-w-2xl text-sm text-muted">How many shares fit the money you have, or the loss you could live with. Nothing is saved or bought here.</p>
	{#if form?.message}<p class="mb-4 rounded-lg border px-3 py-2 text-sm {form.ok ? 'border-signal/40 text-signal' : 'border-warn/40 text-warn'}" role="status">{form.message}</p>{/if}
	<div class="grid grid-cols-[minmax(0,1fr)] items-start gap-6 lg:grid-cols-[minmax(0,24rem)_minmax(0,1fr)]">
		<div class="space-y-3 rounded-xl border border-line bg-panel p-5 text-sm">
			<label class="block text-muted">Stock<input bind:value={symbol} oninput={() => (typed = null)} list="names" placeholder="RELIANCE" autocapitalize="characters" class={field} /></label>
			<datalist id="names">{#each Object.keys(data.prices) as n (n)}<option value={n}></option>{/each}</datalist>
			<label class="block text-muted">Price (₹)<input value={price} oninput={(e) => (typed = e.currentTarget.value)} inputmode="decimal" class={field} /></label>
			<fieldset>
				<legend class="mb-1.5 text-muted">Decide the quantity by</legend>
				<div class="flex flex-wrap gap-1.5">{#each [['money', 'What I want to spend'], ['loss', 'What I could lose']] as const as [id, label] (id)}<label class="cursor-pointer"><input type="radio" name="by" value={id} bind:group={by} class="peer sr-only" /><span class="block rounded-lg bg-line px-3 py-1.5 text-muted peer-checked:bg-signal peer-checked:text-night peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-signal">{label}</span></label>{/each}</div>
			</fieldset>
			<label class="block text-muted">{by === 'money' ? 'Money to spend (₹)' : 'Most I could lose (₹)'}<input bind:value={amount} inputmode="decimal" placeholder={by === 'money' ? 'e.g. 50,000' : 'e.g. 2,000'} class={field} /></label>
			<div class="grid grid-cols-2 gap-3">
				<label class="block text-muted">Stop-loss (₹){by === 'loss' ? '' : ', optional'}<input bind:value={stop} inputmode="decimal" class={field} /></label>
				<label class="block text-muted">Sell target (₹), optional<input bind:value={target} inputmode="decimal" class={field} /></label>
			</div>
		</div>
		<div class="min-w-0" aria-live="polite">
			{#if 'problem' in plan}
				<p class="rounded-xl border border-dashed border-line p-8 text-center text-sm text-muted">{plan.problem}.</p>
			{:else}
				<p class="text-sm text-muted">Buy</p>
				<p class="mb-4 font-serif text-5xl leading-tight font-semibold tabular-nums">{plan.qty.toLocaleString('en-IN')} <span class="text-2xl">{plan.qty === 1 ? 'share' : 'shares'}{sym ? ` of ${sym}` : ''}</span></p>
				<Figures
					label="What this buy would do"
					items={[
						{ name: 'It costs', value: inr(plan.cost), hint: 'Before charges' },
						{ name: 'Average cost after', value: inr(plan.average, 2), hint: mine ? `${inr(mine.invested / mine.qty, 2)} now, on ${mine.qty}` : 'Your first in this stock' },
						{ name: 'Share of your stocks', value: share(plan.share), hint: mine && total ? `${share(mine.worth / total)} now` : '' },
						...(plan.loss === null ? [] : [{ name: 'Lost at the stop-loss', value: signed(-plan.loss), tone: 'text-red-500', hint: plan.lossPct === null ? '' : `${share(plan.lossPct)} of your stocks` }]),
						...(plan.gain === null ? [] : [{ name: 'Gained at the target', value: signed(plan.gain), tone: 'text-green-500', hint: plan.ratio === null ? '' : `${plan.ratio.toFixed(1)}× what you could lose` }])
					]}
				/>
				{#if plan.share > 0.25 && data.held.length > 2}<p class="mt-3 text-sm text-soon">That puts over a quarter of your stocks' worth in one company.</p>{/if}
				<div class="mt-5 flex flex-wrap items-center gap-3 text-sm">
					{#if sym}
						<a href="/?tab=trades&sym={encodeURIComponent(sym)}&qty={plan.qty}&price={num(price)}" class="rounded-lg bg-signal px-4 py-2 font-medium text-night">I bought it: add the trade</a>
						{#if stop || target}
							<form method="POST" action="?/levels" use:enhance={() => async ({ update }) => update({ reset: false, navigate: false })}><input type="hidden" name="symbol" value={sym} /><input type="hidden" name="stop" value={num(stop) ?? ''} /><input type="hidden" name="target" value={num(target) ?? ''} /><button class="rounded-lg border border-line px-4 py-2 hover:border-signal hover:text-signal">Remind me at these prices</button></form>
							{#if stop && data.stops.includes(sym)}<p class="text-xs text-muted">This replaces the stop-loss {sym} has now.</p>{/if}
						{/if}
					{/if}
				</div>
				<p class="mt-6 max-w-xl text-xs text-muted">A stop-loss can fill lower than its price when a stock falls fast or opens lower. This is arithmetic, not advice to buy.</p>
			{/if}
		</div>
	</div>
</main>
