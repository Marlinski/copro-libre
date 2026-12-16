/**
 * Format de description d'une « maquette » 3D de copropriété (fichier JSON servi par
 * `/api/site/model/<fichier>.json`, propre à chaque instance, jamais versionné).
 *
 * Repère : celui de `site.json` (mètres, x = est, y = nord, z = haut, origine = point adresse).
 * Pour écrire plus simplement, on déclare des repères locaux (`frames`) : un point d'origine
 * et la direction de l'axe u (degrés, sens trigonométrique depuis l'est) ; v = u tourné de +90°.
 * Tous les éléments positionnés (`at`, `poly`, `pts`) sont exprimés dans le repère `frame`
 * de l'élément (ou dans le repère du site s'il n'y en a pas).
 *
 * Chaque élément porte un `id` stable, un libellé français (`label`) et une catégorie (`cat`) :
 * c'est ce qui s'affiche quand on clique dessus et ce qui accompagne un signalement.
 * Documentation complète : docs/maquette.md
 */

export type V2 = [number, number];
export type V3 = [number, number, number];

export interface MaqFrame {
	origin: V2;
	/** direction de l'axe u, en degrés (0 = est, 90 = nord) */
	angle: number;
}

/** Côté d'un volume vu de l'extérieur. Avant = côté v minimal ; s croît vers la droite de l'observateur. */
export type FaceName = 'front' | 'back' | 'left' | 'right';

export type Category =
	| 'facade'
	| 'toiture'
	| 'fenetre'
	| 'porte'
	| 'garage'
	| 'parking'
	| 'interphone'
	| 'boites'
	| 'eclairage'
	| 'gouttiere'
	| 'cloture'
	| 'portail'
	| 'sol'
	| 'vegetation'
	| 'reseaux'
	| 'dechets'
	| 'local'
	| 'voisin'
	| 'prive'
	| 'divers';

export interface BaseEl {
	id?: string;
	label?: string;
	cat?: Category;
	/** remarque affichée sous le libellé (ex. « position approximative ») */
	note?: string;
	frame?: string;
	/** matériau principal (clé de style : wall, roof, glass, garage_white…) */
	mat?: string;
	/** élément non cliquable (décor) */
	decor?: boolean;
	/**
	 * Photo plaquée (style Photo) : clé dans `photos`. L'image, redressée et recadrée exactement sur la face
	 * principale de l'élément (panneau d'une porte, plaque d'interphone…), est étirée sur cette face (UV 0..1).
	 */
	photo?: string;
	/**
	 * Lot(s) de l'état descriptif de division rattachés à l'élément (numéros, ex. « 12 » ou ["33", "34"]
	 * pour deux lots réunis). La carte de l'élément affiche alors le lot et ses occupants (selon les droits).
	 */
	lot?: string | string[];
	/**
	 * Répétition : n copies décalées de (du, dv) dans le repère, ou de ds le long d'une façade.
	 * `{n}` dans id/label est remplacé par le numéro (start, start+1…), sinon il est ajouté à la fin.
	 */
	repeat?: { n: number; du?: number; dv?: number; ds?: number; start?: number; labels?: string[]; mats?: string[] };
}

export interface Roof {
	type: 'gable' | 'shed' | 'flat';
	/** hauteur du faîtage (gable) ou du côté haut (shed) */
	ridge?: number;
	/** gable : faîtage parallèle à u (défaut) ou à v */
	axis?: 'u' | 'v';
	/** shed : côté haut */
	high?: 'front' | 'back';
	/** débord de toit (m) */
	overhang?: number;
	mat?: string;
	/** gouttières le long des égouts (éléments cliquables) */
	gutters?: boolean;
	label?: string;
}

/** Volume bâti parallélépipédique avec toit : bâtiment, garage, pignon, lucarne, cage d'escalier… */
export interface VolumeEl extends BaseEl {
	type: 'volume';
	/** coin avant gauche (u, v) dans le repère */
	at: V2;
	/** [longueur selon u, profondeur selon v] */
	size: V2;
	/** altitude de la base (défaut 0) */
	z?: number;
	/** hauteur des murs (égout) au-dessus du sol */
	eave: number;
	roof?: Roof;
	/** faces non dessinées (accolées à un autre volume) */
	hide?: FaceName[];
	/** libellés par façade */
	faces?: Partial<Record<FaceName, string>>;
	/**
	 * Photo par façade (clé dans `photos`), recadrée sur le rectangle englobant de la face (largeur × hauteur
	 * au faîtage). Les ouvertures de la façade sans photo propre en reprennent la partie qui les concerne.
	 */
	facePhotos?: Partial<Record<FaceName, string>>;
}

/** hole = simple baie (passage sans menuiserie, ex. entre deux pièces) */
export type OpeningKind = 'window' | 'french' | 'door' | 'garage' | 'glazing' | 'panel' | 'hole';

