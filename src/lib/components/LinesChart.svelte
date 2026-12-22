<script lang="ts">
	// Two or more lines over time, with a crosshair and a readout of every line at that day.
	import { onMount } from 'svelte';
	import type { IChartApi, ISeriesApi, Time } from 'lightweight-charts';
	type Line = { name: string; color: string; points: { d: string; v: number }[]; dashed?: boolean };
	let { lines, format, label }: { lines: Line[]; format: (n: number) => string; label: string } = $props();
	let el = $state<HTMLDivElement | null>(null);
	let chart = $state<IChartApi | null>(null);
	let lib: typeof import('lightweight-charts') | null = null;
	let drawn: ISeriesApi<'Line'>[] = [];
	let at = $state<{ d: string; v: Record<string, number> } | null>(null);
	const css = (n: string) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
	const say = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

	onMount(() => {
		let gone = false;
		import('lightweight-charts').then((l) => {
			if (gone || !el) return;
			lib = l;
			const c = l.createChart(el, { autoSize: true, layout: { background: { color: 'transparent' }, textColor: css('--color-muted'), fontFamily: getComputedStyle(document.body).fontFamily, attributionLogo: false }, grid: { vertLines: { visible: false }, horzLines: { color: css('--color-line') } }, rightPriceScale: { borderVisible: false }, timeScale: { borderVisible: false }, localization: { priceFormatter: format }, crosshair: { mode: 1, horzLine: { visible: false, labelVisible: false } } });
			c.subscribeCrosshairMove((p) => {
				if (!p.time) return void (at = null);
				at = { d: String(p.time), v: Object.fromEntries(drawn.flatMap((s, i) => { const x = p.seriesData.get(s) as { value?: number } | undefined; return x?.value === undefined ? [] : [[lines[i].name, x.value]]; })) };
			});
			chart = c;
		});
		return () => {
			gone = true;
			chart?.remove();
			chart = null;
		};
	});
	$effect(() => {
		if (!chart || !lib) return;
		for (const s of drawn) chart.removeSeries(s);
		drawn = lines.map((l) => {
			const s = chart!.addSeries(lib!.LineSeries, { color: l.color, lineWidth: 2, lineStyle: l.dashed ? 2 : 0, priceLineVisible: false, lastValueVisible: false });
			s.setData(l.points.map((p) => ({ time: p.d as Time, value: p.v })));
			return s;
		});
		chart.timeScale().fitContent();
	});
</script>

<ul class="mb-2 flex min-h-5 flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted">
	{#each lines as l (l.name)}{@const v = at ? at.v[l.name] : l.points.at(-1)?.v}<li class="flex items-center gap-1.5"><span class="inline-block w-4 border-t-2 {l.dashed ? 'border-dashed' : ''}" style="border-color:{l.color}" aria-hidden="true"></span>{l.name}{#if v !== undefined}<span class="text-ink tabular-nums">{format(v)}</span>{/if}</li>{/each}
	{#if at}<li class="ml-auto">{say(at.d)}</li>{/if}
</ul>
<div bind:this={el} class="h-72" role="img" aria-label={label}></div>
