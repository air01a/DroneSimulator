// Aide à l'interception : point de rencontre, guidage et fusée de proximité. Calculs purs sur des { x, y, z }
// (testés dans tests/intercept.test.mjs).

// selon la difficulté : portée (m) à laquelle le guidage accepte la cible, rayon (m) de la fusée de proximité
const ASSIST = { easy: { guide: 550, fuze: 6 }, normal: { guide: 350, fuze: 4.5 }, hard: { guide: 220, fuze: 3 } };
export const assistFor = (level) => ASSIST[level] ?? ASSIST.normal;

const G = 9.81;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const len = (v) => Math.hypot(v.x, v.y, v.z);
export const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });

// temps (s) pour rejoindre à la vitesse s une cible située en d (position relative) et animée de la vitesse v ;
// null si elle ne peut pas être rattrapée
export function leadTime(d, v, s) {
  const a = v.x * v.x + v.y * v.y + v.z * v.z - s * s;
  const b = 2 * (d.x * v.x + d.y * v.y + d.z * v.z), c = d.x * d.x + d.y * d.y + d.z * d.z;
  if (Math.abs(a) < 1e-6) return b < 0 ? -c / b : null;
  const q = b * b - 4 * a * c;
  if (q < 0) return null;
  const r = Math.sqrt(q), ts = [(-b - r) / (2 * a), (-b + r) / (2 * a)].filter((t) => t > 0);
  return ts.length ? Math.min(...ts) : null;
}

// point à viser et délai : { point, time }, ou null
export function meetingPoint(pos, target, tvel, speed) {
  const t = leadTime(sub(target, pos), tvel, speed);
  return t === null ? null : { time: t, point: { x: target.x + tvel.x * t, y: target.y + tvel.y * t, z: target.z + tvel.z * t } };
}

// commandes de vol (mode STAB) qui mènent l'intercepteur au point de rencontre.
// me : { pos, vel, yaw, maxTilt, cfg: { speed, climb, descent, dragQ } }
export function steer(me, target, tvel) {
  const { cfg, vel, yaw } = me;
  const speed = clamp(len(vel) + 15, 30, cfg.speed); // il n'est pas encore à pleine vitesse
  const meet = meetingPoint(me.pos, target, tvel, speed);
  const time = Math.max(0.15, meet?.time ?? len(sub(target, me.pos)) / speed);
  const aim = sub(meet?.point ?? target, me.pos);
  const drag = 0.06 + cfg.dragQ * len(vel);
  const ax = 2.2 * (aim.x / time - vel.x) + drag * vel.x, az = 2.2 * (aim.z / time - vel.z) + drag * vel.z;
  const af = -ax * Math.sin(yaw) - az * Math.cos(yaw), ar = ax * Math.cos(yaw) - az * Math.sin(yaw);
  const err = Math.atan2(-aim.x, -aim.z) - yaw, dyaw = Math.atan2(Math.sin(err), Math.cos(err));
  const vz = aim.y / time;
  return {
    forward: clamp(Math.atan(af / G) / me.maxTilt, -1, 1), right: clamp(Math.atan(ar / G) / me.maxTilt, -1, 1),
    yaw: Math.hypot(aim.x, aim.z) > 3 ? clamp(-dyaw * 1.5, -1, 1) : 0, up: clamp(vz / (vz > 0 ? cfg.climb : cfg.descent), -1, 1),
  };
}

// fusée de proximité : au plus près de la cible pendant les dt secondes à venir ? p, v : position et vitesse de
// l'intercepteur par rapport à la cible. Renvoie l'écart { x, y, z } au plus près s'il est inférieur à r, sinon null.
export function fuze(p, v, dt, r) {
  const vv = v.x * v.x + v.y * v.y + v.z * v.z;
  const t = vv > 1e-6 ? -(p.x * v.x + p.y * v.y + p.z * v.z) / vv : 0;
  if (t > dt) return null; // on s'approche encore
  const k = Math.max(0, t), m = { x: p.x + v.x * k, y: p.y + v.y * k, z: p.z + v.z * k };
  return len(m) <= r ? m : null;
}
