<script lang="ts">
	import { api, atLeast, fmtDate, type Announcement } from '#lib/api.ts';
	import { session } from '#lib/session.svelte.ts';

	let items = $state<Announcement[]>([]);
	let showForm = $state(false);
	let draft = $state({ title: '', body: '', audience: 'all', pinned: false });
	let error = $state('');

	const canPost = $derived(atLeast(session.user, 'council'));

	async function load() {
		items = await api.get<Announcement[]>('/announcements');
	}
	load();

	async function publish(e: SubmitEvent) {
		e.preventDefault();
		error = '';
		try {
			await api.post('/announcements', draft);
			draft = { title: '', body: '', audience: 'all', pinned: false };
			showForm = false;
			await load();
		} catch (err) {
			error = (err as Error).message;
		}
	}

	async function remove(id: string) {
		if (!confirm('Supprimer cette annonce ?')) return;
		await api.del(`/announcements/${id}`);
		await load();
	}
</script>

<div class="row head">
	<h1>Bonjour {session.user?.display_name.split(' ')[0]} 👋</h1>
	<a href="/tickets?nouveau=1"><button>Signaler un problème</button></a>
</div>

<div class="row">
	<h2>Annonces</h2>
	{#if canPost}
		<button class="secondary" onclick={() => (showForm = !showForm)}>{showForm ? 'Annuler' : '+ Nouvelle annonce'}</button>
	{/if}
</div>

{#if showForm}
	<form class="card stack" onsubmit={publish}>
		<label>Titre <input required bind:value={draft.title} /></label>
		<label>Message <textarea rows="4" bind:value={draft.body}></textarea></label>
		<div class="row">
			<label class="inline">
				Visible par
				<select bind:value={draft.audience}>
					<option value="all">Tous (résidents inclus)</option>
					<option value="owners">Copropriétaires</option>
					<option value="council">Conseil syndical</option>
				</select>
			</label>
			<label class="row inline"><input type="checkbox" bind:checked={draft.pinned} /> Épingler</label>
		</div>
		{#if error}<p class="error">{error}</p>{/if}
		<button>Publier</button>
	</form>
{/if}

<div class="stack">
	{#each items as a (a.id)}
		<article class="card">
			<div class="row">
				{#if a.pinned}<span class="badge sun">📌 Épinglé</span>{/if}
				{#if a.audience !== 'all'}<span class="badge">{a.audience === 'owners' ? 'Copropriétaires' : 'Conseil'}</span>{/if}
				<span class="muted">{fmtDate(a.created_at)} · {a.author_name}</span>
			</div>
			<h3>{a.title}</h3>
			<p class="body">{a.body}</p>
			{#if canPost}<button class="link muted" onclick={() => remove(a.id)}>Supprimer</button>{/if}
		</article>
	{:else}
		<p class="muted">Aucune annonce pour le moment.</p>
	{/each}
</div>

<style>
	.head {
		justify-content: space-between;
	}
	h3 {
		font-size: 1.6rem;
		margin: 0.4rem 0 0.2rem;
	}
	.body {
		white-space: pre-line;
		margin: 0;
	}
	.inline {
		font-weight: 400;
	}
</style>
