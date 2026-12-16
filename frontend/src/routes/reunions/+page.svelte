<script lang="ts">
	import { api, type Meeting } from '#lib/api.ts';
	import Icon from '#lib/components/Icon.svelte';
	import Empty from '#lib/components/Empty.svelte';

	let meetings = $state<Meeting[]>([]);
	let loaded = $state(false);
	api.get<Meeting[]>('/meetings').then((m) => {
		meetings = m;
		loaded = true;
	});
	const fmt = (d: string) => new Date(d).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
</script>

<div class="page-head">
	<div>
		<span class="eyebrow">Ce qu'on s'est dit</span>
		<h1>Réunions</h1>
	</div>
	<a class="btn" href="/reunions/nouvelle"><Icon name="plus" size={18} /> Compte-rendu</a>
</div>

{#if loaded && meetings.length === 0}
	<Empty art="people" title="Aucune réunion pour l'instant" text="Après une réunion, saisissez le compte-rendu : chaque point à suivre devient un sujet que quelqu'un peut prendre.">
		<a class="btn sun" href="/reunions/nouvelle">Saisir un compte-rendu</a>
	</Empty>
{/if}

<div class="list">
	{#each meetings as m, i (m.id)}
		{@const done = m.ticket_count - m.open_count}
		<a class="card meeting" href="/reunions/{m.id}" style="--tilt:{i % 2 ? 0.4 : -0.4}deg">
			<div class="date">
				<span class="d">{new Date(m.held_on).getDate()}</span>
				<span class="mo">{new Date(m.held_on).toLocaleDateString('fr-FR', { month: 'short' })}</span>
			</div>
			<div class="body">
				<h3>{m.title}</h3>
				<p class="muted small">{fmt(m.held_on)}{m.attendees ? ` · ${m.attendees.split(',').length} participants` : ''}</p>
				{#if m.ticket_count}
					<div class="progress" title="{done} sur {m.ticket_count} sujets terminés">
						<span style="width:{(done / m.ticket_count) * 100}%"></span>
					</div>
					<p class="small stats">
						<strong>{m.ticket_count}</strong> sujets · {done} terminé{done > 1 ? 's' : ''}
						{#if m.unassigned_count}<span class="free">· {m.unassigned_count} sans responsable</span>{/if}
					</p>
				{/if}
			</div>
			<Icon name="chevronRight" />
		</a>
	{/each}
</div>

<style>
	.list {
		display: grid;
		gap: 1rem;
		max-width: 52rem;
	}
	.meeting {
		display: flex !important;
		align-items: center;
		gap: 1.2rem;
		color: var(--ink) !important;
		transform: rotate(var(--tilt));
	}
	.date {
		flex: none;
		width: 4.2rem;
		display: grid;
		justify-items: center;
		background: var(--sun);
		border: 2px solid var(--stroke);
		border-radius: 8px 8px 12px 6px;
		padding: 0.4rem 0;
		line-height: 1;
	}
	.d {
		font-family: var(--font-display);
		font-size: 1.8rem;
		font-weight: 700;
	}
	.mo {
		font-weight: 800;
		font-size: 0.8rem;
		text-transform: uppercase;
	}
	.body {
		flex: 1;
		display: grid;
		gap: 0.3rem;
	}
	.progress {
		height: 10px;
		border: 2px solid var(--stroke);
		border-radius: 999px;
		background: var(--card-2);
		overflow: hidden;
		max-width: 22rem;
	}
	.progress span {
		display: block;
		height: 100%;
		background: var(--green);
	}
	.free {
		color: var(--brick);
		font-weight: 700;
	}
</style>
