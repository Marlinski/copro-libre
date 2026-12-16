# Maquette 3D détaillée (« Maquette »)

En plus des modes **Photo** (photo aérienne drapée) et **Épuré** de la vue 3D, la page d'accueil propose
un mode **Maquette** : une modélisation « classique » de la résidence, décrite à la main dans un fichier
JSON, où chaque élément qu'on peut avoir à réparer (porte de hall, interphone, boîtes aux lettres,
porte de garage, place de parking, descente d'eau pluviale, barrière…) est un objet distinct, nommé
et cliquable. Cliquer un élément affiche son nom ; « Signaler un problème ici » ouvre un nouveau sujet
avec le point 3D (`pin_x/y/z`) et le lieu (`?lieu=…`) pré-remplis.

Trois habillages au choix :

| Style    | Rendu |
|----------|-------|
| Photos (défaut) | photos réelles redressées et plaquées sur les éléments qui en ont une (façades, portes de garage, portes de hall, interphone, boîtes aux lettres…), aplats à ombrage doux non répétitif ailleurs |
| Simple   | aplats de couleur |
| Pixel    | rendu « jeu vidéo » : textures basse résolution, filtrage au plus proche ; les photos plaquées sont pixellisées |

Le code est générique ; la description de **votre** copropriété vit dans le dossier de données
(`<STORAGE_DIR>/site/`, non versionné), à côté de `site.json`.

## Fichiers

| Fichier | Rôle |
|---------|------|
| `site/site.json` → `"maquette": "maquette.json"` | active le mode Maquette |
| `site/maquette.json` | description de la maquette (format ci-dessous) |
| `site/maq-*.jpg` | photos redressées (style Photos) |
| `frontend/src/lib/maquette/types.ts` | **référence du format** (types commentés) |
| `frontend/src/lib/maquette/build.ts` | description → maillages three.js (fusionnés par matériau) |
| `frontend/src/lib/maquette/styles.ts` | les trois habillages |
| `frontend/src/lib/components/Maquette3D.svelte` | visionneuse (orbite, promenade, sélection) |
| `scripts/maquette-textures.py` | extrait et redresse les photos, met à jour `maquette.json` → `photos` |

Le backend sert ces fichiers par `/api/site/model/<fichier>` (extensions autorisées : glb, ply, spz,
splat, ksplat, json, jpg, jpeg, png, webp ; nom de fichier simple, sans chemin).

## Repères

Tout est en mètres dans le repère du site (`site.json`) : x = est, y = nord, z = haut, origine = point
adresse. Pour décrire un bâtiment plus commodément, on déclare des **repères locaux** :

```json
"frames": { "bat": { "origin": [15.97, 4.24], "angle": 211.5 } }
```

