/**
 * Construit la scène three.js d'une maquette décrite en JSON (voir types.ts / docs/maquette.md).
 *
 * Toute la géométrie est produite dans le repère du site (x est, y nord, z haut) puis le groupe
 * racine est tourné pour three.js (y haut). Les triangles sont regroupés par matériau (un seul
 * maillage par matériau : léger sur téléphone) ; une table « triangle → élément » permet de
 * retrouver l'élément cliqué (porte, interphone, place de parking…).
 */
import * as THREE from 'three';
import type {
	Category,
	ExtrudeEl,
	FaceName,
	GaragesEl,
	Maquette,
	MaqEl,
	OpeningEl,
	OpeningGridEl,
	ParkingEl,
	PropEl,
	RoomEl,
	SpaceEl,
	StairsEl,
	SurfaceEl,
	V2,
	V3,
	VolumeEl,
	WallEl
} from './types.ts';

export interface ElementInfo {
	idx: number;
	id: string;
	label: string;
	cat: Category;
	note?: string;
	/** numéros de lot (EDD) */
	lots?: string[];
}

/** Matériaux dont la texture couvre une pièce entière (UV 0..1) plutôt que répétée au mètre. */
export const FIT_MATS = new Set([
	'garage_white',
	'garage_ribbed',
	'interphone',
	'letterbox',
	'parking',
	'door',
	'meter',
	'barrier_arm'
]);

export const CAT_LABEL: Record<Category, string> = {
	facade: 'Façade',
	toiture: 'Toiture',
	fenetre: 'Fenêtre',
	porte: 'Porte',
	garage: 'Garage',
	parking: 'Stationnement',
	interphone: 'Interphone',
	boites: 'Boîtes aux lettres',
	eclairage: 'Éclairage',
	gouttiere: 'Gouttière / descente',
	cloture: 'Mur / clôture',
	portail: 'Barrière / portail',
	sol: 'Sol / voirie',
	vegetation: 'Espaces verts',
	reseaux: 'Réseaux / compteurs',
	dechets: 'Déchets',
	local: 'Local',
	voisin: 'Hors copropriété',
	prive: 'Partie privative',
	divers: 'Divers'
};

const FACE_FR: Record<FaceName, string> = { front: 'avant', back: 'arrière', left: 'gauche', right: 'droite' };

// ---------- vecteurs ----------
const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: V3): V3 => {
	const l = Math.hypot(a[0], a[1], a[2]) || 1;
	return [a[0] / l, a[1] / l, a[2] / l];
};
const UP: V3 = [0, 0, 1];

interface Frame {
	o: V2;
	U: V3;
	V: V3;
}
const frameOf = (origin: V2, angleDeg: number): Frame => {
	const a = (angleDeg * Math.PI) / 180;
	return { o: origin, U: [Math.cos(a), Math.sin(a), 0], V: [-Math.sin(a), Math.cos(a), 0] };
};
const SITE: Frame = frameOf([0, 0], 0);
const fpt = (F: Frame, u: number, v: number, z = 0): V3 => [F.o[0] + u * F.U[0] + v * F.V[0], F.o[1] + u * F.U[1] + v * F.V[1], z];

/** Plan de façade : P(s, z, d) = o + t·s + z·haut − n·d (d > 0 vers l'intérieur). */
interface Face {
	o: V3;
	t: V3;
	n: V3;
	len: number;
}
const P = (f: Face, s: number, z: number, d = 0): V3 => [
	f.o[0] + f.t[0] * s - f.n[0] * d,
	f.o[1] + f.t[1] * s - f.n[1] * d,
	f.o[2] + z
];

// ---------- accumulation des triangles par matériau ----------
interface Bucket {
	pos: number[];
	nor: number[];
	uv: number[];
	/** paires (premier triangle, élément) */
	ranges: number[];
}

/** Suffixe des matériaux hors copropriété (voisins, végétation) : la coupe d'étage ne les touche pas. */
export const OUTSIDE = '|ext';
export const baseMat = (name: string) => (name.endsWith(OUTSIDE) ? name.slice(0, -OUTSIDE.length) : name);
const OUTSIDE_CATS = new Set(['voisin', 'vegetation', 'végétation', 'arbre']);

class Batch {
	buckets = new Map<string, Bucket>();
	/** élément en cours hors copropriété : ses triangles vont dans des matériaux « |ext » */
	outside = false;
	bucket(mat: string) {
		if (this.outside) mat += OUTSIDE;
		let b = this.buckets.get(mat);
		if (!b) this.buckets.set(mat, (b = { pos: [], nor: [], uv: [], ranges: [] }));
		return b;
	}
	tri(mat: string, el: number, a: V3, b: V3, c: V3, ua: V2, ub: V2, uc: V2) {
		const k = this.bucket(mat);
		const n = unit(cross(sub(b, a), sub(c, a)));
		const t = k.pos.length / 9;
		if (k.ranges.length === 0 || k.ranges[k.ranges.length - 1] !== el) k.ranges.push(t, el);
		k.pos.push(...a, ...b, ...c);
		k.nor.push(...n, ...n, ...n);
		k.uv.push(...ua, ...ub, ...uc);
	}
	quad(mat: string, el: number, p0: V3, p1: V3, p2: V3, p3: V3, uv?: [V2, V2, V2, V2]) {
		const u = uv ?? quadUV(mat, p0, p1, p2, p3);
		this.tri(mat, el, p0, p1, p2, u[0], u[1], u[2]);
		this.tri(mat, el, p0, p2, p3, u[0], u[2], u[3]);
	}
}

/**
 * Matériau « photo » d'un élément : `@<clé photo>~<matériau de repli>` (style Photo : la photo ;
 * autres styles : le matériau de repli). Les UV y sont toujours 0..1.
 */
export const photoMat = (key: string, base: string) => `@${key}~${base}`;
export const parsePhotoMat = (mat: string): { key: string; base: string } | null => {
	if (!mat.startsWith('@')) return null;
	const i = mat.indexOf('~');
	return { key: mat.slice(1, i), base: mat.slice(i + 1) };
};
export const isFit = (mat: string) => FIT_MATS.has(mat) || mat.startsWith('@');

/** UV par défaut d'un quadrilatère : métriques (longueurs des côtés) ou 0..1 pour les matériaux « fit ». */
function quadUV(mat: string, p0: V3, p1: V3, p2: V3, p3: V3): [V2, V2, V2, V2] {
	if (isFit(mat)) return [[0, 0], [1, 0], [1, 1], [0, 1]];
	const w = Math.hypot(...sub(p1, p0));
	const h = Math.hypot(...sub(p3, p0));
	// les faces verticales gardent la hauteur absolue en v (alignement des textures d'un étage à l'autre)
	if (Math.abs(p0[2] - p3[2]) > 1e-3 && Math.abs(p1[2] - p0[2]) < 1e-3) {
		return [
			[0, p0[2]],
			[w, p1[2]],
			[w, p2[2]],
			[0, p3[2]]
		];
	}
	return [
		[0, 0],
		[w, 0],
		[w, h],
		[0, h]
	];
}

/** Boîte appuyée sur une façade : s ∈ [s0, s0+w], z ∈ [z0, z0+h], profondeur d ∈ [d0, d1] (d0 < d1). */
function faceBox(
	B: Batch,
	f: Face,
	s0: number,
	z0: number,
	w: number,
	h: number,
	d0: number,
	d1: number,
	mat: string,
	el: number,
	sideMat?: string,
	/** sous-rectangle de texture [u0, v0, u1, v1] de la face avant (matériaux « fit ») */
	uvr?: [number, number, number, number]
) {
	const s1 = s0 + w,
		z1 = z0 + h;
	const sm = sideMat ?? mat;
	const fit = isFit(mat);
	const [ua, va, ub, vb] = uvr ?? [0, 0, 1, 1];
	const front: [V2, V2, V2, V2] = fit
		? [[ua, va], [ub, va], [ub, vb], [ua, vb]]
		: [[s0, z0], [s1, z0], [s1, z1], [s0, z1]];
	B.quad(mat, el, P(f, s0, z0, d0), P(f, s1, z0, d0), P(f, s1, z1, d0), P(f, s0, z1, d0), front);
	if (d1 - d0 > 1e-4) {
		const dd = d1 - d0;
		const m: (a: V2, b: V2, c: V2, d: V2) => [V2, V2, V2, V2] = (a, b, c, d) => (isFit(sm) ? [[0, 0], [0, 0], [0, 0], [0, 0]] : [a, b, c, d]);
		B.quad(sm, el, P(f, s1, z0, d1), P(f, s0, z0, d1), P(f, s0, z1, d1), P(f, s1, z1, d1), m([0, z0], [w, z0], [w, z1], [0, z1]));
		B.quad(sm, el, P(f, s0, z0, d1), P(f, s1, z0, d1), P(f, s1, z0, d0), P(f, s0, z0, d0), m([s0, 0], [s1, 0], [s1, dd], [s0, dd]));
		B.quad(sm, el, P(f, s0, z1, d0), P(f, s1, z1, d0), P(f, s1, z1, d1), P(f, s0, z1, d1), m([s0, 0], [s1, 0], [s1, dd], [s0, dd]));
		B.quad(sm, el, P(f, s0, z0, d1), P(f, s0, z0, d0), P(f, s0, z1, d0), P(f, s0, z1, d1), m([0, z0], [dd, z0], [dd, z1], [0, z1]));
		B.quad(sm, el, P(f, s1, z0, d0), P(f, s1, z0, d1), P(f, s1, z1, d1), P(f, s1, z1, d0), m([0, z0], [dd, z0], [dd, z1], [0, z1]));
	}
}

