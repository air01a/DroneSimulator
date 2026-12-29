# Plusieurs terrains — plan

**Spec :** `docs/superpowers/specs/2026-12-29-plusieurs-terrains-design.md`

**Contrainte globale :** la Vallée reste identique au bit près (hauteurs, couleurs, collisions statiques, repères de carte).

- [x] 1. `src/maps.js` et `tests/maps.test.mjs` : `MAPS`, `map` (terrain courant), `setMap(key)`, `mapKey(saved)`.
- [x] 2. `terrain.js` : relief, rivière facultative, front, base, parcelles, villages, rues et routes lus dans `map`.
- [x] 3. `props.js` : densité des haies et des bois, îlots de ville, incendies, épaves dans les rues.
- [x] 4. Menu : rangée « Terrain », rechargement au changement. README.
- [x] 5. Vérification dans le navigateur, par terrain : empreinte de la Vallée, emplacements de mission, liaison radio,
  base reliée à la tranchée, fréquence d'images, captures, changement depuis le menu.

**Points à surveiller :** valeur mémorisée inconnue (retour à la Vallée) ; mission sans emplacement libre en forêt ;
liaison coupée par les collines ; arbres sur les routes ; maisons sur les carrefours.
