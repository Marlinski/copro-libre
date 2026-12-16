<script lang="ts">
	import { goto } from '$app/navigation';
	import { api, KIND_LABEL, type TicketKind } from '#lib/api.ts';
	import { KIND_ICON, KIND_TONE } from '#lib/ui.ts';
	import Icon from '#lib/components/Icon.svelte';

	type Point = { title: string; body: string; kind: TicketKind; info: string; claim: boolean; keep: boolean };

	let title = $state('Réunion des copropriétaires');
	let heldOn = $state(new Date().toISOString().slice(0, 10));
	let attendees = $state('');
	let notes = $state('');
	let audience = $state('owners');
	let points = $state<Point[]>([]);
	let busy = $state(false);
	let error = $state('');
	let detected = $state(false);

	const clean = (s: string) => s.replace(/^[>\s]+/, '').replace(/👉🏻?|👉/g, '').trim();

	/** Repère les points à suivre dans un compte-rendu : blocs « Titre » + lignes « > … ».
	 *  Un bloc contenant 👉 devient une tâche ; un bloc « projets » donne un projet par ligne. */
	function detect() {
		const blocks = notes.replace(/\r/g, '').split(/\n\s*\n/);
		const found: Point[] = [];
		const m = notes.match(/Présents?\s*:\s*(.+)/i);
		if (m && !attendees) attendees = m[1].trim();
		for (const block of blocks) {
			const lines = block.split('\n').map((l) => l.trim()).filter(Boolean);
			if (!lines.length) continue;
			let headIdx = lines.findIndex((l) => !l.startsWith('>'));
			if (headIdx < 0) headIdx = 0;
			const heading = clean(lines[headIdx]).replace(/\s*:\s*$/, '');
			const content = lines.filter((_, i) => i !== headIdx).map(clean).filter(Boolean);
			if (/^présents?/i.test(heading) || /^(bonsoir|bonne soirée|pour les missions)/i.test(heading)) continue;
			const actions = content.filter((_, i) => /👉/.test(lines.filter((__, j) => j !== headIdx)[i]));
			const context = content.filter((c) => !actions.includes(c));
			if (/projet/i.test(heading) && content.length > 1) {
				for (const c of content) found.push({ title: c.replace(/\.$/, '').slice(0, 140), body: '', kind: 'project', info: '', claim: false, keep: true });
			} else if (actions.length || /👉/.test(lines[headIdx])) {
				const t = /👉/.test(lines[headIdx]) ? heading : `${heading} : ${actions[0]}`;
				found.push({
					title: t.replace(/\.$/, '').slice(0, 140),
					body: [...context, ...actions.slice(/👉/.test(lines[headIdx]) ? 0 : 1)].join('\n'),
					kind: 'task',
					info: '',
					claim: false,
					keep: true
				});
			} else if (heading && content.length) {
				found.push({ title: heading.slice(0, 140), body: context.join('\n'), kind: 'task', info: '', claim: false, keep: false });
			}
		}
		points = found;
		detected = true;
	}

	const addPoint = () => (points = [...points, { title: '', body: '', kind: 'task', info: '', claim: false, keep: true }]);
	const kept = $derived(points.filter((p) => p.keep && p.title.trim()));

	async function save(e: SubmitEvent) {
		e.preventDefault();
		busy = true;
		error = '';
		try {
			const id = await api.post<string>('/meetings', { title, held_on: heldOn, attendees, notes, audience });
			for (const p of kept) {
				await api.post('/tickets', {
					kind: p.kind,
					title: p.title,
					body: p.body,
					audience: audience === 'council' ? 'council' : 'owners',
					meeting_id: id,
					claim: p.claim,
					infos: p.info ? [p.info] : []
				});
			}
			goto(`/reunions/${id}`);
		} catch (err) {
			error = (err as Error).message;
			busy = false;
		}
	}
</script>

<a class="back" href="/reunions"><Icon name="chevronLeft" size={18} /> Réunions</a>
<div class="page-head">
	<div>
		<span class="eyebrow">Compte-rendu</span>
		<h1>Une réunion, des sujets à suivre</h1>
	</div>