/** Face « au sol » centrée sur p, orientée selon dir (unitaire, horizontal) : la profondeur d croît vers la gauche de dir. */
const groundFace = (p: V3, dir: V3): Face => ({ o: p, t: dir, n: [dir[1], -dir[0], 0], len: 1 });

/** Polyèdre three.js (Y haut) ajouté au lot, transformé en repère site (Z haut). */
function pushGeo(B: Batch, geo: THREE.BufferGeometry, mat: string, el: number, at: V3, scale: V3 = [1, 1, 1], rotZ = 0) {
	const g = geo.index ? geo.toNonIndexed() : geo;
	g.rotateX(Math.PI / 2); // y → z
	g.scale(scale[0], scale[1], scale[2]);
	g.rotateZ(rotZ);
	g.translate(at[0], at[1], at[2]);
	const p = g.getAttribute('position');
	const uv = g.getAttribute('uv');
	for (let i = 0; i < p.count; i += 3) {
		const v = (k: number): V3 => [p.getX(i + k), p.getY(i + k), p.getZ(i + k)];
		const u = (k: number): V2 => (uv ? [uv.getX(i + k), uv.getY(i + k)] : [0, 0]);
		B.tri(mat, el, v(0), v(1), v(2), u(0), u(1), u(2));
	}
	g.dispose();
	if (g !== geo) geo.dispose();
}

// ---------- expansion (répétitions, grilles, rangées de garages) ----------
function fill(tpl: string | undefined, n: number | string, fallbackSuffix: string): string | undefined {
	if (tpl === undefined) return undefined;
	return tpl.includes('{n}') ? tpl.replaceAll('{n}', String(n)) : `${tpl}${fallbackSuffix}`;
}

function expand(els: MaqEl[]): MaqEl[] {
	const out: MaqEl[] = [];
	for (const e of els) {
		if (!e.repeat) {
			out.push(e);
			continue;
		}
		const r = e.repeat;
		for (let i = 0; i < r.n; i++) {
			const n = (r.start ?? 1) + i;
			const c = structuredClone(e) as MaqEl & { at?: V2; s?: number };
			delete c.repeat;
			if (c.at && (r.du || r.dv)) c.at = [c.at[0] + (r.du ?? 0) * i, c.at[1] + (r.dv ?? 0) * i];
			if (typeof c.s === 'number' && r.ds) c.s = c.s + r.ds * i;
			c.id = fill(e.id, n, `-${n}`);
			c.label = r.labels?.[i] ?? fill(e.label, n, ` ${n}`);
			if (r.mats?.[i]) c.mat = r.mats[i];
			out.push(c);
		}
	}
	return out;
}

const ORD = (k: number) => (k === 1 ? '1er' : `${k}e`);

function expandGrids(els: MaqEl[]): MaqEl[] {
	const out: MaqEl[] = [];
	for (const e of els) {
		if (e.type === 'openings') {
			const g = e as OpeningGridEl;
			let k = 0;
			g.z.forEach((z, iz) => {
				g.s.forEach((s, is) => {
					const idx = k++;
					if (g.skip?.some(([a, b]) => a === is && b === iz)) return;
					const lvl = g.levels?.[iz] ?? (iz === 0 ? 'RDC' : `${ORD(iz)} étage`);
					const base = g.label ?? 'Fenêtre';
					out.push({
						...g,
						type: 'opening',
						s,
						z,
						id: `${g.id ?? `${g.on}-${g.face}-o`}-${iz}-${is + 1}`,
						label: `${base} · ${lvl}, travée ${is + 1}`,
						shut: g.shuts ? (g.shuts.length === 1 ? g.shuts[0] : g.shuts[idx % g.shuts.length]) : g.shut
					} as OpeningEl);
				});
			});
		} else if (e.type === 'garages') {
			const g = e as GaragesEl;
			const id = g.id ?? 'garages';
			out.push({
				type: 'volume',
				id,
				label: g.label ?? 'Garages',
				cat: g.cat ?? 'garage',
				note: g.note,
				frame: g.frame,
				at: g.at,
				size: g.size,
				eave: g.eave,
				roof: g.roof,
				mat: g.mat,
				hide: g.hide,
				faces: g.faces
			});
			const dw = g.door?.w ?? 2.3;
			const dh = g.door?.h ?? 2.0;
			for (let i = 0; i < g.n; i++) {
				const num = g.nums?.[i] ?? String(i + 1);
				out.push({
					type: 'opening',
					id: `${id}-${num}`,
					label: `Porte de garage n° ${num}`,
					cat: 'garage',
					note: g.note,
					on: id,
					face: 'front',
					s: ((i + 0.5) * g.size[0]) / g.n,
					z: 0,
					w: dw,
					h: dh,
					kind: 'garage',
					style: g.styles?.[i % g.styles.length] ?? 'garage_white',
					photo: g.doorPhotos?.[i] ?? undefined,
					lot: g.lots?.[i] ?? undefined
				});
			}
		} else out.push(e);
	}
	return out;
}

// ---------- construction ----------
export interface BuiltMaquette {
	/** groupe racine (déjà tourné pour three.js : Y haut) */
	group: THREE.Group;
	materials: Map<string, THREE.MeshStandardMaterial>;
	elements: ElementInfo[];
	byId: Map<string, ElementInfo>;
	/** objets à tester au lancer de rayon */
	pickables: THREE.Object3D[];
	/** élément touché : ElementInfo, null (sol hors maquette) ou undefined (transparent : passer au suivant) */
	pick: (hit: THREE.Intersection) => ElementInfo | null | undefined;
	/** géométrie (repère du groupe) d'un élément, pour le surlignage */
	geometryOf: (idx: number) => THREE.BufferGeometry | null;
	/** centre approximatif d'un élément (repère site) */
	centerOf: (idx: number) => V3 | null;
	dispose: () => void;
}

export interface SiteBuildingLite {
	id: string;
	footprint: [number, number][];
	height: number;
	copro: boolean;
}

