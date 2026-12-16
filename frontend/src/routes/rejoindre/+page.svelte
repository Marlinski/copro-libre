<script lang="ts">
	import { page } from '$app/state';
	import { api, type Role } from '#lib/api.ts';
	import { session } from '#lib/session.svelte.ts';
	import Logo from '#lib/components/Logo.svelte';
	import Icon from '#lib/components/Icon.svelte';

	// Arrivée par le QR code du hall : quelques champs, puis validation par un administrateur
	// qui rattache la personne à son logement. Aucun mot de passe.
	interface JoinLot {
		number: string;
		label: string;
		floor: string | null;
		stair: string | null;
	}
	const code = page.url.searchParams.get('code') ?? '';
	let invite = $state<{ label: string; role: Role; lots: JoinLot[] } | null>(null);
	let invalid = $state(false);

	let form = $state({ display_name: '', email: '', phone: '', relation: '', lot: '', apartment: '', consent: false });
	let done = $state(false);
	let busy = $state(false);
	let error = $state('');

	$effect(() => {
		if (!code) {
			invalid = true;
			return;
		}
		api
			.get<{ label: string; role: Role; lots: JoinLot[] }>(`/join/${encodeURIComponent(code)}`)
			.then((r) => {
				invite = r;
				// lien partagé dans le groupe des copropriétaires : « Propriétaire » est présélectionné
				if (r.role === 'owner' && !form.relation) form.relation = 'owner';
			})
			.catch(() => (invalid = true));
	});

	const RELATIONS = [
		{ id: 'owner', label: 'Propriétaire', hint: "j'y habite ou je le loue" },
		{ id: 'tenant', label: 'Locataire', hint: 'je loue mon logement' },
		{ id: 'resident', label: 'Habitant', hint: 'conjoint, enfant, colocataire…' }
	];
	const lotLabel = (l: JoinLot) => [l.stair && `Escalier ${l.stair}`, l.floor, l.label.replace(/^Appartement\s*/i, '')].filter(Boolean).join(' · ');

	async function submit(e: SubmitEvent) {
		e.preventDefault();
		busy = true;
		error = '';
		try {
			await api.post('/join', { code, ...form, relation: form.relation || null, lot: form.lot || null });
			done = true;
		} catch (err) {
			error = (err as Error).message;
		} finally {
			busy = false;
		}
	}
</script>

<div class="auth wide">
	<div class="auth-brand">
		<Logo size={44} />
		<span class="name">{session.copro.name}</span>
		{#if session.copro.address}<span class="sub">{session.copro.address}</span>{/if}
	</div>

	<div class="auth-card">
		{#if invalid}
			<h1>QR code périmé</h1>
			<p class="muted">Ce code d'invitation n'est pas (ou plus) valide. Demandez au conseil syndical l'affiche à jour.</p>
		{:else if done}
			<h1>Merci !</h1>
			<p>Votre demande est bien arrivée. Un membre du conseil syndical va la vérifier et vous rattacher à votre logement.</p>
			<p class="muted">Vous recevrez alors un email avec votre code de connexion. Rien d'autre à faire.</p>
		{:else if invite}
			<h1>Rejoindre l'espace de la résidence</h1>
			<p class="muted">Annonces, signalements (fuite, ampoule, porte…) et suivi des travaux. Votre demande sera validée par le conseil syndical.</p>
			<form class="stack" onsubmit={submit}>
				<label class="field">Prénom et nom <input required bind:value={form.display_name} autocomplete="name" /></label>
				<label class="field">
					Email <span class="hint">· pour recevoir votre code de connexion</span>
					<input type="email" required bind:value={form.email} autocomplete="email" inputmode="email" />
				</label>
				<label class="field">Téléphone <span class="hint">· facultatif</span> <input type="tel" bind:value={form.phone} autocomplete="tel" /></label>

				<fieldset class="rel">
					<legend>Vous êtes</legend>
					{#each RELATIONS as r (r.id)}
						<label class="pick" class:on={form.relation === r.id}>
							<input type="radio" name="relation" value={r.id} bind:group={form.relation} />
							<strong>{r.label}</strong>
							<span class="hint">{r.hint}</span>
						</label>
					{/each}
				</fieldset>

				{#if invite.lots.length}
					<label class="field">
						Votre logement
						<select bind:value={form.lot}>
							<option value="">Je ne sais pas / plusieurs logements</option>
							{#each invite.lots as l (l.number)}<option value={l.number}>{lotLabel(l)}</option>{/each}
						</select>
					</label>
				{/if}
				{#if !invite.lots.length || !form.lot}
					<label class="field">Étage et porte <span class="hint">· facultatif</span> <input bind:value={form.apartment} placeholder="ex. 2e étage, porte droite" /></label>
				{/if}

				<label class="check consent">
					<input type="checkbox" bind:checked={form.consent} required />
					<span>
						J'accepte que mes coordonnées soient utilisées pour la vie de la résidence (annonces, signalements,
						connexion). Elles ne sont ni vendues ni transmises, et je peux les supprimer à tout moment.
						<a href="/confidentialite" target="_blank">En savoir plus</a>
					</span>
				</label>
				{#if error}<p class="error">{error}</p>{/if}
				<button class="btn lg block" disabled={busy}><Icon name="send" size={17} /> {busy ? 'Envoi…' : 'Envoyer ma demande'}</button>
			</form>
		{:else}
			<p class="muted">Chargement…</p>
		{/if}
	</div>
	<p class="auth-foot">Déjà inscrit ? <a href="/connexion">Se connecter</a></p>
</div>

<style>
	.wide {
		width: min(32rem, 100% - 2rem);
	}
	.rel {
		border: none;
		padding: 0;
		margin: 0;
		display: grid;
		grid-template-columns: repeat(3, 1fr);
		gap: 0.5rem;
	}
	legend {
		font-weight: 500;
		font-size: 0.88rem;
		margin-bottom: 0.3rem;
	}
	.pick {
		display: grid;
		gap: 0.15rem;
		padding: 0.65rem 0.7rem;
		border: 1px solid var(--line);
		background: var(--paper);
		cursor: pointer;
		font-size: 0.9rem;
	}
	.pick input {
		position: absolute;
		opacity: 0;
		pointer-events: none;
	}
	.pick.on {
		border-color: var(--ink);
		box-shadow: inset 0 0 0 1px var(--ink);
	}
	.pick:has(input:focus-visible) {
		outline: 2px solid var(--green);
	}
	.hint {
		font-weight: 400;
		font-size: 0.8rem;
		color: var(--muted);
	}
	.consent {
		align-items: flex-start;
		font-size: 0.84rem;
		color: var(--ink-2);
		gap: 0.6rem;
	}
	.consent input {
		margin-top: 0.2rem;
	}
	@media (max-width: 480px) {
		.rel {
			grid-template-columns: 1fr;
		}
	}
</style>
