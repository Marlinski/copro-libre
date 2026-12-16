<script lang="ts">
	// Une personne = sa bouille + son prénom (nom complet au survol). « Vous » pour soi-même.
	import { session } from '#lib/session.svelte.ts';
	import Avatar from './Avatar.svelte';

	let {
		name,
		size = 1.7,
		label,
		full = false
	}: { name: string; size?: number; label?: string; full?: boolean } = $props();

	const isMe = $derived(session.user?.display_name === name);
	const shown = $derived(isMe ? 'Vous' : full ? name : name.split(' ')[0]);
</script>

<span class="person" title={name}>
	<Avatar {name} {size} />
	<span class="txt">
		{#if label}<span class="lbl">{label}</span>{/if}
		<span class="nm" class:me={isMe}>{shown}</span>
	</span>
</span>

<style>
	.person {
		display: inline-flex;
		align-items: center;
		gap: 0.4rem;
		vertical-align: middle;
		min-width: 0;
	}
	.txt {
		display: grid;
		line-height: 1.1;
		min-width: 0;
	}
	.lbl {
		font-size: 0.68rem;
		text-transform: uppercase;
		letter-spacing: 0.06em;
		color: var(--muted);
		font-weight: 700;
	}
	.nm {
		font-weight: 800;
		color: var(--ink);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.nm.me {
		font-family: var(--font-hand);
		font-size: 1.25em;
		line-height: 0.9;
		color: var(--green);
	}
</style>
