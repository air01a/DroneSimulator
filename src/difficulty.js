// Niveau de difficulté : précision et réactivité des tirs ennemis (fantassins et canons ZU-23-2).
//  spread : multiplie la dispersion du tir (la probabilité d'atteinte varie comme 1 / spread²),
//  react : multiplie le temps de réaction avant d'ouvrir le feu, range : multiplie la portée d'engagement.
//  battery : multiplie l'autonomie des drones (battery.js).
// Il règle aussi le nombre de drones disponibles par mission (fleetFor, missionRules.js).
// « Difficile » correspond aux réglages d'origine, volontairement sévères.
export const LEVELS = {
  easy: { name: 'Facile', spread: 3, react: 2, range: 0.7, battery: 1.5 },
  normal: { name: 'Normal', spread: 1.8, react: 1.4, range: 0.85, battery: 1 },
  hard: { name: 'Difficile', spread: 1, react: 1, range: 1, battery: 0.75 },
};

const saved = (() => { try { return localStorage.getItem('drone.difficulty'); } catch { return null; } })();
export const difficulty = { key: 'normal', ...LEVELS.normal };
setDifficulty(LEVELS[saved] ? saved : 'normal');

export function setDifficulty(key) {
  Object.assign(difficulty, { key }, LEVELS[key]);
  try { localStorage.setItem('drone.difficulty', key); } catch { /* stockage indisponible */ }
}
