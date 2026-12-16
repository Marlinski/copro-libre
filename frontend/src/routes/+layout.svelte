<script lang="ts">
	import favicon from '#lib/assets/favicon.svg';
	import { page } from '$app/state';
	import { goto } from '$app/navigation';
	import { atLeast, ROLE_LABEL } from '#lib/api.ts';
	import { session, loadSession, logout, theme, toggleTheme } from '#lib/session.svelte.ts';
	import Logo from '#lib/components/Logo.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import Avatar from '#lib/components/Avatar.svelte';
	import type { LayoutProps } from './$types';
	import '../app.css';

	let { children }: LayoutProps = $props();

	// Pages accessibles sans être connecté.
	const PUBLIC = ['/connexion', '/rejoindre'];
	const isPublic = $derived(PUBLIC.some((p) => page.url.pathname.startsWith(p)));
	// lisible sans compte (mentions RGPD), mais dans l'application quand on est connecté
	const isOpen = $derived(isPublic || page.url.pathname.startsWith('/confidentialite'));

	loadSession();

	$effect(() => {
		if (session.loaded && !session.user && !isOpen) goto('/connexion');
	});

	const nav = $derived(
		[
			{ href: '/', label: 'Accueil', icon: 'home', show: true },
			{ href: '/tickets', label: 'Sujets', icon: 'list', show: true },
			{ href: '/carnet', label: 'Carnet', icon: 'book', show: true },
			{ href: '/reunions', label: 'Réunions', icon: 'message', show: atLeast(session.user, 'owner') },
			{ href: '/documents', label: 'Documents', icon: 'folder', show: atLeast(session.user, 'owner') },
			{ href: '/lots', label: 'Lots', icon: 'building', show: atLeast(session.user, 'council') },
			{ href: '/admin', label: 'Membres', icon: 'users', show: atLeast(session.user, 'council') }
		].filter((n) => n.show)
	);
	const isActive = (href: string) => (href === '/' ? page.url.pathname === '/' : page.url.pathname.startsWith(href));

	let menuOpen = $state(false);
	async function onLogout() {
		menuOpen = false;
		await logout();
		goto('/connexion');
	}
</script>

<svelte:head>
	<link rel="icon" href={favicon} />
	<title>{session.copro.name || 'Copro'}</title>
	<meta name="theme-color" content="#f6f3ec" />
</svelte:head>

