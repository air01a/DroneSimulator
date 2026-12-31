// Réglages graphiques : niveaux, options, choix selon la carte, mémorisation et résolution automatique.
// Sans dépendance au rendu (testé dans tests/graphics.test.mjs) ; c'est main.js qui les applique.

export const MODES = { auto: 'Auto', low: 'Bas', medium: 'Moyen', high: 'Élevé', ultra: 'Ultra', custom: 'Personnalisé' };

// valeurs possibles, de la plus légère à la plus coûteuse
export const OPTIONS = {
  scale: { name: 'Résolution', choices: [[0.75, '75 %'], [1, '100 %'], [1.5, '150 %'], [2, '200 %']] }, // plafond : jamais plus fin que l'écran
  msaa: { name: 'Anticrénelage', choices: [[0, 'non'], [2, '2×'], [4, '4×']] },
  shadows: { name: 'Ombres', choices: [[0, '40 m'], [1, '110 m'], [2, '400 m'], [3, '800 m']] },
  ao: { name: 'Ombres de contact', choices: [[0, 'non'], [1, 'oui'], [2, 'précises']] },
  detail: { name: 'Décor', choices: [[0, 'simple'], [1, 'normal'], [2, 'détaillé']] },
  grass: { name: 'Herbe', choices: [[0, '20 m'], [1, '42 m'], [2, '70 m'], [3, '100 m']] },
  water: { name: 'Eau', choices: [[0, 'unie'], [1, 'vagues'], [2, 'vagues fines'], [3, 'reflets']] },
  bloom: { name: 'Halo', choices: [[0, 'non'], [1, 'oui']] },
  air: { name: 'Atmosphère', choices: [[0, 'simple'], [1, 'brume et rayons']] },
  soft: { name: 'Ombres douces', choices: [[0, 'non'], [1, 'oui']] },
  clouds: { name: 'Ombres de nuages', choices: [[0, 'non'], [1, 'oui']] },
  blades: { name: 'Herbe proche', choices: [[0, 'plate'], [1, 'en volume']] },
  smoke: { name: 'Fumée', choices: [[0, 'simple'], [1, 'éclairée']] },
  ss: { name: 'Suréchantillonnage', choices: [[1, 'non'], [1.25, '125 %'], [1.5, '150 %']] }, // au-delà de l'écran, baisse tout seul si besoin
};

const PLAIN = { air: 0, soft: 0, clouds: 0, blades: 0, smoke: 0, ss: 1 }; // effets réservés au niveau Ultra
export const PRESETS = {
  low: { scale: 0.75, msaa: 0, shadows: 0, ao: 0, detail: 0, grass: 0, water: 0, bloom: 0, ...PLAIN },
  medium: { scale: 1, msaa: 2, shadows: 1, ao: 0, detail: 1, grass: 1, water: 1, bloom: 0, ...PLAIN },
  high: { scale: 1.5, msaa: 4, shadows: 2, ao: 1, detail: 2, grass: 2, water: 2, bloom: 1, ...PLAIN },
  ultra: { scale: 2, msaa: 4, shadows: 3, ao: 2, detail: 2, grass: 3, water: 3, bloom: 1, air: 1, soft: 1, clouds: 1, blades: 1, smoke: 1, ss: 1.5 },
};

// niveau de départ d'après le nom de la carte annoncé par le navigateur (parfois vague ou masqué)
export function guessPreset(name) {
  const n = String(name ?? '').toLowerCase();
  if (/swiftshader|llvmpipe|softpipe|basic render/.test(n)) return 'low';
  if (/rtx (30[789]0|40[789]0|50[789]0)|rx (6[89]|7[89]|90)\d0/.test(n)) return 'ultra';
  if (/geforce (mx|gt )/.test(n)) return 'medium';
  if (/geforce|nvidia|quadro|radeon rx|radeon pro|arc.* [ab]\d{3}/.test(n)) return 'high';
  if (/intel/.test(n) && !/arc/.test(n)) return 'low';
  return 'medium';
}

