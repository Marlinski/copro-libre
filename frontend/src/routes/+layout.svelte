<script lang="ts">
	import favicon from '#lib/assets/favicon.svg';
	import { page } from '$app/state';
	import { goto } from '$app/navigation';
	import { atLeast } from '#lib/api.ts';
	import { session, loadSession, logout } from '#lib/session.svelte.ts';
	import type { LayoutProps } from './$types';
	import '../app.css';

	let { children }: LayoutProps = $props();

	// Pages accessibles sans être connecté.
	const PUBLIC = ['/connexion', '/rejoindre'];
	const isPublic = $derived(PUBLIC.some((p) => page.url.pathname.startsWith(p)));

	loadSession();

	$effect(() => {
		if (session.loaded && !session.user && !isPublic) goto('/connexion');
	});

	async function onLogout() {
		await logout();
		goto('/connexion');
	}
</script>

<svelte:head>
	<link rel="icon" href={favicon} />
	<title>{session.copro.name || 'Copro'}</title>
</svelte:head>

<header class="top">
	<a class="brand" href="/">
		<span class="brand-mark" aria-hidden="true">🌿</span>
		<span>{session.copro.name}</span>
	</a>
	{#if session.user}
		<nav>
			<a href="/" class:active={page.url.pathname === '/'}>Accueil</a>
			<a href="/tickets" class:active={page.url.pathname.startsWith('/tickets')}>Tickets</a>
			{#if atLeast(session.user, 'owner')}
				<a href="/documents" class:active={page.url.pathname.startsWith('/documents')}>Documents</a>
			{/if}
			{#if atLeast(session.user, 'council')}
				<a href="/admin" class:active={page.url.pathname.startsWith('/admin')}>Membres</a>
			{/if}
			<button class="link" onclick={onLogout}>Déconnexion</button>
		</nav>
	{/if}
</header>

<main>
	{#if session.loaded && (session.user || isPublic)}
		{@render children()}
	{:else}
		<p class="muted">Chargement…</p>
	{/if}
</main>

<style>
	.top {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 0.75rem;
		padding: 0.9rem 1rem;
		border-bottom: 2px solid var(--ink);
		background: var(--paper-2);
	}
	.brand {
		display: flex;
		gap: 0.5rem;
		align-items: center;
		font-family: var(--font-hand);
		font-size: 1.4rem;
		color: var(--ink);
		text-decoration: none;
	}
	nav {
		display: flex;
		flex-wrap: wrap;
		gap: 0.25rem 1rem;
		align-items: center;
	}
	nav a {
		color: var(--ink);
		text-decoration: none;
		padding: 0.15rem 0;
		border-bottom: 2px solid transparent;
	}
	nav a.active {
		border-bottom-color: var(--accent);
	}
	main {
		max-width: 960px;
		margin: 0 auto;
		padding: 1.25rem 1rem 3rem;
	}
</style>
