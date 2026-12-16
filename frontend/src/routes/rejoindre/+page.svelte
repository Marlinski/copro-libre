<script lang="ts">
	import { page } from '$app/state';
	import { api, ROLE_LABEL, type Role } from '#lib/api.ts';
	import { session } from '#lib/session.svelte.ts';

	const code = page.url.searchParams.get('code') ?? '';
	let invite = $state<{ label: string; role: Role } | null>(null);
	let invalid = $state(false);

	let form = $state({ display_name: '', email: '', phone: '', building: '', apartment: '', consent: false });
	let done = $state<{ pending: boolean } | null>(null);
	let busy = $state(false);
	let error = $state('');

	$effect(() => {
		if (!code) {
			invalid = true;
			return;
		}
		api
			.get<{ label: string; role: Role }>(`/join/${encodeURIComponent(code)}`)
			.then((r) => (invite = r))
			.catch(() => (invalid = true));
	});

	async function submit(e: SubmitEvent) {
		e.preventDefault();
		busy = true;
		error = '';
		try {
			done = await api.post<{ pending: boolean }>('/join', { code, ...form });
		} catch (err) {
			error = (err as Error).message;
		} finally {
			busy = false;
		}
	}
</script>

<div class="card stack narrow">
	<h1>Bienvenue · {session.copro.name}</h1>
	{#if invalid}
		<p class="error">Ce code d'invitation n'est pas (ou plus) valide.</p>
	{:else if done}
		{#if done.pending}
			<p>Merci ! Votre demande sera validée par le conseil syndical. Vous recevrez alors un lien de connexion par email.</p>
		{:else}
			<p>C'est fait ! Un lien de connexion vient de vous être envoyé par email.</p>
		{/if}
	{:else if invite}
		<p class="muted">
			Inscription en tant que <strong>{ROLE_LABEL[invite.role]}</strong>. Vous pourrez suivre les annonces
			de la résidence et signaler un problème (fuite, ampoule, porte…).
		</p>
		<form class="stack" onsubmit={submit}>
			<label>Prénom et nom <input required bind:value={form.display_name} autocomplete="name" /></label>
			<label>Email <input type="email" required bind:value={form.email} autocomplete="email" /></label>
			<label>Téléphone (facultatif) <input type="tel" bind:value={form.phone} autocomplete="tel" /></label>
			{#if session.copro.buildings.length}
				<label>
					Bâtiment
					<select bind:value={form.building}>
						<option value="">—</option>
						{#each session.copro.buildings as b}<option>{b}</option>{/each}
					</select>
				</label>
			{/if}
			<label>Étage / appartement <input bind:value={form.apartment} placeholder="ex. 2e étage, porte gauche" /></label>
			<label class="row consent">
				<input type="checkbox" bind:checked={form.consent} required />
				<span>
					J'accepte que mes coordonnées soient conservées par le conseil syndical pour la vie de la
					résidence. Elles ne sont jamais partagées sans mon accord et je peux demander leur suppression
					à tout moment.
				</span>
			</label>
			{#if error}<p class="error">{error}</p>{/if}
			<button disabled={busy}>M'inscrire</button>
		</form>
	{:else}
		<p>Chargement…</p>
	{/if}
</div>

<style>
	.narrow {
		max-width: 520px;
		margin: 1rem auto;
	}
	.consent {
		font-weight: 400;
		align-items: flex-start;
		flex-wrap: nowrap;
	}
</style>
