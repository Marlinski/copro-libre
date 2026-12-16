<script lang="ts">
	import type { Snippet } from 'svelte';

	// Petits dessins pour les états vides.
	let {
		art = 'board',
		title,
		text,
		children
	}: { art?: 'board' | 'tools' | 'folder' | 'people' | 'mail'; title: string; text?: string; children?: Snippet } = $props();
</script>

<div class="empty">
	<svg viewBox="0 0 120 90" aria-hidden="true">
		{#if art === 'board'}
			<path d="M14 16h92v58H14z" class="f-card" />
			<path d="M30 30h36M30 40h52M30 50h28" class="thin" />
			<path d="M76 46h20v20H76z" class="f-sun" transform="rotate(6 86 56)" />
			<circle cx="60" cy="16" r="4" class="f-brick" />
		{:else if art === 'tools'}
			<path d="M22 70h76l-6-30H28z" class="f-brick-soft" />
			<path d="M44 40v-8a4 4 0 0 1 4-4h24a4 4 0 0 1 4 4v8" />
			<path d="M38 58h44" class="thin" />
			<path d="M86 22l10-10M92 26l8 2-2-8" />
			<circle cx="30" cy="20" r="5" class="f-sun" />
		{:else if art === 'folder'}
			<path d="M18 26a4 4 0 0 1 4-4h22l7 8h47a4 4 0 0 1 4 4v38a4 4 0 0 1-4 4H22a4 4 0 0 1-4-4z" class="f-sun-soft" />
			<path d="M40 50h40M40 60h26" class="thin" />
		{:else if art === 'people'}
			<circle cx="44" cy="36" r="11" class="f-green-soft" />
			<circle cx="78" cy="38" r="9" class="f-sky" />
			<path d="M24 76c2-14 10-21 20-21s18 7 20 21M62 76c2-11 8-17 16-17s14 6 16 17" />
		{:else}
			<path d="M16 24h88v50H16z" class="f-card" />
			<path d="m18 26 42 28 42-28" />
			<circle cx="98" cy="22" r="8" class="f-brick" />
		{/if}
		<path d="M10 80c30-3 70 2 100-1" class="thin" />
	</svg>
	<h3>{title}</h3>
	{#if text}<p class="muted">{text}</p>{/if}
	{#if children}<div class="actions">{@render children()}</div>{/if}
</div>

<style>
	.empty {
		display: grid;
		justify-items: center;
		text-align: center;
		gap: 0.4rem;
		padding: 2rem 1rem;
		border: 2px dashed var(--line);
		border-radius: var(--wobble);
	}
	svg {
		width: 130px;
		height: auto;
		margin-bottom: 0.3rem;
	}
	svg :global(*) {
		stroke: var(--stroke);
		stroke-width: 2.2;
		stroke-linecap: round;
		stroke-linejoin: round;
		fill: none;
	}
	svg .thin {
		stroke-width: 1.5;
	}
	.f-card { fill: var(--card); }
	.f-sun { fill: var(--sun); }
	.f-sun-soft { fill: var(--sun-soft); }
	.f-brick { fill: var(--brick); }
	.f-brick-soft { fill: var(--brick-soft); }
	.f-green-soft { fill: var(--green-soft); }
	.f-sky { fill: var(--sky-soft); }
	h3 {
		font-size: 1.15rem;
	}
	p {
		max-width: 34ch;
	}
	.actions {
		margin-top: 0.6rem;
	}
</style>
