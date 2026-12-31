# Drone — champ de bataille

Un simulateur de drones de combat en 3D, jouable directement dans le navigateur. Décollez, trouvez la cible, frappez, et ramenez ce qui peut l'être.

![Un drone FPV kamikaze approche d'un char au ras des herbes](docs/images/fpv.jpg)

- **8 drones** qui se pilotent chacun à leur façon, avec vent, inertie, batterie et liaison radio
- **16 missions**, une campagne à embranchements et un vol libre
- **4 terrains**, en Occident ou au Moyen-Orient, de jour comme de nuit et par tous les temps
- Clavier et souris, ou manette
- Three.js, sans installation de dépendances ni étape de build

## Jouer

```bash
git clone https://github.com/air01a/DroneSimulator.git
cd DroneSimulator
python3 tools/serve.py
```

Ouvrez ensuite http://localhost:8000. Il faut Python 3, un navigateur récent avec WebGL 2 et une connexion Internet (Three.js est chargé depuis un CDN).

| Action | Touche (AZERTY) |
|---|---|
| Se déplacer | Z Q S D |
| Monter / descendre | Espace / Maj |
| Pivoter | souris |
| Vue poursuite / FPV | V |
| Exploser, larguer, tirer, marquer | F ou clic gauche |
| Choisir un drone, à la base | 1 à 8 |
| Nouveau drone, ou laisser le VTOL en station | Entrée |
| Menu / aide | Tab / H |

Tout se reconfigure dans le menu, manette comprise.

## En images

### Repérer

Le VTOL de reconnaissance identifie les cibles à l'image. Laissez-le en station : il tient la carte à jour et suit la cible pendant que vous pilotez un autre drone.

![Vue du VTOL : soldats, blindé et char encadrés en rouge avec leur type](docs/images/reconnaissance.jpg)

| Carte des cibles reconnues | Nuit, caméra thermique |
|---|---|
| ![Grande carte avec les cibles et leur type](docs/images/carte.jpg) | ![Vue thermique de nuit : véhicules et soldats ressortent en clair](docs/images/thermique.jpg) |

### Frapper

Char au blindage épais, canon antiaérien, officier à pied : à chaque cible son drone.

![Un char détruit, ses munitions brûlent en colonne de feu](docs/images/explosion.jpg)

| Bombardier : caméra de largage | Drone tireur : deux balles, une lunette |
|---|---|
| ![Vue verticale sur un char avec le point d'impact prévu](docs/images/largage.jpg) | ![Lunette pointée sur un groupe de soldats](docs/images/lunette.jpg) |

### Changer de décor

| Moyen-Orient | Ville en ruine |
|---|---|
| ![Drone au-dessus de maisons à toit plat, de palmiers et de sable](docs/images/moyen-orient.jpg) | ![Drone au-dessus de maisons détruites, fumée à l'horizon](docs/images/ville.jpg) |

### Identifier avant d'agir

Dans « Cible en ville », un officier en civil se cache parmi les passants. Vous avez son signalement ; ses sosies se promènent aussi.

![Dossier de la cible : photos, signalement et consignes](docs/images/dossier.jpg)

## Les drones

| Drone | Rôle |
|---|---|
| FPV kamikaze | Rapide et nerveux, explose à l'impact |
| Mavic + grenade | Discret et stable, une grenade à larguer |
| Bombardier lourd | Lent et bruyant, trois grenades antichar |
| Aile volante kamikaze | 160 km/h, très longue portée |
| VTOL de reconnaissance | Repère, filme et suit les cibles, sans arme |
| Relais radio | Prolonge la liaison dans les zones brouillées |
| Intercepteur | 215 km/h, contre les drones ennemis |
| Drone tireur | Deux balles, pour toucher une personne sans dégâts autour |

## Les missions

Reconnaissance, radar, dépôt de munitions, brouillage, artillerie, assaut blindé, tireur d'élite, convoi d'un général, vague de drones… La **campagne** enchaîne neuf étapes avec une réserve de drones limitée : à chacune, vous choisissez entre deux missions, et celle que vous laissez de côté a des conséquences.

![Menu : terrain, région, météo, difficulté, graphismes et missions](docs/images/menu.jpg)

## Aller plus loin

- [Manuel](docs/MANUEL.md) : toutes les commandes, les règles, les missions, le modèle de vol et la structure du code
- [Crédits et licences](assets/README.md) des modèles, textures et sons

Tests (Node.js) : `node --test tests/*.test.mjs`

Les captures viennent du jeu en qualité Ultra ; pour certaines, l'affichage de vol est masqué ou la caméra placée à la main. Sur une puce graphique intégrée, choisissez le niveau Bas ou Auto.
