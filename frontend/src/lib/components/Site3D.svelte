<script lang="ts" module>
	export interface SiteParcel {
		ref: string;
		role: 'copro' | 'asa' | 'passage';
		area: number;
		polygon: [number, number][];
	}
	export interface SiteBuilding {
		id: string;
		footprint: [number, number][];
		height: number;
		floors: number | null;
		dwellings: number | null;
		year: string | null;
		copro: boolean;
		annex?: string;
		roof?: { x0: number; y0: number; res: number; cols: number; rows: number; z: number[] };
	}
	export interface Site {
		address: string;
		origin: { lon: number; lat: number };
		radius: number;
		ortho: { file: string; extent: [number, number, number, number] };
		parcels: SiteParcel[];
		buildings: SiteBuilding[];
		sources: { name: string; url: string; use: string }[];
		/** maquette détaillée décrite en JSON (voir docs/maquette.md), servie par /api/site/model/ */
		maquette?: string;
		notes?: { title: string; body: string; parcel?: string }[];
	}
	export interface Pin {
		id: string;
		n: string;
		x: number;
		y: number;
		z: number;
		color: string;
		title: string;
	}
</script>

<script lang="ts">
	import { onMount } from 'svelte';
	import * as THREE from 'three';
	import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
	import { theme } from '#lib/session.svelte.ts';

	let {
		site,
		pins = [],
		active = null,
		placing = false,
		layers = { asa: true, passage: true, ctx: true },
		textured = true,
		onpin,
		onhover,
		onpick,
		onfloor
	}: {
		site: Site;
		pins?: Pin[];
		active?: string | null;
		placing?: boolean;
		layers?: { asa: boolean; passage: boolean; ctx: boolean };
		textured?: boolean;
		onpin?: (id: string) => void;
		onhover?: (id: string | null) => void;
		onpick?: (p: [number, number, number]) => void;
		onfloor?: (f: number | null) => void;
	} = $props();

	let host: HTMLDivElement;
	let canvas: HTMLCanvasElement;
	let screen = $state<Record<string, { x: number; y: number; hidden: boolean }>>({});
	let hoverFloor = $state<number | null>(null);
	let ready = $state(false);

	// Repère local (x est, y nord, z haut) → three.js (x, z, -y)
	const v3 = (x: number, y: number, z: number) => new THREE.Vector3(x, z, -y);

	let api: {
		setLayers: (l: typeof layers) => void;
		project: () => void;
		setTextured: (t: boolean) => void;
		reset: () => void;
	} | null = null;

	/** Revient au cadrage initial (centre sur l'immeuble). */
	export function resetView() {
		api?.reset();
	}

	// Lire les valeurs AVANT l'appel : sinon, tant que la scène n'est pas prête,
	// Svelte n'enregistre pas la dépendance et l'effet ne se relance jamais.
	$effect(() => {
		const l = { asa: layers.asa, passage: layers.passage, ctx: layers.ctx };
		api?.setLayers(l);
	});
	$effect(() => {
		const t = textured;
		void theme.dark;
		api?.setTextured(t);
	});
	$effect(() => {
		void pins.length;
		api?.project();
	});

	onMount(() => {
		const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
		renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
		renderer.shadowMap.enabled = true;
		renderer.shadowMap.type = THREE.PCFSoftShadowMap;
		renderer.outputColorSpace = THREE.SRGBColorSpace;

		const scene = new THREE.Scene();
		const camera = new THREE.PerspectiveCamera(30, 1, 1, 2000);

		const copro = site.buildings.filter((b) => b.copro);
		const cx = copro.length ? copro[0].footprint.reduce((s, p) => s + p[0], 0) / copro[0].footprint.length : 0;
		const cy = copro.length ? copro[0].footprint.reduce((s, p) => s + p[1], 0) / copro[0].footprint.length : 0;
		const target = v3(cx, cy, 5);
		const portrait = host.clientWidth / Math.max(1, host.clientHeight) < 1;
		camera.position.copy(target).add(new THREE.Vector3(-38, 40, -48).multiplyScalar(portrait ? 1.9 : 1));

		const controls = new OrbitControls(camera, canvas);
		controls.target.copy(target);
		controls.enableDamping = true;
		controls.dampingFactor = 0.08;
		controls.minDistance = 25;
		controls.maxDistance = 220;
		controls.maxPolarAngle = Math.PI * 0.47;
		// Déplacer le centre : clic droit / Maj+glisser / deux doigts, au ras du sol
		controls.enablePan = true;
		controls.screenSpacePanning = false;
		controls.update();
		const home = { pos: camera.position.clone(), target: target.clone() };
		let fly: { from: THREE.Vector3; to: THREE.Vector3; fromT: THREE.Vector3; toT: THREE.Vector3; t: number } | null = null;
		const flyTo = (pos: THREE.Vector3, tgt: THREE.Vector3) => {
			fly = { from: camera.position.clone(), to: pos, fromT: controls.target.clone(), toT: tgt, t: 0 };
		};

		scene.add(new THREE.HemisphereLight(0xfff8ec, 0x8a8170, 1.6));
		const sun = new THREE.DirectionalLight(0xffffff, 2.2);
		sun.position.set(-60, 90, 40);
		sun.castShadow = true;
		sun.shadow.mapSize.set(2048, 2048);
		const sc = sun.shadow.camera as THREE.OrthographicCamera;
		sc.left = sc.bottom = -site.radius;
		sc.right = sc.top = site.radius;
		sc.far = 300;
		sun.shadow.bias = -0.0005;
		sun.target.position.copy(target);
		scene.add(sun, sun.target);

		// Photo aérienne IGN : sol + toits (les UV des faces horizontales sont les coordonnées en mètres)
		const R = site.radius;
		const ortho = new THREE.TextureLoader().load('/api/site/ortho.jpg', () => (needsRender = true));
		ortho.colorSpace = THREE.SRGBColorSpace;
		ortho.anisotropy = renderer.capabilities.getMaxAnisotropy();
		const orthoWorld = ortho.clone();
		orthoWorld.repeat.set(1 / (2 * R), 1 / (2 * R));
		orthoWorld.offset.set(0.5, 0.5);
		orthoWorld.wrapS = orthoWorld.wrapT = THREE.ClampToEdgeWrapping;

		const groundMat = new THREE.MeshStandardMaterial({ map: ortho, roughness: 1 });
		const ground = new THREE.Mesh(new THREE.PlaneGeometry(2 * R, 2 * R), groundMat);
		ground.rotation.x = -Math.PI / 2;
		ground.receiveShadow = true;
		scene.add(ground);
		const fade = new THREE.Mesh(
			new THREE.RingGeometry(R * 0.55, R * 1.02, 64),
			new THREE.MeshBasicMaterial({ color: 0xf6f3ec, transparent: true, opacity: 0.75, depthWrite: false })
		);
		fade.rotation.x = -Math.PI / 2;
		fade.position.y = 0.05;
		scene.add(fade);

		const shape = (poly: [number, number][]) => new THREE.Shape(poly.map(([x, y]) => new THREE.Vector2(x, y)));
		const flat = (o: THREE.Object3D) => {
			o.rotation.x = -Math.PI / 2;
			return o;
		};

		// Parcelles : copro, ASA, droit de passage
		const ROLE: Record<string, { color: number; opacity: number }> = {
			copro: { color: 0x1f4d3a, opacity: 0.18 },
			asa: { color: 0x3d5a80, opacity: 0.28 },
			passage: { color: 0xb28a2e, opacity: 0.35 }
		};
		const layerObjs: Record<string, THREE.Object3D[]> = { asa: [], passage: [], ctx: [] };
		for (const p of site.parcels) {
			const st = ROLE[p.role];
			const fill = flat(
				new THREE.Mesh(
					new THREE.ShapeGeometry(shape(p.polygon)),
					new THREE.MeshBasicMaterial({ color: st.color, transparent: true, opacity: st.opacity, depthWrite: false })
				)
			);
			fill.position.y = 0.12;
			const line = new THREE.LineLoop(
				new THREE.BufferGeometry().setFromPoints(p.polygon.map(([x, y]) => v3(x, y, 0.15))),
				new THREE.LineBasicMaterial({ color: st.color })
			);
			scene.add(fill, line);
			if (p.role !== 'copro') layerObjs[p.role].push(fill, line);
		}

		// Bâtiments
		const edgeMat = new THREE.LineBasicMaterial({ color: 0x1d1c19, transparent: true, opacity: 0.6 });
		const ghostEdge = new THREE.LineBasicMaterial({ color: 0x8a8170, transparent: true, opacity: 0.35 });
		const wallMat = new THREE.MeshStandardMaterial({ color: 0xebe3d1, roughness: 0.92, side: THREE.DoubleSide });
		const roofMat = new THREE.MeshStandardMaterial({ map: orthoWorld, roughness: 1, side: THREE.DoubleSide });
		const annexWall = new THREE.MeshStandardMaterial({ color: 0xd9cfbb, roughness: 0.95 });
		const ghostMat = new THREE.MeshStandardMaterial({ color: 0xffffff, transparent: true, opacity: 0.32, roughness: 1, depthWrite: false });
		const bandMat = new THREE.MeshBasicMaterial({ color: 0xe0b44c, transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false });
		const coproGroup = new THREE.Group();
		scene.add(coproGroup);
		const coproMeshes: THREE.Mesh[] = [];
		const bands: THREE.Mesh[] = [];
		let floorH = 3;

		for (const b of site.buildings) {
			if (!b.copro || !b.roof) {
				const g = new THREE.ExtrudeGeometry(shape(b.footprint), { depth: b.height, bevelEnabled: false });
				const mat = b.copro
					? [roofMat, b.annex ? annexWall : wallMat]
					: ghostMat;
				const m = flat(new THREE.Mesh(g, mat)) as THREE.Mesh;
				m.castShadow = true;
				const e = flat(new THREE.LineSegments(new THREE.EdgesGeometry(g, 20), b.copro ? edgeMat : ghostEdge));
				if (b.copro) {
					coproGroup.add(m, e);
					coproMeshes.push(m);
				} else {
					scene.add(m, e);
					layerObjs.ctx.push(m, e);
				}
				continue;
			}
			// Maquette LiDAR : toit = grille de hauteurs (bilinéaire), murs montés jusqu'au toit
			const rf = b.roof;
			const Z = (x: number, y: number) => {
				const fc = Math.min(Math.max((x - rf.x0) / rf.res, 0), rf.cols - 1.001);
				const fr = Math.min(Math.max((rf.y0 - y) / rf.res, 0), rf.rows - 1.001);
				const c = Math.floor(fc), r = Math.floor(fr), tx = fc - c, ty = fr - r;
				const z = (rr: number, cc: number) => rf.z[rr * rf.cols + cc];
				return (z(r, c) * (1 - tx) + z(r, c + 1) * tx) * (1 - ty) + (z(r + 1, c) * (1 - tx) + z(r + 1, c + 1) * tx) * ty;
			};
			const fp = b.footprint;
			// Toit : découpe de l'emprise par chaque maille de la grille (Sutherland–Hodgman)
			const clip = (poly: [number, number][], x0: number, x1: number, y0: number, y1: number) => {
				const edges: [(p: number[]) => boolean, (a: number[], b: number[]) => [number, number]][] = [
					[(p) => p[0] >= x0, (a, b) => [x0, a[1] + ((b[1] - a[1]) * (x0 - a[0])) / (b[0] - a[0])]],
					[(p) => p[0] <= x1, (a, b) => [x1, a[1] + ((b[1] - a[1]) * (x1 - a[0])) / (b[0] - a[0])]],
					[(p) => p[1] >= y0, (a, b) => [a[0] + ((b[0] - a[0]) * (y0 - a[1])) / (b[1] - a[1]), y0]],
					[(p) => p[1] <= y1, (a, b) => [a[0] + ((b[0] - a[0]) * (y1 - a[1])) / (b[1] - a[1]), y1]]
				];
				let out = poly;
				for (const [ins, cut] of edges) {
					const src = out;
					out = [];
					for (let i = 0; i < src.length; i++) {
						const cur = src[i], prev = src[(i + src.length - 1) % src.length];
						if (ins(cur)) {
							if (!ins(prev)) out.push(cut(prev, cur));
							out.push(cur);
						} else if (ins(prev)) out.push(cut(prev, cur));
					}
					if (!out.length) break;
				}
				return out;
			};
			const pos: number[] = [];
			const uv: number[] = [];
			const push = (x: number, y: number, z: number) => {
				pos.push(x, z, -y);
				uv.push(x, y);
			};
			for (let r = 0; r < rf.rows - 1; r++) {
				for (let c = 0; c < rf.cols - 1; c++) {
					const x0 = rf.x0 + c * rf.res, y1 = rf.y0 - r * rf.res;
					const piece = clip(fp, x0, x0 + rf.res, y1 - rf.res, y1);
					for (let k = 1; k + 1 < piece.length; k++)
						for (const q of [piece[0], piece[k], piece[k + 1]]) push(q[0], q[1], Z(q[0], q[1]));
				}
			}
			const roofG = new THREE.BufferGeometry();
			roofG.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
			roofG.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
			roofG.computeVertexNormals();
			const roof = new THREE.Mesh(roofG, roofMat);
			roof.castShadow = roof.receiveShadow = true;

			// Murs : chaque côté découpé tous les 50 cm, sommet = hauteur du toit à cet endroit
			const wp: number[] = [];
			const tops: number[] = [];
			const topLine: THREE.Vector3[] = [];
			const corners: number[] = [];
			const along: [number, number][][] = [];
			for (let i = 0; i < fp.length; i++) {
				const a = fp[i], c = fp[(i + 1) % fp.length];
				const len = Math.hypot(c[0] - a[0], c[1] - a[1]);
				const k = Math.max(1, Math.ceil(len / 0.5));
				const pts: [number, number][] = [];
				for (let t = 0; t <= k; t++) pts.push([a[0] + ((c[0] - a[0]) * t) / k, a[1] + ((c[1] - a[1]) * t) / k]);
				along.push(pts);
				for (let t = 0; t < k; t++) {
					const [x1, y1] = pts[t], [x2, y2] = pts[t + 1];
					const z1 = Z(x1, y1), z2 = Z(x2, y2);
					wp.push(x1, 0, -y1, x2, 0, -y2, x2, z2, -y2, x1, 0, -y1, x2, z2, -y2, x1, z1, -y1);
					tops.push(z1);
					topLine.push(v3(x1, y1, z1));
				}
				corners.push(a[0], 0, -a[1], a[0], Z(a[0], a[1]), -a[1]);
			}
			const wallG = new THREE.BufferGeometry();
			wallG.setAttribute('position', new THREE.Float32BufferAttribute(wp, 3));
			wallG.computeVertexNormals();
			const walls = new THREE.Mesh(wallG, wallMat);
			walls.castShadow = walls.receiveShadow = true;

			const outline = new THREE.Group();
			outline.add(
				new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(topLine), edgeMat),
				new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(fp.map(([x, y]) => v3(x, y, 0.02))), edgeMat)
			);
			const cg = new THREE.BufferGeometry();
			cg.setAttribute('position', new THREE.Float32BufferAttribute(corners, 3));
			outline.add(new THREE.LineSegments(cg, edgeMat));

			// Étages : lignes de plancher discrètes + bandeaux surlignés au survol
			const eave = [...tops].sort((p, q) => p - q)[Math.floor(tops.length * 0.3)];
			const nf = Math.max(1, b.floors ?? Math.round(eave / 2.8));
			floorH = eave / nf;
			const fl: number[] = [];
			for (let f = 0; f < nf; f++) {
				const z0 = f * floorH, z1 = (f + 1) * floorH;
				const bp: number[] = [];
				for (const pts of along) {
					for (let t = 0; t + 1 < pts.length; t++) {
						const [x1, y1] = pts[t], [x2, y2] = pts[t + 1];
						const h1 = Math.min(z1, Z(x1, y1)), h2 = Math.min(z1, Z(x2, y2));
						if (h1 <= z0 || h2 <= z0) continue;
						bp.push(x1, z0, -y1, x2, z0, -y2, x2, h2, -y2, x1, z0, -y1, x2, h2, -y2, x1, h1, -y1);
						if (f > 0) fl.push(x1, z0, -y1, x2, z0, -y2);
					}
				}
				const bg = new THREE.BufferGeometry();
				bg.setAttribute('position', new THREE.Float32BufferAttribute(bp, 3));
				const band = new THREE.Mesh(bg, bandMat);
				band.visible = false;
				band.renderOrder = 2;
				bands.push(band);
				coproGroup.add(band);
			}
			const flg = new THREE.BufferGeometry();
			flg.setAttribute('position', new THREE.Float32BufferAttribute(fl, 3));
			const floorLines = new THREE.LineSegments(flg, new THREE.LineBasicMaterial({ color: 0x1d1c19, transparent: true, opacity: 0.18 }));
			coproGroup.add(roof, walls, outline, floorLines);
			coproMeshes.push(roof, walls);
		}


		// Interaction
		const ray = new THREE.Raycaster();
		const ndc = new THREE.Vector2();
		const pickables = () => [...coproMeshes, ground];
		let down: { x: number; y: number } | null = null;
		const hit = (ev: PointerEvent) => {
			const r = canvas.getBoundingClientRect();
			ndc.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
			ray.setFromCamera(ndc, camera);
			return ray.intersectObjects(pickables(), true)[0];
		};
		const setFloor = (f: number | null) => {
			if (f === hoverFloor) return;
			hoverFloor = f;
			bands.forEach((b, k) => (b.visible = k === f));
			onfloor?.(f);
			needsRender = true;
		};
		const onMove = (ev: PointerEvent) => {
			const h = hit(ev);
			setFloor(h && h.object !== ground && bands.length ? Math.min(bands.length - 1, Math.floor(h.point.y / floorH)) : null);
			canvas.style.cursor = placing ? 'crosshair' : h && h.object !== ground ? 'pointer' : 'grab';
		};
		const onDown = (ev: PointerEvent) => (down = { x: ev.clientX, y: ev.clientY });
		const onDbl = (ev: MouseEvent) => {
			const h = hit(ev as PointerEvent);
			if (!h) return;
			const off = camera.position.clone().sub(controls.target);
			flyTo(h.point.clone().add(off), h.point.clone());
		};
		canvas.addEventListener('dblclick', onDbl);
		const onUp = (ev: PointerEvent) => {
			if (!down || Math.hypot(ev.clientX - down.x, ev.clientY - down.y) > 5) return;
			down = null;
			const h = hit(ev);
			if (placing && h) onpick?.([+h.point.x.toFixed(2), +(-h.point.z).toFixed(2), +h.point.y.toFixed(2)]);
		};
		canvas.addEventListener('pointermove', onMove);
		canvas.addEventListener('pointerdown', onDown);
		canvas.addEventListener('pointerup', onUp);
		canvas.addEventListener('pointerleave', () => setFloor(null));

		// Projection des repères HTML
		const project = () => {
			const r = canvas.getBoundingClientRect();
			const next: typeof screen = {};
			for (const p of pins) {
				const v = v3(p.x, p.y, p.z).project(camera);
				next[p.id] = { x: ((v.x + 1) / 2) * r.width, y: ((1 - v.y) / 2) * r.height, hidden: v.z > 1 };
			}
			screen = next;
		};

		let needsRender = true;
		controls.addEventListener('change', () => (needsRender = true));
		const resize = () => {
			const w = host.clientWidth;
			const h = host.clientHeight;
			renderer.setSize(w, h, false);
			camera.aspect = w / h;
			camera.updateProjectionMatrix();
			needsRender = true;
		};
		const ro = new ResizeObserver(resize);
		ro.observe(host);
		resize();

		renderer.setAnimationLoop(() => {
			if (fly) {
				fly.t = Math.min(1, fly.t + 0.06);
				const k = 1 - Math.pow(1 - fly.t, 3);
				camera.position.lerpVectors(fly.from, fly.to, k);
				controls.target.lerpVectors(fly.fromT, fly.toT, k);
				needsRender = true;
				if (fly.t >= 1) fly = null;
			}
			// Le centre reste dans la zone modélisée
			controls.target.x = THREE.MathUtils.clamp(controls.target.x, -R, R);
			controls.target.z = THREE.MathUtils.clamp(controls.target.z, -R, R);
			controls.target.y = THREE.MathUtils.clamp(controls.target.y, 0, 20);
			controls.update();
			if (!needsRender) return;
			needsRender = false;
			renderer.render(scene, camera);
			project();
		});

		api = {
			setLayers: (l) => {
				layerObjs.asa.forEach((o) => (o.visible = l.asa));
				layerObjs.passage.forEach((o) => (o.visible = l.passage));
				layerObjs.ctx.forEach((o) => (o.visible = l.ctx));
				needsRender = true;
			},
			project: () => (needsRender = true),
			setTextured: (t) => {
				groundMat.map = t ? ortho : null;
				groundMat.color.set(t ? 0xffffff : 0xeee8dc);
				roofMat.map = t ? orthoWorld : null;
				roofMat.color.set(t ? 0xffffff : 0xd8d0c0);
				fade.visible = t;
				const css = getComputedStyle(host);
				const paper = css.getPropertyValue('--card').trim() || '#fbf9f4';
				(fade.material as THREE.MeshBasicMaterial).color.set(paper);
				if (!t) groundMat.color.set(css.getPropertyValue('--card-2').trim() || '#eee8dc');
				if (!t) roofMat.color.set(theme.dark ? 0x8a8478 : 0xd8d0c0);
				ghostMat.color.set(theme.dark ? 0x4a4a42 : 0xffffff);
				groundMat.needsUpdate = roofMat.needsUpdate = true;
				needsRender = true;
			},
			reset: () => flyTo(home.pos.clone(), home.target.clone())
		};
		api.setTextured(textured);
		api.setLayers(layers);
		ready = true;

		return () => {
			renderer.setAnimationLoop(null);
			ro.disconnect();
			controls.dispose();
			renderer.dispose();
			scene.traverse((o) => {
				const m = o as THREE.Mesh;
				m.geometry?.dispose();
				const mats = Array.isArray(m.material) ? m.material : m.material ? [m.material] : [];
				mats.forEach((x) => x.dispose());
			});
			ortho.dispose();
			orthoWorld.dispose();
		};
	});
