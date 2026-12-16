<script lang="ts">
	import QRCode from 'qrcode';
	import { api, atLeast, ROLE_LABEL, fmtDate, type Role } from '#lib/api.ts';
	import { session, loadPeople } from '#lib/session.svelte.ts';
	import Icon from '#lib/components/Icon.svelte';
	import Person from '#lib/components/Person.svelte';
	import Empty from '#lib/components/Empty.svelte';
	import { RELATION_FR, type LotInfo } from '#lib/components/Maquette3D.svelte';

	interface UserRow {
		id: string;
		email: string | null;
		phone: string | null;
		display_name: string;
		role: Role;
		status: 'pending' | 'active' | 'disabled';
		building: string | null;
		apartment: string | null;
		requested_lot: string | null;
		requested_relation: 'owner' | 'tenant' | 'resident' | null;
		created_at: string;
	}
	interface Invite {
		code: string;
		label: string;
		role: 'owner' | 'resident';
		active: boolean;
	}

	let users = $state<UserRow[]>([]);
	let invites = $state<Invite[]>([]);
	let lots = $state<LotInfo[]>([]);
	let qr = $state<Record<string, string>>({});
	let draft = $state({ label: '', role: 'resident' });
	let filter = $state('');
	// choix de logement par inscription en attente (pré-rempli avec ce que la personne a indiqué)
	let choice = $state<Record<string, { lot: string; relation: string }>>({});

	const isAdmin = $derived(atLeast(session.user, 'admin'));
	// Lien court : la page /i/<code> donne un bel aperçu dans WhatsApp puis ouvre le formulaire.
	const joinUrl = (code: string) => `${location.origin}/i/${code}`;
	let copied = $state('');
	const shareText = (i: Invite) =>
		i.role === 'owner'
			? `Bonjour à tous ! La copropriété a maintenant son espace en ligne : signalements, suivi des sujets avec le syndic et documents de la copro. Pour vous inscrire (1 minute, validé par le conseil syndical) : ${joinUrl(i.code)}`
			: `Bonjour ! L'immeuble a maintenant son espace en ligne pour signaler un problème et suivre ce qui se passe dans la résidence. Pour vous inscrire (1 minute) : ${joinUrl(i.code)}`;
	async function copyUrl(i: Invite) {
		await navigator.clipboard.writeText(joinUrl(i.code));
		copied = 'url:' + i.code;
		setTimeout(() => (copied = ''), 2500);
	}
	async function copyLink(i: Invite) {
		await navigator.clipboard.writeText(shareText(i));
		copied = i.code;
		setTimeout(() => (copied = ''), 2500);
	}
	const whatsapp = (i: Invite) => `https://wa.me/?text=${encodeURIComponent(shareText(i))}`;
	async function nativeShare(i: Invite) {
		try {
			await navigator.share({ title: session.copro.name, text: shareText(i) });
		} catch {
			/* annulé */
		}
	}
	const canShare = typeof navigator !== 'undefined' && 'share' in navigator;

	async function load() {
		[users, invites, lots] = await Promise.all([
			api.get<UserRow[]>('/admin/users'),
			api.get<Invite[]>('/admin/invites'),
			api.get<LotInfo[]>('/lots').catch(() => [] as LotInfo[])
		]);
		for (const u of users.filter((u) => u.status === 'pending'))
			choice[u.id] ??= {
				lot: lots.find((l) => l.number === u.requested_lot)?.id ?? '',
				relation: u.requested_relation ?? (u.role === 'owner' ? 'owner' : 'tenant')
			};
		for (const i of invites) qr[i.code] = await QRCode.toDataURL(joinUrl(i.code), { margin: 1, width: 360 });
	}
	let started = false;
	$effect(() => {
		if (atLeast(session.user, 'council') && !started) {
			started = true;
			load();
		}
	});

	async function updateUser(id: string, patch: Record<string, unknown>) {
		await api.patch(`/admin/users/${id}`, patch);
		await load();
		await loadPeople();
	}
	function approve(u: UserRow) {
		const c = choice[u.id];
		updateUser(u.id, { status: 'active', ...(c?.lot ? { lot_id: c.lot, relation: c.relation } : {}) });
	}

	async function createInvite(e: SubmitEvent) {
		e.preventDefault();
		await api.post('/admin/invites', { ...draft, auto_approve: false });
		draft = { label: '', role: 'resident' };
		await load();
	}
	async function toggleInvite(i: Invite) {
		await api.patch(`/admin/invites/${i.code}`, { active: !i.active });
		await load();
	}
	function printInvite(i: Invite) {
		const w = window.open('', '_blank');
		if (!w) return;
		w.document.write(`<!doctype html><title>${i.label}</title><body style="font-family:Georgia,serif;text-align:center;padding:3rem">
			<h1 style="font-weight:400;font-size:2.4rem;margin:0">${session.copro.name}</h1>
			<p style="font-size:1.3rem">Annonces, signalements et suivi de l'immeuble</p>
			<img src="${qr[i.code]}" style="width:12cm;height:12cm"/>
			<p style="font-size:1.2rem">Scannez avec l'appareil photo de votre téléphone pour rejoindre l'espace de la résidence.</p>
			<p style="color:#666">ou ${location.host}/i/${i.code}</p></body>`);
		w.document.close();
		w.onload = () => w.print();
	}

	const lotsById = $derived(Object.fromEntries(lots.map((l) => [l.id, l])));
	const lotsOf = (id: string) => lots.filter((l) => l.occupants.some((o) => o.user_id === id));
	const lotName = (l: LotInfo) => `Lot ${l.number} · ${l.label}`;
	const pending = $derived(users.filter((u) => u.status === 'pending'));
	const others = $derived(
		users
			.filter((u) => u.status !== 'pending')
			.filter((u) => !filter.trim() || `${u.display_name} ${u.email ?? ''} ${u.phone ?? ''}`.toLowerCase().includes(filter.trim().toLowerCase()))
	);
	const apartments = $derived(lots.filter((l) => l.kind === 'appartement'));
