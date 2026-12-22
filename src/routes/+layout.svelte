<script lang="ts">
	import '../app.css';
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import { invalidateAll } from '$app/navigation';
	import favicon from '#lib/assets/favicon.svg';
	import Jump from '#lib/components/Jump.svelte';
	import Mark from '#lib/components/Mark.svelte';
	import VoiceCaptions from '#lib/components/VoiceCaptions.svelte';
	import { initVoice } from '#lib/voice.svelte.ts';
	import type { LayoutProps } from './$types';

	let { children, data }: LayoutProps = $props();
	const NAV = [
		['/', 'Holdings', 'M4 19V9M10 19V5M16 19v-7M21 19H3'],
		['/charts', 'Charts', 'M3 17l6-6 4 4 8-9M15 6h6v6'],
		['/?tab=trades', 'Trades', 'M7 4v14M7 18l-3-3M7 18l3-3M17 20V6M17 6l-3 3M17 6l3 3'],
		['/?tab=sell', 'Sell', 'M4 12h14M12 5l7 7-7 7'],
		['/?tab=movers', 'Market today', 'M12 3v18M5 9l7-6 7 6M5 15l7 6 7-6'],
		['/?tab=tax', 'Tax return', 'M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6'],
		['/deposits', 'Fixed deposits', 'M4 10l8-6 8 6M5 10v9M10 10v9M14 10v9M19 10v9M3 20h18'],
		['/dates', 'Important dates', 'M5 6h14v14H5zM5 10h14M9 3v4M15 3v4']
	] as const;
	const bare = $derived(['/lock', '/welcome', '/setup'].includes(page.url.pathname));
	const t = $derived(page.url.searchParams.get('tab'));
	const tab = $derived(page.url.pathname === '/' ? (t && t !== 'holdings' ? `/?tab=${t}` : '/') : page.url.pathname.startsWith('/stock/') ? '/' : page.url.pathname);
	const s = $derived(data.status);
	const when = (t: number) => {
		const o = { timeZone: 'Asia/Kolkata' } as const;
		const d = new Date(t);
		const time = d.toLocaleTimeString('en-GB', { ...o, hour: '2-digit', minute: '2-digit' });
		return d.toLocaleDateString('en-GB', o) === new Date().toLocaleDateString('en-GB', o) ? time : `${d.toLocaleDateString('en-GB', { ...o, day: 'numeric', month: 'short' })}, ${time}`;
	};
	let reachable = $state(true);
	let jump = $state(false);

	onMount(initVoice);
	onMount(() => {
		if (['/lock', '/welcome'].includes(page.url.pathname)) return;
		// the page follows your files: it reloads its numbers whenever one is saved
		const es = new EventSource('/api/events');
		es.addEventListener('changed', () => invalidateAll());
		es.addEventListener('ready', (e) => {
			// also catches a save that landed between the page loading and this link opening
			if (!reachable || Number((e as MessageEvent).data) !== data.version) invalidateAll();
			reachable = true;
		});
		es.onerror = () => (reachable = false);
		// refreshes itself, and goes to the login once you have been away long enough
		const t = setInterval(() => invalidateAll(), 60_000);
		let pinged = 0;
		const active = () => {
			if (Date.now() - pinged < 20_000) return;
			pinged = Date.now();
			fetch('/api/alive', { method: 'POST' }).catch(() => {});
		};
		const signs = ['pointerdown', 'keydown', 'pointermove', 'wheel'] as const;
		for (const e of signs) window.addEventListener(e, active, { passive: true });
		return () => {
			es.close();
			clearInterval(t);
			for (const e of signs) window.removeEventListener(e, active);
		};
	});
</script>

<svelte:head><link rel="icon" href={favicon} /><title>Stokbook</title></svelte:head>

