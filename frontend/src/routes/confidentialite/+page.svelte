<script lang="ts">
	import { goto } from '$app/navigation';
	import { api } from '#lib/api.ts';
	import { session } from '#lib/session.svelte.ts';
	import Icon from '#lib/components/Icon.svelte';

	// Mentions RGPD de l'instance. Le texte est générique : le nom de la copropriété, le contact et
	// l'hébergeur viennent de la configuration (COPRO_NAME, PRIVACY_CONTACT, HOSTING_INFO).
	const c = $derived(session.copro);
	let confirmDelete = $state(false);
	let busy = $state(false);

	async function exportData() {
		const data = await api.get('/me/export');
		const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
		const a = Object.assign(document.createElement('a'), { href: url, download: 'mes-donnees.json' });
		a.click();
		URL.revokeObjectURL(url);
	}
	async function deleteAccount() {
		busy = true;
		try {
			await api.del('/me');
			session.user = null;
			goto('/connexion');
		} finally {
			busy = false;
		}
	}
</script>

<article class="legal" class:standalone={!session.user}>
	<header class="page-head">
		<div>
			<span class="eyebrow">RGPD</span>
			<h1>Confidentialité & données personnelles</h1>
			<p class="lead muted">Ce que l'espace {c.name} sait de vous, pourquoi, et comment le modifier ou l'effacer.</p>
		</div>
	</header>

	<section>
		<h2 class="section-title">Qui est responsable</h2>
		<p>
			Le responsable du traitement est le <strong>syndicat des copropriétaires {c.name}</strong>{#if c.address}
				({c.address}){/if}, représenté par son conseil syndical qui administre cet espace. Il ne s'agit pas du site du
			syndic professionnel.
		</p>
		{#if c.privacy_contact}
			<p>Pour toute question ou pour exercer vos droits : <a href="mailto:{c.privacy_contact}">{c.privacy_contact}</a>.</p>
		{/if}
	</section>

	<section>
		<h2 class="section-title">Ce qui est collecté</h2>
		<ul>
			<li><strong>Identité et contact</strong> : nom affiché, email, téléphone facultatif, avatar choisi.</li>
			<li><strong>Logement</strong> : le ou les lots auxquels vous êtes rattaché (propriétaire, locataire ou habitant).</li>
			<li><strong>Contributions</strong> : signalements, commentaires, photos et pièces que vous déposez.</li>
			<li><strong>Technique</strong> : un cookie de session, indispensable pour rester connecté. Aucun cookie publicitaire ni outil de mesure d'audience.</li>
		</ul>
	</section>

	<section>
		<h2 class="section-title">Pourquoi</h2>
		<p>
			Faire vivre la résidence : annonces, signalement et suivi des problèmes, coordination du conseil syndical, partage
			des documents de la copropriété entre copropriétaires. Base légale : l'intérêt légitime du syndicat à gérer
			l'immeuble, et votre consentement donné à l'inscription.
		</p>
	</section>

	<section>
		<h2 class="section-title">Qui voit quoi</h2>
		<ul>
			<li>Les habitants voient les annonces et les signalements, pas les documents de la copropriété.</li>
			<li>Les copropriétaires voient aussi les documents (procès-verbaux, contrats, factures).</li>
			<li>Sur la maquette, chacun voit les occupants de ses propres lots ; ailleurs, seulement « occupé ».</li>
			<li>Le conseil syndical voit l'annuaire complet, pour valider les inscriptions et rattacher chacun à son logement.</li>
			<li>Rien n'est vendu ni transmis à des tiers. Les emails partent par le serveur d'envoi de l'instance.</li>
		</ul>
	</section>

	<section>
		<h2 class="section-title">Combien de temps</h2>
		<p>
			Tant que votre compte existe. Quand vous quittez la résidence, le conseil syndical désactive le compte ; vous
			pouvez aussi le supprimer vous-même ci-dessous. Les sujets et messages restent pour l'historique de l'immeuble,
			signés « Ancien membre ». Les codes de connexion expirent après 20 minutes.
		</p>
	</section>

	<section>
		<h2 class="section-title">Où</h2>
		<p>{c.hosting ?? "Les données sont hébergées sur le serveur de l'instance, dans l'Union européenne."}</p>
	</section>

	<section>
		<h2 class="section-title">Vos droits</h2>
		<p>
			Accès, rectification, effacement, portabilité, opposition et limitation. Vous pouvez aussi saisir la
			<a href="https://www.cnil.fr/fr/plaintes" target="_blank" rel="noopener">CNIL</a>.
		</p>
		{#if session.user}
			<div class="actions">
				<button class="btn ghost" onclick={exportData}><Icon name="download" size={16} /> Télécharger mes données</button>
				<a class="btn ghost" href="/profil"><Icon name="sparkle" size={16} /> Modifier mon nom et ma bouille</a>
				{#if !confirmDelete}
					<button class="btn quiet danger" onclick={() => (confirmDelete = true)}><Icon name="trash" size={16} /> Supprimer mon compte</button>
				{:else}
					<span class="confirm">
						Supprimer définitivement votre compte ?
						<button class="btn brick sm" disabled={busy} onclick={deleteAccount}>Oui, supprimer</button>
						<button class="btn ghost sm" onclick={() => (confirmDelete = false)}>Annuler</button>
					</span>
				{/if}
			</div>
		{/if}
	</section>
	{#if !session.user}<p class="muted small"><a href="/connexion">← Retour à la connexion</a></p>{/if}
</article>

<style>
	.legal {
		max-width: 46rem;
	}
	.standalone {
		margin: 3rem auto;
		padding: 0 1.2rem;
	}
	section {
		margin-bottom: 0.5rem;
	}
	ul {
		padding-left: 1.1rem;
		display: grid;
		gap: 0.4rem;
	}
	p,
	li {
		line-height: 1.6;
		color: var(--ink-2);
	}
	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: 0.6rem;
		margin-top: 1rem;
		align-items: center;
	}
	.danger {
		color: var(--brick);
	}
	.confirm {
		display: inline-flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.5rem;
		font-size: 0.9rem;
	}
</style>
