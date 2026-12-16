<script lang="ts" module>
	export interface MaqPick {
		id: string;
		label: string;
		cat: string;
	}
	/** lot tel que renvoyé par /api/lots (occupants filtrés par le serveur selon les droits) */
	export interface LotInfo {
		id: string;
		number: string;
		kind: string;
		building: string | null;
		stair: string | null;
		floor: string | null;
		label: string;
		tantiemes: number | null;
		note: string | null;
		occupied: boolean;
		mine: boolean;
		occupants: { user_id: string; display_name: string; relation: 'owner' | 'tenant' | 'resident'; since: string | null }[];
	}
	export const RELATION_FR: Record<string, string> = { owner: 'Propriétaire', tenant: 'Locataire', resident: 'Résident' };
</script>

<script lang="ts">
	import { onMount } from 'svelte';
	import * as THREE from 'three';
	import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
	import type { Site, Pin } from '#lib/components/Site3D.svelte';
	import { buildMaquette, CAT_LABEL, OUTSIDE, type BuiltMaquette, type ElementInfo } from '#lib/maquette/build.ts';
	import { MaqStyler, type MaqStyle } from '#lib/maquette/styles.ts';
	import type { Maquette, MaqLevel } from '#lib/maquette/types.ts';
	import { api as http } from '#lib/api.ts';
	import { session } from '#lib/session.svelte.ts';
	import Person from '#lib/components/Person.svelte';

	let {
		site,
		file,
		pins = [],
		active = null,
		placing = false,
		styleName = 'mix',
		onpin,
		onhover,
		onpick
	}: {
		site: Site;
		/** fichier de description dans data/site/ (ex. maquette.json) */
		file: string;
		pins?: Pin[];
		active?: string | null;
		placing?: boolean;
		styleName?: MaqStyle;
		onpin?: (id: string) => void;
		onhover?: (id: string | null) => void;
		/** point (repère site) + élément touché, pour créer un signalement */
		onpick?: (p: [number, number, number], el: MaqPick | null) => void;
	} = $props();

	let host: HTMLDivElement;
	let canvas: HTMLCanvasElement;
	let screen = $state<Record<string, { x: number; y: number; hidden: boolean }>>({});
	let ready = $state(false);
	let error = $state('');
	let hover = $state<{ label: string; x: number; y: number } | null>(null);
	let selected = $state<{ el: ElementInfo; p: [number, number, number] } | null>(null);
	let walking = $state(false);
	/** vue intérieure : index du niveau coupé (null = extérieur) */
	let level = $state<number | null>(null);
	let levels = $state<MaqLevel[]>([]);
	let lots = $state<Record<string, LotInfo>>({});
	const canManage = $derived(session.user?.role === 'council' || session.user?.role === 'admin');
	let stats = $state<Record<string, number>>({});

	const v3 = (x: number, y: number, z: number) => new THREE.Vector3(x, z, -y);
	let api: {
		setStyle: (s: MaqStyle) => void;
		project: () => void;
		reset: () => void;
		walk: (on: boolean) => void;
		highlight: (idx: number | null) => void;
		setLevel: (i: number | null) => void;
	} | null = null;

	export function resetView() {
		api?.reset();
	}

	$effect(() => {
		const s = styleName;
		api?.setStyle(s);
	});
	$effect(() => {
		void pins.length;
		api?.project();
	});
	$effect(() => {
		const w = walking;
		api?.walk(w);
	});
	$effect(() => {
		const i = selected?.el.idx ?? null;
		api?.highlight(i);
	});
	$effect(() => {
		const l = level;
		api?.setLevel(l);
	});

	onMount(() => {
		let disposed = false;
		let cleanup = () => {};
		fetch(`/api/site/model/${file}`, { credentials: 'same-origin' })
			.then((r) => {
				if (!r.ok) throw new Error(`maquette introuvable (${r.status})`);
				return r.json() as Promise<Maquette>;
			})
			.then((m) => {
				if (!disposed) cleanup = init(m);
			})
			.catch((e) => (error = (e as Error).message));
		// lots et occupants (facultatif : absent si la copro n'a pas importé ses lots)
		http
			.get<LotInfo[]>('/lots')
			.then((ls) => (lots = Object.fromEntries(ls.map((l) => [l.number, l]))))
			.catch(() => {});
		return () => {
			disposed = true;
			cleanup();
		};
	});

	function init(m: Maquette) {
		const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
		renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
		renderer.shadowMap.enabled = true;
		renderer.shadowMap.type = THREE.PCFShadowMap;
		renderer.outputColorSpace = THREE.SRGBColorSpace;
		const scene = new THREE.Scene();
		scene.background = null;
		const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 1500);

		const built: BuiltMaquette = buildMaquette(m, site.buildings);
		scene.add(built.group);
		const counts: Record<string, number> = {};
		for (const e of built.elements) counts[e.cat] = (counts[e.cat] ?? 0) + 1;
		stats = counts;

		let needsRender = true;
		const styler = new MaqStyler(built.materials, m.photos ?? {}, () => (needsRender = true), renderer.capabilities.getMaxAnisotropy());

		// Sol : photo aérienne (style Photo) ou aplat
		const R = site.radius;
		const ortho = new THREE.TextureLoader().load('/api/site/ortho.jpg', () => (needsRender = true));
		ortho.colorSpace = THREE.SRGBColorSpace;
		// même photo sur les toits plats des voisins : UV = coordonnées site (m) → [0, 1] sur l'emprise de l'ortho
		const [ox0, oy0, ox1, oy1] = site.ortho?.extent ?? [-R, -R, R, R];
		const orthoRoof = ortho.clone();
		orthoRoof.repeat.set(1 / (ox1 - ox0), 1 / (oy1 - oy0));
		orthoRoof.offset.set(-ox0 / (ox1 - ox0), -oy0 / (oy1 - oy0));
		const groundMat = new THREE.MeshStandardMaterial({ roughness: 1 });
		const ground = new THREE.Mesh(new THREE.PlaneGeometry(2 * R, 2 * R), groundMat);
		ground.rotation.x = -Math.PI / 2;
		ground.position.y = -0.01;
		ground.receiveShadow = true;
		scene.add(ground);

		scene.add(new THREE.HemisphereLight(0xfffaf0, 0x9a9080, 2.1));
		const sun = new THREE.DirectionalLight(0xffffff, 2.3);
		const tgt = m.view?.target ?? [0, 0, 3];
		const target = v3(tgt[0], tgt[1], tgt[2]);
		sun.position.copy(target).add(new THREE.Vector3(-55, 75, -25));
		sun.castShadow = true;
		sun.shadow.mapSize.set(2048, 2048);
		const sc = sun.shadow.camera as THREE.OrthographicCamera;
		sc.left = sc.bottom = -45;
		sc.right = sc.top = 45;
		sc.far = 250;
		sun.shadow.bias = -0.0004;
		sun.shadow.normalBias = 0.03;
		sun.target.position.copy(target);
		scene.add(sun, sun.target);

		// Caméra
		const eye = m.view?.eye ?? [tgt[0] - 30, tgt[1] - 35, 28];
		camera.position.copy(v3(eye[0], eye[1], eye[2]));
		const controls = new OrbitControls(camera, canvas);
		controls.target.copy(target);
		controls.enableDamping = true;
		controls.dampingFactor = 0.08;
		controls.minDistance = 2;
		controls.maxDistance = 160;
		controls.maxPolarAngle = Math.PI * 0.495;
		controls.screenSpacePanning = false;
		controls.update();
		const home = { pos: camera.position.clone(), target: controls.target.clone() };
		let orbitSaved = home;
		let fly: { from: THREE.Vector3; to: THREE.Vector3; fromT: THREE.Vector3; toT: THREE.Vector3; t: number } | null = null;
		const flyTo = (pos: THREE.Vector3, tg: THREE.Vector3) => (fly = { from: camera.position.clone(), to: pos, fromT: controls.target.clone(), toT: tg, t: 0 });

		// Promenade : caméra à hauteur d'yeux, on « regarde autour » d'une cible toute proche
		// hauteur des yeux : 1,6 m au-dessus du niveau affiché (vue intérieure) ou du sol
		let EYE = 1.6;
		let walkMode = false;
		const keys = new Set<string>();
		const setWalk = (on: boolean) => {
			if (on === walkMode) return;
			walkMode = on;
			if (on) {
				orbitSaved = { pos: camera.position.clone(), target: controls.target.clone() };
				let dir = controls.target.clone().sub(camera.position).setY(0).normalize();
				let start = controls.target.clone().setY(EYE).addScaledVector(dir, -6);
				const wk = m.view?.walk;
				if (wk) {
					// point de départ choisi dans la description (ex. entrée de la cour)
					start = v3(wk[0][0], wk[0][1], EYE);
					dir = v3(wk[1][0], wk[1][1], EYE).sub(start).normalize();
				}
				controls.minDistance = 0.05;
				controls.maxDistance = 0.2;
				controls.enableZoom = false;
				controls.enablePan = false;
				controls.rotateSpeed = -0.35;
				controls.maxPolarAngle = Math.PI * 0.85;
				controls.minPolarAngle = Math.PI * 0.15;
				flyTo(start, start.clone().addScaledVector(dir, 0.1));
			} else {
				controls.minDistance = 2;
				controls.maxDistance = 160;
				controls.enableZoom = true;
				controls.enablePan = true;
				controls.rotateSpeed = 1;
				controls.maxPolarAngle = Math.PI * 0.495;
				controls.minPolarAngle = 0;
				flyTo(orbitSaved.pos.clone(), orbitSaved.target.clone());
			}
			needsRender = true;
		};
		const walkTo = (p: THREE.Vector3) => {
			const off = controls.target.clone().sub(camera.position);
			const pos = new THREE.Vector3(p.x, EYE, p.z);
			// on s'arrête un peu avant le point visé
			const back = pos.clone().sub(camera.position).setY(0);
			const len = back.length();
			if (len > 1.2) pos.addScaledVector(back.normalize(), -0.8);
			flyTo(pos, pos.clone().add(off));
		};
		const step = (fwd: number, side: number) => {
			const dir = controls.target.clone().sub(camera.position).setY(0).normalize();
			const right = new THREE.Vector3().crossVectors(dir, new THREE.Vector3(0, 1, 0));
			const mv = dir.multiplyScalar(fwd).addScaledVector(right, side);
			camera.position.add(mv);
			controls.target.add(mv);
			needsRender = true;
		};
		const onKey = (ev: KeyboardEvent) => {
			if (!walkMode || (ev.target as HTMLElement)?.closest?.('input,textarea,select')) return;
			const k = ev.key.toLowerCase();
			if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'z', 'q', 's', 'd', 'w', 'a'].includes(k)) {
				if (ev.type === 'keydown') keys.add(k);
				else keys.delete(k);
				ev.preventDefault();
			}
		};
		window.addEventListener('keydown', onKey);
		window.addEventListener('keyup', onKey);
		const onWheel = (ev: WheelEvent) => {
			if (!walkMode) return;
			ev.preventDefault();
			step(-Math.sign(ev.deltaY) * 0.8, 0);
		};
		canvas.addEventListener('wheel', onWheel, { passive: false });

		// Surlignage de l'élément sélectionné / survolé
		const hlMat = new THREE.MeshBasicMaterial({
			color: 0xe0b44c,
			transparent: true,
			opacity: 0.5,
			depthWrite: false,
			polygonOffset: true,
			polygonOffsetFactor: -2,
			polygonOffsetUnits: -2
		});
		const hoverMat = hlMat.clone();
		hoverMat.opacity = 0.28;
		let hlMesh: THREE.Mesh | null = null;
		let hoverMesh: THREE.Mesh | null = null;
		let hoverIdx: number | null = null;
		const setMesh = (cur: THREE.Mesh | null, idx: number | null, mat: THREE.Material) => {
			if (cur) {
				built.group.remove(cur);
				cur.geometry.dispose();
			}
			if (idx === null) return null;
			const g = built.geometryOf(idx);
			if (!g) return null;
			const mesh = new THREE.Mesh(g, mat);
			mesh.renderOrder = 5;
			built.group.add(mesh);
			return mesh;
		};

		// Vue intérieure : plan de coupe horizontal, espaces privatifs visibles, murs vus des deux côtés
		levels = m.levels ?? [];
		renderer.localClippingEnabled = true;
		let cutY: number | null = null;
		const cutPlane = new THREE.Plane(new THREE.Vector3(0, -1, 0), 0);
		const applyCut = () => {
			const planes = cutY === null ? [] : [cutPlane];
			for (const mat of [...built.materials.values(), hlMat, hoverMat]) {
				// les voisins et la végétation restent entiers : seule la copropriété est coupée
				if (mat.name.endsWith(OUTSIDE)) continue;
				mat.clippingPlanes = planes;
				if (cutY !== null && !mat.name.startsWith('space_')) mat.side = THREE.DoubleSide;
				mat.needsUpdate = true;
			}
			built.group.traverse((o) => {
				if (o.userData.interior) o.visible = cutY !== null;
			});
			needsRender = true;
		};
		const setLevel = (i: number | null) => {
			const L = i === null ? null : levels[i];
			const was = cutY;
			cutY = L ? L.z + (L.cut ?? 1.6) : null;
			cutPlane.constant = cutY ?? 0;
			EYE = (L?.z ?? 0) + 1.6;
			// remet les côtés des matériaux (le style les fixe) puis applique la coupe
			if (was !== null && cutY === null) styler.apply(styleName);
			applyCut();
			selected = null;
			if (walkMode) {
				const p = camera.position.clone().setY(EYE);
				flyTo(p, p.clone().add(controls.target.clone().sub(camera.position)));
			} else if (L) {
				// vue plongeante sur le niveau
				const t = controls.target.clone().setY(L.z);
				const dir = camera.position.clone().sub(controls.target).setY(0).normalize();
				flyTo(t.clone().addScaledVector(dir, 22).setY(L.z + 26), t);
			} else if (was !== null) flyTo(home.pos.clone(), home.target.clone());
		};

		// Interaction
		const ray = new THREE.Raycaster();
		const ndc = new THREE.Vector2();
		const cast = (ev: { clientX: number; clientY: number }) => {
			const r = canvas.getBoundingClientRect();
			ndc.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
			ray.setFromCamera(ndc, camera);
			const hits = ray.intersectObjects([...built.pickables, ground], false);
			for (const h of hits) {
				if (!h.object.visible) continue;
				if (cutY !== null && h.point.y > cutY + 0.01) continue; // partie coupée (vue intérieure)
				if (h.object === ground) return { h, el: null as ElementInfo | null };
				const el = built.pick(h);
				if (el === undefined) continue; // vitrage transparent : on vise derrière
				return { h, el };
			}
			return null;
		};
		const toSite = (p: THREE.Vector3): [number, number, number] => [+p.x.toFixed(2), +(-p.z).toFixed(2), +p.y.toFixed(2)];
		let down: { x: number; y: number; t: number } | null = null;
		let hoverQueued: PointerEvent | null = null;
		const onMove = (ev: PointerEvent) => {
			if (ev.pointerType !== 'mouse') return;
			hoverQueued = ev;
		};
		const doHover = (ev: PointerEvent) => {
			const c = cast(ev);
			const el = c?.el && c.el.cat !== 'sol' && c.el.cat !== 'voisin' ? c.el : null;
			const idx = el ? el.idx : null;
			if (idx !== hoverIdx) {
				hoverIdx = idx;
				hoverMesh = setMesh(hoverMesh, idx, hoverMat);
				needsRender = true;
			}
			const r = canvas.getBoundingClientRect();
			const lotTxt = c?.el?.lots?.length ? ` · lot ${c.el.lots.join(' + ')}` : '';
			hover = c?.el ? { label: c.el.label + lotTxt, x: ev.clientX - r.left, y: ev.clientY - r.top } : null;
			canvas.style.cursor = placing ? 'crosshair' : el ? 'pointer' : walkMode ? 'move' : 'grab';
		};
		const onDown = (ev: PointerEvent) => (down = { x: ev.clientX, y: ev.clientY, t: performance.now() });
		const onUp = (ev: PointerEvent) => {
			if (!down || Math.hypot(ev.clientX - down.x, ev.clientY - down.y) > 6 || performance.now() - down.t > 700) return;
			down = null;
			const c = cast(ev);
			if (!c) return;
			const p = toSite(c.h.point);
			if (placing) {
				onpick?.(p, c.el ? { id: c.el.id, label: c.el.label, cat: c.el.cat } : null);
				return;
			}
			const flat = !c.el || c.el.cat === 'sol' || c.el.cat === 'parking';
			if (walkMode && flat && c.h.point.distanceTo(camera.position) < 60) {
				walkTo(c.h.point);
				return;
			}
			selected = c.el && c.el.cat !== 'voisin' ? { el: c.el, p } : null;
		};
		const onDbl = (ev: MouseEvent) => {
			if (walkMode) return;
			const c = cast(ev);
			if (!c) return;
			const off = camera.position.clone().sub(controls.target);
			const k = Math.min(1, 18 / off.length());
			flyTo(c.h.point.clone().add(off.multiplyScalar(k)), c.h.point.clone());
		};
		canvas.addEventListener('pointermove', onMove);
		canvas.addEventListener('pointerdown', onDown);
		canvas.addEventListener('pointerup', onUp);
		canvas.addEventListener('dblclick', onDbl);
		const onLeave = () => {
			hover = null;
			hoverIdx = null;
			hoverMesh = setMesh(hoverMesh, null, hoverMat);
			needsRender = true;
		};
		canvas.addEventListener('pointerleave', onLeave);

		const project = () => {
			const r = canvas.getBoundingClientRect();
			const next: typeof screen = {};
			for (const p of pins) {
				const v = v3(p.x, p.y, p.z).project(camera);
				next[p.id] = { x: ((v.x + 1) / 2) * r.width, y: ((1 - v.y) / 2) * r.height, hidden: v.z > 1 || Math.abs(v.x) > 1.2 || Math.abs(v.y) > 1.2 };
			}
			screen = next;
		};

		controls.addEventListener('change', () => (needsRender = true));
		const resize = () => {
			const w = host.clientWidth,
				h = host.clientHeight;
			renderer.setSize(w, h, false);
			camera.aspect = w / Math.max(1, h);
			camera.updateProjectionMatrix();
			needsRender = true;
		};
		const ro = new ResizeObserver(resize);
		ro.observe(host);
		resize();

		let last = performance.now();
		renderer.setAnimationLoop(() => {
			const now = performance.now();
			const dt = Math.min(0.1, (now - last) / 1000);
			last = now;
			if (fly) {
				fly.t = Math.min(1, fly.t + 0.05);
				const k = 1 - Math.pow(1 - fly.t, 3);
				camera.position.lerpVectors(fly.from, fly.to, k);
				controls.target.lerpVectors(fly.fromT, fly.toT, k);
				needsRender = true;
				if (fly.t >= 1) fly = null;
			}
			if (walkMode && keys.size) {
				const sp = 4 * dt;
				const f = (keys.has('arrowup') || keys.has('z') || keys.has('w') ? 1 : 0) - (keys.has('arrowdown') || keys.has('s') ? 1 : 0);
				const sd = (keys.has('arrowright') || keys.has('d') ? 1 : 0) - (keys.has('arrowleft') || keys.has('q') || keys.has('a') ? 1 : 0);
				step(f * sp, sd * sp);
			}
			if (!walkMode) {
				controls.target.x = THREE.MathUtils.clamp(controls.target.x, -R, R);
				controls.target.z = THREE.MathUtils.clamp(controls.target.z, -R, R);
				controls.target.y = THREE.MathUtils.clamp(controls.target.y, 0, 20);
			}
			controls.update();
			if (hoverQueued) {
				doHover(hoverQueued);
				hoverQueued = null;
			}
			if (!needsRender) return;
			needsRender = false;
			renderer.render(scene, camera);
			project();
		});

		api = {
			setStyle: (s) => {
				styler.apply(s);
				if (cutY !== null) applyCut();
				// photo aérienne au sol (et sur les toits des voisins) : on se repère dans le quartier
				const aerial = s === 'photo' || s === 'mix';
				groundMat.map = aerial ? ortho : null;
				groundMat.color.set(aerial ? 0xffffff : s === 'pixel' ? 0x9aa58a : 0xe9e5dc);
				const ghostRoof = built.materials.get('ghost_roof' + OUTSIDE);
				if (ghostRoof && aerial) {
					ghostRoof.map = orthoRoof;
					ghostRoof.color.set(0xffffff);
					ghostRoof.needsUpdate = true;
				}
				groundMat.needsUpdate = true;
				needsRender = true;
			},
			project: () => (needsRender = true),
			reset: () => {
				walking = false;
				setWalk(false);
				flyTo(home.pos.clone(), home.target.clone());
			},
			walk: setWalk,
			highlight: (idx) => {
				hlMesh = setMesh(hlMesh, idx, hlMat);
				needsRender = true;
			},
			setLevel
		};
		api.setStyle(styleName);
		ready = true;
		// accès de débogage (captures d'écran automatisées)
		(window as unknown as { __maquette?: unknown }).__maquette = { camera, controls, built, flyTo, v3, render: () => (needsRender = true) };

		return () => {
			renderer.setAnimationLoop(null);
			ro.disconnect();
			controls.dispose();
			window.removeEventListener('keydown', onKey);
			window.removeEventListener('keyup', onKey);
			canvas.removeEventListener('wheel', onWheel);
			built.dispose();
			styler.dispose();
			hlMat.dispose();
			hoverMat.dispose();
			ortho.dispose();
			orthoRoof.dispose();
			groundMat.dispose();
			ground.geometry.dispose();
			renderer.dispose();
			api = null;
		};
	}

	function report() {
		if (!selected) return;
		const { el, p } = selected;
		onpick?.(p, { id: el.id, label: el.label, cat: el.cat });
	}
