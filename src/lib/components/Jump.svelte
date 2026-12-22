<script lang="ts">
	// Ctrl+K: type a few letters of a stock or a page, press Enter.
	import { goto } from '$app/navigation';
	let { open = $bindable(false), pages, stocks }: { open?: boolean; pages: { label: string; href: string }[]; stocks: string[] } = $props();
	let q = $state('');
	let at = $state(0);
	let box = $state<HTMLInputElement | null>(null);
	let dialog = $state<HTMLDialogElement | null>(null);
	const hits = $derived.by(() => {
		const s = q.trim().toUpperCase();
		const all = [...pages, ...stocks.map((x) => ({ label: x, href: `/stock/${encodeURIComponent(x)}` }))];
		if (!s) return pages;
		const list = all.filter((x) => x.label.toUpperCase().includes(s)).sort((a, b) => Number(b.label.toUpperCase().startsWith(s)) - Number(a.label.toUpperCase().startsWith(s))).slice(0, 9);
		if (/^[A-Z0-9&.^ -]{2,30}$/.test(s) && !stocks.includes(s)) list.push({ label: `Look up ${s}`, href: `/stock/${encodeURIComponent(s)}` });
		return list;
	});
	$effect(() => {
		if (open && dialog && !dialog.open) {
			q = '';
			at = 0;
			dialog.showModal();
			box?.focus();
		} else if (!open && dialog?.open) dialog.close();
	});
	const go = (href: string) => {
		open = false;
		goto(href);
	};
	function key(e: KeyboardEvent) {
		if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
			e.preventDefault();
			at = (at + (e.key === 'ArrowDown' ? 1 : -1) + hits.length) % Math.max(1, hits.length);
		} else if (e.key === 'Enter' && hits[at]) {
			e.preventDefault();
			go(hits[at].href);
		}
	}
</script>

<svelte:window onkeydown={(e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); open = !open; } }} />

<dialog bind:this={dialog} onclose={() => (open = false)} onclick={(e) => e.target === dialog && (open = false)} class="mx-auto mt-[14vh] w-full max-w-md rounded-xl border border-line bg-night p-2 text-ink shadow-2xl backdrop:bg-black/40" aria-label="Go to">
	<input bind:this={box} bind:value={q} oninput={() => (at = 0)} onkeydown={key} placeholder="Stock or page" aria-label="Stock or page" class="w-full bg-transparent px-3 py-2.5 outline-none" />
	<ul class="border-t border-line pt-1 text-sm">{#each hits as h, i (h.href)}<li><button onclick={() => go(h.href)} onpointerenter={() => (at = i)} class="w-full rounded-lg px-3 py-2 text-left {i === at ? 'bg-line' : ''}">{h.label}</button></li>{:else}<li class="px-3 py-2 text-muted">Nothing matches</li>{/each}</ul>
</dialog>
