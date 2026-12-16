<script lang="ts">
	import { api, ROLE_LABEL } from '#lib/api.ts';
	import { session, loadPeople } from '#lib/session.svelte.ts';
	import Avatar, { AVATAR_COLORS, COLOR_KEYS, defaultColor } from '#lib/components/Avatar.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import QRCode from 'qrcode';

	const user = $derived(session.user!);
	const EMOJIS = ['🌻', '🌿', '🌳', '🐝', '🦊', '🐈', '🐕', '🦔', '🐦', '🐟', '🐢', '🐘', '🚲', '⛵', '🎸', '📚', '☕', '🍷', '🥐', '🧀', '⚽', '🎨', '🔧', '🏠', '☀️', '🌙', '⭐', '🍂'];

	let name = $state(session.user?.display_name ?? '');
	let avatar = $state<string | null>(session.user?.avatar ?? null);
	let color = $state<string | null>(session.user?.avatar_color ?? null);
	let saving = $state(false);
	let saved = $state(false);
	let error = $state('');

	const effectiveColor = $derived(color ?? defaultColor(name || user.display_name));
	const dirty = $derived(name.trim() !== user.display_name || avatar !== user.avatar || color !== user.avatar_color);

	// Connexion d'un autre appareil (téléphone) : lien à usage unique, 10 min, affiché en QR code
	let device = $state<{ url: string; svg: string; until: number } | null>(null);
	let deviceError = $state('');
	let now = $state(Date.now());
	async function deviceLink() {
		deviceError = '';
		try {
			const r = await api.post<{ url: string; expires_in: number }>('/auth/device-link');
			const svg = await QRCode.toString(r.url, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' });
			device = { url: r.url, svg, until: Date.now() + r.expires_in * 1000 };
			const t = setInterval(() => {
				now = Date.now();
				if (!device || now > device.until) {
					device = null;
					clearInterval(t);
				}
			}, 1000);
		} catch (err) {
			deviceError = (err as Error).message;
		}
	}

	async function save(e: SubmitEvent) {
		e.preventDefault();
		saving = true;
		error = '';
		try {
			await api.patch('/me', { display_name: name.trim(), avatar: avatar ?? '', avatar_color: color ?? '' });
			session.user = { ...user, display_name: name.trim(), avatar, avatar_color: color };
			await loadPeople();
			saved = true;
			setTimeout(() => (saved = false), 2500);
		} catch (err) {
			error = (err as Error).message;
		} finally {
			saving = false;
		}
	}
</script>

<div class="page-head">
	<div>
		<span class="eyebrow">Votre profil</span>
		<h1>Votre bouille</h1>
	</div>
</div>

<form class="layout" onsubmit={save}>
	<div class="card preview">
		<div class="big"><Avatar name={name || user.display_name} size={7.5} {avatar} {color} /></div>
		<strong class="pname">{name || user.display_name}</strong>
		<span class="muted small">{ROLE_LABEL[user.role]}{user.building ? ` · ${user.building}` : ''}</span>
		<div class="samples">
			<span class="sample"><Avatar name={name || user.display_name} size={1.7} {avatar} {color} /> s'en charge</span>
			<span class="sample"><Avatar name={name || user.display_name} size={1.3} {avatar} {color} /> a commenté</span>
		</div>
	</div>

	<div class="stack controls">
		<section class="card stack">
			<label class="field">Nom affiché <span class="hint">vu par les autres membres</span>
				<input bind:value={name} maxlength="60" required />
			</label>
		</section>

		<section class="card stack">
			<h3>Icône</h3>
			<div class="choices">
				<button type="button" class="choice" class:on={!avatar} onclick={() => (avatar = null)}>
					<Avatar name={name || user.display_name} size={2.6} avatar={null} {color} />
					<span>Initiales</span>
				</button>
				<button type="button" class="choice" class:on={avatar === 'doodle'} onclick={() => (avatar = 'doodle')}>
					<Avatar name={name || user.display_name} size={2.6} avatar="doodle" {color} />
					<span>Bonhomme</span>
				</button>
			</div>
			<div class="emojis">
				{#each EMOJIS as e (e)}
					<button type="button" class="emo" class:on={avatar === `emoji:${e}`} onclick={() => (avatar = `emoji:${e}`)} aria-label="Emoji {e}">{e}</button>
				{/each}
			</div>
		</section>

		<section class="card stack">
			<h3>Couleur</h3>
			<div class="colors">
				{#each COLOR_KEYS as k (k)}
					<button
						type="button"
						class="swatch"
						class:on={effectiveColor === k}
						style="--c:{AVATAR_COLORS[k].bg}"
						onclick={() => (color = k)}
						title={AVATAR_COLORS[k].label}
						aria-label={AVATAR_COLORS[k].label}
					>
						{#if effectiveColor === k}<Icon name="check" size={18} stroke={3} />{/if}
					</button>
				{/each}
			</div>
			{#if color}<button type="button" class="linklike small" onclick={() => (color = null)}>Revenir à la couleur par défaut</button>{/if}
		</section>

		<div class="row">
			<button class="btn lg" type="submit" disabled={saving || !dirty}>
				<Icon name="check" size={18} /> {saving ? 'Enregistrement…' : 'Enregistrer'}
			</button>
			{#if saved}<span class="hand ok">C'est noté !</span>{/if}
			{#if error}<span class="error">{error}</span>{/if}
		</div>
	</div>
</form>

<section class="card stack device">
	<h3>Se connecter sur un autre appareil</h3>
	<p class="muted small">Scannez ce code avec l'appareil photo de votre téléphone : il sera connecté à votre compte, sans email. Le code ne sert qu'une fois et expire au bout de 10 minutes.</p>
	{#if device}
		<div class="qr">{@html device.svg}</div>
		<p class="muted small">Expire dans {Math.max(0, Math.ceil((device.until - now) / 60000))} min · <button type="button" class="linklike small" onclick={() => (device = null)}>Masquer</button></p>
	{:else}
		<button type="button" class="btn" onclick={deviceLink}><Icon name="target" size={16} /> Afficher le QR code</button>
	{/if}
	{#if deviceError}<span class="error">{deviceError}</span>{/if}
</section>

<style>
	.device {
		margin-top: 1.5rem;
		max-width: 520px;
	}
	.qr {
		width: min(260px, 70vw);
		background: #fff;
		padding: 0.6rem;
		border-radius: 12px;
	}
	.qr :global(svg) {
		display: block;
		width: 100%;
		height: auto;
	}
	.layout {
		display: grid;
		grid-template-columns: 300px 1fr;
		gap: 1.5rem;
		align-items: start;
	}
	.preview {
		position: sticky;
		top: 5.5rem;
		display: grid;
		justify-items: center;
		text-align: center;
		gap: 0.35rem;
		padding: 1.8rem 1.2rem 1.4rem;
		background: radial-gradient(circle at 50% 30%, var(--sun-soft), var(--card) 65%);
	}
	.big {
		margin-bottom: 0.6rem;
		animation: wiggle 3s ease-in-out infinite;
	}
	@keyframes wiggle {
		0%, 100% { transform: rotate(-3deg); }
		50% { transform: rotate(3deg); }
	}
	.pname {
		font-family: var(--font-display);
		font-size: 1.35rem;
	}
	.samples {
		display: grid;
		gap: 0.4rem;
		margin-top: 0.9rem;
		font-size: 0.88rem;
		color: var(--ink-2);
	}
	.sample {
		display: inline-flex;
		align-items: center;
		gap: 0.4rem;
	}
	.choices {
		display: flex;
		gap: 0.7rem;
	}
	.choice {
		display: grid;
		justify-items: center;
		gap: 0.3rem;
		padding: 0.7rem 1rem;
		font: inherit;
		font-weight: 700;
		font-size: 0.85rem;
		color: var(--ink);
		background: var(--card-2);
		border: 2px solid transparent;
		border-radius: var(--wobble-sm);
		cursor: pointer;
	}
	.choice.on,
	.emo.on {
		border-color: var(--stroke);
		background: var(--sun-soft);
		box-shadow: var(--shadow-sm);
	}
	.emojis {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(2.9rem, 1fr));
		gap: 0.4rem;
	}
	.emo {
		font-size: 1.5rem;
		line-height: 1;
		aspect-ratio: 1;
		background: var(--card-2);
		border: 2px solid transparent;
		border-radius: 12px;
		cursor: pointer;
		transition: transform 0.12s var(--ease);
	}
	.emo:hover {
		transform: scale(1.12) rotate(-6deg);
	}
	.colors {
		display: flex;
		flex-wrap: wrap;
		gap: 0.6rem;
	}
	.swatch {
		width: 2.6rem;
		height: 2.6rem;
		display: grid;
		place-items: center;
		background: var(--c);
		color: #1f2c30;
		border: 2px solid var(--stroke);
		border-radius: 47% 53% 50% 50% / 53% 47% 53% 47%;
		cursor: pointer;
		transition: transform 0.12s var(--ease);
	}
	.swatch:hover {
		transform: scale(1.08);
	}
	.swatch.on {
		box-shadow: 0 0 0 3px var(--paper), 0 0 0 5px var(--stroke);
	}
	.ok {
		color: var(--green);
	}
	@media (max-width: 760px) {
		.layout {
			grid-template-columns: 1fr;
		}
		.preview {
			position: static;
		}
	}
</style>
