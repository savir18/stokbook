<script lang="ts">
	// The first page: what your shares are worth, how the day went, and every stock you hold.
	import { enhance, type SubmitFunction } from '$app/forms';
	import type { PageData } from '../../routes/$types';
	import Figures from './Figures.svelte';
	import ListenButton from './ListenButton.svelte';
	import { day, inr, pct, signed, stockPage, tone } from '../money.ts';
	import { dayLines, portfolioDay } from '../stocks.ts';

	let { data, busy, after, onsell }: { data: PageData; busy: string; after: (what: string, then?: () => void) => SubmitFunction; onsell: (sym: string) => void } = $props();

	const priceDay = $derived(data.status?.at ? new Date(data.status.at + 19_800_000).toISOString().slice(0, 10) : '');
	const when = $derived(priceDay !== data.today ? ('at the last close' as const) : data.status?.open ? ('so far today' as const) : ('today' as const));
	const summary = $derived.by(() => {
		const d = portfolioDay(data.holdings, data.prices);
		return d.rows.length ? { d, lines: dayLines(d, when) } : null;
	});
	const rows = $derived(
		data.holdings.map((h) => {
			const q = data.prices[h.symbol];
			const worth = q ? q.price * h.qty : null;
			return { h, q, worth, gain: worth === null ? null : worth - h.invested, gainPct: worth === null || !h.invested ? null : (worth / h.invested - 1) * 100, move: q?.prevKnown ? q.changePct : null };
		})
	);
	const totals = $derived.by(() => {
		const priced = rows.filter((r) => r.worth !== null);
		const sum = (f: (r: (typeof rows)[number]) => number) => priced.reduce((s, r) => s + f(r), 0);
		const cost = sum((r) => r.h.invested);
		const worth = sum((r) => r.worth!);
		return { invested: rows.reduce((s, r) => s + r.h.invested, 0), cost, worth, gain: worth - cost, day: sum((r) => (r.q?.change ?? 0) * r.h.qty), priced: priced.length, bookedYear: data.realized.filter((r) => r.fy === data.fy).reduce((s, r) => s + r.gain, 0), bookedAll: data.realized.reduce((s, r) => s + r.gain, 0) };
	});
	const dayPct = $derived(totals.worth - totals.day > 0 ? (totals.day / (totals.worth - totals.day)) * 100 : 0);

	type By = 'symbol' | 'move' | 'worth' | 'gain';
	let sort = $state<{ by: By; down: boolean }>({ by: 'worth', down: true });
	const shown = $derived(
		[...rows].sort((a, b) => {
			if (sort.by === 'symbol') return a.h.symbol.localeCompare(b.h.symbol) * (sort.down ? -1 : 1);
			const [x, y] = [a[sort.by], b[sort.by]];
			return x === null || y === null ? (x === y ? 0 : x === null ? 1 : -1) : (x - y) * (sort.down ? -1 : 1);
		})
	);
	const by = (b: By) => (sort = { by: b, down: sort.by === b ? !sort.down : b !== 'symbol' });
	let typing = $state(''); // the holding whose price is being typed

	const hits = $derived([
		...Object.entries(data.stops).filter(([, s]) => s.firedAt?.slice(0, 10) === data.today).map(([sym, s]) => ({ sym, text: `hit its stop-loss at ${inr(s.firedPrice ?? 0, 2)}`, cls: 'text-red-500' })),
		...Object.entries(data.targets).flatMap(([sym, ts]) => ts.filter((t) => t.firedAt?.slice(0, 10) === data.today).map((t) => ({ sym, text: `reached your ${t.side === 'sell' ? 'sell' : 'buy'} target of ${inr(t.price, 2)}`, cls: t.side === 'sell' ? 'text-green-500' : 'text-blue-400' })))
	]);
	/** The nearest waiting sell target above and buy target below the price. */
	const near = (sym: string, now: number | null) => {
		const ts = (data.targets[sym] ?? []).filter((t) => t.armed);
		return {
			sell: ts.filter((t) => t.side === 'sell' && (now === null || t.price >= now)).sort((a, b) => a.price - b.price)[0],
			buy: ts.filter((t) => t.side === 'buy' && (now === null || t.price <= now)).sort((a, b) => b.price - a.price)[0],
			any: !!data.targets[sym]?.length
		};
	};
	/** What you would lose from here if every stop-loss were hit and you sold at its level. */
	const atRisk = $derived.by(() => {
		const on = rows.flatMap(({ h, q }) => {
			const level = data.stops[h.symbol]?.armed ? data.stops[h.symbol].level : null;
			return level && q && level < q.price ? [(q.price - level) * h.qty] : [];
		});
		return { n: on.length, sum: on.reduce((a, b) => a + b, 0) };
	});
</script>

