<script lang="ts">
	import { onMount } from 'svelte';
	import { enhance } from '$app/forms';
	import Mark from '#lib/components/Mark.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	// svelte-ignore state_referenced_locally
	const next = data.next; // kept when a wrong password reloads the page
	// svelte-ignore state_referenced_locally
	let wait = $state(data.wait);
	let user = $state('');
	let pass = $state('');
	let userBox = $state<HTMLInputElement | null>(null);
	let passBox = $state<HTMLInputElement | null>(null);
	const input = 'h-11 w-full rounded-lg border border-line bg-panel px-3 text-ink outline-none focus:border-signal';
	const f = $derived(form as { message?: string; wait?: number } | null);
	onMount(() => {
		userBox?.focus();
		const t = setInterval(() => wait > 0 && wait--, 1000);
		return () => clearInterval(t);
	});
</script>

<svelte:head><title>Log in to Stokbook</title></svelte:head>

<main class="grid min-h-dvh place-items-center px-6">
	<form
		method="POST"
		action="?/login"
		use:enhance={() => async ({ update, result }) => {
			pass = '';
			await update({ reset: false });
			if (result.type === 'failure') {
				wait = Number(result.data?.wait ?? 0);
				passBox?.focus();
			}
		}}
		class="w-full max-w-xs"
	>
		<Mark size={56} />
		<h1 class="mt-5 mb-5 text-2xl font-semibold tracking-tight">Log in</h1>
		<input type="hidden" name="next" value={next} />
		<div class="space-y-3 text-sm">
			<label class="block text-muted">Username<input bind:this={userBox} name="username" bind:value={user} autocomplete="username" maxlength="60" class={input} /></label>
			<label class="block text-muted">Password<input bind:this={passBox} name="password" type="password" bind:value={pass} autocomplete="current-password" maxlength="200" disabled={wait > 0} class={input} /></label>
		</div>
		<p class="mt-3 min-h-5 text-sm text-warn" role="alert">{wait > 0 ? `Too many wrong tries. Try again in ${wait} seconds.` : (f?.message ?? '')}</p>
		<button disabled={!user.trim() || !pass || wait > 0} class="mt-1 h-11 w-full rounded-lg bg-signal font-semibold text-night disabled:opacity-45">Log in</button>
		<p class="mt-4 text-xs text-muted">Locks itself after {data.minutes} {data.minutes === 1 ? 'minute' : 'minutes'} away. Alerts keep working while it's locked.</p>
	</form>
</main>
