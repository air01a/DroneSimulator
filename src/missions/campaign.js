// Campagne : à chaque étape, deux missions au choix, avec une réserve de drones qui se conserve de l'une à l'autre.
// Celle qu'on laisse de côté a une conséquence pendant l'étape suivante, puis revient plus tard parmi les choix.
// Règles pures (testées dans tests/campaign.test.mjs) ; la sauvegarde est dans le navigateur.
import { MISSIONS, fleetFor } from './missionRules.js';
import { draw } from '../world/weather.js';

export const ORDER = ['recon', 'radar', 'sniper', 'depot', 'hunt', 'officer', 'arty', 'jammer', 'aa', 'blackout', 'general', 'raid', 'bunker', 'swarm', 'assault'];
export const LENGTH = 9; // étapes
const POOL = 12;         // missions tirées au sort parmi quinze pour chaque campagne ; trois ne seront pas jouées
const FINALE = ['swarm', 'assault']; // toujours le choix de la dernière étape
// réserve de départ en difficulté normale (même barème que les missions pour les autres niveaux)
const START = { fpv: 4, mavic: 2, bomber: 1, wing: 1, vtol: 1, relay: 0, interceptor: 0, gunner: 1 };
export const MAX = 12; // appareils d'un même type en réserve

// crédits gagnés par élément détruit, partout (campagne, mission à la carte, vol libre), et par victoire
export const REWARDS = { soldier: 1, truck: 4, apc: 6, tank: 10, objective: 5 };
export const WIN = { campaign: 20, single: 10 };
export const COSTS = { fpv: 6, mavic: 8, bomber: 12, wing: 12, vtol: 12, relay: 10, interceptor: 8, gunner: 10 };

// Ce qui arrive à l'étape suivante quand une mission est laissée de côté.
//  spread, react, range : facteurs sur les tirs ennemis (difficulty.js) ; zone : sur le rayon des zones de recherche
//  guards : fantassins de plus autour des objectifs ; shells : obus sur la base ; jam : signal perdu partout
//  radio : facteur sur la portée de la liaison ; loss : drones détruits au sol, dans la réserve
export const THREATS = {
  recon: { text: 'positions mal connues, zones de recherche plus larges', zone: 1.35 },
  radar: { text: 'le radar guide les tirs ennemis, plus précis', spread: 0.8 },
  depot: { text: 'ennemi bien approvisionné, garnisons renforcées', guards: 4 },
  hunt: { text: 'vos vols sont observés, l\'ennemi réagit plus vite', react: 0.6 },
  sniper: { text: 'le tireur d\'élite couvre le secteur, tirs ennemis plus précis', spread: 0.85 },
  officer: { text: 'le commandant a réorganisé ses postes, réactions plus rapides', react: 0.75 },
  general: { text: 'le général a ramené des renforts, garnisons renforcées', guards: 4 },
  arty: { text: 'l\'artillerie tire sur votre base, un drone détruit au sol', shells: true, loss: 1 },
  jammer: { text: 'brouillage sur tout le secteur', jam: 0.12 },
  aa: { text: 'la défense antiaérienne tire de plus loin', range: 1.25 },
  blackout: { text: 'brouillage lourd, portée radio réduite', radio: 0.85 },
  raid: { text: 'dépôts intacts, garnisons renforcées', guards: 3 },
  bunker: { text: 'tirs ennemis mieux coordonnés', spread: 0.88, react: 0.75 },
  swarm: { text: 'des drones d\'attaque frappent votre base, deux drones détruits au sol', loss: 2 },
  assault: { text: 'les blindés percent, deux drones détruits et la base sous le feu', shells: true, loss: 2 },
};
// une mission aérienne n'a ni zone de recherche ni garnison, et la zone de l'assaut suit la colonne
export function threatOn(c, id) {
  const t = THREATS[c.threat];
  if (!t) return null;
  const air = id === 'hunt' || id === 'swarm';
  return (t.guards && air) || (t.zone && (air || id === 'assault' || id === 'general')) ? null : t;
}

// Prime de fin de mission : rapidité, et drones épargnés. par : temps (s) et pertes normales, en comptant les kamikazes utilisés
export const PAR = {
  recon: [240, 0], radar: [180, 1], depot: [240, 3], hunt: [180, 2], arty: [300, 3], jammer: [180, 1],
  sniper: [240, 2], officer: [300, 2], general: [300, 3],
  aa: [210, 2], blackout: [360, 3], raid: [300, 3], bunker: [240, 3], swarm: [260, 5], assault: [240, 3],
};
export function bonus(id, { time, lost }) {
  const [t, n] = PAR[id];
  const speed = time <= t ? 10 : time <= t * 1.5 ? 5 : 0, spared = Math.max(0, 10 - 3 * Math.max(0, lost - n));
  return { speed, spared, total: speed + spared };
}

// missions d'une nouvelle campagne, de difficulté croissante : on en écarte au hasard, jamais la première ni la dernière étape
function deal() {
  const out = [...ORDER];
  while (out.length > POOL) out.splice(1 + Math.floor(Math.random() * (out.length - 1 - FINALE.length)), 1);
  return out;
}

