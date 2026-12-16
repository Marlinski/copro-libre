<script lang="ts" module>
	// Pictos au trait (24×24, trait arrondi) — dessinés pour l'app.
	const ICONS: Record<string, string> = {
		book: '<path d="M4 5.5A1.5 1.5 0 0 1 5.5 4H11v16H5.5A1.5 1.5 0 0 1 4 18.5z"/><path d="M20 5.5A1.5 1.5 0 0 0 18.5 4H13v16h5.5a1.5 1.5 0 0 0 1.5-1.5z"/>',
		layers: '<path d="m12 4 9 4.5-9 4.5-9-4.5z"/><path d="m3 12.5 9 4.5 9-4.5"/><path d="m3 16.5 9 4.5 9-4.5"/>',
		target: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/><path d="M12 1.5v3M12 19.5v3M1.5 12h3M19.5 12h3"/>',
		sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/>',
		moon: '<path d="M19.5 14.5A8 8 0 0 1 9.5 4.5a8 8 0 1 0 10 10z"/>',
		home: '<path d="M3 10.8 12 3.5l9 7.3"/><path d="M5.2 9.3V20h4.6v-5.8h4.4V20h4.6V9.3"/>',
		wrench: '<path d="M14.7 6.3a4 4 0 0 0-5.3 5.2l-5.9 5.8a1.8 1.8 0 0 0 2.6 2.6l5.8-5.9a4 4 0 0 0 5.2-5.3l-2.6 2.6-2.4-.4-.4-2.4z"/>',
		folder: '<path d="M3 6.6A1.6 1.6 0 0 1 4.6 5H9l2.1 2.6h8.3A1.6 1.6 0 0 1 21 9.2v9.2a1.6 1.6 0 0 1-1.6 1.6H4.6A1.6 1.6 0 0 1 3 18.4z"/>',
		users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.6-3.6 3.3-5.5 6.5-5.5s5.9 1.9 6.5 5.5"/><path d="M16 4.8a3.3 3.3 0 0 1 0 6.4"/><path d="M18 14.8c2 .7 3.2 2.4 3.5 5.2"/>',
		plus: '<path d="M12 5v14M5 12h14"/>',
		logout: '<path d="M9 4H5.6A1.6 1.6 0 0 0 4 5.6v12.8A1.6 1.6 0 0 0 5.6 20H9"/><path d="m16 16 4-4-4-4"/><path d="M20 12H9.5"/>',
		megaphone: '<path d="M4 10v4a1 1 0 0 0 1 1h2l6.5 4.2V4.8L7 9H5a1 1 0 0 0-1 1z"/><path d="M17 9a4 4 0 0 1 0 6"/><path d="M19.4 6.6a7.5 7.5 0 0 1 0 10.8"/>',
		pin: '<path d="M9 3.5h6l-1 4.8 3 3V13H7v-1.7l3-3z"/><path d="M12 13v7.5"/>',
		file: '<path d="M6 3h8l5 5v12a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z"/><path d="M14 3v5h5"/>',
		search: '<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/>',
		chevronRight: '<path d="m9 6 6 6-6 6"/>',
		chevronLeft: '<path d="m15 6-6 6 6 6"/>',
		arrowRight: '<path d="M5 12h14M13 6l6 6-6 6"/>',
		check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
		clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
		alert: '<path d="M12 3.8 2.9 19.6h18.2z"/><path d="M12 10v4"/><path d="M12 17h.01"/>',
		message: '<path d="M4 5.6A1.6 1.6 0 0 1 5.6 4h12.8A1.6 1.6 0 0 1 20 5.6v8.8a1.6 1.6 0 0 1-1.6 1.6H10l-4.5 4v-4h-.1A1.6 1.6 0 0 1 4 14.4z"/>',
		mapPin: '<path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.3"/>',
		qr: '<path d="M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4z"/><path d="M14 14h2.5v2.5H14zM18.5 14H20M14 19v1M17.5 17.5H20V20h-2.5z"/>',
		printer: '<path d="M7 9V3.5h10V9"/><path d="M7 17H5.5A1.5 1.5 0 0 1 4 15.5v-5A1.5 1.5 0 0 1 5.5 9h13a1.5 1.5 0 0 1 1.5 1.5v5a1.5 1.5 0 0 1-1.5 1.5H17"/><path d="M7 14h10v6.5H7z"/>',
		x: '<path d="M6 6l12 12M18 6 6 18"/>',
		mail: '<path d="M3.5 6.6A1.6 1.6 0 0 1 5.1 5h13.8a1.6 1.6 0 0 1 1.6 1.6v10.8a1.6 1.6 0 0 1-1.6 1.6H5.1a1.6 1.6 0 0 1-1.6-1.6z"/><path d="m4 7 8 6 8-6"/>',
		building: '<path d="M5 21V4.6A1.6 1.6 0 0 1 6.6 3h6.8A1.6 1.6 0 0 1 15 4.6V21"/><path d="M15 10h3.4a1.6 1.6 0 0 1 1.6 1.6V21"/><path d="M3 21h18"/><path d="M8.5 7h3M8.5 10.5h3M8.5 14h3"/>',
		send: '<path d="M21 3 10 14"/><path d="m21 3-7 18-4-7-7-4z"/>',
		sprout: '<path d="M12 21v-8"/><path d="M12 13c0-4 3-7 8-7 0 4-3 7-8 7z"/><path d="M12 15.5c0-3-2.5-5.5-7-5.5 0 3 2.5 5.5 7 5.5z"/>',
		list: '<path d="M10.5 6H20M10.5 12H20M10.5 18H20"/><path d="m3.5 6 1.5 1.5L7.5 5M3.5 12l1.5 1.5L7.5 11M3.5 18l1.5 1.5L7.5 17"/>',
		lock: '<path d="M5 11h14v10H5z"/><path d="M8 11V7.5a4 4 0 0 1 8 0V11"/>',
		download: '<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>',
		userPlus: '<circle cx="10" cy="8" r="3.5"/><path d="M3.5 20c.6-3.6 3.2-5.5 6.5-5.5 1.5 0 2.8.4 3.9 1.1"/><path d="M18 14v6M15 17h6"/>',
		clip: '<path d="M20 11.5l-7.8 7.8a5 5 0 0 1-7.1-7.1l8.5-8.5a3.3 3.3 0 0 1 4.7 4.7l-8.5 8.5a1.7 1.7 0 0 1-2.4-2.4l7.8-7.8"/>',
		camera: '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>',
		trash: '<path d="M4 7h16M9.5 7V4.5h5V7M6.5 7l1 13h9l1-13"/>',
		sparkle: '<path d="M12 3c.6 4.6 2.4 6.4 7 7-4.6.6-6.4 2.4-7 7-.6-4.6-2.4-6.4-7-7 4.6-.6 6.4-2.4 7-7z"/>',
		eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="2.8"/>',
		inbox: '<path d="M3 13.5 5.5 5h13l2.5 8.5V19a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z"/><path d="M3 13.5h5l1.5 2.5h5l1.5-2.5h5"/>'
	};
</script>

<script lang="ts">
	let {
		name,
		size = 20,
		stroke = 2,
		label
	}: { name: keyof typeof ICONS | string; size?: number; stroke?: number; label?: string } = $props();
</script>

<svg
	class="icon"
	width={size}
	height={size}
	viewBox="0 0 24 24"
	fill="none"
	stroke="currentColor"
	stroke-width={stroke}
	stroke-linecap="round"
	stroke-linejoin="round"
	role={label ? 'img' : undefined}
	aria-label={label}
	aria-hidden={label ? undefined : 'true'}
>
	{@html ICONS[name] ?? ''}
</svg>

<style>
	.icon {
		flex: none;
		display: inline-block;
		vertical-align: middle;
	}
</style>
