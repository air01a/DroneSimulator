# Drone — champ de bataille

Jeu 3D dans le navigateur (Three.js, sans étape de build).

## Lancer

```bash
python3 tools/serve.py
```
puis ouvrir http://localhost:8000. Ce serveur désactive le cache du navigateur, donc chaque modification
est prise en compte au rechargement (`python3 -m http.server` marche aussi, mais garde l'ancienne version en cache).

## Commandes

| Action | Clavier / souris |
|---|---|
| Se déplacer | Z Q S D (AZERTY) / W A S D (QWERTY) |
| Monter / descendre | Espace ou ↑ / Maj ou ↓ |
| Pivoter | souris, ← →, A / E (AZERTY) |
| Mode de vol STAB / ACRO | M (manette : X) |
| Inclinaison max (STAB) | molette |
| Vue poursuite / FPV | V |
| Déclencher la charge | F ou clic gauche (manette : B) |
| Nouveau drone après un crash | Entrée ou R (manette : A) |
| Aide | H |
| Occlusion ambiante (coûteuse) | G |

Manette supportée (mode 2).

## Déroulement

Le drone part posé sur la plateforme de la base (au sud-ouest, carré bleu sur la carte) : Espace pour décoller.
Près du sol, la descente est ralentie pour pouvoir se poser ; un choc trop rapide (sol, maison, arbre, poteau,
épave, mât…) détruit le drone. La liaison radio (`LIAIS.` dans l'OSD) baisse avec la distance à l'antenne de la
base (cercle pointillé sur la carte), quand le relief masque le drone et au nord de la ligne de front (brouillage).
En vue FPV, le retour vidéo se brouille ; si la liaison est perdue, le drone ne répond plus et tombe.

C'est un drone kamikaze : il explose à l'impact, au contact d'un soldat ou sur commande (F). Côté ennemi
(au nord du front, à portée radio de la base) se trouvent des véhicules à l'arrêt, des convois qui circulent
sur les routes et des soldats dans les tranchées.

**Blindage.** Un camion est détruit par un seul drone, un blindé (BTR) en encaisse 2, un char 3. Un impact sur
le toit ou le compartiment moteur, moins protégés, compte double ; une explosion à moins de ~2 m sans contact
ne compte que pour moitié. Un véhicule endommagé fume et son convoi s'arrête ; détruit, ses munitions
détonent, il brûle et devient une épave. Les soldats à moins de ~7 m de l'explosion tombent.

**Riposte.** Un peu plus de la moitié des soldats tirent sur le drone (jusqu'à 150 m, s'ils le voient :
le relief et le parapet des tranchées les masquent), les autres se mettent à couvert. Rafales, balles
traçantes, rechargements ; la précision baisse avec la distance et la vitesse du drone : un drone immobile
près des tranchées est vite touché, un passage rapide l'est rarement. L'OSD affiche `SOUS LE FEU` quand les
balles frôlent le drone et son `ÉTAT` (3 points) : chaque balle au but le rend instable et lui fait perdre
de la poussée, et un coup sur la batterie ou l'électronique l'abat d'un coup.

Les dégâts restent visibles : cratères creusés dans le terrain et sol brûlé, traces de suie sur les murs,
débris, épaves. Le bilan s'affiche dans l'OSD (`DÉTRUITS`) et les épaves apparaissent en croix rouges sur la carte.

## Modèle de vol

Physique de quadricoptère (7 pouces chargé, 2,1 kg, rapport poussée/poids 2,4) : la poussée s'exerce selon l'axe
du drone, qui doit s'incliner pour avancer ; gravité, traînée de l'air, vent et rafales (le drone dérive), inertie
de rotation, réponse des moteurs, effet de sol, turbulences. Le drone garde son élan : pour freiner, il faut
incliner dans l'autre sens. La caméra FPV est fixée au châssis, inclinée vers le haut (réglable à la souris).

- **STAB** (par défaut) : les manches commandent l'inclinaison (40° max, molette) et le cap ; Espace/Maj commandent
  la vitesse verticale (altitude tenue au neutre, descente freinée près du sol).
- **ACRO** : comme un vrai FPV, les manches commandent les vitesses de rotation (l'assiette reste où on la laisse)
  et les gaz sont directs (neutre = vol stationnaire à plat). Exigeant au clavier ; une manette est conseillée.

Poser le drone trop vite (> 4 m/s vertical, > 6 m/s horizontal) ou trop penché le détruit.

## Structure

- `src/terrain.js` : relief, rivière, parcelles, routes, front, tranchées, cratères
- `src/groundMaterial.js` : mélange des textures du sol
- `src/props.js` : emplacement des arbres, villages, épaves, poteaux, dents de dragon
- `src/propMaterial.js` : textures des objets (projection triplanaire)
- `src/trees.js` : arbres procéduraux (essences, niveaux de détail)
- `src/grass.js` : touffes d'herbe autour de la caméra
- `src/models.js` : modèles 3D Sketchfab (drone, sacs de sable, caisses, hérissons tchèques, T-72B3, BTR-80, Oural-4320, soldat animé) — crédits dans `assets/README.md`
- `src/assets.js` : chargement des textures et du ciel HDRI (voir `assets/README.md`)
- `src/effects.js` : fumée, feux, explosions
- `src/gunfire.js` : tirs d'infanterie (traçantes, éclairs de bouche)
- `src/targets.js` : cibles destructibles (véhicules, convois, soldats animés : repos, marche, course, mort) ; `game.debugCam = {pos, at}` dans la console fige la caméra (mise au point)
- `src/damage.js` : traces d'impact sur les murs (les cratères sont dans `terrain.js`)
- `src/base.js` : base de départ (plateforme, sacs de sable, abri, antenne)
- `src/collisions.js` : obstacles (grille spatiale) et surfaces d'atterrissage
- `src/link.js` : qualité de la liaison radio
- `src/drone.js` : modèle, vol, atterrissage et crash du drone
- `src/input.js`, `src/hud.js`, `src/main.js` : commandes, interface, boucle et post-traitement
- `tools/` : serveur de développement, génération des textures de végétation
