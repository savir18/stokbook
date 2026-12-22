<script lang="ts">
	// Fixed deposits: what each is worth, when it matures, adding, renewing and closing.
	import { enhance } from '$app/forms';
	import { tick } from 'svelte';
	import { estimate, type Fd } from '#lib/fd.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	type Row = (typeof data.fds)[number];
	const input = 'w-full rounded-lg border border-line bg-night px-3 py-2 text-sm outline-none focus:border-signal';
	const inr = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;
	const day = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
	const open = $derived(data.fds.filter((f) => f.status === 'open'));
	const past = $derived(data.fds.filter((f) => f.status !== 'open').reverse());
	const sum = (k: 'amount' | 'now' | 'gets' | 'thisYear') => open.reduce((s, f) => s + f[k], 0);
	const left = (n: number) => (n < 0 ? `Matured ${-n} ${n === -1 ? 'day' : 'days'} ago` : n === 0 ? 'Matures today' : n < 60 ? `${n} ${n === 1 ? 'day' : 'days'} left` : `${Math.round(n / 30.4)} months left`);

	const blank = () => ({ id: '', bank: '', label: '', amount: '', rate: '', start: data.today, maturity: '', years: '', months: '', days: '', payout: 'maturity', matures: '', remind: '15', note: '' });
	let mode = $state<'add' | 'edit' | 'renew' | null>(null);
	let f = $state(blank());
	let box = $state<HTMLElement | null>(null);
	async function show(m: 'add' | 'edit' | 'renew', r?: Row) {
		mode = m;
		f = blank();
		if (r) {
			f = { ...f, id: r.id, bank: r.bank, label: r.label, payout: r.payout, remind: String(r.remind), rate: String(r.rate), note: r.note };
			if (m === 'edit') f = { ...f, amount: String(r.amount), start: r.start, maturity: r.maturity, matures: r.matures ? String(r.matures) : '' };
			else f = { ...f, amount: String(r.gets), start: r.maturity, days: String(r.length), note: '' }; // everything rolls over for the same time
		}
		await tick();
		box?.scrollIntoView({ block: 'nearest' });
		box?.querySelector<HTMLInputElement>('input:not([type=hidden])')?.focus();
	}
	// what it comes to, as you type
	const preview = $derived.by(() => {
		const amount = Number(f.amount.replace(/[₹,\s]/g, ''));
		const rate = Number(f.rate);
		if (!amount || !rate || !f.start) return null;
		let end = f.maturity;
		if (!end) {
			const [y, m, d] = f.start.split('-').map(Number);
			const months = Number(f.years || 0) * 12 + Number(f.months || 0);
			if (!months && !Number(f.days || 0)) return null;
			const last = new Date(Date.UTC(y, m - 1 + months + 1, 0)).getUTCDate();
			end = new Date(Date.UTC(y, m - 1 + months, Math.min(d, last) + Number(f.days || 0))).toISOString().slice(0, 10);
		}
		if (end <= f.start) return null;
		return { end, gets: estimate({ amount, rate, start: f.start, maturity: end, payout: f.payout } as Fd) };
	});
	let closing = $state('');
	const keep = () => async ({ update }: { update: (o?: { reset?: boolean }) => Promise<void> }) => update({ reset: false });
</script>

<svelte:head><title>Fixed deposits · Stokbook</title></svelte:head>

