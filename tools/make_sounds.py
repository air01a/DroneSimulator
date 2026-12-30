"""Fabrique assets/sounds/*.ogg à partir d'enregistrements Freesound sous licence CC0 (liste dans assets/README.md).

Chaque son est converti en mono 44,1 kHz, découpé, égalisé puis mis à niveau ; les boucles sont refermées par un fondu enchaîné.
Usage : python3 tools/make_sounds.py [dossier de cache]   (nécessite numpy et ffmpeg)
"""
import subprocess
import sys
import tempfile
import urllib.request
from pathlib import Path

import numpy as np

OUT = Path(__file__).resolve().parent.parent / "assets" / "sounds"
CACHE = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(tempfile.mkdtemp())
RATE = 44100
LOOP_RMS = 0.12  # toutes les boucles au même niveau : le volume se règle dans le jeu

# nom : (aperçu Freesound, début (s), durée (s), filtres ffmpeg)
SHOTS = {
    "blast_near_1": ("187767_71257", 0.1, 4.8, "bass=g=2:f=90"),
    "blast_near_2": ("165910_1445941", 0.8, 4.5, "bass=g=-4:f=110"),
    "blast_near_3": ("621003_5487341", 0, 3, "bass=g=3:f=90"),
    "blast_far_1": ("335152_5440164", 0, 3.9, "highpass=f=45,bass=g=-6:f=110"),
    "blast_far_2": ("482993_8836484", 0, 3.8, "highpass=f=50,bass=g=-10:f=130"),
    "blast_far_3": ("187767_71257", 0.1, 5, "lowpass=f=900"),
    "rifle_1": ("855841_7157894", 0, 1.1, "anull"),
    "rifle_2": ("855842_7157894", 0, 1.5, "anull"),
    "rifle_3": ("855843_7157894", 0, 1.5, "anull"),
    "cannon_1": ("854186_71257", 0.53, 1.0, "anull"),
    "cannon_2": ("702245_14083205", 0, 1.5, "bass=g=-4:f=110,treble=g=5:f=2000"),
}
LOOPS = {
    "wind": ("646549_12863902", 6.5, 18, "highpass=f=110"),
    "rain": ("238431_4205952", 1, 48, "highpass=f=80"),
    "drone_fpv": ("677833_5287430", 24.5, 12, "highpass=f=150"),
    "drone_camera": ("706891_14079947", 119.2, 16, "highpass=f=90"),
    "drone_heavy": ("387985_6221013", 10, 14, "highpass=f=60"),
    "drone_plane": ("607776_13395205", 0.05, 3.9, "highpass=f=50"),
    "drone_scooter": ("747916_16197341", 0.1, 8.5, "highpass=f=50"),
}


def load(name, start, length, filters):
    src = CACHE / f"{name}.ogg"
    if not src.exists():
        sid = name.split("_")[0]
        urllib.request.urlretrieve(f"https://cdn.freesound.org/previews/{int(sid) // 1000}/{name}-hq.ogg", src)
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", src, "-ac", "1", "-ar", str(RATE), "-af", filters, "-f", "f32le", "-"],
                         capture_output=True, check=True).stdout
    x = np.frombuffer(raw, np.float32).astype(np.float64)
    return x[int(start * RATE):int((start + length) * RATE)]


def save(name, x):
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "f32le", "-ar", str(RATE), "-ac", "1", "-i", "-", "-c:a", "libvorbis", "-q:a", "5",
                    "-map_metadata", "-1", OUT / f"{name}.ogg"], input=x.astype(np.float32).tobytes(), check=True)


OUT.mkdir(parents=True, exist_ok=True)
for name, spec in SHOTS.items():
    x = load(*spec)
    peak = np.abs(x).max()
    x = x[max(0, np.argmax(np.abs(x) > 0.08 * peak) - int(0.003 * RATE)):]  # départ net : le retard du son est calculé par le jeu
    n = len(x) // 3
    x[-n:] *= np.cos(np.linspace(0, np.pi / 2, n)) ** 2
    x[:88] *= np.linspace(0, 1, 88)
    save(name, x * 0.85 / np.abs(x).max())
for name, spec in LOOPS.items():
    x = load(*spec)
    if name == "rain":  # trois passages superposés, crêtes arrondies : les gouttes tombées sur le micro s'entendaient comme des clics
        x = x[:len(x) // 3 * 3].reshape(3, -1).sum(0)
        lim = 2.5 * np.sqrt((x**2).mean())
        x = lim * np.tanh(x / lim)
    n = int(min(1.5, len(x) / RATE / 5) * RATE)
    k = np.linspace(0, 1, n)
    y = x[:-n].copy()
    y[:n] = x[:n] * np.sqrt(k) + x[-n:] * np.sqrt(1 - k)  # la fin se poursuit dans le début
    y *= LOOP_RMS / np.sqrt((y**2).mean())
    save(name, 0.9 * np.tanh(y / 0.9))  # crêtes rares arrondies