{#if session.user && !isPublic}
	<div class="shell">
		<aside class="side">
			<a class="brand" href="/">
				<span class="brand-name">{session.copro.name}</span>
				{#if session.copro.address}<span class="brand-sub">{session.copro.address}</span>{/if}
			</a>
			<nav aria-label="Navigation principale">
				{#each nav as n (n.href)}
					<a href={n.href} class:active={isActive(n.href)} aria-current={isActive(n.href) ? 'page' : undefined}>
						<Icon name={n.icon} size={18} />
						<span>{n.label}</span>
					</a>
				{/each}
			</nav>
			<a class="btn brick block" href="/tickets/nouveau"><Icon name="plus" size={16} /> Signaler</a>
			<button class="theme-btn" onclick={toggleTheme} aria-label={theme.dark ? 'Passer en thème clair' : 'Passer en thème sombre'}>
				<Icon name={theme.dark ? 'sun' : 'moon'} size={16} />
				<span>{theme.dark ? 'Thème clair' : 'Thème sombre'}</span>
			</button>
			<a class="legal" href="/confidentialite">Confidentialité & données</a>
			<div class="me">
				<button class="me-btn" onclick={() => (menuOpen = !menuOpen)} aria-expanded={menuOpen}>
					<Avatar name={session.user.display_name} size={2.1} />
					<span class="me-text">
						<span class="me-name">{session.user.display_name}</span>
						<span class="me-role">{ROLE_LABEL[session.user.role]}</span>
					</span>
				</button>
				{#if menuOpen}
					<button class="backdrop" aria-label="Fermer" onclick={() => (menuOpen = false)}></button>
					<div class="menu card">
						<a href="/profil" class="menu-item" onclick={() => (menuOpen = false)}><Icon name="sparkle" size={18} /> Ma bouille & mon nom</a>
						<a href="/tickets?assignee=me" class="menu-item" onclick={() => (menuOpen = false)}><Icon name="check" size={18} /> Mes sujets</a>
						<button class="menu-item" onclick={onLogout}><Icon name="logout" size={18} /> Se déconnecter</button>
					</div>
				{/if}
			</div>
		</aside>

		<header class="mobile-top">
			<a class="brand" href="/"><span class="brand-name">{session.copro.name}</span></a>
			<span class="row">
				<button class="theme-btn icon" onclick={toggleTheme} aria-label={theme.dark ? 'Passer en thème clair' : 'Passer en thème sombre'}>
					<Icon name={theme.dark ? 'sun' : 'moon'} size={18} />
				</button>
				<a href="/profil" aria-label="Mon profil"><Avatar name={session.user.display_name} size={2} /></a>
			</span>
		</header>

		<main>
			{#if session.loaded}{@render children()}{/if}
		</main>

		<nav class="bottom-tabs" aria-label="Navigation mobile">
			{#each nav.slice(0, 2) as n (n.href)}
				<a href={n.href} class:active={isActive(n.href)}><Icon name={n.icon} size={21} /><span>{n.label}</span></a>
			{/each}
			<a href="/tickets/nouveau" class="report" aria-label="Signaler un problème"><Icon name="plus" size={22} /></a>
			{#each nav.slice(2, 4) as n (n.href)}
				<a href={n.href} class:active={isActive(n.href)}><Icon name={n.icon} size={21} /><span>{n.label}</span></a>
			{/each}
		</nav>
	</div>
{:else}
	<main class="public">
		{#if session.loaded}
			{@render children()}
		{:else}
			<div class="loading"><Logo size={48} /><span class="serif">Un instant…</span></div>
		{/if}
	</main>
{/if}

<style>
	.shell {
		display: grid;
		grid-template-columns: 236px minmax(0, 1fr);
		min-height: 100vh;
	}
	.side {
		position: sticky;
		top: 0;
		height: 100vh;
		display: flex;
		flex-direction: column;
		gap: 1.4rem;
		padding: 1.6rem 1.1rem 1.2rem;
		border-right: 1px solid var(--rule);
		background: var(--paper);
	}
	.brand {
		display: grid;
		gap: 0.15rem;
		color: var(--ink);
		text-decoration: none !important;
		padding: 0 0.5rem;
	}
	.brand-name {
		font-family: var(--font-display);
		font-size: 1.35rem;
		line-height: 1.15;
	}
	.brand-sub {
		font-size: 0.78rem;
		color: var(--muted);
	}
	.side nav {
		display: grid;
		gap: 0.1rem;
	}
	.side nav a {
		display: flex;
		align-items: center;
		gap: 0.7rem;
		padding: 0.55rem 0.6rem;
		border-radius: 2px;
		color: var(--ink-2);
		font-weight: 500;
		text-decoration: none;
		border-left: 2px solid transparent;
	}
	.side nav a:hover {
		background: var(--card-2);
		color: var(--ink);
	}
	.side nav a.active {
		color: var(--ink);
		background: var(--card);
		border-left-color: var(--brick);
	}
	.theme-btn {
		margin-top: auto;
		display: flex;
		align-items: center;
		gap: 0.6rem;
		background: none;
		border: none;
		color: var(--muted);
		font: inherit;
		font-size: 0.85rem;
		cursor: pointer;
		padding: 0.4rem 0.6rem;
		border-radius: 2px;
	}
	.legal {
		font-size: 0.78rem;
		color: var(--muted);
		text-decoration: none;
		padding: 0.35rem 0 0;
	}
	.legal:hover {
		color: var(--ink);
		text-decoration: underline;
	}
	.theme-btn:hover {
		color: var(--ink);
		background: var(--card-2);
	}
	.theme-btn.icon {
		margin: 0;
		padding: 0.4rem;
		color: var(--ink-2);
	}
	.me {
		position: relative;
		border-top: 1px solid var(--line);
		padding-top: 0.9rem;
	}
	.me-btn {
		display: flex;
		align-items: center;
		gap: 0.6rem;
		width: 100%;
		background: none;
		border: none;
		padding: 0.3rem;
		cursor: pointer;
		text-align: left;
		color: var(--ink);
		font: inherit;
	}
	.me-text {
		display: grid;
		min-width: 0;
		line-height: 1.25;
	}
	.me-name {
		font-weight: 500;
		font-size: 0.9rem;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.me-role {
		font-size: 0.75rem;
		color: var(--muted);
	}
	.backdrop {
		position: fixed;
		inset: 0;
		background: transparent;
		border: none;
		z-index: 30;
	}
	.menu {
		position: absolute;
		bottom: calc(100% + 0.4rem);
		left: 0;
		right: 0;
		z-index: 31;
		display: grid;
		gap: 0.1rem;
		padding: 0.4rem;
		box-shadow: 0 8px 24px rgb(0 0 0 / 0.12);
	}
	.menu-item {
		display: flex;
		align-items: center;
		gap: 0.6rem;
		padding: 0.5rem 0.6rem;
		background: none;
		border: none;
		font: inherit;
		font-size: 0.9rem;
		color: var(--ink);
		text-decoration: none !important;
		cursor: pointer;
		text-align: left;
		border-radius: 2px;
	}
	.menu-item:hover {
		background: var(--card-2);
	}
	main {
		min-width: 0;
		padding: 2.2rem clamp(1rem, 3.5vw, 3rem) 4rem;
		max-width: 1280px;
		width: 100%;
	}
	main.public {
		max-width: none;
		min-height: 100vh;
		display: grid;
		place-items: center;
	}
	.loading {
		display: grid;
		justify-items: center;
		gap: 0.6rem;
		color: var(--muted);
	}
	.mobile-top,
	.bottom-tabs {
		display: none;
	}

	@media (max-width: 860px) {
		.shell {
			grid-template-columns: 1fr;
		}
		.side {
			display: none;
		}
		.mobile-top {
			display: flex;
			align-items: center;
			justify-content: space-between;
			position: sticky;
			top: 0;
			z-index: 20;
			padding: 0.7rem 1rem;
			background: color-mix(in srgb, var(--paper) 92%, transparent);
			backdrop-filter: blur(8px);
			border-bottom: 1px solid var(--rule);
		}
		.mobile-top .brand-name {
			font-size: 1.15rem;
		}
		main {
			padding: 1.2rem 1rem calc(5.5rem + env(safe-area-inset-bottom));
		}
		.bottom-tabs {
			display: grid;
			grid-template-columns: repeat(5, 1fr);
			align-items: end;
			position: fixed;
			bottom: 0;
			left: 0;
			right: 0;
			z-index: 20;
			background: var(--card);
			border-top: 1px solid var(--rule);
			padding: 0.35rem 0.3rem calc(0.35rem + env(safe-area-inset-bottom));
		}
		.bottom-tabs a {
			display: grid;
			justify-items: center;
			gap: 0.1rem;
			font-size: 0.68rem;
			color: var(--muted);
			text-decoration: none;
			padding: 0.25rem 0;
		}
		.bottom-tabs a.active {
			color: var(--ink);
		}
		.bottom-tabs .report {
			justify-self: center;
			width: 3rem;
			height: 3rem;
			border-radius: 50%;
			background: var(--brick);
			color: #fff;
			display: grid;
			place-items: center;
			margin-top: -1.2rem;
			box-shadow: 0 4px 14px rgb(0 0 0 / 0.2);
		}
	}
</style>
