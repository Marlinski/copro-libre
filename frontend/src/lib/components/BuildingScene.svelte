<script lang="ts">
	// Illustration « croquis » d'une petite résidence : générique (aucune copro précise).
	// Couleurs via les jetons CSS : suit automatiquement le thème clair / sombre.
	let { compact = false }: { compact?: boolean } = $props();
	const uid = `rough-${Math.random().toString(36).slice(2, 8)}`;

	// Fenêtres de l'immeuble principal : [x, y, allumée ?]
	const windows: [number, number, boolean][] = [
		[150, 104, false], [197, 104, true], [244, 104, false],
		[150, 136, true], [197, 136, false], [244, 136, false],
		[150, 168, false], [244, 168, true]
	];
</script>

<svg class="scene" class:compact viewBox="0 0 400 236" role="img" aria-label="Dessin d'une résidence avec jardin">
	<defs>
		<filter id={uid} x="-5%" y="-5%" width="110%" height="110%">
			<feTurbulence type="fractalNoise" baseFrequency="0.035" numOctaves="2" seed="7" />
			<feDisplacementMap in="SourceGraphic" scale="2.6" />
		</filter>
	</defs>

	<g filter="url(#{uid})" class="ink">
		<!-- Soleil -->
		<g class="sun">
			<g class="rays">
				{#each Array(10) as _, i}
					<line x1="342" y1="20" x2="342" y2="12" transform="rotate({i * 36} 342 46)" />
				{/each}
			</g>
			<circle cx="342" cy="46" r="17" class="f-sun" />
		</g>

		<!-- Nuages -->
		<g class="cloud c1">
			<path d="M38 66c2-10 13-15 22-10 4-10 19-11 24-2 10-2 17 5 15 13 7 1 9 10 2 12H42c-9-1-11-10-4-13z" class="f-card" />
		</g>
		<g class="cloud c2">
			<path d="M262 30c2-7 10-10 16-6 3-7 14-8 18-1 7-1 12 4 10 9 5 1 6 7 1 9h-41c-7-1-8-8-4-11z" class="f-card" />
		</g>

		<!-- Oiseaux -->
		<path class="bird" d="M104 104q5-6 10 0q5-6 10 0" />
		<path class="bird b2" d="M120 88q4-4 8 0q4-4 8 0" />

		<!-- Garages (à gauche) -->
		<path d="M32 214V158h94v56" class="f-card" />
		<path d="M28 158h102" />
		<path d="M42 214v-38h32v38M84 214v-38h32v38" class="f-brick-soft" />
		<path d="M42 186h32M42 196h32M42 206h32M84 186h32M84 196h32M84 206h32" class="thin" />

		<!-- Immeuble principal -->
		<path d="M131 214 130 92 290 90 291 214" class="f-card" />
		<path d="M121 95 210 46 299 93z" class="f-brick" />
		<path d="M252 70V54h14v24" class="f-brick" />
		<path d="M249 54h20" />
		{#each windows as [x, y, lit], i}
			<g class="win" class:lit style="--d:{i * 0.7}s">
				<rect x={x - 13} y={y - 11} width="26" height="22" rx="2" />
				<path d="M{x} {y - 11}v22M{x - 13} {y}h26" class="thin" />
			</g>
		{/each}
		<!-- Balcons -->
		<path d="M133 152h34M133 152v-6M150 152v-6M167 152v-6" class="thin" />
		<path d="M227 120h34M227 120v-6M244 120v-6M261 120v-6" class="thin" />
		<!-- Porte -->
		<path d="M196 214v-36a14 14 0 0 1 28 0v36" class="f-green" />
		<circle cx="217" cy="198" r="1.6" class="dot" />
		<path d="M190 214h40" />

		<!-- Arbres -->
		<path d="M330 214v-40M330 196l-8-8M330 190l7-7" />
		<path d="M330 120c-18 0-30 13-28 28-9 6-6 22 6 24 6 8 22 8 28 0 12-1 16-16 8-23 3-16-6-29-14-29z" class="f-green-soft tree" />
		<path d="M371 214v-24" />
		<path d="M371 158c-10 0-17 8-16 17-5 4-3 13 4 14 4 5 13 5 16 0 7-1 9-9 4-13 2-10-3-18-8-18z" class="f-green-soft tree t2" />

		<!-- Haie + fleurs -->
		<path d="M10 214c2-10 12-12 16-6 3-8 14-8 16 0" class="f-green-soft" />
		<g class="flowers">
			<circle cx="248" cy="208" r="3.2" class="f-sun" />
			<circle cx="258" cy="210" r="3.2" class="f-brick" />
			<circle cx="268" cy="207" r="3.2" class="f-plum" />
			<path d="M248 211v3M258 213v1M268 210v4" class="thin" />
		</g>

		<!-- Vélo -->
		<g class="bike">
			<circle cx="148" cy="206" r="7" />
			<circle cx="172" cy="206" r="7" />
			<path d="M148 206l9-12h11l4 12M157 194l3 12h-12M166 194l-2-4h5" class="thin" />
		</g>

		<!-- Sol -->
		<path d="M4 215c64-4 126 2 196-1s132 3 196-2" class="ground" />
	</g>
</svg>

<style>
	.scene {
		width: 100%;
		height: auto;
		display: block;
		overflow: visible;
	}
	.ink :global(*) {
		stroke: var(--stroke);
		stroke-width: 2.2;
		stroke-linecap: round;
		stroke-linejoin: round;
		fill: none;
	}
	.ink .thin {
		stroke-width: 1.4;
	}
	.ink .f-card {
		fill: var(--card);
	}
	.ink .f-brick {
		fill: var(--brick);
	}
	.ink .f-brick-soft {
		fill: var(--brick-soft);
	}
	.ink .f-green {
		fill: var(--green);
	}
	.ink .f-green-soft {
		fill: var(--green-soft);
	}
	.ink .f-sun {
		fill: var(--sun);
	}
	.ink .f-plum {
		fill: var(--plum-soft);
	}
	.ink .dot {
		fill: var(--stroke);
	}
	.ink .ground {
		stroke-width: 2.6;
	}
	.win rect {
		fill: var(--sky-soft);
		transition: fill 0.6s;
	}
	.win.lit rect {
		fill: var(--sun-soft);
		animation: flicker 7s var(--d) infinite;
	}
	@keyframes flicker {
		0%, 82%, 100% { fill: var(--sun-soft); }
		86%, 94% { fill: var(--sky-soft); }
	}
	.rays {
		transform-origin: 342px 46px;
		animation: spin 40s linear infinite;
	}
	@keyframes spin {
		to { transform: rotate(360deg); }
	}
	.cloud {
		animation: drift 18s ease-in-out infinite alternate;
	}
	.cloud.c2 {
		animation-duration: 24s;
		animation-direction: alternate-reverse;
	}
	@keyframes drift {
		from { transform: translateX(-6px); }
		to { transform: translateX(10px); }
	}
	.tree {
		transform-origin: 330px 214px;
		animation: sway 6s ease-in-out infinite alternate;
	}
	.tree.t2 {
		transform-origin: 371px 214px;
		animation-delay: -2s;
	}
	@keyframes sway {
		from { transform: rotate(-1.2deg); }
		to { transform: rotate(1.2deg); }
	}
	.bird {
		animation: flap 1.6s ease-in-out infinite alternate;
	}
	.bird.b2 {
		animation-delay: -0.8s;
	}
	@keyframes flap {
		from { transform: translateY(0); }
		to { transform: translateY(-3px); }
	}
	.compact .bike,
	.compact .flowers {
		display: none;
	}
</style>
