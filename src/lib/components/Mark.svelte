<script lang="ts">
	// The app icon: a red account book with a price line on its cover.
	import icon from '#lib/assets/favicon.svg';
	let { size = 40 }: { size?: number } = $props();
</script>

<img src={icon} width={size} height={size} alt="" class="shrink-0" />
