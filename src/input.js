// Clavier (touches physiques : fonctionne en AZERTY comme en QWERTY), souris, manette.

const PREVENT = new Set(['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab']);
const DEAD = 0.12;
const dz = (v) => (Math.abs(v) < DEAD ? 0 : (v - Math.sign(v) * DEAD) / (1 - DEAD));

export class Input {
  constructor(dom) {
    this.dom = dom;
    this.keys = new Set();
    this.pressed = new Set();
    this.mdx = 0; this.mdy = 0; this.wheel = 0;
    this.padButtons = [];

    addEventListener('keydown', (e) => {
      if (PREVENT.has(e.code)) e.preventDefault();
      if (!e.repeat) this.pressed.add(e.code);
      this.keys.add(e.code);
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.keys.clear());
    addEventListener('mousemove', (e) => {
      if (document.pointerLockElement === dom) { this.mdx += e.movementX; this.mdy += e.movementY; }
    });
    // clic gauche (souris capturée) : mise à feu de la charge
    addEventListener('mousedown', (e) => { if (e.button === 0 && document.pointerLockElement === dom) this.pressed.add('Mouse0'); });
    addEventListener('wheel', (e) => { this.wheel += Math.sign(e.deltaY); e.preventDefault(); }, { passive: false });
  }

  get locked() { return document.pointerLockElement === this.dom; }

  // Renvoie vrai une seule fois par appui
  consume(code) {
    const p = this.pressed.has(code);
    this.pressed.delete(code);
    return p;
  }

  key(...codes) { return codes.some((c) => this.keys.has(c)) ? 1 : 0; }

  read() {
    const k = (...c) => this.key(...c);
    const s = {
      forward: k('KeyW') - k('KeyS'),
      right: k('KeyD') - k('KeyA'),
      up: k('Space', 'ArrowUp') - k('ShiftLeft', 'ShiftRight', 'ArrowDown'),
      yaw: k('ArrowRight', 'KeyE') - k('ArrowLeft', 'KeyQ'), // positif = vers la droite
      mdx: this.mdx, mdy: this.mdy, wheel: this.wheel,
      toggleView: false, respawn: false, detonate: false, toggleMode: false, nextSensor: false, guide: false,
    };
    this.mdx = this.mdy = this.wheel = 0;

    // Manette, mode 2 : stick gauche = gaz / lacet, stick droit = tangage / roulis
    const pad = navigator.getGamepads ? [...navigator.getGamepads()].find(Boolean) : null;
    if (pad) {
      const [lx = 0, ly = 0, rx = 0, ry = 0] = pad.axes;
      s.up += -dz(ly); s.yaw += dz(lx); s.forward += -dz(ry); s.right += dz(rx);
      const y = pad.buttons[3]?.pressed;
      if (y && !this.padButtons[3]) s.toggleView = true;
      this.padButtons[3] = y;
      const a = pad.buttons[0]?.pressed;
      if (a && !this.padButtons[0]) s.respawn = true;
      this.padButtons[0] = a;
      const b = pad.buttons[1]?.pressed;
      if (b && !this.padButtons[1]) s.detonate = true;
      this.padButtons[1] = b;
      const x = pad.buttons[2]?.pressed;
      if (x && !this.padButtons[2]) s.toggleMode = true;
      this.padButtons[2] = x;
      const lb = pad.buttons[4]?.pressed;
      if (lb && !this.padButtons[4]) s.nextSensor = true;
      this.padButtons[4] = lb;
      const rb = pad.buttons[5]?.pressed;
      if (rb && !this.padButtons[5]) s.guide = true;
      this.padButtons[5] = rb;
    }
    for (const a of ['forward', 'right', 'up', 'yaw']) s[a] = Math.max(-1, Math.min(1, s[a]));
    return s;
  }
}