</script>

<div class="viewer" bind:this={host} class:placing>
	<canvas bind:this={canvas} aria-label="Maquette 3D détaillée : glisser pour tourner, cliquer un élément pour le sélectionner"></canvas>
	{#if error}
		<p class="err">Maquette indisponible : {error}</p>
	{/if}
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
		{#if hover && !selected}
			<span class="hover" style="left:{hover.x}px; top:{hover.y}px">{hover.label}</span>
		{/if}
		<div class="walk">
			<button class="seg-btn" class:on={!walking} onclick={() => (walking = false)}>Vue d'ensemble</button>
			<button class="seg-btn" class:on={walking} onclick={() => (walking = true)}>Se promener</button>
		</div>
		{#if levels.length}
			<div class="levels" role="group" aria-label="Vue intérieure : niveau">
				<button class="seg-btn" class:on={level === null} onclick={() => (level = null)}>Extérieur</button>
				<!-- du haut vers le bas, comme l'immeuble : combles en haut, RDC en bas -->
				{#each [...levels.keys()].reverse() as i (i)}
					<button class="seg-btn" class:on={level === i} onclick={() => (level = i)}>{levels[i].label}</button>
				{/each}
			</div>
		{/if}
		{#if walking}
			<span class="walk-hint">Glisser : regarder · toucher le sol : avancer · flèches / ZQSD</span>
		{/if}
		{#if selected}
			<div class="card" role="dialog" aria-label="Élément sélectionné">
				<span class="eyebrow">{CAT_LABEL[selected.el.cat as keyof typeof CAT_LABEL] ?? selected.el.cat}</span>
				<strong>{selected.el.label}</strong>
				{#if selected.el.note}<span class="note">{selected.el.note}</span>{/if}
				{#each selected.el.lots ?? [] as num (num)}
					{@const lot = lots[num]}
					<div class="lot">
						<span class="lot-h">{`Lot n° ${num}` + (lot ? ` · ${lot.label}` + (lot.floor && lot.floor !== 'RDC' ? ` (${lot.floor})` : '') : '')}</span>
						{#if lot?.occupants.length}
							<span class="occ">
								{#each lot.occupants as o (o.user_id + o.relation)}
									<Person name={o.display_name} label={RELATION_FR[o.relation]} />
								{/each}
							</span>
						{:else if lot?.occupied}
							<span class="note">Occupé</span>
						{:else if lot}
							<span class="note">Aucun occupant renseigné</span>
						{/if}
					</div>
				{/each}
				{#if canManage && selected.el.lots?.length}
					<a class="note" href="/lots#lot-{selected.el.lots[0]}">Gérer les occupants →</a>
				{/if}
				<div class="acts">
					<button class="btn brick sm" onclick={report}>Signaler un problème ici</button>
					<button class="btn ghost sm" onclick={() => (selected = null)}>Fermer</button>
				</div>
			</div>
		{/if}
	{/if}
	<span class="sr-only" data-testid="maq-stats">{JSON.stringify(stats)}</span>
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
	.placing canvas {
		cursor: crosshair;
	}
	.err {
		position: absolute;
		inset: auto 1rem 50% 1rem;
		text-align: center;
		color: var(--muted, #6b665b);
	}
	.hover {
		position: absolute;
		transform: translate(12px, -130%);
		background: var(--ink, #1d1c19);
		color: var(--paper, #fbf9f4);
		font: 500 0.78rem/1.3 var(--font-body, system-ui);
		padding: 0.25rem 0.5rem;
		border-radius: 2px;
		pointer-events: none;
		white-space: nowrap;
		z-index: 2;
	}
	.walk {
		position: absolute;
		top: 3.2rem;
		left: 50%;
		transform: translateX(-50%);
		display: flex;
		background: var(--card, #fbf9f4);
		border: 1px solid var(--line, #ddd6c8);
		border-radius: 999px;
		padding: 2px;
		z-index: 2;
		box-shadow: 0 2px 8px rgb(0 0 0 / 0.08);
	}
	.seg-btn {
		border: 0;
		background: transparent;
		font: 500 0.78rem/1 var(--font-body, system-ui);
		padding: 0.4rem 0.75rem;
		border-radius: 999px;
		cursor: pointer;
		color: var(--ink, #1d1c19);
	}
	.seg-btn.on {
		background: var(--ink, #1d1c19);
		color: var(--paper, #fbf9f4);
	}
	.walk-hint {
		position: absolute;
		top: 5.6rem;
		left: 50%;
		transform: translateX(-50%);
		font: 0.75rem/1.2 var(--font-body, system-ui);
		color: var(--muted, #6b665b);
		background: color-mix(in srgb, var(--card, #fbf9f4) 85%, transparent);
		padding: 0.2rem 0.5rem;
		border-radius: 2px;
		white-space: nowrap;
		pointer-events: none;
	}
	/* téléphone : les boutons de rendu occupent le haut à droite → promenade en bas à gauche */
	@media (max-width: 860px) {
		.walk {
			top: auto;
			bottom: 1rem;
			left: 1rem;
			transform: none;
		}
		.viewer .levels {
			top: auto;
			bottom: 3.4rem;
			left: 1rem;
			right: auto;
			max-width: calc(100% - 2rem);
			flex-direction: row;
			overflow-x: auto;
			border-radius: 999px;
		}
		.walk-hint {
			top: auto;
			bottom: 6rem;
			left: 1rem;
			transform: none;
			white-space: normal;
			max-width: 60%;
		}
	}
	.card {
		position: absolute;
		left: 50%;
		bottom: 4.5rem;
		transform: translateX(-50%);
		width: min(22rem, calc(100% - 2rem));
		background: var(--card, #fbf9f4);
		border: 1px solid var(--line, #ddd6c8);
		box-shadow: 0 8px 24px rgb(0 0 0 / 0.15);
		padding: 0.8rem 0.9rem;
		display: grid;
		gap: 0.3rem;
		z-index: 4;
	}
	.card strong {
		font: 600 1rem/1.25 var(--font-body, system-ui);
	}
	.note {
		font-size: 0.8rem;
		color: var(--muted, #6b665b);
	}
	.acts {
		display: flex;
		gap: 0.5rem;
		margin-top: 0.3rem;
		flex-wrap: wrap;
	}
	.levels {
		position: absolute;
		top: 1rem;
		right: 1rem;
		display: flex;
		flex-direction: column;
		background: var(--card, #fbf9f4);
		border: 1px solid var(--line, #ddd6c8);
		border-radius: 0.8rem;
		padding: 2px;
		z-index: 2;
		box-shadow: 0 2px 8px rgb(0 0 0 / 0.08);
	}
	.levels .seg-btn {
		text-align: left;
	}
	.lot {
		display: grid;
		gap: 0.25rem;
		border-top: 1px solid var(--line, #ddd6c8);
		padding-top: 0.35rem;
	}
	.lot-h {
		font-size: 0.85rem;
		font-weight: 600;
	}
	.occ {
		display: flex;
		flex-wrap: wrap;
		gap: 0.3rem 0.8rem;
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
	.sr-only {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip: rect(0 0 0 0);
	}
</style>
