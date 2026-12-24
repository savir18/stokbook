<script lang="ts">
	// Everything on paper: what you hold today, and one financial year's sales and tax. Made to be printed or saved as a PDF.
	import { goto } from '$app/navigation';
	import { day, inr, pct, signed } from '#lib/money.ts';
	import type { PageProps } from './$types';
	let { data }: PageProps = $props();
	const priced = $derived(data.rows.filter((r) => r.price !== null));
	const invested = $derived(data.rows.reduce((s, r) => s + r.invested, 0));
	const worth = $derived(priced.reduce((s, r) => s + r.price! * r.qty, 0));
	const gain = $derived(worth - priced.reduce((s, r) => s + r.invested, 0));
	const fds = $derived(data.deposits.reduce((s, d) => s + d.now, 0));
	const TYPE = { long: 'Long-term', short: 'Short-term', intraday: 'Same day', unknown: 'No buy date' };
	const th = 'px-2 py-1.5 font-medium';
	const td = 'px-2 py-1.5';
</script>

<svelte:head><title>Stokbook statement {data.today}</title></svelte:head>

<main class="app-wide mx-auto max-w-5xl px-4 pt-3 pb-10 text-sm sm:px-6">
	<div class="no-print mb-6 flex flex-wrap items-center gap-3">
		<label class="flex items-center gap-2 text-muted">Sales and tax for <select class="rounded-lg border border-line bg-night px-3 py-2" onchange={(e) => goto(`/statement?fy=${e.currentTarget.value}`)}>{#each data.list as y (y)}<option value={y} selected={y === data.fy}>FY {y}</option>{/each}</select></label>
		<button onclick={() => print()} class="rounded-lg bg-signal px-4 py-2 font-medium text-night">Print, or save as PDF</button>
	</div>
	<header class="mb-6 flex flex-wrap items-end justify-between gap-2"><h1 class="text-[2rem] leading-tight font-semibold">Statement of investments</h1><p class="text-muted">{day(data.today)}</p></header>

	<h2 class="mb-2 text-lg font-semibold">Shares held</h2>
	<div class="sheet mb-7 overflow-x-auto"><table class="w-full min-w-[36rem]">
		<thead class="text-left text-xs text-muted"><tr class="border-b border-line"><th class={th}>Stock</th><th class="{th} text-right">Quantity</th><th class="{th} text-right">Average cost</th><th class="{th} text-right">Invested</th><th class="{th} text-right">Price</th><th class="{th} text-right">Worth</th><th class="{th} text-right">Gain</th></tr></thead>
		<tbody>{#each data.rows as r (r.symbol)}<tr class="border-b border-line/70 last:border-0"><td class="{td} font-medium">{r.symbol}</td><td class="{td} text-right tabular-nums">{r.qty}</td><td class="{td} text-right tabular-nums">{inr(r.avg, 2)}</td><td class="{td} text-right tabular-nums">{inr(r.invested)}</td><td class="{td} text-right tabular-nums">{r.price === null ? '—' : inr(r.price, 2)}</td><td class="{td} text-right tabular-nums">{r.price === null ? '—' : inr(r.price * r.qty)}</td><td class="{td} text-right tabular-nums">{r.price === null ? '—' : `${signed(r.price * r.qty - r.invested)} (${pct((r.price * r.qty / r.invested - 1) * 100, 1)})`}</td></tr>{:else}<tr><td colspan="7" class="p-4 text-center text-muted">None</td></tr>{/each}</tbody>
		{#if data.rows.length}<tfoot><tr><td class={td}>Total</td><td></td><td></td><td class="{td} text-right tabular-nums">{inr(invested)}</td><td></td><td class="{td} text-right tabular-nums">{inr(worth)}</td><td class="{td} text-right tabular-nums">{signed(gain)}</td></tr></tfoot>{/if}
	</table></div>

	{#if data.deposits.length}
		<h2 class="mb-2 text-lg font-semibold">Fixed deposits</h2>
		<div class="sheet mb-7 overflow-x-auto"><table class="w-full min-w-[34rem]">
			<thead class="text-left text-xs text-muted"><tr class="border-b border-line"><th class={th}>Bank</th><th class="{th} text-right">Amount</th><th class="{th} text-right">Rate</th><th class={th}>Matures</th><th class="{th} text-right">Then</th><th class="{th} text-right">Worth today</th></tr></thead>
			<tbody>{#each data.deposits as d (d.id)}<tr class="border-b border-line/70 last:border-0"><td class="{td} font-medium">{d.bank}</td><td class="{td} text-right tabular-nums">{inr(d.amount)}</td><td class="{td} text-right tabular-nums">{d.rate}%</td><td class={td}>{day(d.maturity)}</td><td class="{td} text-right tabular-nums">{inr(d.matures)}</td><td class="{td} text-right tabular-nums">{inr(d.now)}</td></tr>{/each}</tbody>
			<tfoot><tr><td class={td}>Total</td><td colspan="4"></td><td class="{td} text-right tabular-nums">{inr(fds)}</td></tr></tfoot>
		</table></div>
		<p class="mb-7 font-serif text-lg font-semibold">Shares and deposits together: {inr(worth + fds)}</p>
	{/if}

	<h2 class="mb-2 text-lg font-semibold">Shares sold in FY {data.fy}</h2>
	{#if data.sales.length}
		<div class="sheet mb-5 overflow-x-auto"><table class="w-full min-w-[40rem]">
			<thead class="text-left text-xs text-muted"><tr class="border-b border-line"><th class={th}>Stock</th><th class={th}>Bought</th><th class={th}>Sold</th><th class="{th} text-right">Quantity</th><th class="{th} text-right">Cost</th><th class="{th} text-right">Sold for</th><th class="{th} text-right">Gain</th><th class={th}>Type</th></tr></thead>
			<tbody>{#each data.sales as r, i (i)}<tr class="border-b border-line/70 last:border-0"><td class="{td} font-medium">{r.symbol}</td><td class={td}>{day(r.buyDate)}</td><td class={td}>{day(r.sellDate)}</td><td class="{td} text-right tabular-nums">{r.qty}</td><td class="{td} text-right tabular-nums">{inr(r.cost)}</td><td class="{td} text-right tabular-nums">{inr(r.proceeds)}</td><td class="{td} text-right tabular-nums">{signed(r.gain)}</td><td class={td}>{TYPE[r.term]}</td></tr>{/each}</tbody>
			<tfoot><tr><td class={td}>Total</td><td colspan="3"></td><td class="{td} text-right tabular-nums">{inr(data.sales.reduce((s, r) => s + r.cost, 0))}</td><td class="{td} text-right tabular-nums">{inr(data.sales.reduce((s, r) => s + r.proceeds, 0))}</td><td class="{td} text-right tabular-nums">{signed(data.sales.reduce((s, r) => s + r.gain, 0))}</td><td></td></tr></tfoot>
		</table></div>
	{:else}<p class="mb-5 text-muted">None.</p>{/if}
	{#if data.year}
		<table class="mb-5 w-full max-w-md"><tbody>
			{#each [['Short-term gains, less losses', signed(data.year.shortGain)], ['Long-term gains, less losses', signed(data.year.longGain)], ['Earlier losses used', inr(data.year.broughtShort + data.year.broughtLong)], ['Tax-free long-term gains used', inr(data.year.exemptionUsed)], ...(data.interest ? [['Deposit interest this year (taxed at your slab)', inr(data.interest)]] : [])] as [k, v] (k)}<tr class="border-b border-line/70"><td class="py-1.5 text-muted">{k}</td><td class="py-1.5 text-right tabular-nums">{v}</td></tr>{/each}
			<tr class="font-semibold"><td class="py-1.5">Tax on share sales, with cess (estimate)</td><td class="py-1.5 text-right tabular-nums">{inr(data.year.total)}</td></tr>
		</tbody></table>
	{/if}
	<p class="text-xs text-muted">Made by Stokbook from your own files. An estimate for a resident with listed shares on which STT was paid, not a tax document. Check it against your broker's tax report.</p>
</main>
