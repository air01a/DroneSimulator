// Manches au neutre, un multicoptère tient sa position malgré le vent, pour une image qui ne glisse pas.
// Modifie inp ; hold : point tenu à l'image précédente (null : aucun). Renvoie le point tenu.
const lim = (v) => Math.max(-0.6, Math.min(0.6, v));
export function station(d, inp, hold) {
  if (d.fixedWing || d.trans > 0 || inp.forward || inp.right) return null;
  if (!hold) return Math.hypot(d.vel.x, d.vel.z) < 1.5 ? d.pos.clone() : null;
  const f = d.forward, ex = hold.x - d.pos.x, ez = hold.z - d.pos.z;
  const u = (ax, az) => lim((ex * ax + ez * az) * 0.12 - (d.vel.x * ax + d.vel.z * az) * 0.22);
  inp.forward = u(f.x, f.z); inp.right = u(-f.z, f.x);
  return hold;
}
