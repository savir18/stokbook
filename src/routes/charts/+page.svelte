<script lang="ts">
	// Your whole portfolio in pictures: its worth over time, where the money is, what gained and lost,
	// and stocks compared from a common start.
	import LinesChart from '#lib/components/LinesChart.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const RANGES = [['3mo', '3 months'], ['1y', '1 year'], ['3y', '3 years'], ['5y', '5 years'], ['max', 'All']] as const;
	const COLORS = ['#3a6ea5', '#c46a35', '#1f9a7c', '#ba951e', '#a6578f']; // fixed order, one per stock you pick
	const inr = (n: number) => `${n < 0 ? '−' : ''}₹${Math.round(Math.abs(n)).toLocaleString('en-IN')}`;
	const pct = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n).toFixed(1)}%`;
	const pill = (on: boolean) => `rounded-full px-2.5 py-1 ${on ? 'bg-signal/15 font-medium text-signal' : 'text-muted hover:text-ink'}`;

	let range = $state('1y');
	let worth = $state<{ points: { d: string; value: number; invested: number; index: number | null }[]; missing: string[] } | null>(null);
	let failed = $state(false);
	$effect(() => {
		const r = range;
		void data.status?.at;
		failed = false;
		fetch(`/api/portfolio?range=${r}`).then((x) => (x.ok ? x.json() : Promise.reject())).then((j) => r === range && (worth = j), () => (failed = true));
	});

	type Sum = { rate: number | null; rateLeftOut: string[]; mix: { change: number; swing: number; worst: number; beta: number | null; bench: number | null } | null; mixLeftOut: string[] };
	let sum = $state<Sum | null>(null);
	$effect(() => {
		void data.status?.at;
		fetch('/api/portfolio?range=summary').then((x) => (x.ok ? x.json() : null)).then((j) => (sum = j), () => {});
	});
	const signed = (n: number) => pct(n * 100);
	const worthLines = $derived.by(() => {
		const p = worth?.points ?? [];
		const l = [
			{ name: 'Your shares', color: COLORS[0], points: p.map((x) => ({ d: x.d, v: x.value })) },
			{ name: 'Put in', color: COLORS[1], dashed: true, points: p.map((x) => ({ d: x.d, v: x.invested })) }
		];
		if (p.some((x) => x.index !== null)) l.push({ name: 'Same money in the Nifty 50', color: COLORS[2], points: p.flatMap((x) => (x.index === null ? [] : [{ d: x.d, v: x.index }])) } as (typeof l)[0]);
		return l;
	});

	const priced = $derived(data.rows.filter((r) => r.value !== null).map((r) => ({ ...r, value: r.value!, gain: r.value! - r.invested })));
	const total = $derived(priced.reduce((s, r) => s + r.value, 0));
	const split = $derived.by(() => {
		const all = [...priced].sort((a, b) => b.value - a.value);
		const top = all.slice(0, 12).map((r) => ({ name: r.symbol, value: r.value, href: `/stock/${encodeURIComponent(r.symbol)}` }));
		const rest = all.slice(12);
		return rest.length ? [...top, { name: `${rest.length} others`, value: rest.reduce((s, r) => s + r.value, 0), href: '/' }] : top;
	});
	const gains = $derived([...priced].sort((a, b) => b.gain - a.gain));
	const most = $derived(Math.max(1, ...gains.map((g) => Math.abs(g.gain))));

	// compare
	// svelte-ignore state_referenced_locally
	let picked = $state<string[]>([...data.rows].slice(0, 3).map((r) => r.symbol));
	let slots = $state<Record<string, number>>({});
	let extra = $state('');
	let cRange = $state('1y');
	let series = $state<Record<string, { d: string; v: number }[]>>({});
	let trouble = $state<Record<string, string>>({});
	const names = $derived([...new Set([...data.rows.map((r) => r.symbol), ...picked])]);
	$effect(() => {
		// a stock keeps its colour while it is on the chart, whatever else comes and goes
		const next: Record<string, number> = {};
		for (const s of picked) next[s] = slots[s] ?? COLORS.findIndex((_, i) => !Object.values({ ...slots, ...next }).includes(i));
		if (JSON.stringify(next) !== JSON.stringify(slots)) slots = next;
	});
	$effect(() => {
		const r = cRange;
		for (const s of picked) {
			fetch(`/api/chart?sym=${encodeURIComponent(s)}&range=${r}`).then((x) => x.json()).then((j: { candles: { t: number; c: number }[]; note: string }) => {
				if (r !== cRange) return;
				const by = new Map(j.candles.map((c) => [new Date((c.t + 19800) * 1000).toISOString().slice(0, 10), c.c]));
				const first = j.candles[0]?.c;
				series = { ...series, [s]: first ? [...by].map(([d, c]) => ({ d, v: (c / first - 1) * 100 })) : [] };
				trouble = { ...trouble, [s]: j.candles.length > 1 ? '' : j.note || 'No past prices' };
			}, () => (trouble = { ...trouble, [s]: 'Could not be loaded' }));
		}
	});
	const lines = $derived(picked.filter((s) => series[s]?.length).map((s) => ({ name: s, color: COLORS[slots[s]] ?? COLORS[0], points: series[s] })));
	const toggle = (s: string) => (picked = picked.includes(s) ? picked.filter((x) => x !== s) : picked.length < 5 ? [...picked, s] : picked);
</script>

<svelte:head><title>Charts · Stokbook</title></svelte:head>

<main class="app-wide mx-auto max-w-6xl px-4 pt-3 pb-10 sm:px-6">
	<h1 class="mb-4 text-3xl font-semibold tracking-tight">Charts</h1>
	{#if !data.rows.length}
		<p class="rounded-xl border border-dashed border-line p-10 text-center text-sm text-muted">Charts appear once your list has stocks in it.</p>
	{:else}
		{#if sum && (sum.rate !== null || sum.mix)}
			<section class="mb-5" aria-label="Return and risk">
				<div class="grid grid-cols-2 gap-3 lg:grid-cols-5">
					{#each [['Your yearly return', sum.rate === null ? '—' : signed(sum.rate), 'XIRR: counts when each rupee went in'], ['This mix, past year', sum.mix ? signed(sum.mix.change) : '—', sum.mix?.bench != null ? `Nifty 50 ${signed(sum.mix.bench)}` : 'What you hold today'], ['Usual yearly swing', sum.mix ? `±${(sum.mix.swing * 100).toFixed(0)}%` : '—', 'Volatility'], ['Deepest fall, past year', sum.mix ? signed(sum.mix.worst) : '—', 'From a high to a later low'], ['Against the market', sum.mix?.beta != null ? `${sum.mix.beta.toFixed(2)}×` : '—', 'Beta: moves per 1% in the Nifty']] as [k, v, hint] (k)}<div class="rounded-xl border border-line bg-panel p-3.5"><p class="text-xs text-muted">{k}</p><p class="mt-0.5 text-xl font-semibold tabular-nums">{v}</p><p class="mt-0.5 text-[0.7rem] text-muted">{hint}</p></div>{/each}
				</div>
				{#if sum.rateLeftOut.length || sum.mixLeftOut.length}<p class="mt-2 text-xs text-muted">{#if sum.rateLeftOut.length}The yearly return leaves out {sum.rateLeftOut.join(', ')} (no buy date, or no price).{/if} {#if sum.mixLeftOut.length}The rest leaves out {sum.mixLeftOut.join(', ')} (under a year of prices).{/if}</p>{/if}
			</section>
		{/if}
		<section class="mb-5 rounded-xl border border-line bg-panel p-4">
			<div class="mb-3 flex flex-wrap items-center justify-between gap-2"><h2 class="font-semibold">Your shares over time</h2><div class="flex flex-wrap text-xs" role="group" aria-label="Time range">{#each RANGES as [id, l] (id)}<button onclick={() => (range = id)} aria-pressed={range === id} class={pill(range === id)}>{l}</button>{/each}</div></div>
			{#if worth && worth.points.length > 1}
				<LinesChart label="Worth of your shares against what you put in" format={inr} lines={worthLines} />
			{:else}<p class="grid h-72 place-items-center text-sm text-muted">{failed ? 'The chart could not be loaded.' : worth ? 'Not enough past prices for this yet.' : 'Getting past prices…'}</p>{/if}
			{#if worth?.missing.length}<p class="mt-2 text-xs text-soon">Left out, because no past prices were found: {worth.missing.join(', ')}. Open the stock to set its symbol.</p>{/if}
		</section>

		<div class="mb-5 grid items-start gap-5 xl:grid-cols-2">
			<section class="rounded-xl border border-line bg-panel p-4 text-sm">
				<h2 class="mb-3 font-semibold">Where your money is</h2>
				{#if data.deposits && total}<p class="mb-3 text-muted">{inr(total)} in shares and {inr(data.deposits)} in fixed deposits: {Math.round((total / (total + data.deposits)) * 100)}% in shares.</p>{/if}
				<ul class="space-y-1.5">
					{#each split as r (r.name)}<li class="grid grid-cols-[7rem_minmax(0,1fr)_8.5rem] items-center gap-3" title="{r.name}: {inr(r.value)}, {((r.value / total) * 100).toFixed(1)}% of your shares"><a href={r.href} class="truncate hover:text-signal">{r.name}</a><span class="block h-3 rounded-r" style="width:{Math.max(0.5, (r.value / split[0].value) * 100)}%;background:{COLORS[0]}"></span><span class="text-right text-xs text-muted tabular-nums">{inr(r.value)} <span class="inline-block w-10 text-ink">{((r.value / total) * 100).toFixed(0)}%</span></span></li>{/each}
				</ul>
			</section>
			<section class="rounded-xl border border-line bg-panel p-4 text-sm">
				<h2 class="mb-3 font-semibold">Gain or loss on each stock</h2>
				<ul class="space-y-1.5">
					{#each gains as g (g.symbol)}<li class="grid grid-cols-[7rem_minmax(0,1fr)_8.5rem] items-center gap-3" title="{g.symbol}: {inr(g.gain)} on {inr(g.invested)}"><a href="/stock/{encodeURIComponent(g.symbol)}" class="truncate hover:text-signal">{g.symbol}</a><span class="relative block h-3"><span class="absolute inset-y-[-3px] left-1/2 w-px bg-line"></span><span class="absolute inset-y-0 {g.gain >= 0 ? 'left-1/2 rounded-r' : 'right-1/2 rounded-l'}" style="width:{(Math.abs(g.gain) / most) * 50}%;background:{g.gain >= 0 ? '#3d8b63' : '#bb4a41'}"></span></span><span class="text-right text-xs text-muted tabular-nums">{g.gain > 0 ? '+' : ''}{inr(g.gain)} <span class="inline-block w-12 text-ink">{pct((g.gain / g.invested) * 100)}</span></span></li>{/each}
				</ul>
			</section>
		</div>

		<section class="rounded-xl border border-line bg-panel p-4 text-sm">
			<div class="mb-2 flex flex-wrap items-center justify-between gap-2"><h2 class="font-semibold">Compare stocks</h2><div class="flex flex-wrap text-xs" role="group" aria-label="Time range">{#each RANGES as [id, l] (id)}<button onclick={() => (cRange = id)} aria-pressed={cRange === id} class={pill(cRange === id)}>{l}</button>{/each}</div></div>
			<p class="mb-3 text-muted">How much each has moved since the start of the period. Up to 5 at a time.</p>
			<div class="mb-3 flex flex-wrap items-center gap-1.5 text-xs">
				{#each names as s (s)}<button onclick={() => toggle(s)} aria-pressed={picked.includes(s)} disabled={!picked.includes(s) && picked.length >= 5} class="rounded-full border px-2.5 py-1 disabled:opacity-40 {picked.includes(s) ? 'border-signal text-ink' : 'border-line text-muted hover:text-ink'}">{s}</button>{/each}
				<form onsubmit={(e) => { e.preventDefault(); const s = extra.trim().toUpperCase(); if (s && !picked.includes(s) && picked.length < 5) picked = [...picked, s]; extra = ''; }}><input bind:value={extra} placeholder="Add any, e.g. NIFTY 50" aria-label="Add a stock to compare" class="w-44 rounded-full border border-line bg-night px-3 py-1 outline-none focus:border-signal" /></form>
			</div>
			{#if lines.length}<LinesChart label="Percentage change of the chosen stocks" format={pct} {lines} />{:else}<p class="grid h-72 place-items-center text-muted">{picked.length ? (picked.every((s) => trouble[s]) ? 'No past prices for these.' : 'Getting past prices…') : 'Pick a stock above.'}</p>{/if}
			{#each picked.filter((s) => trouble[s]) as s (s)}<p class="mt-1 text-xs text-soon">{s}: {trouble[s]}</p>{/each}
		</section>
	{/if}
</main>
