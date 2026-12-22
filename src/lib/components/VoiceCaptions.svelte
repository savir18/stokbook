<script lang="ts">
	// Live captions while the app reads aloud: the words as they are said, with speed, pause and stop.
	import { pauseSpeaking, setRate, setVoicePrefs, stopSpeaking, voice } from '#lib/voice.svelte.ts';

	const SPEEDS = [1, 1.25, 1.5, 1.75, 2];
	const part = $derived(voice.parts[voice.index] ?? '');
	// split the piece being said at the word the voice is on
	const cut = $derived.by(() => {
		if (!voice.words) return { said: '', word: part, rest: '' };
		const at = Math.min(voice.char, part.length);
		const m = part.slice(at).match(/^\S+/);
		const end = at + (m ? m[0].length : 0);
		return { said: part.slice(0, at), word: part.slice(at, end), rest: part.slice(end) };
	});
	const show = $derived(voice.speaking && voice.prefs.captions && voice.parts.length > 0);
</script>

{#if show}
	<section class="fixed inset-x-3 bottom-[calc(8.5rem+env(safe-area-inset-bottom))] z-50 mx-auto max-w-xl rounded-2xl border border-line bg-panel/95 p-4 shadow-2xl backdrop-blur md:inset-x-auto md:right-6 md:bottom-6 md:w-[30rem]" aria-label="Captions">
		<div class="mb-2 flex items-center gap-2 text-xs text-muted">
			<span class="inline-flex h-2 w-2 rounded-full {voice.paused ? 'bg-muted' : 'animate-pulse bg-signal'}" aria-hidden="true"></span>
			<span class="truncate font-medium text-ink">{voice.title || 'Reading aloud'}</span>
			<span class="tabular-nums">{voice.index + 1} / {voice.parts.length}</span>
			<button type="button" onclick={() => setVoicePrefs({ captions: false })} class="ml-auto rounded px-1.5 py-0.5 hover:text-ink" title="Hide captions (turn them back on in Settings → Alerts)">Hide</button>
		</div>
		<p class="max-h-40 overflow-y-auto text-lg leading-snug" aria-live="off">
			<span class="text-ink/60">{cut.said}</span><span class={voice.words ? 'rounded bg-signal/25 px-0.5 text-ink' : 'text-ink'}>{cut.word}</span><span class="text-ink">{cut.rest}</span>
		</p>
		{#if voice.parts[voice.index + 1]}<p class="mt-1 truncate text-sm text-muted">{voice.parts[voice.index + 1]}</p>{/if}
		<div class="mt-3 flex flex-wrap items-center gap-2 text-xs">
			<div class="flex rounded-full border border-line p-0.5" role="group" aria-label="Speed">
				{#each SPEEDS as s (s)}<button type="button" onclick={() => setRate(s)} aria-pressed={voice.prefs.rate === s} class="rounded-full px-2 py-0.5 tabular-nums {voice.prefs.rate === s ? 'bg-signal/15 font-medium text-signal' : 'text-muted hover:text-ink'}">{s}×</button>{/each}
			</div>
			<button type="button" onclick={pauseSpeaking} class="ml-auto rounded-full border border-line px-3 py-1 hover:border-signal">{voice.paused ? 'Resume' : 'Pause'}</button>
			<button type="button" onclick={stopSpeaking} class="rounded-full border border-line px-3 py-1 hover:border-warn hover:text-warn">Stop</button>
		</div>
	</section>
{/if}
