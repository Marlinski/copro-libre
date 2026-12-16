/**
 * Habillages de la maquette : « Simple » (aplats de couleur), « Pixel » (textures basse
 * résolution façon jeu vidéo, générées ici) et « Photo » (extraits redressés des photos de
 * la copro, déclarés dans maquette.json → photos).
 */
import * as THREE from 'three';
import { FIT_MATS, parsePhotoMat, baseMat } from './build.ts';
import type { MaqTexture } from './types.ts';

/** mix (habillage de l'app) : photos calées sur les éléments photographiés, pixel art partout ailleurs. */
export type MaqStyle = 'mix' | 'simple' | 'pixel' | 'photo';

/** ordre d'affichage : le style « photos calées » d'abord (style par défaut) */
/** couleurs des espaces privatifs (`color` d'un élément « space ») */
export const SPACE_COLORS: Record<string, string> = {
	space: '#f1c983',
	appartement: '#f1c983',
	appartement2: '#9cc7e8',
	cave: '#c3b2dd',
	commun: '#d5ddd7',
	garage: '#c9c4bb',
	technique: '#b9c3c9'
};

/** Palette douce pour distinguer les lots voisins (une couleur par numéro de lot). */
const LOT_PALETTE = ['#f1c983', '#9cc7e8', '#b8dba6', '#f0a99a', '#c9b3e6', '#f5d98b', '#8fd1c6', '#e8b4cf', '#c8d98e', '#a7b8ec', '#f3bf98', '#9fd3a8'];
export const lotColor = (lot: string) => {
	const n = parseInt(lot, 10);
	const i = Number.isFinite(n) ? n : [...lot].reduce((a, c) => a + c.charCodeAt(0), 0);
	return LOT_PALETTE[i % LOT_PALETTE.length];
};

export const STYLE_LABEL: Record<MaqStyle, string> = { mix: 'Photos + pixel', photo: 'Photos', simple: 'Simple', pixel: 'Pixel' };

interface MatSpec {
	color: string;
	rough?: number;
	metal?: number;
	opacity?: number;
	emissive?: string;
	side?: THREE.Side;
}

/** Couleurs de base (style Simple) ; servent aussi de repli quand une texture manque. */
const BASE: Record<string, MatSpec> = {
	wall: { color: '#e9e1cf' },
	reveal: { color: '#ddd4c0' },
	roof: { color: '#5d6168', side: THREE.DoubleSide },
	roof_moss: { color: '#7d7a55', side: THREE.DoubleSide },
	roof_flat: { color: '#8b8f94' },
	fascia: { color: '#d9d2c3' },
	gutter: { color: '#c9c2b6', rough: 0.6 },
	frame: { color: '#f4f2ec', rough: 0.6 },
	trim: { color: '#b9b4aa', rough: 0.6 },
	glass: { color: '#5e7387', rough: 0.15, metal: 0.3 },
	glass_clear: { color: '#a9c3d4', rough: 0.1, opacity: 0.28 },
	glass_stair: { color: '#8f8a86', rough: 0.15, metal: 0.25, opacity: 0.5 },
	cork: { color: '#b88d5c', rough: 0.9 },
	shutter: { color: '#eeece6', rough: 0.7 },
	sill: { color: '#d6d0c4' },
	metal: { color: '#9aa0a6', rough: 0.45, metal: 0.5 },
	metal_dark: { color: '#4a4c4f', rough: 0.5, metal: 0.4 },
	door: { color: '#c7cdd2', rough: 0.5 },
	garage_white: { color: '#eef0f0', rough: 0.55 },
	garage_ribbed: { color: '#a3abb0', rough: 0.45, metal: 0.4 },
	interior: { color: '#f3e6da' },
	ceiling: { color: '#f7f1e8' },
	stair_tread: { color: '#a3613a', rough: 0.6 },
	rail: { color: '#eef0ee', rough: 0.5, side: THREE.DoubleSide },
	railing: { color: '#8f9396', rough: 0.45, metal: 0.4, side: THREE.DoubleSide },
	floor_tile: { color: '#e4e0d8' },
	interphone: { color: '#b6babd', rough: 0.4, metal: 0.5 },
	button: { color: '#5a5d61', rough: 0.4 },
	letterbox: { color: '#3a3836', rough: 0.5 },
	letterbox_frame: { color: '#d98a43' },
	lamp: { color: '#fbf6e8', emissive: '#4a4536' },
	concrete: { color: '#c9c5bd' },
	meter: { color: '#efefea' },
	planter: { color: '#a3392c' },
	foliage: { color: '#55733f' },
	conifer: { color: '#2f4a2c' },
	hedge: { color: '#3f5e33' },
	trunk: { color: '#5b4636' },
	barrier_post: { color: '#3c3c3c' },
	barrier_arm: { color: '#d33b2c' },
	bin: { color: '#2d2f31' },
	bin_lid: { color: '#e7c22a' },
	bin_lid2: { color: '#3d6fb4' },
	sign: { color: '#ffffff' },
	wood: { color: '#6e5440' },
	stone: { color: '#8f8574' },
	stone_dark: { color: '#6d6a64' },
	blue: { color: '#2f8fd8' },
	red: { color: '#b8322a' },
	metal_roof: { color: '#8e9296' },
	asphalt: { color: '#5b5d5f' },
	paving: { color: '#8c8a85' },
	grass: { color: '#6f8f4a' },
	gravel: { color: '#a49c8c' },
	parking: { color: '#5b5d5f' },
	ghost: { color: '#d8d4cc' },
	ghost_roof: { color: '#c6c1b8' }
};

