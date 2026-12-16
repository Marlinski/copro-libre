<script lang="ts">
	import { goto } from '$app/navigation';
	import { api, atLeast, KIND_LABEL, STATUS_LABEL, type Announcement, type Ticket } from '#lib/api.ts';
	import { session } from '#lib/session.svelte.ts';
	import { fromNow, greeting, isClosed, todayLabel, KIND_TONE, STATUS_TONE } from '#lib/ui.ts';
	import Site3D, { type Site, type Pin } from '#lib/components/Site3D.svelte';
	import Maquette3D, { type MaqPick } from '#lib/components/Maquette3D.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import Avatar from '#lib/components/Avatar.svelte';

	const TONE_HEX: Record<string, string> = {
		brick: '#a14a2a',
		sky: '#3d5a80',
		green: '#1f4d3a',
		plum: '#6d4f8a',
		sun: '#9a7420',
		muted: '#6b665b'
	};

	let items = $state<Announcement[]>([]);
	let tickets = $state<Ticket[]>([]);
	let site = $state<Site | null>(null);
	let siteMissing = $state(false);
	let loaded = $state(false);
	let active = $state<string | null>(null);
	let placing = $state(false);
	let floor = $state<number | null>(null);
	let layers = $state({ asa: true, passage: true, ctx: true });
	let viewer = $state<Site3D>();
	// Maquette détaillée et son habillage ; sans maquette, vue simplifiée (volumes IGN)
	const maquette = $derived(!!site?.maquette);
	let maqViewer = $state<Maquette3D>();
	let showForm = $state(false);
	const mobile = typeof window !== 'undefined' && window.matchMedia('(max-width: 860px)').matches;
	let draft = $state({ title: '', body: '', audience: 'all', pinned: false });
	let error = $state('');

	const user = $derived(session.user!);
	const canPost = $derived(atLeast(session.user, 'council'));
	const open = $derived(
		tickets
			.filter((t) => !isClosed(t.status))
			.sort((a, b) => Number(b.pin_x !== null) - Number(a.pin_x !== null) || b.updated_at.localeCompare(a.updated_at))
	);
	const num = $derived(new Map(open.map((t, i) => [t.id, String(i + 1)])));
	const free = $derived(open.filter((t) => !t.assignee_id).length);
	const pins = $derived<Pin[]>(
		open
			.filter((t) => t.pin_x !== null && t.pin_y !== null)
			.map((t) => ({
				id: t.id,
				n: num.get(t.id)!,
				x: t.pin_x!,
				y: t.pin_y!,
				z: t.pin_z ?? 0,
				color: TONE_HEX[KIND_TONE[t.kind]],
				title: t.title
			}))
	);
	const coproBuilding = $derived(site?.buildings.find((b) => b.copro));
	const floorLabel = (f: number) => (f === 0 ? 'Rez-de-chaussée' : `${f}${f === 1 ? 'er' : 'e'} étage`);

	async function load() {
		const [a, t] = await Promise.all([api.get<Announcement[]>('/announcements'), api.get<Ticket[]>('/tickets')]);
		items = a;
		tickets = t;
		loaded = true;
		try {
			site = await api.get<Site>('/site');
		} catch {
			siteMissing = true;
		}
	}
	load();

	function pick(p: [number, number, number]) {
		placing = false;
		goto(`/tickets/nouveau?pin=${p.join(',')}`);
	}
	/** Signalement depuis la maquette : le point et le nom de l'élément touché (porte, interphone…). */
	function pickMaq(p: [number, number, number], el: MaqPick | null) {
		placing = false;
		const lieu = el ? `&lieu=${encodeURIComponent(el.label)}` : '';
		goto(`/tickets/nouveau?pin=${p.join(',')}${lieu}`);
	}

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

