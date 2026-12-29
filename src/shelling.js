// Bombardement d'ambiance : obus isolés et salves qui tombent au hasard autour du front. Un décor : aucun dégât, ni au
// drone, ni aux cibles. Sans dépendance au rendu (testé dans tests/shelling.test.mjs).

const rr = (a, b, R) => a + (b - a) * R();

export class Shelling {
  // front(x) : z de la ligne de front ; free(x, z) : point dégagé, loin du drone, de la base et des cibles ; fire(x, z, k) : obus de taille k
  constructor({ front, free, fire, random = Math.random }) {
    Object.assign(this, { front, free, fire, R: random });
    this.next = 4;       // s avant le prochain obus isolé
    this.salvo = 25;     // s avant la prochaine salve
    this.queue = [];     // obus en l'air : { t, x, z, k }
  }

  // deep : tirer aussi dans la profondeur ennemie
  spot(deep, near = null) {
    const { R } = this;
    for (let i = 0; i < 25; i++) {
      const x = near ? near.x + rr(-55, 55, R) : rr(-650, 650, R);
      const z = near ? near.z + rr(-35, 35, R) : this.front(x) + (deep && R() < 0.3 ? rr(-450, -190, R) : rr(-95, 80, R));
      if (this.free(x, z)) return { x, z };
    }
    return null;
  }

  update(dt, deep = true) {
    const { R } = this;
    this.next -= dt; this.salvo -= dt;
    if (this.next <= 0) {
      this.next = rr(5, 18, R);
      const p = this.spot(deep);
      if (p) this.queue.push({ ...p, t: 0, k: rr(1.9, 2.8, R) });
    }
    if (this.salvo <= 0) {
      this.salvo = rr(45, 100, R);
      const c = this.spot(deep);
      let t = 0;
      for (let n = c ? Math.floor(rr(4, 9, R)) : 0; n > 0; n--) {
        const p = this.spot(deep, c);
        t += rr(0.4, 2, R);
        if (p) this.queue.push({ ...p, t, k: rr(2, 3.4, R) });
      }
    }
    // un obus par image au plus ; le drone a pu s'approcher entre-temps : on revérifie
    for (const s of this.queue) s.t -= dt;
    const i = this.queue.findIndex((s) => s.t <= 0);
    if (i < 0) return;
    const [s] = this.queue.splice(i, 1);
    if (this.free(s.x, s.z)) this.fire(s.x, s.z, s.k);
  }
}
