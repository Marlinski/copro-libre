<script lang="ts">
	import { api, atLeast, type Document } from '#lib/api.ts';
	import { session } from '#lib/session.svelte.ts';
	import Icon from '#lib/components/Icon.svelte';
	import Empty from '#lib/components/Empty.svelte';

	let docs = $state<Document[]>([]);
	let loaded = $state(false);
	let query = $state('');
	let current = $state<string | null>(null);

	if (atLeast(session.user, 'owner'))
		api.get<Document[]>('/documents').then((d) => {
			docs = d;
			loaded = true;
		});

	/** « Facture/_20180101 » → catégorie « Factures », sous-dossier « 2018 » */
	const pretty = (seg: string) => {
		const y = seg.match(/^_?(\d{4})\d{4}$/);
		if (y) return y[1];
		return seg.replace(/^_+/, '').trim() || 'Divers';
	};
	const category = (d: Document) => {
		const top = pretty(d.folder.split('/')[0] ?? '');
		return top === 'Facture' ? 'Factures' : top;
	};
	const sub = (d: Document) => d.folder.split('/').slice(1).map(pretty).join(' › ');

	const q = $derived(query.trim().toLowerCase());
	const filtered = $derived(q ? docs.filter((d) => `${d.folder} ${d.title}`.toLowerCase().includes(q)) : docs);
	const categories = $derived.by(() => {
		const m = new Map<string, number>();
		for (const d of filtered) m.set(category(d), (m.get(category(d)) ?? 0) + 1);
		return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0], 'fr'));
	});
	const shown = $derived(current && categories.some(([c]) => c === current) ? current : (categories[0]?.[0] ?? null));
	/** Documents de la catégorie affichée, groupés par sous-dossier (années pour les factures, les plus récentes d'abord) */
	const groups = $derived.by(() => {
		const m = new Map<string, Document[]>();
		for (const d of filtered) if (category(d) === shown) m.set(sub(d), [...(m.get(sub(d)) ?? []), d]);
		const latest = (ds: Document[]) => ds.reduce((x, d) => (d.created_at > x ? d.created_at : x), '');
		return [...m.entries()].sort((a, b) =>
			a[1][0].ticket_id ? latest(b[1]).localeCompare(latest(a[1])) : b[0].localeCompare(a[0], 'fr')
		);
	});

	const size = (b: number) => (b > 1e6 ? `${(b / 1e6).toFixed(1).replace('.', ',')} Mo` : `${Math.max(1, Math.round(b / 1e3))} ko`);
	const kindOf = (d: Document) => (d.content_type.includes('pdf') ? 'PDF' : d.content_type.includes('sheet') || d.title.endsWith('.xlsx') ? 'Tableur' : d.content_type.startsWith('image/') ? 'Image' : 'Fichier');
	const title = (d: Document) => d.title.replace(/\.(pdf|xlsx?|docx?)$/i, '').replace(/^\d{12,}/, '').replace(/^\d{4} /, '').trim();
</script>

