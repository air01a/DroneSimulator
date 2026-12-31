// Commandes configurables : actions, touches et boutons par défaut, conflits, sauvegarde. Règles pures (testées dans
// tests/controls.test.mjs) ; la lecture du clavier et de la manette est dans input.js, l'écran de réglage dans controlsPanel.js.

// keys : touches physiques (KeyboardEvent.code) ou boutons de souris (Mouse0…), deux au plus ; pad : bouton de manette
// key: false → réservé à la manette ; pad: false → pas de bouton (les déplacements passent par les manches)
export const ACTIONS = [
  { id: 'forward', group: 'Pilotage', name: 'Avancer', keys: ['KeyW'], pad: false },
  { id: 'back', group: 'Pilotage', name: 'Reculer', keys: ['KeyS'], pad: false },
  { id: 'left', group: 'Pilotage', name: 'Aller à gauche', keys: ['KeyA'], pad: false },
  { id: 'right', group: 'Pilotage', name: 'Aller à droite', keys: ['KeyD'], pad: false },
  { id: 'up', group: 'Pilotage', name: 'Monter, gaz +', keys: ['Space', 'ArrowUp'], pad: false },
  { id: 'down', group: 'Pilotage', name: 'Descendre, gaz −', keys: ['ShiftLeft', 'ArrowDown'], pad: false },
  { id: 'yawLeft', group: 'Pilotage', name: 'Pivoter à gauche', keys: ['ArrowLeft', 'KeyQ'], pad: false },
  { id: 'yawRight', group: 'Pilotage', name: 'Pivoter à droite', keys: ['ArrowRight', 'KeyE'], pad: false },
  { id: 'mode', group: 'Drone', name: 'STAB / ACRO, transition', keys: ['KeyM'], pad: 2 },
  { id: 'fire', group: 'Drone', name: 'Charge, largage, tir, relais, marquage', keys: ['KeyF', 'Mouse0'], pad: 1 },
  { id: 'guide', group: 'Drone', name: 'Guidage, suivi (VTOL)', keys: ['KeyX'], pad: 5 },
  { id: 'respawn', group: 'Drone', name: 'Nouveau drone', keys: ['Enter', 'KeyR'], pad: 0 },
  { id: 'prevDrone', group: 'Drone', name: 'Drone précédent', keys: [], pad: 14 },
  { id: 'nextDrone', group: 'Drone', name: 'Drone suivant', keys: [], pad: 15 },
  { id: 'view', group: 'Affichage', name: 'Vue poursuite / FPV', keys: ['KeyV'], pad: 3 },
  { id: 'baseView', group: 'Affichage', name: 'Vue depuis la base', keys: ['KeyY'], pad: null },
  { id: 'drop', group: 'Affichage', name: 'Caméra de largage', keys: ['KeyC'], pad: null },
  { id: 'sensor', group: 'Affichage', name: 'Capteur', keys: ['KeyT'], pad: 4 },
  { id: 'map', group: 'Affichage', name: 'Grande carte', keys: ['KeyL'], pad: 13 },
  { id: 'replay', group: 'Affichage', name: 'Revoir la frappe', keys: ['KeyP'], pad: 12 },
  { id: 'menu', group: 'Affichage', name: 'Menu', keys: ['Tab'], pad: 9 },
  { id: 'panel', group: 'Affichage', name: 'Ordre de mission', keys: ['KeyB'], pad: null },
  { id: 'sound', group: 'Affichage', name: 'Couper le son', keys: ['KeyN'], pad: null },
  { id: 'ao', group: 'Affichage', name: 'Ombres de contact', keys: ['KeyG'], pad: null },
  { id: 'help', group: 'Affichage', name: 'Aide', keys: ['KeyH'], pad: null },
];
export const SLOTS = 2;
const action = (id) => ACTIONS.find((a) => a.id === id);

// Manches : mode 2 par défaut (gauche : gaz et lacet, droit : tangage et roulis). sign : sens positif de l'axe.
// ask : geste demandé pour l'affectation, il donne aussi le sens
export const AXES = [
  { id: 'up', name: 'Gaz', ask: 'poussez vers le haut', axis: 1, sign: -1 },
  { id: 'yaw', name: 'Lacet', ask: 'poussez vers la droite', axis: 0, sign: 1 },
  { id: 'forward', name: 'Tangage', ask: 'poussez vers l\'avant', axis: 3, sign: -1 },
  { id: 'right', name: 'Roulis', ask: 'poussez vers la droite', axis: 2, sign: 1 },
];

