// Vue depuis la base : poste d'observation près de l'aire d'envol, dégagé des arbres qui la cachent.
import * as THREE from 'three';
import { getHeight } from '../world/terrain.js';

// part des directions utiles libres depuis (x, y, z) : l'aire d'envol, puis le ciel et l'horizon vers le front (nord)
function openness(colliders, pad, x, y, z) {
  const free = (dx, dy, dz, len) => {
    for (let d = 1; d < len; d += 1.5) if (colliders.hit(x + dx * d, y + dy * d, z + dz * d, 0.6) || getHeight(x + dx * d, z + dz * d) > y + dy * d) return false;
    return true;
  };
  let n = 0, ok = 0;
  for (let a = -90; a <= 90; a += 15) {
    for (const e of [2, 12, 30]) {
      const A = (a * Math.PI) / 180, E = (e * Math.PI) / 180;
      n++; if (free(Math.sin(A) * Math.cos(E), Math.sin(E), -Math.cos(A) * Math.cos(E), 60)) ok++;
    }
  }
  const dx = pad.x - x, dy = pad.y + 1.5 - y, dz = pad.z - z, d = Math.hypot(dx, dy, dz);
  return ok / n + (free(dx / d, dy / d, dz / d, d - 4) ? 0.25 : 0);
}

export function findLookout(colliders, pad) {
  let best = -Infinity;
  const at = new THREE.Vector3(pad.x, pad.y + 6, pad.z);
  for (const r of [9, 15, 22, 30]) {
    for (let k = 0; k < 12; k++) {
      const x = pad.x + Math.cos(k * 0.5236) * r, z = pad.z + Math.sin(k * 0.5236) * r, g = getHeight(x, z);
      for (const h of [4, 7, 11, 15]) {
        if (colliders.hit(x, g + h, z, 1.5)) continue;
        const score = openness(colliders, pad, x, g + h, z) - r * 0.004 - h * 0.012; // de préférence près et bas
        if (score > best) { best = score; at.set(x, g + h, z); }
      }
    }
  }
  return at;
}
