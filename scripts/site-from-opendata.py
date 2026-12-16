#!/usr/bin/env -S uv run --script
# /// script
# requires-python = ">=3.10"
# dependencies = ["numpy", "shapely>=2"]
# ///
"""Génère la maquette d'une copropriété à partir des données ouvertes françaises.

Sources (sans clé d'API) :
  - Base adresse nationale (géocodage)       https://adresse.data.gouv.fr
  - Cadastre Etalab via API Carto IGN         https://apicarto.ign.fr
  - IGN BD TOPO (bâtiments, hauteurs)          https://data.geopf.fr/wfs
  - IGN orthophotographies (photo aérienne)   https://data.geopf.fr/wms-r
  - IGN LiDAR HD, modèle numérique de hauteur  https://data.geopf.fr/wms-r (hauteurs réelles, forme du toit)

Sortie : <out>/site.json (géométries en mètres locaux autour du bâtiment) et <out>/ortho.jpg.

Usage :
  scripts/site-from-opendata.py --address "1 rue Exemple, 44000 Nantes" \
      --copro CH0711 [--asa CH0712] [--passage CH0013] [--building BATIMENT...] --out data/site

Les parcelles s'écrivent <section><numéro> (ex. CH0711). Sans --building, le bâtiment BD TOPO
le plus grand de la parcelle de la copro est retenu.
"""
from __future__ import annotations

import argparse
import json
import math
import struct
import sys
import urllib.parse
import urllib.request
from pathlib import Path

UA = {"User-Agent": "copro-libre/0.1 (open data site generator)"}
RADIUS = 60  # mètres de voisinage conservés autour du bâtiment


def get(url: str) -> bytes:
    with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=60) as r:
        return r.read()


def get_json(url: str):
    return json.loads(get(url))


