"""Génère les textures de végétation à partir des textures Poly Haven (CC0) :

- assets/foliage/leaf_cluster.png : rameau feuillu (RGBA) pour les plans de feuillage des arbres,
  composé à partir des feuilles détourées d'island_tree_02.
- assets/foliage/grass_tufts.png : atlas de 4 touffes d'herbe (RGBA) découpées dans grass_medium_01.

Usage : python3 tools/make_foliage.py
"""
import math
import random
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "assets" / "foliage"
random.seed(7)


def components(alpha, min_area, dilate=0):
    mask = alpha > 128
    if dilate:
        mask = ndimage.binary_dilation(mask, iterations=dilate)
    labels, n = ndimage.label(mask)
    boxes = ndimage.find_objects(labels)
    out = []
    for i, sl in enumerate(boxes):
        if sl is None:
            continue
        area = (labels[sl] == i + 1).sum()
        if area >= min_area:
            out.append(sl)
    return out


# ------------------------------------------------------------------ feuilles

def load_leaves():
    diff = Image.open(SRC / "island_tree_02_leaves_diff.jpg").convert("RGB")
    alpha = Image.open(SRC / "island_tree_02_leaves_alpha.jpg").convert("L")
    a = np.array(alpha)
    leaves = []
    for sl in components(a, 3000):
        box = (sl[1].start, sl[0].start, sl[1].stop, sl[0].stop)
        leaf = diff.crop(box).convert("RGBA")
        leaf.putalpha(alpha.crop(box))
        leaves.append(leaf)
    return leaves


def stamp(canvas, leaf, x, y, dx, dy, length, shade):
    """Colle une feuille dont la base est en (x, y), orientée selon (dx, dy)."""
    w, h = leaf.size
    s = length / h
    lf = leaf.resize((max(2, int(w * s)), max(2, int(h * s))), Image.LANCZOS)
    arr = np.array(lf).astype(np.float32)
    tint = np.array([shade * random.uniform(0.85, 1.1), shade * random.uniform(0.9, 1.08), shade * random.uniform(0.75, 1.0)])
    arr[..., :3] = np.clip(arr[..., :3] * tint, 0, 255)
    lf = Image.fromarray(arr.astype(np.uint8), "RGBA")
    angle = math.degrees(math.atan2(-dx, -dy))
    lf = lf.rotate(angle, resample=Image.BICUBIC, expand=True)
    cx, cy = x + dx * length / 2, y + dy * length / 2
    canvas.alpha_composite(lf, (int(cx - lf.width / 2), int(cy - lf.height / 2)))


def make_leaf_cluster(size=512):
    leaves = load_leaves()
    print(f"{len(leaves)} feuilles extraites")
    canvas = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(canvas)
    twigs = []

    def branch(x, y, ang, length, width, depth):
        n = 6
        pts = [(x, y)]
        for i in range(n):
            ang += random.uniform(-0.12, 0.12)
            x += math.sin(ang) * length / n
            y -= math.cos(ang) * length / n
            pts.append((x, y))
        for i in range(n):
            w = max(1, int(width * (1 - i / n)))
            draw.line([pts[i], pts[i + 1]], fill=(72, 58, 42, 255), width=w)
        twigs.append((pts, ang))
        if depth > 0:
            for i in range(1, n, 2):
                side = 1 if (i // 2) % 2 == 0 else -1
                px, py = pts[i]
                branch(px, py, ang + side * random.uniform(0.6, 0.95), length * random.uniform(0.35, 0.5), width * 0.6, depth - 1)

    branch(size * 0.5, size * 0.98, random.uniform(-0.1, 0.1), size * 0.85, 7, 2)

    # deux couches : feuilles du fond plus sombres, puis feuilles de devant
    for shade, density in ((0.68, 0.8), (1.0, 0.9)):
        for pts, ang in twigs:
            for i in range(1, len(pts)):
                if random.random() > density:
                    continue
                x, y = pts[i]
                for side in (-1, 1):
                    a = ang + side * random.uniform(0.5, 1.0)
                    stamp(canvas, random.choice(leaves), x, y, math.sin(a), -math.cos(a), random.uniform(48, 78), shade)
            x, y = pts[-1]
            stamp(canvas, random.choice(leaves), x, y, math.sin(ang), -math.cos(ang), random.uniform(48, 70), shade)

    # les pixels transparents prennent une couleur de feuille moyenne (évite les liserés sombres au filtrage)
    arr = np.array(canvas).astype(np.float32)
    a = arr[..., 3:4] / 255
    mean = (arr[..., :3] * a).sum((0, 1)) / max(1, a.sum())
    arr[..., :3] = arr[..., :3] * a + mean * (1 - a)
    out = Image.fromarray(arr.astype(np.uint8), "RGBA")
    out.save(SRC / "leaf_cluster.png", optimize=True)
    print("leaf_cluster.png, couverture", round(float(a.mean()), 2))


# ------------------------------------------------------------------ herbe

# Cadres des touffes complètes dans grass_medium_01 (relevés à la main, pixels de l'atlas 1K)
TUFTS = [
    ((200, 765, 510, 905), "grass_dry_diff.jpg"),
    ((600, 770, 838, 882), "grass_dry_diff.jpg"),
    ((245, 905, 510, 990), "grass_dry_diff.jpg"),
    ((590, 880, 800, 988), "grass_green_diff.jpg"),
]


def make_grass_atlas(cell=256):
    alpha = Image.open(SRC / "grass_alpha.jpg").convert("L")
    atlas = Image.new("RGBA", (cell * 4, cell), (0, 0, 0, 0))
    for i, (box, src) in enumerate(TUFTS):
        diff = Image.open(SRC / src).convert("RGB")
        tuft = diff.crop(box).convert("RGBA")
        am = np.array(alpha.crop(box))
        # supprime les fragments isolés (brins coupés qui flotteraient au-dessus de la touffe)
        labels, n = ndimage.label(am > 30)
        if n:
            sizes = ndimage.sum(np.ones_like(am), labels, range(1, n + 1))
            keep = np.isin(labels, 1 + np.flatnonzero(sizes >= 0.04 * sizes.max()))
            am = np.where(keep, am, 0).astype(np.uint8)
        tuft.putalpha(Image.fromarray(am))
        s = min(cell / tuft.width, cell / tuft.height) * 0.98
        tuft = tuft.resize((int(tuft.width * s), int(tuft.height * s)), Image.LANCZOS)
        atlas.alpha_composite(tuft, (i * cell + (cell - tuft.width) // 2, cell - tuft.height))
    arr = np.array(atlas).astype(np.float32)
    a = arr[..., 3:4] / 255
    mean = (arr[..., :3] * a).sum((0, 1)) / max(1, a.sum())
    arr[..., :3] = arr[..., :3] * a + mean * (1 - a)
    Image.fromarray(arr.astype(np.uint8), "RGBA").save(SRC / "grass_tufts.png", optimize=True)
    print("grass_tufts.png")


if __name__ == "__main__":
    make_leaf_cluster()
    make_grass_atlas()
