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
| Mode de vol STAB / ACRO, ou transition du VTOL | M (manette : X) |
| Inclinaison max (STAB) | molette |
| Vue poursuite / FPV | V |
| Capteur : jour, nuit IR, thermique (vue FPV ou largage) | T (manette : LB) |
| Caméra de largage (Mavic, bombardier) | C, molette : zoom |
| Choix du drone (posé à la base) | 1 à 7 |
| Déclencher la charge / larguer une grenade / activer le relais | F ou clic gauche (manette : B) |
| Guidage automatique de l'intercepteur | X (manette : RB) |
| Nouveau drone après un crash, recommencer une mission échouée | Entrée ou R (manette : A) |
| Menu des missions | Tab |
| Ordre de mission (afficher / réduire) | B |
| Couper / remettre le son | N |
| Aide | H |
| Occlusion ambiante (coûteuse) | G |

Manette supportée (mode 2).

## Déroulement

Au lancement, le menu propose le vol libre ou une mission (Tab y revient en cours de partie).
Il règle aussi le **terrain**, mémorisé d'une partie à l'autre. En changer recharge la page et abandonne la partie en cours :
- **Vallée** : rivière, champs bordés de haies, village en ruine sur le front ;
- **Forêt** : collines et bois denses, on vole à couvert mais les cibles sont difficiles à repérer ;
- **Steppe** : grands champs presque plats, peu d'arbres, pas de rivière : on voit loin et on est exposé ;
- **Ville** : agglomération en ruine sur la ligne de front, avec des rues à suivre entre les maisons.

Il règle enfin la difficulté : drones disponibles par mission (voir plus bas), autonomie des batteries et tirs ennemis (fantassins et canons ZU-23-2), mémorisée d'une partie à l'autre :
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

**Batterie.** L'OSD affiche la charge (`BATT.`). Autonomie en Normal, en vol stationnaire (gaz à fond pour l'aile) : FPV 5 min, Mavic 9,
bombardier 7, aile 7, VTOL 12, relais 8, intercepteur 3,5 ; × 1,5 en Facile, × 0,75 en Difficile. Voler vite ou grimper
consomme un peu plus, réduire les gaz en vol d'avion nettement moins. Elle devient jaune, avec un message et deux bips, quand il est temps
de rentrer (calculé selon la distance, pour les drones qui reviennent), puis faible à 20 % et critique à 10 %. À 0 %, le drone ne tombe
pas : il descend à 4 m/s, toujours dirigeable et armé (le VTOL repasse sur ses rotors, l'aile plane moteur coupé). Posé de notre côté
du front, il est récupéré et n'est pas décompté ; côté ennemi, il est perdu. Se poser à la base change la batterie aussitôt. Un relais en poste ne se décharge pas.

**Riposte.** Un peu plus de la moitié des soldats tirent sur le drone (jusqu'à 150 m, s'ils le voient :
le relief et le parapet des tranchées les masquent), les autres se mettent à couvert. Rafales, balles
traçantes, rechargements ; la précision baisse avec la distance et la vitesse du drone : un drone immobile
près des tranchées est vite touché, un passage rapide l'est rarement. L'OSD affiche `SOUS LE FEU` quand les
balles frôlent le drone et son `ÉTAT` (3 points) : chaque balle au but le rend instable et lui fait perdre
de la poussée, et un coup sur la batterie ou l'électronique l'abat d'un coup.

**Drones.** Posé à la base, on choisit son drone avec les touches 1 à 7 :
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
L'aide au largage (point d'impact prévu) n'apparaît que dans la caméra de largage, pas en vue FPV ni en poursuite. La caméra de
largage (C, rappelée au décollage) regarde le sol à la verticale, le haut de l'image vers l'avant du drone ; le
réticule y a la taille réelle de la zone dangereuse et indique le temps de chute (molette : zoom). Il faut
corriger la dérive due au vent et au déplacement. Revenu à la base et posé, le drone est réarmé et sa batterie changée.

**VTOL de reconnaissance** (touche 5). Il décolle et se pose comme un multicoptère ; en vol, M lance la transition (environ 3 s,
à plat et vulnérable) vers le vol d'avion à 130 km/h, et M encore le ramène au vol stationnaire (il s'y remet aussi de lui-même s'il
devient trop lent). Se poser en croisière le détruit. Il n'a pas d'arme, mais repère les objectifs 1,6 fois plus loin, et marque
sur la carte (carrés rouges, dernière position connue) les véhicules ennemis qu'il voit jusqu'à environ 400 m.