{#if bare}
	{@render children()}
{:else}
	<div class="flex min-h-dvh">
		<nav class="app-sidebar sticky top-0 hidden h-dvh w-56 shrink-0 flex-col overflow-y-auto border-r border-line px-3 py-5 md:flex" aria-label="Sections">
			<a href="/" class="mb-5 flex items-center gap-2.5 px-3 text-lg font-semibold tracking-tight text-ink"><Mark size={26} />Stokbook</a>
			<button onclick={() => (jump = true)} class="mb-4 flex items-center gap-2 rounded-lg border border-line px-3 py-1.5 text-left text-sm text-muted hover:border-signal hover:text-ink"><span class="flex-1">Find a stock…</span><kbd class="kbd">Ctrl K</kbd></button>
			<ul class="space-y-0.5">
				{#each NAV as [id, label, icon] (id)}
					<li><a href={id} aria-current={tab === id ? 'page' : undefined} class="flex items-center gap-3 rounded-lg px-3 py-1.5 {tab === id ? 'bg-line text-ink' : 'text-muted hover:bg-line/50 hover:text-ink'}"><svg viewBox="0 0 24 24" class="h-5 w-5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d={icon} /></svg><span class="flex-1 whitespace-nowrap">{label}</span>{#if id === '/dates' && data.soon}<span class="rounded-full bg-signal/15 px-2 text-xs text-signal" title="In the next 7 days">{data.soon}</span>{/if}</a></li>
				{/each}
			</ul>
			<div class="mt-auto space-y-0.5">
				<a href="/settings" aria-current={tab === '/settings' ? 'page' : undefined} class="flex items-center gap-3 rounded-lg px-3 py-1.5 {tab === '/settings' ? 'bg-line text-ink' : 'text-muted hover:bg-line/50 hover:text-ink'}"><svg viewBox="0 0 24 24" class="h-5 w-5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M4 7h10M18 7h2M4 17h2M10 17h10" /><circle cx="16" cy="7" r="2" /><circle cx="8" cy="17" r="2" /></svg>Settings</a>
					<form method="POST" action="/lock?/lock"><button class="flex w-full items-center gap-3 rounded-lg px-3 py-1.5 text-muted hover:bg-line/50 hover:text-ink"><svg viewBox="0 0 24 24" class="h-5 w-5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 11h12v10H6zM8 11V7a4 4 0 0 1 8 0v4" /></svg>Lock now</button></form>
			</div>
		</nav>
		<div class="min-w-0 flex-1">
			<nav class="overflow-x-auto border-b border-line px-3 py-2 md:hidden" aria-label="Sections">
				<ul class="flex gap-1.5 text-sm">
					{#each [...NAV.map((n) => [n[0], n[1]]), ['/settings', 'Settings']] as [id, label] (id)}<li><a href={id} aria-current={tab === id ? 'page' : undefined} class="block rounded-full px-3 py-1 whitespace-nowrap {tab === id ? 'bg-signal/15 font-medium text-signal' : 'text-muted'}">{label}</a></li>{/each}
				</ul>
			</nav>
			{#if !reachable}<p class="border-b border-soon/40 bg-panel px-4 py-2 text-center text-sm text-soon" role="status">Reconnecting…</p>{/if}
			{#if s}
				<div class="space-y-2 px-4 pt-4 text-sm sm:px-6 md:px-10">
					{#each s.errors as e (e)}<p class="rounded-lg border border-warn/40 px-3 py-2 text-warn" role="alert">{e}{#if s.at && e.includes(s.pricesName ?? '\0')}{' '}Showing the last prices it could read.{/if}</p>{/each}
					{#if s.stale}<p class="rounded-lg border border-soon/50 bg-soon/10 px-3 py-2 text-soon" role="alert">Prices haven't changed for {s.minutes >= 120 ? `${Math.floor(s.minutes / 60)} hours` : `${s.minutes} minutes`}. Stop-losses and targets only see saved prices, so save {s.pricesName} to bring them up to date.</p>{/if}
					{#if s.skipped.length}
						<details class="rounded-lg border border-soon/50 px-3 py-2 text-soon"><summary class="cursor-pointer">{s.skipped.length} {s.skipped.length === 1 ? 'row' : 'rows'} in {s.listName} couldn't be read and {s.skipped.length === 1 ? "isn't" : "aren't"} counted</summary><ul class="mt-1 text-muted">{#each s.skipped.slice(0, 50) as p (p.row)}<li>Row {p.row}: {p.message}</li>{/each}</ul></details>
					{/if}
					{#if s.at}<p class="text-xs text-muted">Prices as of <span class="text-ink tabular-nums">{when(s.at)}</span>, from {s.pricesName}</p>{/if}
				</div>
			{/if}
			{@render children()}
		</div>
	</div>
{/if}
{#if !bare}<Jump bind:open={jump} pages={[...NAV.map(([href, label]) => ({ href, label })), { href: '/settings', label: 'Settings' }]} stocks={data.names ?? []} />{/if}
<VoiceCaptions />
