<script lang="ts">
	import { KIND_LABEL, STATUS_LABEL, type Ticket } from '#lib/api.ts';
	import { KIND_ICON, KIND_TONE, STATUS_TONE, fromNow, isClosed } from '#lib/ui.ts';
	import { session } from '#lib/session.svelte.ts';
	import Icon from './Icon.svelte';
	import Avatar from './Avatar.svelte';
	import Person from './Person.svelte';

	let { ticket: t, showMeeting = true }: { ticket: Ticket; showMeeting?: boolean } = $props();
	const mine = $derived(!!session.user && t.assignee_id === session.user.id);
	const closed = $derived(isClosed(t.status));
</script>

<a href="/tickets/{t.id}" class="card tcard tone-{KIND_TONE[t.kind]}" style="--kc: var(--{KIND_TONE[t.kind]})" class:closed class:mine>
	<span class="kind-bar" aria-hidden="true"></span>
	<div class="main">
		<div class="meta">
			<span class="chip fill tone-{KIND_TONE[t.kind]}"><Icon name={KIND_ICON[t.kind]} size={14} stroke={2.4} /> {KIND_LABEL[t.kind]}</span>
			{#if t.priority === 'urgent' || t.priority === 'high'}
				<span class="chip tone-brick"><Icon name="alert" size={13} stroke={2.4} /> {t.priority === 'urgent' ? 'Urgent' : 'Important'}</span>
			{/if}
			{#if showMeeting && t.meeting_title}
				<span class="chip tone-muted" title="Issu de la réunion"><Icon name="message" size={13} /> {t.meeting_title}</span>
			{/if}
		</div>
		<h3>{t.title}</h3>
		<div class="foot muted small">
			<span title="Dernière mise à jour"><Icon name="clock" size={14} /> {fromNow(t.updated_at)}</span>
			{#if t.info_count > 0}
				<span class="info-count"><Icon name="sparkle" size={14} /> {t.info_count} à savoir</span>
			{/if}
			{#if t.comment_count > 0}
				<span><Icon name="message" size={14} /> {t.comment_count}</span>
			{/if}
			{#if t.location}<span><Icon name="mapPin" size={14} /> {t.location}</span>{/if}
			{#if t.due_date}<span><Icon name="clock" size={14} /> pour le {new Date(t.due_date).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })}</span>{/if}
		</div>
	</div>

	<div class="side">
		<span class="stamp tone-{STATUS_TONE[t.status]}">{STATUS_LABEL[t.status]}</span>
		{#if t.assignee_name}
			<Person name={t.assignee_name} size={2.1} label={closed ? 'Porté par' : 'En charge'} />
		{:else if !closed}
			<span class="owner free">
				<span class="free-dot" aria-hidden="true">?</span>
				<span class="owner-text">
					<span class="owner-label">En charge</span>
					<strong>Personne</strong>
				</span>
			</span>
		{/if}
	</div>
</a>

<style>
	.tcard {
		position: relative;
		display: flex !important;
		gap: 1rem;
		padding: 0.95rem 1rem 0.95rem 1.35rem;
		overflow: hidden;
		color: var(--ink) !important;
	}
	.kind-bar {
		position: absolute;
		left: 0;
		top: 0;
		bottom: 0;
		width: 7px;
		background: var(--kc);
		border-right: 2px solid var(--stroke);
	}
	.tcard.mine {
		background: linear-gradient(90deg, var(--sun-soft), var(--card) 55%);
	}
	.tcard.closed {
		opacity: 0.7;
	}
	.tcard.closed h3 {
		text-decoration: line-through;
		text-decoration-color: var(--muted);
	}
	.main {
		flex: 1;
		min-width: 0;
		display: grid;
		gap: 0.35rem;
	}
	.meta {
		display: flex;
		flex-wrap: wrap;
		gap: 0.35rem;
	}
	h3 {
		font-family: var(--font-body);
		font-weight: 800;
		font-size: 1.05rem;
		line-height: 1.3;
		color: var(--ink);
	}
	.foot {
		display: flex;
		flex-wrap: wrap;
		gap: 0.25rem 0.9rem;
	}
	.foot span {
		display: inline-flex;
		align-items: center;
		gap: 0.25rem;
	}
	.info-count {
		color: var(--plum);
		font-weight: 700;
	}
	.side {
		display: grid;
		justify-items: end;
		align-content: space-between;
		gap: 0.6rem;
		flex: none;
	}
	.owner {
		display: flex;
		align-items: center;
		gap: 0.45rem;
		color: var(--ink);
	}
	.owner-text {
		display: grid;
		line-height: 1.1;
		text-align: left;
	}
	.owner-label {
		font-size: 0.7rem;
		text-transform: uppercase;
		letter-spacing: 0.06em;
		color: var(--muted);
		font-weight: 700;
	}
	.owner strong {
		font-size: 0.92rem;
	}
	.free strong {
		color: var(--brick);
	}
	.free-dot {
		width: 1.9rem;
		height: 1.9rem;
		display: grid;
		place-items: center;
		border: 2px dashed var(--brick);
		border-radius: 50%;
		color: var(--brick);
		font-weight: 800;
	}
	@media (max-width: 560px) {
		.tcard {
			flex-direction: column;
			gap: 0.6rem;
		}
		.side {
			display: flex;
			justify-content: space-between;
			align-items: center;
		}
	}
</style>
