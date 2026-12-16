<script lang="ts">
	import { api } from '#lib/api.ts';
	import { session } from '#lib/session.svelte.ts';
	import type { Site } from '#lib/components/Site3D.svelte';

	let site = $state<Site | null>(null);
	let missing = $state(false);
	api.get<Site>('/site').then((s) => (site = s)).catch(() => (missing = true));

	const ROLE = {
		copro: { label: 'Copropriété', note: 'Parcelle(s) appartenant au syndicat des copropriétaires.' },
		asa: { label: 'ASA / voirie partagée', note: "Gérée par l'association syndicale avec les riverains : hors copropriété." },
		passage: { label: 'Droit de passage', note: 'Servitude : passage autorisé, sans propriété.' }
	} as const;
	const area = (f: [number, number][]) => Math.abs(f.reduce((s, p, i) => s + p[0] * f[(i + 1) % f.length][1] - f[(i + 1) % f.length][0] * p[1], 0)) / 2;
	// l'immeuble principal = le plus grand bâtiment de la copropriété (pas une annexe ni un garage)
	const b = $derived(site?.buildings.filter((x) => x.copro && !x.annex).sort((x, y) => area(y.footprint) - area(x.footprint))[0]);
	const parcelArea = $derived(site?.parcels.filter((p) => p.role === 'copro').reduce((s, p) => s + p.area, 0) ?? 0);
	const surface = $derived.by(() => {
		return b ? Math.round(area(b.footprint)) : 0;
	});
	const SIZE = 300;
	const proj = (p: [number, number]) => {
		const R = site!.radius * 0.75;
		return `${((p[0] + R) / (2 * R)) * SIZE},${((R - p[1]) / (2 * R)) * SIZE}`;
	};
</script>

