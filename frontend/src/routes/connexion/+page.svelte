<script lang="ts">
	import { goto } from '$app/navigation';
	import { api } from '#lib/api.ts';
	import { session, loadSession } from '#lib/session.svelte.ts';
	import Logo from '#lib/components/Logo.svelte';
	import Icon from '#lib/components/Icon.svelte';

	// Pas de mot de passe : on reçoit un email avec un code à 6 chiffres ET un lien.
	// Le code se tape ici (pratique sur téléphone), le lien marche aussi depuis la messagerie.
	let email = $state(localStorage.getItem('copro:last-email') ?? '');
	let step = $state<'email' | 'code'>('email');
	let code = $state('');
	let busy = $state(false);
	let error = $state('');
	let resent = $state(false);
	let codeInput = $state<HTMLInputElement>();

	async function request(e?: SubmitEvent) {
		e?.preventDefault();
		busy = true;
		error = '';
		try {
			await api.post('/auth/request', { email: email.trim() });
			localStorage.setItem('copro:last-email', email.trim());
			if (step === 'code') resent = true;
			step = 'code';
			code = '';
			setTimeout(() => codeInput?.focus(), 50);
		} catch (err) {
			error = (err as Error).message;
		} finally {
			busy = false;
		}
	}

	async function verify(e?: SubmitEvent) {
		e?.preventDefault();
		if (code.length !== 6 || busy) return;
		busy = true;
		error = '';
		try {
			await api.post('/auth/code', { email: email.trim(), code });
			await loadSession();
			goto('/');
		} catch {
			error = 'Code incorrect ou expiré. Vérifiez le dernier email reçu, ou demandez un nouveau code.';
			code = '';
		} finally {
			busy = false;
		}
	}

	// validation automatique dès le 6e chiffre (y compris collé depuis l'email)
	function onCode(e: Event) {
		code = (e.currentTarget as HTMLInputElement).value.replace(/\D/g, '').slice(0, 6);
		if (code.length === 6) verify();
	}
</script>

<div class="auth">
	<div class="auth-brand">
		<Logo size={44} />
		<span class="name">{session.copro.name}</span>
		{#if session.copro.address}<span class="sub">{session.copro.address}</span>{/if}
	</div>

	<div class="auth-card">
		{#if step === 'email'}
			<h1>Connexion</h1>
			<p class="muted">Pas de mot de passe : indiquez votre email, vous recevez un code à 6 chiffres.</p>
			<form class="stack" onsubmit={request}>
				<label class="field">
					Email
					<input type="email" required bind:value={email} autocomplete="email" inputmode="email" placeholder="prenom.nom@exemple.fr" />
				</label>
				{#if error}<p class="error">{error}</p>{/if}
				<button class="btn lg block" disabled={busy || !email.includes('@')}>
					<Icon name="mail" size={18} /> {busy ? 'Envoi…' : 'Recevoir mon code'}
				</button>
			</form>
		{:else}
			<h1>Vérifiez vos emails</h1>
			<p class="muted">
				Si <strong>{email}</strong> a un compte validé, un code vient d'y être envoyé. Tapez-le ci-dessous, ou cliquez
				simplement sur le lien de l'email.
			</p>
			<form class="stack" onsubmit={verify}>
				<label class="field">
					Code à 6 chiffres
					<input
						bind:this={codeInput}
						class="code-input"
						value={code}
						oninput={onCode}
						inputmode="numeric"
						autocomplete="one-time-code"
						pattern="[0-9]*"
						maxlength="6"
						aria-label="Code à 6 chiffres"
					/>
				</label>
				{#if error}<p class="error">{error}</p>{/if}
				<button class="btn lg block" disabled={busy || code.length !== 6}>{busy ? 'Vérification…' : 'Me connecter'}</button>
			</form>
			<div class="row small muted again">
				<button class="linklike" onclick={() => request()} disabled={busy}>Renvoyer un code</button>
				<span>·</span>
				<button class="linklike" onclick={() => ((step = 'email'), (error = ''))}>Changer d'email</button>
				{#if resent}<span class="ok">Nouveau code envoyé</span>{/if}
			</div>
			<p class="small muted">Rien reçu ? Regardez les courriers indésirables. Une inscription doit d'abord être validée par le conseil syndical.</p>
		{/if}
	</div>

	<p class="auth-foot">
		Pas encore de compte ? Scannez le QR code affiché dans le hall de l'immeuble.<br />
		<a href="/confidentialite">Confidentialité & données personnelles</a>
	</p>
</div>

<style>
	.again {
		gap: 0.5rem;
		flex-wrap: wrap;
	}
	.ok {
		color: var(--green);
	}
</style>
