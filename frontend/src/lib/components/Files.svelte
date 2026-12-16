<script lang="ts">
	// Fichiers d'un sujet : photos en vignettes (agrandies au clic), autres fichiers en liste.
	// Utilisé dans les bulles du fil (compact) et dans le récapitulatif « Fichiers du sujet ».
	import type { Attachment } from '#lib/api.ts';
	import { fromNow } from '#lib/ui.ts';
	import Icon from '#lib/components/Icon.svelte';
	import Avatar from '#lib/components/Avatar.svelte';

	let {
		items,
		ticketId,
		canRemove = () => false,
		onremove,
		small = false
	}: {
		items: Attachment[];
		ticketId: string;
		canRemove?: (a: Attachment) => boolean;
		onremove?: (a: Attachment) => void;
		small?: boolean;
	} = $props();

	let viewer = $state<Attachment | null>(null);

	const url = (a: Attachment) => `/api/tickets/${ticketId}/attachments/${a.id}/file`;
	const isImage = (a: Attachment) => a.content_type.startsWith('image/') && a.content_type !== 'image/heic';
	const photos = $derived(items.filter(isImage));
	const files = $derived(items.filter((a) => !isImage(a)));
	const size = (b: number) => (b < 1024 * 1024 ? `${Math.max(1, Math.round(b / 1024))} Ko` : `${(b / 1024 / 1024).toFixed(1).replace('.', ',')} Mo`);
	const ext = (a: Attachment) => (a.title.split('.').pop() ?? '').toUpperCase().slice(0, 4);
	function remove(a: Attachment) {
		if (!confirm(`Retirer « ${a.title} » du sujet ?`)) return;
		viewer = null;
		onremove?.(a);
	}
</script>

<svelte:window onkeydown={(e) => e.key === 'Escape' && (viewer = null)} />

{#if photos.length}
	<ul class="thumbs" class:small>
		{#each photos as a (a.id)}
			<li>
				<button type="button" class="thumb" onclick={() => (viewer = a)} title={a.title}>
					<img src={url(a)} alt={a.title} loading="lazy" />
				</button>
			</li>
		{/each}
	</ul>
{/if}

{#if files.length}
	<ul class="files" class:small>
		{#each files as a (a.id)}
			<li>
				<span class="ext">{ext(a)}</span>
				<a class="name" href={url(a)} target="_blank" rel="noopener" title={a.title}>{a.title}</a>
				<span class="muted small meta">{size(a.size_bytes)}</span>
				<a class="icon-btn" href={url(a)} download={a.title} title="Télécharger"><Icon name="download" size={15} /></a>
				{#if canRemove(a)}<button class="icon-btn" type="button" title="Retirer" onclick={() => remove(a)}><Icon name="trash" size={15} /></button>{/if}
			</li>
		{/each}
	</ul>
{/if}

{#if viewer}
	<div class="viewer" role="dialog" aria-modal="true" aria-label={viewer.title}>
		<button class="backdrop" type="button" aria-label="Fermer" onclick={() => (viewer = null)}></button>
		<figure>
			<img src={url(viewer)} alt={viewer.title} />
			<figcaption>
				<span class="who">
					{#if viewer.uploaded_by_name}<Avatar name={viewer.uploaded_by_name} size={1.6} />{/if}
					<span><strong>{viewer.title}</strong><br /><span class="small">{size(viewer.size_bytes)} · {fromNow(viewer.created_at)}</span></span>
				</span>
				<span class="who">
					<a class="icon-btn light" href={url(viewer)} download={viewer.title} title="Télécharger"><Icon name="download" size={18} /></a>
					{#if canRemove(viewer)}<button class="icon-btn light" type="button" title="Retirer" onclick={() => remove(viewer!)}><Icon name="trash" size={18} /></button>{/if}
					<button class="icon-btn light" type="button" title="Fermer" onclick={() => (viewer = null)}><Icon name="x" size={18} /></button>
				</span>
			</figcaption>
		</figure>
	</div>
{/if}

<style>
	.thumbs {
		list-style: none;
		margin: 0;
		padding: 0;
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(6.5rem, 1fr));
		gap: 0.4rem;
		max-width: 28rem;
	}
	.thumbs.small {
		grid-template-columns: repeat(auto-fill, minmax(4.2rem, 1fr));
	}
	.thumb {
		display: block;
		width: 100%;
		aspect-ratio: 1;
		padding: 0;
		border: 0;
		border-radius: 9px;
		overflow: hidden;
		cursor: zoom-in;
		background: var(--line, #e6e0d4);
	}
	.thumb img {
		width: 100%;
		height: 100%;
		object-fit: cover;
		transition: transform 0.2s;
	}
	.thumb:hover img {
		transform: scale(1.05);
	}
	.files {
		list-style: none;
		margin: 0;
		padding: 0;
		display: grid;
		gap: 0.3rem;
		max-width: 30rem;
	}
	.files li {
		display: grid;
		grid-template-columns: auto minmax(0, 1fr) auto auto auto;
		align-items: center;
		gap: 0.5rem;
		padding: 0.3rem 0.4rem;
		border-radius: 9px;
		background: var(--surface-2, #f1ece2);
	}
	.files.small li {
		background: transparent;
		padding: 0.15rem 0;
		border-bottom: 1px solid var(--line, #e6e0d4);
		border-radius: 0;
	}
	.ext {
		font-size: 0.64rem;
		font-weight: 800;
		letter-spacing: 0.04em;
		padding: 0.25rem 0.3rem;
		border-radius: 5px;
		background: var(--bg, #fbf8f2);
		min-width: 2.4rem;
		text-align: center;
	}
	.name {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		color: inherit;
		font-weight: 600;
		font-size: 0.92rem;
	}
	.meta {
		white-space: nowrap;
	}
	.icon-btn {
		display: inline-grid;
		place-items: center;
		width: 1.9rem;
		height: 1.9rem;
		border-radius: 7px;
		border: 0;
		background: transparent;
		color: inherit;
		cursor: pointer;
	}
	.icon-btn:hover {
		background: var(--line, #e6e0d4);
	}
	.viewer {
		position: fixed;
		inset: 0;
		z-index: 100;
		display: grid;
		place-items: center;
		padding: 1rem;
	}
	.backdrop {
		position: absolute;
		inset: 0;
		border: 0;
		background: rgb(20 18 14 / 0.86);
		cursor: zoom-out;
	}
	.viewer figure {
		position: relative;
		margin: 0;
		max-width: min(1100px, 100%);
		display: grid;
		gap: 0.6rem;
	}
	.viewer img {
		max-width: 100%;
		max-height: calc(100dvh - 7rem);
		border-radius: 10px;
		object-fit: contain;
		justify-self: center;
	}
	.viewer figcaption {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 0.6rem;
		color: #f4efe6;
	}
	.who {
		display: flex;
		align-items: center;
		gap: 0.5rem;
	}
	.icon-btn.light {
		color: #f4efe6;
	}
	.icon-btn.light:hover {
		background: rgb(255 255 255 / 0.12);
	}
</style>
