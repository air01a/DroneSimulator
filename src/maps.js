// Terrains disponibles : paramètres lus par terrain.js et props.js pour générer le monde.
// Sans dépendance au rendu (testé dans tests/maps.test.mjs). Le monde est construit une seule fois au
// chargement : changer de terrain demande de recharger la page.
//
//  seed     graine des tirages aléatoires
//  relief   [altitude moyenne, amplitude et fréquence des collines, amplitude et fréquence des bosses]
//  river    x = x0 + a1·sin(z / l1 + p1) + a2·sin(z / l2 + p2), ou null
//  front    z = z0 + a1·sin(x / l1 + p1) + a2·sin(x / l2 + p2) ; l'ennemi est au nord (z plus petit)
//  base     position fixe { x, z }, ou { x } seul : placée derrière la tranchée amie
//  grid     [min, max] : écart entre deux lignes du parcellaire (m)
//  fields   cultures possibles (indices de FIELDS dans terrain.js)
//  villages x, z, axis, len : rue principale, calée sur la ligne de parcelle la plus proche. Avec street : rue
//           à l'endroit exact, décalée de du, dv dans le repère des parcelles. shells : obus tombés dessus ;
//           fires : maisons en feu au plus ; houses: false : rue sans maisons ; dense : îlots serrés
//  roads    routes le long des lignes de parcelle : [axe, position]
//  hedges   densité des haies ; woods : petits bois { n, r: [min, max], density, front }, front étant la
//           densité de combats au-delà de laquelle il n'y a pas de bois, spread la demi-taille de la zone boisée ; clearRoads : pas d'arbre sur les routes

const VALLEY_FRONT = { z0: 30, a1: 55, l1: 280, p1: 0.7, a2: 20, l2: 90, p2: 0 };

// Ville : rues parallèles avec maisons, coupées par des rues transversales sans maisons
const CITY = { x: 60, z: 20, street: true, dense: true };
const cityStreets = [
  ...[0, -62, 62, -124, 124].map((du, i) => ({ ...CITY, axis: 'u', du, len: i < 3 ? 460 : 340, shells: i < 3 ? 50 : 25, fires: i < 3 ? 2 : 0 })),
  ...[-130, 0, 130].map((dv) => ({ ...CITY, axis: 'v', dv, len: 300, houses: false })),
];

