<script lang="ts">
	// A row of amounts with their names, ruled like a ledger.
	let { items, label }: { items: { name: string; value: string; tone?: string; hint?: string }[]; label: string } = $props();
</script>

<dl class="figures" aria-label={label}>
	{#each items as x (x.name)}
		<div>
			<dt class="text-xs text-muted">{x.name}</dt>
			<dd class="mt-0.5 font-serif text-xl font-semibold tabular-nums {x.tone ?? ''}">{x.value}</dd>
			{#if x.hint}<dd class="mt-0.5 text-xs text-muted">{x.hint}</dd>{/if}
		</div>
	{/each}
</dl>