**Relais radio** (touche 6). À 30 m de haut au moins, F l'active : il reste en poste et l'on revient à la base choisir un autre
drone. La liaison emprunte alors le meilleur chemin, direct ou par le relais ; ce dernier contourne le relief et résiste d'autant
mieux au brouillage que le drone en est proche (cercle cyan sur la carte : 450 m environ, sous brouillage lourd). Deux relais au plus en même temps. L'ennemi
peut l'abattre : le drone qui en dépend perd alors son signal.

**Intercepteur** (touche 7). Rapide (215 km/h), contre les drones ennemis, suivis par radar et visibles sur la carte.
Un cadre jaune désigne la cible (distance, vitesse de rapprochement ; au bord de l'écran si elle est hors champ), un repère vert le point
à viser pour la croiser. À portée, le cadre devient rouge : X confie le pilotage au guidage, X encore rend la main. Une fusée
de proximité explose seule au passage. Portée du guidage et rayon de la fusée : 550 m et 6 m en Facile, 350 m et 4,5 m en Normal, 220 m et
3 m en Difficile. Le guidage ne contourne ni les arbres ni le relief.

**Missions.** Chaque mission place ses objectifs au hasard dans la profondeur ennemie, avec leurs servants, et
fixe une **dotation par type de drone** (affichée dans le menu et au choix du drone, à la base). Un appareil n'est
décompté que s'il est perdu : ramené à la base et réarmé, il ressert. Un type épuisé n'est plus proposé ; quand il ne
reste plus de drone armé (plus aucun drone en reconnaissance), la mission échoue : Entrée ou R la recommence, Tab ouvre le menu. Le vol libre reste illimité, comme les vols après une victoire.
Le tableau donne la dotation en difficulté Normale. En Facile, chaque nombre est multiplié par 1,5 (arrondi au-dessus) ; en
Difficile, par 0,7 (arrondi, au moins 1). Changer de difficulté en cours de mission ne modifie pas la dotation reçue.
L'ordre de mission et la liste des objectifs s'affichent en haut à droite ; la zone de recherche est un cercle
orange sur la carte, et un objectif repéré (vu par le drone d'assez près, ou qui ouvre le feu) y apparaît en losange.

| Mission | FPV | Mavic | Bombardier | Aile | VTOL | Relais | Intercepteur | Objectif |
|---|---|---|---|---|---|---|---|---|
| Reconnaissance | 1 | 2 | – | – | 1 | – | – | Filmer trois sites (3 s à moins de 120 m, 250 m avec le VTOL, moitié moins la nuit sans thermique) et se poser à la base. Les images d'un drone perdu sont perdues ; détruire un site fait échouer la mission |
| Radar de surveillance | 2 | 1 | – | 1 | 1 | – | – | Camion radar à antenne tournante, caché sous filet quelque part dans la zone |
| Dépôt de munitions | 3 | 2 | 1 | – | 1 | – | – | Trois piles de caisses et d'obus gardées par des fantassins |
| Station de brouillage | 2 | 1 | 1 | – | – | 1 | – | Camion à deux mâts ; retire jusqu'à 20 points de liaison radio à son approche |
| Zone brouillée | 3 | – | 1 | 1 | – | 2 | – | Une station de brouillage lourde et un ZU-23-2 : inaccessible sans relais radio |
| Batterie d'artillerie | 4 | 1 | 1 | 1 | 1 | – | – | Trois D-30 sous filet, qui tirent régulièrement (lueur, poussière) ; un impact direct (ou à moins de ~2 m) par pièce |
| Batterie antiaérienne | 4 | – | 1 | 1 | 1 | – | – | Deux ZU-23-2 dans leurs alvéoles (voir ci-dessous) |
| Poste de commandement | 2 | – | 2 | 2 | 1 | – | – | Abri enterré : quatre impacts directs de FPV ou de RKG-3, ou deux d'aile volante |
| Assaut blindé | 4 | – | 2 | 2 | 1 | – | – | Un char et deux BTR avancent par bonds ; les détruire en moins de 8 minutes. Un véhicule endommagé est immobilisé |
| Raid en profondeur | 5 | 1 | 1 | 2 | 1 | 1 | – | Un radar et une pile de munitions protégés par un ZU-23-2 |
| Chasse aux drones | 1 | – | – | – | – | – | 4 | Abattre deux drones d'observation en orbite au-dessus du front, en moins de 5 minutes |
| Vague d'attaque | 1 | – | – | – | – | – | 7 | Cinq drones d'attaque piquent sur nos lignes l'un après l'autre ; un seul peut passer |

Les ZU-23-2 tirent jusqu'à ~900 m sur un drone qu'ils voient, par rafales d'obus traçants (dégâts doubles) ; un drone
immobile est vite abattu, un drone rapide et bas (masqué par le relief ou sous le talus des alvéoles) beaucoup moins.
Le bilan final donne le nombre de drones perdus et la durée.

Les dégâts restent visibles : cratères creusés dans le terrain et sol brûlé, traces de suie sur les murs,
débris, épaves. Le bilan s'affiche dans l'OSD (`DÉTRUITS`) et les épaves apparaissent en croix rouges sur la carte.

**Campagne.** Elle enchaîne les 12 missions avec une **réserve de drones** conservée de l'une à l'autre et d'une session à l'autre :
un drone perdu l'est définitivement, et toute la réserve est disponible à chaque mission. Tout élément détruit rapporte des crédits, en campagne
comme en vol libre ou en mission à la carte : soldat 1, camion 4, blindé 6, char 10, objectif 5 ; victoire 20 en campagne, 10 à la carte (les
frappes d'une mission de reconnaissance ne rapportent rien). Ils s'échangent dans le menu contre des drones : FPV 6, Mavic et intercepteur 8, relais 10,
bombardier, aile et VTOL 12 (12 appareils au plus par type). Une victoire livre aussi un appareil de chaque type prévu pour la mission suivante.
Après un échec, on recommence la mission avec ce qui reste ; l'état-major complète toujours jusqu'à la dotation « Difficile »,
donc la campagne ne peut pas être bloquée. Après une victoire, Entrée lance la mission suivante. La difficulté fixe la réserve de départ ; le terrain et
le moment se changent librement entre deux missions.

**Bombardement.** Des obus isolés et des salves tombent au hasard autour du front et dans la profondeur ennemie (environ 10 par minute). C'est un décor : ils
creusent des cratères mais ne touchent ni les drones, ni les cibles, et tombent à plus de 90 m du drone.

## Modèle de vol

Physique de quadricoptère (7 pouces chargé, 2,1 kg, rapport poussée/poids 2,4) : la poussée s'exerce selon l'axe
du drone, qui doit s'incliner pour avancer ; gravité, traînée de l'air, vent et rafales (le drone dérive), inertie
de rotation, réponse des moteurs, effet de sol, turbulences. Le drone garde son élan : pour freiner, il faut
incliner dans l'autre sens. La caméra FPV est fixée au châssis, inclinée vers le haut (réglable à la souris).
Celle de l'intercepteur, en STAB, est sur nacelle : l'image ne suit que 25 % de son inclinaison, pour ne pas perdre la cible.

- **STAB** (par défaut) : les manches commandent l'inclinaison (40° max, molette) et le cap ; Espace/Maj commandent
  la vitesse verticale (altitude tenue au neutre, descente freinée près du sol).
- **ACRO** : comme un vrai FPV, les manches commandent les vitesses de rotation (l'assiette reste où on la laisse)
  et les gaz sont directs (neutre = vol stationnaire à plat). Exigeant au clavier ; une manette est conseillée.

Poser le drone trop vite (> 4 m/s vertical, > 6 m/s horizontal) ou trop penché le détruit.

## Nuit et capteurs

Le menu propose de jouer de **jour** ou de **nuit** (choix mémorisé, valable pour le vol libre et les missions). La nuit, les
fantassins et les canons antiaériens engagent le drone deux fois moins loin, et un objectif n'est repéré qu'à demi-distance,
sauf en regardant avec la caméra thermique. La touche T change de capteur en vue FPV et en caméra de largage :
- *Jour* : caméra couleur, presque aveugle la nuit ;
- *Nuit IR* (tous les drones) : lumière amplifiée et projecteur infrarouge à courte portée, image verte et bruitée ;
- *Thermique* (Mavic, bombardier et VTOL) : affiche la température. Soldats et moteurs en marche ressortent en clair, véhicules à
  l'arrêt à peine tièdes, incendies éblouissants ; corps, épaves et tubes de canon refroidissent peu à peu. La fumée est
  presque transparente, mais les feuillages et les filets de camouflage masquent toujours ce qu'il y a dessous.

L'occlusion ambiante est coupée la nuit et en thermique.

## Son

On entend ce qu'entend le **pilote dans sa tranchée**, dans toutes les vues : le retour vidéo d'un drone est muet. Le moteur
s'éloigne et disparaît ; une frappe se voit d'abord, puis son grondement arrive à 343 m/s (environ 1,5 s à 500 m), assourdi et dans la
bonne direction, comme les tirs, les départs d'obusiers et le bombardement. Les drones ennemis s'entendent aussi : ronronnement pour les observateurs,
pétarade grave pour les drones d'attaque, plus aiguë quand ils approchent (effet Doppler). La radiocommande bipe quand le signal devient critique. Tous les sons sont
calculés au lancement (bruit filtré et notes graves), sans fichier audio. Volume dans le menu, mémorisé.

## Structure

- `src/maps.js` : terrains disponibles et leurs paramètres (relief, rivière, front, villages, routes, bois)
- `src/terrain.js` : relief, rivière, parcelles, routes, front, tranchées, cratères
- `src/groundMaterial.js` : mélange des textures du sol
- `src/props.js` : emplacement des arbres, villages, épaves, poteaux, dents de dragon
- `src/propMaterial.js` : textures des objets (projection triplanaire)
- `src/trees.js` : arbres procéduraux (essences, deux niveaux de détail avec fondu progressif selon la distance)
- `src/grass.js` : touffes d'herbe autour de la caméra
- `src/models.js` : modèles 3D Sketchfab (drones FPV, Mavic 3, hexacoptère et aile volante, sacs de sable, caisses, hérissons tchèques, T-72B3, BTR-80, Oural-4320, épave de T-72B, maisons, soldat animé, radar P-18, obusier D-30) — crédits dans `assets/README.md`
- `src/assets.js` : chargement des textures et du ciel HDRI (voir `assets/README.md`)
- `src/effects.js` : fumée, feux, explosions
- `src/gunfire.js` : tirs d'infanterie et de canons (traçantes, éclairs de bouche)
- `src/drone.js` : les sept types de drones (modèles, vol des multicoptères, de l'aile volante et du VTOL, largage)
- `src/battery.js` : autonomie par type, consommation, alertes (testées)
- `src/campaign.js` : campagne (ordre, réserve, crédits, sauvegarde ; testée)
- `src/shelling.js` : bombardement d'ambiance (rythme et points de chute ; testé)
- `src/bombs.js` : grenades larguées (chute balistique, impact, point d'impact prévu)
- `src/weapons.js` : munitions (rayons d'effet, dégâts aux véhicules et objectifs)
- `src/night.js` : jour / nuit, capteurs par drone et règles de portée (tests : `node --test tests/*.test.mjs`)
- `src/sensors.js` : rendu des capteurs (complément de shader commun à tous les matériaux) et température des objets
- `src/difficulty.js` : niveaux de difficulté des tirs ennemis
- `src/missionRules.js` : ordres de mission, dotation en drones, règles (testées)
- `src/missions.js` : mise en place et comportement des objectifs (modèles procéduraux, tir antiaérien, itinéraires des blindés, repérage, bilan)
- `src/targets.js` : cibles destructibles (véhicules, convois, soldats animés : repos, marche, course, mort) ; `game.debugCam = {pos, at}` dans la console fige la caméra (mise au point)
- `src/damage.js` : traces d'impact sur les murs (les cratères sont dans `terrain.js`)
- `src/base.js` : base de départ dissimulée (fosse de décollage, sacs de sable, abri enterré, filets, antenne)
- `src/intercept.js` : aide à l'interception (point de rencontre, guidage, fusée ; testée) ; `src/airTargets.js` : drones ennemis
- `src/soundSynth.js` : fabrication des sons et propagation (testées) ; `src/sound.js` : mixage, moteurs, vent, bips
- `src/collisions.js` : obstacles (grille spatiale) et surfaces d'atterrissage
- `src/link.js` : qualité de la liaison radio, directe ou par un relais
- `src/relay.js` : relais radio en poste (destructibles), choix de la cible des tireurs
- `src/input.js`, `src/hud.js`, `src/main.js` : commandes, interface, boucle et post-traitement
- `tools/` : serveur de développement, génération des textures de végétation