// ---------- générateur « Pixel » ----------
function rng(seed: number) {
	let s = seed >>> 0 || 1;
	return () => {
		s ^= s << 13;
		s ^= s >>> 17;
		s ^= s << 5;
		return ((s >>> 0) % 10000) / 10000;
	};
}
const hash = (k: string) => [...k].reduce((a, c) => (a * 31 + c.charCodeAt(0)) | 0, 7);

interface PixelTex {
	/** taille du canevas en pixels */
	px: [number, number];
	/** surface couverte en mètres (matériaux répétés) */
	m?: [number, number];
	draw: (g: CanvasRenderingContext2D, r: () => number, w: number, h: number) => void;
}

const noise = (cols: string[], density = 1) => (g: CanvasRenderingContext2D, r: () => number, w: number, h: number) => {
	for (let y = 0; y < h; y++)
		for (let x = 0; x < w; x++) {
			const v = r();
			g.fillStyle = v < 0.55 / density ? cols[0] : v < 0.85 ? cols[1] : cols[2] ?? cols[1];
			g.fillRect(x, y, 1, 1);
		}
};

const PIXEL: Record<string, PixelTex> = {
	wall: { px: [16, 16], m: [2, 2], draw: noise(['#e6dcc6', '#ddd2ba', '#efe7d6']) },
	reveal: { px: [8, 8], m: [1, 1], draw: noise(['#d6ccb6', '#cbc0a8']) },
	roof: {
		px: [16, 16],
		m: [2, 2],
		draw: (g, r, w, h) => {
			for (let y = 0; y < h; y++)
				for (let x = 0; x < w; x++) {
					const row = y >> 2;
					const edge = y % 4 === 3 || (x + (row % 2) * 2) % 4 === 0;
					const moss = r() < 0.12;
					g.fillStyle = edge ? '#3f4247' : moss ? '#7f8a4d' : r() < 0.5 ? '#5b6067' : '#666b72';
					g.fillRect(x, y, 1, 1);
				}
		}
	},
	roof_moss: {
		px: [16, 16],
		m: [2, 2],
		draw: (g, r, w, h) => {
			for (let y = 0; y < h; y++)
				for (let x = 0; x < w; x++) {
					const edge = y % 4 === 3 || (x + ((y >> 2) % 2) * 2) % 4 === 0;
					g.fillStyle = edge ? '#4b4a3a' : r() < 0.45 ? '#8c8a55' : r() < 0.6 ? '#6c6e60' : '#a39f63';
					g.fillRect(x, y, 1, 1);
				}
		}
	},
	glass: {
		px: [8, 8],
		m: [1, 1],
		draw: (g, _r, w, h) => {
			for (let y = 0; y < h; y++)
				for (let x = 0; x < w; x++) {
					g.fillStyle = (x + y) % 7 === 0 ? '#9fb7c9' : y < h / 2 ? '#56708a' : '#465d73';
					g.fillRect(x, y, 1, 1);
				}
		}
	},
	glass_stair: {
		px: [8, 8],
		m: [1, 1],
		draw: (g, _r, w, h) => {
			for (let y = 0; y < h; y++)
				for (let x = 0; x < w; x++) {
					g.fillStyle = (x + y) % 6 === 0 ? '#d8c5bb' : '#9a8073';
					g.fillRect(x, y, 1, 1);
				}
		}
	},
	shutter: {
		px: [8, 8],
		m: [1, 0.5],
		draw: (g, _r, w, h) => {
			for (let y = 0; y < h; y++) {
				g.fillStyle = y % 2 ? '#d9d6cf' : '#f1efe9';
				g.fillRect(0, y, w, 1);
			}
		}
	},
	garage_white: {
		px: [24, 20],
		draw: (g, r, w, h) => {
			for (let x = 0; x < w; x++) {
				g.fillStyle = x % 2 ? '#e3e6e6' : '#f6f7f7';
				g.fillRect(x, 0, 1, h);
			}
			for (let i = 0; i < 18; i++) {
				g.fillStyle = '#c9cccc';
				g.fillRect(Math.floor(r() * w), h - 1 - Math.floor(r() * 3), 1, 1);
			}
			g.fillStyle = '#3a3a3a';
			g.fillRect(w / 2 - 1, Math.floor(h * 0.5), 2, 1);
		}
	},
	garage_ribbed: {
		px: [24, 20],
		draw: (g, r, w, h) => {
			for (let x = 0; x < w; x++)
				for (let y = 0; y < h; y++) {
					const rust = y > h * 0.55 && r() < 0.3;
					g.fillStyle = rust ? '#9c7a55' : x % 3 === 0 ? '#6e767c' : x % 3 === 1 ? '#aeb6bb' : '#c5ccd0';
					g.fillRect(x, y, 1, 1);
				}
			g.fillStyle = '#2b2b2b';
			g.fillRect(w / 2 - 1, Math.floor(h * 0.62), 2, 2);
		}
	},
	door: { px: [8, 16], draw: noise(['#c0c7cd', '#b3bbc2']) },
	interphone: {
		px: [8, 14],
		draw: (g, _r, w, h) => {
			g.fillStyle = '#b4b8bb';
			g.fillRect(0, 0, w, h);
			g.fillStyle = '#e8eaeb';
			for (let r = 0; r < 5; r++) {
				g.fillRect(1, 1 + r * 2, 2, 1);
				g.fillRect(5, 1 + r * 2, 2, 1);
			}
			g.fillStyle = '#55585b';
			g.fillRect(3, 11, 2, 2);
		}
	},
	letterbox: {
		// panneau entier (2 colonnes × 4 rangées) : chaque boîte en prend un morceau
		px: [16, 24],
		draw: (g, _r, w, h) => {
			for (let bx = 0; bx < w; bx += 8)
				for (let by = 0; by < h; by += 6) {
					g.fillStyle = '#3a3836';
					g.fillRect(bx, by, 8, 6);
					g.fillStyle = '#d8d2c4';
					g.fillRect(bx + 3, by + 3, 3, 1);
					g.fillStyle = '#1e1d1c';
					g.fillRect(bx + 1, by + 1, 6, 1);
				}
		}
	},
	letterbox_frame: { px: [8, 8], m: [0.5, 0.5], draw: noise(['#d88a43', '#c97d3a']) },
	concrete: { px: [8, 8], m: [1, 1], draw: noise(['#c9c5bd', '#bdb8af', '#d3cfc8']) },
	stone: {
		px: [16, 16],
		m: [2, 2],
		draw: (g, r, w, h) => {
			g.fillStyle = '#5f594f';
			g.fillRect(0, 0, w, h);
			const cols = ['#8f8574', '#a0947f', '#7d7566', '#9a8f7c', '#857b69'];
			for (let y = 0; y < h; y += 3) {
				let x = -Math.floor(r() * 3);
				while (x < w) {
					const len = 3 + Math.floor(r() * 4);
					g.fillStyle = cols[Math.floor(r() * cols.length)];
					g.fillRect(x, y, len - 1, 2);
					x += len;
				}
			}
		}
	},
	stone_dark: { px: [16, 16], m: [2, 2], draw: noise(['#6d6a64', '#5e5b56', '#7b776f']) },
	asphalt: { px: [16, 16], m: [2, 2], draw: noise(['#56585a', '#4c4e50', '#666869']) },
	paving: { px: [16, 16], m: [2, 2], draw: noise(['#8c8a85', '#7f7d78', '#99978f']) },
	gravel: { px: [16, 16], m: [2, 2], draw: noise(['#a49c8c', '#968e7f', '#b3ab9a']) },
	grass: { px: [16, 16], m: [2, 2], draw: noise(['#6f8f4a', '#5f7e3e', '#86a356']) },
	foliage: { px: [8, 8], m: [1, 1], draw: noise(['#55733f', '#46623a', '#6d8a4c']) },
	conifer: { px: [8, 8], m: [1, 1], draw: noise(['#2f4a2c', '#284027', '#3c5a37']) },
	hedge: { px: [8, 8], m: [1, 1], draw: noise(['#3f5e33', '#34512c', '#4e7040']) },
	blue: {
		px: [16, 16],
		m: [2, 2],
		draw: (g, _r, w, h) => {
			for (let x = 0; x < w; x++) {
				g.fillStyle = x % 4 === 0 ? '#2678ba' : '#2f8fd8';
				g.fillRect(x, 0, 1, h);
			}
		}
	},
	metal_roof: {
		px: [16, 16],
		m: [2, 2],
		draw: (g, r, w, h) => {
			for (let x = 0; x < w; x++)
				for (let y = 0; y < h; y++) {
					g.fillStyle = r() < 0.08 ? '#a1673d' : x % 4 === 0 ? '#7e8286' : '#9a9ea2';
					g.fillRect(x, y, 1, 1);
				}
		}
	},
	parking: {
		px: [20, 40],
		draw: (g, r, w, h) => {
			noise(['#56585a', '#4c4e50', '#666869'])(g, r, w, h);
			g.fillStyle = '#e9e6dc';
			g.fillRect(0, 0, 1, h);
			g.fillRect(w - 1, 0, 1, h);
		}
	},
	barrier_arm: {
		px: [16, 2],
		draw: (g, _r, w, h) => {
			for (let x = 0; x < w; x++) {
				g.fillStyle = (x >> 1) % 2 ? '#f2f2f2' : '#d33b2c';
				g.fillRect(x, 0, 1, h);
			}
		}
	},
	wood: { px: [8, 8], m: [1, 1], draw: noise(['#6e5440', '#5f4836']) },
	ghost: { px: [8, 8], m: [3, 3], draw: noise(['#d8d4cc', '#cfcac1']) },
	interior: { px: [8, 8], m: [1, 1], draw: noise(['#f3e6da', '#eadccf']) },
	floor_tile: {
		px: [8, 8],
		m: [0.6, 0.6],
		draw: (g, _r, w, h) => {
			g.fillStyle = '#e4e0d8';
			g.fillRect(0, 0, w, h);
			g.fillStyle = '#c9c4ba';
			g.fillRect(0, 0, w, 1);
			g.fillRect(0, 0, 1, h);
		}
	}
};