<header class="page-head">
	<div>
		<span class="eyebrow">Archives de la copropriété</span>
		<h1>Documents</h1>
		{#if loaded}<p class="lead muted">{docs.length} documents · procès-verbaux, contrats, diagnostics et factures, synchronisés depuis l'extranet du syndic.</p>{/if}
	</div>
	{#if atLeast(session.user, 'owner')}
		<label class="search">
			<Icon name="search" size={17} />
			<input type="search" placeholder="PV, contrat, facture EDF…" bind:value={query} aria-label="Rechercher un document" />
		</label>
	{/if}
</header>

{#if !atLeast(session.user, 'owner')}
	<Empty art="folder" title="Réservé aux copropriétaires" text="Les documents de la copropriété sont accessibles aux copropriétaires et au conseil syndical." />
{:else if loaded && !filtered.length}
	<Empty art="folder" title="Aucun document" text={q ? `Rien ne correspond à « ${query} ».` : 'Aucun document pour le moment.'} />
{:else}
	<div class="docs">
		<nav class="cats" aria-label="Catégories">
			{#each categories as [c, n] (c)}
				<button class:on={c === shown} onclick={() => (current = c)}>
					<Icon name="folder" size={16} />
					<span class="cname">{c}</span>
					<span class="n">{n}</span>
				</button>
			{/each}
		</nav>
		<div class="list">
			{#each groups as [g, items] (g)}
				{#if g}
					<h2 class="section-title">
						{g} <span class="count">{items.length}</span>
						{#if items[0].ticket_id}<a class="to-ticket" href="/tickets/{items[0].ticket_id}">Voir le sujet <Icon name="arrowRight" size={13} /></a>{/if}
					</h2>
				{/if}
				<ul class="rows">
					{#each items as d (d.id)}
						<li>
							<a href="/api/documents/{d.id}/file" target="_blank" rel="noopener">
								<Icon name="file" size={18} />
								<span class="t">{title(d)}</span>
								<span class="meta">{kindOf(d)} · {size(d.size_bytes)}</span>
								{#if d.visibility === 'council'}<span class="tag"><Icon name="lock" size={12} /> Conseil</span>{/if}
							</a>
						</li>
					{/each}
				</ul>
			{/each}
		</div>
	</div>
{/if}

<style>
	.to-ticket {
		margin-left: auto;
		display: inline-flex;
		align-items: center;
		gap: 0.25rem;
		font-size: 0.82rem;
		font-weight: 600;
		text-transform: none;
		letter-spacing: 0;
	}
	.docs {
		display: grid;
		grid-template-columns: 15rem 1fr;
		gap: 2.5rem;
		align-items: start;
	}
	.cats {
		position: sticky;
		top: 1.5rem;
		display: grid;
		border-top: 1px solid var(--stroke);
	}
	.cats button {
		display: flex;
		align-items: center;
		gap: 0.6rem;
		padding: 0.65rem 0.4rem;
		font: inherit;
		font-size: 0.92rem;
		text-align: left;
		color: var(--ink-2);
		background: none;
		border: none;
		border-bottom: 1px solid var(--line);
		cursor: pointer;
	}
	.cats button:hover {
		color: var(--ink);
		background: var(--card);
	}
	.cats button.on {
		color: var(--ink);
		font-weight: 600;
		background: var(--card);
		box-shadow: inset 3px 0 0 var(--brick);
	}
	.cname {
		flex: 1;
	}
	.n {
		font-size: 0.8rem;
		color: var(--muted);
		font-variant-numeric: tabular-nums;
	}
	.list :global(.section-title:first-child) {
		margin-top: 0;
	}
	.rows {
		list-style: none;
		margin: 0 0 0.5rem;
		padding: 0;
	}
	.rows a {
		display: flex;
		align-items: center;
		gap: 0.75rem;
		padding: 0.7rem 0.4rem;
		color: var(--ink);
		text-decoration: none;
	}
	.rows a:hover {
		background: var(--card);
	}
	.rows a:hover .t {
		text-decoration: underline;
		text-underline-offset: 3px;
	}
	.rows a > :global(svg) {
		color: var(--muted);
		flex: none;
	}
	.t {
		flex: 1;
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.meta {
		font-size: 0.8rem;
		color: var(--muted);
		white-space: nowrap;
	}
	.tag {
		display: inline-flex;
		align-items: center;
		gap: 0.25rem;
		font-size: 0.72rem;
		color: var(--muted);
		border: 1px solid var(--line);
		padding: 0.1rem 0.4rem;
	}
	@media (max-width: 860px) {
		.docs {
			grid-template-columns: 1fr;
			gap: 1rem;
		}
		.cats {
			position: static;
			display: flex;
			overflow-x: auto;
			border-top: none;
			gap: 0.4rem;
		}
		.cats button {
			flex: none;
			border: 1px solid var(--line);
			padding: 0.45rem 0.7rem;
		}
		.cname {
			flex: none;
		}
		.search {
			width: 100%;
		}
		.search input {
			min-width: 0;
			flex: 1;
		}
	}
</style>