</div>

<form class="stack wrap" onsubmit={save}>
	<div class="card stack">
		<div class="row">
			<label class="field grow">Titre <input bind:value={title} required /></label>
			<label class="field">Date <input type="date" bind:value={heldOn} required /></label>
		</div>
		<label class="field">Présents <span class="hint">séparés par des virgules</span>
			<input bind:value={attendees} placeholder="Laurent, Maël, Violaine…" />
		</label>
		<label class="field">Compte-rendu <span class="hint">collez-le tel quel (WhatsApp, email…)</span>
			<textarea bind:value={notes} rows="12" placeholder="Collez ici le compte-rendu de la réunion"></textarea>
		</label>
		<div class="row between">
			<label class="field">Visible par
				<select bind:value={audience}>
					<option value="owners">Copropriétaires</option>
					<option value="council">Conseil syndical</option>
				</select>
			</label>
			<button type="button" class="btn sun" onclick={detect} disabled={!notes.trim()}><Icon name="sparkle" size={18} /> Repérer les sujets</button>
		</div>
	</div>

	{#if detected || points.length}
		<section class="stack">
			<h2><span class="scribble">Les sujets à suivre</span></h2>
			<p class="muted small">Chaque point coché deviendra un sujet. Ajoutez une info « À savoir » (une date, un chiffre, une décision) et cochez « je m'en charge » si c'est vous qui le portez.</p>
			{#each points as p, i (i)}
				<div class="card point" class:off={!p.keep}>
					<label class="keep"><input type="checkbox" bind:checked={p.keep} aria-label="Garder ce sujet" /></label>
					<div class="stack grow">
						<input class="ptitle" bind:value={p.title} placeholder="Intitulé du sujet" />
						<div class="kinds">
							{#each ['task', 'project', 'syndic', 'incident'] as k (k)}
								{@const kk = k as TicketKind}
								<button type="button" class="chip tone-{KIND_TONE[kk]}" class:fill={p.kind === kk} onclick={() => (p.kind = kk)}><Icon name={KIND_ICON[kk]} size={13} /> {KIND_LABEL[kk]}</button>
							{/each}
						</div>
						{#if p.keep}
							<textarea bind:value={p.body} rows="2" placeholder="Contexte"></textarea>
							<div class="row">
								<input class="grow info" bind:value={p.info} placeholder="✦ À savoir (facultatif) — ex. fin du contrat : mars 2028" />
								<label class="check small"><input type="checkbox" bind:checked={p.claim} /> Je m'en charge</label>
							</div>
						{/if}
					</div>
				</div>
			{/each}
			<button type="button" class="btn sm ghost" onclick={addPoint}><Icon name="plus" size={16} /> Ajouter un sujet</button>
		</section>
	{/if}

	{#if error}<p class="error">{error}</p>{/if}
	<div class="row">
		<button class="btn lg" type="submit" disabled={busy}><Icon name="check" size={18} /> Enregistrer{kept.length ? ` la réunion et ${kept.length} sujet${kept.length > 1 ? 's' : ''}` : ''}</button>
	</div>
</form>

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
	.wrap {
		max-width: 50rem;
	}
	.point {
		display: flex;
		gap: 0.8rem;
		align-items: flex-start;
		padding: 0.9rem 1rem;
	}
	.point.off {
		opacity: 0.55;
		box-shadow: none;
		border-style: dashed;
	}
	.keep {
		padding-top: 0.6rem;
	}
	.ptitle {
		font-weight: 800;
		font-size: 1.02rem;
	}
	.kinds {
		display: flex;
		flex-wrap: wrap;
		gap: 0.35rem;
	}
	.kinds .chip {
		cursor: pointer;
		background: none;
		font: inherit;
		font-size: 0.8rem;
		font-weight: 800;
	}
	.kinds .chip.fill {
		background: var(--soft);
		border-color: currentColor;
	}
	.info {
		background: var(--plum-soft);
	}
</style>
