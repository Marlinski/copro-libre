<script lang="ts">
	import { page } from '$app/state';
	import { api, atLeast, fmtDate, KIND_LABEL, STATUS_LABEL, type Comment, type Ticket, type TicketStatus } from '#lib/api.ts';
	import { session } from '#lib/session.svelte.ts';

	let ticket = $state<Ticket | null>(null);
	let comments = $state<Comment[]>([]);
	let reply = $state('');
	let error = $state('');

	const staff = $derived(atLeast(session.user, 'council'));

	async function load() {
		try {
			const d = await api.get<{ ticket: Ticket; comments: Comment[] }>(`/tickets/${page.params.id}`);
			ticket = d.ticket;
			comments = d.comments;
		} catch (e) {
			error = (e as Error).message;
		}
	}
	load();

	async function setStatus(status: TicketStatus) {
		await api.patch(`/tickets/${page.params.id}`, { status });
		await load();
	}

	async function send(e: SubmitEvent) {
		e.preventDefault();
		if (!reply.trim()) return;
		await api.post(`/tickets/${page.params.id}/comments`, { body: reply });
		reply = '';
		await load();
	}
</script>

<a href="/tickets">← Tous les tickets</a>

{#if error}
	<p class="error">{error}</p>
{:else if ticket}
	<h1>{ticket.title}</h1>
	<div class="row">
		<span class="badge">{KIND_LABEL[ticket.kind]}</span>
		<span class="badge" class:sun={ticket.status === 'waiting_syndic'}>{STATUS_LABEL[ticket.status]}</span>
		<span class="muted">ouvert par {ticket.created_by_name} le {fmtDate(ticket.created_at)}</span>
	</div>
	{#if ticket.location}<p><strong>Où :</strong> {ticket.location}</p>{/if}
	{#if ticket.source}<p class="muted">Origine : {ticket.source}</p>{/if}
	{#if ticket.body}<p class="body card">{ticket.body}</p>{/if}

	{#if staff}
		<div class="row status">
			<span class="muted">Changer le statut :</span>
			{#each Object.entries(STATUS_LABEL) as [s, label]}
				<button class="secondary" disabled={ticket.status === s} onclick={() => setStatus(s as TicketStatus)}>{label}</button>
			{/each}
		</div>
	{/if}

	<h2>Discussion</h2>
	<div class="stack">
		{#each comments as c (c.id)}
			<div class="card comment">
				<span class="muted">{c.author_name} · {fmtDate(c.created_at)}</span>
				<p class="body">{c.body}</p>
			</div>
		{:else}
			<p class="muted">Pas encore de message.</p>
		{/each}
		<form class="stack" onsubmit={send}>
			<textarea rows="3" bind:value={reply} placeholder="Ajouter un message…"></textarea>
			<button>Envoyer</button>
		</form>
	</div>
{/if}

<style>
	.body {
		white-space: pre-line;
		margin: 0.5rem 0;
	}
	.status {
		margin: 1rem 0;
	}
	.status button {
		padding: 0.2rem 0.6rem;
		font-size: 0.9rem;
	}
	.comment .body {
		margin: 0.25rem 0 0;
	}
</style>
