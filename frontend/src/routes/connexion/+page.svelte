<script lang="ts">
	import { api } from '#lib/api.ts';

	let email = $state('');
	let sent = $state(false);
	let busy = $state(false);
	let error = $state('');

	async function submit(e: SubmitEvent) {
		e.preventDefault();
		busy = true;
		error = '';
		try {
			await api.post('/auth/request', { email });
			sent = true;
		} catch (err) {
			error = (err as Error).message;
		} finally {
			busy = false;
		}
	}
</script>

<div class="card stack narrow">
	<h1>Connexion</h1>
	{#if sent}
		<p>
			Si un compte existe pour <strong>{email}</strong>, un lien de connexion vient d'être envoyé.
			Pensez à vérifier vos courriers indésirables.
		</p>
	{:else}
		<p class="muted">Pas de mot de passe : on vous envoie un lien de connexion par email.</p>
		<form class="stack" onsubmit={submit}>
			<label>Email <input type="email" required bind:value={email} autocomplete="email" /></label>
			{#if error}<p class="error">{error}</p>{/if}
			<button disabled={busy}>Recevoir mon lien</button>
		</form>
		<p class="muted">
			Pas encore de compte ? Scannez le QR code affiché dans le hall, ou demandez une invitation au
			conseil syndical.
		</p>
	{/if}
</div>

<style>
	.narrow {
		max-width: 440px;
		margin: 2rem auto;
	}
</style>
