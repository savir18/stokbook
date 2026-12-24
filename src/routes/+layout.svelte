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
	// in three groups: looking, doing, and the calendar side of it
	const GROUPS = [
		[
			['/', 'Holdings', 'M4 19V9M10 19V5M16 19v-7M21 19H3'],
			['/charts', 'Charts', 'M3 17l6-6 4 4 8-9M15 6h6v6'],
			['/watchlist', 'Watchlist', 'M2.5 12S6 5.5 12 5.5 21.500 12 21.500 12 18 18.500 12 18.500 2.500 12 2.500 12zM12 9.500a2.500 2.500 0 1 0 0 5 2.500 2.500 0 0 0 0-5'],
			['/?tab=movers', 'Market today', 'M12 3v18M5 9l7-6 7 6M5 15l7 6 7-6']
		],
		[
			['/?tab=trades', 'Trades', 'M7 4v14M7 18l-3-3M7 18l3-3M17 20V6M17 6l-3 3M17 6l3 3'],
			['/plan', 'Plan a buy', 'M6 3h12v18H6zM9 7h6M9 11.500h.01M12 11.500h.01M15 11.500h.01M9 15h.01M12 15h.01M15 15h.01'],
			['/?tab=sell', 'Sell', 'M4 12h14M12 5l7 7-7 7']
		],
		[
			['/?tab=tax', 'Tax return', 'M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6'],
			['/deposits', 'Fixed deposits', 'M4 10l8-6 8 6M5 10v9M10 10v9M14 10v9M19 10v9M3 20h18'],
			['/dates', 'Important dates', 'M5 6h14v14H5zM5 10h14M9 3v4M15 3v4']
		]
	] as const;
	const NAV = GROUPS.flatMap((g) => g.map(([href, label]) => ({ href, label }) as { href: string; label: string }));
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
		<nav class="app-sidebar sticky top-0 hidden h-dvh w-56 shrink-0 flex-col overflow-y-auto px-3 py-5 md:flex" aria-label="Sections">
			<a href="/" class="mb-5 flex items-center gap-2.5 px-3 font-serif text-xl font-semibold text-ink"><Mark size={26} />Stokbook</a>
			<button onclick={() => (jump = true)} class="mb-4 flex items-center gap-2 rounded-lg border border-line px-3 py-1.5 text-left text-sm text-muted hover:border-signal hover:text-ink"><span class="flex-1">Find a stock…</span><kbd class="kbd">Ctrl K</kbd></button>
			{#each GROUPS as group, i (i)}
				<ul class="space-y-0.5 {i ? 'mt-3 border-t border-line pt-3' : ''}">
					{#each group as [id, label, icon] (id)}
						<li><a href={id} aria-current={tab === id ? 'page' : undefined} class="flex items-center gap-3 rounded-lg px-3 py-1.5 {tab === id ? 'bg-line text-ink' : 'text-muted hover:text-ink'}"><svg viewBox="0 0 24 24" class="h-[1.15rem] w-[1.15rem]" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d={icon} /></svg><span class="flex-1 whitespace-nowrap">{label}</span>{#if id === '/dates' && data.soon}<span class="text-xs text-signal tabular-nums" title="In the next 7 days">{data.soon}</span>{/if}</a></li>
					{/each}
				</ul>
			{/each}
			<div class="mt-auto space-y-0.5">
				<a href="/settings" aria-current={tab === '/settings' ? 'page' : undefined} class="flex items-center gap-3 rounded-lg px-3 py-1.5 {tab === '/settings' ? 'bg-line text-ink' : 'text-muted hover:text-ink'}"><svg viewBox="0 0 24 24" class="h-5 w-5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><path d="M4 7h10M18 7h2M4 17h2M10 17h10" /><circle cx="16" cy="7" r="2" /><circle cx="8" cy="17" r="2" /></svg>Settings</a>
					<form method="POST" action="/lock?/lock"><button class="flex w-full items-center gap-3 rounded-lg px-3 py-1.5 text-muted hover:text-ink"><svg viewBox="0 0 24 24" class="h-5 w-5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 11h12v10H6zM8 11V7a4 4 0 0 1 8 0v4" /></svg>Lock now</button></form>
			</div>
		</nav>
		<div class="min-w-0 flex-1">
			<nav class="app-topbar overflow-x-auto px-3 py-2 md:hidden" aria-label="Sections">
				<ul class="flex gap-1.5 text-sm">
					{#each [...NAV, { href: '/settings', label: 'Settings' }] as { href: id, label } (id)}<li><a href={id} aria-current={tab === id ? 'page' : undefined} class="block rounded-lg px-3 py-1 whitespace-nowrap {tab === id ? 'bg-line text-ink' : 'text-muted'}">{label}</a></li>{/each}
				</ul>
			</nav>
			{#if !reachable}<p class="border-b border-soon/40 bg-panel px-4 py-2 text-center text-sm text-soon" role="status">Reconnecting…</p>{/if}
			{#if s}
				<div class="no-print space-y-2 px-4 pt-4 text-sm sm:px-6 md:px-10">
					{#each s.errors as e (e)}<p class="rounded-lg border border-warn/40 px-3 py-2 text-warn" role="alert">{e}{#if s.at && !s.live && e.includes(s.pricesName ?? '\0')}{' '}Showing the last prices it could read.{/if}</p>{/each}
					{#if s.stale}<p class="rounded-lg border border-soon/50 bg-soon/10 px-3 py-2 text-soon" role="alert">Prices haven't changed for {s.minutes >= 120 ? `${Math.floor(s.minutes / 60)} hours` : `${s.minutes} minutes`}. {s.live ? 'Check your internet connection: stop-losses and targets need new prices.' : `Stop-losses and targets only see saved prices, so save ${s.pricesName} to bring them up to date.`}</p>{/if}
					{#if s.skipped.length}
						<details class="rounded-lg border border-soon/50 px-3 py-2 text-soon"><summary class="cursor-pointer">{s.skipped.length} {s.skipped.length === 1 ? 'row' : 'rows'} in {s.listName} couldn't be read and {s.skipped.length === 1 ? "isn't" : "aren't"} counted</summary><ul class="mt-1 text-muted">{#each s.skipped.slice(0, 50) as p (p.row)}<li>Row {p.row}: {p.message}</li>{/each}</ul></details>
					{/if}
					{#if s.at}<p class="no-print text-xs text-muted">Prices as of <span class="text-ink tabular-nums">{when(s.at)}</span>, from {s.pricesName}</p>{/if}
				</div>
			{/if}
			{@render children()}
		</div>
	</div>
{/if}
{#if !bare}<Jump bind:open={jump} pages={[...NAV, { href: '/statement', label: 'Printable statement' }, { href: '/import', label: 'Import from your broker' }, { href: '/settings', label: 'Settings' }]} stocks={data.names ?? []} />{/if}
<VoiceCaptions />