// Réglages à choix : [valeur, libellé]
export const TUNING = {
  mouse: { name: 'Sensibilité de la souris', choices: [[0.5, '50 %'], [0.75, '75 %'], [1, '100 %'], [1.5, '150 %'], [2, '200 %']], def: 1 },
  invert: { name: 'Souris verticale', choices: [[0, 'normale'], [1, 'inversée']], def: 0 },
  dead: { name: 'Zone morte des manches', choices: [[0.04, '4 %'], [0.08, '8 %'], [0.12, '12 %'], [0.2, '20 %']], def: 0.12 },
};

export const defaults = () => ({
  keys: Object.fromEntries(ACTIONS.map((a) => [a.id, [...a.keys]])),
  pad: Object.fromEntries(ACTIONS.filter((a) => a.pad !== false).map((a) => [a.id, a.pad])),
  axes: Object.fromEntries(AXES.map((a) => [a.id, { axis: a.axis, sign: a.sign }])),
  ...Object.fromEntries(Object.entries(TUNING).map(([k, t]) => [k, t.def])),
});

// Touches qu'on ne peut pas affecter : choix du drone, et touches gardées par le navigateur ou le système
const RESERVED = /^(Escape|F5|F11|F12|(Meta|Control|Alt|OS)(Left|Right)?|(Digit|Numpad)[1-8])$/;
export const reserved = (code) => !code || RESERVED.test(code);
// les deux touches Maj sont équivalentes
export const normal = (code) => (code === 'ShiftRight' ? 'ShiftLeft' : code);

const copy = (b) => ({ ...b, keys: Object.fromEntries(Object.entries(b.keys).map(([k, v]) => [k, [...v]])), pad: { ...b.pad }, axes: { ...b.axes } });

// Affecte une touche à l'emplacement `slot` d'une action. Une touche déjà prise change d'action.
// Renvoie { bindings, from } (from : action qui l'a perdue) ou { error }.
export function setKey(b, id, slot, code) {
  code = normal(code);
  if (reserved(code)) return { error: /[1-8]$/.test(code ?? '') && !/^F/.test(code) ? 'Les touches 1 à 8 choisissent le drone' : 'Touche réservée au navigateur ou au système' };
  const from = Object.keys(b.keys).find((k) => k !== id && b.keys[k].includes(code)) ?? null;
  if (from === 'menu' && b.keys.menu.length === 1) return { error: 'Seule touche du menu : donnez-lui d\'abord une autre touche' };
  const out = copy(b), list = out.keys[id];
  if (from) out.keys[from] = out.keys[from].filter((c) => c !== code);
  const old = list.indexOf(code);
  if (old >= 0) { if (slot < list.length) [list[old], list[slot]] = [list[slot], list[old]]; } // déjà à elle : les deux s'échangent
  else if (slot < list.length) list[slot] = code; else list.push(code);
  return { bindings: out, from };
}

// Vide un emplacement ; le menu garde toujours au moins une touche, c'est par lui qu'on revient à cet écran
export function clearKey(b, id, slot) {
  if (id === 'menu' && b.keys.menu.length === 1) return { error: 'Le menu doit garder une touche' };
  const out = copy(b);
  out.keys[id].splice(slot, 1);
  return { bindings: out, from: null };
}

export function setButton(b, id, button) {
  const out = copy(b);
  const from = button === null ? null : Object.keys(out.pad).find((k) => k !== id && out.pad[k] === button) ?? null;
  if (from) out.pad[from] = null;
  out.pad[id] = button;
  return { bindings: out, from };
}

// Un axe déjà pris est échangé avec l'ancien : passer du mode 2 au mode 1 ne laisse aucune commande sans manche
export function setAxis(b, id, axis, sign) {
  const out = copy(b);
  const from = Object.keys(out.axes).find((k) => k !== id && out.axes[k].axis === axis) ?? null;
  if (from) out.axes[from] = b.axes[id];
  out.axes[id] = { axis, sign };
  return { bindings: out, from };
}

