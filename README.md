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
| Caméra de largage (Mavic, bombardier) | C, molette : zoom |
| Choix du drone (posé à la base) | 1 à 4 |
| Déclencher la charge / larguer une grenade | F ou clic gauche (manette : B) |
| Nouveau drone après un crash | Entrée ou R (manette : A) |
| Menu des missions | Tab |
| Ordre de mission (afficher / réduire) | B |
| Aide | H |
| Occlusion ambiante (coûteuse) | G |

Manette supportée (mode 2).

## Déroulement

Au lancement, le menu propose le vol libre ou une mission (Tab y revient en cours de partie).
Il règle aussi la difficulté des tirs ennemis (fantassins et canons ZU-23-2), mémorisée d'une partie à l'autre :
**Facile** (tir 3 × plus dispersé, soit environ 9 × moins de coups au but, réaction 2 × plus lente, portée 70 %),
**Normal** (dispersion × 1,8, environ 3 × moins de coups au but, réaction × 1,4, portée 85 %, réglage par défaut) et
**Difficile** (précision d'origine, très sévère).

Le drone part posé au fond d'une fosse de décollage creusée à côté d'un boyau de communication, une quarantaine
de mètres derrière la tranchée amie (carré bleu sur la carte) : parois en planches, parapet de sacs de sable côté
ennemi, abri enterré de l'équipe sous un filet de camouflage, mât d'antenne bas camouflé au pied d'un bosquet,
véhicule caché sous filet plus en arrière. Espace pour décoller.
Près du sol, la descente est ralentie pour pouvoir se poser ; un choc trop rapide (sol, maison, arbre, poteau,
épave, mât…) détruit le drone. La liaison radio (`LIAIS.` dans l'OSD) baisse avec la distance à l'antenne de la
base (cercle pointillé sur la carte), quand le relief masque le drone et au nord de la ligne de front (brouillage).
En vue FPV, le retour vidéo se brouille ; si la liaison est perdue, le drone ne répond plus et tombe.

C'est un drone kamikaze : il explose à l'impact, au contact d'un soldat ou sur commande (F). Côté ennemi
(au nord du front, à portée radio de la base) se trouvent des véhicules à l'arrêt, des convois qui circulent
sur les routes et des soldats dans les tranchées.

**Blindage.** Un camion est détruit par un seul drone, un blindé (BTR) en encaisse 2, un char 3. Un impact sur
le toit ou le compartiment moteur, moins protégés, compte double ; une explosion à moins de ~2 m sans contact
ne compte que pour moitié. Un véhicule endommagé fume et son convoi s'arrête. Détruit, il explose (onde de
choc, poussière soulevée), ses munitions brûlent en jet de flammes vertical et détonent en chaîne pendant une
dizaine de secondes, puis il reste en feu : flammes, braises, fumée noire et lueur qui éclaire les alentours. Les soldats à moins de ~7 m de l'explosion tombent.

**Riposte.** Un peu plus de la moitié des soldats tirent sur le drone (jusqu'à 150 m, s'ils le voient :
le relief et le parapet des tranchées les masquent), les autres se mettent à couvert. Rafales, balles
traçantes, rechargements ; la précision baisse avec la distance et la vitesse du drone : un drone immobile
près des tranchées est vite touché, un passage rapide l'est rarement. L'OSD affiche `SOUS LE FEU` quand les
balles frôlent le drone et son `ÉTAT` (3 points) : chaque balle au but le rend instable et lui fait perdre
de la poussée, et un coup sur la batterie ou l'électronique l'abat d'un coup.

**Drones.** Posé à la base, on choisit son drone avec les touches 1 à 4 :
1. *FPV kamikaze* : quadri 7 pouces rapide, charge creuse PG-7 qui explose à l'impact.
2. *Mavic + grenade* : petit quadri stable et discret (difficile à toucher), une grenade VOG-17.
3. *Bombardier lourd* : hexacoptère de 10 kg (type « Vampire »), lent, grande portée radio, trois grenades
   antichar RKG-3 (un impact sur le toit d'un char compte double) ; plus gros, il est plus facile à abattre.
4. *Aile volante kamikaze* : lancée à la main depuis la fosse, ~160 km/h, très longue portée, pas de vol
   stationnaire. Espace / Maj : gaz. Deux modes (touche M) :
   - *assisté* (AILE ASSISTÉ) : le manche donne l'inclinaison et la pente, l'aile revient à plat quand on le lâche ;
   - *manuel* (AILE MANUEL) : le manche commande les vitesses de roulis (~260 °/s) et de tangage, rien ne remet
     l'aile à plat ; loopings, tonneaux et vol sur le dos possibles. Vrai modèle aérodynamique (portance selon
     l'incidence, décrochage, traînée induite) ; la caméra poursuite suit la trajectoire et le roulis.
   Poussée limitée (≈ 0,6 fois le poids à l'arrêt, de moins en moins à mesure que la vitesse augmente) : en montée
   l'aile perd vite sa vitesse. Sous ~47 km/h ou au-delà de l'incidence critique elle décroche : le nez tombe, une
   aile s'enfonce, les commandes deviennent molles (« DÉCROCHAGE » clignote dans l'OSD) ; il faut piquer pour
   reprendre de la vitesse.
   Charge de 3 kg, plus puissante que celle du FPV.

Les largueurs ne sont pas des kamikazes : F lâche une grenade, qui tombe en suivant la vitesse du drone.
Aide au largage, dans toutes les vues : la trajectoire prévue de la grenade (pointillés) et la zone d'impact au
sol (anneau rouge : rayon où les soldats sont neutralisés ; disque : rayon d'effet sur un véhicule). La caméra de
largage (C, rappelée au décollage) regarde le sol à la verticale, le haut de l'image vers l'avant du drone ; le
réticule y a la taille réelle de la zone dangereuse et indique le temps de chute (molette : zoom). Il faut
corriger la dérive due au vent et au déplacement. Revenu à la base et posé, le drone est réarmé et sa batterie changée.

**Missions.** Chaque mission place ses objectifs au hasard dans la profondeur ennemie, avec leurs servants.
L'ordre de mission et la liste des objectifs s'affichent en haut à droite ; la zone de recherche est un cercle
orange sur la carte, et un objectif repéré (vu par le drone d'assez près, ou qui ouvre le feu) y apparaît en losange.
- *Radar de surveillance* : camion radar à antenne tournante, caché sous filet quelque part dans la zone.
- *Batterie antiaérienne* : deux ZU-23-2 dans leurs alvéoles. Ils tirent jusqu'à ~900 m sur un drone qu'ils
  voient, par rafales d'obus traçants (dégâts doubles) ; un drone immobile est vite abattu, un drone rapide et
  bas (masqué par le relief ou sous le talus des alvéoles) beaucoup moins. Il faut détruire les deux pièces.
- *Batterie d'artillerie* : trois obusiers D-30 sous filet, qui tirent régulièrement (lueur, poussière) ; un
  impact direct (ou à moins de ~2 m) par pièce.
Le bilan final donne le nombre de drones engagés et la durée.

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
- `src/models.js` : modèles 3D Sketchfab (drones FPV, Mavic 3, hexacoptère et aile volante, sacs de sable, caisses, hérissons tchèques, T-72B3, BTR-80, Oural-4320, épave de T-72B, maisons, soldat animé, radar P-18, obusier D-30) — crédits dans `assets/README.md`
- `src/assets.js` : chargement des textures et du ciel HDRI (voir `assets/README.md`)
- `src/effects.js` : fumée, feux, explosions
- `src/gunfire.js` : tirs d'infanterie et de canons (traçantes, éclairs de bouche)
- `src/drone.js` : les quatre types de drones (modèles, vol des multicoptères et de l'aile volante, largage)
- `src/bombs.js` : grenades larguées (chute balistique, impact, point d'impact prévu)
- `src/weapons.js` : munitions (rayons d'effet, dégâts aux véhicules et objectifs)
- `src/difficulty.js` : niveaux de difficulté des tirs ennemis
- `src/missions.js` : mode mission (radar P-18 et obusiers D-30 téléchargés, ZU-23-2 procédural ; tir antiaérien, repérage, bilan)
- `src/targets.js` : cibles destructibles (véhicules, convois, soldats animés : repos, marche, course, mort) ; `game.debugCam = {pos, at}` dans la console fige la caméra (mise au point)
- `src/damage.js` : traces d'impact sur les murs (les cratères sont dans `terrain.js`)
- `src/base.js` : base de départ dissimulée (fosse de décollage, sacs de sable, abri enterré, filets, antenne)
- `src/collisions.js` : obstacles (grille spatiale) et surfaces d'atterrissage
- `src/link.js` : qualité de la liaison radio
- `src/input.js`, `src/hud.js`, `src/main.js` : commandes, interface, boucle et post-traitement
- `tools/` : serveur de développement, génération des textures de végétation
