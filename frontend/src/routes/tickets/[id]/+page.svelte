<script lang="ts">
	import { page } from '$app/state';
	import { api, atLeast, KIND_LABEL, STATUS_LABEL, type Activity, type Attachment, type TicketDetail, type TicketStatus } from '#lib/api.ts';
	import { session, people } from '#lib/session.svelte.ts';
	import { KIND_ICON, KIND_TONE, PRIORITY_LABEL, STATUS_TONE, fromNow, isClosed } from '#lib/ui.ts';
	import Icon from '#lib/components/Icon.svelte';
	import Avatar from '#lib/components/Avatar.svelte';
	import Person from '#lib/components/Person.svelte';
	import Files from '#lib/components/Files.svelte';

	let d = $state<TicketDetail | null>(null);
	let notFound = $state(false);
	let body = $state('');
	let asInfo = $state(false);
	let busy = $state(false);
	let error = $state('');
	let attachments = $state<Attachment[]>([]);
	let pending = $state<File[]>([]);
	let dragging = $state(false);
	let picker = $state<HTMLInputElement>();
	let camera = $state<HTMLInputElement>();
	const byComment = $derived.by(() => {
		const m = new Map<string, Attachment[]>();
		for (const a of attachments) if (a.comment_id) m.set(a.comment_id, [...(m.get(a.comment_id) ?? []), a]);
		return m;
	});
	const canRemove = (a: Attachment) => isCouncil || a.uploaded_by === me.id;

	const t = $derived(d?.ticket);
	const me = $derived(session.user!);
	const isCouncil = $derived(atLeast(session.user, 'council'));
	const isOwner = $derived(atLeast(session.user, 'owner'));
	const mine = $derived(!!t && t.assignee_id === me.id);
	const candidates = $derived(Object.values(people.byName).sort((a, b) => a.display_name.localeCompare(b.display_name)));

	async function load() {
		try {
			[d, attachments] = await Promise.all([
				api.get<TicketDetail>(`/tickets/${page.params.id}`),
				api.get<Attachment[]>(`/tickets/${page.params.id}/attachments`).catch(() => [])
			]);
		} catch {
			notFound = true;
		}
	}
	load();

	async function act(fn: () => Promise<unknown>) {
		busy = true;
		error = '';
		try {
			await fn();
			await load();
		} catch (e) {
			error = (e as Error).message;
		} finally {
			busy = false;
		}
	}
	const claim = () => act(() => api.post(`/tickets/${t!.id}/claim`));
	const unclaim = () => act(() => api.post(`/tickets/${t!.id}/unclaim`));
	const setStatus = (status: TicketStatus) => act(() => api.patch(`/tickets/${t!.id}`, { status }));
	const setPriority = (priority: string) => act(() => api.patch(`/tickets/${t!.id}`, { priority }));
	const assign = (assignee_id: string) => assignee_id && act(() => api.patch(`/tickets/${t!.id}`, { assignee_id }));

	function addFiles(list: FileList | null | undefined) {
		const fs = Array.from(list ?? []);
		const big = fs.find((f) => f.size > 25 * 1024 * 1024);
		if (big) error = `« ${big.name} » dépasse 25 Mo`;
		pending = [...pending, ...fs.filter((f) => f.size <= 25 * 1024 * 1024)];
		if (picker) picker.value = '';
		if (camera) camera.value = '';
	}
	const unpend = (i: number) => (pending = pending.filter((_, j) => j !== i));
	const removeAttachment = (a: Attachment) => act(() => api.del(`/tickets/${t!.id}/attachments/${a.id}`));

	async function send(e: SubmitEvent) {
		e.preventDefault();
		if (!body.trim() && !pending.length) return;
		const files = pending;
		await act(async () => {
			const id = await api.post<string>(`/tickets/${t!.id}/comments`, { body, info: asInfo, files: files.length > 0 });
			if (files.length) await api.upload(`/tickets/${t!.id}/attachments?comment=${id}`, files);
		});
		if (!error) {
			body = '';
			asInfo = false;
			pending = [];
		}
	}
	const preview = (f: File) => (f.type.startsWith('image/') ? URL.createObjectURL(f) : null);

	function eventText(a: Activity): string {
		switch (a.kind) {
			case 'created':
				return 'a ouvert le sujet';
			case 'assigned':
				return a.body === a.author_name ? 's’en charge' : `a confié le sujet à ${a.body}`;
			case 'unassigned':
				return a.body === a.author_name ? 'a libéré le sujet' : `a retiré ${a.body} du sujet`;
			case 'status':
				return `a passé le statut à « ${STATUS_LABEL[a.body as TicketStatus] ?? a.body} »`;
			case 'attachment':
				return `a joint « ${a.body} »`;
			case 'attachment_removed':
				return `a retiré « ${a.body} »`;
			case 'priority':
				return `a mis la priorité sur « ${PRIORITY_LABEL[a.body as keyof typeof PRIORITY_LABEL] ?? a.body} »`;
			default:
				return '';
		}
	}
	const EVENT_ICON: Record<string, string> = { created: 'sparkle', assigned: 'userPlus', unassigned: 'logout', status: 'arrowRight', priority: 'alert', attachment: 'clip', attachment_removed: 'trash' };

	const STATUS_FLOW: TicketStatus[] = ['open', 'in_progress', 'waiting_syndic', 'done', 'cancelled'];