def rings(g):
    return [p[0] for p in g["coordinates"]] if g["type"] == "MultiPolygon" else [g["coordinates"][0]]


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--address", required=True)
    ap.add_argument("--copro", required=True, action="append", help="parcelle(s) de la copro, ex. CH0711")
    ap.add_argument("--asa", action="append", default=[], help="parcelle(s) d'une ASA / voirie partagée")
    ap.add_argument("--passage", action="append", default=[], help="parcelle(s) grevées d'un droit de passage")
    ap.add_argument("--building", action="append", default=[], help="identifiant(s) BD TOPO du/des bâtiment(s)")
    ap.add_argument("--out", default="data/site")
    a = ap.parse_args()
    out = Path(a.out)
    out.mkdir(parents=True, exist_ok=True)

    ban = get_json("https://api-adresse.data.gouv.fr/search/?limit=1&q=" + urllib.parse.quote(a.address))
    f0 = ban["features"][0]
    lon_a, lat_a = f0["geometry"]["coordinates"]
    citycode = f0["properties"]["citycode"]
    print(f"adresse : {f0['properties']['label']} ({lat_a:.6f}, {lon_a:.6f})", file=sys.stderr)

    def parcel(ref: str):
        sec, num = ref[:-4].upper(), ref[-4:]
        q = urllib.parse.urlencode({"code_insee": citycode, "section": sec.rjust(2, "0"), "numero": num})
        fc = get_json("https://apicarto.ign.fr/api/cadastre/parcelle?" + q)
        if not fc["features"]:
            sys.exit(f"parcelle introuvable : {ref}")
        return fc["features"][0]

    copro = [parcel(p) for p in a.copro]
    ring0 = rings(copro[0]["geometry"])[0]
    lon0 = sum(c[0] for c in ring0) / len(ring0)
    lat0 = sum(c[1] for c in ring0) / len(ring0)
    kx = 111320 * math.cos(math.radians(lat0))
    ky = 110540

    def local(c):
        return [round((c[0] - lon0) * kx, 2), round((c[1] - lat0) * ky, 2)]

    def poly(g):
        r = rings(g)[0]
        p = [local(c) for c in r]
        if p[0] == p[-1]:
            p = p[:-1]
        area = sum(p[i - 1][0] * p[i][1] - p[i][0] * p[i - 1][1] for i in range(len(p))) / 2
        return p if area > 0 else p[::-1]  # sens trigonométrique

    dlon, dlat = RADIUS / kx, RADIUS / ky
    bbox = (lon0 - dlon, lat0 - dlat, lon0 + dlon, lat0 + dlat)
    wfs = (
        "https://data.geopf.fr/wfs/ows?SERVICE=WFS&VERSION=2.0.0&REQUEST=GetFeature&TYPENAMES=BDTOPO_V3:batiment"
        "&OUTPUTFORMAT=application/json&SRSNAME=CRS:84&BBOX=%f,%f,%f,%f,CRS:84" % bbox
    )
    bati = get_json(wfs)["features"]

    def inside(pt, pg):  # point dans polygone (sans dépendance)
        x, y = pt
        c = False
        for i in range(len(pg)):
            x1, y1 = pg[i - 1]
            x2, y2 = pg[i]
            if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1:
                c = not c
        return c

    copro_polys = [poly(p["geometry"]) for p in copro]
    buildings = []
    for f in bati:
        p = poly(f["geometry"])
        cx = sum(x for x, _ in p) / len(p)
        cy = sum(y for _, y in p) / len(p)
        pr = f["properties"]
        area = abs(sum(p[i - 1][0] * p[i][1] - p[i][0] * p[i - 1][1] for i in range(len(p))) / 2)
        buildings.append(
            {
                "id": pr["cleabs"],
                "footprint": p,
                "height": pr.get("hauteur") or 6,
                "floors": pr.get("nombre_d_etages"),
                "dwellings": pr.get("nombre_de_logements"),
                "year": (pr.get("date_d_apparition") or "")[:4] or None,
                "ground_alt": pr.get("altitude_minimale_sol"),
                "_c": (cx, cy),
                "_area": area,
            }
        )
    if a.building:
        mine = [b for b in buildings if b["id"] in a.building]
    else:
        cand = [b for b in buildings if any(inside(b["_c"], pg) for pg in copro_polys)]
        mine = sorted(cand, key=lambda b: -b["_area"])[:1]
    if not mine:
        sys.exit("aucun bâtiment trouvé dans la parcelle de la copro (préciser --building)")
    for b in buildings:
        b["copro"] = b in mine
    buildings = [b for b in buildings if b["copro"] or math.hypot(*b["_c"]) < RADIUS * 0.9]
    for b in buildings:
        b.pop("_c")
        b.pop("_area")

    parcels = [{"ref": r.upper(), "role": "copro", "area": p["properties"]["contenance"], "polygon": poly(p["geometry"])} for r, p in zip(a.copro, copro)]
    for role, refs in (("asa", a.asa), ("passage", a.passage)):
        for r in refs:
            p = parcel(r)
            parcels.append({"ref": r.upper(), "role": role, "area": p["properties"]["contenance"], "polygon": poly(p["geometry"])})

    # LiDAR HD : hauteur au-dessus du sol (MNH), grille de 50 cm
    import numpy as np
    from shapely.geometry import Polygon, box
    from shapely.ops import unary_union

    res = 0.5
    n = int(2 * RADIUS / res)
    wmsh = (
        "https://data.geopf.fr/wms-r?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap"
        "&LAYERS=IGNF_LIDAR-HD_MNH_ELEVATION.ELEVATIONGRIDCOVERAGE.WGS84G"
        f"&STYLES=&CRS=EPSG:4326&BBOX={bbox[1]},{bbox[0]},{bbox[3]},{bbox[2]}&WIDTH={n}&HEIGHT={n}&FORMAT=image/x-bil;bits=32"
    )
    raw = get(wmsh)
    if len(raw) != 4 * n * n:
        sys.exit("LiDAR HD indisponible pour cette zone")
    mnh = np.frombuffer(raw, "<f4").reshape(n, n).astype(float)
    mnh[(mnh < -5) | (mnh > 200)] = 0
    cx = -RADIUS + (np.arange(n) + 0.5) * res  # centre des colonnes (x)
    cy = RADIUS - (np.arange(n) + 0.5) * res  # centre des lignes (y, nord en haut)

    def mask_of(geom):
        from shapely import contains_xy

        X, Y = np.meshgrid(cx, cy)
        return contains_xy(geom, X, Y)

    for b in buildings:
        m = mask_of(Polygon(b["footprint"]))
        if m.sum() >= 4:
            b["height_bdtopo"] = b["height"]
            b["height"] = round(float(np.percentile(mnh[m], 60)), 1)

    copro_area = unary_union([Polygon(p) for p in copro_polys]).buffer(1.0)
    for b in [b for b in buildings if b["copro"]]:
        # Contour réel : cellules LiDAR hautes, près de l'emprise BD TOPO et dans la parcelle
        fp = Polygon(b["footprint"])
        zone = fp.buffer(2.5).intersection(copro_area)
        hz = mnh[mask_of(fp)]
        thr = max(2.5, 0.7 * float(np.median(hz)))  # au-dessus de la végétation basse
        m = mask_of(zone) & (mnh > thr)
        cells = [box(cx[j] - res / 2, cy[i] - res / 2, cx[j] + res / 2, cy[i] + res / 2) for i, j in zip(*np.nonzero(m))]
        shape_ = unary_union(cells).buffer(-1.0).buffer(1.6).buffer(-0.6)  # ouverture : retire les franges d arbres
        if shape_.geom_type == "MultiPolygon":
            shape_ = max(shape_.geoms, key=lambda g: g.area)
        shape_ = Polygon(shape_.exterior).simplify(0.6)
        ext = [[round(x, 2), round(y, 2)] for x, y in list(shape_.exterior.coords)[:-1]]
        area2 = sum(ext[i - 1][0] * ext[i][1] - ext[i][0] * ext[i - 1][1] for i in range(len(ext)))
        b["footprint_bdtopo"] = b["footprint"]
        b["footprint"] = ext if area2 > 0 else ext[::-1]
        # Toit : cellules intérieures (érodées d'une maille pour éviter les bords mêlés au sol),
        # médiane 3x3, puis prolongées vers l'extérieur par la valeur intérieure la plus proche.
        inner = mask_of(shape_.buffer(-0.6)) & (mnh > thr)
        xs, ys = zip(*b["footprint"])
        j0 = max(0, int((min(xs) - 1.5 + RADIUS) / res)); j1 = min(n - 1, int((max(xs) + 1.5 + RADIUS) / res))
        i0 = max(0, int((RADIUS - max(ys) - 1.5) / res)); i1 = min(n - 1, int((RADIUS - min(ys) + 1.5) / res))
        sub = mnh[i0 : i1 + 1, j0 : j1 + 1]
        ins = inner[i0 : i1 + 1, j0 : j1 + 1]
        pad = np.pad(np.where(ins, sub, np.nan), 2, constant_values=np.nan)
        stack = np.stack([pad[a : a + sub.shape[0], c : c + sub.shape[1]] for a in range(5) for c in range(5)])
        with np.errstate(all="ignore"):
            import warnings

            warnings.simplefilter("ignore", RuntimeWarning)
            med = np.where(ins, np.nanmedian(stack, axis=0), np.nan)
        ii, jj = np.nonzero(ins)
        out_i, out_j = np.nonzero(~ins)
        if len(ii):
            for a, c in zip(out_i, out_j):
                k = np.argmin((ii - a) ** 2 + (jj - c) ** 2)
                med[a, c] = med[ii[k], jj[k]]
        # Lissage léger (moyenne 3x3) : un toit lisible plutôt que le bruit du nuage de points
        pm = np.pad(med, 1, mode="edge")
        med = sum(pm[a : a + med.shape[0], c : c + med.shape[1]] for a in range(3) for c in range(3)) / 9
        b["roof"] = {
            "x0": round(float(cx[j0]), 3),
            "y0": round(float(cy[i0]), 3),  # centre de la cellule nord-ouest
            "res": res,
            "cols": int(sub.shape[1]),
            "rows": int(sub.shape[0]),
            "z": [round(float(v), 2) for v in med.ravel()],  # ligne par ligne, du nord au sud
        }

    # Annexes de la copro : bâtiments bas de la parcelle (garages…) et volumes bas collés à
    # l'immeuble (partie de logement qui dépasse au rez-de-chaussée), repérés au LiDAR : surfaces
    # planes (écart-type local faible) entre 1,8 m et le seuil de l'immeuble, pour écarter les arbres.
    mains = [b for b in buildings if b["copro"] and "roof" in b]
    parcel_m = mask_of(copro_area)
    for b in buildings:
        if not b["copro"] and b["height"] < 6 and copro_area.contains(Polygon(b["footprint"]).centroid):
            b["copro"] = True
            b["annex"] = "bâtiment bas"
    if mains:
        main_u = unary_union([Polygon(b["footprint"]) for b in mains])
        taken = unary_union([Polygon(b["footprint"]).buffer(0.5) for b in buildings if b["copro"]])
        pad = np.pad(mnh, 1, mode="edge")
        std = np.std(np.stack([pad[a : a + n, c : c + n] for a in range(3) for c in range(3)]), axis=0)
        low = parcel_m & ~mask_of(taken) & (mnh > 1.8) & (mnh < thr) & (std < 0.8)
        cells = [box(cx[j] - res / 2, cy[i] - res / 2, cx[j] + res / 2, cy[i] + res / 2) for i, j in zip(*np.nonzero(low))]
        blobs = unary_union(cells).buffer(-0.5).buffer(0.9).buffer(-0.4) if cells else None
        for g in getattr(blobs, "geoms", [blobs] if blobs else []):
            if __import__("os").environ.get("SITE_DEBUG"):
                print("bloc", round(g.area, 1), round(g.distance(main_u), 2), round(g.area / g.minimum_rotated_rectangle.area, 2), file=sys.stderr)
            if g.area < 8 or g.distance(main_u) > 1.5 or g.area / g.minimum_rotated_rectangle.area < 0.6:
                continue
            g = g.simplify(0.5)
            ext = [[round(x, 2), round(y, 2)] for x, y in list(g.exterior.coords)[:-1]]
            area2 = sum(ext[i - 1][0] * ext[i][1] - ext[i][0] * ext[i - 1][1] for i in range(len(ext)))
            hm = mnh[mask_of(g)]
            if float(np.median(hm)) > 5.5:  # plus haut qu'un rez-de-chaussée : arbre ou haie
                continue
            buildings.append(
                {
                    "id": f"LIDAR-{len(buildings)}",
                    "footprint": ext if area2 > 0 else ext[::-1],
                    "height": round(float(np.median(hm)), 1),
                    "floors": 1,
                    "dwellings": None,
                    "year": None,
                    "copro": True,
                    "annex": "volume bas",
                }
            )

    # Photo aérienne IGN (licence ouverte Etalab 2.0), carrée, couvrant [-RADIUS, RADIUS]
    px = 1024
    wms = (
        "https://data.geopf.fr/wms-r?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&LAYERS=HR.ORTHOIMAGERY.ORTHOPHOTOS"
        f"&STYLES=&CRS=EPSG:4326&BBOX={bbox[1]},{bbox[0]},{bbox[3]},{bbox[2]}&WIDTH={px}&HEIGHT={px}&FORMAT=image/jpeg"
    )
    (out / "ortho.jpg").write_bytes(get(wms))

    site = {
        "version": 1,
        "address": f0["properties"]["label"],
        "origin": {"lon": lon0, "lat": lat0},
        "radius": RADIUS,
        "ortho": {"file": "ortho.jpg", "extent": [-RADIUS, -RADIUS, RADIUS, RADIUS]},
        "parcels": parcels,
        "buildings": buildings,
        "sources": [
            {"name": "Base adresse nationale", "url": "https://adresse.data.gouv.fr", "use": "géolocalisation de l'adresse"},
            {"name": "Cadastre Etalab (API Carto IGN)", "url": "https://apicarto.ign.fr", "use": "parcelles et surfaces"},
            {"name": "IGN BD TOPO", "url": "https://geoservices.ign.fr/bdtopo", "use": "emprise, hauteur, étages, logements"},
            {"name": "IGN orthophotographies", "url": "https://geoservices.ign.fr/bdortho", "use": "photo aérienne plaquée sur la maquette"},
            {"name": "IGN LiDAR HD", "url": "https://geoservices.ign.fr/lidarhd", "use": "hauteurs réelles et forme des toits"},
        ],
    }
    prev = out / "site.json"
    if prev.exists():  # conserve ce qui a été saisi à la main (notes, modèle photogrammétrique)
        old = json.loads(prev.read_text())
        for k in ("notes", "model"):
            if k in old:
                site[k] = old[k]
    prev.write_text(json.dumps(site, ensure_ascii=False))
    c = [b for b in buildings if b["copro"]]
    print(f"{out}/site.json : {len(parcels)} parcelles, {len(buildings)} bâtiments dont {len(c)} de la copro", file=sys.stderr)


if __name__ == "__main__":
    main()