<header class="intro">
	<span class="eyebrow">{todayLabel()}</span>
	<h1>{greeting()} {user.display_name.split(' ')[0]}</h1>
	{#if loaded}
		<p class="lead">
			<strong>{open.length}</strong> sujet{open.length > 1 ? 's' : ''} en cours dans l'immeuble{#if free},
				dont <span class="hl">{free} sans personne pour s'en charger</span>{/if}.
		</p>
	{/if}
</header>

<section class="scene" class:placing>
	{#if site}
		{#if maquette && site.maquette}
		<Maquette3D
			bind:this={maqViewer}
			{site}
			file={site.maquette}
			styleName="mix"
			{pins}
			{active}
			{placing}
			onpin={(id) => goto(`/tickets/${id}`)}
			onhover={(id) => (active = id)}
			onpick={pickMaq}
		/>
		{:else}
		<Site3D
			bind:this={viewer}
			textured={false}
			{site}
			{pins}
			{active}
			{placing}
			{layers}
			onpin={(id) => goto(`/tickets/${id}`)}
			onhover={(id) => (active = id)}
			onpick={pick}
			onfloor={(f) => (floor = f)}
		/>
		{/if}
		<div class="overlay top-left">
			<span class="eyebrow">{maquette ? 'Maquette détaillée · cliquez un élément' : 'Maquette · IGN LiDAR HD'}</span>
			{#if floor !== null && coproBuilding}
				<div class="floor-card">
					<strong>{floorLabel(floor)}</strong>
					<span class="muted small">Logements et occupants : à renseigner par le conseil syndical</span>
				</div>
			{:else}
				<span class="muted small hint">Glisser : tourner · clic droit ou deux doigts : déplacer · double-clic : centrer ici</span>
			{/if}
		</div>
		{#if !maquette}
		<details class="overlay top-right layers" open={!mobile}>
			<summary><Icon name="layers" size={15} /> Calques</summary>
			<label class="check"><input type="checkbox" bind:checked={layers.asa} /><i class="sw asa"></i>ASA</label>
			<label class="check"><input type="checkbox" bind:checked={layers.passage} /><i class="sw passage"></i>Droit de passage</label>
			<label class="check"><input type="checkbox" bind:checked={layers.ctx} /><i class="sw ctx"></i>Voisinage</label>
		</details>
		{/if}
		<div class="overlay bottom-left view-tools">
			<button class="btn ghost sm recenter" onclick={() => (maquette ? maqViewer?.resetView() : viewer?.resetView())} aria-label="Recentrer la vue"><Icon name="target" size={14} /> Recentrer</button>
		</div>
		<!-- en mode maquette, la barre d'outils est plus large : le bouton passe à droite -->
		<div class="overlay bottom" class:side={maquette}>
			{#if placing}
				<span class="place-hint">Touchez l'endroit du problème sur la maquette</span>
				<button class="btn ghost sm" onclick={() => (placing = false)}>Annuler</button>
			{:else}
				<button class="btn brick" onclick={() => (placing = true)}><Icon name="target" size={16} /> Signaler à un endroit</button>
			{/if}
		</div>
	{:else if siteMissing}
		<div class="scene-empty">
			<p class="serif">La maquette de l'immeuble n'a pas encore été générée.</p>
			<p class="muted small">Un administrateur peut la créer avec <code>scripts/site-from-opendata.py</code>.</p>
		</div>
	{/if}
</section>

<div class="columns">
	<section>
		<div class="rule-head">
			<h2>Sujets en cours</h2>
			<a href="/tickets" class="small">Tout voir</a>
		</div>
		{#if loaded && !open.length}
			<p class="muted empty">Aucun sujet en cours. L'immeuble se porte bien.</p>
		{/if}
		<ol class="tickets">
			{#each open as t (t.id)}
				<li>
					<a
						href="/tickets/{t.id}"
						class="trow"
						class:on={active === t.id}
						onmouseenter={() => (active = t.id)}
						onmouseleave={() => (active = null)}
						onfocus={() => (active = t.id)}
						onblur={() => (active = null)}
					>
						<span class="n" class:pinned={t.pin_x !== null} style="--c:{TONE_HEX[KIND_TONE[t.kind]]}">{num.get(t.id)}</span>
						<span class="main">
							<span class="chip tone-{KIND_TONE[t.kind]}">{KIND_LABEL[t.kind]}</span>
							<span class="title">{t.title}</span>
							<span class="meta muted small">
								{#if t.location}{t.location} · {/if}mis à jour {fromNow(t.updated_at)}
								{#if t.comment_count} · {t.comment_count} message{t.comment_count > 1 ? 's' : ''}{/if}
							</span>
						</span>
						<span class="side">
							<span class="stamp tone-{STATUS_TONE[t.status]}">{STATUS_LABEL[t.status]}</span>
							{#if t.assignee_name}
								<span class="who"><Avatar name={t.assignee_name} size={1.7} /></span>
							{:else}
								<span class="nobody small">Personne</span>
							{/if}
						</span>
					</a>
				</li>
			{/each}
		</ol>
	</section>

	<aside>
		<div class="rule-head">
			<h2>Annonces</h2>
			{#if canPost}<button class="btn quiet sm" onclick={() => (showForm = !showForm)}><Icon name="plus" size={14} /> Publier</button>{/if}
		</div>
		{#if showForm}
			<form class="stack post" onsubmit={publish}>
				<input placeholder="Titre" bind:value={draft.title} required />
				<textarea placeholder="Message" bind:value={draft.body} required></textarea>
				<div class="row between">
					<select bind:value={draft.audience} style="width:auto">
						<option value="all">Tous les résidents</option>
						<option value="owners">Copropriétaires</option>
						<option value="council">Conseil syndical</option>
					</select>
					<label class="check small"><input type="checkbox" bind:checked={draft.pinned} /> Épingler</label>
				</div>
				{#if error}<p class="error">{error}</p>{/if}
				<button class="btn">Publier</button>
			</form>
		{/if}
		{#if loaded && !items.length}<p class="muted empty">Pas d'annonce pour le moment.</p>{/if}
		{#each items as a (a.id)}
			<article class="annonce">
				<span class="eyebrow">{a.pinned ? 'Épinglée · ' : ''}{fromNow(a.created_at)}</span>
				<h3>{a.title}</h3>
				<p>{a.body}</p>
				{#if canPost}<button class="linklike small" onclick={() => remove(a.id)}>Supprimer</button>{/if}
			</article>
		{/each}
	</aside>
</div>

<style>
	.intro {
		margin-bottom: 1.4rem;
	}
	.lead {
		margin-top: 0.5rem;
		font-size: 1.05rem;
		color: var(--ink-2);
	}
	.scene {
		position: relative;
		height: clamp(460px, 78vh, 900px);
		background: var(--card);
		border: 1px solid var(--rule);
		margin-bottom: 2.4rem;
	}
	.scene.placing {
		outline: 2px solid var(--brick);
		outline-offset: -2px;
	}
	.overlay {
		position: absolute;
		z-index: 4;
		pointer-events: none;
	}
	.overlay > * {
		pointer-events: auto;
	}
	.top-left {
		top: 1rem;
		left: 1rem;
		padding: 0.5rem 0.7rem;
		background: color-mix(in srgb, var(--card) 88%, transparent);
		display: grid;
		gap: 0.4rem;
		max-width: min(320px, 60%);
	}
	.hint {
		pointer-events: none !important;
	}
	.floor-card {
		display: grid;
		gap: 0.15rem;
		background: var(--card);
		border: 1px solid var(--rule);
		padding: 0.6rem 0.8rem;
	}
	.floor-card strong {
		font-family: var(--font-display);
		font-weight: 500;
		font-size: 1.1rem;
	}
	.layers {
		top: 1rem;
		right: 1rem;
		display: grid;
		gap: 0.3rem;
		background: color-mix(in srgb, var(--card) 92%, transparent);
		border: 1px solid var(--rule);
		padding: 0.55rem 0.75rem;
		font-size: 0.82rem;
	}
	.layers summary {
		cursor: pointer;
		list-style: none;
		display: flex;
		align-items: center;
		gap: 0.4rem;
		font-weight: 500;
	}
	.layers summary::-webkit-details-marker {
		display: none;
	}
	.layers .check {
		align-items: center;
		gap: 0.45rem;
	}
	.layers input {
		margin: 0;
	}
	.sw {
		width: 0.8rem;
		height: 0.8rem;
		display: inline-block;
	}
	.sw.asa {
		background: #3d5a80;
		opacity: 0.6;
	}
	.sw.passage {
		background: #b28a2e;
		opacity: 0.7;
	}
	.sw.ctx {
		border: 1px solid #8a8170;
	}
	.bottom {
		bottom: 1rem;
		left: 50%;
		transform: translateX(-50%);
		display: flex;
		gap: 0.6rem;
		align-items: center;
	}
	.bottom.side {
		left: auto;
		right: 1rem;
		transform: none;
	}
	.bottom-left {
		left: 1rem;
		bottom: 1rem;
		display: flex;
		gap: 0.5rem;
		align-items: center;
	}
	.recenter {
		background: var(--card);
	}
	.place-hint {
		background: var(--ink);
		color: var(--paper);
		padding: 0.5rem 0.8rem;
		font-size: 0.88rem;
		white-space: nowrap;
	}
	.scene-empty {
		height: 100%;
		display: grid;
		place-content: center;
		text-align: center;
		gap: 0.4rem;
		padding: 1rem;
	}
	.scene-empty .serif {
		font-size: 1.3rem;
	}

	.columns {
		display: grid;
		grid-template-columns: minmax(0, 1fr) 320px;
		gap: 2.6rem;
		align-items: start;
	}
	.empty {
		padding: 1rem 0;
	}
	.tickets {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	.trow {
		display: grid;
		grid-template-columns: 2rem minmax(0, 1fr) auto;
		gap: 0.9rem;
		align-items: center;
		padding: 0.85rem 0.4rem;
		border-bottom: 1px solid var(--line);
		color: inherit;
		text-decoration: none !important;
		transition: background 0.12s;
	}
	.trow:hover,
	.trow.on {
		background: var(--card);
	}
	.n {
		width: 1.6rem;
		height: 1.6rem;
		border-radius: 50%;
		display: grid;
		place-items: center;
		font-size: 0.75rem;
		font-weight: 600;
		color: var(--c);
		border: 1.5px solid var(--c);
	}
	.n.pinned {
		background: var(--c);
		color: #fff;
	}
	.trow.on .n {
		transform: scale(1.12);
	}
	.main {
		display: grid;
		gap: 0.1rem;
		min-width: 0;
	}
	.title {
		font-family: var(--font-display);
		font-size: 1.12rem;
		line-height: 1.25;
	}
	.side {
		display: flex;
		align-items: center;
		gap: 0.9rem;
	}
	.nobody {
		color: var(--brick);
		font-style: italic;
		font-family: var(--font-display);
		font-size: 0.95rem;
	}
	.annonce {
		padding: 1rem 0;
		border-bottom: 1px solid var(--line);
		display: grid;
		gap: 0.3rem;
	}
	.annonce h3 {
		font-size: 1.15rem;
	}
	.annonce p {
		color: var(--ink-2);
		white-space: pre-line;
	}
	.post {
		padding: 1rem 0;
	}

	@media (max-width: 1100px) {
		.columns {
			grid-template-columns: 1fr;
		}
	}
	@media (max-width: 860px) {
		.bottom-left {
			top: 3.6rem;
			bottom: auto;
			left: auto;
			right: 1rem;
			flex-direction: column;
			align-items: flex-end;
		}
		.scene {
			height: 74vh;
			margin-inline: -1rem;
			border-inline: none;
		}
		.layers {
			font-size: 0.75rem;
			padding: 0.4rem 0.55rem;
		}
		.top-left .hint {
			display: none;
		}
		.trow {
			grid-template-columns: 1.8rem minmax(0, 1fr);
		}
		.side {
			grid-column: 2;
			justify-content: space-between;
		}
	}
</style>
