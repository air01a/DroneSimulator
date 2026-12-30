// Mission « Cible en ville » : règles sans dépendance au rendu (testées dans tests/manhunt.test.mjs).
// Personnages (descriptions du signalement), ouïe des passants, panique, lisibilité à l'image, bilan.

// Un personnage par modèle de assets/models/citizens.glb, dans l'ordre du fichier.
//  look : allure commune à plusieurs personnages — les sosies de la cible sont ceux du même groupe
//  hair, top, bottom, detail : ce que la caméra révèle, du moins au plus difficile à voir
export const PEOPLE = [
  { f: false, look: 'costume', hair: 'cheveux noirs courts, sans barbe', top: 'veste de costume grise', bottom: 'pantalon gris', detail: 'cravate noire unie' },
  { f: true, look: 'jupe', hair: 'carré court avec frange', top: 'chemisier blanc', bottom: 'jupe sombre à fleurs', detail: 'escarpins bleu nuit' },
  { f: false, look: 'ouvert', hair: 'cheveux mi-longs, sans barbe', top: 'veste de sport bleu nuit', bottom: 'jogging gris foncé', detail: 't-shirt gris sous la veste' },
  { f: false, look: 'costume', hair: 'cheveux noirs courts, petit bouc', top: 'veste de costume noire', bottom: 'pantalon noir', detail: 'cravate verte à rayures' },
  { f: true, look: 'tailleur', hair: 'cheveux longs', top: 'veste de tailleur grise', bottom: 'jupe droite grise', detail: 'haut blanc sous la veste' },
  { f: false, look: 'pull', hair: 'cheveux mi-longs, barbe', top: 'pull rouge', bottom: 'pantalon gris foncé', detail: 'col de chemise blanc' },
  { f: true, look: 'jupe', hair: 'cheveux mi-longs, sans frange', top: 'chemisier blanc', bottom: 'jupe bleu clair à fleurs', detail: 'chaussures blanches' },
  { f: false, look: 'costume', hair: 'cheveux courts, barbe', top: 'blazer bleu nuit', bottom: 'pantalon beige-gris', detail: 'chemise à carreaux et cravate sombre' },
  { f: true, look: 'jupe', hair: 'cheveux aux épaules', top: 'haut rose pâle à manches courtes', bottom: 'jupe orange', detail: 'fine ceinture' },
  { f: false, look: 'ouvert', hair: 'cheveux mi-longs, moustache et bouc', top: 'chemise verte ouverte', bottom: 'pantalon gris foncé', detail: 't-shirt blanc sous la chemise' },
  { f: false, look: 'pull', hair: 'crâne presque rasé, grisonnant', top: 'chemise bleue', bottom: 'jean noir', detail: 'ceinture grise à grosse boucle' },
  { f: false, look: 'ouvert', hair: 'crâne presque rasé, bouc', top: 'chemise bleu nuit ouverte', bottom: 'pantalon beige', detail: 't-shirt blanc sous la chemise' },
  { f: true, look: 'jupe', hair: 'cheveux aux épaules', top: 'gilet beige', bottom: 'jupe prune', detail: 'motif brodé sur le gilet' },
  { f: true, look: 'tailleur', hair: 'cheveux courts avec frange', top: 'chemise beige', bottom: 'pantalon blanc', detail: 'large ceinture rouge' },
];

// Occupation de la cible au début : where = type de lieu (voir SPOTS dans townPlan.js)
export const HABITS = [
  { id: 'terrace', text: 'déjeune en terrasse du restaurant' },
  { id: 'bench', text: 'attend sur un banc de la place' },
  { id: 'stand', text: 'discute devant la mairie' },
  { id: 'stroll', text: 'fait ses courses à pied dans la rue principale' },
];
export const CODENAMES = ['Corbeau', 'Renard', 'Notaire', 'Violon', 'Boussole', 'Mercure', 'Échiquier', 'Phalène'];

const pickOf = (list, random) => list[Math.floor(random() * list.length)];

