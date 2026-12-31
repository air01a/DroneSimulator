// Écran « Commandes » du menu : affectation des touches, des boutons et des manches, et aide affichée en jeu.
import { ACTIONS, AXES, SLOTS, TUNING, actionName, buttonName, clearKey, cycleTuning, defaults, setAxis, setButton, setKey } from '../core/controls.js';

const el = (tag, cls = '', text = '') => { const e = document.createElement(tag); e.className = cls; e.textContent = text; return e; };

export class ControlsPanel {
  // root : élément du menu ; onChange : appelé après chaque modification (textes à rafraîchir)
  constructor(root, input, onChange) {
    Object.assign(this, { root, input, onChange });
    this.wait = null;    // case en attente : { kind: 'key' | 'pad' | 'axis', id, slot }
    this.confirm = false;
    this.note = '';
    addEventListener('mousedown', (e) => this.mouse(e));
    root.addEventListener('click', (e) => this.click(e));
    root.addEventListener('contextmenu', (e) => e.preventDefault());
    addEventListener('gamepadconnected', () => this.show());
    addEventListener('gamepaddisconnected', () => this.show());
    input.ready.then(() => { this.show(); onChange(); });
  }

  show() {
    const { input, wait } = this, b = input.bindings;
    const pad = navigator.getGamepads ? [...navigator.getGamepads()].find(Boolean) : null;
    const on = (kind, id, slot) => wait && wait.kind === kind && wait.id === id && wait.slot === slot;
    const cell = (kind, id, slot, text) => {
      const c = el('button', `k-slot${on(kind, id, slot) ? ' wait' : ''}${text ? '' : ' empty'}`, on(kind, id, slot) ? '…' : text || '—');
      Object.assign(c.dataset, { kind, id, slot });
      return c;
    };
    const cols = el('div', 'k-cols');
    for (const group of ['Pilotage', 'Drone', 'Affichage']) {
      const box = el('div', 'k-group'), head = el('div', 'k-row k-head');
      head.append(el('b', '', group), el('span', '', 'Clavier, souris'), el('span', '', group === 'Pilotage' ? '' : 'Manette'));
      box.append(head);
      for (const a of ACTIONS.filter((x) => x.group === group)) {
        const row = el('div', `k-row${b.keys[a.id].length || Number.isInteger(b.pad[a.id]) ? '' : ' none'}`), keys = el('div', 'k-keys');
        for (let i = 0; i < SLOTS; i++) keys.append(cell('key', a.id, i, b.keys[a.id][i] ? input.keyName(b.keys[a.id][i]) : ''));
        row.append(el('span', 'k-name', a.name), keys);
        row.append(a.pad === false ? el('span') : cell('pad', a.id, 0, buttonName(b.pad[a.id])));
        box.append(row);
      }
      if (group === 'Pilotage') {
        const h = el('div', 'k-row k-head');
        h.append(el('b', '', 'Manches'), el('span'), el('span', '', 'Axe'));
        box.append(h);
        for (const a of AXES) {
          const row = el('div', 'k-row');
          row.append(el('span', 'k-name', a.name), el('div'), cell('axis', a.id, 0, `${b.axes[a.id].axis + 1} ${b.axes[a.id].sign > 0 ? '+' : '−'}`));
          box.append(row);
        }
      }
      cols.append(box);
    }
    const tune = el('div', 'k-tune');
    for (const [k, t] of Object.entries(TUNING)) {
      const c = el('button', '', `${t.name} : ${t.choices.find(([v]) => v === b[k])[1]}`);
      c.dataset.tune = k;
      tune.append(c);
    }
    const reset = el('button', '', this.confirm ? 'Tout remettre par défaut ?' : 'Par défaut'), back = el('button', 'current', 'Retour');
    reset.dataset.reset = '1'; back.dataset.back = '1';
    tune.append(reset, back);
    const ask = wait && (wait.kind === 'key' ? 'Appuyez sur une touche ou un bouton de souris (clic gauche : recliquez la case). Suppr : vider, Échap : annuler'
      : wait.kind === 'pad' ? 'Appuyez sur un bouton de la manette. Suppr : vider, Échap : annuler'
        : `Manche : ${AXES.find((a) => a.id === wait.id).ask}. Échap : annuler`);
    const text = ask ? `${wait.kind === 'axis' ? '' : `${actionName(wait.id)} — `}${ask}` : this.note || (pad ? `Manette : ${pad.id.slice(0, 60)}` : 'Cliquez une case pour la changer. Manette non détectée : appuyez sur un de ses boutons.');
    this.root.replaceChildren(cols, el('div', `k-note${ask ? ' ask' : ''}`, text), tune);
  }

  // applique le résultat de controls.js
  apply(r) {
    if (r.error) this.note = r.error;
    else {
      this.note = !r.from ? '' : this.wait.kind === 'axis' ? `Manches échangés : ${AXES.find((a) => a.id === r.from).name}` : `Retiré de « ${actionName(r.from)} »`;
      this.input.setBindings(r.bindings, true);
      this.onChange();
    }
    this.stop();
  }

