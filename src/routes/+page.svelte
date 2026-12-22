<script lang="ts">
	// What you hold and what it's worth, today's summary (read aloud on request), sales matched oldest-first,
	// the capital gains tax estimate per financial year, today's movers, targets and stop-losses.
	import { enhance } from '$app/forms';
	import ListenButton from '#lib/components/ListenButton.svelte';
	import { dayLines, portfolioDay } from '#lib/stocks.ts';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	const input = 'w-full rounded-lg border border-line bg-night px-3 py-2 text-sm outline-none focus:border-signal';
	const inr = (n: number, d = 0) => `₹${Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: d, maximumFractionDigits: d })}`;
	const signed = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${inr(Math.abs(n))}`;
	const tone = (n: number) => (n > 0 ? 'text-green-500' : n < 0 ? 'text-red-500' : '');
	const day = (d: string) => (d ? new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : 'No date');
	const tabHref = (t: string) => `/?tab=${t}`;

	const msg = $derived(form && 'message' in form ? String(form.message ?? '') : '');
	const bad = $derived(!!form && 'ok' in form && form.ok === false);
	let busy = $state('');
	const after =
		(what: string, then?: (r: Record<string, unknown>) => void) =>
		() => {
			busy = what;
			return async ({ result, update }: { result: { type: string; data?: Record<string, unknown> }; update: (o?: { reset?: boolean; navigate?: boolean }) => Promise<void> }) => {
				busy = '';
				if (result.type === 'success' && then) then(result.data ?? {});
				await update({ reset: false, navigate: false });
			};
		};

	const priceDay = $derived(data.status?.at ? new Date(data.status.at + 19_800_000).toISOString().slice(0, 10) : '');
	const when = $derived(priceDay !== data.today ? ('at the last close' as const) : data.status?.open ? ('so far today' as const) : ('today' as const));
	// today's summary
	const summary = $derived.by(() => {
		const d = portfolioDay(data.holdings, data.prices);
		if (!d.rows.length) return null;
		return { d, lines: dayLines(d, when) };
	});
	const hitsToday = $derived([
		...Object.entries(data.stops)
			.filter(([, st]) => st.firedAt?.slice(0, 10) === data.today)
			.map(([sym, st]) => ({ sym, text: `hit its stop-loss at ${inr(st.firedPrice ?? 0, 2)}`, cls: 'text-red-500' })),
		...Object.entries(data.targets).flatMap(([sym, ts]) => ts.filter((t) => t.firedAt?.slice(0, 10) === data.today).map((t) => ({ sym, text: `reached your ${t.side === 'sell' ? 'sell' : 'buy-more'} target of ${inr(t.price, 2)}`, cls: t.side === 'sell' ? 'text-green-500' : 'text-blue-400' })))
	]);
	/** The nearest armed sell target above and buy target below the price. */
	const nearTargets = (sym: string, now: number | null) => {
		const ts = (data.targets[sym] ?? []).filter((t) => t.armed);
		const sell = ts.filter((t) => t.side === 'sell' && (now == null || t.price >= now)).sort((a, b) => a.price - b.price)[0];
		const buy = ts.filter((t) => t.side === 'buy' && (now == null || t.price <= now)).sort((a, b) => b.price - a.price)[0];
		return { sell, buy, n: (data.targets[sym] ?? []).length };
	};
	const price = (h: { symbol: string }) => data.prices[h.symbol]?.price ?? null;
	const totals = $derived.by(() => {
		const invested = data.holdings.reduce((s, h) => s + h.invested, 0);
		let value = 0;
		let dayChange = 0;
		let priced = 0;
		for (const h of data.holdings) {
			const q = data.prices[h.symbol];
			if (!q) continue;
			priced += h.invested;
			value += q.price * h.qty;
			dayChange += q.change * h.qty;
		}
		const realizedAll = data.realized.reduce((s, r) => s + r.gain, 0);
		const realizedYear = data.realized.filter((r) => r.fy === data.fy).reduce((s, r) => s + r.gain, 0);
		return { invested, value, unrealized: value - priced, priced, dayChange, realizedAll, realizedYear, allPriced: priced === invested };
	});

	let lookup = $state('');

	// ---- sell
	let sSym = $state(page.url.searchParams.get('sym') ?? '');
	let sQty = $state('');
	let sPrice = $state('');
	// svelte-ignore state_referenced_locally
	let sDate = $state(data.today);
	let sCharges = $state('0');
	type Preview = { rows: { buyDate: string; qty: number; buyPrice: number; gain: number; term: string }[]; problem: string | null; gain: number; taxChange: number; fy: string };
	let preview = $state<Preview | null>(null);
	const sellHolding = $derived(data.holdings.find((h) => h.symbol === sSym) ?? null);
	function startSell(sym: string) {
		sSym = sym;
		const h = data.holdings.find((x) => x.symbol === sym);
		sQty = h ? String(h.qty) : '';
		const p = h ? price(h) : null;
		sPrice = p ? String(p) : '';
		preview = null;
		goto(tabHref('sell'), { reset: false });
	}

	type Movers = NonNullable<typeof data.movers>;
	const moverSections = $derived<[string, Movers['mine']][]>(data.movers ? [['Your stocks today', data.movers.mine], ['Biggest gainers', data.movers.gainers], ['Biggest losers', data.movers.losers]] : []);
	let typing = $state(''); // the holding whose price is being typed

	// every stock in the sheet, sorted by any column
	type Col = 'symbol' | 'price' | 'changePct' | 'volume' | 'fromHigh';
	let sort = $state<{ by: Col; down: boolean }>({ by: 'changePct', down: true });
	let find = $state('');
	const fromHigh = (q: { price: number; high52: number | null }) => (q.high52 ? (q.price / q.high52 - 1) * 100 : null);
	const sheet = $derived.by(() => {
		const f = find.trim().toUpperCase();
		const key = (q: (typeof data.sheet)[number]) => (sort.by === 'fromHigh' ? fromHigh(q) : sort.by === 'changePct' && !q.prevKnown ? null : q[sort.by as 'symbol']);
		return data.sheet
			.filter((q) => !f || q.symbol.includes(f) || q.name.toUpperCase().includes(f))
			.sort((a, b) => {
				const [x, y] = [key(a), key(b)] as (string | number | null)[];
				if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1; // blanks last either way
				return (x < y ? -1 : x > y ? 1 : 0) * (sort.down ? -1 : 1);
			});
	});

	// splits, bonuses and dividends, looked up online after the page is there
	type Checks = { stale: { symbol: string; row: number; date: string; ratio: number; splitOn: string }[]; dividends: { symbol: string; d: string; fy: string; qty: number; perShare: number; amount: number }[]; failed: string[]; on: boolean };
	let checks = $state<Checks | null>(null);
	$effect(() => {
		void data.trades.length;
		if (data.tab !== 'holdings' && data.tab !== 'tax') return;
		fetch('/api/checks').then((r) => (r.ok ? r.json() : null)).then((j) => (checks = j), () => {});
	});
	/** What you would lose from here if every stop-loss were hit and you sold at its level. */
	const atRisk = $derived.by(() => {
		let sum = 0;
		let n = 0;
		for (const h of data.holdings) {
			const s = data.stops[h.symbol];
			const p = data.prices[h.symbol]?.price;
			if (!s?.armed || !s.level || !p || s.level >= p) continue;
			sum += (p - s.level) * h.qty;
			n++;
		}
		return { sum, n };
	});

	// ---- trades filter
	let tradeFilter = $state('');
	const shownTrades = $derived(data.trades.filter((t) => !tradeFilter || t.symbol.includes(tradeFilter.toUpperCase())));
</script>

<svelte:head><title>Stokbook</title></svelte:head>

<main class="app-wide mx-auto max-w-6xl px-4 pt-3 pb-10 sm:px-6">
	<header class="mb-4 flex flex-wrap items-center gap-3">
		<h1 class="mr-auto text-3xl font-semibold tracking-tight">{{ holdings: 'Holdings', sell: 'Sell', trades: 'Trades', tax: 'Tax return', movers: 'Market today' }[data.tab]}</h1>
		{#each data.indices as q (q.symbol)}
			<span class="text-sm"><span class="text-muted">{q.name.replace(/^\^/, '')}</span> <span class="tabular-nums">{q.price.toLocaleString('en-IN', { maximumFractionDigits: 0 })}</span>{#if q.prevKnown}{' '}<span class="tabular-nums {tone(q.change)}">{q.changePct >= 0 ? '+' : ''}{q.changePct.toFixed(2)}%</span>{/if}</span>
		{/each}
		<span class="rounded-full px-2.5 py-0.5 text-xs {data.status?.open ? 'bg-green-500/15 text-green-500' : 'bg-line text-muted'}">{data.status?.open ? 'Market open' : 'Market closed'}</span>
	</header>

	<!-- the numbers that matter -->
	<section class="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-6" aria-label="Totals">
		{#each [['Invested', inr(totals.invested), '', 'In shares you still hold, with charges'], ['Worth now', totals.priced ? inr(totals.value) : '—', '', totals.allPriced ? 'At the prices in your sheet' : `${data.unpriced.length} without a price left out`], ['Unrealised', totals.priced ? signed(totals.unrealized) : '—', tone(totals.unrealized), totals.priced ? `${((totals.unrealized / (totals.priced || 1)) * 100).toFixed(2)}% on what is priced` : ''], ['Today', summary?.d.moves ? signed(totals.dayChange) : '—', tone(totals.dayChange), summary?.d.moves ? 'Since the previous close' : 'Needs a previous close'], [`Booked FY ${data.fy}`, signed(totals.realizedYear), tone(totals.realizedYear), `All time ${signed(totals.realizedAll)}`], [`Tax FY ${data.fy}`, inr(data.thisYear?.total ?? 0), '', 'Estimate, with cess']] as [label, value, cls, hint] (label)}
			<div class="rounded-xl border border-line bg-panel p-3.5">
				<p class="text-xs text-muted">{label}</p>
				<p class="mt-0.5 text-xl font-semibold tabular-nums {cls}">{value}</p>
				<p class="mt-0.5 truncate text-[0.7rem] text-muted" title={hint}>{hint}</p>
			</div>
		{/each}
	</section>

	{#if msg}<p class="mb-4 rounded-lg border px-3 py-2 text-sm {bad ? 'border-warn/40 text-warn' : 'border-signal/40 text-signal'}" role="status">{msg}</p>{/if}
	{#each Object.entries(data.stops).filter(([, st]) => !st.armed && st.firedAt) as [sym, st] (sym)}
		<p class="mb-3 rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-sm text-red-400" role="alert"><a href="/stock/{encodeURIComponent(sym)}" class="font-semibold underline">{sym}</a> fell to your stop-loss: {inr(st.firedPrice ?? 0, 2)} against {inr(st.level ?? 0, 2)}, on {new Date(st.firedAt ?? '').toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}.</p>
	{/each}
	{#each data.problems as p (p.tradeId + p.message)}<p class="mb-3 rounded-lg border border-warn/40 px-3 py-2 text-sm text-warn">{p.message}. Check the trades.</p>{/each}

	{#if checks?.stale.length && data.tab === 'holdings'}
		<div class="mb-4 rounded-lg border border-soon/50 px-3 py-2 text-sm text-soon" role="alert">
			<p class="font-medium">Your list may still have old quantities from before a split or bonus:</p>
			<ul class="mt-1 text-muted">{#each checks.stale as x (x.row)}<li>Row {x.row}: {x.symbol} bought {day(x.date)}. On {day(x.splitOn)} each share became {x.ratio.toLocaleString('en-IN', { maximumFractionDigits: 2 })}, so the quantity should be {x.ratio.toLocaleString('en-IN', { maximumFractionDigits: 2 })}× and the price divided by the same.</li>{/each}</ul>
			<p class="mt-1 text-muted">Check with your broker, then change those rows in your list. For a bonus, tax counts the extra shares as bought on the bonus date at no cost, so give them their own row.</p>
		</div>
	{/if}
	{#if data.tab === 'holdings'}
		{#if data.holdings.length}
			<section class="mb-4 rounded-xl border border-line bg-panel p-4" aria-labelledby="day-h">
				<div class="mb-2 flex flex-wrap items-center gap-2">
					<h2 id="day-h" class="font-semibold">Today's summary</h2>
					
					<ListenButton src="/api/voice" label="Listen" title="Today's stocks" id="stocks-day" class="ml-auto" />
				</div>
				{#if summary}
					{@const d = summary.d}
					<p class="text-sm">{summary.lines[0]}</p>
					{#if !d.moves}<p class="mt-1 text-sm text-muted">{summary.lines[1]}</p>{:else}<div class="mt-3 grid gap-2 text-sm sm:grid-cols-3">
						<p class="rounded-lg bg-night/40 px-3 py-2"><span class="block text-xs text-muted">Up / down</span><span class="text-green-500">{d.up} up</span> · <span class="text-red-500">{d.down} down</span>{d.rows.length - d.up - d.down ? ` · ${d.rows.length - d.up - d.down} flat` : ''}</p>
						<p class="rounded-lg bg-night/40 px-3 py-2"><span class="block text-xs text-muted">Best</span>{#if d.best}<a href="/stock/{encodeURIComponent(d.best.symbol)}" class="font-medium hover:text-signal">{d.best.symbol}</a> <span class="tabular-nums {tone(d.best.changePct)}">{d.best.changePct >= 0 ? '+' : ''}{d.best.changePct.toFixed(2)}%</span> <span class="text-xs text-muted tabular-nums">({signed(Math.round(d.best.dayChange))})</span>{:else}—{/if}</p>
						<p class="rounded-lg bg-night/40 px-3 py-2"><span class="block text-xs text-muted">Worst</span>{#if d.worst}<a href="/stock/{encodeURIComponent(d.worst.symbol)}" class="font-medium hover:text-signal">{d.worst.symbol}</a> <span class="tabular-nums {tone(d.worst.changePct)}">{d.worst.changePct >= 0 ? '+' : ''}{d.worst.changePct.toFixed(2)}%</span> <span class="text-xs text-muted tabular-nums">({signed(Math.round(d.worst.dayChange))})</span>{:else}—{/if}</p>
					</div>{/if}
					{#if summary.lines[2]}<p class="mt-2 text-xs text-muted">{summary.lines[2]}</p>{/if}
					{#if d.missing.length}<p class="mt-1 text-xs text-muted">No price for {d.missing.join(', ')}, so they are left out.</p>{/if}
				{:else}
					<p class="text-sm text-muted">None of these stocks has a price in your sheet yet.</p>
				{/if}
				{#if hitsToday.length}
					<ul class="mt-3 space-y-1 border-t border-line pt-3 text-sm">
						{#each hitsToday as h, i (i)}<li><a href="/stock/{encodeURIComponent(h.sym)}" class="font-medium underline">{h.sym}</a> <span class={h.cls}>{h.text}</span> today.</li>{/each}
					</ul>
				{/if}
				
			</section>
		{/if}
		<form
			class="mb-3 flex gap-2"
			onsubmit={(e) => {
				e.preventDefault();
				if (lookup.trim()) goto(`/stock/${encodeURIComponent(lookup.trim().toUpperCase())}`);
			}}
		>
			<input bind:value={lookup} placeholder="Look up a stock, e.g. TATAPOWER" class="{input} max-w-xs" aria-label="Stock symbol" />
			<button class="rounded-lg bg-line px-3 py-2 text-sm hover:text-signal">Chart</button>
		</form>
		{#if !data.holdings.length}
			<div class="rounded-xl border border-dashed border-line p-8 text-center text-sm text-muted">
				<p class="mb-2 text-ink">No stocks yet.</p>
				<p>Add rows to {data.status?.listName}, or <a href={tabHref('trades')} class="text-signal underline">add a buy</a> here.</p>
			</div>
		{:else}
			<div class="overflow-x-auto rounded-xl border border-line bg-panel">
				<table class="w-full min-w-[58rem] text-sm">
					<thead class="text-left text-xs text-muted">
						<tr class="border-b border-line">
							<th class="px-3 py-2 font-medium">Stock</th>
							<th class="px-3 py-2 text-right font-medium">Qty</th>
							<th class="px-3 py-2 text-right font-medium">Avg cost</th>
							<th class="px-3 py-2 text-right font-medium">Price</th>
							<th class="px-3 py-2 text-right font-medium">Today</th>
							<th class="px-3 py-2 text-right font-medium">Invested</th>
							<th class="px-3 py-2 text-right font-medium">Worth</th>
							<th class="px-3 py-2 text-right font-medium">Gain</th>
							<th class="px-3 py-2 font-medium">Long-term</th>
							<th class="px-3 py-2 font-medium">Targets</th>
							<th class="px-3 py-2 font-medium">Stop-loss</th>
							<th class="px-3 py-2"></th>
						</tr>
					</thead>
					<tbody>
						{#each data.holdings as h (h.symbol)}
							{@const q = data.prices[h.symbol]}
							{@const worth = q ? q.price * h.qty : null}
							{@const gain = worth === null ? null : worth - h.invested}
							<tr class="border-b border-line/60 last:border-0">
								<td class="px-3 py-2.5"><a href="/stock/{encodeURIComponent(h.symbol)}" class="font-medium hover:text-signal">{h.symbol}</a>{#if q && q.name !== h.symbol}<span class="block max-w-[12rem] truncate text-xs text-muted">{q.name}</span>{/if}</td>
								<td class="px-3 py-2.5 text-right tabular-nums">{h.qty}</td>
								<td class="px-3 py-2.5 text-right tabular-nums">{inr(h.avg, 2)}</td>
								<td class="px-3 py-2.5 text-right tabular-nums">
									{#if typing === h.symbol}
										<form method="POST" action="?/price" use:enhance={after('price', () => (typing = ''))} class="flex justify-end gap-1">
											<input type="hidden" name="symbol" value={h.symbol} />
											<!-- svelte-ignore a11y_autofocus -->
											<input name="price" inputmode="decimal" autofocus value={q?.price ?? ''} onkeydown={(e) => e.key === 'Escape' && (typing = '')} class="w-24 rounded border border-signal bg-night px-2 py-0.5 text-right outline-none" aria-label="Price of {h.symbol}" />
											<button class="rounded bg-signal px-2 text-xs text-night" disabled={!!busy}>Save</button>
										</form>
									{:else if data.canType}
										<button onclick={() => (typing = h.symbol)} class="rounded hover:text-signal {q ? '' : 'text-soon underline'}" title="Type a price into your price sheet">{q ? inr(q.price, 2) : 'Add price'}</button>
									{:else}{q ? inr(q.price, 2) : '—'}{/if}
								</td>
								<td class="px-3 py-2.5 text-right tabular-nums {tone(q?.change ?? 0)}">{q?.prevKnown ? `${q.changePct >= 0 ? '+' : ''}${q.changePct.toFixed(2)}%` : '—'}</td>
								<td class="px-3 py-2.5 text-right tabular-nums">{inr(h.invested)}</td>
								<td class="px-3 py-2.5 text-right tabular-nums">{worth === null ? '' : inr(worth)}</td>
								<td class="px-3 py-2.5 text-right tabular-nums {tone(gain ?? 0)}">{gain === null ? '' : `${signed(gain)} (${((gain / h.invested) * 100).toFixed(1)}%)`}</td>
								<td class="px-3 py-2.5 text-xs text-muted">{h.undatedQty === h.qty ? 'No buy date' : h.longQty === h.qty ? 'All' : h.longQty ? `${h.longQty} of ${h.qty}` : 'None yet'}{#if h.nextLong}<span class="block">{h.nextLong.qty} more from {day(h.nextLong.date)}</span>{/if}</td>
								<td class="px-3 py-2.5 text-xs">{#if data.targets[h.symbol]?.length}{@const nt = nearTargets(h.symbol, q?.price ?? null)}<a href="/stock/{encodeURIComponent(h.symbol)}" class="block tabular-nums hover:text-signal">{#if nt.sell}<span class="block text-green-500">Sell {inr(nt.sell.price)}</span>{/if}{#if nt.buy}<span class="block text-blue-400">Buy {inr(nt.buy.price)}</span>{/if}{#if !nt.sell && !nt.buy}<span class="text-muted">{nt.n} reached</span>{/if}</a>{:else}<a href="/stock/{encodeURIComponent(h.symbol)}" class="text-muted hover:text-signal">Add</a>{/if}</td>
								<td class="px-3 py-2.5 text-xs">{#if data.stops[h.symbol]}{@const st = data.stops[h.symbol]}<a href="/stock/{encodeURIComponent(h.symbol)}" class="tabular-nums {st.armed ? 'text-muted' : 'font-medium text-red-500'}">{st.level ? inr(st.level, 2) : '—'}{st.armed ? '' : ' · hit'}</a>{:else}<a href="/stock/{encodeURIComponent(h.symbol)}" class="text-muted hover:text-signal">Set</a>{/if}</td>
								<td class="px-3 py-2.5 text-right"><button onclick={() => startSell(h.symbol)} class="rounded-lg border border-line px-2.5 py-1 text-xs hover:border-signal">Sell</button></td>
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
			{#if atRisk.n}<p class="mt-2 text-xs text-muted">If {atRisk.n === 1 ? 'your stop-loss' : `all ${atRisk.n} stop-losses`} were hit from here, you'd be {inr(atRisk.sum)} down on today's value. {data.holdings.length - atRisk.n} {data.holdings.length - atRisk.n === 1 ? 'stock has' : 'stocks have'} none set.</p>{/if}
			{#if data.unpriced.length}<p class="mt-2 text-sm text-soon">No price for {data.unpriced.join(', ')}. Add {data.unpriced.length === 1 ? 'it' : 'them'} to your price sheet, or <a href="/settings" class="underline">match the names in Settings</a>.</p>{/if}
		{/if}
	{:else if data.tab === 'sell'}
		<section class="grid gap-5 lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]">
			<form method="POST" action="?/preview" use:enhance={after('preview', (r) => (preview = (r.preview as Preview) ?? null))} class="space-y-3 rounded-xl border border-line bg-panel p-5 text-sm">
				<h2 class="font-semibold">Sell shares</h2>
				<p class="text-muted">The oldest shares go first (FIFO), as your broker and the tax rules do it. Check the preview, then confirm: the sale is written into your list as a new row.</p>
				<label class="block text-muted">Stock
					<select name="symbol" bind:value={sSym} class={input} onchange={() => startSell(sSym)} required>
						<option value="" disabled>Pick a stock</option>
						{#each data.holdings as h (h.symbol)}<option value={h.symbol}>{h.symbol} · {h.qty} held</option>{/each}
					</select>
				</label>
				<div class="grid grid-cols-2 gap-3">
					<label class="text-muted">Quantity<input name="qty" bind:value={sQty} inputmode="decimal" class={input} required /></label>
					<label class="text-muted">Price per share (₹)<input name="price" bind:value={sPrice} inputmode="decimal" class={input} required /></label>
					<label class="text-muted">Date<input name="date" type="date" bind:value={sDate} class={input} required /></label>
					<label class="text-muted">Charges (₹)<input name="charges" bind:value={sCharges} inputmode="decimal" class={input} /></label>
				</div>
				<p class="text-xs text-muted">Charges: brokerage and exchange fees you can deduct. Securities transaction tax (STT) can't be deducted.</p>
				<div class="flex justify-end gap-2">
					<button class="rounded-lg bg-line px-4 py-2 hover:text-signal" disabled={!!busy}>{busy === 'preview' ? 'Working…' : 'Preview'}</button>
					{#if preview && !preview.problem}<button formaction="?/sell" class="rounded-lg bg-signal px-4 py-2 font-medium text-night" disabled={!!busy}>Confirm sale</button>{/if}
				</div>
			</form>
			<div class="text-sm">
				{#if preview}
					{#if preview.problem}<p class="mb-3 rounded-lg border border-warn/40 p-3 text-warn">{preview.problem}</p>{/if}
					<div class="rounded-xl border border-line bg-panel p-5">
						<p class="text-xs text-muted">Gain on this sale</p>
						<p class="text-2xl font-semibold tabular-nums {tone(preview.gain)}">{signed(preview.gain)}</p>
						<p class="mt-1 text-muted">Tax for FY {preview.fy} goes {preview.taxChange >= 0 ? 'up' : 'down'} by about <span class="text-ink tabular-nums">{inr(Math.abs(preview.taxChange))}</span> (with cess, after set-off and the long-term exemption).</p>
						<table class="mt-4 w-full text-sm">
							<thead class="text-left text-xs text-muted"><tr><th class="py-1 font-medium">Bought</th><th class="py-1 text-right font-medium">Qty</th><th class="py-1 text-right font-medium">At</th><th class="py-1 text-right font-medium">Gain</th><th class="py-1 pl-3 font-medium">Type</th></tr></thead>
							<tbody>
								{#each preview.rows as r, i (i)}
									<tr class="border-t border-line/60"><td class="py-1.5">{day(r.buyDate)}</td><td class="py-1.5 text-right tabular-nums">{r.qty}</td><td class="py-1.5 text-right tabular-nums">{inr(r.buyPrice, 2)}</td><td class="py-1.5 text-right tabular-nums {tone(r.gain)}">{signed(r.gain)}</td><td class="py-1.5 pl-3">{r.term === 'long' ? 'Long-term' : r.term === 'short' ? 'Short-term' : r.term === 'unknown' ? 'No buy date' : 'Intraday'}</td></tr>
								{/each}
							</tbody>
						</table>
					</div>
				{:else if sellHolding}
					<div class="rounded-xl border border-line bg-panel p-5">
						<p class="mb-2 font-medium">{sellHolding.symbol}: your lots, oldest first</p>
						<ul class="space-y-1 text-muted">
							{#each sellHolding.lots as l, i (i)}<li class="tabular-nums">{day(l.date)} · {l.qty} at {inr(l.price, 2)}</li>{/each}
						</ul>
					</div>
				{/if}
			</div>
		</section>
	{:else if data.tab === 'trades'}
		<section class="grid gap-5 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
			<form method="POST" action="?/buy" use:enhance={after('buy')} class="space-y-3 self-start rounded-xl border border-line bg-panel p-5 text-sm">
				<h2 class="font-semibold">Add a buy</h2>
				<label class="block text-muted">Stock symbol<input name="symbol" required placeholder="RELIANCE" autocapitalize="characters" class={input} /></label>
				<div class="grid grid-cols-2 gap-3">
					<label class="text-muted">Quantity<input name="qty" inputmode="decimal" required class={input} /></label>
					<label class="text-muted">Price (₹)<input name="price" inputmode="decimal" required class={input} /></label>
					<label class="text-muted">Date<input name="date" type="date" value={data.today} required class={input} /></label>
					<label class="text-muted">Charges (₹)<input name="charges" inputmode="decimal" value="0" class={input} /></label>
				</div>
				<div class="flex justify-end"><button class="rounded-lg bg-signal px-4 py-2 font-medium text-night" disabled={!!busy}>Add</button></div>
				<p class="text-xs text-muted">It is written into your list as a new row. To sell, use Sell, so the oldest shares go first.</p>
			</form>
			<div>
				<input bind:value={tradeFilter} placeholder="Filter by stock" class="{input} mb-3 max-w-xs" aria-label="Filter trades" />
				<div class="overflow-x-auto rounded-xl border border-line bg-panel">
					<table class="w-full min-w-[34rem] text-sm">
						<thead class="text-left text-xs text-muted"><tr class="border-b border-line"><th class="px-3 py-2 font-medium">Date</th><th class="px-3 py-2 font-medium">Stock</th><th class="px-3 py-2 font-medium">Side</th><th class="px-3 py-2 text-right font-medium">Qty</th><th class="px-3 py-2 text-right font-medium">Price</th><th class="px-3 py-2 text-right font-medium">Charges</th><th></th></tr></thead>
						<tbody>
							{#each shownTrades as t (t.id)}
								<tr class="border-b border-line/60 last:border-0">
									<td class="px-3 py-2 tabular-nums">{day(t.date)}</td>
									<td class="px-3 py-2 font-medium">{t.symbol}</td>
									<td class="px-3 py-2 {t.side === 'buy' ? 'text-green-500' : 'text-red-500'}">{t.side === 'buy' ? 'Buy' : 'Sell'}</td>
									<td class="px-3 py-2 text-right tabular-nums">{t.qty}</td>
									<td class="px-3 py-2 text-right tabular-nums">{inr(t.price, 2)}</td>
									<td class="px-3 py-2 text-right tabular-nums">{t.charges ? inr(t.charges, 2) : ''}</td>
									<td class="px-3 py-2 text-right">
										<form method="POST" action="?/remove" use:enhance={after('remove')} onsubmit={(e) => !confirm(`Remove this ${t.side} of ${t.qty} ${t.symbol}? It goes from your list too.`) && e.preventDefault()}>
											<input type="hidden" name="id" value={t.id} /><button class="text-xs text-muted hover:text-warn">Remove</button>
										</form>
									</td>
								</tr>
							{:else}
								<tr><td colspan="7" class="p-6 text-center text-muted">No trades yet.</td></tr>
							{/each}
						</tbody>
					</table>
				</div>
			</div>
		</section>
	{:else if data.tab === 'tax'}
		<section class="space-y-5 text-sm">
			<p class="max-w-3xl text-muted">Worked out by Indian rules for a resident with listed shares on which STT was paid. Held 12 months or less: 20%. Longer: 12.5% above ₹1.25 lakh a year. Lower rates apply to sales before 23 July 2024. Then 4% cess. Unused losses carry into later years by themselves. It's an estimate, not tax advice: check it against your broker's tax report, or with a CA, before you file.</p>
			{#if data.harvest && (data.harvest.gains.length || data.harvest.losses.length)}
				{@const x = data.harvest}
				<details class="rounded-xl border border-line bg-panel p-5">
					<summary class="cursor-pointer font-semibold">Before 31 March: what you hold and this year's tax</summary>
					<div class="mt-3 grid gap-6 md:grid-cols-2">
						<div><p class="mb-2 text-muted">{inr(x.left)} of this year's tax-free long-term gains is still unused. It doesn't carry over. Long-term gains you hold now:</p>
							<ul>{#each x.gains.slice(0, 10) as g (g.symbol)}<li class="flex justify-between border-t border-line/60 py-1"><span>{g.symbol} <span class="text-muted">({g.qty} shares)</span></span><span class="tabular-nums">{inr(g.gain)}</span></li>{:else}<li class="text-muted">None</li>{/each}</ul></div>
						<div><p class="mb-2 text-muted">{x.taxedGains ? `You have ${inr(x.taxedGains)} of taxable gains this year. A loss you book reduces them.` : 'You have no taxable gains this year. A loss you book would carry forward for 8 years.'} Losses you hold now:</p>
							<ul>{#each x.losses.slice(0, 10) as l (l.symbol + l.term)}<li class="flex justify-between border-t border-line/60 py-1"><span>{l.symbol} <span class="text-muted">({l.qty} shares, {l.term}-term)</span></span><span class="tabular-nums">{inr(l.loss)}</span></li>{:else}<li class="text-muted">None</li>{/each}</ul></div>
					</div>
					<p class="mt-3 text-xs text-muted">These are facts about your holdings, not a suggestion to sell. A sale takes the oldest shares first and has its own charges.</p>
				</details>
			{/if}
			{#each data.years as y (y.fy)}
				{@const rows = data.realized.filter((r) => r.fy === y.fy)}
				<div class="rounded-xl border border-line bg-panel p-5">
					<div class="mb-4 flex flex-wrap items-baseline justify-between gap-2">
						<h2 class="text-lg font-semibold">FY {y.fy}{y.fy === data.fy ? ' so far' : ''}</h2>
						<p class="text-2xl font-semibold tabular-nums">{inr(y.total)} <span class="text-sm font-normal text-muted">tax on your shares</span></p>
					</div>
					<div class="grid gap-6 xl:grid-cols-2">
						<table class="w-full self-start">
							<tbody>
								{#each [['Sold for (after charges)', inr(y.saleValue), true], ['What those shares cost', inr(y.cost), true], ['Short-term gains, less losses', signed(y.shortGain), true], ['Long-term gains, less losses', signed(y.longGain), true], ['Short-term loss used on long-term gains', `−${inr(y.shortLossUsedOnLong)}`, y.shortLossUsedOnLong], ['Earlier years’ losses used', `−${inr(y.broughtShort + y.broughtLong)}`, y.broughtShort + y.broughtLong], ['Tax-free long-term gains used', `−${inr(y.exemptionUsed)}`, y.exemptionUsed], ['Unused basic exemption', `−${inr(y.basicUsed)}`, y.basicUsed]] as [label, value, show] (label)}{#if show}<tr class="border-b border-line/60"><td class="py-1.5 text-muted">{label}</td><td class="py-1.5 text-right tabular-nums">{value}</td></tr>{/if}{/each}
								{#each y.byRate as b (b.label)}<tr class="border-b border-line/60"><td class="py-1.5">{b.label}: {inr(b.amount)} at {b.rate * 100}%</td><td class="py-1.5 text-right tabular-nums">{inr(b.tax)}</td></tr>{:else}<tr class="border-b border-line/60"><td class="py-1.5" colspan="2">Nothing taxable</td></tr>{/each}
								{#if y.surcharge}<tr class="border-b border-line/60"><td class="py-1.5">Surcharge at {(data.surcharge * 100).toFixed(0)}%</td><td class="py-1.5 text-right tabular-nums">{inr(y.surcharge)}</td></tr>{/if}
								{#if y.cess}<tr class="border-b border-line/60"><td class="py-1.5">Health and education cess at 4%</td><td class="py-1.5 text-right tabular-nums">{inr(y.cess)}</td></tr>{/if}
								<tr class="font-semibold"><td class="py-2">Tax on your shares</td><td class="py-2 text-right tabular-nums">{inr(y.total)}</td></tr>
							</tbody>
						</table>
						<div class="space-y-4">
							{#key `${y.input.otherIncome}${y.input.regime}`}
								<form method="POST" action="?/taxInput" use:enhance={after('tax')} class="rounded-lg border border-line p-4">
									<input type="hidden" name="fy" value={y.fy} />
									<p class="mb-2 font-medium">Your other income this year</p>
									<p class="mb-3 text-muted">If it's under the basic limit ({inr(y.limits.new)} in the new regime, {inr(y.limits.old)} in the old), the unused part reduces this tax. Leave it empty to skip that.</p>
									<div class="flex flex-wrap items-end gap-2">
										<label class="min-w-36 flex-1 text-xs text-muted">Salary, stipend, savings interest (₹)<input name="otherIncome" inputmode="decimal" value={y.input.otherIncome ?? ''} placeholder="Not given" class={input} /></label>
										<label class="text-xs text-muted">Regime<select name="regime" class={input}><option value="new" selected={y.input.regime === 'new'}>New</option><option value="old" selected={y.input.regime === 'old'}>Old</option></select></label>
										<button class="rounded-lg bg-line px-3 py-2 hover:text-signal" disabled={!!busy}>Work out</button>
									</div>
									{#if y.fdInterest}<p class="mt-2 text-xs text-muted">Don't include deposit interest: {inr(y.fdInterest)} from Fixed deposits is added for you. That interest is itself taxed at your slab rate, which isn't in the figure on this page.</p>{/if}
								</form>
							{/key}
							{#if y.byPeriod.some((p) => p.short || p.long)}
								<table class="w-full">
									<caption class="mb-1 text-left text-muted">When the gains arose (the return asks for this)</caption>
									<thead class="text-left text-xs text-muted"><tr><th class="py-1 font-medium">Period</th><th class="py-1 text-right font-medium">Short-term</th><th class="py-1 text-right font-medium">Long-term</th></tr></thead>
									<tbody>{#each y.byPeriod as p (p.label)}<tr class="border-t border-line/60"><td class="py-1">{p.label}</td><td class="py-1 text-right tabular-nums">{p.short ? signed(p.short) : '—'}</td><td class="py-1 text-right tabular-nums">{p.long ? signed(p.long) : '—'}</td></tr>{/each}</tbody>
								</table>
							{/if}
						</div>
					</div>
					{#if y.total >= 10_000 && y.fy === data.fy}<p class="mt-3 text-soon">This is over ₹10,000, so advance tax applies unless your TDS covers it. The dates are in <a href="/dates" class="underline">Important dates</a>.</p>{/if}
					{#if y.intraday}<p class="mt-3 text-muted">Same-day trades: {signed(y.intraday)}. This counts as business income at your slab rate, isn't in the figure above, and means filing ITR-3 instead of ITR-2.</p>{/if}
					{#if y.unknown}<p class="mt-3 text-soon">Left out: {signed(y.unknown)} on shares with no buy date in your list. Fill in the dates to have it counted.</p>{/if}
					{#if rows.some((r) => r.buyDate && r.buyDate < '2018-02-01')}<p class="mt-3 text-soon">Some of these shares were bought before 1 February 2018. Their cost can be taken at the 31 January 2018 price, which may lower your tax. That isn't done here.</p>{/if}
					{#if y.carryShort.length || y.carryLong.length}<p class="mt-3 text-muted">Losses that carry on after this year, if you file on time: {[...y.carryShort.map((l) => `${inr(l.amount)} short-term from ${l.fy}`), ...y.carryLong.map((l) => `${inr(l.amount)} long-term from ${l.fy}`)].join(', ')}.</p>{/if}
					{#if rows.length}
						<details class="mt-4">
							<summary class="cursor-pointer text-muted hover:text-ink">Every sale this year ({rows.length})</summary>
							<div class="overflow-x-auto"><table class="mt-2 w-full min-w-[40rem]">
								<thead class="text-left text-xs text-muted"><tr><th class="py-1 font-medium">Stock</th><th class="py-1 font-medium">Bought</th><th class="py-1 font-medium">Sold</th><th class="py-1 text-right font-medium">Qty</th><th class="py-1 text-right font-medium">Cost</th><th class="py-1 text-right font-medium">Sold for</th><th class="py-1 text-right font-medium">Gain</th><th class="py-1 pl-3 font-medium">Type</th></tr></thead>
								<tbody>{#each rows as r, i (i)}<tr class="border-t border-line/60"><td class="py-1.5 font-medium">{r.symbol}</td><td class="py-1.5">{day(r.buyDate)}</td><td class="py-1.5">{day(r.sellDate)}</td><td class="py-1.5 text-right tabular-nums">{r.qty}</td><td class="py-1.5 text-right tabular-nums">{inr(r.cost)}</td><td class="py-1.5 text-right tabular-nums">{inr(r.proceeds)}</td><td class="py-1.5 text-right tabular-nums {tone(r.gain)}">{signed(r.gain)}</td><td class="py-1.5 pl-3">{{ long: 'Long-term', short: 'Short-term', unknown: 'No buy date', intraday: 'Same day' }[r.term]}</td></tr>{/each}</tbody>
							</table></div>
						</details>
						<p class="mt-3"><a href="/api/tax?fy={y.fy}" download class="text-signal underline">Download these sales for your return (CSV, opens in Excel)</a></p>
					{/if}
				</div>
			{:else}
				<p class="rounded-xl border border-dashed border-line p-6 text-center text-muted">No sales yet, so there is no tax on your shares.</p>
			{/each}
			{#if checks?.dividends.length}
				{@const years = [...new Set(checks.dividends.map((d) => d.fy))]}
				<div class="rounded-xl border border-line bg-panel p-5">
					<h2 class="font-semibold">Dividends you should have received</h2>
					<p class="mb-3 text-muted">Worked out from the shares you held before each ex-date. They're taxed at your slab rate, apart from the figures above. Check them against your bank or Form 26AS.</p>
					{#each years as fy, i (fy)}
						{@const list = checks.dividends.filter((d) => d.fy === fy)}
						<details open={i === 0} class="border-t border-line/60 py-2"><summary class="flex cursor-pointer justify-between"><span>FY {fy}</span><span class="font-medium tabular-nums">{inr(list.reduce((s, d) => s + d.amount, 0))}</span></summary>
							<table class="mt-1 w-full text-muted"><tbody>{#each list as d (d.symbol + d.d)}<tr><td class="py-0.5">{day(d.d)}</td><td>{d.symbol}</td><td class="text-right tabular-nums">{d.qty} × {inr(d.perShare, 2)}</td><td class="text-right tabular-nums">{inr(d.amount)}</td></tr>{/each}</tbody></table>
						</details>
					{/each}
					{#if checks.failed.length}<p class="mt-2 text-xs text-soon">Not checked, because their history wasn't found online: {checks.failed.join(', ')}.</p>{/if}
				</div>
			{/if}
			<p class="text-xs text-muted">Not covered: bonus issues and splits, F&O and mutual funds. Rules checked in December 2026.</p>
		</section>
	{:else if data.tab === 'movers' && data.movers}
		<section class="text-sm">
			<p class="mb-3 text-muted">Out of the {data.movers.total} stocks in your price sheet.</p>
			{#if !data.movers.known}<p class="rounded-xl border border-dashed border-line p-6 text-center text-muted">Today's moves need a previous close. Add a "Previous close" or "Change %" column to your price sheet, or wait: the app remembers today's prices and compares with them from the next trading day.</p>{/if}
			{#each moverSections as [title, list] (title)}
				{#if list.length}
					<h2 class="mt-5 mb-2 font-semibold">{title}</h2>
					<div class="grid gap-3 md:grid-cols-2 2xl:grid-cols-3">
						{#each list as m (m.symbol)}
							<article class="rounded-xl border border-line bg-panel p-4">
								<div class="flex items-baseline gap-2">
									<a href="/stock/{encodeURIComponent(m.symbol)}" class="font-semibold hover:text-signal">{m.symbol}</a>
									<span class="min-w-0 flex-1 truncate text-xs text-muted">{m.name === m.symbol ? '' : m.name}</span>
									<span class="font-semibold tabular-nums {tone(m.change)}">{m.changePct >= 0 ? '+' : ''}{m.changePct.toFixed(2)}%</span>
								</div>
								<ul class="mt-2 list-disc space-y-0.5 pl-5 text-muted">{#each m.notes as n (n)}<li>{n}</li>{/each}</ul>
							</article>
						{/each}
					</div>
				{/if}
			{/each}
			{#if data.sheet.length}
				<div class="mt-6 mb-2 flex flex-wrap items-center gap-3"><h2 class="mr-auto font-semibold">Everything in your price sheet</h2><input bind:value={find} placeholder="Find a stock" aria-label="Find a stock" class="{input} max-w-52" /></div>
				<div class="max-h-[36rem] overflow-auto rounded-xl border border-line bg-panel">
					<table class="w-full min-w-[38rem]">
						<thead class="sticky top-0 bg-panel text-xs text-muted"><tr class="border-b border-line">{#each [['symbol', 'Stock'], ['price', 'Price'], ['changePct', 'Today'], ['volume', 'Volume'], ['fromHigh', 'From 52-week high']] as const as [by, label], i (by)}<th class="px-3 py-2 font-medium {i ? 'text-right' : 'text-left'}" aria-sort={sort.by === by ? (sort.down ? 'descending' : 'ascending') : 'none'}><button onclick={() => (sort = { by, down: sort.by === by ? !sort.down : by !== 'symbol' })} class="hover:text-ink">{label}{sort.by === by ? (sort.down ? ' ↓' : ' ↑') : ''}</button></th>{/each}</tr></thead>
						<tbody>{#each sheet.slice(0, 600) as q (q.symbol)}<tr class="border-b border-line/60 last:border-0"><td class="px-3 py-1.5"><a href="/stock/{encodeURIComponent(q.symbol)}" class="font-medium hover:text-signal">{q.symbol}</a> <span class="text-xs text-muted">{q.name === q.symbol ? '' : q.name}</span></td><td class="px-3 py-1.5 text-right tabular-nums">{inr(q.price, 2)}</td><td class="px-3 py-1.5 text-right tabular-nums {tone(q.change)}">{q.prevKnown ? `${q.changePct >= 0 ? '+' : ''}${q.changePct.toFixed(2)}%` : '—'}</td><td class="px-3 py-1.5 text-right tabular-nums">{q.volume?.toLocaleString('en-IN') ?? '—'}</td><td class="px-3 py-1.5 text-right tabular-nums">{fromHigh(q) === null ? '—' : `${fromHigh(q)!.toFixed(1)}%`}</td></tr>{:else}<tr><td colspan="5" class="p-6 text-center text-muted">Nothing matches.</td></tr>{/each}</tbody>
					</table>
				</div>
			{/if}
		</section>
	{/if}
</main>
