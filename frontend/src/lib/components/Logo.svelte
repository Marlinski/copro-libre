<script lang="ts">
	let { size = 36 }: { size?: number } = $props();
</script>

<svg width={size} height={size} viewBox="0 0 40 40" aria-hidden="true" class="logo">
	<rect x="2" y="2" width="36" height="36" rx="11" ry="9" class="bg" />
	<path d="M8 19 20 9l12 10" class="roof" />
	<path d="M11 17v14h18V17" class="wall" />
	<path d="M17.5 31v-6.5h5V31" class="door" />
	<path d="M26 14c0-3.5 2.2-5.5 6-5.5 0 3.3-2.2 5.5-6 5.5z" class="leaf" />
</svg>

<style>
	.logo {
		flex: none;
		transform: rotate(-4deg);
		transition: transform 0.3s var(--ease);
	}
	.logo:hover {
		transform: rotate(3deg) scale(1.05);
	}
	path,
	rect {
		stroke: var(--stroke);
		stroke-width: 2.2;
		stroke-linecap: round;
		stroke-linejoin: round;
		fill: none;
	}
	.bg {
		fill: var(--sun);
	}
	.wall {
		fill: var(--card);
	}
	.door {
		fill: var(--green);
	}
	.leaf {
		fill: var(--green-soft);
		stroke-width: 1.8;
	}
</style>
