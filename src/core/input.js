// Clavier (touches physiques : fonctionne en AZERTY comme en QWERTY), souris, manette. Affectations : controls.js.
import { ACTIONS, loadControls, saveControls, normal, keyName, buttonName } from './controls.js';

const clamp1 = (v) => Math.max(-1, Math.min(1, v));

export class Input {
  constructor(dom) {
    this.dom = dom;
    this.keys = new Set();
    this.pressed = new Set();
    this.mdx = 0; this.mdy = 0; this.wheel = 0;
    this.padButtons = [];
    this.device = 'key';   // dernier appareil utilisé, pour les touches citées à l'écran
    this.capture = null;   // écran des commandes : reçoit { code } ou { button } ou { axis, sign } à la place du jeu
    this.layout = null;
    this.azerty = /^fr/i.test(navigator.language ?? '');
    this.ready = navigator.keyboard?.getLayoutMap?.().then((m) => { this.layout = m; }).catch(() => {}) ?? Promise.resolve();
    this.setBindings(loadControls());

    const down = (code) => { this.device = 'key'; this.pressed.add(code); this.keys.add(code); };
    addEventListener('keydown', (e) => {
      const code = normal(e.code);
      if (this.capture) { e.preventDefault(); e.stopImmediatePropagation(); if (!e.repeat) this.capture({ code }); return; }
      if (e.ctrlKey || e.metaKey || e.altKey) return; // raccourcis du navigateur
      if (this.bound.has(code)) e.preventDefault();
      if (!e.repeat) down(code);
    }, true);
    addEventListener('keyup', (e) => this.keys.delete(normal(e.code)));
    addEventListener('blur', () => this.keys.clear());
    addEventListener('mousemove', (e) => {
      if (this.locked) { this.mdx += e.movementX; this.mdy += e.movementY; }
    });
    addEventListener('mousedown', (e) => { // boutons de souris : seulement quand elle est capturée
      if (!this.locked) return;
      if (this.bound.has(`Mouse${e.button}`)) e.preventDefault();
      down(`Mouse${e.button}`);
    });
    addEventListener('mouseup', (e) => this.keys.delete(`Mouse${e.button}`));
    addEventListener('contextmenu', (e) => { if (this.locked || this.capture) e.preventDefault(); });
    addEventListener('wheel', (e) => { // le menu garde son défilement
      if (e.target.closest?.('#start')) return;
      this.wheel += Math.sign(e.deltaY); e.preventDefault();
    }, { passive: false });
  }

  setBindings(b, save = false) {
    this.bindings = b;
    this.bound = new Set(Object.values(b.keys).flat());
    this.keys.clear(); this.pressed.clear();
    if (save) saveControls(b);
  }

  get locked() { return document.pointerLockElement === this.dom; }

  // Capture la souris. Le navigateur refuse pendant environ une seconde après Échap : le prochain clic suffira.
  lock() {
    if (this.locked) return;
    try { this.dom.requestPointerLock?.()?.catch?.(() => {}); } catch { /* refusé */ }
  }

  keyName(code) { return keyName(code, this.layout, this.azerty); }

  // nom de la commande d'une action, pour les textes du jeu : bouton si le joueur se sert de la manette, sinon touche(s)
  name(id, all = false) {
    const keys = this.bindings.keys[id].map((c) => this.keyName(c)), b = this.bindings.pad[id];
    if (this.device === 'pad' && Number.isInteger(b)) return buttonName(b);
    return (all ? keys.join(' / ') : keys[0]) || (Number.isInteger(b) ? buttonName(b) : '—');
  }

  // remplace {action} par le nom de sa commande
  text(s) { return s.replace(/\{(\w+)\}/g, (_, id) => this.name(id)); }

  // À appeler une fois par image. act[id] : 'key' ou 'pad' si l'action vient d'être déclenchée, sinon false
  read() {
    const { keys, pad: buttons, axes, dead, mouse, invert } = this.bindings;
    const k = (id) => (keys[id].some((c) => this.keys.has(c)) ? 1 : 0);
    const act = {};
    for (const { id } of ACTIONS) act[id] = keys[id].some((c) => this.pressed.has(c)) ? 'key' : false;
    let pick = -1; // choix direct du drone : touches 1 à 8
    for (let i = 0; i < 8; i++) if (this.pressed.has(`Digit${i + 1}`) || this.pressed.has(`Numpad${i + 1}`)) pick = i;
    this.pressed.clear();
    const s = {
      forward: k('forward') - k('back'), right: k('right') - k('left'), up: k('up') - k('down'), yaw: k('yawRight') - k('yawLeft'), // lacet positif : vers la droite
      mdx: this.mdx * mouse, mdy: this.mdy * mouse * (invert ? -1 : 1), wheel: this.wheel, act, pick,
    };
    this.mdx = this.mdy = this.wheel = 0;

    const pad = navigator.getGamepads ? [...navigator.getGamepads()].find(Boolean) : null;
    if (pad) {
      const now = pad.buttons.map((b) => b.pressed), fresh = now.map((p, i) => p && !this.padButtons[i]);
      this.padButtons = now;
      if (this.capture) this.capturePad(pad, fresh);
      else {
        for (const [id, { axis, sign }] of Object.entries(axes)) {
          const v = (pad.axes[axis] ?? 0) * sign;
          if (Math.abs(v) <= dead) continue;
          s[id] += (v - Math.sign(v) * dead) / (1 - dead);
          this.device = 'pad';
        }
        for (const [id, b] of Object.entries(buttons)) if (b !== null && fresh[b]) { act[id] ||= 'pad'; this.device = 'pad'; }
      }
    }
    for (const a of ['forward', 'right', 'up', 'yaw']) s[a] = clamp1(s[a]);
    return s;
  }

  // affectation : bouton pressé, ou manche poussé nettement depuis sa position de repos
  capturePad(pad, fresh) {
    this.rest ??= [...pad.axes];
    const b = fresh.findIndex(Boolean), a = pad.axes.findIndex((v, i) => Math.abs(v - this.rest[i]) > 0.6);
    if (b >= 0) this.capture({ button: b });
    else if (a >= 0) this.capture({ axis: a, sign: Math.sign(pad.axes[a] - this.rest[a]) });
  }

  startCapture(fn) { this.capture = fn; this.rest = null; this.keys.clear(); this.pressed.clear(); }
  endCapture() { this.capture = null; }
}