export function buildMaquette(m: Maquette, siteBuildings: SiteBuildingLite[] = []): BuiltMaquette {
	const B = new Batch();
	const elements: ElementInfo[] = [];
	const byId = new Map<string, ElementInfo>();
	const frames = new Map<string, Frame>();
	for (const [k, f] of Object.entries(m.frames ?? {})) frames.set(k, frameOf(f.origin, f.angle));
	const F = (name?: string) => (name ? (frames.get(name) ?? SITE) : SITE);
	let auto = 0;
	const reg = (id: string | undefined, label: string, cat: Category, note?: string): number => {
		const key = id ?? `el-${++auto}`;
		const ex = byId.get(key);
		if (ex) return ex.idx;
		const info: ElementInfo = { idx: elements.length, id: key, label, cat, note };
		elements.push(info);
		byId.set(key, info);
		return info.idx;
	};
	const elOf = (e: MaqEl, fallbackLabel: string, cat: Category) =>
		e.decor ? -1 : reg(e.id, e.label ?? fallbackLabel, e.cat ?? cat, e.note);

	const els = expandGrids(expand(m.elements));
	/** volumes et pièces : faces sur lesquelles se posent ouvertures et objets */
	const volumes = new Map<string, { e: { z?: number }; faces: Record<FaceName, Face>; F: Frame }>();
	/** photos de façade : matériau et cadre (longueur, hauteur) pour les ouvertures qui en héritent */
	const facePhoto = new Map<string, { mat: string; len: number; H: number }>();
	const openings = new Map<string, OpeningEl[]>();
	for (const e of els) {
		if (e.type === 'opening') {
			const k = `${e.on}/${e.face}`;
			if (!openings.has(k)) openings.set(k, []);
			openings.get(k)!.push(e);
		}
	}
	const extras: THREE.Object3D[] = [];

	// Volumes d'abord (les ouvertures et objets de façade s'y réfèrent)
	const isOut = (e: { cat?: string; type?: string; kind?: string }) =>
		OUTSIDE_CATS.has(e.cat ?? '') || (e.type === 'prop' && ['bush', 'tree', 'conifer'].includes(e.kind ?? ''));
	for (const e of els) if (e.type === 'volume') ((B.outside = isOut(e)), buildVolume(e));
	for (const e of els) if (e.type === 'room') ((B.outside = isOut(e)), buildRoom(e));
	for (const e of els) {
		B.outside = isOut(e);
		switch (e.type) {
			case 'opening':
				buildOpening(e);
				break;
			case 'prop':
				buildProp(e);
				break;
			case 'wall':
				buildWall(e);
				break;
			case 'surface':
				buildSurface(e);
				break;
			case 'parking':
				buildParking(e);
				break;
			case 'extrude':
				buildExtrude(e, e.mat ?? 'wall', e.roofMat ?? 'roof_flat', elOf(e, 'Bâtiment', 'local'));
				break;
			case 'stairs':
				buildStairs(e);
				break;
			case 'space':
				buildSpace(e);
				break;
		}
	}
	B.outside = false;
	// lots rattachés aux éléments (id de l'élément = id de la description)
	for (const e of els) {
		if (!e.lot || !e.id) continue;
		const info = byId.get(e.id);
		if (info) info.lots = Array.isArray(e.lot) ? e.lot : [e.lot];
	}
	if (m.context?.site !== false) {
		const skip = new Set(m.context?.exclude ?? []);
		const ghost = reg('voisinage', 'Bâtiment voisin', 'voisin', 'Hors copropriété');
		B.outside = true;
		for (const b of siteBuildings) {
			if (b.copro || skip.has(b.id)) continue;
			buildExtrude({ type: 'extrude', poly: b.footprint, h: m.context?.heights?.[b.id] ?? b.height } as ExtrudeEl, 'ghost', 'ghost_roof', ghost);
		}
		B.outside = false;
	}

	function buildVolume(e: VolumeEl) {
		const Fr = F(e.frame);
		const [u0, v0] = e.at;
		const [L, D] = e.size;
		const z0 = e.z ?? 0;
		const eave = e.eave;
		const roof = e.roof ?? { type: 'flat' as const };
		const R = roof.ridge ?? eave;
		const pt = (u: number, v: number, z = 0) => fpt(Fr, u, v, z);
		const neg = (a: V3): V3 => [-a[0], -a[1], -a[2]];
		const faces: Record<FaceName, Face> = {
			front: { o: pt(u0, v0, z0), t: Fr.U, n: neg(Fr.V), len: L },
			right: { o: pt(u0 + L, v0, z0), t: Fr.V, n: Fr.U, len: D },
			back: { o: pt(u0 + L, v0 + D, z0), t: neg(Fr.U), n: Fr.V, len: L },
			left: { o: pt(u0, v0 + D, z0), t: neg(Fr.V), n: neg(Fr.U), len: D }
		};
		volumes.set(e.id ?? '', { e, faces, F: Fr });
		const rz = (u: number, v: number) => {
			if (roof.type === 'gable') {
				if (roof.axis === 'v') return eave + (R - eave) * (1 - Math.abs(u - (u0 + L / 2)) / (L / 2));
				return eave + (R - eave) * (1 - Math.abs(v - (v0 + D / 2)) / (D / 2));
			}
			if (roof.type === 'shed') return roof.high === 'front' ? eave + ((R - eave) * (v0 + D - v)) / D : eave + ((R - eave) * (v - v0)) / D;
			return eave;
		};
		const wallUV: Record<FaceName, (s: number) => V2> = {
			front: (s) => [u0 + s, v0],
			right: (s) => [u0 + L, v0 + s],
			back: (s) => [u0 + L - s, v0 + D],
			left: (s) => [u0, v0 + D - s]
		};
		const label = e.label ?? 'Bâtiment';
		const wallMat = e.mat ?? 'wall';
		for (const fn of ['front', 'right', 'back', 'left'] as FaceName[]) {
			if (e.hide?.includes(fn)) continue;
			const f = faces[fn];
			const top = (s: number) => {
				const [u, v] = wallUV[fn](s);
				return rz(u, v) - z0;
			};
			const outline: V2[] = [
				[0, 0],
				[f.len, 0],
				[f.len, top(f.len)],
				[f.len / 2, top(f.len / 2)],
				[0, top(0)]
			];
			const holes = (openings.get(`${e.id}/${fn}`) ?? []).map((o) => holeOf(o, z0));
			const el = e.decor ? -1 : reg(`${e.id}-${fn}`, e.faces?.[fn] ?? `${label} · façade ${FACE_FR[fn]}`, e.cat === 'garage' || e.cat === 'local' || e.cat === 'voisin' ? e.cat : 'facade', e.note);
			const pk = e.facePhotos?.[fn];
			if (pk) {
				const H = Math.max(...outline.map((p) => p[1]));
				const mat = photoMat(pk, wallMat);
				facePhoto.set(`${e.id}/${fn}`, { mat, len: f.len, H });
				shapeFace(mat, el, f, outline, holes, z0, (x, y) => [x / f.len, y / H]);
			} else shapeFace(wallMat, el, f, outline, holes, z0);
		}
		// Toit
		if (e.roof) {
			const o = roof.overhang ?? 0.3;
			const rm = roof.mat ?? 'roof';
			const rel = e.decor ? -1 : reg(`${e.id}-toit`, roof.label ?? `Toiture · ${label}`, e.cat === 'voisin' ? 'voisin' : 'toiture', e.note);
			const th = 0.14;
			const slab = (a: V3, b: V3, c: V3, d: V3) => {
				const w = Math.hypot(...sub(b, a));
				const h = Math.hypot(...sub(d, a));
				B.quad(rm, rel, a, b, c, d, [[0, 0], [w, 0], [w, h], [0, h]]);
				const dn = (p: V3): V3 => [p[0], p[1], p[2] - th];
				B.quad('fascia', rel, dn(d), dn(c), dn(b), dn(a));
				const ring = [a, b, c, d];
				for (let i = 0; i < 4; i++) {
					const p = ring[i],
						q = ring[(i + 1) % 4];
					B.quad('fascia', rel, q, p, dn(p), dn(q), [[0, 0], [1, 0], [1, 0.1], [0, 0.1]]);
				}
			};
			const gutter = (p: V3, q: V3, side: FaceName) => {
				if (!roof.gutters) return;
				const gel = reg(`${e.id}-gouttiere-${side}`, `Gouttière · ${label} (${FACE_FR[side]})`, 'gouttiere', e.note);
				const dir = unit(sub(q, p));
				const len = Math.hypot(...sub(q, p));
				const gf = groundFace(p, dir);
				// la gouttière pend sous le bord bas, côté extérieur (vers la droite de dir)
				faceBox(B, gf, 0, -0.16, len, 0.13, -0.12, 0.02, 'gutter', gel);
			};
			if (roof.type === 'gable' && roof.axis !== 'v') {
				const k = (R - eave) / (D / 2);
				const zl = eave - o * k;
				const vm = v0 + D / 2;
				const a1 = pt(u0 - o, v0 - o, zl), b1 = pt(u0 + L + o, v0 - o, zl);
				slab(a1, b1, pt(u0 + L + o, vm, R), pt(u0 - o, vm, R));
				const a2 = pt(u0 + L + o, v0 + D + o, zl), b2 = pt(u0 - o, v0 + D + o, zl);
				slab(a2, b2, pt(u0 - o, vm, R), pt(u0 + L + o, vm, R));
				if (!e.hide?.includes('front')) gutter(a1, b1, 'front');
				if (!e.hide?.includes('back')) gutter(a2, b2, 'back');
			} else if (roof.type === 'gable') {
				const k = (R - eave) / (L / 2);
				const zl = eave - o * k;
				const um = u0 + L / 2;
				const back = e.hide?.includes('back') ? 0 : o;
				const a1 = pt(u0 - o, v0 + D + back, zl), b1 = pt(u0 - o, v0 - o, zl);
				slab(a1, b1, pt(um, v0 - o, R), pt(um, v0 + D + back, R));
				const a2 = pt(u0 + L + o, v0 - o, zl), b2 = pt(u0 + L + o, v0 + D + back, zl);
				slab(a2, b2, pt(um, v0 + D + back, R), pt(um, v0 - o, R));
				gutter(a1, b1, 'left');
				gutter(a2, b2, 'right');
			} else if (roof.type === 'shed') {
				const k = (R - eave) / D;
				if (roof.high === 'front') {
					const a = pt(u0 + L + o, v0 + D + o, eave - o * k), b = pt(u0 - o, v0 + D + o, eave - o * k);
					slab(a, b, pt(u0 - o, v0 - o, R + o * k), pt(u0 + L + o, v0 - o, R + o * k));
					gutter(a, b, 'back');
				} else {
					const a = pt(u0 - o, v0 - o, eave - o * k), b = pt(u0 + L + o, v0 - o, eave - o * k);
					slab(a, b, pt(u0 + L + o, v0 + D + o, R + o * k), pt(u0 - o, v0 + D + o, R + o * k));
					gutter(a, b, 'front');
				}
			} else {
				slab(pt(u0 - o, v0 - o, eave + th), pt(u0 + L + o, v0 - o, eave + th), pt(u0 + L + o, v0 + D + o, eave + th), pt(u0 - o, v0 + D + o, eave + th));
			}
		}
	}

	/** Contour d'une ouverture dans le plan (s, z) de sa façade, z relatif à la base du volume. */
	function holeOf(o: OpeningEl, z0: number): V2[] {
		const s0 = o.s - o.w / 2,
			s1 = o.s + o.w / 2,
			za = o.z - z0,
			zb = o.z - z0 + o.h;
		const pts: V2[] = [
			[s0, za],
			[s1, za],
			[s1, zb]
		];
		if (o.peak) pts.push([o.s, zb + o.peak]);
		pts.push([s0, zb]);
		return pts;
	}

	/** Mur plan troué : triangulation du contour et des ouvertures, + tableaux (épaisseur) des ouvertures. */
	function shapeFace(mat: string, el: number, f: Face, outline: V2[], holes: V2[][], z0: number, uvf?: (s: number, z: number) => V2) {
		const v2 = (p: V2) => new THREE.Vector2(p[0], p[1]);
		let contour = outline.map(v2);
		if (THREE.ShapeUtils.isClockWise(contour)) contour = contour.reverse();
		const hs = holes.map((h) => {
			let a = h.map(v2);
			if (!THREE.ShapeUtils.isClockWise(a)) a = a.reverse();
			return a;
		});
		const tris = THREE.ShapeUtils.triangulateShape(contour, hs);
		const all = [...contour, ...hs.flat()];
		const fz: Face = { ...f, o: [f.o[0], f.o[1], f.o[2]] };
		for (const [a, b, c] of tris) {
			const pa = all[a],
				pb = all[b],
				pc = all[c];
			const uv = uvf ?? ((x: number, y: number): V2 => [x, y + z0]);
			B.tri(mat, el, P(fz, pa.x, pa.y), P(fz, pb.x, pb.y), P(fz, pc.x, pc.y), uv(pa.x, pa.y), uv(pb.x, pb.y), uv(pc.x, pc.y));
		}
	}

	/** Pièce vue de l'intérieur : murs (troués par leurs ouvertures), sol praticable, plafond. */
	function buildRoom(e: RoomEl) {
		const Fr = F(e.frame);
		const [u0, v0] = e.at;
		const [L, D] = e.size;
		const z0 = e.z ?? 0;
		const pt = (u: number, v: number) => fpt(Fr, u, v, z0);
		const neg = (a: V3): V3 => [-a[0], -a[1], -a[2]];
		// t = droite de l'observateur placé dans la pièce face au mur, n = vers l'intérieur de la pièce
		const faces: Record<FaceName, Face> = {
			front: { o: pt(u0 + L, v0), t: neg(Fr.U), n: Fr.V, len: L },
			right: { o: pt(u0 + L, v0 + D), t: neg(Fr.V), n: neg(Fr.U), len: D },
			back: { o: pt(u0, v0 + D), t: Fr.U, n: neg(Fr.V), len: L },
			left: { o: pt(u0, v0), t: Fr.V, n: Fr.U, len: D }
		};
		volumes.set(e.id ?? '', { e: { z: z0 }, faces, F: Fr });
		const label = e.label ?? 'Pièce';
		const wm = e.mat ?? 'interior';
		for (const fn of ['front', 'right', 'back', 'left'] as FaceName[]) {
			if (e.hide?.includes(fn)) continue;
			const f = faces[fn];
			const holes = (openings.get(`${e.id}/${fn}`) ?? []).map((o) => holeOf(o, z0));
			const el = e.decor ? -1 : reg(`${e.id}-${fn}`, e.faces?.[fn] ?? `${label} · mur ${FACE_FR[fn]}`, e.cat ?? 'local', e.note);
			shapeFace(wm, el, f, [[0, 0], [f.len, 0], [f.len, e.h], [0, e.h]], holes, z0);
		}
		const sol = reg(`${e.id}-sol`, `Sol · ${label}`, 'sol', e.note);
		const c = (u: number, v: number, z: number) => fpt(Fr, u, v, z0 + z);
		B.quad(e.floor ?? 'floor_tile', sol, c(u0, v0, 0.01), c(u0 + L, v0, 0.01), c(u0 + L, v0 + D, 0.01), c(u0, v0 + D, 0.01));
		if (!e.open) {
			const pl = e.decor ? -1 : reg(`${e.id}-plafond`, `Plafond · ${label}`, e.cat ?? 'local', e.note);
			B.quad('ceiling', pl, c(u0, v0, e.h), c(u0, v0 + D, e.h), c(u0 + L, v0 + D, e.h), c(u0 + L, v0, e.h));
		}
	}

	/** Escalier à deux volées par étage, paliers et rampes. */
	function buildStairs(e: StairsEl) {
		const Fr = F(e.frame);
		const [u0, v0] = e.at;
		const [W, D] = e.size;
		const [lh, lf] = e.landing ?? [1.2, 1.3];
		const up = e.up ?? 'v-';
		const gap = 0.12;
		const fw = (W - gap) / 2;
		const label = e.label ?? 'Escalier';
		// repère local : s le long de u, d le long de v (d = 0 au palier intermédiaire)
		const f: Face = { o: fpt(Fr, u0, v0, 0), t: Fr.U, n: [-Fr.V[0], -Fr.V[1], 0], len: W };
		const dd = (d: number) => (up === 'v-' ? d : D - d);
		const box = (s0: number, s1: number, da: number, db: number, z0: number, z1: number, mat: string, el: number) => {
			const a = dd(da),
				b = dd(db);
			faceBox(B, f, s0, z0, s1 - s0, z1 - z0, Math.min(a, b), Math.max(a, b), mat, el);
		};
		// barre inclinée (main courante) de (s, dA, zA) à (s, dB, zB)
		const bar = (s: number, da: number, za: number, db: number, zb: number, th: number, mat: string, el: number) => {
			const A0 = P(f, s - th / 2, za, dd(da)),
				B0 = P(f, s - th / 2, zb, dd(db));
			const A1 = P(f, s + th / 2, za, dd(da)),
				B1 = P(f, s + th / 2, zb, dd(db));
			const up3 = (p: V3): V3 => [p[0], p[1], p[2] + th];
			B.quad(mat, el, A0, B0, up3(B0), up3(A0));
			B.quad(mat, el, B1, A1, up3(A1), up3(B1));
			B.quad(mat, el, up3(A0), up3(B0), up3(B1), up3(A1));
			B.quad(mat, el, A1, B1, B0, A0);
		};
		const lowFirst = (e.first ?? 'low') === 'low';
		const half1: [number, number] = lowFirst ? [0, fw] : [W - fw, W];
		const half2: [number, number] = lowFirst ? [W - fw, W] : [0, fw];
		const well = lowFirst ? [fw, W - fw] : [W - fw, fw]; // bords côté jour (rampes)
		const run0 = lh,
			run1 = D - lf;
		const fl = e.floors;
		for (let i = 0; i + 1 < fl.length; i++) {
			const za = fl[i],
				zb = fl[i + 1];
			const lv = e.levels;
			const name = `${label} · ${lv?.[i] ?? (i === 0 ? 'RDC' : `${ORD(i)} étage`)} → ${lv?.[i + 1] ?? `${ORD(i + 1)} étage`}`;
			const el = e.decor ? -1 : reg(`${e.id ?? 'escalier'}-${i + 1}`, name, e.cat ?? 'local', e.note);
			const hm = (zb - za) / 2;
			const n = Math.max(3, Math.round(hm / 0.17));
			const rise = hm / n,
				run = (run1 - run0) / (n - 1);
			// volée 1 : de d = run1 (côté palier d'étage) vers d = run0, en montant
			for (let k = 1; k < n; k++) {
				const d1 = run1 - (k - 1) * run,
					d0 = d1 - run;
				box(half1[0], half1[1], d0, d1, za + k * rise - 0.2, za + k * rise, 'stair_tread', el);
			}
			// palier intermédiaire
			const zm = za + hm;
			box(0, W, 0, run0, zm - 0.2, zm, 'stair_tread', el);
			// volée 2 : de d = run0 vers d = run1
			for (let k = 1; k < n; k++) {
				const d0 = run0 + (k - 1) * run,
					d1 = d0 + run;
				box(half2[0], half2[1], d0, d1, zm + k * rise - 0.2, zm + k * rise, 'stair_tread', el);
			}
			// palier d'étage (arrivée)
			box(0, W, run1, D, zb - 0.22, zb, 'stair_tread', el);
			// rampes côté jour : main courante + barreaux
			const r1 = well[0],
				r2 = well[1];
			bar(r1, run1, za + rise + 0.95, run0, zm + 0.95, 0.05, 'rail', el);
			bar(r2, run0, zm + 0.95, run1, zb + 0.95, 0.05, 'rail', el);
			const nb = Math.max(2, Math.round((run1 - run0) / 0.25));
			for (let k = 0; k <= nb; k++) {
				const d = run0 + ((run1 - run0) * k) / nb;
				const z1 = za + rise + ((run1 - d) / (run1 - run0)) * (hm - rise);
				const z2 = zm + ((d - run0) / (run1 - run0)) * hm;
				box(r1 - 0.015, r1 + 0.015, d - 0.015, d + 0.015, z1, z1 + 0.95, 'rail', el);
				box(r2 - 0.015, r2 + 0.015, d - 0.015, d + 0.015, z2, z2 + 0.95, 'rail', el);
			}
		}
	}

	function buildOpening(o: OpeningEl) {
		const host = volumes.get(o.on);
		if (!host) return;
		const f = host.faces[o.face];
		const z0 = host.e.z ?? 0;
		const kindCat: Record<string, Category> = { window: 'fenetre', french: 'fenetre', door: 'porte', garage: 'garage', glazing: 'fenetre', panel: 'divers', hole: 'porte' };
		const kindLabel: Record<string, string> = { window: 'Fenêtre', french: 'Porte-fenêtre', door: 'Porte', garage: 'Porte de garage', glazing: 'Vitrage', panel: 'Panneau', hole: 'Passage' };
		const el = elOf(o, kindLabel[o.kind], kindCat[o.kind]);
		const d = o.depth ?? (o.kind === 'garage' ? 0.12 : 0.18);
		const s0 = o.s - o.w / 2,
			za = o.z - z0,
			w = o.w,
			h = o.h;
		const hole = holeOf(o, z0);
		// tableaux
		for (let i = 0; i < hole.length; i++) {
			const p = hole[i],
				q = hole[(i + 1) % hole.length];
			B.quad('reveal', el, P(f, p[0], p[1], 0), P(f, q[0], q[1], 0), P(f, q[0], q[1], d), P(f, p[0], p[1], d));
		}
		const fw = 0.06;
		const frameMat = o.kind === 'garage' ? 'trim' : 'frame';
		// Photo : propre à l'ouverture (UV 0..1), sinon partie de la photo de la façade (UV projetés)
		const baseFill =
			o.kind === 'garage' ? (o.style ?? 'garage_white') : o.kind === 'glazing' ? (o.style ?? 'glass_stair') : o.kind === 'door' ? (o.style === 'solid' ? 'door' : 'glass') : o.kind === 'panel' ? (o.style ?? 'door') : 'glass';
		const hp = facePhoto.get(`${o.on}/${o.face}`);
		const photoFill: { mat: string; uvr: [number, number, number, number]; uv: (x: number, y: number) => V2 } | null = o.photo
			? {
					mat: photoMat(o.photo, baseFill),
					uvr: [0, 0, 1, 1],
					uv: (x, y) => [(x - s0) / w, (y - za) / (h + (o.peak ?? 0))]
				}
			: hp && o.kind !== 'hole' && o.style !== 'clear'
				? {
						mat: hp.mat,
						uvr: [s0 / hp.len, za / hp.H, (s0 + w) / hp.len, (za + h) / hp.H],
						uv: (x, y) => [x / hp.len, y / hp.H]
					}
				: null;
		if (photoFill && o.kind !== 'hole') {
			// la photo montre déjà menuiseries, volets et poignées : un seul panneau au fond du tableau
			if (o.peak) {
				const pts = hole.map((p) => P(f, p[0], p[1], d));
				const uvs = hole.map((p) => photoFill.uv(p[0], p[1]));
				B.quad(photoFill.mat, el, pts[0], pts[1], pts[2], pts[4], [uvs[0], uvs[1], uvs[2], uvs[4]]);
				B.tri(photoFill.mat, el, pts[4], pts[2], pts[3], uvs[4], uvs[2], uvs[3]);
			} else faceBox(B, f, s0, za, w, h, d, d, photoFill.mat, el, undefined, photoFill.uvr);
			if (o.kind === 'window') faceBox(B, f, s0 - 0.05, za - 0.05, w + 0.1, 0.05, -0.05, d, 'sill', el);
			return;
		}
		const ring = (s: number, z: number, ww: number, hh: number, dd: number) => {
			faceBox(B, f, s, z, ww, fw, dd - 0.05, dd, frameMat, el);
			faceBox(B, f, s, z + hh - fw, ww, fw, dd - 0.05, dd, frameMat, el);
			faceBox(B, f, s, z, fw, hh, dd - 0.05, dd, frameMat, el);
			faceBox(B, f, s + ww - fw, z, fw, hh, dd - 0.05, dd, frameMat, el);
		};
		switch (o.kind) {
			case 'hole':
				break;
			case 'garage': {
				faceBox(B, f, s0, za, w, h, d, d, o.style ?? 'garage_white', el);
				ring(s0, za, w, h, d - 0.01);
				faceBox(B, f, o.s - 0.06, za + h * 0.45, 0.12, 0.12, d - 0.04, d, 'metal', el);
				break;
			}
			case 'panel': {
				faceBox(B, f, s0, za, w, h, d, d, o.style ?? 'door', el);
				break;
			}
			case 'glazing': {
				const gm = o.style ?? 'glass_stair';
				if (o.peak) {
					const pts = hole.map((p) => P(f, p[0], p[1], d));
					// pentagone : rectangle + pointe
					B.quad(gm, el, pts[0], pts[1], pts[2], pts[4]);
					B.tri(gm, el, pts[4], pts[2], pts[3], [0, 0], [1, 0], [0.5, 1]);
				} else faceBox(B, f, s0, za, w, h, d, d, gm, el);
				ring(s0, za, w, h, d);
				for (const bz of o.bars ?? []) faceBox(B, f, s0, za + bz - 0.05, w, 0.1, d - 0.06, d, 'frame', el);
				break;
			}
			case 'door': {
				// porte vitrée transparente (on voit le hall) : avec `hall` ou style « clear »
				const clear = !!o.hall || o.style === 'clear';
				faceBox(B, f, s0, za, w, h, d, d, o.style === 'solid' ? 'door' : clear ? 'glass_clear' : 'glass', clear ? -1 : el);
				ring(s0, za, w, h, d);
				if (o.style !== 'solid') {
					faceBox(B, f, o.s - fw / 2, za, fw, h, d - 0.05, d, 'frame', el);
					faceBox(B, f, s0, za + h * 0.42, w, 0.12, d - 0.05, d, 'frame', el);
					faceBox(B, f, o.s - 0.2, za + 1.0, 0.12, 0.03, d - 0.09, d - 0.05, 'metal', el);
					faceBox(B, f, o.s + 0.08, za + 1.0, 0.12, 0.03, d - 0.09, d - 0.05, 'metal', el);
				}
				if (o.hall) {
					const [hw, hd, hh] = o.hall;
					const a = o.s - hw / 2,
						b = o.s + hw / 2,
						d1 = d + 0.02,
						d2 = d + hd;
					// pièce vue de l'intérieur : faces tournées vers le dedans
					B.quad('interior', el, P(f, b, za, d2), P(f, a, za, d2), P(f, a, za + hh, d2), P(f, b, za + hh, d2));
					B.quad('interior', el, P(f, a, za, d2), P(f, a, za, d1), P(f, a, za + hh, d1), P(f, a, za + hh, d2));
					B.quad('interior', el, P(f, b, za, d1), P(f, b, za, d2), P(f, b, za + hh, d2), P(f, b, za + hh, d1));
					B.quad('floor_tile', el, P(f, a, za + 0.01, d1), P(f, b, za + 0.01, d1), P(f, b, za + 0.01, d2), P(f, a, za + 0.01, d2));
					B.quad('interior', el, P(f, a, za + hh, d2), P(f, b, za + hh, d2), P(f, b, za + hh, d1), P(f, a, za + hh, d1));
				}
				break;
			}
			default: {
				// fenêtre / porte-fenêtre
				faceBox(B, f, s0, za, w, h, d, d, 'glass', el);
				ring(s0, za, w, h, d);
				if (w >= 0.75) faceBox(B, f, o.s - fw / 2, za, fw, h, d - 0.05, d, 'frame', el);
				const shut = Math.max(0, Math.min(1, o.shut ?? 0));
				if (shut > 0) faceBox(B, f, s0 + 0.02, za + h * (1 - shut), w - 0.04, h * shut, d - 0.08, d - 0.07, 'shutter', el);
				if (o.kind === 'window') faceBox(B, f, s0 - 0.05, za - 0.05, w + 0.1, 0.05, -0.05, d, 'sill', el);
				if (o.kind === 'french' && w < 1.6) faceBox(B, f, s0, za + 0.9, w, 0.04, -0.06, -0.02, 'metal', el);
			}
		}
	}

	function buildProp(p: PropEl) {
		const cats: Record<string, Category> = {
			interphone: 'interphone',
			letterboxes: 'boites',
			lamp: 'eclairage',
			downpipe: 'gouttiere',
			meter: 'reseaux',
			barrier: 'portail',
			bins: 'dechets',
			bush: 'vegetation',
			tree: 'vegetation',
			conifer: 'vegetation',
			hedge: 'vegetation',
			planter: 'vegetation',
			sign: 'divers',
			manhole: 'reseaux',
			bollard: 'divers',
			box: 'divers',
			canopy: 'facade',
			pergola: 'cloture',
			balcony: 'facade',
			roofwindow: 'fenetre'
		};
		const labels: Record<string, string> = {
			interphone: 'Interphone',
			letterboxes: 'Boîtes aux lettres',
			lamp: 'Éclairage extérieur',
			downpipe: 'Descente d’eaux pluviales',
			meter: 'Coffret compteur',
			barrier: 'Barrière',
			bins: 'Bacs à ordures',
			bush: 'Arbuste',
			tree: 'Arbre',
			conifer: 'Arbre',
			hedge: 'Haie',
			planter: 'Jardinière',
			sign: 'Panneau',
			manhole: 'Regard / tampon',
			bollard: 'Borne',
			box: 'Objet',
			canopy: 'Auvent',
			pergola: 'Pergola',
			balcony: 'Balcon',
			roofwindow: 'Fenêtre de toit'
		};
		const el = elOf(p, labels[p.kind], cats[p.kind]);
		const mat = p.mat;
		// Sur une façade
		if (p.on && p.face) {
			const host = volumes.get(p.on);
			if (!host) return;
			const f = host.faces[p.face];
			const z0 = host.e.z ?? 0;
			const s = p.s ?? 0,
				z = (p.z ?? 0) - z0,
				off = p.off ?? 0;
			const [w, dep, h] = p.size ?? defaultSize(p.kind);
			const s0 = s - w / 2;
			switch (p.kind) {
				case 'interphone': {
					if (p.photo) {
						faceBox(B, f, s0, z, w, h, -off - dep, -off, photoMat(p.photo, 'interphone'), el, 'metal');
						break;
					}
					faceBox(B, f, s0, z, w, h, -off - dep, -off, mat ?? 'interphone', el, 'metal');
					const [cols, rows] = p.grid ?? [2, 5];
					for (let c = 0; c < cols; c++)
						for (let r = 0; r < rows; r++)
							faceBox(B, f, s0 + w * (0.25 + (0.5 * c) / Math.max(1, cols - 1)) - 0.012, z + h * (0.9 - (r * 0.45) / Math.max(1, rows - 1)) - 0.012, 0.024, 0.024, -off - dep - 0.006, -off - dep, 'button', el);
					break;
				}
				case 'letterboxes': {
					const [cols, rows] = p.grid ?? [2, 5];
					faceBox(B, f, s0 - 0.04, z - 0.04, w + 0.08, h + 0.08, -off - dep, -off, 'letterbox_frame', el);
					if (p.photo) {
						faceBox(B, f, s0, z, w, h, -off - dep - 0.01, -off - dep, photoMat(p.photo, 'letterbox'), el, 'letterbox_frame');
						break;
					}
					const cw = w / cols,
						rh = h / rows;
					for (let c = 0; c < cols; c++)
						for (let r = 0; r < rows; r++)
						faceBox(B, f, s0 + c * cw + 0.01, z + r * rh + 0.01, cw - 0.02, rh - 0.02, -off - dep - 0.015, -off - dep, mat ?? 'letterbox', el, 'letterbox_frame', [c / cols, r / rows, (c + 1) / cols, (r + 1) / rows]);
					break;
				}
				case 'downpipe':
					faceBox(B, f, s0, z, w, h, -off - dep, -off, mat ?? 'gutter', el);
					break;
				case 'lamp':
					faceBox(B, f, s0, z, w, h, -off - dep, -off, mat ?? 'lamp', el, 'metal');
					break;
				case 'canopy':
					faceBox(B, f, s0, z, w, h, -off - dep, -off, mat ?? 'concrete', el);
					break;
				case 'balcony': {
					// dalle en saillie + garde-corps à barreaudage sur trois côtés ; z = niveau du sol du balcon
					const rm = mat ?? 'railing';
					faceBox(B, f, s0, z - 0.18, w, 0.18, -off - dep, -off, 'concrete', el);
					faceBox(B, f, s0, z + h - 0.05, w, 0.05, -off - dep, -off - dep + 0.05, rm, el);
					faceBox(B, f, s0, z + h - 0.05, 0.05, 0.05, -off - dep, -off, rm, el);
					faceBox(B, f, s0 + w - 0.05, z + h - 0.05, 0.05, 0.05, -off - dep, -off, rm, el);
					const nb = Math.max(2, Math.round(w / 0.12));
					for (let k = 0; k <= nb; k++) faceBox(B, f, s0 + ((w - 0.025) * k) / nb, z, 0.025, h, -off - dep, -off - dep + 0.025, rm, el);
					const ns = Math.max(1, Math.round(dep / 0.12));
					for (let k = 1; k < ns; k++)
						for (const sx of [s0, s0 + w - 0.025]) faceBox(B, f, sx, z, 0.025, h, -off - (dep * k) / ns, -off - (dep * k) / ns + 0.025, rm, el);
					break;
				}
				default: {
					const m0 = mat ?? matFor(p.kind);
					faceBox(B, f, s0, z, w, h, -off - dep, -off, p.photo ? photoMat(p.photo, m0) : m0, el, p.photo ? m0 : undefined);
				}
			}
			return;
		}
		// Au sol
		const Fr = F(p.frame);
		const [u, v] = p.at ?? [0, 0];
		const c = fpt(Fr, u, v, p.z ?? 0);
		const ang = Math.atan2(Fr.U[1], Fr.U[0]) + ((p.rot ?? 0) * Math.PI) / 180;
		const dir: V3 = [Math.cos(ang), Math.sin(ang), 0];
		const gf = groundFace(c, dir);
		const [w, dep, h] = p.size ?? defaultSize(p.kind);
		switch (p.kind) {
			case 'roofwindow': {
				// châssis incliné dans le plan du toit : rot = direction de la pente descendante
				const t = ((p.tilt ?? 35) * Math.PI) / 180;
				const b: V3 = dir;
				const a: V3 = [-b[1], b[0], 0];
				const sv: V3 = [b[0] * Math.cos(t), b[1] * Math.cos(t), -Math.sin(t)];
				const nv: V3 = [b[0] * Math.sin(t), b[1] * Math.sin(t), Math.cos(t)];
				const q = (x: number, y: number, lift: number): V3 => [c[0] + a[0] * x + sv[0] * y + nv[0] * lift, c[1] + a[1] * x + sv[1] * y + nv[1] * lift, c[2] + a[2] * x + sv[2] * y + nv[2] * lift];
				const quad = (ww: number, ll: number, lift: number, m: string) => B.quad(m, el, q(-ww / 2, ll / 2, lift), q(ww / 2, ll / 2, lift), q(ww / 2, -ll / 2, lift), q(-ww / 2, -ll / 2, lift));
				quad(w + 0.1, dep + 0.1, 0.06, 'frame');
				quad(w - 0.06, dep - 0.06, 0.09, mat ?? 'glass');
				break;
			}
			case 'bush':
				pushGeo(B, new THREE.IcosahedronGeometry(0.5, 1), mat ?? 'foliage', el, add(c, [0, 0, h / 2]), [w, dep, h], ang);
				break;
			case 'hedge':
				faceBox(B, gf, -w / 2, 0, w, h, -dep / 2, dep / 2, mat ?? 'hedge', el);
				break;
			case 'tree':
				pushGeo(B, new THREE.CylinderGeometry(0.12, 0.18, h * 0.45, 6), 'trunk', el, add(c, [0, 0, h * 0.225]));
				pushGeo(B, new THREE.IcosahedronGeometry(0.5, 1), mat ?? 'foliage', el, add(c, [0, 0, h * 0.65]), [w, w, h * 0.7], ang);
				break;
			case 'conifer':
				pushGeo(B, new THREE.CylinderGeometry(0.15, 0.2, h * 0.2, 6), 'trunk', el, add(c, [0, 0, h * 0.1]));
				pushGeo(B, new THREE.IcosahedronGeometry(0.5, 1), mat ?? 'conifer', el, add(c, [0, 0, h * 0.58]), [w, w, h * 0.84], ang);
				break;
			case 'barrier': {
				// deux poteaux + lisse rouge et blanche à 1 m
				faceBox(B, gf, -w / 2, 0, 0.14, 1.1, -0.07, 0.07, 'barrier_post', el);
				faceBox(B, gf, w / 2 - 0.14, 0, 0.14, 1.1, -0.07, 0.07, 'barrier_post', el);
				faceBox(B, gf, -w / 2 + 0.14, 0.85, w - 0.28, 0.1, -0.04, 0.04, 'barrier_arm', el, 'barrier_arm');
				faceBox(B, gf, -w / 2 + 0.14, 0.45, w - 0.28, 0.06, -0.03, 0.03, 'barrier_post', el);
				break;
			}
			case 'bins': {
				const n = p.grid?.[0] ?? 3;
				const bw = 0.62;
				for (let i = 0; i < n; i++) {
					const s = -((n - 1) * (bw + 0.08)) / 2 + i * (bw + 0.08) - bw / 2;
					faceBox(B, gf, s, 0, bw, 1.0, -0.36, 0.36, 'bin', el);
					faceBox(B, gf, s - 0.02, 1.0, bw + 0.04, 0.06, -0.4, 0.38, i % 2 ? 'bin_lid2' : 'bin_lid', el);
				}
				break;
			}
			case 'manhole':
				pushGeo(B, new THREE.CylinderGeometry(w / 2, w / 2, 0.03, 10), mat ?? 'metal_dark', el, add(c, [0, 0, 0.03]));
				break;
			case 'bollard':
				pushGeo(B, new THREE.CylinderGeometry(w / 2, w / 2, h, 8), mat ?? 'metal', el, add(c, [0, 0, h / 2]));
				break;
			case 'sign':
				faceBox(B, gf, -0.04, 0, 0.08, h, -0.04, 0.04, 'metal', el);
				faceBox(B, gf, -w / 2, h - 0.5, w, 0.5, -0.06, -0.03, mat ?? 'sign', el, 'metal');
				break;
			case 'pergola': {
				const n = Math.max(2, Math.round(w / 2.5) + 1);
				for (let i = 0; i < n; i++) {
					const s = -w / 2 + (i * (w - 0.15)) / (n - 1);
					faceBox(B, gf, s, 0, 0.15, h, dep - 0.15, dep, 'wood', el);
				}
				faceBox(B, gf, -w / 2, h - 0.2, w, 0.2, dep - 0.2, dep, 'wood', el);
				for (let i = 0; i < n; i++) {
					const s = -w / 2 + (i * (w - 0.12)) / (n - 1);
					faceBox(B, gf, s, h, 0.12, 0.15, 0, dep, 'wood', el);
				}
				break;
			}
			default:
				faceBox(B, gf, -w / 2, 0, w, h, -dep / 2, dep / 2, mat ?? matFor(p.kind), el);
		}
	}

	function buildWall(wl: WallEl) {
		const Fr = F(wl.frame);
		const el = elOf(wl, 'Mur', 'cloture');
		const t = wl.t ?? 0.3;
		const mat = wl.mat ?? 'stone';
		const pts = wl.pts.map(([u, v]) => fpt(Fr, u, v, 0));
		for (let i = 0; i + 1 < pts.length; i++) {
			const p = pts[i],
				q = pts[i + 1];
			const len = Math.hypot(...sub(q, p));
			const gf = groundFace(p, unit(sub(q, p)));
			// prolonger légèrement pour fermer les angles
			const ext = i + 2 < pts.length ? t / 2 : 0;
			faceBox(B, gf, 0, 0, len + ext, wl.h, -t / 2, t / 2, mat, el);
			if (wl.cap) faceBox(B, gf, -0.03, wl.h, len + ext + 0.06, 0.06, -t / 2 - 0.04, t / 2 + 0.04, 'concrete', el);
		}
	}

	function buildSurface(sf: SurfaceEl) {
		const Fr = F(sf.frame);
		const el = elOf(sf, 'Sol', 'sol');
		const z = sf.z ?? 0.02;
		const pts = sf.poly.map(([u, v]) => fpt(Fr, u, v, z));
		let contour = pts.map((p) => new THREE.Vector2(p[0], p[1]));
		if (THREE.ShapeUtils.isClockWise(contour)) contour = contour.reverse();
		const tris = THREE.ShapeUtils.triangulateShape(contour, []);
		const mat = sf.mat ?? 'asphalt';
		for (const [a, b, c] of tris) {
			const A = contour[a],
				Bv = contour[b],
				C = contour[c];
			B.tri(mat, el, [A.x, A.y, z], [Bv.x, Bv.y, z], [C.x, C.y, z], [A.x, A.y], [Bv.x, Bv.y], [C.x, C.y]);
		}
	}

	/** Espace privatif : sol opaque + parois translucides (matériaux « space_* », vue intérieure seulement). */
	function buildSpace(sp: SpaceEl) {
		const Fr = F(sp.frame);
		const el = elOf(sp, 'Espace privatif', 'prive');
		// une couleur par lot (appartements, garages) ; les zones de caves gardent leur couleur
		const lot = Array.isArray(sp.lot) ? sp.lot[0] : sp.lot;
		const kind = lot && ['appartement', 'appartement2', 'garage', undefined].includes(sp.color) ? `lot-${lot}` : (sp.color ?? 'space');
		const floorMat = `space_floor:${kind}`;
		const wallMat = `space_wall:${kind}`;
		const z0 = sp.z + 0.04;
		const pts = sp.poly.map(([u, v]) => fpt(Fr, u, v, z0));
		let contour = pts.map((p) => new THREE.Vector2(p[0], p[1]));
		if (THREE.ShapeUtils.isClockWise(contour)) contour = contour.reverse();
		for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(contour, [])) {
			const A = contour[a],
				Bv = contour[b],
				C = contour[c];
			B.tri(floorMat, el, [A.x, A.y, z0], [Bv.x, Bv.y, z0], [C.x, C.y, z0], [A.x, A.y], [Bv.x, Bv.y], [C.x, C.y]);
		}
		// parois (translucides)
		for (let i = 0; i < contour.length; i++) {
			const p = contour[i],
				q = contour[(i + 1) % contour.length];
			B.quad(wallMat, el, [p.x, p.y, z0], [q.x, q.y, z0], [q.x, q.y, sp.z + sp.h], [p.x, p.y, sp.z + sp.h]);
		}
	}

	function buildParking(pk: ParkingEl) {
		const Fr = F(pk.frame);
		const w = pk.w ?? 2.5,
			d = pk.d ?? 5;
		for (let i = 0; i < pk.n; i++) {
			const num = pk.nums?.[i] ?? `P${i + 1}`;
			const el = pk.decor ? -1 : reg(`${pk.id ?? 'parking'}-${num}`, `${pk.label ?? 'Place de stationnement'} ${num}`, pk.cat ?? 'parking', pk.note);
			const lot = pk.lots?.[i];
			if (el >= 0 && lot) elements[el].lots = [lot];
			const a = fpt(Fr, pk.at[0] + i * w, pk.at[1], 0.035),
				b = fpt(Fr, pk.at[0] + (i + 1) * w, pk.at[1], 0.035),
				c = fpt(Fr, pk.at[0] + (i + 1) * w, pk.at[1] + d, 0.035),
				dd = fpt(Fr, pk.at[0] + i * w, pk.at[1] + d, 0.035);
			B.quad(pk.mat ?? 'parking', el, a, b, c, dd);
			// numéro peint au sol (texture dédiée, toujours lisible)
			const cv = document.createElement('canvas');
			cv.width = 128;
			cv.height = 64;
			const g = cv.getContext('2d')!;
			g.fillStyle = 'rgba(255,255,255,0.92)';
			g.font = 'bold 44px system-ui, sans-serif';
			g.textAlign = 'center';
			g.textBaseline = 'middle';
			g.fillText(num, 64, 34);
			const tex = new THREE.CanvasTexture(cv);
			tex.colorSpace = THREE.SRGBColorSpace;
			const geo = new THREE.PlaneGeometry(Math.min(w * 0.8, 1.6), Math.min(w * 0.4, 0.8));
			const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }));
			const ctr = fpt(Fr, pk.at[0] + (i + 0.5) * w, pk.at[1] + d * 0.25, 0.05);
			mesh.position.set(ctr[0], ctr[1], ctr[2]);
			// texte lisible depuis l'allée (bas du texte côté v = 0)
			mesh.rotation.z = Math.atan2(Fr.U[1], Fr.U[0]);
			mesh.userData.el = el;
			mesh.renderOrder = 1;
			extras.push(mesh);
		}
	}

	function buildExtrude(ex: ExtrudeEl, mat: string, roofMat: string, el: number) {
		const Fr = F(ex.frame);
		let pts = ex.poly.map(([u, v]) => fpt(Fr, u, v, 0));
		const v2 = pts.map((p) => new THREE.Vector2(p[0], p[1]));
		if (THREE.ShapeUtils.isClockWise(v2)) {
			pts = pts.reverse();
			v2.reverse();
		}
		const z0 = ex.z ?? 0,
			z1 = z0 + ex.h;
		let acc = 0;
		for (let i = 0; i < pts.length; i++) {
			const p = pts[i],
				q = pts[(i + 1) % pts.length];
			const len = Math.hypot(...sub(q, p));
			B.quad(mat, el, [p[0], p[1], z0], [q[0], q[1], z0], [q[0], q[1], z1], [p[0], p[1], z1], [[acc, z0], [acc + len, z0], [acc + len, z1], [acc, z1]]);
			acc += len;
		}
		for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(v2, [])) {
			const A = v2[a],
				Bv = v2[b],
				C = v2[c];
			B.tri(roofMat, el, [A.x, A.y, z1], [Bv.x, Bv.y, z1], [C.x, C.y, z1], [A.x, A.y], [Bv.x, Bv.y], [C.x, C.y]);
		}
	}

	// ---------- maillages ----------
	const group = new THREE.Group();
	group.rotation.x = -Math.PI / 2; // repère site (z haut) → three (y haut)
	const materials = new Map<string, THREE.MeshStandardMaterial>();
	const meshes: { mesh: THREE.Mesh; ranges: number[]; mat: string }[] = [];
	for (const [mat, k] of B.buckets) {
		const geo = new THREE.BufferGeometry();
		geo.setAttribute('position', new THREE.Float32BufferAttribute(k.pos, 3));
		geo.setAttribute('normal', new THREE.Float32BufferAttribute(k.nor, 3));
		geo.setAttribute('uv', new THREE.Float32BufferAttribute(k.uv, 2));
		geo.computeBoundingSphere();
		const material = new THREE.MeshStandardMaterial({ roughness: 0.92, metalness: 0 });
		material.name = mat;
		materials.set(mat, material);
		const mesh = new THREE.Mesh(geo, material);
		mesh.castShadow = !mat.startsWith('space_') && !['glass_clear', 'parking', 'asphalt', 'grass', 'gravel', 'paving', 'interior', 'floor_tile', 'ghost', 'ghost_roof'].includes(baseMat(mat));
		mesh.receiveShadow = true;
		mesh.userData.maq = meshes.length;
		// espaces privatifs : visibles seulement en vue intérieure
		if (mat.startsWith('space_')) {
			mesh.visible = false;
			mesh.userData.interior = true;
		}
		meshes.push({ mesh, ranges: k.ranges, mat });
		group.add(mesh);
	}
	for (const x of extras) group.add(x);

	const lookup = (ranges: number[], face: number) => {
		// recherche dichotomique du dernier début ≤ face
		let lo = 0,
			hi = ranges.length / 2 - 1,
			ans = -1;
		while (lo <= hi) {
			const mid = (lo + hi) >> 1;
			if (ranges[mid * 2] <= face) {
				ans = ranges[mid * 2 + 1];
				lo = mid + 1;
			} else hi = mid - 1;
		}
		return ans;
	};

	const pick = (hit: THREE.Intersection): ElementInfo | null | undefined => {
		const o = hit.object;
		if (typeof o.userData.el === 'number') return o.userData.el >= 0 ? elements[o.userData.el] : undefined;
		const mi = o.userData.maq;
		if (typeof mi !== 'number' || hit.faceIndex == null) return null;
		const el = lookup(meshes[mi].ranges, hit.faceIndex);
		return el >= 0 ? elements[el] : meshes[mi].mat === 'glass_clear' ? undefined : null;
	};

	const segmentsOf = (idx: number) => {
		const segs: { mi: number; a: number; b: number }[] = [];
		meshes.forEach((m, mi) => {
			const r = m.ranges;
			const n = (m.mesh.geometry.getAttribute('position').count / 3) | 0;
			for (let i = 0; i < r.length; i += 2) if (r[i + 1] === idx) segs.push({ mi, a: r[i], b: i + 2 < r.length ? r[i + 2] : n });
		});
		return segs;
	};

	const geometryOf = (idx: number) => {
		const segs = segmentsOf(idx);
		if (!segs.length) return null;
		const pos: number[] = [];
		const nor: number[] = [];
		for (const s of segs) {
			const g = meshes[s.mi].mesh.geometry;
			const p = g.getAttribute('position').array as Float32Array;
			const n = g.getAttribute('normal').array as Float32Array;
			for (let i = s.a * 9; i < s.b * 9; i++) {
				pos.push(p[i]);
				nor.push(n[i]);
			}
		}
		const geo = new THREE.BufferGeometry();
		geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
		geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
		return geo;
	};

	const centerOf = (idx: number): V3 | null => {
		const g = geometryOf(idx);
		if (!g) {
			const x = extras.find((e) => e.userData.el === idx);
			return x ? [x.position.x, x.position.y, x.position.z] : null;
		}
		g.computeBoundingBox();
		const c = g.boundingBox!.getCenter(new THREE.Vector3());
		g.dispose();
		return [c.x, c.y, c.z];
	};

	return {
		group,
		materials,
		elements,
		byId,
		pickables: [...meshes.map((m) => m.mesh), ...extras],
		pick,
		geometryOf,
		centerOf,
		dispose: () => {
			for (const m of meshes) m.mesh.geometry.dispose();
			for (const x of extras) {
				const m = x as THREE.Mesh;
				m.geometry?.dispose();
				const mt = m.material as THREE.MeshBasicMaterial;
				mt.map?.dispose();
				mt.dispose();
			}
			for (const m of materials.values()) m.dispose();
		}
	};
}

