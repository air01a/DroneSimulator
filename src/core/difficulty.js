// Niveau de difficulté : précision et réactivité des tirs ennemis (fantassins et canons ZU-23-2).
//  spread : multiplie la dispersion du tir (la probabilité d'atteinte varie comme 1 / spread²),
//  react : multiplie le temps de réaction avant d'ouvrir le feu, range : multiplie la portée d'engagement.
//  refuge : distance (m) du bâtiment où la cible en ville court s'abriter : plus il est loin, plus elle reste à découvert.
//  battery : multiplie l'autonomie des drones (battery.js).
// Il règle aussi le nombre de drones disponibles par mission (fleetFor, missionRules.js).
// « Difficile » correspond aux réglages d'origine, volontairement sévères.
export const LEVELS = {
  easy: { name: 'Facile', spread: 3, react: 2, range: 0.7, battery: 1.5, refuge: [60, 95] },
  normal: { name: 'Normal', spread: 1.8, react: 1.4, range: 0.85, battery: 1, refuge: [45, 75] },
  hard: { name: 'Difficile', spread: 1, react: 1, range: 1, battery: 0.75, refuge: [25, 45] },
};

const saved = (() => { try { return localStorage.getItem('drone.difficulty'); } catch { return null; } })();
export const difficulty = { key: 'normal', ...LEVELS.normal };

// tension : facteurs supplémentaires sur les tirs ennemis (conséquences de la campagne) ; sans argument, aucun
let tension = {};
export function setTension(t) { tension = t ?? {}; Object.assign(difficulty, LEVELS[difficulty.key]); press(); }
function press() { for (const k of ['spread', 'react', 'range']) difficulty[k] *= tension[k] ?? 1; }

export function setDifficulty(key) {
  Object.assign(difficulty, { key }, LEVELS[key]);
  press();
  try { localStorage.setItem('drone.difficulty', key); } catch { /* stockage indisponible */ }
}

setDifficulty(LEVELS[saved] ? saved : 'normal');