/** Gestion des matériaux : même instance pour tous les styles, seules leurs propriétés changent. */
export class MaqStyler {
	private pixelCache = new Map<string, THREE.Texture>();
	private photoCache = new Map<string, THREE.Texture>();
	constructor(
		private materials: Map<string, THREE.MeshStandardMaterial>,
		private photos: Record<string, MaqTexture> = {},
		private onLoad: () => void = () => {},
		private maxAniso = 4
	) {}

	private pixel(key: string): THREE.Texture | null {
		const spec = PIXEL[key];
		if (!spec) return null;
		let t = this.pixelCache.get(key);
		if (!t) {
			const cv = document.createElement('canvas');
			[cv.width, cv.height] = spec.px;
			const g = cv.getContext('2d')!;
			spec.draw(g, rng(hash(key)), spec.px[0], spec.px[1]);
			t = new THREE.CanvasTexture(cv);
			t.magFilter = THREE.NearestFilter;
			t.minFilter = THREE.NearestMipmapLinearFilter;
			t.colorSpace = THREE.SRGBColorSpace;
			this.setRepeat(t, key, spec.m);
			this.pixelCache.set(key, t);
		}
		return t;
	}

	/**
	 * Ombrage doux non périodique (style Photo) : bruit de valeur très basse fréquence, en niveaux de gris
	 * proches du blanc, répété tous les 37 m seulement → pas de motif visible, juste un aplat vivant.
	 */
	private soft(): THREE.Texture {
		if (this.softTex) return this.softTex;
		const N = 128;
		const cv = document.createElement('canvas');
		cv.width = cv.height = N;
		const g = cv.getContext('2d')!;
		const r = rng(7);
		const G = 9;
		const grid = Array.from({ length: G * G }, () => r());
		const at = (i: number, j: number) => grid[((j + G) % G) * G + ((i + G) % G)];
		const img = g.createImageData(N, N);
		for (let y = 0; y < N; y++)
			for (let x = 0; x < N; x++) {
				const fx = (x / N) * G,
					fy = (y / N) * G;
				const i = Math.floor(fx),
					j = Math.floor(fy);
				const tx = fx - i,
					ty = fy - j;
				const sx = tx * tx * (3 - 2 * tx),
					sy = ty * ty * (3 - 2 * ty);
				const v = (at(i, j) * (1 - sx) + at(i + 1, j) * sx) * (1 - sy) + (at(i, j + 1) * (1 - sx) + at(i + 1, j + 1) * sx) * sy;
				const c = Math.round(255 * (0.9 + 0.1 * v));
				const k = (y * N + x) * 4;
				img.data[k] = img.data[k + 1] = img.data[k + 2] = c;
				img.data[k + 3] = 255;
			}
		g.putImageData(img, 0, 0);
		const t = new THREE.CanvasTexture(cv);
		t.wrapS = t.wrapT = THREE.RepeatWrapping;
		t.repeat.set(1 / 37, 1 / 37);
		this.softTex = t;
		return t;
	}
	private softTex: THREE.Texture | null = null;

