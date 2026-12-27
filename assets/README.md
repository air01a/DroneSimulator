# Ressources

Toutes issues de [Poly Haven](https://polyhaven.com), licence **CC0** (domaine public, aucune attribution requise).

| Fichier | Source |
|---|---|
| textures/sparse_grass_* | https://polyhaven.com/a/sparse_grass |
| textures/withered_grass_* | https://polyhaven.com/a/withered_grass |
| textures/farm_soil_* | https://polyhaven.com/a/farm_soil |
| textures/brown_mud_02_* | https://polyhaven.com/a/brown_mud_02 |
| textures/burned_ground_01_* | https://polyhaven.com/a/burned_ground_01 |
| textures/gravel_road_* | https://polyhaven.com/a/gravel_road |
| textures/damaged_plaster_* | https://polyhaven.com/a/damaged_plaster |
| textures/red_brick_03_* | https://polyhaven.com/a/red_brick_03 |
| textures/asbestos_sheet_* | https://polyhaven.com/a/asbestos_sheet |
| textures/concrete_wall_003_* | https://polyhaven.com/a/concrete_wall_003 |
| textures/wood_planks_grey_* | https://polyhaven.com/a/wood_planks_grey |
| textures/green_metal_rust_* | https://polyhaven.com/a/green_metal_rust |
| textures/rusty_metal_02_* | https://polyhaven.com/a/rusty_metal_02 |
| textures/bark_brown_02_* | https://polyhaven.com/a/bark_brown_02 |
| textures/corrugated_iron_* | https://polyhaven.com/a/corrugated_iron |
| foliage/island_tree_02_leaves_* | feuilles de https://polyhaven.com/a/island_tree_02 |
| foliage/tree_small_02_leaves_* | feuilles de https://polyhaven.com/a/tree_small_02 (non utilisées pour l'instant) |
| foliage/grass_* | https://polyhaven.com/a/grass_medium_01 (couleur sèche, verte, transparence) |
| hdri/sky.hdr | https://polyhaven.com/a/overcast_soil_puresky (2K) |

`_diff` = couleur, `_nor` = carte de normales (convention OpenGL), résolution 1K.

`foliage/leaf_cluster.png` (rameau feuillu) et `foliage/grass_tufts.png` (atlas de touffes d'herbe)
sont générés à partir de ces textures par `python3 tools/make_foliage.py`.

## Modèles 3D — Sketchfab, licence CC BY 4.0

Licence Creative Commons Attribution 4.0 (https://creativecommons.org/licenses/by/4.0/) : utilisation libre,
y compris commerciale, à condition de créditer l'auteur. Fichiers GLB téléchargés avec textures 1K, non modifiés ;
le jeu les recentre et les met à l'échelle au chargement (`src/models.js`), et n'utilise qu'un seul sac du fichier
« Sandbags », répété en instances.

| Fichier | Modèle | Auteur |
|---|---|---|
| models/sandbags.glb | « Sandbags » — https://sketchfab.com/3d-models/sandbags-8cda4370170746d393aa311a7c080c50 | Evan (@Evanz) |
| models/fpv_drone.glb | « FPV kamikaze drone Low-poly » — https://sketchfab.com/3d-models/fpv-kamikaze-drone-low-poly-87f5bbb5b08641b782bc084ddd4082a7 | Kvasovich |
| models/hedgehog.glb | « Rusted Czech Hedgehog » — https://sketchfab.com/3d-models/rusted-czech-hedgehog-cfa712e8851a4881989ea890bfc6910e | Kane Griffiths (@GrostyBoi) |
| models/ammo_crate.glb | « Old Ammo Crate » — https://sketchfab.com/3d-models/old-ammo-crate-320d935472354cc79590bc35ade9d855 | Geoffroy.Sainte.Catherine |
| models/soldier.glb | « Modern Army Soldier with +24 pro Animations » — https://sketchfab.com/3d-models/modern-army-soldier-with-24-pro-animations-37566d930fa7404f87847b7fca8dca97 | abdlilah ben (@m152027350) |
| models/t72b3.glb | « T-72B3 Main Battle Tank » — https://sketchfab.com/3d-models/t-72b3-main-battle-tank-dfe130dfce724c30958cec51f2bd86b7 (page marquée « Generated with AI ») | Muhamad Mirza Arrafi (@MirzaArrafiERV_45) |
| models/btr80.glb | « BTR 80 » — https://sketchfab.com/3d-models/btr-80-004c8509eb1e4aad8093eba9b4707e79 | Brout (@davidbroutian) |
| models/ural.glb | « Ural 4320 » — https://sketchfab.com/3d-models/ural-4320-f953c51a5dbc4a15949f4dcc0905c4e8 | Brout (@davidbroutian) |
| models/wreck_t72b.glb | « Destroyed Russian tank T-72b Low Poly » — https://sketchfab.com/3d-models/destroyed-russian-tank-t-72b-low-poly-6245b762214a4ee5a25b499169f384b5 | lil_bentley (@lil_bentley) |

Adaptations faites au chargement (fichiers inchangés) : véhicules fusionnés par matériau, réorientés et mis à
l'échelle réelle, BTR-80 teinté vert olive, croix tactiques blanches du T-72B3 effacées de sa texture, épave de
T-72B (scan) détachée de son socle et assombrie (elle remplace un char détruit), épaves = même maillage avec un matériau calciné ; soldat : ses 21
maillages fusionnés en un seul, textures regroupées dans un atlas et éclaircies, 4 animations utilisées
(repos, marche, course, mort). Le soldat est livré dans une archive .zip : seul `source/soldier.glb` est gardé.

`tools/preview.html?m=<nom>&v=persp|top|side|front` affiche un modèle et sa boîte englobante (outil de mise au point).