export const MAPS = {
  valley: {
    name: 'Vallée', seed: 1337,
    relief: [9, 11, 0.0015, 4, 0.0048],
    river: { x0: -280, a1: 110, l1: 330, p1: 0.4, a2: 45, l2: 110, p2: 1.3 },
    front: VALLEY_FRONT,
    base: { x: -472.5, z: 182.5 },
    grid: [170, 300], fields: [0, 1, 2, 3, 4, 5, 6],
    villages: [
      { x: 300, z: 40, axis: 'u', len: 420, shells: 160, fires: 3 }, // sur la ligne de front (ruiné)
      { x: -500, z: 480, axis: 'v', len: 360 },                      // à l'arrière
    ],
    roads: [['u', -60], ['v', -430]],
    hedges: 1, woods: { n: 9, r: [30, 70], density: 0.025, front: 0.4, spread: 1300 },
  },
  forest: {
    name: 'Forêt', seed: 4021,
    relief: [20, 14, 0.0024, 5, 0.006],
    river: { x0: 330, a1: 70, l1: 260, p1: 1.1, a2: 30, l2: 90, p2: 0.2 },
    front: { z0: 40, a1: 45, l1: 240, p1: 2.2, a2: 18, l2: 80, p2: 1 },
    base: { x: -180 }, // sur une hauteur : ailleurs, les collines coupent la liaison radio à basse altitude
    grid: [190, 330], fields: [4, 4, 6, 5, 0],
    villages: [
      { x: 60, z: 20, axis: 'u', len: 150, shells: 60, fires: 1 },
      { x: -120, z: 520, axis: 'v', len: 200 },
    ],
    roads: [['u', -200], ['v', -330]],
    hedges: 0.5, woods: { n: 150, r: [55, 120], density: 0.016, front: 0.75, spread: 1000 }, clearRoads: true,
  },
  steppe: {
    name: 'Steppe', seed: 7300,
    relief: [13, 4, 0.0011, 1.2, 0.004],
    river: null,
    front: { z0: 20, a1: 40, l1: 340, p1: 0.2, a2: 10, l2: 120, p2: 2 },
    base: { x: -200 },
    grid: [330, 560], fields: [0, 1, 1, 2, 3, 6, 6],
    villages: [
      { x: 330, z: 10, axis: 'u', len: 170, shells: 70, fires: 1 },
      { x: -420, z: 540, axis: 'v', len: 240 },
    ],
    roads: [['u', -80], ['v', -380]],
    hedges: 0.2, woods: { n: 3, r: [20, 35], density: 0.02, front: 0.4, spread: 1300 },
  },
  city: {
    name: 'Ville', seed: 2214,
    relief: [10, 6, 0.0015, 2, 0.0048],
    river: { x0: -210, a1: 60, l1: 330, p1: 0.4, a2: 25, l2: 110, p2: 1.3 },
    front: { z0: 20, a1: 25, l1: 280, p1: 0.7, a2: 10, l2: 90, p2: 0 },
    base: { x: -460 },
    grid: [170, 300], fields: [0, 2, 3, 4, 5, 6],
    villages: cityStreets,
    roads: [['u', 60], ['v', -330], ['v', 400]],
    hedges: 0.7, woods: { n: 7, r: [30, 60], density: 0.025, front: 0.4, spread: 1300 },
  },
};

// Bourg de la mission civile (townPlan.js) : hors du front, sans combat. Choisi par la mission, pas dans le menu des terrains.
//  peaceful : ni cratères, ni tranchées, ni épaves, ni obstacles antichars ; la ligne de front est rejetée hors de la carte
export const TOWN = {
  name: 'Bourg', seed: 5150, peaceful: true,
  relief: [10, 5, 0.0018, 1.5, 0.005],
  river: null,
  front: { z0: -6000, a1: 0, l1: 1, p1: 0, a2: 0, l2: 1, p2: 0 },
  base: { x: -40, z: 330 },
  grid: [190, 320], fields: [0, 2, 4, 5, 6, 1],
  villages: [], roads: [['v', 420], ['u', -430]],
  hedges: 0.9, woods: { n: 26, r: [30, 60], density: 0.018, front: 0.4, spread: 1200 }, clearRoads: true,
};

export const mapKey = (saved) => (Object.hasOwn(MAPS, saved ?? '') ? saved : 'valley');

const saved = (() => { try { return localStorage.getItem('drone.map'); } catch { return null; } })();
// lieu demandé par une mission, le temps de l'onglet : le terrain choisi dans le menu n'est pas oublié
const place = (() => { try { return sessionStorage.getItem('drone.place'); } catch { return null; } })();
export const map = place === 'town' ? { key: 'town', ...TOWN } : { key: mapKey(saved), ...MAPS[mapKey(saved)] };

// Lieu et mission du prochain chargement (place : 'town' ou null) ; faux si le stockage est indisponible
export function setPlace(where, pending) {
  try {
    if (where) sessionStorage.setItem('drone.place', where); else sessionStorage.removeItem('drone.place');
    sessionStorage.setItem('drone.pending', pending);
    return true;
  } catch { return false; }
}
// mission à proposer après un changement de lieu, une seule fois
export function takePending() {
  try { const id = sessionStorage.getItem('drone.pending'); sessionStorage.removeItem('drone.pending'); return id; } catch { return null; }
}

// mémorise le terrain du prochain chargement ; faux si le stockage est indisponible
export function setMap(key) {
  try { localStorage.setItem('drone.map', key); return true; } catch { return false; }
}
