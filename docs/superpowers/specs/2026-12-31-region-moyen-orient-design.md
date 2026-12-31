# Région Moyen-Orient — conception

## But
Jouer **les mêmes missions** dans un décor du Moyen-Orient. Un réglage du menu, `Région : Occident / Moyen-Orient`, mémorisé,
qui s'applique aux quatre terrains et à « Cible en ville ». Règles, difficulté et dotations ne changent pas.

## Ce qui change
| Élément | Moyen-Orient |
|---|---|
| Sol | sable, terre sèche, terre craquelée (Poly Haven, CC0) ; parcelles ocre, quelques cultures irriguées |
| Végétation | palmiers et oliviers ; haies plus rares ; herbe clairsemée |
| Maisons | cinq fichiers Sketchfab CC BY (sept gabarits) ; ruines existantes teintées en ocre |
| Lumière | soleil plus chaud, brume de poussière |
| Bourg | mêmes plan et chemins ; immeubles à toit plat construits par le code ; enseignes en arabe |
| Habitants | robes, gilets, keffiehs et voiles ajoutés aux modèles, avec un signalement réécrit pour chacun ; certains gardent une tenue moderne |

La cible reste un officier reconnaissable à **son** signalement (couleurs, coiffe, détail) : passants et sosies portent
les mêmes types de vêtements, la tenue seule n'indique donc rien.

## Contraintes
- La région Occident ne change pas : mêmes tirages aléatoires, mêmes modèles.
- Le monde est construit au chargement : changer de région recharge la page, comme changer de terrain.
- On ne charge que les modèles de la région choisie.
- Les volumes de collision du bourg viennent du plan : les façades occupent exactement ces volumes.

## Approches
1. **Réglage indépendant du terrain (retenu)** : 4 terrains × 2 régions, missions inchangées.
2. Cinquième terrain désertique : plus rapide, mais une seule carte et pas de « Cible en ville ».
3. Seulement les textures : maisons à toit pentu et feuillus sur du sable, peu crédible.

## Découpage
- `src/world/region.js` : région choisie, palettes et réglages (données pures, testées).
- `src/world/palms.js` : palmier et olivier.
- `src/town/desertTown.js` : façades du bourg.
- `src/town/garments.js` : vêtements ; `src/missions/people.js` : signalements par région.
