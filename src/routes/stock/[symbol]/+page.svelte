<script lang="ts">
	// One stock: its price and chart, what you hold and at what average, every trade you made in it,
	// what your sales booked, targets to sell or buy more, and a stop-loss that reminds you when the price falls to it.
	import { enhance } from '$app/forms';
	import StockChart from '#lib/components/StockChart.svelte';
	import Figures from '#lib/components/Figures.svelte';
	import { day, field as input, inr, signed, tone } from '#lib/money.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	const s = $derived(data.summary);
	const gap = (level: number, price: number) => (level >= price ? 'at or above the price now, so it goes off at the next check' : `${(((price - level) / price) * 100).toFixed(1)}% below the price now`);

	const q = $derived(data.quote);
	const worth = $derived(q ? q.price * s.held : null);
	const unrealised = $derived(worth === null ? null : worth - s.invested);

	// what the engine says, from a year of daily prices
	type Insight = { readings: { name: string; value: string; says: string; tone: string }[]; risk: { change: number; swing: number; worst: number; beta: number | null; bench: number | null } | null; note: string; days: number; high: number | null; low: number | null };
	let insight = $state<Insight | null>(null);
	$effect(() => {
		const sym = data.symbol;
		void data.status?.at;
		void data.netSymbol;
		fetch(`/api/insight?sym=${encodeURIComponent(sym)}`).then((r) => (r.ok ? r.json() : null)).then((j) => sym === data.symbol && (insight = j), () => {});
	});
	const pct = (n: number, d = 1) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n * 100).toFixed(d)}%`;

	// stop-loss form
	// svelte-ignore state_referenced_locally
	let kind = $state<'price' | 'percent' | 'trailing'>(data.stop?.kind ?? 'percent');
	// svelte-ignore state_referenced_locally
	let value = $state(data.stop ? String(data.stop.value) : '');
	const previewLevel = $derived.by(() => {
		const v = Number(value);
		if (!v) return null;
		if (kind === 'price') return v;
		if (v >= 100) return null;
		const from = kind === 'percent' ? s.avgHeld : (q?.price ?? null);
		return from ? from * (1 - v / 100) : null;
	});
	const msg = $derived(form && 'message' in form ? String(form.message ?? '') : '');
	const bad = $derived(!!form && 'ok' in form && form.ok === false);
	// targets
	let tSide = $state<'sell' | 'buy'>('sell');
	let tPrice = $state('');
	let tNote = $state('');
	const tGap = (price: number) => {
		if (!q) return '';
		const d = ((price - q.price) / q.price) * 100;
		return `${Math.abs(d).toFixed(1)}% ${d >= 0 ? 'above' : 'below'} the price now`;
	};
	const SELL = '#3d8b63';
	const BUY = '#3a6ea5';
	const STOP = '#bb4a41';
	const GROUPS = ['Banks', 'Financial services', 'IT', 'Pharma and health', 'Oil and gas', 'Power', 'Cars', 'FMCG', 'Metals', 'Capital goods', 'Construction', 'Telecom', 'Chemicals', 'Consumer goods', 'Property', 'Funds and ETFs'];
	const levels = $derived([
		...data.targets.map((t) => ({ price: t.price, color: t.side === 'sell' ? SELL : BUY, title: `${t.side === 'sell' ? 'Sell target' : 'Buy-more target'} ₹${t.price.toLocaleString('en-IN')}`, dashed: !t.armed })),
		...(data.stop?.level ? [{ price: data.stop.level, color: STOP, title: 'Stop-loss', dashed: false }] : [])
	]);
	let targetBox = $state<HTMLInputElement | null>(null);
	const pick = (p: number) => {
		tPrice = String(p);
		if (q) tSide = p >= q.price ? 'sell' : 'buy';
		targetBox?.focus();
	};
	const keep = () => async ({ update }: { update: (o?: { reset?: boolean; navigate?: boolean }) => Promise<void> }) => update({ reset: false, navigate: false });
</script>

<svelte:head><title>{data.symbol} · Stokbook</title></svelte:head>

<main class="app-wide mx-auto max-w-6xl px-4 pt-3 pb-10 sm:px-6">
	<a href="/" class="text-sm text-muted hover:text-ink">Back to Holdings</a>
	<header class="mt-2 mb-4 flex flex-wrap items-end gap-x-4 gap-y-1">
		<h1 class="text-[2rem] leading-tight font-semibold">{data.symbol}</h1>
		<p class="text-muted">{[q && q.name !== data.symbol ? q.name : '', data.group].filter(Boolean).join(', ')}</p>
		<form method="POST" action="?/watch" use:enhance={keep}><input type="hidden" name="on" value={data.watched ? '' : '1'} /><button class="rounded-lg border border-line px-2.5 py-1 text-xs hover:border-signal hover:text-signal" aria-pressed={data.watched}>{data.watched ? 'Stop watching' : 'Watch'}</button></form>
		{#if q}<p class="ml-auto text-right"><span class="font-serif text-3xl font-semibold tabular-nums">{inr(q.price, 2)}</span>{#if q.prevKnown}{' '}<span class="tabular-nums {tone(q.change)}">{signed(q.change, 2)} ({pct(q.changePct / 100, 2)})</span>{/if}</p>{:else}<p class="ml-auto text-sm text-soon">{#if data.status?.live}No price found. Set its symbol under the chart.{:else}Not in your price file. <a href="/settings" class="underline">Match its name</a>{/if}</p>{/if}
	</header>

	{#if msg}<p class="mb-4 rounded-lg border px-3 py-2 text-sm {bad ? 'border-warn/40 text-warn' : 'border-signal/40 text-signal'}" role="status">{msg}</p>{/if}
	{#each data.targets.filter((t) => !t.armed && t.firedAt) as t (t.id)}
		<p class="mb-4 rounded-lg border px-3 py-2 text-sm {t.side === 'sell' ? 'border-green-500/40 bg-green-500/10 text-green-400' : 'border-blue-500/40 bg-blue-500/10 text-blue-400'}" role="status">{t.side === 'sell' ? 'Sell' : 'Buy-more'} target of {inr(t.price, 2)} reached on {new Date(t.firedAt ?? '').toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })} at {inr(t.firedPrice ?? 0, 2)}.{t.note ? ` Your note: ${t.note}` : ''}</p>
	{/each}
	{#if data.stop && !data.stop.armed && data.stop.firedAt}
		<p class="mb-4 rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-sm text-red-400" role="alert">Stop-loss went off on {new Date(data.stop.firedAt).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })} at {inr(data.stop.firedPrice ?? 0, 2)} (level {inr(data.stop.level ?? 0, 2)}). It will remind you again if the price recovers and falls back.</p>
	{/if}

	<!-- what you hold -->
	{#if s.bought}<div class="mb-5"><Figures label="Your position" items={[
		{ name: 'Holding', value: s.held ? `${s.held} shares` : 'None now', hint: s.held ? `${data.longQty} long-term` : '' },
		{ name: 'Average cost', value: s.held ? inr(s.avgHeld, 2) : '—', hint: s.held ? 'Of the shares you hold' : '' },
		{ name: 'Average buy price', value: inr(s.avgBought, 2), hint: `Of all ${s.bought} bought` },
		{ name: 'Invested', value: inr(s.invested), hint: 'With charges' },
		{ name: 'Worth now', value: worth === null ? '—' : inr(worth) },
		{ name: 'Unrealised', value: unrealised === null ? '—' : signed(unrealised), tone: tone(unrealised ?? 0), hint: unrealised !== null && s.invested ? `${((unrealised / s.invested) * 100).toFixed(2)}%` : '' },
		{ name: 'Booked', value: signed(s.booked), tone: tone(s.booked), hint: `${s.sold} sold` }
	]} /></div>{/if}

	<div class="mb-5">
		<StockChart symbol={data.symbol} version={`${data.status?.at ?? 0}${data.netSymbol}`} avg={s.held ? s.avgHeld : null} trades={data.trades.filter((t) => t.date).map((t) => ({ date: t.date, side: t.side, qty: t.qty, price: t.price }))} lines={levels} onpick={pick} />
		<details class="mt-2 text-xs text-muted"><summary class="cursor-pointer hover:text-ink">Wrong or missing past prices?</summary>
			<form method="POST" action="?/netSymbol" use:enhance={keep} class="mt-2 flex max-w-md items-end gap-2"><label class="flex-1">Its NSE symbol, or BSE code with .BO<input name="netSymbol" value={data.netSymbol} placeholder="{data.symbol}.NS" class={input} /></label><button class="rounded-lg bg-line px-3 py-2 text-sm hover:text-signal">Use</button></form>
		</details>
		{#if q}<p class="mt-2 text-xs text-muted">{[q.dayLow && q.dayHigh && q.dayHigh > q.dayLow ? `Today ${inr(q.dayLow, 2)} to ${inr(q.dayHigh, 2)}` : '', (q.low52 ?? insight?.low) && (q.high52 ?? insight?.high) ? `Past year ${inr(q.low52 ?? insight?.low ?? 0, 2)} to ${inr(q.high52 ?? insight?.high ?? 0, 2)}` : ''].filter(Boolean).join(' · ')}</p>{/if}
	</div>

	<div class="grid grid-cols-[minmax(0,1fr)] gap-5 lg:grid-cols-[minmax(0,1fr)_22rem]">
		<div class="min-w-0 space-y-5">
			{#if insight && (insight.readings.length || insight.risk || insight.note)}
				<section aria-labelledby="read-h">
					<h2 id="read-h" class="mb-1 text-lg font-semibold">What the prices show</h2>
					<p class="mb-3 text-xs text-muted">From {insight.days} days of prices. These describe the past; they can't tell you what comes next, and none of it is advice to buy or sell.</p>
					{#if insight.note}<p class="mb-3 text-sm text-soon">{insight.note}</p>{/if}
					{#if insight.risk}
						{@const r = insight.risk}
						<div class="mb-3"><Figures label="Past year" items={[
							{ name: 'Past year', value: pct(r.change), hint: r.bench !== null ? `Nifty 50 ${pct(r.bench)}` : '' },
							{ name: 'Usual yearly swing', value: `±${(r.swing * 100).toFixed(0)}%`, hint: 'Volatility' },
							{ name: 'Deepest fall', value: pct(r.worst), hint: 'From a high to a later low' },
							{ name: 'Against the market', value: r.beta === null ? '—' : `${r.beta.toFixed(2)}×`, hint: 'Beta: moves per 1% in the Nifty' }
						]} /></div>
					{/if}
					{#if insight.readings.length}<ul class="sheet divide-y divide-line/60 text-sm">{#each insight.readings as x (x.name)}<li class="grid gap-x-4 px-4 py-2.5 sm:grid-cols-[11rem_9rem_minmax(0,1fr)]"><span class="text-muted">{x.name}</span><span class="font-medium tabular-nums {x.tone === 'up' ? 'text-green-500' : x.tone === 'down' ? 'text-red-500' : ''}">{x.value}</span><span class="text-muted">{x.says}</span></li>{/each}</ul>{/if}
				</section>
			{/if}

			<!-- every trade -->
			<section>
				<div class="mb-2 flex items-center justify-between"><h2 class="text-lg font-semibold">All trades ({data.trades.length})</h2><span class="flex gap-2"><a href="/plan?sym={encodeURIComponent(data.symbol)}" class="rounded-lg border border-line px-3 py-1.5 text-sm hover:border-signal">Plan a buy</a>{#if s.held}<a href="/?tab=sell&sym={encodeURIComponent(data.symbol)}" class="rounded-lg border border-line px-3 py-1.5 text-sm hover:border-signal">Sell</a>{/if}</span></div>
				<div class="sheet overflow-x-auto">
					<table class="w-full min-w-[34rem] text-sm">
						<thead class="text-left text-xs text-muted"><tr class="border-b border-line"><th class="px-3 py-2 font-medium">Date</th><th class="px-3 py-2 font-medium">Side</th><th class="px-3 py-2 text-right font-medium">Qty</th><th class="px-3 py-2 text-right font-medium">Price</th><th class="px-3 py-2 text-right font-medium">Value</th><th class="px-3 py-2 text-right font-medium">Charges</th><th class="px-3 py-2 text-right font-medium">Held after</th></tr></thead>
						<tbody>
							{#each data.trades as t (t.id)}
								<tr class="border-b border-line/60 last:border-0">
									<td class="px-3 py-2 tabular-nums">{day(t.date)}</td>
									<td class="px-3 py-2 {t.side === 'buy' ? 'text-green-500' : 'text-red-500'}">{t.side === 'buy' ? 'Buy' : 'Sell'}</td>
									<td class="px-3 py-2 text-right tabular-nums">{t.qty}</td>
									<td class="px-3 py-2 text-right tabular-nums">{inr(t.price, 2)}</td>
									<td class="px-3 py-2 text-right tabular-nums">{inr(t.qty * t.price)}</td>
									<td class="px-3 py-2 text-right tabular-nums">{t.charges ? inr(t.charges, 2) : ''}</td>
									<td class="px-3 py-2 text-right tabular-nums">{t.after}</td>
								</tr>
							{:else}<tr><td colspan="7" class="p-6 text-center text-muted">No trades in {data.symbol}. <a href="/?tab=trades" class="text-signal underline">Add a buy</a></td></tr>{/each}
						</tbody>
					</table>
				</div>
				<p class="mt-2 text-xs text-muted">Bought {s.bought} for {inr(s.spent)} in all · sold {s.sold} for {inr(s.received)}{s.firstBuy ? ` · first bought ${day(s.firstBuy)}` : ''}</p>
			</section>

			{#if data.lots.length}
				<section>
					<h2 class="mb-2 text-lg font-semibold">Shares you hold, oldest first</h2>
					<div class="sheet overflow-x-auto">
						<table class="w-full min-w-[30rem] text-sm">
							<thead class="text-left text-xs text-muted"><tr class="border-b border-line"><th class="px-3 py-2 font-medium">Bought</th><th class="px-3 py-2 text-right font-medium">Qty</th><th class="px-3 py-2 text-right font-medium">At</th><th class="px-3 py-2 text-right font-medium">Gain now</th><th class="px-3 py-2 font-medium">Long-term</th></tr></thead>
							<tbody>
								{#each data.lots as l, i (i)}
									<tr class="border-b border-line/60 last:border-0">
										<td class="px-3 py-2 tabular-nums">{day(l.date)}</td>
										<td class="px-3 py-2 text-right tabular-nums">{l.qty}</td>
										<td class="px-3 py-2 text-right tabular-nums">{inr(l.price, 2)}</td>
										<td class="px-3 py-2 text-right tabular-nums {tone(q ? (q.price - l.price) * l.qty : 0)}">{q ? signed((q.price - l.price) * l.qty) : ''}</td>
										<td class="px-3 py-2 text-xs">{!l.date ? 'Needs a buy date' : l.long ? 'Yes' : `From ${day(l.longFrom)}`}</td>
									</tr>
								{/each}
							</tbody>
						</table>
					</div>
					<p class="mt-2 text-xs text-muted">A sale takes the top row first. Selling a lot before its long-term date is taxed as short-term (20%).</p>
				</section>
			{/if}

			{#if data.realized.length}
				<section>
					<h2 class="mb-2 text-lg font-semibold">What your sales booked</h2>
					<div class="sheet overflow-x-auto">
						<table class="w-full min-w-[34rem] text-sm">
							<thead class="text-left text-xs text-muted"><tr class="border-b border-line"><th class="px-3 py-2 font-medium">Sold</th><th class="px-3 py-2 font-medium">From the lot bought</th><th class="px-3 py-2 text-right font-medium">Qty</th><th class="px-3 py-2 text-right font-medium">Gain</th><th class="px-3 py-2 font-medium">Type</th><th class="px-3 py-2 font-medium">FY</th></tr></thead>
							<tbody>
								{#each data.realized as r, i (i)}
									<tr class="border-b border-line/60 last:border-0"><td class="px-3 py-2 tabular-nums">{day(r.sellDate)}</td><td class="px-3 py-2 tabular-nums">{day(r.buyDate)} at {inr(r.buyPrice, 2)}</td><td class="px-3 py-2 text-right tabular-nums">{r.qty}</td><td class="px-3 py-2 text-right tabular-nums {tone(r.gain)}">{signed(r.gain)}</td><td class="px-3 py-2">{r.term === 'long' ? 'Long-term' : r.term === 'short' ? 'Short-term' : r.term === 'unknown' ? 'No buy date' : 'Intraday'}</td><td class="px-3 py-2">{r.fy}</td></tr>
								{/each}
							</tbody>
						</table>
					</div>
				</section>
			{/if}
		</div>

		<div class="space-y-5 self-start">
		<!-- targets -->
		<section class="rounded-xl border border-line bg-panel p-5 text-sm" aria-labelledby="targets-h">
			<h2 id="targets-h" class="mb-1 text-lg font-semibold">Target prices</h2>
			<p class="mb-3 text-muted">A price to sell at, or to buy more at. Each shows as a line on the chart, and the app reminds you when the price reaches it.</p>
			{#if data.targets.length}
				<ul class="mb-3 divide-y divide-line/60 rounded-lg border border-line">
					{#each data.targets as t (t.id)}
						<li class="flex items-center gap-2 px-3 py-2">
							<span class="h-2.5 w-2.5 shrink-0 rounded-full" style="background:{t.side === 'sell' ? SELL : BUY}" aria-hidden="true"></span>
							<div class="min-w-0 flex-1">
								<p><span class="font-medium">{t.side === 'sell' ? 'Sell' : 'Buy more'}</span> at <span class="tabular-nums">{inr(t.price, 2)}</span>{#if !t.armed}<span class="ml-1 text-xs text-muted">· reached</span>{/if}</p>
								<p class="truncate text-xs text-muted">{[tGap(t.price), t.note].filter(Boolean).join(' · ')}</p>
							</div>
							<form method="POST" action="?/removeTarget" use:enhance={keep}><input type="hidden" name="id" value={t.id} /><button class="rounded px-2 py-1 text-xs text-muted hover:text-warn" aria-label="Remove the {t.side} target at {t.price}">Remove</button></form>
						</li>
					{/each}
				</ul>
			{/if}
			<form method="POST" action="?/addTarget" use:enhance={() => async ({ update, result }) => { await update({ reset: false, navigate: false }); if (result.type === 'success') tPrice = tNote = ''; }} class="space-y-3">
				<fieldset class="flex flex-wrap gap-1.5">
					<legend class="sr-only">Sell or buy more</legend>
					{#each [['sell', 'Sell at'], ['buy', 'Buy more at']] as [id, label] (id)}
						<label class="cursor-pointer"><input type="radio" name="side" value={id} bind:group={tSide} class="peer sr-only" /><span class="block rounded-lg bg-line px-3 py-1.5 text-xs text-muted peer-checked:bg-signal peer-checked:text-night">{label}</span></label>
					{/each}
				</fieldset>
				<label class="block text-muted">Price (₹)<input bind:this={targetBox} name="price" bind:value={tPrice} inputmode="decimal" required class={input} placeholder="e.g. 3000, or click the chart" /></label>
				{#if Number(tPrice) && q}<p class="text-xs text-muted">{tGap(Number(tPrice))}{tSide === 'sell' && Number(tPrice) < q.price ? '. That is below the price now, so it goes off at the next check.' : tSide === 'buy' && Number(tPrice) > q.price ? '. That is above the price now, so it goes off at the next check.' : ''}</p>{/if}
				<label class="block text-muted">Note (optional)<input name="note" bind:value={tNote} maxlength="120" class={input} placeholder="e.g. sell half" /></label>
				<div class="flex justify-end"><button class="rounded-lg bg-signal px-4 py-2 font-medium text-night">Add target</button></div>
			</form>
		</section>

		<!-- stop-loss -->
		<aside class="rounded-xl border border-line bg-panel p-5 text-sm">
			<h2 class="mb-1 text-lg font-semibold">Stop-loss reminder</h2>
			{#if data.stop}
				<p class="mb-3">Set: {data.stop.kind === 'price' ? `at ${inr(data.stop.value, 2)}` : data.stop.kind === 'percent' ? `${data.stop.value}% below your average cost` : `${data.stop.value}% below the highest price since ${day(data.stop.setOn)}`}. Level now <span class="font-semibold tabular-nums">{data.stop.level ? inr(data.stop.level, 2) : '—'}</span>{#if q && data.stop.level}<span class="text-muted">{' '}({gap(data.stop.level, q.price)})</span>{/if}.</p>
			{:else}
				<p class="mb-3 text-muted">The app checks each time prices change, and reminds you when the price falls to your level. It doesn't sell for you: for an automatic sale, set a stop-loss or GTT order with your broker.</p>
			{/if}
			<form method="POST" action="?/stop" use:enhance={keep} class="space-y-3">
				<fieldset class="flex flex-wrap gap-1.5">
					<legend class="sr-only">How</legend>
					{#each [['percent', '% below my cost'], ['price', 'At a price'], ['trailing', 'Trailing %']] as [id, label] (id)}
						<label class="cursor-pointer"><input type="radio" name="kind" value={id} bind:group={kind} class="peer sr-only" /><span class="block rounded-lg bg-line px-3 py-1.5 text-xs text-muted peer-checked:bg-signal peer-checked:text-night">{label}</span></label>
					{/each}
				</fieldset>
				<label class="block text-muted">{kind === 'price' ? 'Stop-loss price (₹)' : 'Percentage'}<input name="value" bind:value inputmode="decimal" required class={input} placeholder={kind === 'price' ? 'e.g. 2450' : 'e.g. 8'} /></label>
				{#if previewLevel}<p class="text-xs text-muted">Reminds you at <span class="text-ink tabular-nums">{inr(previewLevel, 2)}</span>{kind === 'trailing' ? ', rising as the price makes new highs' : ''}{q ? ` (${gap(previewLevel, q.price)})` : ''}.</p>{/if}
				<div class="flex justify-end gap-2">
					{#if data.stop}<button formaction="?/clearStop" formnovalidate class="rounded-lg px-3 py-2 text-muted hover:text-warn">Remove</button>{/if}
					<button class="rounded-lg bg-signal px-4 py-2 font-medium text-night">{data.stop ? 'Update' : 'Set reminder'}</button>
				</div>
			</form>
		</aside>

		<!-- notes -->
		<section class="rounded-xl border border-line bg-panel p-5 text-sm" aria-labelledby="notes-h">
			<h2 id="notes-h" class="mb-1 text-lg font-semibold">Your notes</h2>
			{#key data.symbol}<form method="POST" action="?/note" use:enhance={keep} class="space-y-3">
				<label class="block text-muted">Why you bought it, and what would make you sell<textarea name="note" rows="4" maxlength="4000" defaultValue={data.note} class="{input} mt-1"></textarea></label>
				<label class="block text-muted">Group, to see where your money is by kind<input name="group" list="groups" maxlength="40" defaultValue={data.group} placeholder="e.g. Banks" class={input} /></label>
				<datalist id="groups">{#each [...new Set([...data.groupNames, ...GROUPS])] as g (g)}<option value={g}></option>{/each}</datalist>
				<div class="flex justify-end"><button class="rounded-lg border border-line px-4 py-2 hover:border-signal hover:text-signal">Save notes</button></div>
			</form>{/key}
		</section>
		</div>
	</div>
</main>
