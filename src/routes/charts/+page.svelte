<script lang="ts">
	// Your whole portfolio in pictures: its worth over time, where the money is, what gained and lost,
	// and stocks compared from a common start.
	import LinesChart from '#lib/components/LinesChart.svelte';
	import Figures from '#lib/components/Figures.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const RANGES = [['3mo', '3 months'], ['1y', '1 year'], ['3y', '3 years'], ['5y', '5 years'], ['max', 'All']] as const;
	const COLORS = ['#3a6ea5', '#c46a35', '#1f9a7c', '#ba951e', '#a6578f']; // fixed order, one per stock you pick
	const inr = (n: number) => `${n < 0 ? '−' : ''}₹${Math.round(Math.abs(n)).toLocaleString('en-IN')}`;
	const pct = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n).toFixed(1)}%`;
	const pill = (on: boolean) => `rounded-md px-2.5 py-1 ${on ? 'bg-signal/15 font-medium text-signal' : 'text-muted hover:text-ink'}`;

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

	// month by month
	type Month = { m: string; gain: number; pct: number | null };
	let months = $state<{ months: Month[]; missing: string[] } | null>(null);
	$effect(() => {
		void data.status?.at;
		fetch('/api/portfolio?range=months').then((x) => (x.ok ? x.json() : null)).then((j) => (months = j), () => {});
	});
	const NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
	const years = $derived.by(() => {
		const list = months?.months ?? [];
		return [...new Set(list.map((x) => x.m.slice(0, 4)))].reverse().map((y) => {
			const of = NAMES.map((_, i) => list.find((x) => x.m === `${y}-${String(i + 1).padStart(2, '0')}`) ?? null);
			return { y, of, gain: of.reduce((s, x) => s + (x?.gain ?? 0), 0) };
		});
	});
	/** The deeper the tint, the bigger the month; 8% or more is the deepest. */
	const tint = (x: Month) => `background:color-mix(in srgb, var(${x.gain >= 0 ? '--color-green-500' : '--color-red-500'}) ${Math.round(6 + Math.min(1, Math.abs(x.pct ?? 0) / 0.08) * 28)}%, transparent)`;
	const sign = (n: number) => `${n > 0 ? '+' : ''}${inr(n)}`;
	let split_by = $state<'stock' | 'group'>('stock');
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
	const grouped = $derived(priced.some((r) => r.group));
	const split = $derived.by(() => {
		if (split_by === 'group') {
			const by = new Map<string, number>();
			for (const r of priced) by.set(r.group || 'No group yet', (by.get(r.group || 'No group yet') ?? 0) + r.value);
			return [...by].sort((a, b) => b[1] - a[1]).map(([name, value]) => ({ name, value, href: '' }));
		}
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
	<h1 class="mb-4 text-[2rem] leading-tight font-semibold">Charts</h1>
	{#if !data.rows.length}
		<p class="rounded-xl border border-dashed border-line p-10 text-center text-sm text-muted">Charts appear once your list has stocks in it.</p>
	{:else}
		{#if sum && (sum.rate !== null || sum.mix)}
			<section class="mb-5" aria-label="Return and risk">
				<Figures label="Return and risk" items={[
					{ name: 'Your yearly return', value: sum.rate === null ? '—' : signed(sum.rate), hint: 'XIRR: counts when each rupee went in' },
					{ name: 'This mix, past year', value: sum.mix ? signed(sum.mix.change) : '—', hint: sum.mix?.bench != null ? `Nifty 50 ${signed(sum.mix.bench)}` : 'What you hold today' },
					{ name: 'Usual yearly swing', value: sum.mix ? `±${(sum.mix.swing * 100).toFixed(0)}%` : '—', hint: 'Volatility' },
					{ name: 'Deepest fall, past year', value: sum.mix ? signed(sum.mix.worst) : '—', hint: 'From a high to a later low' },
					{ name: 'Against the market', value: sum.mix?.beta != null ? `${sum.mix.beta.toFixed(2)}×` : '—', hint: 'Beta: moves per 1% in the Nifty' }
				]} />
				{#if sum.rateLeftOut.length || sum.mixLeftOut.length}<p class="mt-2 text-xs text-muted">{#if sum.rateLeftOut.length}The yearly return leaves out {sum.rateLeftOut.join(', ')} (no buy date, or no price).{/if} {#if sum.mixLeftOut.length}The rest leaves out {sum.mixLeftOut.join(', ')} (under a year of prices).{/if}</p>{/if}
			</section>
		{/if}
		<section class="mb-5 rounded-xl border border-line bg-panel p-4">
			<div class="mb-3 flex flex-wrap items-center justify-between gap-2"><h2 class="text-lg font-semibold">Your shares over time</h2><div class="flex flex-wrap text-xs" role="group" aria-label="Time range">{#each RANGES as [id, l] (id)}<button onclick={() => (range = id)} aria-pressed={range === id} class={pill(range === id)}>{l}</button>{/each}</div></div>
			{#if worth && worth.points.length > 1}
				<LinesChart label="Worth of your shares against what you put in" format={inr} lines={worthLines} />
			{:else}<p class="grid h-72 place-items-center text-sm text-muted">{failed ? 'The chart could not be loaded.' : worth ? 'Not enough past prices for this yet.' : 'Getting past prices…'}</p>{/if}
			{#if worth?.missing.length}<p class="mt-2 text-xs text-soon">Left out, because no past prices were found: {worth.missing.join(', ')}. Open the stock to set its symbol.</p>{/if}
		</section>

		<div class="mb-5 grid grid-cols-[minmax(0,1fr)] items-start gap-5 xl:grid-cols-2">
			<section class="rounded-xl border border-line bg-panel p-4 text-sm">
				<div class="mb-3 flex items-center justify-between gap-2"><h2 class="text-lg font-semibold">Where your money is</h2>{#if grouped}<div class="flex text-xs" role="group" aria-label="Split by"><button onclick={() => (split_by = 'stock')} aria-pressed={split_by === 'stock'} class={pill(split_by === 'stock')}>By stock</button><button onclick={() => (split_by = 'group')} aria-pressed={split_by === 'group'} class={pill(split_by === 'group')}>By group</button></div>{/if}</div>
				{#if data.deposits && total}<p class="mb-3 text-muted">{inr(total)} in shares and {inr(data.deposits)} in fixed deposits: {Math.round((total / (total + data.deposits)) * 100)}% in shares.</p>{/if}
				<ul class="space-y-1.5">
					{#each split as r (r.name)}<li class="grid grid-cols-[7rem_minmax(0,1fr)_8.5rem] items-center gap-3" title="{r.name}: {inr(r.value)}, {((r.value / total) * 100).toFixed(1)}% of your shares">{#if r.href}<a href={r.href} class="truncate hover:text-signal">{r.name}</a>{:else}<span class="truncate">{r.name}</span>{/if}<span class="block h-3 rounded-r" style="width:{Math.max(0.5, (r.value / split[0].value) * 100)}%;background:{COLORS[0]}"></span><span class="text-right text-xs text-muted tabular-nums">{inr(r.value)} <span class="inline-block w-10 text-ink">{((r.value / total) * 100).toFixed(0)}%</span></span></li>{/each}
				</ul>
				{#if !grouped}<p class="mt-3 text-xs text-muted">Give stocks a group (Banks, IT and so on) in the notes on their page to see this by kind too.</p>{/if}
			</section>
			<section class="rounded-xl border border-line bg-panel p-4 text-sm">
				<h2 class="mb-3 text-lg font-semibold">Gain or loss on each stock</h2>
				<ul class="space-y-1.5">
					{#each gains as g (g.symbol)}<li class="grid grid-cols-[7rem_minmax(0,1fr)_8.5rem] items-center gap-3" title="{g.symbol}: {inr(g.gain)} on {inr(g.invested)}"><a href="/stock/{encodeURIComponent(g.symbol)}" class="truncate hover:text-signal">{g.symbol}</a><span class="relative block h-3"><span class="absolute inset-y-[-3px] left-1/2 w-px bg-line"></span><span class="absolute inset-y-0 {g.gain >= 0 ? 'left-1/2 rounded-r' : 'right-1/2 rounded-l'}" style="width:{(Math.abs(g.gain) / most) * 50}%;background:{g.gain >= 0 ? '#3d8b63' : '#bb4a41'}"></span></span><span class="text-right text-xs text-muted tabular-nums">{g.gain > 0 ? '+' : ''}{inr(g.gain)} <span class="inline-block w-12 text-ink">{pct((g.gain / g.invested) * 100)}</span></span></li>{/each}
				</ul>
			</section>
		</div>

		{#if years.length}
			<section class="mb-5" aria-labelledby="months-h">
				<h2 id="months-h" class="mb-1 text-lg font-semibold">Month by month</h2>
				<p class="mb-2 text-sm text-muted">Gains and losses, on paper and booked, without money you put in or took out. Dividends aren't counted.</p>
				<div class="sheet overflow-x-auto"><table class="w-full min-w-[62rem] table-fixed text-right text-xs tabular-nums">
					<thead class="text-muted"><tr class="border-b border-line"><th class="w-14 px-2 py-2 text-left font-medium">Year</th>{#each NAMES as n (n)}<th class="px-2 py-2 font-medium">{n}</th>{/each}<th class="w-24 px-2 py-2 font-medium">Year</th></tr></thead>
					<tbody>{#each years as { y, of, gain } (y)}<tr class="border-b border-line/70 last:border-0"><th class="px-2 py-2 text-left font-medium">{y}</th>{#each of as x, i (i)}<td class="px-2 py-2" style={x ? tint(x) : ''}>{#if x}{sign(x.gain)}<span class="block text-muted">{x.pct === null ? '' : pct(x.pct * 100)}</span>{/if}</td>{/each}<td class="px-2 py-2 font-semibold">{sign(gain)}</td></tr>{/each}</tbody>
				</table></div>
				{#if months?.missing.length}<p class="mt-2 text-xs text-soon">Left out, because no past prices were found: {months.missing.join(', ')}.</p>{/if}
			</section>
		{/if}

		<section class="rounded-xl border border-line bg-panel p-4 text-sm">
			<div class="mb-2 flex flex-wrap items-center justify-between gap-2"><h2 class="text-lg font-semibold">Compare stocks</h2><div class="flex flex-wrap text-xs" role="group" aria-label="Time range">{#each RANGES as [id, l] (id)}<button onclick={() => (cRange = id)} aria-pressed={cRange === id} class={pill(cRange === id)}>{l}</button>{/each}</div></div>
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
