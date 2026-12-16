<script lang="ts">
	import { page } from '$app/state';
	import { api, atLeast, fmtDate, KIND_LABEL, STATUS_LABEL, type Ticket, type TicketKind } from '#lib/api.ts';
	import { session } from '#lib/session.svelte.ts';

	let tickets = $state<Ticket[]>([]);
	let kind = $state<'' | TicketKind>('');
	let showForm = $state(page.url.searchParams.has('nouveau'));
	let draft = $state({ kind: 'incident' as TicketKind, title: '', body: '', location: '', priority: 'normal', audience: 'all' });
	let error = $state('');

	const staff = $derived(atLeast(session.user, 'council'));
	const owner = $derived(atLeast(session.user, 'owner'));

	async function load() {
		tickets = await api.get<Ticket[]>(`/tickets${kind ? `?kind=${kind}` : ''}`);
	}
	$effect(() => {
		kind;
		load();
	});

	async function create(e: SubmitEvent) {
		e.preventDefault();
		error = '';
		try {
			await api.post('/tickets', { ...draft, location: draft.location || null });
			draft = { ...draft, title: '', body: '', location: '' };
			showForm = false;
			await load();
		} catch (err) {
			error = (err as Error).message;
		}
	}
</script>

<div class="row head">
	<h1>Tickets</h1>
	<button onclick={() => (showForm = !showForm)}>{showForm ? 'Annuler' : owner ? '+ Nouveau ticket' : 'Signaler un problème'}</button>
</div>

{#if showForm}
	<form class="card stack" onsubmit={create}>
		{#if owner}
			<div class="row">
				<label class="grow">
					Type
					<select bind:value={draft.kind}>
						{#each Object.entries(KIND_LABEL) as [k, label]}<option value={k}>{label}</option>{/each}
					</select>
				</label>
				<label class="grow">
					Visible par
					<select bind:value={draft.audience}>
						<option value="all">Tous (résidents inclus)</option>
						<option value="owners">Copropriétaires</option>
						{#if staff}<option value="council">Conseil syndical</option>{/if}
					</select>
				</label>
			</div>
		{/if}
		<label>Titre <input required bind:value={draft.title} placeholder="ex. Ampoule grillée au 1er étage" /></label>
		<label>Détails <textarea rows="4" bind:value={draft.body}></textarea></label>
		<div class="row">
			<label class="grow">Où ? <input bind:value={draft.location} placeholder="ex. Escalier 2, 1er étage" /></label>
			<label class="grow">
				Urgence
				<select bind:value={draft.priority}>
					<option value="low">Faible</option>
					<option value="normal">Normale</option>
					<option value="high">Haute</option>
					<option value="urgent">Urgente (fuite, sécurité…)</option>
				</select>
			</label>
		</div>
		{#if error}<p class="error">{error}</p>{/if}
		<button>Envoyer</button>
	</form>
{/if}

{#if owner}
	<div class="row filters">
		<button class:secondary={kind !== ''} onclick={() => (kind = '')}>Tous</button>
		{#each Object.entries(KIND_LABEL) as [k, label]}
			<button class:secondary={kind !== k} onclick={() => (kind = k as TicketKind)}>{label}</button>
		{/each}
	</div>
{/if}

<div class="stack">
	{#each tickets as t (t.id)}
		<a class="card ticket" href="/tickets/{t.id}" class:closed={t.status === 'done' || t.status === 'cancelled'}>
			<div class="row">
				<span class="badge">{KIND_LABEL[t.kind]}</span>
				<span class="badge" class:sun={t.status === 'waiting_syndic'}>{STATUS_LABEL[t.status]}</span>
				{#if t.priority === 'urgent' || t.priority === 'high'}<span class="badge prio">{t.priority === 'urgent' ? 'Urgent' : 'Prioritaire'}</span>{/if}
			</div>
			<strong class="title">{t.title}</strong>
			<span class="muted">
				{t.location ? `${t.location} · ` : ''}par {t.created_by_name} · mis à jour le {fmtDate(t.updated_at)}
				{t.comment_count ? ` · 💬 ${t.comment_count}` : ''}
			</span>
		</a>
	{:else}
		<p class="muted">Aucun ticket.</p>
	{/each}
</div>

<style>
	.head {
		justify-content: space-between;
	}
	.grow {
		flex: 1 1 200px;
	}
	.filters {
		margin: 1rem 0;
	}
	.filters button {
		padding: 0.25rem 0.75rem;
	}
	.ticket {
		display: grid;
		gap: 0.3rem;
		color: var(--ink);
		text-decoration: none;
	}
	.ticket.closed {
		opacity: 0.6;
	}
	.title {
		font-size: 1.1rem;
	}
	.prio {
		background: var(--danger);
		color: #fff;
	}
</style>