// Distribution : la cible, puis `n` passants. Son modèle n'est donné à personne d'autre, ses sosies sont toujours là.
//  tint : les doublons d'un même modèle changent un peu de couleur (0 : tel quel)
export function cast(random = Math.random, n = 22) {
  const target = Math.floor(random() * PEOPLE.length);
  const others = PEOPLE.map((_, i) => i).filter((i) => i !== target);
  const alike = others.filter((i) => PEOPLE[i].look === PEOPLE[target].look && PEOPLE[i].f === PEOPLE[target].f);
  const rest = others.filter((i) => !alike.includes(i));
  const crowd = [...alike, ...alike].map((model) => ({ model }));
  let bag = [];
  while (crowd.length < n) {
    if (!bag.length) bag = [...rest];
    crowd.push({ model: bag.splice(Math.floor(random() * bag.length), 1)[0] });
  }
  const seen = new Map();
  for (const c of crowd) { c.tint = seen.get(c.model) ?? 0; seen.set(c.model, c.tint + 1); }
  return { target, habit: pickOf(HABITS, random), name: pickOf(CODENAMES, random), crowd: crowd.slice(0, n) };
}

const cap = (s) => s[0].toUpperCase() + s.slice(1);
export const describePerson = (p) => `${cap(p.hair)}. ${cap(p.top)}, ${p.bottom}. Signe distinctif : ${p.detail}.`;

// ---- Ouïe : distance (m) à laquelle un passant entend un drone, gaz à mi-course et sans vent
export const HEAR = { fpv: 85, mavic: 50, bomber: 125, wing: 75, vtol: 95, relay: 110, interceptor: 110 };
// throttle : 0 à 1 ; wind : m/s ; rain : 0 à 1 — le vent et la pluie couvrent le bruit
export function hearing(type, throttle = 0.5, wind = 0, rain = 0) {
  return (HEAR[type] ?? 85) * (0.7 + 0.6 * Math.min(1, Math.max(0, throttle))) / (1 + 0.05 * wind) * (1 - 0.3 * rain);
}

// Inquiétude de 0 à 1 : au-delà de ALERT on lève la tête, à 1 on s'enfuit.
export const FEAR = { alert: 0.25, spread: 12 };
// d : distance au drone, r : portée de l'ouïe, near : quelqu'un court à moins de FEAR.spread mètres
export function fearAfter(fear, dt, d, r, near = false) {
  let f = fear;
  if (d < r) f += (0.12 + 1.1 * (1 - d / r)) * dt;
  if (near) f += 0.9 * dt;
  if (d >= r && !near) f -= 0.08 * dt;
  return Math.min(1, Math.max(0, f));
}

// ---- Analyse à l'image. frac : hauteur de la personne / hauteur de l'écran
export const READ = [
  { at: 0.05, keys: ['top', 'bottom'], label: 'TENUE' },
  { at: 0.1, keys: ['hair'], label: 'TÊTE' },
  { at: 0.16, keys: ['detail'], label: 'DÉTAIL' },
];
export const readable = (frac) => READ.filter((r) => frac >= r.at).length;
export const apparent = (d, fov, h = 1.75) => h / (2 * Math.max(1, d) * Math.tan((fov * Math.PI) / 360));

export const ZOOM = { max: 60, base: 95 }; // grossissement maximal, champ de la caméra sans zoom (degrés)
export const fovAt = (zoom) => (2 * Math.atan(Math.tan((ZOOM.base * Math.PI) / 360) / zoom) * 180) / Math.PI;

// ---- Bilan sur 100, et amende en crédits de campagne
export const PENALTY = { bystander: 25, credits: 6, alerted: 10, drone: 10 };
//  hit : passants touchés ; kamikazes : drones perdus (le premier est le prix de la mission) ; alerted : la cible s'est mise à l'abri
export function score({ time, hit = 0, kamikazes = 1, alerted = false }) {
  const slow = Math.min(20, Math.max(0, Math.floor((time - 240) / 30)));
  const parts = { hit: -PENALTY.bystander * hit, alerted: alerted ? -PENALTY.alerted : 0, drones: -PENALTY.drone * Math.max(0, kamikazes - 1), time: slow ? -slow : 0 };
  return { total: Math.max(0, 100 + parts.hit + parts.alerted + parts.drones + parts.time), parts };
}