{#snippet head(b: By, label: string, right = true)}
	<th class="px-3 py-2 font-medium {right ? 'text-right' : 'text-left'}" aria-sort={sort.by === b ? (sort.down ? 'descending' : 'ascending') : 'none'}><button onclick={() => by(b)} class="hover:text-ink {sort.by === b ? 'text-ink' : ''}">{label}{sort.by === b ? (sort.down ? ' ↓' : ' ↑') : ''}</button></th>
{/snippet}

<section class="mb-6 grid items-end gap-x-10 gap-y-4 grid-cols-[minmax(0,1fr)] lg:grid-cols-[auto_minmax(0,1fr)]" aria-label="Totals">
	<div>
		<p class="text-sm text-muted">Worth now</p>
		<p class="font-serif text-5xl leading-tight font-semibold tracking-tight tabular-nums">{totals.priced ? inr(totals.worth) : '—'}</p>
		<p class="mt-1 text-sm">{#if summary?.d.moves}<span class="tabular-nums {tone(totals.day)}">{signed(totals.day)} ({pct(dayPct)})</span> {when}{:else}<span class="text-muted">Today's move needs a previous close</span>{/if}</p>
	</div>
	<Figures
		label="More totals"
		items={[
			{ name: 'Invested', value: inr(totals.invested), hint: 'With charges' },
			{ name: 'Unrealised', value: totals.priced ? signed(totals.gain) : '—', tone: tone(totals.gain), hint: totals.priced ? `${pct((totals.gain / (totals.cost || 1)) * 100)}${totals.priced < rows.length ? `, ${rows.length - totals.priced} without a price left out` : ''}` : '' },
			{ name: `Booked FY ${data.fy}`, value: signed(totals.bookedYear), tone: tone(totals.bookedYear), hint: `All time ${signed(totals.bookedAll)}` },
			{ name: `Tax FY ${data.fy}`, value: inr(data.thisYear?.total ?? 0), hint: 'Estimate, with cess' },
			...(data.deposits ? [{ name: 'With deposits', value: inr(totals.worth + data.deposits), hint: `${inr(data.deposits)} in fixed deposits` }] : [])
		]}
	/>
</section>

{#if !rows.length}
	<div class="rounded-xl border border-dashed border-line p-8 text-center text-sm text-muted">
		<p class="mb-2 font-serif text-lg text-ink">No stocks yet</p>
		<p>Add rows to {data.status?.listName}, <a href="/?tab=trades" class="text-signal underline">add a buy</a> here, or <a href="/import" class="text-signal underline">bring in your broker's trade history</a>.</p>
	</div>
{:else}
	<section class="mb-5 flex flex-wrap items-start gap-x-6 gap-y-2 text-sm" aria-label="Today">
		<div class="min-w-0 flex-1 basis-96">
			{#if summary}
				{@const d = summary.d}
				{#if d.moves}
					<p>{d.up} up, {d.down} down{d.rows.length - d.up - d.down ? `, ${d.rows.length - d.up - d.down} flat` : ''}.{#if d.best}{' '}Best <a href={stockPage(d.best.symbol)} class="font-medium hover:text-signal">{d.best.symbol}</a> <span class="tabular-nums {tone(d.best.changePct)}">{pct(d.best.changePct)}</span>.{/if}{#if d.worst}{' '}Worst <a href={stockPage(d.worst.symbol)} class="font-medium hover:text-signal">{d.worst.symbol}</a> <span class="tabular-nums {tone(d.worst.changePct)}">{pct(d.worst.changePct)}</span>.{/if}</p>
				{/if}
			{:else}<p class="text-muted">None of these stocks has a price yet.</p>{/if}
			{#if hits.length}<ul class="mt-1 space-y-0.5">{#each hits as h, i (i)}<li><a href={stockPage(h.sym)} class="font-medium underline">{h.sym}</a> <span class={h.cls}>{h.text}</span> today.</li>{/each}</ul>{/if}
		</div>
		<ListenButton src="/api/voice" label="Listen" title="Today's stocks" id="stocks-day" class="" />
	</section>

	<div class="sheet overflow-x-auto">
		<table class="w-full min-w-[56rem] text-sm">
			<thead class="text-xs text-muted">
				<tr class="border-b border-line">
					{@render head('symbol', 'Stock', false)}
					<th class="px-3 py-2 text-right font-medium">Quantity</th>
					<th class="px-3 py-2 text-right font-medium">Average cost</th>
					<th class="px-3 py-2 text-right font-medium">Price</th>
					{@render head('move', 'Today')}
					<th class="px-3 py-2 text-right font-medium">Invested</th>
					{@render head('worth', 'Worth')}
					{@render head('gain', 'Gain')}
					<th class="px-3 py-2 text-left font-medium">Long-term</th>
					<th class="px-3 py-2 text-left font-medium">Targets</th>
					<th class="px-3 py-2 text-left font-medium">Stop-loss</th>
					<th class="px-3 py-2"><span class="sr-only">Sell</span></th>
				</tr>
			</thead>
			<tbody>
				{#each shown as { h, q, worth, gain, gainPct } (h.symbol)}
					<tr class="border-b border-line/70 align-top last:border-0 hover:bg-night">
						<td class="px-3 py-2.5"><a href={stockPage(h.symbol)} class="font-semibold hover:text-signal">{h.symbol}</a><span class="block max-w-[13rem] truncate text-xs text-muted">{[q && q.name !== h.symbol ? q.name : '', data.groups[h.symbol]].filter(Boolean).join(', ')}</span></td>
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
								<button onclick={() => (typing = h.symbol)} class="rounded hover:text-signal {q ? '' : 'text-soon underline'}" title="Type a price into your price file">{q ? inr(q.price, 2) : 'Add price'}</button>
							{:else}{q ? inr(q.price, 2) : '—'}{/if}
						</td>
						<td class="px-3 py-2.5 text-right tabular-nums {tone(q?.change ?? 0)}">{q?.prevKnown ? pct(q.changePct) : '—'}</td>
						<td class="px-3 py-2.5 text-right tabular-nums">{inr(h.invested)}</td>
						<td class="px-3 py-2.5 text-right tabular-nums">{#if worth !== null}{inr(worth)}<span class="block text-xs text-muted">{((worth / totals.worth) * 100).toFixed(1)}%</span>{/if}</td>
						<td class="px-3 py-2.5 text-right tabular-nums {tone(gain ?? 0)}">{#if gain !== null}{signed(gain)}<span class="block text-xs">{gainPct === null ? '' : pct(gainPct, 1)}</span>{/if}</td>
						<td class="px-3 py-2.5 text-xs leading-5 text-muted">{h.undatedQty === h.qty ? 'No buy date' : h.longQty === h.qty ? 'All' : h.longQty ? `${h.longQty} of ${h.qty}` : 'None yet'}{#if h.nextLong}<span class="block">{h.nextLong.qty} more from {day(h.nextLong.date)}</span>{/if}</td>
						<td class="px-3 py-2.5 text-xs leading-5">{#if near(h.symbol, null).any}{@const t = near(h.symbol, q?.price ?? null)}<a href={stockPage(h.symbol)} class="tabular-nums hover:text-signal">{#if t.sell}<span class="block text-green-500">Sell {inr(t.sell.price)}</span>{/if}{#if t.buy}<span class="block text-blue-400">Buy {inr(t.buy.price)}</span>{/if}{#if !t.sell && !t.buy}<span class="text-muted">Reached</span>{/if}</a>{:else}<a href={stockPage(h.symbol)} class="text-muted hover:text-signal">Add</a>{/if}</td>
						<td class="px-3 py-2.5 text-xs leading-5">{#if data.stops[h.symbol]}{@const s = data.stops[h.symbol]}<a href={stockPage(h.symbol)} class="tabular-nums {s.armed ? 'text-muted' : 'font-medium text-red-500'}">{s.level ? inr(s.level, 2) : '—'}{s.armed ? '' : ', hit'}</a>{:else}<a href={stockPage(h.symbol)} class="text-muted hover:text-signal">Set</a>{/if}</td>
						<td class="px-3 py-2 text-right"><button onclick={() => onsell(h.symbol)} class="rounded-lg border border-line px-2.5 py-1 text-xs hover:border-signal hover:text-signal">Sell</button></td>
					</tr>
				{/each}
			</tbody>
			<tfoot><tr><td class="px-3 py-2.5">{rows.length} {rows.length === 1 ? 'stock' : 'stocks'}</td><td></td><td></td><td></td><td class="px-3 py-2.5 text-right tabular-nums {tone(totals.day)}">{summary?.d.moves ? pct(dayPct) : ''}</td><td class="px-3 py-2.5 text-right tabular-nums">{inr(totals.invested)}</td><td class="px-3 py-2.5 text-right tabular-nums">{totals.priced ? inr(totals.worth) : ''}</td><td class="px-3 py-2.5 text-right tabular-nums {tone(totals.gain)}">{totals.priced ? signed(totals.gain) : ''}</td><td colspan="4"></td></tr></tfoot>
		</table>
	</div>
	<div class="mt-3 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 text-sm text-muted">
		{#if atRisk.n}<p>If {atRisk.n === 1 ? 'your stop-loss' : `all ${atRisk.n} stop-losses`} were hit from here, you'd be {inr(atRisk.sum)} down on today's value. {rows.length - atRisk.n} {rows.length - atRisk.n === 1 ? 'stock has' : 'stocks have'} none set.</p>{/if}
		<a href="/statement" class="ml-auto text-signal hover:underline">Printable statement</a>
	</div>
	{#if data.unpriced.length}<p class="mt-2 text-sm text-soon">No price for {data.unpriced.join(', ')}. {#if data.status?.live}Open the stock and set its NSE symbol under the chart.{:else}Add {data.unpriced.length === 1 ? 'it' : 'them'} to your price file, or <a href="/settings" class="underline">match the names in Settings</a>.{/if}</p>{/if}
{/if}
