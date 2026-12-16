<script lang="ts">
	// Lots de la copropriété (état descriptif de division) et rattachement des personnes.
	// Réservé au conseil syndical et aux admins (le serveur vérifie les droits).
	import { api, atLeast } from '#lib/api.ts';
	import { session } from '#lib/session.svelte.ts';
	import Person from '#lib/components/Person.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import { RELATION_FR, type LotInfo } from '#lib/components/Maquette3D.svelte';

	interface Member {
		id: string;
		display_name: string;
		status: string;
	}

	const KIND_FR: Record<string, string> = {
		appartement: 'Appartements',
		cave: 'Caves',
		garage: 'Garages',
		parking: 'Places de parking',
		autre: 'Autres lots'
	};

	let lots = $state<LotInfo[]>([]);
	let members = $state<Member[]>([]);
	let error = $state('');
	let message = $state('');
	let filter = $state('');
	let open = $state<string | null>(null);
	let draft = $state({ user_id: '', relation: 'owner', since: '' });

	const isAdmin = $derived(atLeast(session.user, 'admin'));

	async function load() {
		try {
			[lots, members] = await Promise.all([api.get<LotInfo[]>('/lots'), api.get<Member[]>('/admin/users')]);
			members = members.filter((m) => m.status === 'active');
		} catch (e) {
			error = (e as Error).message;
		}
	}
	// la session peut arriver après le premier rendu (chargement direct de la page)
	let loaded = false;
	$effect(() => {
		const ok = atLeast(session.user, 'council');
		if (ok && !loaded) {
			loaded = true;
			load();
		}
	});

	// lot visé par l'ancre (#lot-12, depuis la maquette)
	$effect(() => {
		const n = location.hash.match(/^#lot-(.+)$/)?.[1];
		if (n && lots.length) open = lots.find((l) => l.number === decodeURIComponent(n))?.id ?? null;
	});

	async function importLots() {
		message = '';
		try {
			const r = await api.post<{ imported: number }>('/lots/import');
			message = `${r.imported} lots importés depuis site/lots.json`;
			await load();
		} catch (e) {
			message = (e as Error).message;
		}
	}

	async function add(lot: LotInfo, e: SubmitEvent) {
		e.preventDefault();
		if (!draft.user_id) return;
		await api.post(`/lots/${lot.id}/occupants`, { user_id: draft.user_id, relation: draft.relation, since: draft.since || null });
		draft = { user_id: '', relation: draft.relation, since: '' };
		await load();
	}

	async function remove(lot: LotInfo, userId: string, relation: string) {
		await api.del(`/lots/${lot.id}/occupants/${userId}/${relation}`);
		await load();
	}

	const shown = $derived(
		lots.filter((l) => {
			const q = filter.trim().toLowerCase();
			if (!q) return true;
			return [l.number, l.label, l.floor ?? '', l.stair ?? '', ...l.occupants.map((o) => o.display_name)].join(' ').toLowerCase().includes(q);
		})
	);
	const groups = $derived(
		Object.keys(KIND_FR)
			.map((k) => ({ kind: k, items: shown.filter((l) => l.kind === k) }))
			.filter((g) => g.items.length)
	);
</script>

<header class="page-head">
	<div>
		<span class="eyebrow">État descriptif de division</span>
		<h1>Lots</h1>
		<p class="lead muted">
			Qui occupe quoi. Sur la maquette, chacun voit les occupants de ses propres lots, et seulement « occupé » ailleurs ;
			le conseil syndical voit tout.
		</p>
	</div>
	<div class="row tools">
		<label class="search">
			<Icon name="search" size={17} />
			<input type="search" placeholder="Numéro, étage, nom…" bind:value={filter} aria-label="Filtrer les lots" />
		</label>
		{#if isAdmin}
			<button class="btn ghost sm" onclick={importLots}><Icon name="download" size={15} /> Importer lots.json</button>
		{/if}
	</div>
</header>

{#if error}<p class="error">{error}</p>{/if}
{#if message}<p class="muted small">{message}</p>{/if}

{#if !lots.length && !error}
	<p class="muted">Aucun lot. Un admin peut les importer depuis <code>site/lots.json</code> (voir docs/maquette.md).</p>
{/if}

{#each groups as g (g.kind)}
	<h2 class="section-title">{KIND_FR[g.kind]} <span class="count">{g.items.length} · {g.items.filter((l) => l.occupants.length).length} renseigné{g.items.filter((l) => l.occupants.length).length > 1 ? 's' : ''}</span></h2>
	<ul class="rows">
		{#each g.items as l (l.id)}
			<li class="lot" id="lot-{l.number}" class:focus={open === l.id}>
				<div class="line">
					<span class="num">{l.number}</span>
					<div class="what">
						<span class="label">{l.label}</span>
						<span class="meta">
							{[l.building && `Bât. ${l.building}`, l.stair && `escalier ${l.stair}`, l.floor].filter(Boolean).join(' · ')}{#if l.tantiemes}<span class="tt">{l.tantiemes} / 10 000</span>{/if}
						</span>
						{#if l.note}<span class="note">{l.note}</span>{/if}
					</div>
					<div class="occ">
						{#each l.occupants as o (o.user_id + o.relation)}
							<span class="who">
								<Person name={o.display_name} label={RELATION_FR[o.relation] + (o.since ? ` depuis ${o.since}` : '')} full />
								<button class="x" onclick={() => remove(l, o.user_id, o.relation)} aria-label="Détacher {o.display_name}" title="Détacher"><Icon name="x" size={13} /></button>
							</span>
						{:else}
							<span class="none">Non renseigné</span>
						{/each}
					</div>
					<button class="btn ghost sm" onclick={() => (open = open === l.id ? null : l.id)}>
						{#if open === l.id}Fermer{:else}<Icon name="plus" size={14} /> Rattacher{/if}
					</button>
				</div>
				{#if open === l.id}
					<form class="add" onsubmit={(e) => add(l, e)}>
						<select bind:value={draft.user_id} required aria-label="Membre">
							<option value="">Choisir un membre…</option>
							{#each members as m (m.id)}<option value={m.id}>{m.display_name}</option>{/each}
						</select>
						<select bind:value={draft.relation} aria-label="Relation">
							{#each Object.entries(RELATION_FR) as [r, label] (r)}<option value={r}>{label}</option>{/each}
						</select>
						<input type="date" bind:value={draft.since} aria-label="Depuis" title="Depuis (facultatif)" />
						<button class="btn sm" type="submit"><Icon name="check" size={14} /> Rattacher</button>
					</form>
				{/if}
			</li>
		{/each}
	</ul>
{/each}

<style>
	.tools {
		gap: 0.6rem;
		flex-wrap: wrap;
	}
	.rows {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	.lot {
		padding: 0.75rem 0.3rem;
		scroll-margin-top: 5rem;
	}
	.lot.focus {
		background: var(--card);
		box-shadow: inset 3px 0 0 var(--brick);
	}
	.line {
		display: grid;
		grid-template-columns: 3rem minmax(14rem, 1.3fr) 1.7fr auto;
		gap: 1rem;
		align-items: center;
	}
	.num {
		font-family: var(--font-display);
		font-size: 1.5rem;
		line-height: 1;
		color: var(--ink);
		font-variant-numeric: tabular-nums;
	}
	.what {
		display: grid;
		gap: 0.15rem;
		min-width: 0;
	}
	.label {
		font-weight: 600;
	}
	.meta,
	.note {
		font-size: 0.82rem;
		color: var(--muted);
	}
	.tt {
		margin-left: 0.5rem;
		padding-left: 0.5rem;
		border-left: 1px solid var(--line);
		font-variant-numeric: tabular-nums;
	}
	.occ {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem 1.2rem;
		align-items: center;
	}
	.none {
		font-size: 0.85rem;
		color: var(--muted);
		font-style: italic;
	}
	.who {
		display: inline-flex;
		align-items: center;
		gap: 0.2rem;
	}
	.x {
		display: inline-grid;
		place-items: center;
		width: 1.5rem;
		height: 1.5rem;
		border: none;
		background: none;
		color: var(--muted);
		cursor: pointer;
		opacity: 0;
		transition: opacity 0.15s;
	}
	.who:hover .x,
	.x:focus-visible {
		opacity: 1;
	}
	.x:hover {
		color: var(--brick);
	}
	.add {
		display: flex;
		flex-wrap: wrap;
		gap: 0.5rem;
		margin: 0.8rem 0 0.2rem 4rem;
	}
	.add select,
	.add input {
		width: auto;
	}
	@media (max-width: 860px) {
		.line {
			grid-template-columns: 2.4rem 1fr auto;
		}
		.occ {
			grid-column: 2 / -1;
		}
		.add {
			margin-left: 0;
		}
		.x {
			opacity: 1;
		}
	}
</style>
