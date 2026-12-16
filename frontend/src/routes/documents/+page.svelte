<script lang="ts">
	import { api, atLeast, type Document } from '#lib/api.ts';
	import { session } from '#lib/session.svelte.ts';

	let docs = $state<Document[]>([]);
	let query = $state('');
	let open = $state<Record<string, boolean>>({});

	if (atLeast(session.user, 'owner')) api.get<Document[]>('/documents').then((d) => (docs = d));

	const filtered = $derived(
		query.trim()
			? docs.filter((d) => `${d.folder} ${d.title}`.toLowerCase().includes(query.trim().toLowerCase()))
			: docs
	);
	const folders = $derived.by(() => {
		const map = new Map<string, Document[]>();
		for (const d of filtered) map.set(d.folder, [...(map.get(d.folder) ?? []), d]);
		return [...map.entries()];
	});

	const size = (b: number) => (b > 1e6 ? `${(b / 1e6).toFixed(1)} Mo` : `${Math.round(b / 1e3)} ko`);
</script>

<h1>Documents</h1>
{#if !atLeast(session.user, 'owner')}
	<p class="muted">Les documents de la copropriété sont réservés aux copropriétaires.</p>
{:else}
	<input type="search" placeholder="Rechercher (PV, contrat, facture EDF…)" bind:value={query} />
	<p class="muted">{filtered.length} document(s) · dont ceux synchronisés depuis l'extranet du syndic</p>
	<div class="stack">
		{#each folders as [folder, items] (folder)}
			<section class="card">
				<button class="link folder" onclick={() => (open[folder] = !open[folder])}>
					{open[folder] || query ? '📂' : '📁'} {folder.replaceAll('/', ' › ') || 'Divers'} <span class="muted">({items.length})</span>
				</button>
				{#if open[folder] || query}
					<ul>
						{#each items as d (d.id)}
							<li>
								<a href="/api/documents/{d.id}/file" target="_blank" rel="noopener">{d.title}</a>
								<span class="muted">· {size(d.size_bytes)}</span>
							</li>
						{/each}
					</ul>
				{/if}
			</section>
		{/each}
	</div>
{/if}

<style>
	.folder {
		font-weight: 700;
		font-size: 1.05rem;
		text-align: left;
	}
	ul {
		margin: 0.5rem 0 0;
		padding-left: 1.2rem;
	}
	li {
		margin: 0.2rem 0;
	}
</style>