`angle` est l'orientation de l'axe u (degrés, sens trigonométrique depuis l'est) ; v est u tourné de
+90° (à gauche quand on regarde le long de u). Un élément avec `"frame": "bat"` donne ses
coordonnées en (u, v).

## Éléments

Chaque élément a un `type` et, en commun : `id` (unique, sert d'identifiant stable), `label` (affiché),
`cat` (catégorie : facade, toiture, fenetre, porte, garage, parking, interphone, boites, eclairage,
gouttiere, cloture, portail, sol, vegetation, reseaux, dechets, local, prive, voisin, divers), `note` (remarque
affichée, ex. « position à vérifier »), `frame`, `mat` (matériau), `decor` (non cliquable), `photo`
(photo plaquée, voir plus bas), `lot` (numéro(s) de lot de l'EDD, voir « Lots ») et `repeat` (copies
décalées, `{n}` dans id/label = numéro).

| type | usage |
|------|-------|
| `volume` | bâtiment ou corps de bâtiment : `at` (coin), `size` [long. u, prof. v], `eave` (égout), `roof` (gable / shed / flat, faîtage, débords, gouttières), `hide`, `faces` (libellés), `facePhotos` |
| `opening` | ouverture dans une face d'un volume ou d'une pièce : `on`, `face` (front, right, back, left), `s` (centre depuis la gauche vue de l'extérieur), `z` (allège), `w`, `h`, `kind` (window, french, door, garage, glazing, panel, hole), `style`, `shut` (volet), `peak` (ogive), `bars`, `depth` |
| `openings` | grille d'ouvertures identiques : `s[]` × `z[]`, `levels`, `skip`, `shuts` (ordre : z puis s) |
| `prop` | objet : interphone, letterboxes, lamp, downpipe, meter, barrier, bins, bush, tree, hedge, planter, sign, manhole, bollard, box, canopy, pergola, balcony, roofwindow. Posé au sol (`at`, `rot`) ou sur une face (`on`, `face`, `s`, `z`, `off`) ; `size` [l, p, h] ; `grid` (boutons, boîtes) |
| `room` | pièce intérieure vue de dedans (hall, cage d'escalier, caves) : `at`, `size`, `h`, `open` (sans plafond) ; ses murs acceptent ouvertures et objets ; son sol est un élément « sol » |
| `stairs` | escalier à deux volées par étage, un élément par étage : `at`, `size`, `floors`, `levels`, `up`, `first`, `landing` |
| `garages` | rangée de garages : un volume + `n` portes numérotées (`nums`, `styles`, `doorPhotos`, `lots`) |
| `parking` | rangée de places numérotées (`n`, `w`, `d`, `nums`, `lots`) |
| `wall` | mur / clôture le long d'une polyligne (`pts`, `h`, `t`, `cap`) |
| `surface` | sol (cour, allée, pelouse) : polygone `poly` |
| `extrude` | prisme sur un polygone (voisin, local) |
| `space` | espace privatif (appartement, cave, garage…) : prisme `poly`, `z`, `h`, `color` (appartement, appartement2, cave, garage, commun ou #rrggbb), en général avec `lot` ; visible seulement en vue intérieure |

`context: { site: true, exclude: [...], heights: { id: h } }` affiche en gris les bâtiments voisins de
`site.json` (`exclude` : remplacés par un élément de la maquette ; `heights` : hauteur corrigée) ;
`view: { eye, target, walk }` fixe la caméra de départ et le point de départ de la promenade.

## Vue intérieure (coupe par niveau)

`levels: [{ "label": "RDC", "z": 0 }, { "label": "1er", "z": 2.95 }, …]` ajoute un sélecteur de niveau
(Extérieur, RDC, 1er…). Choisir un niveau coupe toute la maquette à `z + cut` (1,6 m par défaut), montre
les espaces privatifs (`space`) et place la promenade à hauteur d'yeux sur ce niveau. Les murs coupés
restent cliquables en dessous du plan de coupe (signalement avec point 3D et lieu, comme dehors).

## Lots et occupants

Les lots de l'état descriptif de division (EDD) sont importés depuis `<STORAGE_DIR>/site/lots.json`
(non versionné), puis chacun peut être rattaché à des membres (propriétaire, locataire, résident) sur la
page **Lots** (conseil syndical et admins).

```json
[
  { "number": "12", "kind": "appartement", "building": "A", "stair": "1", "floor": "1er",
    "label": "Appartement T3 A", "tantiemes": 569 },
  { "number": "47", "kind": "parking", "building": "Cour", "floor": "RDC", "label": "Parking n° 1", "tantiemes": 15,
    "note": "remarque facultative" }
]
```

- `kind` : appartement, cave, garage, parking, autre. Import : bouton « Importer / mettre à jour » de la
  page Lots (admin) ou `POST /api/lots/import`. Les lots sont mis à jour par numéro ; les rattachements
  sont conservés.
- Dans la maquette, un élément portant `lot` affiche dans sa carte le lot et ses occupants.
- **Vie privée** (appliquée par le serveur, `visible_occupants` dans `backend/src/routes/lots.rs`) : le
  conseil syndical et les admins voient tous les occupants ; un membre voit les occupants des lots
  auxquels il est lui-même rattaché, et seulement « occupé » pour les autres lots.
- API : `GET /api/lots`, `POST /api/lots/import` (admin), `POST /api/lots/{id}/occupants`
  `{ user_id, relation, since? }` et `DELETE /api/lots/{id}/occupants/{user_id}/{relation}` (conseil).

## Bâtiments voisins

Les placer d'après les données publiques, pas à l'œil : emprises BD TOPO (`site.json` → `buildings`),
parcelles cadastrales (API Carto IGN), contrôle sur le LiDAR HD (MNH) et la photo aérienne. Quand
l'emprise BD TOPO est fausse (bâtiment collé à tort, décalé), la remplacer par un `extrude` relevé sur le
LiDAR et l'exclure du contexte (`context.exclude`). Hauteur : percentile 60 du MNH dans l'emprise.

## Photos plaquées (style Photos)

`maquette.json` → `photos` associe une clé à une image :

```json
"photos": {
  "garage-3":    { "file": "maq-garage-3.jpg", "size": [2.2, 2.1], "source": "Photo 031, porte de droite", "v": "1a2b3c4d5e" },
  "facade-cour": { "file": "maq-facade-cour.jpg", "size": [30.85, 11.5], "source": "Photo drone du diagnostic, p. 102" }
}
```

- **Photo d'élément** : `"photo": "<clé>"` sur une ouverture (porte, fenêtre, vitrage), un interphone,
  des boîtes aux lettres, un coffret… L'image doit être recadrée exactement sur la face de l'élément ;
  elle est étirée dessus (pas de répétition).
- **Photo de façade** : `"facePhotos": { "front": "<clé>" }` sur un volume. L'image couvre le rectangle
  englobant de la face (de 0 à la hauteur du faîtage pour un pignon). Les fenêtres et portes de cette
  face sans photo propre affichent la partie correspondante de la photo, au fond du tableau.
- **Garages** : `"doorPhotos": ["garage-5", null, …]` (dans l'ordre des portes).
- **Photo de matériau** (clé = nom d'un matériau, ex. `garage_white`) : repli pour tous les éléments de
  ce matériau sans photo propre. À réserver aux pièces entières (portes) : une texture répétée sur un
  mur, un toit ou un sol se voit tout de suite et fait « papier peint ».
- `source` dit d'où vient l'image : on peut la remplacer plus tard par une meilleure prise de vue.
- `v` (empreinte, écrite par le script) force le navigateur à recharger une image modifiée.

### Produire les photos

1. Choisir la meilleure prise de vue (photo, image de vidéo, photo d'un diagnostic…), la plus frontale
   possible.
2. Relever les quatre coins de la face dans l'image (haut-gauche, haut-droit, bas-droit, bas-gauche,
   en pixels, image redressée selon l'EXIF).
3. Les déclarer dans un fichier de description (non versionné, ex. `data/site/maquette-photos.json`) ;
   voir l'en-tête de `scripts/maquette-textures.py` pour le format (`px`, `metres`, `source`, et en
   option `match` pour caler la couleur de l'enduit, `gain`, `tint`, `flatten`).
4. Lancer :

```bash
uv run --with pillow --with numpy scripts/maquette-textures.py data/site/maquette-photos.json
```

Le script redresse chaque extrait (homographie), écrit `data/site/maq-<clé>.jpg` et met à jour
`maquette.json` → `photos` (`"replace": true` dans la description pour repartir de zéro).

## Modifier la description

1. Éditer `data/site/maquette.json`, ou mieux le script qui le génère, si vous en utilisez un
   (pratique pour les répétitions et les cotes calculées).
2. Copier les fichiers dans le volume de l'application, puis recharger la page (le JSON n'est pas mis
   en cache) :

```bash
P=$(kubectl -n copro-libre get pods -o name | grep app- | head -1)
kubectl -n copro-libre cp data/site/maquette.json ${P#pod/}:/data/site/maquette.json
for f in data/site/maq-*.jpg; do kubectl -n copro-libre cp $f ${P#pod/}:/data/site/$(basename $f); done
```

Conseils :

- Mesurer plutôt que deviner : longueurs et hauteurs avec le LiDAR (`site.json` → `roof`, ou les
  grilles de hauteur), positions des ouvertures sur une photo frontale calibrée (une vue de drone face
  à la façade est idéale).
- Garder des `id` stables : ils identifient l'élément dans les signalements.
- Marquer ce qui est supposé ou non vérifié avec `note` (« à vérifier »).
- Ne pas inventer ce qu'on n'a pas vu : une `room` sans détail suffit pour une zone (caves…) en
  attendant un plan.
