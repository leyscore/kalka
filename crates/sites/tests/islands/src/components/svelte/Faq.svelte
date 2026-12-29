<script lang="ts">
	import type { Snippet } from 'svelte';
	import faq from '../../data/faq.json';
	import Item from './Item.svelte';

	interface Props { title: string; intro?: string; big?: boolean; children?: Snippet; end?: Snippet }
	let { title, intro = 'No words yet', big = true, children, end }: Props = $props();
	let label = $state('Show more');
	let open = $state(true);
	const steps = [
		{ id: 1, name: 'Ask' },
		{ id: 2, name: 'Wait' },
		{ id: 3, name: 'Read' },
	];
	const link = { href: '/svelte', text: 'A link of Svelte' };
</script>

<svelte:head><meta name="faq" content="yes" /></svelte:head>

<section class="faq {big ? 'big' : 'small'}" class:open>
	<!-- <h1>Not there</h1> -->
	<h2 class="title">{title}</h2>
	<p>{intro}</p>
	{#if open}
		<p>There are {faq.items.length} of <b>them</b> &#123;so far&#125;</p>
		<p class="more">And it is open</p>
	{:else if big}
		<p>Closed, big</p>
	{:else}
		<p>Closed</p>
	{/if}
	<ol>
		{#each steps as { id, name }, i (id)}
			<li>{name}</li>
		{:else}
			<li>No step</li>
		{/each}
	</ol>
	{#each faq.items as item}
		<Item q={item.q} class="one">
			{item.a}
			{#snippet foot()}<i>Foot of it</i>{/snippet}
		</Item>
	{/each}
	<Item q="Is it alone?">Yes, <em>alone</em></Item>
	<button type="button" style="color: teal" onclick={() => (open = !open)}>{label}</button>
	<a href={link.href}>{link.text}</a>
	{@render end?.()}
	{@render children?.()}
</section>

<style>
	.faq {
		padding: 16px;
	}
	.title {
		color: tomato;
	}
	.title:hover {
		color: navy;
	}
</style>