</script>

<header class="page-head">
	<div>
		<span class="eyebrow">Conseil syndical</span>
		<h1>Membres</h1>
		<p class="lead muted">Toute arrivée est validée ici, et rattachée à son logement. Personne n'entre sans votre accord.</p>
	</div>
</header>

<h2 class="section-title">Inscriptions à valider <span class="count">{pending.length}</span></h2>
{#if !pending.length}
	<p class="muted small">Aucune demande en attente. Les nouvelles demandes vous sont aussi signalées par email.</p>
{:else}
	<ul class="rows">
		{#each pending as u (u.id)}
			<li class="pending">
				<div class="who">
					<Person name={u.display_name} label={`demande du ${fmtDate(u.created_at)}`} full />
					<span class="contact">{u.email ?? ''}{u.phone ? ` · ${u.phone}` : ''}</span>
					{#if u.requested_lot || u.apartment}
						<span class="said">Indique : {[u.requested_relation && RELATION_FR[u.requested_relation], u.requested_lot && `lot ${u.requested_lot}`, u.apartment].filter(Boolean).join(' · ')}</span>
					{/if}
				</div>
				<div class="assign">
					{#if choice[u.id]}
						<select bind:value={choice[u.id].relation} aria-label="Relation au logement">
							{#each Object.entries(RELATION_FR) as [r, l] (r)}<option value={r}>{l}</option>{/each}
						</select>
						<select bind:value={choice[u.id].lot} aria-label="Logement">
							<option value="">Sans logement</option>
							{#each apartments as l (l.id)}<option value={l.id}>{lotName(l)}{l.floor ? ` · ${l.floor}` : ''}</option>{/each}
						</select>
					{/if}
				</div>
				<div class="act">
					<button class="btn sm" onclick={() => approve(u)}><Icon name="check" size={15} /> Valider</button>
					<button class="btn quiet sm" onclick={() => updateUser(u.id, { status: 'disabled' })}>Refuser</button>
				</div>
			</li>
		{/each}
	</ul>
{/if}

<h2 class="section-title">
	Annuaire <span class="count">{users.filter((u) => u.status === 'active').length} actifs</span>
	<label class="search mini">
		<Icon name="search" size={15} />
		<input type="search" placeholder="Nom, email…" bind:value={filter} aria-label="Filtrer l'annuaire" />
	</label>
</h2>
{#if others.length}
	<ul class="rows">
		{#each others as u (u.id)}
			<li class="member" class:off={u.status === 'disabled'}>
				<Person name={u.display_name} label={u.status === 'disabled' ? 'Désactivé' : ROLE_LABEL[u.role]} full />
				<span class="contact">{u.email ?? ''}{u.phone && !u.phone.startsWith('supprimé') ? ` · ${u.phone}` : ''}</span>
				<span class="lots">
					{#each lotsOf(u.id) as l (l.id)}
						<a class="chip" href="/lots#lot-{l.number}">Lot {l.number}</a>
					{:else}
						<a class="chip empty" href="/lots">Aucun lot</a>
					{/each}
				</span>
				<select value={u.role} onchange={(e) => updateUser(u.id, { role: (e.currentTarget as HTMLSelectElement).value })} aria-label="Rôle de {u.display_name}">
					{#each Object.entries(ROLE_LABEL) as [r, label] (r)}
						<option value={r} disabled={!isAdmin && (r === 'council' || r === 'admin')}>{label}</option>
					{/each}
				</select>
				{#if u.status === 'active'}
					<button class="btn quiet sm" onclick={() => updateUser(u.id, { status: 'disabled' })}>Désactiver</button>
				{:else}
					<button class="btn quiet sm" onclick={() => updateUser(u.id, { status: 'active' })}>Réactiver</button>
				{/if}
			</li>
		{/each}
	</ul>
{:else}
	<Empty art="people" title="Personne" text="Aucun membre ne correspond." />
{/if}

<h2 class="section-title">Invitations <span class="count">liens et QR codes</span></h2>
<p class="muted small">
	Une invitation = un lien à coller dans un groupe (WhatsApp, email…) et un QR code à afficher dans le hall. Chaque
	inscription reste à valider ici. Si un lien circule trop largement, créez-en un nouveau et désactivez l'ancien.
</p>
<form class="row new-invite" onsubmit={createInvite}>
	<input required bind:value={draft.label} placeholder="Libellé, ex. Groupe WhatsApp propriétaires" aria-label="Libellé de l'invitation" />
	<select bind:value={draft.role} aria-label="Public">
		<option value="resident">Habitants et locataires</option>
		<option value="owner">Copropriétaires</option>
	</select>
	<button class="btn sm"><Icon name="plus" size={15} /> Nouvelle invitation</button>
</form>
<div class="invites">
	{#each invites as i (i.code)}
		<article class="invite" class:off={!i.active}>
			<div class="qr">{#if qr[i.code]}<img src={qr[i.code]} alt="QR code {i.label}" />{/if}</div>
			<div class="body">
				<header>
					<h3>{i.label}</h3>
					<span class="chip fill tone-{i.role === 'owner' ? 'green' : 'sky'}">{i.role === 'owner' ? 'Copropriétaires' : 'Habitants'}</span>
					{#if !i.active}<span class="chip fill">Désactivée</span>{/if}
				</header>
				{#if i.active}
					<div class="linkbox">
						<span class="url" title={joinUrl(i.code)}>{joinUrl(i.code).replace(/^https?:\/\//, '')}</span>
						<button type="button" class="copy" onclick={() => copyUrl(i)}>
							<Icon name={copied === 'url:' + i.code ? 'check' : 'clip'} size={14} />
							{copied === 'url:' + i.code ? 'Copié' : 'Copier le lien'}
						</button>
					</div>
					<p class="message">{shareText(i)}</p>
					<div class="actions">
						<a class="btn sm wa" href={whatsapp(i)} target="_blank" rel="noopener"><Icon name="message" size={15} /> Envoyer sur WhatsApp</a>
						<button type="button" class="btn ghost sm" onclick={() => copyLink(i)}>
							<Icon name={copied === i.code ? 'check' : 'send'} size={15} />
							{copied === i.code ? 'Message copié' : 'Copier le message'}
						</button>
						{#if canShare}<button type="button" class="btn ghost sm" onclick={() => nativeShare(i)}>Partager…</button>{/if}
						<span class="grow"></span>
						<button type="button" class="btn quiet sm" onclick={() => printInvite(i)}><Icon name="printer" size={15} /> Affiche</button>
						<button type="button" class="btn quiet sm" onclick={() => toggleInvite(i)}>Désactiver</button>
					</div>
				{:else}
					<p class="muted small">Ce lien ne permet plus de s'inscrire.</p>
					<div class="actions"><button type="button" class="btn ghost sm" onclick={() => toggleInvite(i)}>Réactiver</button></div>
				{/if}
			</div>
		</article>
	{/each}
</div>

<style>
	.rows {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	.pending {
		display: grid;
		grid-template-columns: minmax(15rem, 1fr) minmax(16rem, 1.2fr) auto;
		gap: 1rem;
		align-items: center;
		padding: 0.9rem 0.3rem;
	}
	.who {
		display: grid;
		gap: 0.2rem;
	}
	.contact,
	.said {
		font-size: 0.82rem;
		color: var(--muted);
	}
	.said {
		color: var(--ink-2);
	}
	.assign {
		display: flex;
		gap: 0.4rem;
		flex-wrap: wrap;
	}
	.assign select {
		width: auto;
		flex: 1 1 8rem;
	}
	.act {
		display: flex;
		gap: 0.4rem;
	}
	.member {
		display: grid;
		grid-template-columns: minmax(13rem, 1fr) minmax(12rem, 1fr) minmax(8rem, auto) 9.5rem 7rem;
		gap: 1rem;
		align-items: center;
		padding: 0.6rem 0.3rem;
	}
	.member select {
		width: 100%;
		padding: 0.3rem 0.4rem;
		font-size: 0.86rem;
	}
	.off {
		opacity: 0.5;
	}
	.lots {
		display: flex;
		flex-wrap: wrap;
		gap: 0.3rem;
	}
	.chip {
		font-size: 0.76rem;
		padding: 0.15rem 0.45rem;
		border: 1px solid var(--line);
		color: var(--ink-2);
		text-decoration: none;
		white-space: nowrap;
	}
	.chip:hover {
		border-color: var(--ink);
	}
	.chip.empty {
		color: var(--muted);
		border-style: dashed;
	}
	.search.mini {
		margin-left: auto;
		font-family: var(--font-body, inherit);
		font-size: 0.85rem;
	}
	.search.mini input {
		min-width: 9rem;
		padding: 0.3rem 0;
	}
	.new-invite {
		gap: 0.5rem;
		flex-wrap: wrap;
		margin: 0.8rem 0;
	}
	.new-invite input {
		flex: 1 1 16rem;
	}
	.new-invite select {
		width: auto;
	}
	.invites {
		display: grid;
		gap: 1rem;
	}
	.invite {
		display: grid;
		grid-template-columns: 9.5rem 1fr;
		gap: 1.4rem;
		align-items: start;
		padding: 1.25rem;
		background: var(--card);
		border: 1px solid var(--line);
	}
	.invite.off {
		opacity: 0.6;
	}
	.qr img {
		display: block;
		width: 100%;
		aspect-ratio: 1;
		background: #fff;
		padding: 0.4rem;
		border: 1px solid var(--line);
	}
	.body {
		display: grid;
		gap: 0.8rem;
		min-width: 0;
	}
	.body header {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: 0.6rem;
	}
	.body h3 {
		margin: 0;
		font-family: var(--font-display);
		font-weight: 500;
		font-size: 1.3rem;
		color: var(--ink);
	}
	.linkbox {
		display: flex;
		align-items: stretch;
		border: 1px solid var(--rule);
		background: var(--paper);
		min-width: 0;
	}
	.url {
		flex: 1;
		min-width: 0;
		padding: 0.55rem 0.75rem;
		font-family: ui-monospace, 'SF Mono', Menlo, monospace;
		font-size: 0.88rem;
		color: var(--ink);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		user-select: all;
	}
	.copy {
		display: inline-flex;
		align-items: center;
		gap: 0.35rem;
		padding: 0 0.85rem;
		border: 0;
		border-left: 1px solid var(--rule);
		background: var(--card-2);
		color: var(--ink);
		font: inherit;
		font-size: 0.85rem;
		font-weight: 500;
		cursor: pointer;
		white-space: nowrap;
	}
	.copy:hover {
		background: var(--line);
	}
	.message {
		margin: 0;
		padding: 0.7rem 0.9rem;
		border-left: 3px solid var(--green);
		background: var(--green-soft);
		color: var(--ink-2);
		font-size: 0.9rem;
		line-height: 1.5;
	}
	.actions {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.5rem;
	}
	.actions .grow {
		flex: 1;
	}
	.wa {
		--bg: #1f8a4c;
		--fg: #fff;
	}
	@media (max-width: 700px) {
		.invite {
			grid-template-columns: 1fr;
		}
		.qr {
			width: 9rem;
			justify-self: center;
		}
		.actions .grow {
			display: none;
		}
		.actions .btn {
			flex: 1 1 auto;
		}
	}
	@media (max-width: 960px) {
		.pending,
		.member {
			grid-template-columns: 1fr;
			gap: 0.5rem;
		}
	}
</style>
