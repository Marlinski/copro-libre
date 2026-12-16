<script lang="ts" module>
	// Palette des bulles (fixe : même rendu en thème clair et sombre).
	export const AVATAR_COLORS: Record<string, { bg: string; fg: string; label: string }> = {
		sun: { bg: '#efb33f', fg: '#2a1f05', label: 'Soleil' },
		green: { bg: '#3f9a6e', fg: '#ffffff', label: 'Jardin' },
		sky: { bg: '#5b93c4', fg: '#ffffff', label: 'Loire' },
		brick: { bg: '#d4663f', fg: '#ffffff', label: 'Brique' },
		plum: { bg: '#8a66b0', fg: '#ffffff', label: 'Glycine' },
		sand: { bg: '#e6d3ad', fg: '#3a2e17', label: 'Tuffeau' },
		mint: { bg: '#9ed9c0', fg: '#173a2c', label: 'Menthe' },
		rose: { bg: '#f2a7b5', fg: '#4a1b25', label: 'Pivoine' }
	};
	export const COLOR_KEYS = Object.keys(AVATAR_COLORS);

	export function hashName(s: string) {
		let h = 2166136261;
		for (const c of s.trim().toLowerCase()) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
		return h >>> 0;
	}
	export const defaultColor = (name: string) => COLOR_KEYS[hashName(name) % COLOR_KEYS.length];
</script>

<script lang="ts">
	import { initials } from '#lib/ui.ts';
	import { people } from '#lib/session.svelte.ts';

	// Par défaut : initiales sur la couleur de la personne. Elle peut choisir un emoji ou un bonhomme dessiné.
	// `avatar` / `color` forcent un rendu (aperçu dans le profil).
	let {
		name,
		size = 2.2,
		avatar,
		color
	}: { name: string; size?: number; avatar?: string | null; color?: string | null } = $props();

	const info = $derived(people.byName[name]);
	const av = $derived(avatar !== undefined ? avatar : (info?.avatar ?? null));
	const col = $derived(AVATAR_COLORS[(color !== undefined ? color : info?.avatar_color) ?? ''] ?? AVATAR_COLORS[defaultColor(name)]);
	const emoji = $derived(av?.startsWith('emoji:') ? av.slice(6) : null);

	// Bonhomme dessiné, déterministe (même personne = même tête).
	const SKIN = ['#f6d7b8', '#e8b98f', '#c68e62', '#9a643f', '#f1c9a5', '#704a2e'];
	const HAIR = ['#2b2420', '#6b4426', '#c98b3c', '#a33d22', '#3f3a52', '#e8e0cf'];
	const d = $derived.by(() => {
		const h = hashName(name);
		const pick = (n: number, shift: number) => (h >>> shift) % n;
		return { skin: SKIN[pick(6, 3)], hair: HAIR[pick(6, 6)], hs: pick(5, 9), eyes: pick(3, 12), mouth: pick(3, 15), extra: pick(5, 18) };
	});
</script>

<span class="av" style="--s:{size}rem; --bg:{col.bg}; --fg:{col.fg}" title={name} role="img" aria-label={name}>
	{#if emoji}
		<span class="emoji">{emoji}</span>
	{:else if av === 'doodle'}
		<svg viewBox="0 0 40 40">
			{#if d.hs === 2}<path d="M9 22c-2-11 4-17 11-17s13 6 11 17l1 9H8z" fill={d.hair} />{/if}
			{#if d.hs === 4}<circle cx="20" cy="7.5" r="4.5" fill={d.hair} />{/if}
			<path d="M8 41c1-7 6-10 12-10s11 3 12 10z" fill="#fffdf8" />
			<ellipse cx="20" cy="20" rx="10" ry="11" fill={d.skin} />
			{#if d.hs === 0}
				<path d="M10 18c0-7 5-10 10-10s10 3 10 10c-4-1-7-3-9-6-2 3-6 5-11 6z" fill={d.hair} />
			{:else if d.hs === 1}
				<path d="M10.5 15c2-6 7-8 12-7 4 1 7 4 7 8-5 0-10-1-13-4-1 2-3 3-6 3z" fill={d.hair} />
			{:else}
				<path d="M10 17c1-6 5-9 10-9s9 3 10 9c-6-1-9-3-10-5-1 2-4 4-10 5z" fill={d.hair} />
			{/if}
			{#if d.extra === 1}<path d="M9 13c2-5 7-7 12-6 5 1 9 3 10 6-7 1-15 1-22 0z" fill="#d4663f" />{/if}
			{#if d.eyes === 0}
				<circle cx="16" cy="20" r="1.3" class="ink" /><circle cx="24" cy="20" r="1.3" class="ink" />
			{:else if d.eyes === 1}
				<path d="M14.5 20.5q1.5-2 3 0M22.5 20.5q1.5-2 3 0" />
			{:else}
				<circle cx="16" cy="20" r="1.3" class="ink" /><path d="M22.5 20.3h3" />
			{/if}
			{#if d.extra === 2}<circle cx="16" cy="20" r="3.4" class="glass" /><circle cx="24" cy="20" r="3.4" class="glass" /><path d="M19.4 20h1.2" />{/if}
			{#if d.extra === 3}
				<circle cx="13.5" cy="24" r="1.8" fill="#d4663f" opacity=".35" stroke="none" />
				<circle cx="26.5" cy="24" r="1.8" fill="#d4663f" opacity=".35" stroke="none" />
			{/if}
			{#if d.mouth === 0}
				<path d="M16.5 25q3.5 3 7 0" />
			{:else if d.mouth === 1}
				<path d="M16.5 24.6q3.5 4.5 7 0z" fill="#fff" />
			{:else}
				<path d="M18 25.5q2 1.2 4 0" />
			{/if}
			{#if d.extra === 4}<path d="M16 23.3q2-1.4 4 0 2-1.4 4 0" stroke-width="1.8" />{/if}
			<ellipse cx="20" cy="20" rx="10" ry="11" fill="none" />
		</svg>
	{:else}
		<span class="ini">{initials(name)}</span>
	{/if}
</span>

<style>
	.av {
		width: var(--s);
		height: var(--s);
		flex: none;
		display: inline-grid;
		place-items: center;
		border-radius: 47% 53% 50% 50% / 53% 47% 53% 47%;
		border: 2px solid var(--stroke);
		background: var(--bg);
		color: var(--fg);
		overflow: hidden;
		vertical-align: middle;
		user-select: none;
	}
	.ini {
		font-family: var(--font-hand);
		font-weight: 700;
		font-size: calc(var(--s) * 0.52);
		line-height: 1;
		transform: rotate(-4deg) translateY(-0.03em);
		letter-spacing: -0.02em;
	}
	.emoji {
		font-size: calc(var(--s) * 0.56);
		line-height: 1;
	}
	svg {
		width: 100%;
		height: 100%;
		display: block;
	}
	svg :global(path),
	svg :global(ellipse),
	svg :global(circle) {
		stroke: #1f2c30;
		stroke-width: 1.4;
		stroke-linecap: round;
		stroke-linejoin: round;
	}
	svg :global(path:not([fill])) {
		fill: none;
	}
	svg :global(.ink) {
		fill: #1f2c30;
		stroke: none;
	}
	svg :global(.glass) {
		fill: rgb(255 255 255 / 0.25);
		stroke-width: 1.2;
	}
</style>
