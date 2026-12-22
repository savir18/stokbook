<script lang="ts">
	// "Listen": reads something aloud with the device's voice. Give it the words, or an address that
	// answers with { spoken } (fetched when pressed, so the words are fresh).
	import { onMount } from 'svelte';
	import { initVoice, speak, stopSpeaking, voice } from '#lib/voice.svelte.ts';

	let { text = '', src = '', label = 'Listen', title = '', id = '', class: cls = '' }: { text?: string; src?: string; label?: string; title?: string; id?: string; class?: string } = $props();
	const me = $derived(id || src || label);
	const mine = $derived(voice.speaking && voice.owner === me);
	let busy = $state(false);
	let error = $state('');
	onMount(initVoice);

	async function go() {
		if (mine) return stopSpeaking();
		error = '';
		let words = text;
		if (src) {
			busy = true;
			try {
				const r = await fetch(src);
				if (!r.ok) throw new Error();
				words = (await r.json()).spoken ?? '';
			} catch {
				error = 'Could not get the update';
			}
			busy = false;
		}
		if (words) speak(words, me, title || label);
	}
</script>

{#if voice.supported}
	<button type="button" onclick={go} aria-pressed={mine} title={error || (mine ? 'Stop reading' : 'Read aloud')} class="inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs {mine ? 'border-signal bg-signal/15 text-signal' : 'border-line text-muted hover:border-signal hover:text-ink'} {cls}">
		<svg viewBox="0 0 24 24" class="h-3.5 w-3.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
			{#if mine}<rect x="6" y="6" width="12" height="12" rx="1.5" />{:else}<path d="M11 5 6 9H3v6h3l5 4z" /><path d="M15.5 8.5a5 5 0 0 1 0 7" /><path d="M18.5 5.5a9 9 0 0 1 0 13" />{/if}
		</svg>
		{busy ? 'Getting it…' : mine ? 'Stop' : label}
	</button>
	{#if error}<span class="text-xs text-warn" role="status">{error}</span>{/if}
{/if}