function defaultSize(kind: string): V3 {
	switch (kind) {
		case 'interphone':
			return [0.2, 0.04, 0.34];
		case 'letterboxes':
			return [0.8, 0.35, 1.1];
		case 'lamp':
			return [0.24, 0.1, 0.24];
		case 'downpipe':
			return [0.1, 0.1, 11];
		case 'meter':
			return [0.5, 0.25, 0.7];
		case 'barrier':
			return [4, 0.2, 1.1];
		case 'bush':
			return [1.4, 1.2, 1.4];
		case 'tree':
			return [4, 4, 7];
		case 'conifer':
			return [5, 5, 9];
		case 'hedge':
			return [6, 0.8, 2.2];
		case 'planter':
			return [1.2, 0.6, 0.6];
		case 'sign':
			return [0.6, 0.05, 2.2];
		case 'manhole':
			return [0.7, 0.7, 0.03];
		case 'bollard':
			return [0.15, 0.15, 0.9];
		case 'canopy':
			return [2, 0.8, 0.15];
		case 'pergola':
			return [6, 2, 2.4];
		default:
			return [1, 1, 1];
	}
}

function matFor(kind: string): string {
	switch (kind) {
		case 'meter':
			return 'meter';
		case 'planter':
			return 'planter';
		default:
			return 'concrete';
	}
}
