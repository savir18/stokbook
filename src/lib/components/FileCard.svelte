<script lang="ts">
	// One of your two files: which one, which sheet, and which column holds what.
	import { enhance } from '$app/forms';
	import type { FileView } from '#lib/server/pages.ts';

	let { file, native, title, hint }: { file: FileView; native: boolean; title: string; hint: string } = $props();
	const input = 'w-full rounded-lg border border-line bg-night px-3 py-2 text-sm outline-none focus:border-signal';
	const keep = () => async ({ update }: { update: (o?: { reset?: boolean }) => Promise<void> }) => update({ reset: false });
	const missing = $derived(file.path && file.layout !== 'grid' ? file.fields.filter((f) => f.required && !file.map[f.id]) : []);
	let typing = $state(false);
</script>

<section class="rounded-xl border border-line bg-panel p-5 text-sm">
	<div class="flex flex-wrap items-start gap-3">
		<div class="min-w-0 flex-1">
			<h2 class="text-base font-semibold">{title}</h2>
			{#if file.path}<p class="truncate text-muted" title={file.path}>{file.path}</p>{:else}<p class="text-muted">{hint}</p>{/if}
		</div>
		{#if file.path && native}<form method="POST" action="?/open" use:enhance={keep}><input type="hidden" name="kind" value={file.kind} /><button class="rounded-lg border border-line px-3 py-2 hover:border-signal">Open it</button></form>{/if}
		{#if native}
			<form method="POST" action="?/choose" use:enhance={keep}><input type="hidden" name="kind" value={file.kind} /><input type="hidden" name="browse" value="1" /><button class="rounded-lg px-4 py-2 font-medium {file.path ? 'border border-line hover:border-signal' : 'bg-signal text-night'}">{file.path ? 'Change file' : 'Choose file'}</button></form>
		{/if}
	</div>
	{#if !native || typing}
		<form method="POST" action="?/choose" use:enhance={keep} class="mt-3 flex gap-2">
			<input type="hidden" name="kind" value={file.kind} />
			<input name="path" value={file.path} placeholder="C:\Users\you\Documents\Stocks.accdb" class={input} aria-label="Full path of the file" />
			<button class="rounded-lg bg-line px-3 py-2 hover:text-signal">Use</button>
		</form>
	{:else if !file.path}
		<button type="button" onclick={() => (typing = true)} class="mt-2 text-xs text-muted underline hover:text-ink">Or paste its path</button>
	{/if}

	{#if file.error}<p class="mt-3 rounded-lg border border-warn/40 px-3 py-2 text-warn" role="alert">{file.error}</p>{/if}
	{#if file.path && file.header.length}
		{#if !file.error}<p class="mt-3 text-green-500">{file.kind === 'list' ? `${file.count} ${file.count === 1 ? 'row' : 'rows'} read` : `${file.count} ${file.count === 1 ? 'price' : 'prices'} read`}{file.layout === 'history' ? ', with their history' : file.layout === 'grid' ? ', one column per stock' : ''}.</p>{/if}
		{#if file.layout !== 'grid'}
			{#key JSON.stringify([file.path, file.sheet, file.map])}
				<details class="mt-3" open={missing.length > 0}>
					<summary class="cursor-pointer text-muted hover:text-ink">{file.access ? 'Table' : 'Sheet'} and columns: {file.fields.filter((f) => file.map[f.id]).map((f) => f.label.toLowerCase()).join(', ') || 'none found'}</summary>
					<form method="POST" action="?/columns" use:enhance={keep} class="mt-3 space-y-3">
						<input type="hidden" name="kind" value={file.kind} />
						<input type="hidden" name="wasSheet" value={file.sheet} />
						{#if file.sheetNames.length > 1}
							<label class="block max-w-xs text-xs text-muted">{file.access ? 'Table' : 'Sheet'}<select name="sheet" class={input} onchange={(e) => e.currentTarget.form?.requestSubmit()}>{#each file.sheetNames as s (s)}<option selected={s === file.sheet}>{s}</option>{/each}</select></label>
						{:else}<input type="hidden" name="sheet" value={file.sheet} />{/if}
						<div class="grid grid-cols-2 gap-2 lg:grid-cols-4">
							{#each file.fields as f (f.id)}
								<label class="text-xs text-muted">{f.label}{f.required ? ' *' : ''}
									<select name="col_{f.id}" class="{input} {f.required && !file.map[f.id] ? 'border-warn' : ''}">
										<option value="">Not in the file</option>
										{#each file.header as h (h.key)}<option value={h.key} selected={file.map[f.id] === h.key}>{h.label}</option>{/each}
									</select>
								</label>
							{/each}
						</div>
						<div class="flex justify-end gap-2">
							<button name="guess" value="1" class="rounded-lg px-3 py-2 text-muted hover:text-ink">Guess again</button>
							<button class="rounded-lg bg-signal px-4 py-2 font-medium text-night">Save columns</button>
						</div>
					</form>
				</details>
			{/key}
		{/if}
	{/if}
</section>
