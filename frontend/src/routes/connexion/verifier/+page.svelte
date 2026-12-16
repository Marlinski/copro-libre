<script lang="ts">
	import { page } from '$app/state';
	import { goto } from '$app/navigation';
	import { api } from '#lib/api.ts';
	import { loadSession } from '#lib/session.svelte.ts';

	let error = $state('');

	$effect(() => {
		const token = page.url.searchParams.get('token');
		if (!token) {
			error = 'Lien incomplet.';
			return;
		}
		api
			.post('/auth/verify', { token })
			.then(loadSession)
			.then(() => goto('/', { replaceState: true }))
			.catch((e) => (error = (e as Error).message));
	});
</script>

<div class="card stack narrow">
	{#if error}
		<h1>Oups</h1>
		<p class="error">{error}</p>
		<a href="/connexion">Demander un nouveau lien</a>
	{:else}
		<p>Connexion en cours…</p>
	{/if}
</div>

<style>
	.narrow {
		max-width: 440px;
		margin: 2rem auto;
	}
</style>
