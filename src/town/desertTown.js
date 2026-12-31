// Immeubles du bourg, région Moyen-Orient : toits plats, crépi ocre, moucharabiehs, rideaux de fer. Construits dans les volumes du plan
// (townPlan.js) : mêmes façades, mêmes portes, mêmes collisions ; ce qui dépasse du toit ajoute son propre volume.
import { hash2 } from '../core/rng.js';

export const SIGNS = {
  PHARMACIE: 'صيدلية', BOULANGERIE: 'مخبز', TABAC: 'تبغ', AUBERGE: 'نُزُل', BRASSERIE: 'مشويات', 'ÉPICERIE': 'بقالة', BANQUE: 'مصرف', COIFFEUR: 'حلاق', 'CAFÉ': 'مقهى',
  BIJOUTIER: 'مجوهرات', 'PÂTISSERIE': 'حلويات', RESTAURANT: 'مطعم', MAIRIE: 'البلدية', LIBRAIRIE: 'مكتبة', 'MARCHÉ': 'السوق', FLEURISTE: 'زهور', 'HÔTEL': 'فندق', CORDONNIER: 'إسكافي', IMPRIMERIE: 'مطبعة',
};
const WALLS = [0xb0946c, 0xa3855f, 0xbda680, 0xa88d6d, 0xc2b394, 0x967a59, 0xad8f76], SHUTTERS = [0x2f6f78, 0x6b4a2f, 0x3f6b4a, 0x7a3b2c, 0x37567e], CLOTH = [0xa8402f, 0xc9973a, 0x2f6b6f, 0xd9cdb0];
const FLOOR = 3.1, PARAPET = 0.9;