// queue : missions restantes, les deux premières sont proposées ; threat : mission laissée à l'étape précédente ; sky : météo prévue
export const newCampaign = (level) => ({ step: 0, queue: deal(), threat: null, sky: forecast(), reserve: fleetFor({ fleet: START }, level), credits: 0, lost: 0, tries: 0, kills: 0, time: 0 });
const forecast = () => { const a = draw(); let b = draw(); for (let i = 0; i < 20 && b === a; i++) b = draw(); return [a, b]; };

// missions proposées, liste vide si la campagne est terminée
const def = (id) => MISSIONS.find((m) => m.id === id);
export const offers = (c) => (c.step >= LENGTH ? [] : c.queue.slice(0, 2).map(def));
export const skyFor = (c, id) => c.sky[c.queue.indexOf(id)] ?? null;

// Flotte engagée : toute la réserve, complétée au besoin jusqu'à la dotation « Difficile » de la mission.
// Une campagne ne peut donc jamais être bloquée, même réserve vide.
export function launchFleet(c, id) {
  const min = fleetFor(def(id), 'hard');
  return Object.fromEntries(Object.entries(min).map(([t, n]) => [t, Math.max(n, c.reserve[t])]));
}

// crédits d'une frappe : véhicules (types), soldats (nombre), objectifs hors véhicules (nombre)
export const reward = ({ vehicles = [], soldiers = 0, objectives = 0 }) =>
  vehicles.reduce((a, t) => a + REWARDS[t], 0) + soldiers * REWARDS.soldier + objectives * REWARDS.objective;

export function buy(c, type) {
  if (c.credits < COSTS[type] || c.reserve[type] >= MAX) return false;
  c.credits -= COSTS[type];
  c.reserve[type]++;
  return true;
}

// Victoire dans la mission id : crédits et prime, renforts utiles aux missions suivantes, puis conséquence de celle qu'on a laissée.
// result : { time (s), lost } ; renvoie { bonus, got : renforts livrés, threat : conséquence ou null, gone : drones détruits au sol }
export function win(c, id, result) {
  const extra = bonus(id, result), left = c.queue.slice(0, 2).find((m) => m !== id) ?? null;
  c.credits += WIN.campaign + extra.total;
  c.step++;
  c.queue = c.queue.filter((m) => m !== id && m !== left);
  if (left) c.queue.splice(2, 0, left); // revient après l'étape suivante
  if (c.step === LENGTH - 1) c.queue.sort((a, b) => FINALE.includes(b) - FINALE.includes(a));
  c.sky = forecast();
  const got = {}, gone = {};
  for (const m of offers(c)) for (const [t, n] of Object.entries(m.fleet)) if (n && !got[t] && c.reserve[t] < MAX) { c.reserve[t]++; got[t] = 1; }
  c.threat = c.step < LENGTH ? left : null;
  for (let i = THREATS[c.threat]?.loss ?? 0; i > 0; i--) { // le type le plus nombreux
    const t = Object.keys(c.reserve).reduce((a, b) => (c.reserve[b] > c.reserve[a] ? b : a));
    if (c.reserve[t] < 1) break;
    c.reserve[t]--; c.lost++; gone[t] = (gone[t] ?? 0) + 1;
  }
  return { bonus: extra, got, threat: THREATS[c.threat] ?? null, gone };
}

const KEY = 'drone.campaign';
const FIRST = ['recon', 'radar', 'depot', 'hunt', 'arty', 'jammer', 'aa', 'blackout', 'raid', 'bunker', 'swarm', 'assault'];
// sauvegarde d'avant les choix : `step` missions faites dans l'ordre sur douze
export function upgrade(c) {
  if (Array.isArray(c.queue)) return c;
  const queue = FIRST.slice(c.step), step = queue.length ? Math.max(LENGTH - queue.length, Math.floor(c.step * LENGTH / FIRST.length)) : LENGTH;
  return { ...c, step, queue, threat: null, sky: forecast() };
}
const valid = (c) => c && Number.isInteger(c.step) && c.step >= 0 && Object.keys(COSTS).every((t) => Number.isInteger(c.reserve?.[t]))
  && ['credits', 'lost', 'tries', 'kills', 'time'].every((k) => Number.isFinite(c[k]))
  && (c.queue === undefined || (Array.isArray(c.queue) && Array.isArray(c.sky) && c.queue.every((m) => ORDER.includes(m)) && c.queue.length >= LENGTH - c.step));
export function load() {
  try {
    const c = JSON.parse(localStorage.getItem(KEY));
    if (c?.reserve) c.reserve.gunner ??= 0; // sauvegarde d'avant le drone tireur
    return valid(c) ? upgrade(c) : null; // sauvegarde absente ou illisible
  } catch { return null; }
}
export function save(c) {
  try { localStorage.setItem(KEY, JSON.stringify(c)); } catch { /* stockage indisponible */ }
}