  stop() { this.wait = null; this.input.endCapture(); this.show(); }

  begin(kind, id, slot) {
    this.wait = { kind, id, slot }; this.confirm = false; this.note = '';
    this.input.startCapture((e) => this.got(e));
    this.show();
  }

  got(e) {
    const { kind, id, slot } = this.wait, b = this.input.bindings;
    if (e.code === 'Escape') { this.stop(); return; }
    const clear = e.code === 'Delete' || e.code === 'Backspace';
    if (kind === 'key' && e.code) this.apply(clear ? (b.keys[id][slot] ? clearKey(b, id, slot) : { bindings: b }) : setKey(b, id, slot, e.code));
    else if (kind === 'pad' && clear) this.apply(setButton(b, id, null));
    else if (kind === 'pad' && e.button !== undefined) this.apply(setButton(b, id, e.button));
    else if (kind === 'axis' && e.axis !== undefined) this.apply(setAxis(b, id, e.axis, e.sign));
  }

  mouse(e) {
    const c = e.target.closest('.k-slot'), w = this.wait;
    if (!w || w.kind !== 'key') return;
    // le clic gauche ne s'affecte que sur la case en attente : ailleurs, il garde son rôle dans le menu
    const same = c && c.dataset.kind === 'key' && c.dataset.id === w.id && +c.dataset.slot === w.slot;
    if (e.button !== 0 || same) { e.preventDefault(); this.skip = e.button === 0; this.got({ code: `Mouse${e.button}` }); }
  }

  click(e) {
    e.stopPropagation(); // ne ferme pas le menu
    if (this.skip) { this.skip = false; return; }
    const c = e.target.closest('button');
    if (c?.dataset.kind) { this.begin(c.dataset.kind, c.dataset.id, +c.dataset.slot); return; }
    if (this.wait) this.stop();
    if (!c) return;
    if (c.dataset.tune) this.apply({ bindings: cycleTuning(this.input.bindings, c.dataset.tune) });
    else if (c.dataset.reset) {
      if (this.confirm) this.apply({ bindings: defaults() });
      this.confirm = !this.confirm;
      this.show();
    } else if (c.dataset.back) this.close();
  }

  get opened() { return !this.root.classList.contains('hidden'); }
  open() { this.note = ''; this.confirm = false; this.root.classList.remove('hidden'); this.root.parentElement.classList.add('controls-open'); this.show(); }
  close() { if (this.wait) this.stop(); this.root.classList.add('hidden'); this.root.parentElement.classList.remove('controls-open'); }
}

// Aide affichée en bas à gauche pendant le vol, d'après les affectations en cours
export function showHelp(root, input) {
  const { keys, pad } = input.bindings;
  const kbd = (id) => {
    const list = keys[id].map((c) => input.keyName(c));
    return list.map((n) => `<kbd>${n.replace(/[<&]/g, (c) => (c === '<' ? '&lt;' : '&amp;'))}</kbd>`).join(' / ') || '—';
  };
  const withPad = (id, text) => `${kbd(id)} ${text}${Number.isInteger(pad[id]) ? ` <i>(${buttonName(pad[id])})</i>` : ''}`;
  const rows = [
    `${kbd('forward')}${kbd('left')}${kbd('back')}${kbd('right')} se déplacer`,
    `${kbd('up')} monter &nbsp; ${kbd('down')} descendre`,
    `<kbd>Souris</kbd> ou ${kbd('yawLeft')} ${kbd('yawRight')} pivoter &nbsp; <kbd>Molette</kbd> inclinaison max, zoom du VTOL et du tireur en FPV`,
    `${withPad('mode', 'mode STAB / ACRO, ou transition du VTOL')}`,
    `${withPad('view', 'vue poursuite / FPV')} &nbsp; ${withPad('baseView', 'vue depuis la base')}`,
    `${withPad('drop', 'caméra de largage (Mavic, bombardier)')}`,
    `${withPad('sensor', 'capteur jour / nuit IR / thermique, en vue FPV ou largage')}`,
    `${withPad('fire', 'charge / largage / tir / activer le relais / marquer')} &nbsp; <kbd>1</kbd>–<kbd>8</kbd> choix du drone, à la base`,
    `${withPad('guide', "guidage de l'intercepteur, suivi de la cible marquée (VTOL)")}`,
    `${withPad('respawn', 'nouveau drone / recommencer / laisser le VTOL en poste, puis le reprendre à la base')}`,
    `${withPad('menu', 'menu')} &nbsp; ${withPad('panel', "ordre de mission")} &nbsp; ${withPad('help', 'aide')}`,
    `${withPad('replay', 'revoir la dernière frappe')} &nbsp; ${withPad('map', 'grande carte, après une reconnaissance')}`,
    `${withPad('sound', 'son')} &nbsp; ${withPad('ao', 'ombres de contact')}`,
  ];
  root.innerHTML = `<b>Commandes</b> <small>(bouton de manette)</small>${rows.map((r) => `<div>${r}</div>`).join('')}`;
}
