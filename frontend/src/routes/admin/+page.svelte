<script lang="ts">
	import QRCode from 'qrcode';
	import { api, atLeast, ROLE_LABEL, type Role } from '#lib/api.ts';
	import { session } from '#lib/session.svelte.ts';

	interface UserRow {
		id: string;
		email: string | null;
		phone: string | null;
		display_name: string;
		role: Role;
		status: 'pending' | 'active' | 'disabled';
		building: string | null;
		apartment: string | null;
	}
	interface Invite {
		code: string;
		label: string;
		role: 'owner' | 'resident';
		auto_approve: boolean;
		active: boolean;
	}

	let users = $state<UserRow[]>([]);
	let invites = $state<Invite[]>([]);
	let qr = $state<Record<string, string>>({});
	let draft = $state({ label: '', role: 'resident', auto_approve: false });

	const isAdmin = $derived(atLeast(session.user, 'admin'));
	const joinUrl = (code: string) => `${location.origin}/rejoindre?code=${code}`;

	async function load() {
		[users, invites] = await Promise.all([api.get<UserRow[]>('/admin/users'), api.get<Invite[]>('/admin/invites')]);
		for (const i of invites) qr[i.code] = await QRCode.toDataURL(joinUrl(i.code), { margin: 1, width: 240 });
	}
	if (atLeast(session.user, 'council')) load();

	async function updateUser(id: string, patch: Partial<Pick<UserRow, 'role' | 'status'>>) {
		await api.patch(`/admin/users/${id}`, patch);
		await load();
	}

	async function createInvite(e: SubmitEvent) {
		e.preventDefault();
		await api.post('/admin/invites', draft);
		draft = { label: '', role: 'resident', auto_approve: false };
		await load();
	}

	async function toggleInvite(i: Invite) {
		await api.patch(`/admin/invites/${i.code}`, { active: !i.active });
		await load();
	}

	const pending = $derived(users.filter((u) => u.status === 'pending'));
	const others = $derived(users.filter((u) => u.status !== 'pending'));
</script>

<h1>Membres</h1>

{#if pending.length}
	<h2>Inscriptions à valider ({pending.length})</h2>
	<div class="stack">
		{#each pending as u (u.id)}
			<div class="card row between">
				<div>
					<strong>{u.display_name}</strong> · {ROLE_LABEL[u.role]}<br />
					<span class="muted">{u.email} {u.phone ?? ''} · {u.building ?? ''} {u.apartment ?? ''}</span>
				</div>
				<div class="row">
					<button onclick={() => updateUser(u.id, { status: 'active' })}>Valider</button>
					<button class="secondary" onclick={() => updateUser(u.id, { status: 'disabled' })}>Refuser</button>
				</div>
			</div>
		{/each}
	</div>
{/if}

<h2>Annuaire</h2>
<div class="table-wrap">
	<table>
		<thead><tr><th>Nom</th><th>Contact</th><th>Logement</th><th>Rôle</th><th>Statut</th></tr></thead>
		<tbody>
			{#each others as u (u.id)}
				<tr class:disabled={u.status === 'disabled'}>
					<td>{u.display_name}</td>
					<td>{u.email ?? ''}<br /><span class="muted">{u.phone ?? ''}</span></td>
					<td>{u.building ?? ''} {u.apartment ?? ''}</td>
					<td>
						<select value={u.role} onchange={(e) => updateUser(u.id, { role: (e.currentTarget as HTMLSelectElement).value as Role })}>
							{#each Object.entries(ROLE_LABEL) as [r, label]}
								<option value={r} disabled={!isAdmin && (r === 'council' || r === 'admin')}>{label}</option>
							{/each}
						</select>
					</td>
					<td>
						{#if u.status === 'active'}
							<button class="link" onclick={() => updateUser(u.id, { status: 'disabled' })}>Désactiver</button>
						{:else}
							<button class="link" onclick={() => updateUser(u.id, { status: 'active' })}>Réactiver</button>
						{/if}
					</td>
				</tr>
			{/each}
		</tbody>
	</table>
</div>

<h2>QR codes d'invitation</h2>
<p class="muted">
	À imprimer et afficher dans le hall. Changez de code (et désactivez l'ancien) si l'affiche est abîmée ou
	si trop d'inscriptions indésirables arrivent.
</p>
<form class="card row" onsubmit={createInvite}>
	<label class="grow">Libellé <input required bind:value={draft.label} placeholder="ex. Affiche hall immeuble gauche" /></label>
	<label>
		Rôle
		<select bind:value={draft.role}>
			<option value="resident">Résident / locataire</option>
			<option value="owner">Copropriétaire</option>
		</select>
	</label>
	<label class="row plain"><input type="checkbox" bind:checked={draft.auto_approve} /> Validation automatique</label>
	<button>Créer</button>
</form>
<div class="invites">
	{#each invites as i (i.code)}
		<div class="card invite" class:disabled={!i.active}>
			{#if qr[i.code]}<img src={qr[i.code]} alt="QR code {i.label}" />{/if}
			<strong>{i.label}</strong>
			<span class="muted">{ROLE_LABEL[i.role]} · {i.auto_approve ? 'auto' : 'validation manuelle'}</span>
			<code>{i.code}</code>
			<button class="link" onclick={() => toggleInvite(i)}>{i.active ? 'Désactiver' : 'Réactiver'}</button>
		</div>
	{/each}
</div>

<style>
	.between {
		justify-content: space-between;
	}
	.grow {
		flex: 1 1 220px;
	}
	.plain {
		font-weight: 400;
	}
	.table-wrap {
		overflow-x: auto;
	}
	table {
		width: 100%;
		border-collapse: collapse;
	}
	th,
	td {
		text-align: left;
		padding: 0.45rem 0.5rem;
		border-bottom: 1px solid var(--line);
		vertical-align: top;
	}
	td select {
		width: auto;
		padding: 0.2rem 0.4rem;
	}
	.disabled {
		opacity: 0.5;
	}
	.invites {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
		gap: 0.75rem;
		margin-top: 0.75rem;
	}
	.invite {
		display: grid;
		justify-items: center;
		gap: 0.3rem;
		text-align: center;
	}
	.invite img {
		width: 180px;
		height: 180px;
		background: #fff;
		padding: 6px;
		border-radius: 6px;
	}
</style>
