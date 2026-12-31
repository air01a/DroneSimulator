// Dossier de la cible, montré avant la mission civile : photos prises sur le personnage du jeu, signalement, habitudes, règles.
import * as THREE from 'three';
import { makePerson } from '../town/peopleRig.js';
import { PENALTY, ZOOM, describePerson } from './manhunt.js';

// Deux photos du personnage n° `index` (visage, en pied), sous forme d'images
export function photos(kit, index) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  const scene = new THREE.Scene(), p = makePerson(kit.people[index]), H = kit.people[index].height;
  scene.background = new THREE.Color(0x8d9698);
  scene.add(p.object, new THREE.HemisphereLight(0xffffff, 0x8a8478, 2.6));
  const key = new THREE.DirectionalLight(0xfff2e0, 2.4);
  key.position.set(-1.5, 2.6, -3);
  scene.add(key);
  const shot = (w, h, dist, y, side, fov) => {
    renderer.setSize(w, h, false);
    const cam = new THREE.PerspectiveCamera(fov, w / h, 0.05, 20);
    cam.position.set(side * dist, y + 0.02, -Math.sqrt(1 - side * side) * dist);
    cam.lookAt(0, y, 0);
    renderer.render(scene, cam);
    return renderer.domElement.toDataURL('image/jpeg', 0.88);
  };
  const out = { face: shot(300, 360, 1.5, H * 0.925, 0.12, 17), full: shot(200, 360, 5, H * 0.5, 0.3, 23) };
  p.object.traverse((o) => { if (o.isMesh) { o.material.dispose(); o.skeleton.dispose(); } });
  renderer.dispose(); renderer.forceContextLoss();
  return out;
}

export class Dossier {
  constructor(root, onStart) {
    this.root = root;
    root.addEventListener('click', (e) => { if (e.target.closest('button')) onStart(); });
  }
  get open() { return !this.root.classList.contains('hidden'); }
  hide() { this.root.classList.add('hidden'); }

  // plan : distribution de la mission ; pics : photos ; fleet : texte de la dotation ; key : nom d'une commande
  show({ plan, traits, pics, fleet, key }) {
    const rows = [
      `<b>1. Repérer.</b> Décollez avec le VTOL, montez à 80 m ou plus et restez à plus de 100 m des gens : au-delà, ils ne l'entendent pas. Vue FPV (${key('view')}), puis <b>molette</b> pour zoomer jusqu'à ×${ZOOM.max}.`,
      `<b>2. Identifier.</b> L'analyse décrit la personne au centre de l'image, sans dire si c'est la bonne : des sosies se promènent. ${key('fire')} : marquer, ${key('guide')} : la caméra la suit.`,
      `<b>3. Frapper.</b> ${key('respawn')} laisse le VTOL en poste et vous rend un drone armé à la base : <b>tireur</b> (touche 8, deux balles, rien autour n'est touché si vous visez juste) ou <b>FPV</b> (touche 1, tout ce qui est à moins de 5 m). La personne marquée est visible de tous vos drones tant que le VTOL vole. Une fois la mission terminée, reprenez-le pour le poser.`,
      `<b>Attention.</b> Au bruit d'un drone, tout le monde court s'abriter. La cible court jusqu'à un bâtiment sûr, puis ressort et s'enfuit en voiture. Passant touché : −${PENALTY.bystander} points sur 100.`,
    ];
    this.root.innerHTML = `<div class="d-card"><div class="d-top">DOSSIER — CIBLE EN VILLE</div>
      <div class="d-body"><div class="d-pics"><img alt="Visage de la cible" src="${pics.face}"><img alt="La cible en pied" src="${pics.full}"></div>
      <div class="d-text"><h2>« ${plan.name} »</h2><p>Officier ennemi, en civil.</p><p>${describePerson(traits)}</p><p>Dernier renseignement : ${plan.habit.text}.</p></div></div>
      ${rows.map((r) => `<p class="d-rule">${r}</p>`).join('')}
      <div class="d-foot"><span>${fleet}</span><button>Commencer</button></div></div>`;
    this.root.classList.remove('hidden');
    this.root.querySelector('button').focus({ preventScroll: true });
  }
}