</script>

<div class="viewer" bind:this={host} class:placing>
	<canvas bind:this={canvas} aria-label="Maquette 3D de la copropriété : faites glisser pour tourner, molette pour zoomer"></canvas>
	{#if ready}
		{#each pins as p (p.id)}
			{@const s = screen[p.id]}
			{#if s && !s.hidden}
				<button
					class="pin"
					class:on={active === p.id}
					style="left:{s.x}px; top:{s.y}px; --c:{p.color}"
					onmouseenter={() => onhover?.(p.id)}
					onmouseleave={() => onhover?.(null)}
					onclick={() => onpin?.(p.id)}
					aria-label="{p.n}. {p.title}"
				>
					<span class="ring" aria-hidden="true"></span>{p.n}
					{#if active === p.id}<span class="tip">{p.title}</span>{/if}
				</button>
			{/if}
		{/each}
	{/if}
</div>

<style>
	.viewer {
		position: relative;
		width: 100%;
		height: 100%;
		overflow: hidden;
		touch-action: none;
	}
	canvas {
		display: block;
		width: 100%;
		height: 100%;
		cursor: grab;
	}
	canvas:active {
		cursor: grabbing;
	}
	.placing canvas {
		cursor: crosshair;
	}
	.pin {
		position: absolute;
		transform: translate(-50%, -50%);
		width: 1.7rem;
		height: 1.7rem;
		border-radius: 50%;
		border: 2px solid #fbf9f4;
		background: var(--c);
		color: #fff;
		font: 600 0.75rem/1 var(--font-body);
		display: grid;
		place-items: center;
		cursor: pointer;
		padding: 0;
		box-shadow: 0 2px 8px rgb(0 0 0 / 0.25);
		transition: transform 0.15s var(--ease);
		z-index: 1;
	}
	.pin.on {
		transform: translate(-50%, -50%) scale(1.3);
		z-index: 3;
	}
	.ring {
		position: absolute;
		inset: -2px;
		border-radius: 50%;
		background: var(--c);
		opacity: 0.5;
		animation: ring 2.4s ease-out infinite;
		z-index: -1;
	}
	@keyframes ring {
		to {
			transform: scale(2.6);
			opacity: 0;
		}
	}
	.tip {
		position: absolute;
		left: 50%;
		bottom: calc(100% + 8px);
		transform: translateX(-50%) scale(0.77);
		transform-origin: bottom center;
		white-space: nowrap;
		background: var(--ink);
		color: var(--paper);
		font: 500 0.85rem/1.3 var(--font-body);
		padding: 0.35rem 0.6rem;
		border-radius: 2px;
		pointer-events: none;
	}
</style>
