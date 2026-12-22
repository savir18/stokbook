<script lang="ts">
	import { enhance } from '$app/forms';
	import Mark from '#lib/components/Mark.svelte';
	import type { PageProps } from './$types';
	let { form }: PageProps = $props();
	const input = 'h-11 w-full rounded-lg border border-line bg-panel px-3 text-ink outline-none focus:border-signal';
</script>

<svelte:head><title>Welcome to Stokbook</title></svelte:head>

<main class="grid min-h-dvh place-items-center px-6 py-10">
	<form method="POST" use:enhance={() => ({ update }) => update({ reset: false })} class="w-full max-w-sm">
		<Mark size={56} />
		<h1 class="mt-5 text-2xl font-semibold tracking-tight">Make your login</h1>
		<p class="mt-1.5 mb-6 text-sm text-muted">You'll need it each time you open the app. It stays on this laptop.</p>
		<div class="space-y-3 text-sm">
			<label class="block text-muted">Username<!-- svelte-ignore a11y_autofocus --><input name="username" required maxlength="60" autocomplete="username" autofocus class={input} /></label>
			<label class="block text-muted">Password, at least 8 characters<input name="password" type="password" required minlength="8" maxlength="200" autocomplete="new-password" class={input} /></label>
			<label class="block text-muted">Password again<input name="again" type="password" required autocomplete="new-password" class={input} /></label>
		</div>
		<p class="mt-3 min-h-5 text-sm text-warn" role="alert">{(form as { message?: string } | null)?.message ?? ''}</p>
		<button class="mt-1 h-11 w-full rounded-lg bg-signal font-semibold text-night">Create login</button>
		<p class="mt-4 text-xs text-muted">Write the password down somewhere safe: there is no reset email.</p>
	</form>
</main>
