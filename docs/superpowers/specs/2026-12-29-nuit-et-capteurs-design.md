# Nuit et caméras (vision nocturne IR, thermique)

**But.** Jouer de nuit, avec des caméras qui changent la façon de jouer : approche discrète, repérage thermique,
choix du drone plus important.

## Décisions validées
- Choix Jour / Nuit dans le menu, pour le vol libre et toutes les missions.
- Touche T : capteur suivant, en vue FPV et en caméra de largage. La vue poursuite reste une vue normale.
- Thermique en noir et blanc : incendies et tirs blancs ; soldats vivants et véhicules en marche clairs ; véhicules
  à l'arrêt tièdes ; sol et arbres sombres ; morts et épaves qui refroidissent ; fumée presque transparente ;
  feuillages et filets qui masquent.
- Caméra de nuit pour tous les drones ; thermique pour le Mavic et le bombardier seulement.
- La nuit, l'ennemi voit deux fois moins loin.

## Approches
1. *Filtre d'image pour la thermique* : rapide, mais faux (un soldat à l'ombre reste sombre).
2. *Température par objet* (retenue) : chaque matériau reçoit une température ; en mode thermique le shader l'affiche
   à la place de la couleur. Les mêmes programmes servent aux trois capteurs : pas de recompilation au changement.
3. *Second jeu de matériaux échangés à la volée* : écarté (arbres, herbe, sol et objets créés en jeu à dupliquer).

## Choix de réalisation
- `src/night.js` (sans Three.js, testé par `node --test tests/*.test.mjs`) : état jour/nuit, capteurs, règles de portée.
- `src/sensors.js` : uniformes partagés, correctif des shaders, température des objets.
- Nuit : mêmes lumières, atténuées (pas de recompilation). L'IR ajoute un gain et un projecteur à courte portée.
- Occlusion ambiante coupée la nuit et en thermique ; ombres non recalculées en thermique.
- Repérage automatique des objectifs : deux fois moins loin la nuit, sauf en regardant avec la thermique.
- Vue poursuite éclaircie la nuit : elle n'est pas une caméra du drone et doit rester pilotable.
- Au passage à la nuit, la caméra IR est sélectionnée d'office.

## Hors périmètre
Aube et crépuscule, fusées éclairantes, palettes thermiques en couleur, ennemis équipés de vision nocturne.
