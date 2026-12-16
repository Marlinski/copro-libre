<script lang="ts">
	import { page } from '$app/state';
	import { goto } from '$app/navigation';
	import { api, atLeast, KIND_LABEL, type Ticket, type TicketKind } from '#lib/api.ts';
	import { session } from '#lib/session.svelte.ts';
	import { KIND_ICON, isClosed } from '#lib/ui.ts';
	import TicketCard from '#lib/components/TicketCard.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import Empty from '#lib/components/Empty.svelte';

	let tickets = $state<Ticket[]>([]);
	let loaded = $state(false);
	let q = $state('');

	const isOwner = $derived(atLeast(session.user, 'owner'));
	const assignee = $derived(page.url.searchParams.get('assignee') ?? '');
	const status = $derived(page.url.searchParams.get('status') ?? '');
	const kind = $derived((page.url.searchParams.get('kind') ?? '') as TicketKind | '');
	const showClosed = $derived(page.url.searchParams.get('fermes') === '1');

	$effect(() => {
		const qs = new URLSearchParams();
		if (assignee) qs.set('assignee', assignee);
		if (status) qs.set('status', status);
		if (kind) qs.set('kind', kind);
		loaded = false;
		api.get<Ticket[]>(`/tickets?${qs}`).then((r) => {
			tickets = r;
			loaded = true;
		});
	});

	function setParam(key: string, value: string) {
		const u = new URL(page.url.href);
		for (const k of ['assignee', 'status']) if (key === 'view') u.searchParams.delete(k);
		if (key === 'view') {
			if (value === 'me') u.searchParams.set('assignee', 'me');
			if (value === 'none') u.searchParams.set('assignee', 'none');
			if (value === 'syndic') u.searchParams.set('status', 'waiting_syndic');
		} else if (value) u.searchParams.set(key, value);
		else u.searchParams.delete(key);
		goto(u.pathname + u.search, { replace: true });
	}

	const view = $derived(assignee === 'me' ? 'me' : assignee === 'none' ? 'none' : status === 'waiting_syndic' ? 'syndic' : '');
	const views = [
		{ id: '', label: 'Tous', icon: 'list' },
		{ id: 'me', label: 'Les miens', icon: 'check' },
		{ id: 'none', label: 'Sans responsable', icon: 'userPlus' },
		{ id: 'syndic', label: 'Attente syndic', icon: 'building' }
	];

	const filtered = $derived(
		tickets.filter((t) => !q || (t.title + ' ' + t.body + ' ' + (t.location ?? '')).toLowerCase().includes(q.toLowerCase()))
	);
	const openT = $derived(filtered.filter((t) => !isClosed(t.status)));
	const closedT = $derived(filtered.filter((t) => isClosed(t.status)));
</script>

<div class="page-head">
	<div>
		<span class="eyebrow">Le suivi de l'immeuble</span>
		<h1>Sujets & signalements</h1>
	</div>
	<div class="row">
		<a class="btn brick" href="/tickets/nouveau?type=incident"><Icon name="wrench" size={18} /> Signaler</a>
		{#if isOwner}<a class="btn" href="/tickets/nouveau"><Icon name="plus" size={18} /> Nouveau sujet</a>{/if}
	</div>
</div>

<div class="toolbar">
	{#if isOwner}
		<div class="seg" role="tablist">
			{#each views as v (v.id)}
				<button role="tab" aria-selected={view === v.id} class:on={view === v.id} onclick={() => setParam('view', v.id)}>
					<Icon name={v.icon} size={16} /> {v.label}
				</button>
			{/each}
		</div>
	{/if}
	<div class="row filters">
		<select value={kind} onchange={(e) => setParam('kind', e.currentTarget.value)} aria-label="Type">
			<option value="">Tous les types</option>
			{#each Object.entries(KIND_LABEL) as [k, l] (k)}<option value={k}>{l}</option>{/each}
		</select>
		<label class="search">
			<Icon name="search" size={18} />
			<input bind:value={q} placeholder="Rechercher…" aria-label="Rechercher" />
		</label>
	</div>
</div>

{#if kind}
	<p class="muted small kind-note"><Icon name={KIND_ICON[kind]} size={15} /> Filtre : {KIND_LABEL[kind]} · <button class="linklike" onclick={() => setParam('kind', '')}>retirer</button></p>
{/if}

{#if !loaded}
	<div class="stack"><div class="sk"></div><div class="sk"></div><div class="sk"></div></div>
{:else if openT.length === 0 && closedT.length === 0}
	<Empty art={view === 'me' ? 'tools' : 'board'} title={view === 'me' ? 'Vous ne portez aucun sujet' : 'Aucun sujet ici'} text={view === 'me' ? "Parcourez les sujets sans responsable et prenez-en un." : 'Rien à afficher avec ces filtres.'}>
		{#if view === 'me'}<button class="btn sun" onclick={() => setParam('view', 'none')}>Voir les sujets libres</button>{/if}
	</Empty>
{:else}
	<p class="count muted small">{openT.length} ouvert{openT.length > 1 ? 's' : ''}{closedT.length ? ` · ${closedT.length} terminé${closedT.length > 1 ? 's' : ''}` : ''}</p>
	<div class="stack">
		{#each openT as t (t.id)}<TicketCard ticket={t} />{/each}
	</div>
	{#if closedT.length}
		<button class="closed-toggle linklike" onclick={() => setParam('fermes', showClosed ? '' : '1')}>
			{showClosed ? 'Masquer' : 'Afficher'} les {closedT.length} sujets terminés
		</button>
		{#if showClosed}
			<div class="stack">{#each closedT as t (t.id)}<TicketCard ticket={t} />{/each}</div>
		{/if}
	{/if}
{/if}

<style>
	.toolbar {
		display: flex;
		flex-wrap: wrap;
		gap: 0.8rem;
		justify-content: space-between;
		align-items: center;
		margin-bottom: 1.2rem;
	}
	.filters select {
		width: auto;
	}
	.kind-note {
		display: flex;
		align-items: center;
		gap: 0.3rem;
		margin-bottom: 0.8rem;
	}
	.count {
		margin-bottom: 0.6rem;
	}
	.closed-toggle {
		display: block;
		margin: 1.5rem auto 1rem;
	}
	.sk {
		height: 5.5rem;
		border-radius: var(--wobble);
		background: var(--card-2);
		animation: pulse 1s ease-in-out infinite alternate;
	}
	@keyframes pulse {
		to { opacity: 0.5; }
	}
</style>
