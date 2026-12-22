<script lang="ts">
	import { page } from '$app/state';
</script>

<main class="mx-auto max-w-xl px-4 pt-16 pb-10">
	<h1 class="mb-3 text-2xl font-semibold">{page.status === 404 ? 'Not found' : 'Something went wrong'}</h1>
	<p class="mb-6 text-muted">{page.status === 404 ? 'There is no page at this address.' : page.error?.message}</p>
	<a href="/" class="text-signal underline">Back to your holdings</a>
</main>