</script>

{#if notFound}
	<div class="card" style="text-align:center;padding:3rem">
		<h2>Sujet introuvable</h2>
		<p class="muted">Il a peut-être été supprimé, ou vous n'y avez pas accès.</p>
		<p style="margin-top:1rem"><a class="btn ghost" href="/tickets">Retour aux sujets</a></p>
	</div>
{:else if !d || !t}
	<p class="muted hand">Chargement…</p>
{:else}
	<a class="back" href="/tickets"><Icon name="chevronLeft" size={18} /> Tous les sujets</a>

	<header class="head">
		<div class="row chips">
			<span class="chip fill tone-{KIND_TONE[t.kind]}"><Icon name={KIND_ICON[t.kind]} size={14} stroke={2.4} /> {KIND_LABEL[t.kind]}</span>
			<span class="stamp tone-{STATUS_TONE[t.status]}">{STATUS_LABEL[t.status]}</span>
			{#if t.priority !== 'normal'}<span class="chip tone-{t.priority === 'low' ? 'muted' : 'brick'}">{PRIORITY_LABEL[t.priority]}</span>{/if}
		</div>
		<h1>{t.title}</h1>
		<p class="muted small byline">
			<Person name={t.created_by_name} size={1.4} /> a ouvert ce sujet {fromNow(t.created_at)}
			{#if t.meeting_title}· issu de <a href="/reunions/{t.meeting_id}">{t.meeting_title}</a>{/if}
		</p>
	</header>

	<div class="layout">
		<div class="main stack">
			<!-- Qui s'en charge : l'info n°1 -->
			<section class="owner-panel card" class:free={!t.assignee_id && !isClosed(t.status)} class:mine>
				{#if t.assignee_name}
					<div class="owner-who">
						<Avatar name={t.assignee_name} size={3.4} />
						<div>
							<span class="owner-lbl">{isClosed(t.status) ? 'A porté ce sujet' : 'S’en charge'}</span>
							<strong class="owner-name">{mine ? 'Vous' : t.assignee_name}</strong>
							{#if mine && !isClosed(t.status)}<span class="hand note">Merci&nbsp;!</span>{/if}
						</div>
					</div>
					{#if !isClosed(t.status) && (mine || isCouncil)}
						<button class="btn sm quiet" onclick={unclaim} disabled={busy}><Icon name="logout" size={16} /> {mine ? 'Je ne peux plus' : 'Libérer'}</button>
					{/if}
				{:else if isClosed(t.status)}
					<p class="muted">Ce sujet est clos.</p>
				{:else}
					<div class="owner-who">
						<span class="nobody">?</span>
						<div>
							<span class="owner-lbl">S’en charge</span>
							<strong class="owner-name">Personne pour l’instant</strong>
						</div>
					</div>
					{#if d.can_claim}
						<button class="btn sun lg" onclick={claim} disabled={busy}><Icon name="userPlus" size={20} /> Je m'en charge</button>
					{/if}
				{/if}
				{#if isCouncil && !isClosed(t.status)}
					<label class="assign small muted">
						Confier à
						<select onchange={(e) => assign(e.currentTarget.value)} value="">
							<option value="">— choisir —</option>
							{#each candidates as p (p.id)}<option value={p.id}>{p.display_name}</option>{/each}
						</select>
					</label>
				{/if}
			</section>

			{#if d.infos.length}
				<section class="infos">
					<h2 class="infos-title"><Icon name="sparkle" size={20} /> À savoir</h2>
					<ul>
						{#each d.infos as i (i.id)}
							<li>
								<p>{i.body}</p>
								<span class="muted small"><Avatar name={i.author_name} size={1.2} /> {fromNow(i.created_at)}</span>
							</li>
						{/each}
					</ul>
				</section>
			{/if}

			{#if t.body}
				<section class="card soft desc">{t.body}</section>
			{/if}

			<section>
				<h2 class="fil-title">Le fil du sujet</h2>
				<ol class="timeline">
					{#each d.activity as a (a.id)}
						{#if a.kind === 'comment' || a.kind === 'info'}
							<li class="msg" class:info={a.kind === 'info'} class:self={a.author_name === me.display_name}>
								<Avatar name={a.author_name} size={2.2} />
								<div class="bubble">
									<div class="bubble-head">
										<strong>{a.author_name === me.display_name ? 'Vous' : a.author_name.split(' ')[0]}</strong>
										{#if a.kind === 'info'}<span class="chip fill tone-plum"><Icon name="sparkle" size={12} /> À savoir</span>{/if}
										<span class="muted small">{fromNow(a.created_at)}</span>
									</div>
									{#if a.body}<p>{a.body}</p>{/if}
									{#if byComment.get(a.id)?.length}
										<div class="bubble-files"><Files items={byComment.get(a.id)!} ticketId={t.id} {canRemove} onremove={removeAttachment} /></div>
									{:else if !a.body}
										<p class="muted small">Pièce jointe retirée</p>
									{/if}
								</div>
							</li>
						{:else}
							<li class="event">
								<span class="ev-dot"><Icon name={EVENT_ICON[a.kind] ?? 'clock'} size={14} stroke={2.4} /></span>
								<Avatar name={a.author_name} size={1.5} />
								<span><strong>{a.author_name === me.display_name ? 'Vous' : a.author_name.split(' ')[0]}</strong> {eventText(a)}</span>
								<span class="muted small">· {fromNow(a.created_at)}</span>
							</li>
						{/if}
					{/each}
				</ol>

				<form
					class="composer card"
					class:dragging
					onsubmit={send}
					ondragover={(e) => {
						e.preventDefault();
						dragging = true;
					}}
					ondragleave={() => (dragging = false)}
					ondrop={(e) => {
						e.preventDefault();
						dragging = false;
						addFiles(e.dataTransfer?.files);
					}}
				>
					<Avatar name={me.display_name} size={2.2} />
					<div class="stack grow">
						<textarea bind:value={body} rows="3" placeholder={asInfo ? 'Une information importante à retenir (date, montant, décision, contact…)' : 'Donner des nouvelles, poser une question, joindre une photo ou un devis…'}></textarea>
						{#if pending.length}
							<ul class="pending">
								{#each pending as f, i (f.name + i)}
									{@const src = preview(f)}
									<li>
										{#if src}<img {src} alt="" />{:else}<Icon name="file" size={16} />{/if}
										<span class="pname">{f.name}</span>
										<button type="button" class="px" title="Retirer" onclick={() => unpend(i)}><Icon name="x" size={13} /></button>
									</li>
								{/each}
							</ul>
						{/if}
						<div class="row between">
							<div class="row tools">
								<button type="button" class="tool" title="Joindre des fichiers" onclick={() => picker?.click()}><Icon name="clip" size={18} /></button>
								<button type="button" class="tool cam" title="Prendre une photo" onclick={() => camera?.click()}><Icon name="camera" size={18} /></button>
								{#if isOwner}
									<label class="check small"><input type="checkbox" bind:checked={asInfo} /> Épingler en « À savoir »</label>
								{/if}
							</div>
							<button class="btn" type="submit" disabled={busy || (!body.trim() && !pending.length)}><Icon name="send" size={16} /> {busy && pending.length ? 'Envoi…' : 'Envoyer'}</button>
						</div>
						<input bind:this={picker} type="file" multiple hidden accept="image/*,.pdf,.doc,.docx,.xls,.xlsx,.odt,.ods,.txt,.csv" onchange={(e) => addFiles(e.currentTarget.files)} />
						<input bind:this={camera} type="file" hidden accept="image/*" capture="environment" onchange={(e) => addFiles(e.currentTarget.files)} />
					</div>
				</form>
				{#if error}<p class="error">{error}</p>{/if}
			</section>
		</div>

		<aside class="side stack">
			{#if d.can_edit}
				<section class="card flat stack">
					<h3>Où en est-on&nbsp;?</h3>
					<div class="status-list">
						{#each STATUS_FLOW as s (s)}
							<button class="st tone-{STATUS_TONE[s]}" class:on={t.status === s} onclick={() => setStatus(s)} disabled={busy || t.status === s}>
								<span class="st-dot"></span>{STATUS_LABEL[s]}
							</button>
						{/each}
					</div>
					<label class="field small">Priorité
						<select value={t.priority} onchange={(e) => setPriority(e.currentTarget.value)}>
							{#each Object.entries(PRIORITY_LABEL) as [k, l] (k)}<option value={k}>{l}</option>{/each}
						</select>
					</label>
				</section>
			{/if}
			{#if attachments.length}
				<section class="card flat stack files-all">
					<h3><Icon name="clip" size={17} /> Fichiers du sujet <span class="n">{attachments.length}</span></h3>
					<Files items={attachments} ticketId={t.id} {canRemove} onremove={removeAttachment} small />
					<a class="small" href="/documents">Aussi dans Documents › Sujets</a>
				</section>
			{/if}
			<section class="card soft facts">
				<dl>
					{#if t.location}<dt>Lieu</dt><dd><Icon name="mapPin" size={15} /> {t.location}</dd>{/if}
					{#if t.due_date}<dt>Échéance</dt><dd>{new Date(t.due_date).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' })}</dd>{/if}
					<dt>Visible par</dt><dd>{t.audience === 'all' ? 'Tout le monde' : t.audience === 'owners' ? 'Copropriétaires' : 'Conseil syndical'}</dd>
					<dt>Mis à jour</dt><dd>{fromNow(t.updated_at)}</dd>
					{#if t.meeting_title}<dt>Origine</dt><dd><a href="/reunions/{t.meeting_id}">{t.meeting_title}</a></dd>{/if}
				</dl>
			</section>
		</aside>
	</div>
{/if}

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
	.head {
		display: grid;
		gap: 0.6rem;
		margin-bottom: 1.5rem;
	}
	.chips {
		gap: 0.5rem;
	}
	.byline {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.35rem;
	}
	.layout {
		display: grid;
		grid-template-columns: 1fr 290px;
		gap: 1.6rem;
		align-items: start;
	}
	.owner-panel {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 1rem;
		padding: 1.1rem 1.3rem;
	}
	.owner-panel.free {
		background: repeating-linear-gradient(-45deg, var(--card), var(--card) 12px, var(--brick-soft) 12px, var(--brick-soft) 14px);
		border-style: dashed;
	}
	.owner-panel.mine {
		background: linear-gradient(100deg, var(--sun-soft), var(--card) 70%);
	}
	.owner-who {
		display: flex;
		align-items: center;
		gap: 0.9rem;
	}
	.owner-who > div {
		display: grid;
		line-height: 1.15;
	}
	.owner-lbl {
		font-size: 0.75rem;
		font-weight: 800;
		text-transform: uppercase;
		letter-spacing: 0.08em;
		color: var(--muted);
	}
	.owner-name {
		font-family: var(--font-display);
		font-size: 1.4rem;
	}
	.free .owner-name {
		color: var(--brick);
	}
	.note {
		color: var(--green);
	}
	.nobody {
		width: 3.4rem;
		height: 3.4rem;
		display: grid;
		place-items: center;
		border: 2.5px dashed var(--brick);
		border-radius: 50%;
		font-family: var(--font-hand);
		font-size: 2rem;
		font-weight: 700;
		color: var(--brick);
		background: var(--card);
	}
	.assign {
		flex-basis: 100%;
		display: flex !important;
		align-items: center;
		gap: 0.6rem;
		font-weight: 700;
	}
	.assign select {
		width: auto;
		padding: 0.3rem 0.6rem;
	}
	.infos {
		background: var(--plum-soft);
		border: 2px solid var(--stroke);
		border-radius: var(--wobble);
		box-shadow: var(--shadow);
		padding: 1rem 1.2rem;
		transform: rotate(-0.4deg);
	}
	.infos-title {
		display: flex;
		align-items: center;
		gap: 0.4rem;
		font-size: 1.2rem;
		color: var(--plum);
		margin-bottom: 0.5rem;
	}
	.infos ul {
		margin: 0;
		padding: 0;
		list-style: none;
		display: grid;
		gap: 0.6rem;
	}
	.infos li {
		display: grid;
		gap: 0.15rem;
		padding-left: 1.1rem;
		position: relative;
	}
	.infos li::before {
		content: '✦';
		position: absolute;
		left: 0;
		color: var(--plum);
	}
	.infos p {
		font-weight: 700;
		white-space: pre-line;
	}
	.infos .small {
		display: inline-flex;
		align-items: center;
		gap: 0.3rem;
	}
	.desc {
		white-space: pre-line;
		font-size: 1.02rem;
	}
	.fil-title {
		font-size: 1.2rem;
		margin: 0.6rem 0 0.9rem;
	}
	.timeline {
		list-style: none;
		margin: 0 0 1rem;
		padding: 0 0 0 0.2rem;
		display: grid;
		gap: 0.8rem;
		position: relative;
	}
	.timeline::before {
		content: '';
		position: absolute;
		left: 1.25rem;
		top: 0.5rem;
		bottom: 0.5rem;
		border-left: 2px dashed var(--line);
	}
	.event {
		position: relative;
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.45rem;
		font-size: 0.9rem;
		color: var(--ink-2);
		padding-left: 0.6rem;
	}
	.ev-dot {
		width: 1.5rem;
		height: 1.5rem;
		display: grid;
		place-items: center;
		border-radius: 50%;
		background: var(--paper);
		border: 2px solid var(--line);
		color: var(--muted);
		z-index: 1;
	}
	.msg {
		position: relative;
		display: flex;
		gap: 0.7rem;
		align-items: flex-start;
		z-index: 1;
	}
	.bubble {
		flex: 1;
		min-width: 0;
		background: var(--card);
		border: 2px solid var(--stroke);
		border-radius: 4px 16px 16px 16px;
		padding: 0.6rem 0.9rem;
		box-shadow: var(--shadow-sm);
	}
	.msg.self .bubble {
		background: var(--green-soft);
	}
	.msg.info .bubble {
		background: var(--plum-soft);
	}
	.bubble-head {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.5rem;
		margin-bottom: 0.2rem;
	}
	.bubble p {
		white-space: pre-line;
	}
	.composer {
		display: flex;
		gap: 0.7rem;
		align-items: flex-start;
		padding: 0.9rem;
	}
	.side {
		position: sticky;
		top: 5.5rem;
	}
	.status-list {
		display: grid;
		gap: 0.3rem;
	}
	.st {
		display: flex;
		align-items: center;
		gap: 0.55rem;
		font: inherit;
		font-weight: 700;
		font-size: 0.92rem;
		text-align: left;
		padding: 0.45rem 0.65rem;
		background: none;
		border: 2px solid transparent;
		border-radius: var(--wobble-sm);
		color: var(--ink-2);
		cursor: pointer;
	}
	.st:hover:not(:disabled) {
		background: var(--card-2);
	}
	.st.on {
		color: var(--ink);
		background: var(--soft);
		border-color: var(--stroke);
		cursor: default;
		opacity: 1;
	}
	.st-dot {
		width: 0.8rem;
		height: 0.8rem;
		border-radius: 50%;
		border: 2px solid currentColor;
	}
	.st.on .st-dot {
		background: currentColor;
	}
	.st {
		color: var(--ink-2);
	}
	.st .st-dot {
		color: inherit;
	}
	.st.tone-sun .st-dot { color: #c58a14; }
	.st.tone-sky .st-dot { color: var(--sky); }
	.st.tone-plum .st-dot { color: var(--plum); }
	.st.tone-green .st-dot { color: var(--green); }
	.st.tone-muted .st-dot { color: var(--muted); }
	.facts dl {
		margin: 0;
		display: grid;
		grid-template-columns: auto 1fr;
		gap: 0.5rem 0.8rem;
		font-size: 0.9rem;
	}
	.facts dt {
		color: var(--muted);
		font-weight: 700;
	}
	.facts dd {
		margin: 0;
		display: flex;
		align-items: center;
		gap: 0.25rem;
	}
	@media (max-width: 860px) {
		.layout {
			grid-template-columns: 1fr;
		}
		.side {
			position: static;
		}
	}
	.bubble-files {
		margin-top: 0.45rem;
		display: grid;
		gap: 0.4rem;
	}
	.composer.dragging {
		box-shadow: 0 0 0 2px var(--accent, #c4553a);
	}
	.tools {
		gap: 0.3rem;
		align-items: center;
	}
	.tool {
		display: inline-grid;
		place-items: center;
		width: 2.1rem;
		height: 2.1rem;
		border-radius: 8px;
		border: 0;
		background: transparent;
		color: inherit;
		cursor: pointer;
	}
	.tool:hover {
		background: var(--surface-2, #f1ece2);
	}
	.tool.cam {
		display: none;
	}
	@media (hover: none) and (pointer: coarse) {
		.tool.cam {
			display: inline-grid;
		}
	}
	.pending {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-wrap: wrap;
		gap: 0.4rem;
	}
	.pending li {
		display: inline-flex;
		align-items: center;
		gap: 0.4rem;
		padding: 0.2rem 0.3rem 0.2rem 0.25rem;
		border-radius: 8px;
		background: var(--surface-2, #f1ece2);
		font-size: 0.85rem;
		max-width: 16rem;
	}
	.pending img {
		width: 1.9rem;
		height: 1.9rem;
		object-fit: cover;
		border-radius: 5px;
	}
	.pname {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.px {
		border: 0;
		background: transparent;
		color: inherit;
		cursor: pointer;
		display: inline-grid;
		place-items: center;
		padding: 0.15rem;
	}
	.files-all h3 {
		display: flex;
		align-items: center;
		gap: 0.4rem;
	}
	.files-all .n {
		font-size: 0.78rem;
		font-weight: 700;
		padding: 0 0.45rem;
		border-radius: 99px;
		background: var(--line, #e6e0d4);
	}
</style>