export function desertBuilding({ B, T, F, b, m, solid }) {
  let n = 0;
  const h = (k = ++n) => hash2(Math.round(b.u * 10) + k * 131, Math.round(b.v * 10) - k * 57), of = (list) => list[Math.floor(h() * list.length)];
  const wall = b.model === 'hall' ? 0xc6b99b : of(WALLS), trim = 0xcdbf9f, skin = h() < 0.18 ? T.plaster : T.clean, wood = of(SHUTTERS), front = b.d / 2;
  // boîte dans le repère du plan : z compté depuis la façade
  const box = (w, hh, d, x, y, z, c, ...r) => B.box(F, w, hh, d, x, y, front + z, c, ...r);

  m.solids.forEach(([x0, x1, z0, z1, H], part) => {
    const w = x1 - x0, d = z1 - z0, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, tower = b.model === 'hall' && part === 1;
    const roof = H - PARAPET, tall = Math.max(1, Math.floor((roof - 0.6) / FLOOR)), fh = roof / tall;
    B.use(skin); box(w, roof + 1, d, cx, (roof - 1) / 2, cz, wall);
    for (const s of [-1, 1]) { box(w, PARAPET, 0.25, cx, roof + PARAPET / 2, cz + s * (d / 2 - 0.125), wall); box(0.25, PARAPET, d - 0.5, cx + s * (w / 2 - 0.125), roof + PARAPET / 2, cz, wall); }
    B.use(T.clean);
    box(w - 0.5, 0.06, d - 0.5, cx, roof + 0.03, cz, 0x94866a);                              // terrasse
    box(w - 0.02, 0.16, 0.14, cx, roof - 0.05, z1 + 0.05, trim);                             // corniche
    if (tower) return clock(box, B, T, cx, z1, H, trim);

    // ---- façade et arrière
    const cols = Math.max(2, Math.round(w / 2.7)), step = w / cols;
    for (const back of [false, true]) {
      const z = back ? z0 : z1, o = back ? -1 : 1;
      for (let f = 0; f < tall; f++) for (let c = 0; c < cols; c++) {
        const x = x0 + (c + 0.5) * step, y = f * fh;
        if (f === 0 && !back) { if (b.model !== 'hall' || Math.abs(x) > 2.6) ground(x, z, step, c, cols); continue; }
        if (h() < (back ? 0.45 : 0.08)) continue;
        opening(x, y + fh * 0.5, z, o, Math.min(1.15, step * 0.5), !back && h());
      }
      if (!back) for (let f = 1; f < tall; f++) { B.use(T.clean); box(w - 0.02, 0.1, 0.08, cx, f * fh, z + 0.03, trim); }
    }
    // ---- toit : cage d'escalier, citernes, paraboles
    if (h() < 0.65 && w > 5) {
      const hx = cx + (h() - 0.5) * (w - 3.6), hz = cz - d * 0.2;
      B.use(skin); box(2.6, 2.2, 2.6, hx, roof + 1.1, hz, wall);
      B.use(T.wood); box(0.85, 1.8, 0.06, hx, roof + 0.95, hz + 1.32, wood);
      solid(hx - 1.3, hx + 1.3, hz - 1.3, hz + 1.3, roof, roof + 2.2);
    }
    for (let k = 0; k < 2; k++) if (h() < 0.7) {
      const tx = cx + (h() - 0.5) * (w - 2), tz = cz + d * (0.12 + 0.2 * k);
      B.use(T.clean).cyl(F, 0.5, 1.1, tx, roof + 0.75, front + tz, h() < 0.6 ? 0x26282a : 0xd9d6cc);
      B.use(T.none); box(0.9, 0.2, 0.9, tx, roof + 0.1, tz, 0x5a544a);
      solid(tx - 0.5, tx + 0.5, tz - 0.5, tz + 0.5, roof, roof + 1.3);
    }
    if (h() < 0.6) { const dx = cx + (h() - 0.5) * (w - 1.6); B.use(T.none).cyl(F, 0.42, 0.05, dx, H + 0.25, front + z1 - 0.7, 0xc9c9c4, 0.9, 0, 0); B.cyl(F, 0.03, 1, dx, roof + 0.5, front + z1 - 0.75, 0x55585a); }
  });
  if (b.model !== 'market' && b.model !== 'hall') door(0);
  if (b.model === 'hall') { B.use(T.wood); box(1.7, 2.7, 0.1, -0.25, 1.35, 0.03, 0x5a3f28); arch(-0.25, 2.7, 0.03, 1.7, trim); }
  if (m.awning) shade(m.awning, b.w, of(CLOTH));
  if (b.model === 'market') for (const s of [-1, 1]) for (let k = 0; k < 3; k++) { // toiles tendues devant les étals
    B.use(T.none); box(3.7, 0.04, 1.5, s * (10 + k * 4.1), 2.75, 0.5, CLOTH[(k + (s > 0)) % CLOTH.length], 0.25);
  }

  // rez-de-chaussée : rideau de fer, étal ou fenêtre grillagée
  function ground(x, z, step, c, cols) {
    const middle = cols % 2 ? c === (cols - 1) / 2 : Math.abs(x) < 1.2, w = Math.min(2.1, step * 0.8);
    if (middle && b.model !== 'market') return; // la porte
    if (Math.abs(x) < w / 2 + 0.75 && b.model !== 'market') return opening(x + Math.sign(x) * 0.35, 1.6, z, 1, 0.8, 0.5);
    if (b.name || b.model === 'market') {
      const open = h() < 0.55;
      B.use(T.none); box(w, 2.5, 0.04, x, 1.25, z + 0.01, 0x191613);
      if (open) { B.use(T.wood); box(w, 0.75, 0.3, x, 0.45, z + 0.12, 0x7b5b3a); B.use(T.iron); box(w, 0.5, 0.1, x, 2.3, z + 0.05, 0x7e8a88); } else { B.use(T.iron); box(w, 2.4, 0.07, x, 1.25, z + 0.04, of([0x7e8a88, 0x4d7478, 0x8b7a5a])); }
      B.use(T.clean); for (const s of [-1, 1]) box(0.16, 2.6, 0.14, x + s * (w / 2 + 0.06), 1.3, z + 0.05, trim);
      if (b.model === 'market') arch(x, 2.55, z + 0.05, w, trim); else box(w + 0.28, 0.16, 0.14, x, 2.62, z + 0.05, trim);
    } else opening(x, 1.6, z, 1, 0.9, 0.5);
  }
  // fenêtre : vitre sombre et encadrement ; kind : volets, moucharabieh en saillie, climatiseur
  function opening(x, y, z, o, w, kind) {
    B.use(T.none); box(w, 1.35, 0.05, x, y, z + o * 0.01, 0x1d2224);
    B.use(T.clean); box(w + 0.3, 0.12, 0.14, x, y - 0.74, z + o * 0.05, trim);
    if (kind === false) return;
    if (kind < 0.28) { // moucharabieh
      B.use(T.wood); box(w + 0.35, 1.75, 0.55, x, y, z + 0.27, 0x6b4a2f);
      B.use(T.none); for (let i = 0; i < 4; i++) for (let j = 0; j < 5; j++) box(0.13, 0.16, 0.02, x + (i - 1.5) * ((w + 0.1) / 4), y - 0.55 + j * 0.28, z + 0.55, 0x2a1c12);
      return;
    }
    if (kind < 0.62) { B.use(T.wood); for (const s of [-1, 1]) box(w * 0.5, 1.35, 0.05, x + s * w * 0.77, y, z + 0.05, wood); } else arch(x, y + 0.66, z + 0.03, w, trim);
    if (kind > 0.8) { B.use(T.none); box(0.75, 0.5, 0.32, x + w * 0.2, y - 1.12, z + 0.18, 0xcfcdc4); B.cyl(F, 0.17, 0.02, x + w * 0.12, y - 1.12, front + z + 0.35, 0x54575a, Math.PI / 2); }
  }
  // arc : claveaux en demi-cercle au-dessus d'une ouverture de largeur w
  function arch(x, y, z, w, color) {
    const r = w / 2;
    B.use(T.none).cyl(F, r, 0.03, x, y, front + z - 0.015, 0x1d2224, Math.PI / 2);
    B.use(T.clean);
    for (let k = 0; k <= 8; k++) { const a = (k / 8) * Math.PI; box((Math.PI * r) / 7, 0.16, 0.14, x + Math.cos(a) * (r + 0.06), y + Math.sin(a) * (r + 0.06), z, color, 0, 0, a + Math.PI / 2); }
  }
  function door(x) {
    B.use(T.wood); box(1.15, 2.3, 0.08, x, 1.15, 0.03, wood);
    arch(x, 2.3, 0.02, 1.15, trim);
    B.use(T.clean); for (const s of [-1, 1]) box(0.18, 2.3, 0.14, x + s * 0.66, 1.15, 0.05, trim);
  }
  // auvent de toile sur mâts, à la place du store
  function shade(depth, w, color) {
    B.use(T.none);
    const stripes = Math.round(w / 1.1);
    for (let k = 0; k < stripes; k++) box(w / stripes, 0.05, depth, -w / 2 + ((k + 0.5) * w) / stripes, 2.92, depth / 2, k % 2 ? color : 0xe6dcc3, 0.05);
    for (const s of [-1, 1]) B.cyl(F, 0.05, 2.85, s * (w / 2 - 0.15), 1.42, front + depth - 0.12, 0x5a4632);
  }
}

// tour de l'horloge de la mairie
function clock(box, B, T, x, z, H, trim) {
  B.use(T.clean);
  for (const y of [H - 5, H - 1.1]) box(4.34, 0.2, 0.2, x, y, z + 0.03, trim);
  box(2.3, 2.3, 0.1, x, H - 3, z + 0.03, 0xefe8d6);
  B.use(T.none);
  for (let k = 0; k < 12; k++) { const a = (k / 12) * 2 * Math.PI; box(0.1, 0.24, 0.04, x + Math.sin(a) * 0.92, H - 3 + Math.cos(a) * 0.92, z + 0.09, 0x2b2620, 0, 0, -a); }
  box(0.09, 0.8, 0.05, x + 0.2, H - 2.75, z + 0.1, 0x2b2620, 0, 0, -0.7); box(0.1, 0.55, 0.05, x - 0.22, H - 2.9, z + 0.1, 0x2b2620, 0, 0, 1.2);
  for (const y of [6.2, 9.4]) for (const s of [-1, 1]) box(0.6, 1.5, 0.05, x + s * 0.85, y, z + 0.01, 0x1d2224);
}
