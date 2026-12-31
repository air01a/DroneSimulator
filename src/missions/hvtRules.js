// Cibles désignées sur le champ de bataille (officier, tireur d'élite, général) : règles sans dépendance au rendu,
// testées dans tests/hvt.test.mjs. Les personnages eux-mêmes sont animés dans hvt.js.

// Identification : distance (m) et durée (s) pendant laquelle la cible doit rester en vue du drone
export const IDENTIFY = { range: 110, time: 2.5 };

//  ear : part de l'ouïe habituelle (manhunt.js), couverte par le bruit du front ; stay : s passées à chaque poste ;
//  calm, hide : s de calme avant de ressortir de l'abri, et durée maximale à l'intérieur ; blast : m où une explosion fait fuir
export const OFFICER = { ear: 0.8, walk: 1.4, run: 4.5, stay: 22, calm: 25, hide: 80, blast: 150 };

//  aim : dispersion (rad) sur un drone immobile ; lead : retard de visée (s) ; near : m en deçà desquels il décroche
export const SNIPER = { range: 480, near: 35, aim: 0.0004, lead: 0.05, shots: 3, run: 4.6, blast: 45 };
// probabilité d'atteindre un drone de rayon `size` à d mètres, qui se déplace de v m/s en travers de la ligne de tir
export function sniperHit(d, v, size = 0.2, spread = 1) {
  const sigma = Math.hypot(SNIPER.aim, (v / d) * SNIPER.lead) * spread;
  return 1 - Math.exp(-((size / d) ** 2) / (2 * sigma * sigma));
}

//  travel : durée du trajet du convoi (s) ; hurry : allure du convoi une fois attaqué ; board : m du véhicule où il embarque
export const GENERAL = { travel: 420, hurry: 1.6, run: 3.8, board: 5, dazed: 2.5 };
// véhicule en état de rouler le plus proche de p, ou null
export function nearestRide(p, vehicles) {
  let best = null, d = Infinity;
  for (const v of vehicles) {
    const q = Math.hypot(v.x - p.x, v.z - p.z);
    if (v.mobile && q < d) { best = v; d = q; }
  }
  return best;
}

// direction en toutes lettres (nord : vers -z)
const WINDS = ['AU NORD', 'AU NORD-EST', "À L'EST", 'AU SUD-EST', 'AU SUD', 'AU SUD-OUEST', "À L'OUEST", 'AU NORD-OUEST'];
export const bearing = (dx, dz) => WINDS[(Math.round(Math.atan2(dx, -dz) / (Math.PI / 4)) + 8) % 8];