<header class="page-head">
	<div>
		<span class="eyebrow">Carnet d'identité</span>
		<h1>{session.copro.name}</h1>
		{#if site}<p class="muted">{site.address}</p>{/if}
	</div>
</header>

{#if missing}
	<p class="muted">Le carnet est construit à partir des données publiques. Il n'a pas encore été généré pour cette copropriété.</p>
{:else if site && b}
	<div class="grid">
		<section>
			<div class="rule-head"><h2>L'immeuble</h2></div>
			<dl class="facts">
				<div><dt>Hauteur mesurée</dt><dd>{b.height} m</dd><span class="src">IGN LiDAR HD</span></div>
				{#if b.floors}<div><dt>Niveaux</dt><dd>{b.floors}</dd><span class="src">IGN BD TOPO</span></div>{/if}
				{#if b.dwellings}<div><dt>Logements</dt><dd>{b.dwellings}</dd><span class="src">IGN BD TOPO</span></div>{/if}
				{#if b.year}<div><dt>Construit vers</dt><dd>{b.year}</dd><span class="src">IGN BD TOPO</span></div>{/if}
				<div><dt>Emprise au sol</dt><dd>{surface} m²</dd><span class="src">{b.roof ? 'IGN LiDAR HD' : 'IGN BD TOPO'}</span></div>
				<div><dt>Terrain</dt><dd>{parcelArea} m²</dd><span class="src">Cadastre</span></div>
			</dl>

			<div class="rule-head"><h2>Parcelles</h2></div>
			<ul class="parcels">
				{#each site.parcels as p (p.ref)}
					<li>
						<i class="sw {p.role}"></i>
						<div>
							<strong>{p.ref}</strong> · {ROLE[p.role].label} · {p.area} m²
							<p class="muted small">{ROLE[p.role].note}</p>
						</div>
					</li>
				{/each}
			</ul>

			{#if site.notes?.length}
				<div class="rule-head"><h2>Notes</h2></div>
				{#each site.notes as n (n.title)}
					<article class="note">
						<h3>{n.title}</h3>
						<p>{n.body}</p>
					</article>
				{/each}
			{/if}
		</section>

		<aside>
			<div class="rule-head"><h2>Plan masse</h2></div>
			<svg viewBox="0 0 {SIZE} {SIZE}" class="plan" role="img" aria-label="Plan masse">
				{#each site.buildings.filter((x) => !x.copro) as x (x.id)}
					<polygon points={x.footprint.map(proj).join(' ')} class="ctx" />
				{/each}
				{#each site.parcels as p (p.ref)}
					<polygon points={p.polygon.map(proj).join(' ')} class="p-{p.role}" />
				{/each}
				<polygon points={b.footprint.map(proj).join(' ')} class="bat" />
				<text x={SIZE - 14} y="22" class="north">N</text>
				<path d="M{SIZE - 10} 30 l0 22 M{SIZE - 14} 36 l4 -6 l4 6" class="north-arrow" />
			</svg>

			<div class="rule-head"><h2>Sources ouvertes</h2></div>
			<ul class="sources">
				{#each site.sources as s (s.name)}
					<li><a href={s.url} target="_blank" rel="noreferrer">{s.name}</a><span class="muted small">{s.use}</span></li>
				{/each}
			</ul>
		</aside>
	</div>
{/if}

<style>
	.grid {
		display: grid;
		grid-template-columns: minmax(0, 1fr) 340px;
		gap: 2.6rem;
		align-items: start;
	}
	section,
	aside {
		display: grid;
		gap: 1rem;
	}
	.facts {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
		gap: 1.4rem 1.6rem;
		margin: 0.4rem 0 1.4rem;
	}
	.facts div {
		display: grid;
		gap: 0.1rem;
	}
	dt {
		font-size: 0.75rem;
		letter-spacing: 0.1em;
		text-transform: uppercase;
		color: var(--muted);
	}
	dd {
		margin: 0;
		font-family: var(--font-display);
		font-size: 1.8rem;
		line-height: 1.1;
	}
	.src {
		font-size: 0.75rem;
		color: var(--muted);
		font-style: italic;
	}
	.parcels,
	.sources {
		list-style: none;
		padding: 0;
		margin: 0 0 1.2rem;
		display: grid;
		gap: 0.8rem;
	}
	.parcels li {
		display: flex;
		gap: 0.7rem;
		align-items: flex-start;
	}
	.sw {
		width: 0.9rem;
		height: 0.9rem;
		margin-top: 0.3rem;
		flex: none;
	}
	.sw.copro {
		background: #1f4d3a;
		opacity: 0.5;
	}
	.sw.asa {
		background: #3d5a80;
		opacity: 0.6;
	}
	.sw.passage {
		background: #b28a2e;
		opacity: 0.7;
	}
	.note {
		border-left: 2px solid var(--sun);
		padding: 0.2rem 0 0.2rem 1rem;
		display: grid;
		gap: 0.3rem;
	}
	.note p {
		color: var(--ink-2);
		white-space: pre-line;
	}
	.sources li {
		display: grid;
	}
	.plan {
		width: 100%;
		background: var(--card);
		border: 1px solid var(--rule);
		margin-bottom: 1.2rem;
	}
	.plan .ctx {
		fill: none;
		stroke: var(--rule);
	}
	.plan .p-copro {
		fill: rgb(31 77 58 / 0.12);
		stroke: #1f4d3a;
	}
	.plan .p-asa {
		fill: rgb(61 90 128 / 0.18);
		stroke: #3d5a80;
	}
	.plan .p-passage {
		fill: rgb(178 138 46 / 0.25);
		stroke: #b28a2e;
		stroke-dasharray: 3 2;
	}
	.plan .bat {
		fill: var(--ink);
		fill-opacity: 0.8;
	}
	.north {
		font: 600 11px var(--font-body);
		fill: var(--ink);
		text-anchor: middle;
	}
	.north-arrow {
		stroke: var(--ink);
		fill: none;
	}
	@media (max-width: 1000px) {
		.grid {
			grid-template-columns: 1fr;
		}
	}
</style>
