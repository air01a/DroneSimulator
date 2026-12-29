# Plusieurs terrains

**But.** Varier les parties : le décor était toujours le même. Quatre terrains conçus, chacun avec son caractère.

## Décisions validées
- Choix du terrain dans le menu : Vallée, Forêt, Steppe, Ville. Mémorisé, comme la difficulté.
- **Vallée** : le terrain d'origine, inchangé.
- **Forêt** : collines marquées, bois denses. Vol à couvert, cibles difficiles à repérer.
- **Steppe** : grands champs presque plats, peu d'arbres, pas de rivière. Vue lointaine, forte exposition.
- **Ville** : agglomération en ruine sur le front, rues entre les maisons existantes (pas d'immeubles).
- Changer de terrain recharge la page, revient au menu et abandonne la partie en cours.
- Vol libre et trois missions jouables partout, de jour comme de nuit.

## Approches
1. *Terrains conçus, décrits par des paramètres, page rechargée au changement* (retenue) : simple et sûr.
2. *Terrains tirés au hasard* : nombre illimité, mais tous ressemblants et parfois mal équilibrés.
3. *Reconstruction du monde sans rechargement* : écartée (libérer et recréer décor, collisions, cibles et effets).

## Choix de réalisation
- `src/maps.js` (sans Three.js, testé) : paramètres de chaque terrain, terrain courant, mémorisation.
- `terrain.js`, `props.js` lisent ces paramètres. Aucun tirage aléatoire ajouté ni déplacé pour la Vallée.
- Hors Vallée, la base est placée automatiquement derrière la tranchée amie.

## Hors périmètre
Front orienté autrement, taille de carte différente, nouvelles textures, immeubles, éditeur de cartes.
