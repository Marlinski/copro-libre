<script lang="ts">
	import { page } from '$app/state';
	import { goto } from '$app/navigation';
	import { api } from '#lib/api.ts';
	import { session, loadSession } from '#lib/session.svelte.ts';
	import Logo from '#lib/components/Logo.svelte';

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

<div class="auth">
	<div class="auth-brand">
		<Logo size={44} />
		<span class="name">{session.copro.name}</span>
	</div>
	<div class="auth-card">
		{#if error}
			<h1>Lien expiré</h1>
			<p class="muted">Ce lien a déjà servi ou a expiré (il est valable 20 minutes). Demandez-en un nouveau : c'est immédiat.</p>
			<a class="btn lg block" href="/connexion">Recevoir un nouveau code</a>
		{:else}
			<p class="muted">Connexion en cours…</p>
		{/if}
	</div>
</div>
