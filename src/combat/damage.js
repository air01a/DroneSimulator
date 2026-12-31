// Traces d'impact permanentes sur les murs et obstacles (suie et éclats) : un décalque plaqué sur la face touchée.
// Les cratères au sol sont creusés directement dans le terrain (voir deformCrater dans terrain.js).
import * as THREE from 'three';

function scorchTexture() {
  const N = 256, cv = document.createElement('canvas');
  cv.width = cv.height = N;
  const g = cv.getContext('2d');
  // suie : taches radiales superposées, bord irrégulier
  for (let i = 0; i < 26; i++) {
    const a = Math.random() * 6.28, d = Math.random() * N * 0.18;
    const x = N / 2 + Math.cos(a) * d, y = N / 2 + Math.sin(a) * d, r = N * (0.12 + Math.random() * 0.22);
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, 'rgba(14,12,10,0.55)');
    gr.addColorStop(1, 'rgba(14,12,10,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, N, N);
  }
  // impacts d'éclats
  g.fillStyle = 'rgba(8,8,8,0.9)';
  for (let i = 0; i < 90; i++) {
    const a = Math.random() * 6.28, d = Math.pow(Math.random(), 0.7) * N * 0.45;
    g.beginPath();
    g.arc(N / 2 + Math.cos(a) * d, N / 2 + Math.sin(a) * d, 0.8 + Math.random() * 2.2, 0, 6.28);
    g.fill();
  }
  // cœur arraché, plus sombre
  const gr = g.createRadialGradient(N / 2, N / 2, 0, N / 2, N / 2, N * 0.1);
  gr.addColorStop(0, 'rgba(5,5,5,0.95)');
  gr.addColorStop(1, 'rgba(5,5,5,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, N, N);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class Damage {
  // surfaces : maillages sur lesquels on cherche le mur réellement touché (lancer de rayon)
  constructor(scene, surfaces = []) {
    this.scene = scene;
    this.surfaces = surfaces;
    this.ray = new THREE.Raycaster();
    this.mat = new THREE.MeshStandardMaterial({
      map: scorchTexture(), transparent: true, depthWrite: false, roughness: 1,
      polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
    });
    this.geo = new THREE.PlaneGeometry(1, 1);
    this.marks = [];
  }

  // cherche la paroi devant le point d'explosion (direction : -normale de l'obstacle) et y pose la trace
  // efface les traces faites avec ce matériau
  wipe(mat) {
    this.marks = this.marks.filter((m) => m.material !== mat || (m.removeFromParent(), false));
  }

  // mat : autre trace que la suie
  markAt(pos, normal, size, mat = this.mat) {
    const n = normal.clone().setY(0).normalize();
    this.ray.set(pos.clone().addScaledVector(n, 1.2), n.clone().negate());
    this.ray.far = 4;
    const hit = this.ray.intersectObjects(this.surfaces, false)[0];
    if (!hit || !hit.face) return false;
    const fn = hit.face.normal.clone();
    if (hit.instanceId !== undefined) { // instance (maisons) : orientation propre à l'instance
      const im = new THREE.Matrix4();
      hit.object.getMatrixAt(hit.instanceId, im);
      fn.transformDirection(im);
    }
    fn.transformDirection(hit.object.matrixWorld);
    if (fn.dot(n) < 0) fn.negate();
    this.wallMark(hit.point, fn, size, mat);
    return true;
  }

  // trace sur une face verticale : point d'impact, normale sortante, taille (m)
  wallMark(point, normal, size = 2.6, mat = this.mat) {
    const m = new THREE.Mesh(this.geo, mat);
    m.position.copy(point).addScaledVector(normal, 0.03);
    m.lookAt(m.position.clone().add(normal));
    m.rotateZ(Math.random() * 6.28);
    m.scale.setScalar(size);
    m.receiveShadow = true;
    m.userData.noAO = true;
    this.scene.add(m);
    this.marks.push(m);
    if (this.marks.length > 120) this.scene.remove(this.marks.shift());
  }
}
