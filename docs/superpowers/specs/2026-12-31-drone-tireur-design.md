# Drone tireur — conception

## But
Un quadricoptère réutilisable, armé de deux balles, pour neutraliser **une personne précise** au milieu d'autres. Le défi
est dans la visée : rien ne dit où la balle va tomber. Il sert surtout dans « Cible en ville », et contre les fantassins au front.

## Règles
- Type `gunner`, touche 8. Deux balles ; il se réarme posé à la base. Ce n'est pas un kamikaze : écrasé, il n'explose pas.
- Balle subsonique : 300 m/s, 8 g. Traînée volontairement plus forte que la réalité (0,002 /m), pour que le vent compte.
  À 100 m : environ 0,37 s de vol et 0,65 m de chute.
- La balle hérite de la vitesse du drone : tirer en dérivant décale l'impact.
- Canon dans l'axe du drone pour le cap, réglable en hauteur (−70° à +20°). Un multirotor en vol stationnaire est à plat :
  un canon entièrement fixe ne pourrait pas viser le sol.
- La ligne de visée oscille : un peu en vol stationnaire, plus avec la vitesse, le vent et les dégâts. Le canon oscille avec
  elle : la balle part toujours là où pointe le réticule.
- Recul : le drone est repoussé d'environ 0,9 m/s et la visée saute. 1,6 s entre deux coups.
- Une personne touchée est neutralisée. La balle continue, ralentie de 40 %, et peut toucher **une** personne derrière.
- Murs, arbres et véhicules arrêtent la balle, sans dégâts.
- Impact à moins de 25 m, ou tir à moins de 90 m : les habitants paniquent.

## Visée
Vue FPV + molette : lunette de ×1 à ×20. Manches au neutre, le drone tient sa position. Réticule à repères de chute
(50, 100, 150, 200 m), graduations latérales, distance du point visé. Pas de point d'impact prévu. On ne tire qu'en vue FPV.

## Dotations
« Cible en ville » : 2 FPV, 2 tireurs, 1 VTOL. Un tireur au dépôt, à la batterie antiaérienne, en zone brouillée et au raid,
contre les gardes. Hors « Cible en ville », il ne compte pas comme drone capable de finir la mission.
Campagne : un en réserve au départ, 10 crédits. Les sauvegardes existantes restent valables (zéro tireur en réserve).

## Approches
1. **Balle simulée pas à pas (retenue)** : vol, vent et traversée viennent d'eux-mêmes ; se voit au replay.
2. Tir instantané avec correction calculée : plus simple, mais ni avance sur cible mobile, ni traversée.
3. Réutiliser les grenades : elles explosent, contraire au but.

## Découpage
- `src/combat/ballistics.js` : règles pures (vol, chute, oscillation), testées.
- `src/combat/bullets.js` : balles en vol et impacts.
- `src/ui/scope.js` : lunette (zoom, visée, réticule, télémètre).
- `src/drones/station.js` : tenue de position, partagée avec la caméra du VTOL.
