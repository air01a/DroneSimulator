# Ultra : lumière et atmosphère — plan

**Spec :** [2026-12-30-ultra-lumiere-design.md](../specs/2026-12-30-ultra-lumiere-design.md). Exécution directe, dans la session, sans commit.

**Contraintes :** Three.js 0.170 ; Bas, Moyen et Élevé inchangés ; brume ≤ 10 % d'opacité ajoutée ; nuages ≤ 35 % ; rien en thermique ;
ni rayons ni nuages la nuit ; moins de 16 ms de GPU par image sur la RTX 4050 ; réglages applicables à chaud.

**À surveiller :** réglage personnalisé d'avant (options absentes → 0) ; écran à densité 2 ; caméra face au soleil ou hors de la carte d'ombre ;
changement de niveau en vol ; passage jour / nuit / thermique avec les effets actifs.

- [x] **0. Mesures de référence.** Cinq vues fixes, temps GPU et captures, en Élevé et en Ultra. Vérifier la profondeur d'une cible anticrénelée.
- [x] **1. Réglages** (`graphics.js`, tests). Options `air`, `soft`, `ss` (1 / 1.25 / 1.5), `clouds`. `new AutoScale({ slow, smooth, min })`,
  valeurs actuelles par défaut. `pixelRatio(o, dpr, k)` : `min(dpr, scale)`, puis × `ss`, plafonnée à `max(2, valeur sans ss)`.
- [x] **2. Atmosphère** (`atmosphere.js` : uniformes partagées et GLSL ; `sensors.js` ; ciel dans `main.js`).
- [x] **3. Ombres douces et nuages** (`sunShadows.js`), par uniformes, sans recompilation.
- [x] **4. Rayons** (`sunRays.js`) : `class SunRays extends Pass`, demi-résolution, avant le halo.
- [x] **5. Branchement** (`main.js`), suréchantillonnage automatique en Ultra.
- [x] **6. Vérification** : tests, mesures et captures après, Élevé identique, partie réelle, README.