<main class="app-wide mx-auto max-w-6xl px-4 pt-3 pb-10 sm:px-6">
	<header class="mb-4 flex items-center gap-3">
		<h1 class="mr-auto text-3xl font-semibold tracking-tight">Fixed deposits</h1>
		<button onclick={() => show('add')} class="rounded-lg bg-signal px-4 py-2 text-sm font-medium text-night">Add a deposit</button>
	</header>
	{#if form?.message}<p class="mb-4 rounded-lg border px-3 py-2 text-sm {form.ok ? 'border-signal/40 text-signal' : 'border-warn/40 text-warn'}" role="status">{form.message}</p>{/if}

	{#if open.length}
		<section class="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4" aria-label="Totals">
			{#each [['Deposited', inr(sum('amount')), `${open.length} open`], ['Worth today', inr(sum('now')), 'With interest so far'], ['At maturity', inr(sum('gets')), 'All of them together'], [`Interest in FY ${data.fy}`, inr(data.fds.reduce((s, x) => s + x.thisYear, 0)), 'Taxed at your slab rate']] as [label, value, hint] (label)}
				<div class="rounded-xl border border-line bg-panel p-3.5"><p class="text-xs text-muted">{label}</p><p class="mt-0.5 text-xl font-semibold tabular-nums">{value}</p><p class="mt-0.5 text-[0.7rem] text-muted">{hint}</p></div>
			{/each}
		</section>
	{/if}

	{#if mode}
		<section bind:this={box} class="mb-5 rounded-xl border border-signal/50 bg-panel p-5 text-sm" aria-labelledby="fd-h">
			<h2 id="fd-h" class="mb-1 font-semibold">{mode === 'add' ? 'New deposit' : mode === 'edit' ? 'Change this deposit' : `Renew ${f.bank}${f.label ? ` (${f.label})` : ''}`}</h2>
			{#if mode === 'renew'}<p class="mb-3 text-muted">Filled in as if the whole amount rolls over for the same length. Change what the new receipt says.</p>{/if}
			<form method="POST" action="?/save" use:enhance={() => async ({ update, result }) => { await update({ reset: false }); if (result.type === 'success') mode = null; }} class="mt-3">
				<input type="hidden" name="id" value={f.id} /><input type="hidden" name="mode" value={mode} />
				<div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
					<label class="text-muted">Bank<input name="bank" bind:value={f.bank} required maxlength="60" placeholder="e.g. SBI" class={input} /></label>
					<label class="text-muted">Nickname or last 4 digits<input name="label" bind:value={f.label} maxlength="40" class={input} /></label>
					<label class="text-muted">Amount (₹)<input name="amount" bind:value={f.amount} required inputmode="decimal" class={input} /></label>
					<label class="text-muted">Interest rate (% a year)<input name="rate" bind:value={f.rate} required inputmode="decimal" placeholder="e.g. 7.1" class={input} /></label>
					<label class="text-muted">Starts on<input name="start" type="date" bind:value={f.start} required class={input} /></label>
					<fieldset class="text-muted"><legend>Runs for</legend><div class="flex gap-1.5">{#each [['years', 'yrs'], ['months', 'mths'], ['days', 'days']] as const as [k, l] (k)}<input name={k} bind:value={f[k]} inputmode="numeric" placeholder={l} aria-label={k} disabled={!!f.maturity} class="{input} px-2 disabled:opacity-40" />{/each}</div></fieldset>
					<label class="text-muted">Or matures on<input name="maturity" type="date" bind:value={f.maturity} class={input} /></label>
					<label class="text-muted">Interest is paid<select name="payout" bind:value={f.payout} class={input}><option value="maturity">At maturity (it compounds)</option><option value="monthly">Every month</option><option value="quarterly">Every quarter</option><option value="yearly">Every year</option></select></label>
					{#if f.payout === 'maturity'}<label class="text-muted">Maturity amount on the receipt<input name="matures" bind:value={f.matures} inputmode="decimal" placeholder={preview ? `About ${inr(preview.gets)}` : 'If you know it'} class={input} /></label>{/if}
					<label class="text-muted">Remind me, days before<input name="remind" type="number" min="0" max="180" bind:value={f.remind} class={input} /></label>
					<label class="text-muted sm:col-span-2">Note<input name="note" bind:value={f.note} maxlength="200" class={input} /></label>
				</div>
				<div class="mt-4 flex flex-wrap items-center justify-end gap-2">
					{#if preview}<p class="mr-auto text-muted">Matures <span class="text-ink">{day(preview.end)}</span>, about <span class="text-ink tabular-nums">{inr(preview.gets)}</span></p>{/if}
					<button type="button" onclick={() => (mode = null)} class="rounded-lg px-3 py-2 text-muted hover:text-ink">Cancel</button>
					<button class="rounded-lg bg-signal px-4 py-2 font-medium text-night">{mode === 'renew' ? 'Renew' : 'Save'}</button>
				</div>
			</form>
		</section>
	{/if}

	{#if open.length}
		<div class="grid gap-3 md:grid-cols-2 2xl:grid-cols-3">
			{#each open as x (x.id)}
				<article class="rounded-xl border bg-panel p-4 text-sm {x.left < 0 ? 'border-warn/60' : x.left <= x.remind ? 'border-soon/60' : 'border-line'}">
					<div class="flex items-baseline gap-2"><h2 class="font-semibold">{x.bank}</h2><span class="min-w-0 flex-1 truncate text-muted">{x.label}</span><span class="tabular-nums">{x.rate}%</span></div>
					<p class="mt-2 text-xl font-semibold tabular-nums">{inr(x.amount)} <span class="text-sm font-normal text-muted">{x.payout === 'maturity' ? `→ ${inr(x.gets)}${x.matures ? '' : ' (estimate)'}` : `+ ${inr(x.interest)} interest, paid ${x.payout}`}</span></p>
					<div class="mt-3 h-1.5 overflow-hidden rounded-full bg-line" role="img" aria-label="{Math.min(100, Math.round(((x.length - x.left) / x.length) * 100))}% of its time has passed"><div class="h-full rounded-full bg-signal" style="width:{Math.max(0, Math.min(100, ((x.length - x.left) / x.length) * 100))}%"></div></div>
					<p class="mt-1.5 flex justify-between text-xs text-muted"><span>{day(x.start)}</span><span>{day(x.maturity)}</span></p>
					<p class="mt-2 {x.left < 0 ? 'font-medium text-warn' : x.left <= x.remind ? 'font-medium text-soon' : 'text-muted'}">{left(x.left)}</p>
					{#if x.note}<p class="mt-1 text-xs text-muted">{x.note}</p>{/if}
					{#if closing === x.id}
						<form method="POST" action="?/close" use:enhance={() => async ({ update }) => { await update({ reset: false }); closing = ''; }} class="mt-3 flex items-end gap-2"><input type="hidden" name="id" value={x.id} /><label class="flex-1 text-xs text-muted">Money taken out on<input name="on" type="date" value={x.left < 0 ? x.maturity : data.today} required class={input} /></label><button class="rounded-lg bg-line px-3 py-2 hover:text-signal">Close it</button><button type="button" onclick={() => (closing = '')} class="px-2 py-2 text-muted">Cancel</button></form>
					{:else}
						<div class="mt-3 flex gap-2">
							<button onclick={() => show('renew', x)} class="rounded-lg border px-3 py-1.5 {x.left <= x.remind ? 'border-signal text-signal' : 'border-line hover:border-signal'}">Renew</button>
							<button onclick={() => (closing = x.id)} class="rounded-lg border border-line px-3 py-1.5 hover:border-signal">Took the money</button>
							<button onclick={() => show('edit', x)} class="ml-auto px-2 py-1.5 text-muted hover:text-ink">Edit</button>
						</div>
					{/if}
				</article>
			{/each}
		</div>
		{#if data.banks.length}
			<section class="mt-6 max-w-3xl text-sm">
				<h2 class="mb-2 font-semibold">Interest this tax year, by bank</h2>
				<table class="w-full"><tbody>{#each data.banks as b (b.bank)}<tr class="border-t border-line/60"><td class="py-1.5">{b.bank}</td><td class="py-1.5 text-right tabular-nums">{inr(b.interest)}</td><td class="py-1.5 pl-4 text-xs {b.tds ? 'text-soon' : 'text-muted'}">{b.tds ? 'Over ₹50,000, so the bank takes 10% as TDS' : 'Under the ₹50,000 TDS limit'}</td></tr>{/each}</tbody></table>
				<p class="mt-2 text-xs text-muted">The limit counts all your deposits with that bank, including any not added here (₹1,00,000 if you're 60 or over). If you'll owe no tax for the year, Form 121 stops the deduction.</p>
			</section>
		{/if}
	{:else if !mode}
		<div class="rounded-xl border border-dashed border-line p-10 text-center text-sm text-muted"><p class="mb-2 text-ink">No deposits yet.</p><p>Add one to see what it comes to and be reminded before it matures.</p></div>
	{/if}

	{#if past.length}
		<details class="mt-6 text-sm"><summary class="cursor-pointer text-muted hover:text-ink">Past deposits ({past.length})</summary>
			<ul class="mt-2 divide-y divide-line/60 rounded-xl border border-line bg-panel">
				{#each past as x (x.id)}
					<li class="flex flex-wrap items-center gap-3 px-4 py-2.5"><span class="font-medium">{x.bank}</span><span class="text-muted">{x.label}</span><span class="tabular-nums">{inr(x.amount)} at {x.rate}%</span><span class="flex-1 text-muted">{x.status === 'renewed' ? 'Renewed' : 'Closed'} {x.doneOn ? day(x.doneOn) : ''}</span>
						{#if x.status === 'closed'}<form method="POST" action="?/reopen" use:enhance={keep}><input type="hidden" name="id" value={x.id} /><button class="text-xs text-muted hover:text-ink">Reopen</button></form>{/if}
						<form method="POST" action="?/remove" use:enhance={keep} onsubmit={(e) => !confirm(`Remove this ${x.bank} deposit for good? Its interest is no longer counted in past tax years.`) && e.preventDefault()}><input type="hidden" name="id" value={x.id} /><button class="text-xs text-muted hover:text-warn">Remove</button></form>
					</li>
				{/each}
			</ul>
		</details>
	{/if}
</main>
