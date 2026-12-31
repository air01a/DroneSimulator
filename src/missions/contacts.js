// Reconnaissance automatique : noms, regroupement et étiquettes des cibles reconnues. Calculs purs (testés dans tests/contacts.test.mjs).

// nom au singulier et au pluriel ; h, r : hauteur et demi-largeur (m) des cibles sans dimensions propres
export const KINDS = {
  tank: { one: 'char', many: 'chars' },
  apc: { one: 'blindé', many: 'blindés' },
  truck: { one: 'camion', many: 'camions' },
  soldier: { one: 'soldat', many: 'soldats', h: 1.8, r: 0.35 },
  hvt: { one: 'cible désignée', many: 'cibles désignées', h: 1.8, r: 0.35 }, // officier, tireur d'élite ou général identifié
  radar: { one: 'radar', many: 'radars', h: 9, r: 3.4 },
  zu: { one: 'canon antiaérien', many: 'canons antiaériens', h: 2, r: 1.8 },
  d30: { one: 'obusier', many: 'obusiers', h: 1.9, r: 2.6 },
  depot: { one: 'dépôt de munitions', many: 'dépôts de munitions', h: 1.6, r: 1.8 },
  jammer: { one: 'brouilleur', many: 'brouilleurs', h: 8, r: 3 },
  bunker: { one: 'poste de commandement', many: 'postes de commandement', h: 2.4, r: 4.5 },
  person: { one: 'personne', many: 'personnes', h: 1.8, r: 0.35, civil: true },
  air: { one: 'drone ennemi', many: 'drones ennemis', h: 0.7, r: 1.4 },
};

// Contacts proches et de même type réunis sur la carte : [{ kind, n, x, z, text }]
export function group(contacts, radius = 45) {
  const out = [];
  for (const c of contacts) {
    const g = out.find((q) => q.kind === c.kind && Math.hypot(q.x - c.x, q.z - c.z) < radius);
    if (!g) { out.push({ kind: c.kind, n: 1, x: c.x, z: c.z }); continue; }
    g.x += (c.x - g.x) / (g.n + 1); g.z += (c.z - g.z) / (g.n + 1); g.n++;
  }
  for (const g of out) g.text = g.n > 1 ? `${g.n} ${KINDS[g.kind].many}` : KINDS[g.kind].one;
  return out;
}

// Étiquettes sans chevauchement. items : [{ x, y, w }] (point et largeur du texte), par ordre d'importance ;
// chaque étiquette va à droite, à gauche, au-dessus ou au-dessous de son point. Renvoie [{ x, y } ou null : pas de place].
export function layout(items, h, gap, size) {
  const taken = [];
  return items.map(({ x, y, w }) => {
    const spots = [[x + gap, y - h / 2], [x - gap - w, y - h / 2], [x - w / 2, y - gap - h], [x - w / 2, y + gap],
      [x + gap, y - h * 1.4], [x + gap, y + h * 0.4], [x - gap - w, y - h * 1.4], [x - gap - w, y + h * 0.4]];
    for (const [a, b] of spots) {
      if (a < 0 || b < 0 || a + w > size || b + h > size) continue;
      if (taken.some((t) => a < t.x + t.w && a + w > t.x && b < t.y + h && b + h > t.y)) continue;
      taken.push({ x: a, y: b, w });
      return { x: a, y: b };
    }
    return null;
  });
}