export function parseSettings(text) {
  try {
    const s = JSON.parse(text);
    if (Object.hasOwn(PRESETS, s.mode)) return { mode: s.mode };
    if (s.mode === 'custom' && s.options && typeof s.options === 'object') {
      const options = {};
      for (const k in OPTIONS) options[k] = OPTIONS[k].choices.some(([v]) => v === s.options[k]) ? s.options[k] : PRESETS.medium[k];
      return { mode: 'custom', options };
    }
  } catch { /* absent ou abîmé */ }
  return { mode: 'auto' };
}

const KEY = 'drone.graphics';
export function loadSettings() {
  try { return parseSettings(localStorage.getItem(KEY)); } catch { return { mode: 'auto' }; }
}
export function saveSettings(s) {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* stockage indisponible */ }
}

// valeurs à appliquer ; guess : niveau de départ du mode Auto
export function resolve(s, guess) {
  return s.mode === 'custom' ? s.options : PRESETS[s.mode === 'auto' ? guess : s.mode];
}

export function withOption(s, guess, key, value) {
  return { mode: 'custom', options: { ...resolve(s, guess), [key]: value } };
}

export function cycle(s, guess, key) {
  const { choices } = OPTIONS[key], i = choices.findIndex(([v]) => v === resolve(s, guess)[key]);
  return withOption(s, guess, key, choices[(i + 1) % choices.length][0]);
}

// Finesse de l'image : pixels calculés par pixel CSS. k : baisse automatique du suréchantillonnage (AutoScale), qui ne descend
// jamais sous la résolution normale ; plafond de 2, sauf si l'écran est déjà plus fin.
export function pixelRatio(o, screen, k = 1) {
  const base = Math.min(screen, o.scale);
  return Math.min(base * Math.max(1, o.ss * k), Math.max(2, base));
}

// Résolution automatique : baisse par paliers sous 45 i/s, remonte quand il y a de la marge.
const STEP = 0.85;
export class AutoScale {
  constructor({ slow = 45, smooth = 57, min = 0.6 } = {}) { Object.assign(this, { slow, smooth, min }); this.reset(); }

  reset() {
    this.scale = 1;
    this.max = 1;         // palier au-dessus duquel le jeu a déjà ralenti…
    this.retry = 45;      // … jusqu'à une nouvelle tentative, après tant de périodes fluides (doublé à chaque échec)
    this.t = 0; this.n = 0;
    this.useless = 0;     // baisses successives sans effet
    this.before = null;   // { fps, scale } avant la dernière baisse
    this.good = 0;        // périodes fluides consécutives
    this.raised = false;
    this.hold = 0;        // périodes sans nouvelle tentative
  }

  // dt : durée réelle de l'image (s). Renvoie true quand `scale` a changé.
  update(dt) {
    if (dt > 0.5) { this.t = this.n = 0; return false; } // onglet caché, chargement
    this.t += dt; this.n++;
    if (this.t < 2) return false;
    const fps = this.n / this.t, old = this.scale;
    this.t = this.n = 0;
    if (this.hold > 0) { this.hold--; return false; }
    if (fps >= this.slow) {
      this.before = null; this.useless = 0;
      this.good = fps >= this.smooth ? this.good + 1 : 0;
      if (this.good >= 5 && this.scale < this.max) {
        this.scale = Math.min(this.max, this.scale / STEP);
        if (this.scale > 0.98) this.scale = 1;
        this.good = 0; this.raised = true;
      } else if (this.good >= 2) this.raised = false;
      if (this.good >= this.retry && this.max < 1) { this.max = 1; this.retry *= 2; }
      return this.scale !== old;
    }
    this.good = 0;
    if (this.scale <= this.min) return false;
    // deux baisses sans gain : c'est le processeur qui limite, autant garder une image nette
    if (this.before && fps < this.before.fps * 1.05) this.useless++; else this.useless = 0;
    if (this.useless >= 2) {
      this.scale = this.first; this.before = null; this.useless = 0; this.hold = 30;
      return this.scale !== old;
    }
    if (!this.useless) this.first = this.scale;
    this.before = { fps };
    this.scale *= STEP;
    if (this.scale < this.min + 0.05) this.scale = this.min;
    if (this.raised) { this.max = this.scale; this.raised = false; }
    return true;
  }
}
