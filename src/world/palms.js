// Palmier dattier : stipe annelé un peu courbé, couronne de palmes retombantes (rubans pliés, texture dessinée ici).
// Même forme de résultat que les modèles de trees.js : [détaillé, simplifié] en { wood, leaves }.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32 } from '../core/rng.js';
import { setLayer } from '../render/propMaterial.js';

// une palme, pied en bas : nervure et folioles effilées
export function frondTexture() {
  const W = 256, H = 512, cv = document.createElement('canvas'), r = mulberry32(5);
  cv.width = W; cv.height = H;
  const g = cv.getContext('2d');
  g.lineCap = 'round';
  for (let i = 0; i < 74; i++) {
    const t = i / 73, y = H * (0.97 - 0.9 * t), len = W * 0.5 * Math.sin(Math.PI * (0.16 + 0.8 * t)) ** 0.7;
    for (const s of [-1, 1]) {
      const l = len * (0.85 + r() * 0.15), c = 118 + r() * 60;
      g.strokeStyle = `rgb(${c * 0.93},${c},${c * 0.64})`; g.lineWidth = 7 - 2.5 * t;
      g.beginPath(); g.moveTo(W / 2, y); g.quadraticCurveTo(W / 2 + s * l * 0.6, y - 14 - 22 * r(), W / 2 + s * l * 0.97, y - 30 - 26 * t); g.stroke();
    }
  }
  g.strokeStyle = '#b9ae74'; g.lineWidth = 6; g.beginPath(); g.moveTo(W / 2, H); g.lineTo(W / 2, H * 0.06); g.stroke();
  // sous les folioles, la couleur se prolonge : pas de liseré noir aux bords transparents
  const img = g.getImageData(0, 0, W, H), d = img.data;
  for (let i = 0; i < d.length; i += 4) if (d[i + 3] < 128) { d[i] = 120; d[i + 1] = 138; d[i + 2] = 76; if (!d[i + 3]) d[i + 3] = 1; }
  g.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  return tex;
}

export function palmTree(seed, bark) {
  const r = mulberry32(seed), rnd = (a, b) => a + (b - a) * r(), H = rnd(6, 8.5), bend = rnd(0.3, 1), az = r() * 6.283;
  const axis = (t) => new THREE.Vector3(Math.cos(az) * bend * t * t, -0.4 + (H + 0.4) * t, Math.sin(az) * bend * t * t);
  const trunk = (rings, sides) => {
    const geos = [];
    for (let i = 0; i < rings; i++) {
      const a = axis(i / rings), b = axis((i + 1) / rings), d = b.clone().sub(a), k = 0.27 - 0.1 * (i / rings);
      const g = new THREE.CylinderGeometry(k * 1.08, k * 0.92, d.length() * 1.02, sides, 1, true); // évasé vers le haut : anneaux
      g.translate(0, d.length() / 2, 0).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize())).translate(a.x, a.y, a.z);
      g.deleteAttribute('uv');
      geos.push(g);
    }
    const g = mergeGeometries(geos);
    setLayer(g, bark);
    return g;
  };
  const top = axis(1), N = 26;
  const fronds = Array.from({ length: N }, (_, i) => ({ az: i * 2.399 + rnd(-0.2, 0.2), up: 1.15 - 1.55 * (i / N) + rnd(-0.08, 0.08), len: rnd(2.7, 3.4), droop: rnd(0.9, 1.3) }));
  // ruban en V, qui retombe de plus en plus
  const crown = (list, segs, wide) => {
    const pos = [], nrm = [], uv = [], n = new THREE.Vector3();
    for (const f of list) {
      const out = new THREE.Vector3(Math.cos(f.az), 0, Math.sin(f.az)), side = new THREE.Vector3(-out.z, 0, out.x);
      const row = [];
      let p = top.clone(), a = f.up;
      for (let s = 0; s <= segs; s++) {
        row.push([-1, 0, 1].map((k) => p.clone().addScaledVector(side, k * wide).add(new THREE.Vector3(0, Math.abs(k) * -0.16, 0))));
        a -= f.droop / segs;
        p = p.clone().addScaledVector(out, (Math.cos(a) * f.len) / segs).add(new THREE.Vector3(0, (Math.sin(a) * f.len) / segs, 0));
      }
      for (let s = 0; s < segs; s++) for (let k = 0; k < 2; k++) {
        const q = [[row[s][k], k, s], [row[s][k + 1], k + 1, s], [row[s + 1][k + 1], k + 1, s + 1], [row[s + 1][k], k, s + 1]];
        for (const i of [0, 1, 2, 0, 2, 3]) {
          const [v, x, y] = q[i];
          pos.push(v.x, v.y, v.z); uv.push(x / 2, y / segs);
          n.copy(v).sub(top); n.y += 1.6; n.normalize(); nrm.push(n.x, n.y, n.z); // éclairée comme une couronne
        }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    return g;
  };
  return {
    models: [{ wood: trunk(14, 9), leaves: crown(fronds, 5, 0.62) }, { wood: trunk(3, 5), leaves: crown(fronds.filter((_, i) => i % 2 === 0), 2, 0.9) }],
    height: H + 1.6, crown: { r: 2.2, y0: H - 1.4 }, frond: true,
  };
}
