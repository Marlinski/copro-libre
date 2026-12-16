#!/usr/bin/env python3
"""Textures « Photo » de la maquette 3D : extraits redressés des photos de la copropriété.

Chaque extrait est un quadrilatère choisi à la main dans une photo (coins haut-gauche,
haut-droit, bas-droit, bas-gauche, en pixels de l'image source après rotation EXIF) ; il est
redressé en rectangle (homographie) puis enregistré dans data/site/ et déclaré dans
maquette.json → photos.

Deux usages :
- photo plaquée sur un élément (clé libre, ex. « garage-3 », « facade-cour ») : le quadrilatère
  doit suivre exactement les bords de la face (porte, plaque, façade entière) ; dans maquette.json,
  l'élément y fait référence par `photo` (ou `facePhotos` / `doorPhotos`) ;
- photo d'un matériau (clé = nom du matériau, ex. « garage_white ») : repli pour les éléments
  de ce matériau sans photo propre. Éviter les matériaux répétés (murs, toits, sols) : un motif
  répété se voit tout de suite.

Usage :
    uv run --with pillow --with numpy scripts/maquette-textures.py data/site/maquette-photos.json

Format du fichier de description (non versionné, propre à la copro) :
    {
      "maquette": "data/site/maquette.json",
      "out_dir": "data/site",
      "crops": [
        {"key": "garage_white",            # clé de matériau (voir docs/maquette.md)
         "src": "data/photos/…/IMG_….jpg",
         "quad": [[x, y], [x, y], [x, y], [x, y]],
         "px": [512, 448],                 # taille de l'image produite
         "metres": [2.35, 2.0],            # dimensions réelles de la face (sert au style Pixel)
         "source": "Photo 031, porte de droite",  # provenance, recopiée dans maquette.json
         "tint": "#c0c0c0",                # facultatif : teinte multipliée (assombrir / réchauffer)
         "gain": 1.3,                      # facultatif : éclaircit (photo sombre)
         "opacity": 0.75,                  # facultatif : photo semi-transparente (porte vitrée)
         "match": "#e9e1d2",               # facultatif : couleur visée pour la médiane (enduit)
         "flatten": true}                  # facultatif : gomme les dégradés d'éclairage (textures répétées)
      ],
      "replace": true                      # facultatif : remplace toutes les photos de maquette.json
    }
"""
import hashlib
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter, ImageOps


def perspective_coeffs(dst, src):
    """Coefficients PIL (sortie → source) pour Image.transform(PERSPECTIVE)."""
    a = []
    b = []
    for (x, y), (u, v) in zip(dst, src):
        a.append([x, y, 1, 0, 0, 0, -u * x, -u * y])
        a.append([0, 0, 0, x, y, 1, -v * x, -v * y])
        b += [u, v]
    return np.linalg.solve(np.array(a, float), np.array(b, float)).tolist()


def main():
    spec_path = Path(sys.argv[1] if len(sys.argv) > 1 else "data/site/maquette-photos.json")
    spec = json.loads(spec_path.read_text())
    out_dir = Path(spec.get("out_dir", "data/site"))
    maq_path = Path(spec.get("maquette", "data/site/maquette.json"))
    maq = json.loads(maq_path.read_text())
    # replace : les photos de maquette.json sont remplacées par celles de ce fichier
    photos = {} if spec.get("replace") else maq.get("photos", {})
    maq["photos"] = photos
    cache = {}
    for c in spec["crops"]:
        src = c["src"]
        if src not in cache:
            cache[src] = ImageOps.exif_transpose(Image.open(src)).convert("RGB")
        im = cache[src]
        w, h = c.get("px", [512, 512])
        dst = [(0, 0), (w, 0), (w, h), (0, h)]
        out = im.transform((w, h), Image.PERSPECTIVE, perspective_coeffs(dst, c["quad"]), Image.BICUBIC)
        if c.get("flatten"):
            # retire les variations lentes d'éclairage : la texture se répète sans bandes visibles
            a = np.asarray(out, dtype=np.float32)
            low = np.asarray(out.filter(ImageFilter.GaussianBlur(radius=max(w, h) / 6)), dtype=np.float32)
            a = a - low + a.reshape(-1, 3).mean(0)
            out = Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))
        if c.get("match"):
            # calage colorimétrique : la médiane de l'image (l'enduit, en général) prend la couleur visée
            a = np.asarray(out, dtype=np.float32)
            med = np.median(a.reshape(-1, 3), axis=0) + 1e-3
            tgt = np.array([int(c["match"][i : i + 2], 16) for i in (1, 3, 5)], dtype=np.float32)
            out = Image.fromarray(np.clip(a * (tgt / med), 0, 255).astype(np.uint8))
        if c.get("gain"):
            # éclaircit une photo prise par temps couvert (l'éclairage de la scène s'y ajoute)
            a = np.asarray(out, dtype=np.float32) * float(c["gain"])
            out = Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))
        if c.get("autocontrast"):
            out = ImageOps.autocontrast(out, cutoff=1)
        name = f"maq-{c['key'].replace('_', '-')}.jpg"
        out.save(out_dir / name, quality=86)
        # empreinte du contenu : le navigateur recharge l'image quand elle change
        entry = {"file": name, "v": hashlib.sha1((out_dir / name).read_bytes()).hexdigest()[:10]}
        if c.get("metres"):
            entry["size"] = c["metres"]
        if c.get("tint"):
            entry["tint"] = c["tint"]
        if c.get("source"):
            entry["source"] = c["source"]
        if c.get("opacity") is not None:
            entry["opacity"] = c["opacity"]
        photos[c["key"]] = entry
        print(f"{c['key']:16} → {name} {w}x{h}")
    maq_path.write_text(json.dumps(maq, ensure_ascii=False, indent=1))
    print(f"{len(spec['crops'])} textures, {maq_path} mis à jour")


if __name__ == "__main__":
    main()