	/** Style Pixel appliqué à une photo plaquée : photo réduite (≈ 10 px/m) et postérisée, filtrage « nearest ». */
	private pixelPhoto(key: string): THREE.Texture | null {
		const p = this.photos[key];
		if (!p) return null;
		let t = this.pixelCache.get('@' + key);
		if (!t) {
			const cv = document.createElement('canvas');
			cv.width = cv.height = 4; // en attendant l'image : clair plutôt que noir
			cv.getContext('2d')!.fillStyle = '#e6ded0';
			cv.getContext('2d')!.fillRect(0, 0, 4, 4);
			const tex = new THREE.CanvasTexture(cv);
			tex.magFilter = THREE.NearestFilter;
			tex.minFilter = THREE.NearestFilter;
			tex.generateMipmaps = false;
			tex.colorSpace = THREE.SRGBColorSpace;
			tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
			const im = new Image();
			im.onload = () => {
				const [mw, mh] = p.size ?? [im.width / 100, im.height / 100];
				cv.width = Math.max(4, Math.round(mw * 10));
				cv.height = Math.max(4, Math.round(mh * 10));
				const g = cv.getContext('2d')!;
				g.imageSmoothingEnabled = true;
				g.drawImage(im, 0, 0, cv.width, cv.height);
				const d = g.getImageData(0, 0, cv.width, cv.height);
				for (let i = 0; i < d.data.length; i += 4)
					for (let c = 0; c < 3; c++) d.data[i + c] = Math.min(255, Math.round(d.data[i + c] / 20) * 20 + 6);
				g.putImageData(d, 0, 0);
				// la taille du canevas a changé : libérer la texture GPU pour qu'elle soit réallouée
				tex.dispose();
				tex.needsUpdate = true;
				this.onLoad();
			};
			im.src = `/api/site/model/${p.file}${p.v ? `?v=${p.v}` : ''}`;
			t = tex;
			this.pixelCache.set('@' + key, t);
		}
		return t;
	}