/** Ouverture percée dans une façade d'un volume (`on` = id du volume). */
export interface OpeningEl extends BaseEl {
	type: 'opening';
	on: string;
	face: FaceName;
	/** centre horizontal, depuis la gauche de la façade vue de l'extérieur */
	s: number;
	/** bas de l'ouverture (allège) depuis le sol */
	z: number;
	w: number;
	h: number;
	kind: OpeningKind;
	/** remplissage : garage_white | garage_ribbed (garages), solid (porte pleine), clear (porte vitrée transparente : on voit la pièce derrière)… */
	style?: string;
	/** fraction fermée par le volet roulant (0..1) */
	shut?: number;
	/** ouverture en ogive : hauteur de la pointe au-dessus de z + h */
	peak?: number;
	/** profondeur du tableau (m) */
	depth?: number;
	/** traverses horizontales (hauteurs relatives au bas de l'ouverture) */
	bars?: number[];
	/** porte : hall visible derrière la porte vitrée [largeur, profondeur, hauteur] */
	hall?: V3;
}

/** Grille d'ouvertures identiques : une par (s, z). */
export interface OpeningGridEl extends Omit<OpeningEl, 'type' | 's' | 'z'> {
	type: 'openings';
	s: number[];
	z: number[];
	/** nom des niveaux, parallèle à z (« RDC », « 1er étage »…) */
	levels?: string[];
	/** couples [is, iz] à ne pas percer */
	skip?: [number, number][];
	/** volets : fraction fermée, par ouverture (dans l'ordre z puis s) ou valeur unique */
	shuts?: number[];
}

export type PropKind =
	| 'interphone'
	| 'letterboxes'
	| 'lamp'
	| 'downpipe'
	| 'meter'
	| 'barrier'
	| 'bins'
	| 'bush'
	| 'tree'
	| 'conifer'
	| 'hedge'
	| 'planter'
	| 'sign'
	| 'manhole'
	| 'bollard'
	| 'box'
	| 'canopy'
	| 'pergola'
	/** balcon en saillie sur une façade : `z` = niveau du sol du balcon, size = [largeur, profondeur, hauteur du garde-corps] */
	| 'balcony'
	/** fenêtre de toit : `at` + `z` (centre), `rot` = direction de la pente descendante, `tilt` = pente en degrés */
	| 'roofwindow';

/**
 * Objet : posé au sol (`at`, `rot` en degrés dans le repère) ou fixé sur une façade
 * (`on` + `face` + `s` + `z`, `off` = saillie, négative = à l'intérieur).
 */
export interface PropEl extends BaseEl {
	type: 'prop';
	kind: PropKind;
	at?: V2;
	rot?: number;
	on?: string;
	face?: FaceName;
	s?: number;
	z?: number;
	off?: number;
	/** dimensions [largeur, profondeur, hauteur] */
	size?: V3;
	/** interphone : [colonnes, rangées] de boutons ; boîtes aux lettres : [colonnes, rangées] ; poubelles : [nombre] */
	grid?: number[];
	color?: string;
	/** fenêtre de toit : pente du toit en degrés */
	tilt?: number;
}

/**
 * Pièce intérieure (hall, cage d'escalier, caves…) : boîte vue de l'intérieur.
 * Ses murs sont des faces (front, right, back, left, nommées comme pour un volume) sur lesquelles on peut
 * poser des ouvertures (`on` = id de la pièce) et des objets (boîtes aux lettres, tableau…).
 * Le sol est un élément « sol » distinct : on peut s'y promener.
 */
export interface RoomEl extends BaseEl {
	type: 'room';
	/** coin [u, v] (u, v minimaux) dans le repère */
	at: V2;
	/** [largeur selon u, profondeur selon v] */
	size: V2;
	/** niveau du sol */
	z?: number;
	/** hauteur sous plafond */
	h: number;
	/** matériau du sol (floor_tile par défaut) */
	floor?: string;
	/** murs à ne pas dessiner */
	hide?: FaceName[];
	/** pas de plafond (cage d'escalier ouverte jusqu'au toit…) */
	open?: boolean;
	faces?: Partial<Record<FaceName, string>>;
}

/**
 * Escalier à deux volées par étage (volée aller, palier intermédiaire, volée retour), rampes comprises.
 * Un élément cliquable par étage : « {label} · RDC → 1er étage »…
 */
export interface StairsEl extends BaseEl {
	type: 'stairs';
	/** coin [u, v] (u, v minimaux) de la trémie */
	at: V2;
	/** [largeur selon u (les deux volées côte à côte), longueur selon v] */
	size: V2;
	/** niveaux des paliers d'étage, du bas vers le haut (ex. [0, 2.95, 5.65, 8.35, 11.05]) */
	floors: number[];
	/** noms des niveaux, parallèle à floors */
	levels?: string[];
	/** sens de montée de la première volée : vers les v décroissants (« v- ») ou croissants (« v+ ») */
	up?: 'v-' | 'v+';
	/** moitié de la trémie occupée par la première volée : u faibles (« low ») ou forts (« high ») */
	first?: 'low' | 'high';
	/** profondeur du palier intermédiaire et du palier d'étage */
	landing?: [number, number];
}

