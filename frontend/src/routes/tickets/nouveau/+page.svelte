<script lang="ts">
	import { page } from '$app/state';
	import { goto } from '$app/navigation';
	import { api, atLeast, KIND_LABEL, type Meeting, type TicketKind } from '#lib/api.ts';
	import { session } from '#lib/session.svelte.ts';
	import { KIND_ICON, KIND_TONE, PRIORITY_LABEL } from '#lib/ui.ts';
	import Icon from '#lib/components/Icon.svelte';

	const isOwner = $derived(atLeast(session.user, 'owner'));
	const KIND_HINT: Record<TicketKind, string> = {
		incident: 'Quelque chose est cassé ou ne va pas',
		syndic: 'Une demande à suivre auprès du syndic',
		project: 'Une idée à porter ensemble',
		task: 'Une petite action à faire'
	};

	let kind = $state<TicketKind>((page.url.searchParams.get('type') as TicketKind) || 'incident');
	let title = $state('');
	let body = $state('');
	// « lieu » : élément touché sur la maquette (ex. « Porte d'entrée du hall A »)
	let location = $state(page.url.searchParams.get('lieu') ?? '');
	let priority = $state('normal');
	let audience = $state('all');
	let claim = $state(false);
	let meetingId = $state(page.url.searchParams.get('reunion') ?? '');
	const pinParam = page.url.searchParams.get('pin')?.split(',').map(Number);
	const pin = pinParam && pinParam.length === 3 && pinParam.every(Number.isFinite) ? pinParam : null;
	let meetings = $state<Meeting[]>([]);
	let error = $state('');
	let busy = $state(false);

	$effect(() => {
		if (isOwner) api.get<Meeting[]>('/meetings').then((m) => (meetings = m));
	});

	async function submit(e: SubmitEvent) {
		e.preventDefault();
		busy = true;
		error = '';
		try {
			const id = await api.post<string>('/tickets', {
				kind: isOwner ? kind : 'incident',
				title,
				body,
				location: location || null,
				pin,
				priority,
				audience,
				claim,
				meeting_id: meetingId || null
			});
			goto(`/tickets/${id}`);
		} catch (err) {
			error = (err as Error).message;
			busy = false;
		}
	}
</script>

<a class="back" href="/tickets"><Icon name="chevronLeft" size={18} /> Sujets</a>
<div class="page-head">
	<div>
		<span class="eyebrow">{isOwner ? 'Nouveau sujet' : 'Signalement'}</span>
		<h1>{isOwner ? 'Qu’est-ce qui se passe ?' : 'Signaler un problème'}</h1>
	</div>
</div>

<form class="form stack" onsubmit={submit}>
	{#if isOwner}
		<div class="kinds">
			{#each Object.keys(KIND_LABEL) as k (k)}
				{@const kk = k as TicketKind}
				<button type="button" class="kind card flat tone-{KIND_TONE[kk]}" class:on={kind === kk} onclick={() => (kind = kk)}>
					<span class="kind-ic"><Icon name={KIND_ICON[kk]} size={22} /></span>
					<strong>{KIND_LABEL[kk]}</strong>
					<span class="muted small">{KIND_HINT[kk]}</span>
				</button>
			{/each}
		</div>
	{:else}
		<p class="muted">Votre signalement sera visible de tous les habitants, pour éviter les doublons. Le conseil syndical s'en occupe.</p>
	{/if}

	<div class="card stack">
		<label class="field">Titre
			<input bind:value={title} required maxlength="140" placeholder={kind === 'incident' ? 'La porte du bâtiment A ferme mal' : 'Faire chiffrer le remplacement des portes'} />
		</label>
		<label class="field">Détails <span class="hint">facultatif</span>
			<textarea bind:value={body} rows="5" placeholder="Ce qu'on sait, ce qu'il faudrait faire…"></textarea>
		</label>
		<div class="row">
			<label class="field grow">Lieu <span class="hint">facultatif</span>
				<input bind:value={location} placeholder="Hall, cour, garages…" />
				{#if pin}<span class="hint small">📍 Point placé sur la maquette 3D</span>{/if}
			</label>
			<label class="field grow">Priorité
				<select bind:value={priority}>
					{#each Object.entries(PRIORITY_LABEL) as [k, l] (k)}<option value={k}>{l}</option>{/each}
				</select>
			</label>
		</div>
		{#if isOwner}
			<div class="row">
				<label class="field grow">Visible par
					<select bind:value={audience}>
						<option value="all">Tout le monde (résidents compris)</option>
						<option value="owners">Copropriétaires</option>
						{#if atLeast(session.user, 'council')}<option value="council">Conseil syndical</option>{/if}
					</select>
				</label>
				{#if meetings.length}
					<label class="field grow">Issu de la réunion
						<select bind:value={meetingId}>
							<option value="">—</option>
							{#each meetings as m (m.id)}<option value={m.id}>{m.title}</option>{/each}
						</select>
					</label>
				{/if}
			</div>
			<label class="claim" class:on={claim}>
				<input type="checkbox" bind:checked={claim} />
				<span><strong>Je m'en charge</strong><br /><span class="muted small">Votre bouille apparaîtra sur le sujet : tout le monde saura que c'est vous qui le portez.</span></span>
			</label>
		{/if}
	</div>

	{#if error}<p class="error">{error}</p>{/if}
	<div class="row">
		<button class="btn lg {kind === 'incident' ? 'brick' : ''}" type="submit" disabled={busy}><Icon name="send" size={18} /> {isOwner ? 'Créer le sujet' : 'Envoyer le signalement'}</button>
		<a class="btn quiet" href="/tickets">Annuler</a>
	</div>
</form>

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
	.form {
		max-width: 46rem;
	}
	.kinds {
		display: grid;
		grid-template-columns: repeat(4, 1fr);
		gap: 0.8rem;
	}
	.kind {
		display: grid !important;
		justify-items: start;
		gap: 0.25rem;
		text-align: left;
		font: inherit;
		cursor: pointer;
		color: var(--ink) !important;
		box-shadow: none;
		border-color: var(--line);
		transition: transform 0.15s var(--ease);
	}
	.kind:hover {
		transform: translateY(-2px);
	}
	.kind.on {
		background: var(--soft);
		border-color: var(--stroke);
		box-shadow: var(--shadow-sm);
		transform: rotate(-0.6deg);
	}
	.kind-ic {
		width: 2.4rem;
		height: 2.4rem;
		display: grid;
		place-items: center;
		border-radius: 50%;
		background: var(--soft);
		border: 2px solid var(--stroke);
		margin-bottom: 0.2rem;
	}
	.tone-brick .kind-ic { color: var(--brick); }
	.tone-sky .kind-ic { color: var(--sky); }
	.tone-green .kind-ic { color: var(--green); }
	.tone-plum .kind-ic { color: var(--plum); }
	.claim {
		display: flex !important;
		gap: 0.7rem;
		align-items: flex-start;
		padding: 0.8rem 0.9rem;
		border: 2px dashed var(--line);
		border-radius: var(--wobble-sm);
		cursor: pointer;
		font-weight: 400 !important;
	}
	.claim.on {
		border-style: solid;
		border-color: var(--stroke);
		background: var(--sun-soft);
	}
	@media (max-width: 700px) {
		.kinds {
			grid-template-columns: repeat(2, 1fr);
		}
	}
</style>