	/** fit : photo plaquée sur un élément (UV 0..1, pas de répétition) */
	private photo(key: string, fit = false): THREE.Texture | null {
		const p = this.photos[key];
		if (!p) return null;
		let t = this.photoCache.get(key);
		if (!t) {
			t = new THREE.TextureLoader().load(`/api/site/model/${p.file}${p.v ? `?v=${p.v}` : ''}`, () => this.onLoad());
			t.colorSpace = THREE.SRGBColorSpace;
			t.anisotropy = this.maxAniso;
			if (fit) t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
			else this.setRepeat(t, key, p.size);
			this.photoCache.set(key, t);
		}
		return t;
	}

	private setRepeat(t: THREE.Texture, key: string, m?: [number, number]) {
		if (FIT_MATS.has(key) || !m) {
			t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
			return;
		}
		t.wrapS = t.wrapT = THREE.RepeatWrapping;
		t.repeat.set(1 / m[0], 1 / m[1]);
	}

	apply(style: MaqStyle) {
		for (const [rawName, mat] of this.materials) {
			const name = baseMat(rawName);
			// espaces privatifs (vue intérieure) : aplat de couleur, parois translucides
			if (name.startsWith('space_')) {
				const kind = name.slice(name.indexOf(':') + 1);
				const wall = name.startsWith('space_wall');
				mat.map = null;
				mat.color.set(SPACE_COLORS[kind] ?? (kind.startsWith('lot-') ? lotColor(kind.slice(4)) : kind.startsWith('#') ? kind : SPACE_COLORS.space));
				mat.roughness = 0.9;
				mat.metalness = 0;
				mat.side = THREE.DoubleSide;
				mat.transparent = wall;
				mat.opacity = wall ? 0.3 : 1;
				mat.depthWrite = !wall;
				mat.emissive.set('#000000');
				mat.needsUpdate = true;
				continue;
			}
			// matériau « photo » d'un élément : @clé~repli
			const pm = parsePhotoMat(name);
			const key = pm ? pm.base : name;
			const spec = BASE[key] ?? { color: '#cccccc' };
			let map: THREE.Texture | null;
			let tint: string | undefined;
			if (style === 'mix') {
				// photo quand l'élément a été photographié (façades, portes, interphones…),
				// sinon pixel art (sol, ardoises, zinc, aplats) : rendu net et sans motif photo répété
				const ph = pm && this.photos[pm.key] ? this.photo(pm.key, true) : this.photo(key);
				map = ph ?? this.pixel(key);
				tint = ph ? (pm ? this.photos[pm.key]?.tint : this.photos[key]?.tint) : undefined;
			} else if (pm && this.photos[pm.key]) {
				map = style === 'photo' ? this.photo(pm.key, true) : style === 'pixel' ? this.pixelPhoto(pm.key) : null;
				tint = this.photos[pm.key]?.tint;
			} else if (style === 'photo') {
				// photo propre au matériau (non répétée : portes, interphone…) sinon aplat à ombrage doux
				map = this.photo(key) ?? (FIT_MATS.has(key) ? null : this.soft());
				tint = this.photos[key]?.tint;
				if (map === this.softTex) tint = spec.color;
			} else map = style === 'pixel' ? this.pixel(key) : null;
			mat.map = map;
			// avec une texture, la couleur de base devient neutre (la texture porte la teinte)
			mat.color.set(map ? tint || '#ffffff' : spec.color);
			mat.roughness = spec.rough ?? 0.92;
			mat.metalness = style === 'pixel' || style === 'mix' ? 0 : (spec.metal ?? 0);
			mat.flatShading = true;
			mat.side = spec.side ?? THREE.FrontSide;
			// opacité : celle de la photo plaquée (porte vitrée…) si précisée, sinon celle du matériau
			const op = pm && map && this.photos[pm.key]?.opacity !== undefined ? this.photos[pm.key].opacity : spec.opacity;
			mat.transparent = op !== undefined;
			mat.opacity = op ?? 1;
			mat.depthWrite = op === undefined;
			mat.emissive.set(spec.emissive ?? '#000000');
			mat.needsUpdate = true;
		}
	}

	/** Pour le style Photo : les clés sans photo gardent leur couleur ; liste des clés couvertes. */
	photoKeys() {
		return Object.keys(this.photos);
	}

	dispose() {
		for (const t of this.pixelCache.values()) t.dispose();
		for (const t of this.photoCache.values()) t.dispose();
		this.softTex?.dispose();
	}
}

