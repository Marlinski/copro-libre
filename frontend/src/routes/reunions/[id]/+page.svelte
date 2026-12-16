<script lang="ts">
	import { page } from '$app/state';
	import { api, type Meeting, type Ticket } from '#lib/api.ts';
	import { isClosed } from '#lib/ui.ts';
	import TicketCard from '#lib/components/TicketCard.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import Empty from '#lib/components/Empty.svelte';
	import Avatar from '#lib/components/Avatar.svelte';

	let m = $state<Meeting | null>(null);
	let tickets = $state<Ticket[]>([]);
	let showNotes = $state(false);

	$effect(() => {
		const id = page.params.id;
		Promise.all([api.get<Meeting>(`/meetings/${id}`), api.get<Ticket[]>(`/tickets?meeting=${id}`)]).then(([a, b]) => {
			m = a;
			tickets = b;
		});
	});

	const free = $derived(tickets.filter((t) => !t.assignee_id && !isClosed(t.status)));
	const taken = $derived(tickets.filter((t) => t.assignee_id && !isClosed(t.status)));
	const closed = $derived(tickets.filter((t) => isClosed(t.status)));
	const attendees = $derived(m?.attendees ? m.attendees.split(',').map((s) => s.trim()).filter(Boolean) : []);
</script>

<a class="back" href="/reunions"><Icon name="chevronLeft" size={18} /> Réunions</a>

{#if m}
	<header class="card head">
		<div>
			<span class="eyebrow">{new Date(m.held_on).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</span>
			<h1>{m.title}</h1>
			{#if attendees.length}
				<div class="attendees">
					<span class="muted small">Présents</span>
					{#each attendees as a (a)}<span class="att"><Avatar name={a} size={1.6} /> {a}</span>{/each}
				</div>
			{/if}
		</div>
		<div class="summary">
			<div><strong>{tickets.length}</strong><span>sujets</span></div>
			<div class="t-free"><strong>{free.length}</strong><span>à prendre</span></div>
			<div class="t-done"><strong>{closed.length}</strong><span>terminés</span></div>
		</div>
	</header>

	<div class="row actions">
		<a class="btn sm ghost" href="/tickets/nouveau?type=task&reunion={m.id}"><Icon name="plus" size={16} /> Ajouter un sujet</a>
		{#if m.notes}<button class="btn sm quiet" onclick={() => (showNotes = !showNotes)}><Icon name="file" size={16} /> {showNotes ? 'Masquer' : 'Lire'} le compte-rendu</button>{/if}
	</div>
	{#if showNotes}<pre class="card soft notes">{m.notes}</pre>{/if}

	{#if free.length}
		<section>
			<h2 class="sec"><span class="scribble">À prendre</span> <span class="hand hint">qui s'y colle ?</span></h2>
			<div class="stack">{#each free as t (t.id)}<TicketCard ticket={t} showMeeting={false} />{/each}</div>
		</section>
	{/if}
	{#if taken.length}
		<section>
			<h2 class="sec"><span class="scribble">En cours</span></h2>
			<div class="stack">{#each taken as t (t.id)}<TicketCard ticket={t} showMeeting={false} />{/each}</div>
		</section>
	{/if}
	{#if closed.length}
		<section>
			<h2 class="sec"><span class="scribble">Terminés</span></h2>
			<div class="stack">{#each closed as t (t.id)}<TicketCard ticket={t} showMeeting={false} />{/each}</div>
		</section>
	{/if}
	{#if !tickets.length}
		<Empty art="board" title="Aucun sujet rattaché" text="Ajoutez les points à suivre issus de cette réunion." />
	{/if}
{/if}

<style>
	.back {
		display: inline-flex;
		align-items: center;
		gap: 0.2rem;
		font-weight: 700;
		text-decoration: none;
		color: var(--ink-2);
		margin-bottom: 1rem;
	}
	.head {
		display: flex;
		flex-wrap: wrap;
		justify-content: space-between;
		gap: 1.5rem;
		padding: 1.4rem 1.6rem;
		margin-bottom: 1rem;
		background: radial-gradient(circle at 95% 10%, var(--green-soft), var(--card) 50%);
	}
	.attendees {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.4rem;
		margin-top: 0.8rem;
	}
	.att {
		display: inline-flex;
		align-items: center;
		gap: 0.35rem;
		padding: 0.15rem 0.7rem 0.15rem 0.2rem !important;
		font-family: var(--font-hand);
		font-size: 1.2rem;
		font-weight: 700;
		padding: 0 0.6rem;
		background: var(--sun-soft);
		border-radius: var(--wobble-pill);
		border: 1.5px solid var(--line);
	}
	.summary {
		display: flex;
		gap: 0.8rem;
		align-self: center;
	}
	.summary div {
		display: grid;
		justify-items: center;
		min-width: 4.8rem;
		padding: 0.5rem 0.6rem;
		border: 2px solid var(--stroke);
		border-radius: var(--wobble-sm);
		background: var(--card);
	}
	.summary strong {
		font-family: var(--font-display);
		font-size: 1.7rem;
		line-height: 1;
	}
	.summary span {
		font-size: 0.78rem;
		font-weight: 700;
		color: var(--muted);
	}
	.t-free strong {
		color: var(--brick);
	}
	.t-done strong {
		color: var(--green);
	}
	.actions {
		margin-bottom: 1rem;
	}
	.notes {
		white-space: pre-wrap;
		font-family: var(--font-body);
		font-size: 0.93rem;
		margin: 0 0 1.5rem;
		max-height: 28rem;
		overflow: auto;
	}
	section {
		margin-top: 1.8rem;
	}
	.sec {
		display: flex;
		align-items: baseline;
		gap: 0.8rem;
		margin-bottom: 0.9rem;
	}
	.hint {
		color: var(--brick);
		font-size: 1.3rem;
	}
</style>
