<script>
	let { q, children, foot, ...rest } = $props();
</script>

<details open {...rest}>
	<summary>{q}</summary>
	<div>{@render children()}</div>
	{#if foot}<footer>{@render foot()}</footer>{/if}
</details>
