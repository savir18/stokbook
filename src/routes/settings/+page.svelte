<script lang="ts">
	import { onMount } from 'svelte';
	import { enhance } from '$app/forms';
	import FileCard from '#lib/components/FileCard.svelte';
	import PriceSource from '#lib/components/PriceSource.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	const input = 'w-full rounded-lg border border-line bg-night px-3 py-2 text-sm outline-none focus:border-signal';
	const keep = () => async ({ update }: { update: (o?: { reset?: boolean }) => Promise<void> }) => update({ reset: false });
	const card = 'rounded-xl border border-line bg-panel p-5 text-sm';
	const save = 'rounded-lg bg-signal px-4 py-2 font-medium text-night';

	// the look shows on the whole app as you pick; the saved one comes back if you leave without saving
	// svelte-ignore state_referenced_locally
	let look = $state({ ...data.design });
	const apply = (d: typeof look) => Object.assign(document.documentElement.dataset, { theme: d.theme, size: d.textSize });
	$effect(() => void apply(look));
	onMount(() => () => void apply(data.design));
</script>

<svelte:head><title>Settings · Stokbook</title></svelte:head>

{#snippet pills(name: 'theme' | 'textSize', label: string, options: [string, string][])}
	<fieldset>
		<legend class="mb-1.5 text-muted">{label}</legend>
		<div class="flex flex-wrap gap-1.5">
			{#each options as [value, text] (value)}
				<label class="cursor-pointer"><input type="radio" {name} {value} checked={look[name] === value} onchange={() => (look = { ...look, [name]: value })} class="peer sr-only" /><span class="block rounded-lg bg-line px-3 py-1.5 text-muted peer-checked:bg-signal peer-checked:text-night peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-signal">{text}</span></label>
			{/each}
		</div>
	</fieldset>
{/snippet}

<main class="app-wide mx-auto max-w-6xl px-4 pt-5 pb-10 sm:px-6">
	<h1 class="mb-5 text-[2rem] leading-tight font-semibold">Settings</h1>
	{#if form?.message}<p class="mb-4 rounded-lg border px-3 py-2 text-sm {form.ok ? 'border-signal/40 text-signal' : 'border-warn/40 text-warn'}" role="status">{form.message}</p>{/if}

	<h2 class="mb-3 text-lg font-semibold">Your files</h2>
	<div class="mb-8 grid grid-cols-[minmax(0,1fr)] items-start gap-4 xl:grid-cols-2">
		<FileCard file={data.files.list} native={data.files.native} title="Your stock list" hint="The stocks you own: name, quantity and what you paid." />
		<PriceSource files={data.files} />
		{#if data.links.length && data.priceNames.length}
			<section class={card}>
				<h3 class="font-serif text-lg font-semibold">Stocks named differently in the two files</h3>
				<p class="mb-3 text-muted">These have no price under the name in your list. Pick the matching name in the price file.</p>
				<ul class="space-y-2">
					{#each data.links as l (l.symbol)}
						<li><form method="POST" action="?/link" use:enhance={keep} class="flex items-center gap-2">
							<input type="hidden" name="symbol" value={l.symbol} />
							<span class="min-w-0 flex-1 truncate font-medium" title={l.symbol}>{l.symbol}</span>
							<select name="to" class="{input} max-w-56" aria-label="Name in the price file for {l.symbol}" onchange={(e) => e.currentTarget.form?.requestSubmit()}><option value="">Not linked</option>{#each data.priceNames as n (n)}<option selected={n === l.to}>{n}</option>{/each}</select>
						</form></li>
					{/each}
				</ul>
			</section>
		{/if}
		{#if data.copies.length}
			<section class={card}>
				<h3 class="font-serif text-lg font-semibold">Earlier copies</h3>
				<p class="mb-3 text-muted">Kept before each change the app makes. Bringing one back replaces the file; how it is now is kept too, so you can undo that as well.</p>
				<ul class="max-h-56 divide-y divide-line/70 overflow-auto border-y border-line">
					{#each data.copies as c (c.id)}<li class="flex items-center gap-3 py-1.5"><span class="min-w-0 flex-1 truncate">{c.name}</span><span class="text-muted tabular-nums">{new Date(c.at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span><form method="POST" action="?/bringBack" use:enhance={keep} onsubmit={(e) => !confirm(`Put ${c.name} back to how it was then? Anything added to it since goes, but is kept as a copy.`) && e.preventDefault()}><input type="hidden" name="id" value={c.id} /><button class="text-signal hover:underline">Bring back</button></form></li>{/each}
				</ul>
				<p class="mt-2 text-xs break-all text-muted">In {data.dataDir}, in the backups folder.</p>
			</section>
		{/if}
	</div>

	<div class="gap-4 xl:columns-2 [&>*]:mb-4 [&>*]:break-inside-avoid">
		<form method="POST" action="?/design" use:enhance={keep} class="{card} space-y-4">
			<h2 class="text-lg font-semibold">Look</h2>
			{@render pills('theme', 'Theme', [['light', 'Light'], ['dark', 'Dark'], ['system', 'Follow Windows']])}
			{@render pills('textSize', 'Text size', [['small', 'Small'], ['normal', 'Normal'], ['large', 'Large']])}
			<div class="flex justify-end"><button class={save}>Save look</button></div>
		</form>

			<form method="POST" action="?/alerts" use:enhance={keep} class="{card} space-y-3">
				<h2 class="text-lg font-semibold">Alerts and tax</h2>
				<p class="text-muted">Stop-losses and targets are checked every time your prices change, while the app is open or in the tray.</p>
				<label class="block text-muted">Warn me when prices are older than this many minutes, in market hours (0 turns it off)<input name="staleMinutes" type="number" min="0" max="1440" value={data.staleMinutes} class={input} /></label>
				<label class="flex items-center gap-2"><input type="checkbox" name="summaryOn" value="1" checked={data.summaryOn} /> Summary of the day at 3:40 pm</label>
				<label class="flex items-center gap-2"><input type="checkbox" name="speakAlerts" value="1" checked={data.speakAlerts} /> Read alerts aloud</label>
				<label class="block text-muted">Speaking speed<select name="voiceRate" class={input}>{#each [1, 1.25, 1.5, 1.75, 2] as r (r)}<option value={r} selected={r === data.voiceRate}>{r}×</option>{/each}</select></label>
				<label class="block text-muted">Surcharge on capital gains tax (%)<input name="surcharge" type="number" min="0" max="15" value={Math.round(data.surcharge * 100)} class={input} /></label>
				<p class="text-xs text-muted">0 unless your total income is over ₹50 lakh; on these gains it is at most 15%.</p>
				<div class="flex justify-end"><button class={save}>Save</button></div>
			</form>
			<form method="POST" action="?/charts" use:enhance={keep} class="{card} space-y-3">
				<h2 class="text-lg font-semibold">Charts</h2>
				<label class="flex items-start gap-2"><input type="checkbox" name="onlineCharts" value="1" checked={data.onlineCharts} class="mt-1" /><span>Get past prices from the internet<span class="block text-muted">From Yahoo Finance, free. Only the stock's symbol is sent. Today's prices have their own choice, above.</span></span></label>
				<div class="flex justify-end"><button class={save}>Save</button></div>
			</form>
			<form method="POST" action="?/login" use:enhance={() => ({ update }) => update({ reset: true })} class="{card} space-y-3">
				<h2 class="text-lg font-semibold">Login</h2>
				<p class="text-muted">It guards the app's window. It doesn't encrypt your files: someone who can use your Windows account can still open them.</p>
				<label class="block text-muted">Username<input name="username" maxlength="60" autocomplete="username" defaultValue={data.user} class={input} /></label>
				<label class="block text-muted">Current password<input name="current" type="password" required autocomplete="current-password" class={input} /></label>
				<div class="grid gap-3 sm:grid-cols-2">
					<label class="block text-muted">New password (empty keeps it)<input name="password" type="password" autocomplete="new-password" class={input} /></label>
					<label class="block text-muted">New password again<input name="again" type="password" autocomplete="new-password" class={input} /></label>
				</div>
				<label class="block text-muted">Lock after this many minutes away<input name="autoLockMinutes" type="number" min="1" max="1440" defaultValue={data.autoLockMinutes} class={input} /></label>
				<div class="flex justify-end"><button class={save}>Save login</button></div>
			</form>
			<section class="{card} space-y-3">
				<h2 class="text-lg font-semibold">Backup</h2>
				<p class="text-muted">Your deposits, dates, targets, stop-losses and tax figures live only in this app. Save a copy somewhere else now and then. It isn't locked, so keep it private.</p>
				<div class="flex flex-wrap items-center gap-3">
					<a href="/api/backup" download class="{save} inline-block">Save a backup</a>
					<form method="POST" action="?/restore" enctype="multipart/form-data" use:enhance={keep} onsubmit={(e) => !confirm('Replace the deposits, dates, targets and settings here with the ones in the backup?') && e.preventDefault()}>
						<label class="cursor-pointer rounded-lg border border-line px-3 py-2 hover:border-signal">Restore one<input type="file" name="file" accept=".json" class="sr-only" onchange={(e) => e.currentTarget.files?.length && e.currentTarget.form?.requestSubmit()} /></label>
					</form>
				</div>
			</section>
			<section class="px-1 text-xs text-muted">
				<p>Stokbook {data.version}. Not investment or tax advice. Charts by <a href="https://www.tradingview.com/" target="_blank" rel="noopener noreferrer" class="underline">TradingView</a> Lightweight Charts™, indicators by trading-signals, past prices from Yahoo Finance.</p>
			</section>
	</div>
</main>
