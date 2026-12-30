# Graphismes réglables — plan

**Spec :** `docs/superpowers/specs/2026-12-30-graphismes-design.md`

- [x] 1. `src/graphics.js` et `tests/graphics.test.mjs` : niveaux, options, détection, mémorisation, résolution automatique (sans rendu).
- [x] 2. `src/sunShadows.js` : ombres proches et lointaines, calées sur leur grille ; arbres simplifiés dans la carte lointaine.
- [x] 3. `src/water.js` : vagues, reflets.
- [x] 4. Sol simplifié, arbres simplifiés plus tôt, modèles simplifiés au loin (`src/lod.js`), terrain par secteurs, herbe à rayon variable construite par étapes.
- [x] 5. `main.js`, menu, style, README : application à chaud, halo, touche G mémorisée.
- [x] 6. Mesures par niveau sur Iris Xe, captures (jour, nuit, thermique, quatre terrains), changement de niveau en vol.

**Points à surveiller :** réglages mémorisés invalides ; stockage indisponible ; carte inconnue ou masquée par le navigateur ;
jeu limité par le processeur (baisser la résolution ne sert à rien) ; onglet en arrière-plan ; ombres figées en thermique.
