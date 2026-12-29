// Campagne : toutes les missions à la suite, avec une réserve de drones qui se conserve de l'une à l'autre.
// Règles pures (testées dans tests/campaign.test.mjs) ; la sauvegarde est dans le navigateur.
import { MISSIONS, fleetFor } from './missionRules.js';

export const ORDER = ['recon', 'radar', 'depot', 'hunt', 'arty', 'jammer', 'aa', 'blackout', 'raid', 'bunker', 'swarm', 'assault'];
// réserve de départ en difficulté normale (même barème que les missions pour les autres niveaux)
const START = { fpv: 4, mavic: 2, bomber: 1, wing: 1, vtol: 1, relay: 0, interceptor: 0 };
export const MAX = 12; // appareils d'un même type en réserve

// crédits gagnés par élément détruit, partout (campagne, mission à la carte, vol libre), et par victoire
export const REWARDS = { soldier: 1, truck: 4, apc: 6, tank: 10, objective: 5 };
export const WIN = { campaign: 20, single: 10 };
export const COSTS = { fpv: 6, mavic: 8, bomber: 12, wing: 12, vtol: 12, relay: 10, interceptor: 8 };

export const newCampaign = (level) => ({ step: 0, reserve: fleetFor({ fleet: START }, level), credits: 0, lost: 0, tries: 0, kills: 0, time: 0 });

// mission en cours, null si la campagne est terminée
export const current = (c) => MISSIONS.find((m) => m.id === ORDER[c.step]) ?? null;

// Flotte engagée : toute la réserve, complétée au besoin jusqu'à la dotation « Difficile » de la mission.
// Une campagne ne peut donc jamais être bloquée, même réserve vide.
export function launchFleet(c) {
  const min = fleetFor(current(c), 'hard');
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

// victoire : crédits, mission suivante, et un appareil de chaque type utile à celle-ci. Renvoie les renforts livrés.
export function win(c) {
  c.credits += WIN.campaign;
  c.step++;
  const got = {};
  for (const [t, n] of Object.entries(current(c)?.fleet ?? {})) if (n && c.reserve[t] < MAX) { c.reserve[t]++; got[t] = 1; }
  return got;
}

const KEY = 'drone.campaign';
export function load() {
  try {
    const c = JSON.parse(localStorage.getItem(KEY));
    const ok = c && Number.isInteger(c.step) && c.step >= 0 && Object.keys(COSTS).every((t) => Number.isInteger(c.reserve?.[t]))
      && ['credits', 'lost', 'tries', 'kills', 'time'].every((k) => Number.isFinite(c[k]));
    return ok ? c : null; // sauvegarde absente ou illisible
  } catch { return null; }
}
export function save(c) {
  try { localStorage.setItem(KEY, JSON.stringify(c)); } catch { /* stockage indisponible */ }
}
