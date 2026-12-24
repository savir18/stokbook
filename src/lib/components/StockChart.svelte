<script lang="ts">
	// One stock's chart: line, area, candles, bars, or "vs your cost" (green above your average buy price,
	// red below), over a day to all time, with volume, your own buys (green) and sells (red) marked, and
	// level lines for your targets and stop-loss. Clicking the chart can pick a price (onpick).
	import { onMount } from 'svelte';
	import { bollinger, macd, rsi, superTrend } from '#lib/engine.ts';
	import type { IChartApi, ISeriesApi, SeriesType, Time } from 'lightweight-charts';

	type Candle = { t: number; o: number; h: number; l: number; c: number; v: number };
	type Kind = 'line' | 'area' | 'candles' | 'heikin' | 'bars' | 'cost';
	type Level = { price: number; color: string; title: string; dashed?: boolean };
	let {
		symbol,
		version = '',
		avg = null,
		trades = [],
		lines = [],
		onpick
	}: { symbol: string; version?: string; avg?: number | null; trades?: { date: string; side: 'buy' | 'sell'; qty: number; price: number }[]; lines?: Level[]; onpick?: (price: number) => void } = $props();

	const RANGES = [
		['1d', 'Today'],
		['5d', 'Week'],
		['1mo', 'Month'],
		['3mo', 'Quarter'],
		['1y', 'Year'],
		['3y', '3 years'],
		['5y', '5 years'],
		['max', 'All']
	] as const;
	const KINDS: [Kind, string][] = [
		['line', 'Line'],
		['area', 'Area'],
		['candles', 'Candles'],
		['heikin', 'Heikin-Ashi'],
		['bars', 'Bars'],
		['cost', 'vs my cost']
	];
	let range = $state<string>('1y');
	let kind = $state<Kind>('area');
	let showVolume = $state(true);
	let showLevels = $state(true);
	// moving averages, in days (steps on the longer ranges)
	const MAS = [[20, '#ba951e'], [50, '#a6578f'], [200, '#1f9a7c']] as const;
	let averages = $state<number[]>([]);
	let bands = $state(false);
	let trend = $state(false);
	let pane = $state<'none' | 'rsi' | 'macd'>('none');
	let note = $state('');
	let source = $state('');
	let showTrades = $state(true);
	let candles = $state<Candle[]>([]);
	const hasVolume = $derived(candles.some((c) => c.v > 0));
	let livePrice = $state<number | null>(null);
	let error = $state('');
	let loading = $state(false);
	let el = $state<HTMLDivElement | null>(null);
	let chart: IChartApi | null = null;
	let lib: typeof import('lightweight-charts') | null = null;
	let series: ISeriesApi<SeriesType>[] = [];
	let mainSeries: ISeriesApi<SeriesType> | null = null;
	let markCount = $state(0);
	let picked = $state<number | null>(null);

	const intraday = $derived(range === '1d' || range === '5d');
	// lightweight-charts shows UTC; shift intraday times to IST, and use plain dates for daily candles
	const timeOf = (t: number): Time => (intraday ? ((t + 19800) as Time) : (new Date((t + 19800) * 1000).toISOString().slice(0, 10) as Time));
	const first = $derived(candles[0]?.o ?? 0);
	const last = $derived(candles.at(-1)?.c ?? 0);
	const pct = $derived(first ? ((last - first) / first) * 100 : 0);
	const hi = $derived(candles.length ? Math.max(...candles.map((c) => c.h)) : 0);
	const lo = $derived(candles.length ? Math.min(...candles.map((c) => c.l)) : 0);
	const inr = (n: number) => `₹${n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

	async function load() {
		loading = !candles.length;
		error = '';
		try {
			const r = await fetch(`/api/chart?sym=${encodeURIComponent(symbol)}&range=${range}`);
			const j = await r.json();
			if (!r.ok) throw new Error(j.error ?? 'Prices could not be loaded');
			candles = j.candles;
			livePrice = j.quote?.price ?? null;
			note = j.note ?? '';
			source = j.source ?? '';
		} catch (e) {
			error = e instanceof Error ? e.message : 'Prices could not be loaded';
			candles = [];
		}
		loading = false;
	}

	const css = (name: string, fallback: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;

	function draw() {
		if (!chart || !lib) return;
		for (const s of series) chart.removeSeries(s);
		series = [];
		mainSeries = null;
		if (!candles.length) return;
		const up = '#3d8b63';
		const down = '#bb4a41';
		const signal = css('--color-signal', '#2f5d8a');
		// one point per time, in order (the chart refuses repeats; the day's live candle can repeat the last close)
		const byTime = new Map<string, Candle>();
		for (const c of candles) byTime.set(String(timeOf(c.t)), c);
		const rows = [...byTime.values()];
		const line = rows.map((c) => ({ time: timeOf(c.t), value: c.c }));
		// Heikin-Ashi averages each candle with the one before, so trends stand out from the noise
		const smooth: { o: number; c: number }[] = [];
		if (kind === 'heikin') for (const [i, c] of rows.entries()) smooth.push({ c: (c.o + c.h + c.l + c.c) / 4, o: i ? (smooth[i - 1].o + smooth[i - 1].c) / 2 : (c.o + c.c) / 2 });
		const ohlc = rows.map((c) => ({ time: timeOf(c.t), open: c.o, high: c.h, low: c.l, close: c.c }));
		const heikin = rows.map((c, i) => smooth[i] && { time: timeOf(c.t), open: smooth[i].o, close: smooth[i].c, high: Math.max(c.h, smooth[i].o, smooth[i].c), low: Math.min(c.l, smooth[i].o, smooth[i].c) });
		let main: ISeriesApi<SeriesType>;
		if (kind === 'line') main = chart.addSeries(lib.LineSeries, { color: signal, lineWidth: 2 });
		else if (kind === 'area') main = chart.addSeries(lib.AreaSeries, { lineColor: signal, topColor: `${signal}55`, bottomColor: `${signal}05`, lineWidth: 2 });
		else if (kind === 'candles' || kind === 'heikin') main = chart.addSeries(lib.CandlestickSeries, { upColor: up, downColor: down, borderVisible: false, wickUpColor: up, wickDownColor: down });
		else if (kind === 'bars') main = chart.addSeries(lib.BarSeries, { upColor: up, downColor: down });
		else main = chart.addSeries(lib.BaselineSeries, { baseValue: { type: 'price', price: avg ?? first }, topLineColor: up, topFillColor1: `${up}44`, topFillColor2: `${up}05`, bottomLineColor: down, bottomFillColor1: `${down}05`, bottomFillColor2: `${down}44` });
		main.setData(kind === 'heikin' ? heikin : kind === 'candles' || kind === 'bars' ? ohlc : line);
		const levels: Level[] = [...(avg ? [{ price: avg, color: css('--color-muted', '#8a8f98'), title: 'Your avg', dashed: true }] : []), ...(showLevels ? lines.filter((l) => l.price > 0) : [])];
		for (const l of levels) main.createPriceLine({ price: l.price, color: l.color, lineStyle: l.dashed ? 2 : 0, lineWidth: l.dashed ? 1 : 2, axisLabelVisible: true, title: l.title });
		// keep every level line on screen (a line outside the prices would otherwise be hidden)
		if (levels.length)
			main.applyOptions({
				autoscaleInfoProvider: (base: () => { priceRange: { minValue: number; maxValue: number } | null } | null) => {
					const r = base();
					if (!r?.priceRange) return r;
					const ps = levels.map((l) => l.price);
					return { ...r, priceRange: { minValue: Math.min(r.priceRange.minValue, ...ps), maxValue: Math.max(r.priceRange.maxValue, ...ps) } };
				}
			});
		series.push(main);
		for (const [n, color] of MAS) {
			if (!averages.includes(n) || rows.length <= n) continue;
			let sum = 0;
			const pts: { time: Time; value: number }[] = [];
			rows.forEach((c, i) => {
				sum += c.c - (i >= n ? rows[i - n].c : 0);
				if (i >= n - 1) pts.push({ time: timeOf(c.t), value: sum / n });
			});
			const ma = chart.addSeries(lib.LineSeries, { color, lineWidth: 1, lastValueVisible: false, priceLineVisible: false, crosshairMarkerVisible: false });
			ma.setData(pts);
			series.push(ma);
		}
		const at = (c: { t: number }) => timeOf(c.t);
		const quiet = { lastValueVisible: false, priceLineVisible: false, crosshairMarkerVisible: false };
		if (bands && rows.length > 20) {
			const b = bollinger(rows);
			for (const k of ['upper', 'lower'] as const) {
				const s = chart.addSeries(lib.LineSeries, { color: css('--color-muted', '#8a8f98'), lineWidth: 1, lineStyle: 2, ...quiet });
				s.setData(b.map((p) => ({ time: at(p), value: p.v[k] })));
				series.push(s);
			}
		}
		if (trend && rows.length > 10) {
			// green under the price while it is up, red above it while it is down
			const s = chart.addSeries(lib.LineSeries, { lineWidth: 2, ...quiet });
			s.setData(superTrend(rows).map((p) => ({ time: at(p), value: p.v.supertrend, color: p.v.trend === 'BULLISH' ? up : down })));
			series.push(s);
		}
		if (pane === 'rsi' && rows.length > 15) {
			const s = chart.addSeries(lib.LineSeries, { color: signal, lineWidth: 2, priceLineVisible: false, priceFormat: { type: 'custom', formatter: (n: number) => n.toFixed(0) }, autoscaleInfoProvider: () => ({ priceRange: { minValue: 10, maxValue: 90 } }) }, 1);
			s.setData(rsi(rows).map((p) => ({ time: at(p), value: p.v })));
			for (const n of [70, 30]) s.createPriceLine({ price: n, color: css('--color-muted', '#8a8f98'), lineStyle: 2, lineWidth: 1, axisLabelVisible: false, title: '' });
			series.push(s);
		}
		if (pane === 'macd' && rows.length > 35) {
			const m = macd(rows);
			const h = chart.addSeries(lib.HistogramSeries, { ...quiet }, 1);
			h.setData(m.map((p) => ({ time: at(p), value: p.v.histogram, color: p.v.histogram >= 0 ? `${up}99` : `${down}99` })));
			const a = chart.addSeries(lib.LineSeries, { color: signal, lineWidth: 2, priceLineVisible: false }, 1);
			a.setData(m.map((p) => ({ time: at(p), value: p.v.macd })));
			const b = chart.addSeries(lib.LineSeries, { color: '#c46a35', lineWidth: 1, ...quiet }, 1);
			b.setData(m.map((p) => ({ time: at(p), value: p.v.signal })));
			series.push(h, a, b);
		}
		const panes = chart.panes();
		if (panes[1]) {
			panes[0].setStretchFactor(3);
			panes[1].setStretchFactor(1);
		}
		if (showVolume && hasVolume) {
			const vol = chart.addSeries(lib.HistogramSeries, { priceScaleId: 'vol', priceFormat: { type: 'volume' }, lastValueVisible: false, priceLineVisible: false });
			chart.priceScale('vol').applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });
			vol.setData(rows.map((c) => ({ time: timeOf(c.t), value: c.v, color: c.c >= c.o ? `${up}66` : `${down}66` })));
			series.push(vol);
		}
		// your own buys and sells, on the first candle of each trade's day (trades only have a date, so on the
		// Today and Week views they sit at that day's open); several on one candle become one marker
		if (showTrades && trades.length) {
			const dayOf = (c: Candle) => new Date((c.t + 19800) * 1000).toISOString().slice(0, 10);
			const days = rows.map(dayOf);
			const groups = new Map<string, { time: Time; side: 'buy' | 'sell'; qty: number; value: number; n: number }>();
			for (const t of trades) {
				if (t.date < days[0]) continue; // before the range: they would pile up on its first candle
				const i = days.findIndex((d) => d >= t.date);
				if (i < 0) continue;
				const key = `${i}:${t.side}`;
				const g = groups.get(key) ?? { time: timeOf(rows[i].t), side: t.side, qty: 0, value: 0, n: 0 };
				g.qty += t.qty;
				g.value += t.qty * t.price;
				g.n++;
				groups.set(key, g);
			}
			const marks = [...groups.values()]
				.map((g) => ({
					time: g.time,
					position: g.side === 'buy' ? ('belowBar' as const) : ('aboveBar' as const),
					color: g.side === 'buy' ? up : down,
					shape: g.side === 'buy' ? ('arrowUp' as const) : ('arrowDown' as const),
					text: `${g.side === 'buy' ? 'Bought' : 'Sold'} ${g.qty} @ ${inr(g.value / g.qty)}${g.n > 1 ? ` (${g.n})` : ''}`
				}))
				.sort((a, b) => (a.time as number | string) < (b.time as number | string) ? -1 : 1);
			markCount = marks.length;
			lib.createSeriesMarkers(main, marks);
		} else markCount = 0;
		mainSeries = main;
		chart.applyOptions({ timeScale: { timeVisible: intraday, secondsVisible: false } });
		// a little room at both ends, so markers on the first and last candles are not cut off
		const pad = markCount ? Math.max(8, Math.round(rows.length * 0.04)) : 2;
		chart.timeScale().setVisibleLogicalRange({ from: -pad, to: rows.length - 1 + pad });
	}

	onMount(() => {
		let gone = false;
		(async () => {
			lib = await import('lightweight-charts');
			if (gone || !el) return;
			chart = lib.createChart(el, {
				autoSize: true,
				layout: { background: { color: 'transparent' }, textColor: css('--color-muted', '#8a8f98'), fontFamily: getComputedStyle(document.body).fontFamily, attributionLogo: false },
				grid: { vertLines: { visible: false }, horzLines: { color: css('--color-line', '#1e2024') } },
				rightPriceScale: { borderVisible: false },
				timeScale: { borderVisible: false },
				crosshair: { mode: 0 }
			});
			// click a point on the chart to use that price (for a target)
			chart.subscribeClick((p) => {
				if (!onpick || !p.point || !mainSeries) return;
				const price = mainSeries.coordinateToPrice(p.point.y);
				if (price == null || price <= 0) return;
				picked = Math.round(price * 20) / 20;
				onpick(picked);
			});
			draw();
		})();
		return () => {
			gone = true;
			chart?.remove();
			chart = null;
		};
	});
	$effect(() => {
		void symbol;
		void range;
		void version; // the sheet was saved: draw the new prices
		load();
	});
	$effect(() => {
		void candles;
		void kind;
		void showVolume;
		void avg;
		void lines;
		void showLevels;
		void showTrades;
		void averages;
		void bands;
		void trend;
		void pane;
		void trades;
		draw();
	});
</script>

<div class="sheet p-4">
	<div class="mb-3 flex flex-wrap items-end justify-between gap-3">
		<div>
			<p class="font-serif text-2xl font-semibold tabular-nums">{livePrice ?? last ? inr(livePrice ?? last) : '—'}</p>
			{#if candles.length}<p class="text-sm tabular-nums {pct >= 0 ? 'text-green-500' : 'text-red-500'}">{pct >= 0 ? '+' : ''}{pct.toFixed(2)}% {range === '1d' ? 'today' : `over ${RANGES.find((r) => r[0] === range)?.[1].toLowerCase()}`}, between {inr(lo)} and {inr(hi)}</p>{/if}
		</div>
		<div class="flex flex-wrap gap-2 text-xs">
			<div class="flex flex-wrap rounded-lg border border-line p-0.5" role="group" aria-label="Time range">
				{#each RANGES as [id, label] (id)}<button onclick={() => (range = id)} aria-pressed={range === id} class="rounded-md px-2.5 py-1 {range === id ? 'bg-signal/15 font-medium text-signal' : 'text-muted hover:text-ink'}">{label}</button>{/each}
			</div>
			<div class="flex flex-wrap rounded-lg border border-line p-0.5" role="group" aria-label="Chart type">
				{#each KINDS as [id, label] (id)}<button onclick={() => (kind = id)} aria-pressed={kind === id} class="rounded-md px-2.5 py-1 {kind === id ? 'bg-signal/15 font-medium text-signal' : 'text-muted hover:text-ink'}">{label}</button>{/each}
			</div>
		</div>
		<div class="flex w-full flex-wrap gap-x-4 gap-y-1.5 text-xs">
			{#if hasVolume}<label class="flex items-center gap-1 text-muted"><input type="checkbox" bind:checked={showVolume} /> Volume</label>{/if}
			{#if !intraday}{#each MAS as [n, color] (n)}{#if candles.length > n}<label class="flex items-center gap-1 text-muted"><input type="checkbox" checked={averages.includes(n)} onchange={() => (averages = averages.includes(n) ? averages.filter((x) => x !== n) : [...averages, n])} /><span class="inline-block w-3 border-t-2" style="border-color:{color}" aria-hidden="true"></span>{n}-{range === '5y' ? 'week' : range === 'max' ? 'month' : 'day'} average</label>{/if}{/each}{/if}
			{#if candles.length > 20}
				<label class="flex items-center gap-1 text-muted"><input type="checkbox" bind:checked={bands} /> Bollinger bands</label>
				<label class="flex items-center gap-1 text-muted"><input type="checkbox" bind:checked={trend} /> SuperTrend</label>
				<label class="flex items-center gap-1 text-muted">Below <select bind:value={pane} class="rounded border border-line bg-night px-1.5 py-0.5 text-ink"><option value="none">nothing</option><option value="rsi">RSI (14)</option><option value="macd">MACD (12, 26, 9)</option></select></label>
			{/if}
			{#if trades.length}<label class="flex items-center gap-1 text-muted"><input type="checkbox" bind:checked={showTrades} /> My trades</label>{/if}
			{#if lines.length}<label class="flex items-center gap-1 text-muted"><input type="checkbox" bind:checked={showLevels} /> Levels</label>{/if}
		</div>
	</div>
	<div class="relative {pane === 'none' ? 'h-80 xl:h-[26rem]' : 'h-[26rem] xl:h-[32rem]'}">
		<div bind:this={el} class="absolute inset-0" aria-label="Price chart for {symbol}" role="img"></div>
		{#if loading}<p class="absolute inset-0 grid place-items-center text-sm text-muted">Loading prices…</p>{/if}
		{#if !loading && !error && candles.length < 2}<p class="pointer-events-none absolute inset-x-0 top-2 px-6 text-center text-sm text-muted">{candles.length ? 'One point so far.' : 'No prices for this range yet.'} The chart grows as prices come in.</p>{/if}
		{#if error}<p class="absolute inset-0 grid place-items-center px-6 text-center text-sm text-warn">{error}</p>{/if}
	</div>
	{#if note}<p class="mt-2 text-xs text-soon" role="status">{note}{source === 'sheet' ? ' Showing the prices the app has seen itself.' : ''}</p>{/if}
	<!-- what the colours mean -->
	<ul class="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted" aria-label="Chart key">
		{#if showTrades && trades.length}
			<li class="flex items-center gap-1.5"><span class="text-green-500" aria-hidden="true">▲</span>Your buys</li>
			<li class="flex items-center gap-1.5"><span class="text-red-500" aria-hidden="true">▼</span>Your sells</li>
			{#if candles.length && !markCount}<li>(none in this range)</li>{/if}
		{/if}
		{#if avg}<li class="flex items-center gap-1.5"><span class="inline-block w-4 border-t border-dashed border-muted" aria-hidden="true"></span>Your average cost</li>{/if}
		{#if showLevels}
			{#each [...new Map(lines.map((l) => [l.title.replace(/ ₹.*$/, ''), l])).values()] as l (l.title)}
				<li class="flex items-center gap-1.5"><span class="inline-block w-4 border-t-2" style="border-color:{l.color}" aria-hidden="true"></span>{l.title.replace(/ ₹.*$/, '')}</li>
			{/each}
		{/if}
		{#if onpick}<li class="ml-auto">{picked ? `Picked ₹${picked.toLocaleString('en-IN')}` : 'Tip: click the chart to pick a target price'}</li>{/if}
	</ul>
</div>