export type MaqEl = VolumeEl | OpeningEl | OpeningGridEl | PropEl | WallEl | SurfaceEl | ParkingEl | GaragesEl | ExtrudeEl | RoomEl | StairsEl | SpaceEl;

/** Mur ou clôture le long d'une polyligne. */
export interface WallEl extends BaseEl {
	type: 'wall';
	pts: V2[];
	h: number;
	/** épaisseur */
	t?: number;
	/** chaperon (couvertine) */
	cap?: boolean;
}

/** Surface au sol (cour, allée, pelouse…). */
export interface SurfaceEl extends BaseEl {
	type: 'surface';
	poly: V2[];
	z?: number;
}

/** Rangée de places de stationnement, chacune cliquable. */
export interface ParkingEl extends BaseEl {
	type: 'parking';
	/** coin avant gauche de la première place */
	at: V2;
	/** nombre de places, largeur, longueur */
	n: number;
	w?: number;
	d?: number;
	/** numéros affichés au sol (sinon « P1 », « P2 »…) */
	nums?: string[];
	/** numéro de lot de chaque place (même ordre) */
	lots?: (string | null)[];
}

/**
 * Espace privatif (appartement, cave, local…) : prisme sur un polygone, montré seulement en vue
 * intérieure (coupe par niveau). Porte en général `lot`.
 */
export interface SpaceEl extends BaseEl {
	type: 'space';
	poly: V2[];
	/** niveau du sol */
	z: number;
	/** hauteur */
	h: number;
	/** teinte (sinon selon la catégorie / le type de lot) */
	color?: string;
}

/** Niveau proposé dans la vue intérieure : la maquette est coupée à `z + cut` (défaut 1,6 m). */
export interface MaqLevel {
	label: string;
	z: number;
	cut?: number;
}

/** Rangée de garages : un volume + n portes de garage cliquables. */
export interface GaragesEl extends BaseEl {
	type: 'garages';
	at: V2;
	size: V2;
	n: number;
	eave: number;
	roof?: Roof;
	door?: { w: number; h: number };
	/** style de chaque porte (garage_white, garage_ribbed…) */
	styles?: string[];
	/** photo plaquée sur chaque porte (clé dans `photos`, null = pas de photo), même ordre que les portes */
	doorPhotos?: (string | null)[];
	/** numéros des garages (sinon 1..n) */
	nums?: string[];
	/** numéro de lot de chaque porte (même ordre) */
	lots?: (string | null)[];
	hide?: FaceName[];
	faces?: Partial<Record<FaceName, string>>;
}

/** Prisme vertical sur un polygone (bâtiment voisin, local…). */
export interface ExtrudeEl extends BaseEl {
	type: 'extrude';
	poly: V2[];
	h: number;
	z?: number;
	roofMat?: string;
}


export interface MaqTexture {
	/** fichier image dans data/site/ (servi par /api/site/model/<file>) */
	file: string;
	/** taille couverte par l'image en mètres [largeur, hauteur] (matériaux répétés) */
	size?: V2;
	/** teinte multipliée à la photo (ex. assombrir une ardoise trop claire) */
	tint?: string;
	/** opacité (ex. 0.7 pour une porte vitrée : on devine le hall derrière) */
	opacity?: number;
	/** provenance (photo ou image de vidéo + quadrilatère), pour pouvoir la remplacer plus tard */
	source?: string;
	/** empreinte du fichier (contourne le cache du navigateur quand l'image change) */
	v?: string;
}

export interface Maquette {
	version: 1;
	name?: string;
	source?: string;
	frames?: Record<string, MaqFrame>;
	/** bâtiments de site.json à montrer en contexte (gris) ; ceux de la copro sont remplacés par la maquette */
	context?: {
		site?: boolean;
		/** bâtiments à ne pas montrer (remplacés par un élément de la maquette) */
		exclude?: string[];
		/** hauteur corrigée par bâtiment (ex. percentile 60 du LiDAR dans l'emprise) */
		heights?: Record<string, number>;
	};
	/** caméra de départ (eye, target en [x, y, z]) ; walk = départ de la promenade : [x, y] du piéton et [x, y] du point regardé */
	view?: { eye?: V3; target?: V3; walk?: [V2, V2] };
	/** textures photo par clé de matériau (style « Photo ») */
	photos?: Record<string, MaqTexture>;
	/** niveaux de la vue intérieure (du bas vers le haut) ; absent = pas de vue intérieure */
	levels?: MaqLevel[];
	elements: MaqEl[];
}