export function cycleTuning(b, key) {
  const { choices } = TUNING[key], i = choices.findIndex(([v]) => v === b[key]);
  return { ...copy(b), [key]: choices[(i + 1) % choices.length][0] };
}

// ---- Sauvegarde : ce qui est illisible ou inconnu reprend sa valeur par défaut
const KEY = 'drone.controls';
export function parseControls(text) {
  const b = defaults();
  let s;
  try { s = JSON.parse(text); } catch { return b; }
  if (!s || typeof s !== 'object') return b;
  const taken = new Set(), pads = new Set();
  for (const { id, pad } of ACTIONS) {
    const saved = Array.isArray(s.keys?.[id]) ? s.keys[id] : null;
    const list = (saved ?? b.keys[id]).filter((c) => typeof c === 'string' && !reserved(c)).slice(0, SLOTS);
    b.keys[id] = list.filter((c) => !taken.has(c) && taken.add(c));
    if (pad === false) continue;
    const v = s.pad?.[id];
    const n = v === null || Number.isInteger(v) && v >= 0 ? v : b.pad[id];
    b.pad[id] = n !== null && pads.has(n) ? null : n;
    if (n !== null) pads.add(n);
  }
  if (!b.keys.menu.length) b.keys.menu = ['Tab'];
  for (const k of Object.keys(b.keys)) if (k !== 'menu') b.keys[k] = b.keys[k].filter((c) => !b.keys.menu.includes(c));
  const axes = AXES.map(({ id }) => s.axes?.[id]);
  if (axes.every((a) => Number.isInteger(a?.axis) && a.axis >= 0 && Math.abs(a.sign) === 1) && new Set(axes.map((a) => a.axis)).size === AXES.length) {
    AXES.forEach(({ id }, i) => { b.axes[id] = { axis: axes[i].axis, sign: axes[i].sign }; });
  }
  for (const [k, t] of Object.entries(TUNING)) if (t.choices.some(([v]) => v === s[k])) b[k] = s[k];
  return b;
}
export function loadControls() { try { return parseControls(localStorage.getItem(KEY)); } catch { return defaults(); } }
export function saveControls(b) { try { localStorage.setItem(KEY, JSON.stringify(b)); } catch { /* stockage indisponible */ } }

// ---- Noms affichés
const NAMES = {
  Space: 'Espace', ShiftLeft: 'Maj', Enter: 'Entrée', Tab: 'Tab', Backspace: 'Retour arr.', CapsLock: 'Verr. maj', Delete: 'Suppr', Insert: 'Inser',
  Home: 'Début', End: 'Fin', PageUp: 'Page préc.', PageDown: 'Page suiv.', ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→',
  Mouse0: 'clic gauche', Mouse1: 'clic molette', Mouse2: 'clic droit', Mouse3: 'souris 4', Mouse4: 'souris 5', NumpadEnter: 'Entrée pavé',
  NumpadAdd: 'pavé +', NumpadSubtract: 'pavé −', NumpadMultiply: 'pavé *', NumpadDivide: 'pavé /', NumpadDecimal: 'pavé .',
};
const AZERTY = { KeyQ: 'A', KeyA: 'Q', KeyW: 'Z', KeyZ: 'W', Semicolon: 'M', KeyM: ',', Comma: ';', Period: ':', Slash: '!', Digit8: '_', Digit9: 'ç', Digit0: 'à', Minus: ')', BracketLeft: '^', BracketRight: '$', Quote: 'ù', Backquote: '²', IntlBackslash: '<', Backslash: '*' };
// layout : disposition réelle du clavier quand le navigateur la donne (Chromium) ; sinon déduite de la langue
export function keyName(code, layout = null, azerty = false) {
  if (NAMES[code]) return NAMES[code];
  const real = layout?.get?.(code);
  if (real) return real.toUpperCase();
  if (azerty && AZERTY[code]) return AZERTY[code];
  return code.replace(/^Key|^Digit/, '').replace(/^Numpad/, 'pavé ');
}
const BUTTONS = ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'Back', 'Start', 'stick G', 'stick D', 'croix ↑', 'croix ↓', 'croix ←', 'croix →', 'Guide'];
export const buttonName = (i) => (i === null || i === undefined ? '' : BUTTONS[i] ?? `bouton ${i + 1}`);
export const actionName = (id) => action(id)?.name ?? '';
