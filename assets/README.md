# Ressources

Textures et ciels issus de [Poly Haven](https://polyhaven.com), licence **CC0** (domaine public, aucune attribution requise).

| Fichier | Source |
|---|---|
| textures/sparse_grass_* | https://polyhaven.com/a/sparse_grass |
| textures/withered_grass_* | https://polyhaven.com/a/withered_grass |
| textures/farm_soil_* | https://polyhaven.com/a/farm_soil |
| textures/brown_mud_02_* | https://polyhaven.com/a/brown_mud_02 |
| textures/burned_ground_01_* | https://polyhaven.com/a/burned_ground_01 |
| textures/gravel_road_* | https://polyhaven.com/a/gravel_road |
| textures/sand_01_* (région Moyen-Orient) | https://polyhaven.com/a/sand_01 |
| textures/gravelly_sand_* (région Moyen-Orient) | https://polyhaven.com/a/gravelly_sand |
| textures/dry_ground_rocks_* (région Moyen-Orient) | https://polyhaven.com/a/dry_ground_rocks |
| textures/mud_cracked_dry_03_* (région Moyen-Orient) | https://polyhaven.com/a/mud_cracked_dry_03 |
| textures/sandy_gravel_02_* (région Moyen-Orient) | https://polyhaven.com/a/sandy_gravel_02 |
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
| hdri/sky_clear.hdr | https://polyhaven.com/a/kloofendal_48d_partly_cloudy_puresky (2K) |

`_diff` = couleur, `_nor` = carte de normales (convention OpenGL), résolution 1K.

`foliage/leaf_cluster.png` (rameau feuillu) et `foliage/grass_tufts.png` (atlas de touffes d'herbe)
sont générés à partir de ces textures par `python3 tools/make_foliage.py`.

## Modèles 3D — Sketchfab, licence CC BY 4.0

Licence Creative Commons Attribution 4.0 (https://creativecommons.org/licenses/by/4.0/) : utilisation libre,
y compris commerciale, à condition de créditer l'auteur. Fichiers GLB téléchargés avec textures 1K, non modifiés sauf les `me_*` ;
le jeu les recentre et les met à l'échelle au chargement (`src/core/models.js`), et n'utilise qu'un seul sac du fichier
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
| models/house_ua.glb | « Postsoviet Ukrainian house » — https://sketchfab.com/3d-models/postsoviet-ukrainian-house-728e3581ff724666bc7b5b3304e441e1 (matériau nommé « tripo_material » : probablement généré par IA, non signalé sur la page) | taras.yaremenco |
| models/house_brick.glb | « Simple russia village house » — https://sketchfab.com/3d-models/simple-russia-village-house-df00a09a4fa14d28aad86a86cabe6350 | Nkz (@AhidMikk) |
| models/house_veranda.glb | « Low-poly Brick House » — https://sketchfab.com/3d-models/low-poly-brick-house-ea82ea891829493aadeea889cd473e89 | Vitalii.Sandula |
| models/house_farm.glb | « Rural Brick House with Barn and Chicken Coop » — https://sketchfab.com/3d-models/rural-brick-house-with-barn-and-chicken-coop-4708a315b2ff42d08c55c6f5d5ca7c21 | Vitalii.Sandula |
| models/house_damaged.glb | « Ruined single-floor building. Game model » — https://sketchfab.com/3d-models/ruined-single-floor-building-game-model-18d1d4af0d654fcda2dc8deb2bd82d67 | Вячеслав (@fleshherbal) |
| models/house_ruin.glb | « Ruined Building » — https://sketchfab.com/3d-models/ruined-building-14c79f1a4d8548acb6592072549569ff | Yo.Ri (@grox777) |
| models/house_burnt.glb | « Destroyed house 1 » — https://sketchfab.com/3d-models/destroyed-house-1-15a11987563d4ba68d4fd0aa17aa68bc | Blacker (@Blacker) |
| models/mavic.glb | « Дрон Mavic 3 / Drone Mavic 3 » — https://sketchfab.com/3d-models/mavic-3-drone-mavic-3-4cd812b26a5c4d8e90777db3ebf0db6e | maks_modeller |
| models/hexacopter.glb | « Drone For agriculture (Low Poly) » — https://sketchfab.com/3d-models/drone-for-agriculturelow-poly-b6220a9a99d349d5aa64c8e7edef3758 | Bharat Nagar (@bharat1752nagar) |
| models/wing.glb | « Fixed-Wing drone » — https://sketchfab.com/3d-models/fixed-wing-drone-2bdfe746bbfe47bea86b91924d9b1cef | Hakiem (@malehakim) |
| models/radar_p18.glb | « P-18 Terek Radar (Spoon Rest D) on Ural-4320 » — https://sketchfab.com/3d-models/p-18-terek-radar-spoon-rest-d-on-ural-4320-5958ea3b6776430e9df24e5cb1b2d5bc (page marquée « Generated with AI » ; camion : Oural de Brout) | xFORTUNAx |
| models/d30.glb | « D-30 122 mm howitzer in firing position » — https://sketchfab.com/3d-models/d-30-122-mm-howitzer-in-firing-position-7724ed9091a494ca21673c65fafaf96 (page marquée « Generated with AI ») | renat3846 |
| models/citizens.glb | « Citizen NPC Pack 1 Character Lowpoly Mobile » — https://sketchfab.com/3d-models/citizen-npc-pack-1-character-lowpoly-mobile-711ee48bcf80426bbf98ad01e1b9da1c | 00amza (@00amza) |
| models/cars.glb | « Zhiguli Soviet Cars » — https://sketchfab.com/3d-models/zhiguli-soviet-cars-7c3f4bee5d37401d853d2206dc7859fc | spacelynxcanfly |
| models/buildings.glb | « European Buildings Asset Pack 2 » — https://sketchfab.com/3d-models/european-buildings-asset-pack-2-43bcba64950045d586fd571b46b573f5 | EddyNL |
| models/me_house_large.glb | « Low poly desert builing » — https://sketchfab.com/3d-models/low-poly-desert-builing-b3179b5b68264806b85441eec1dd8da4 | spicybamer |
| models/me_house_brick.glb | « Arab house model » — https://sketchfab.com/3d-models/arab-house-model-83ba2c68075d4d0f862b0069edadb83b | 123a9el |
| models/me_house_small.glb | « Arab house model 2 » — https://sketchfab.com/3d-models/arab-house-model-2-da4172d66b144acbadd9b9e86c39469d | 123a9el |
| models/me_house_arch.glb | « Arabic house 4 » — https://sketchfab.com/3d-models/arabic-house-4-e4069e94d7b64f8da969b2c1adb3e7b3 | Anatoli Sechenikov Vasiliev (@sechela) |
| models/me_houses_pack.glb | « Desert Houses » — https://sketchfab.com/3d-models/desert-houses-86153c62aa684ab1a5e0caeaa0450ca2 | Gunnar Correa (@gunnarcorrea) |

Adaptations faites au chargement (fichiers inchangés) : véhicules fusionnés par matériau, réorientés et mis à
l'échelle réelle, BTR-80 teinté vert olive, croix tactiques blanches du T-72B3 effacées de sa texture, épave de
T-72B (scan) détachée de son socle et assombrie (elle remplace un char détruit),
maisons : grand côté mis à une longueur réelle (9 à 13 m), maison endommagée aussi en version calcinée, épaves = même maillage avec un matériau calciné ; soldat : ses 21
maillages fusionnés en un seul, textures regroupées dans un atlas et éclaircies, 4 animations utilisées
(repos, marche, course, mort). Le soldat est livré dans une archive .zip : seul `source/soldier.glb` est gardé.
Drones : Mavic 3 grisé, pales séparées du maillage pour tourner, largueur et grenade VOG-17 ajoutés ; drone
agricole repeint en vert olive (texture recolorée), mis à l'échelle d'un hexacoptère lourd, hélices animées, rail
de 3 grenades RKG-3 ajouté ; aile volante : extrados camouflé (couleurs par sommet), hélice propulsive ajoutée.
Radar P-18 : tête d'antenne animée (rotation), filet de camouflage ajouté. D-30 : teinté vert, drapeau peint sur
le bouclier effacé de la texture, filet et caisses d'obus ajoutés. Les deux deviennent calcinés une fois détruits.
Habitants (sans squelette dans le fichier) : squelette et animations du soldat adaptés à chaque modèle, buste et bras refaits, doublons teintés.
Habitants et voitures ne sont chargés que sur la carte du bourg.

**Fichiers modifiés** : les cinq maisons `me_*` (région Moyen-Orient) ont leurs textures recompressées en JPEG (1024 px au plus) ; `me_house_brick` a ses matériaux
« specular-glossiness », que Three.js ne lit plus, convertis en matériaux standard ; `me_houses_pack` n'a plus sa roue ni son cube, et ses trois maisons servent séparément.
Dans cette région, les ruines du jeu sont teintées en ocre, et les habitants portent des robes et des coiffes construites par le code (`src/town/garments.js`).

`tools/preview.html?m=<nom>&v=persp|top|side|front` affiche un modèle et sa boîte englobante (outil de mise au point).

## Sons — Freesound, licence CC0

Licence [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) vérifiée sur la page de chaque son le 30/12/2026 : aucune attribution
requise. Fichiers fabriqués à partir des aperçus publics (Ogg) par `python3 tools/make_sounds.py` : découpe, égalisation, mise à niveau, boucles refermées.

| Fichier (sounds/*.ogg) | Source | Auteur |
|---|---|---|
| blast_near_1, blast_far_3 | « Cannon Shot » — https://freesound.org/s/187767/ | qubodup |
| blast_near_2 | « Explosion 2 » — https://freesound.org/s/165910/ | Deganoth |
| blast_near_3 | « Cannon explosion sound 4 » — https://freesound.org/s/621003/ | SamsterBirdies |
| blast_far_1 | « Explosion Test » — https://freesound.org/s/335152/ | Apenguin73 |
| blast_far_2 | « large explosion 1 » — https://freesound.org/s/482993/ | V-ktor |
| rifle_1 | « An AK-47 being shot » — https://freesound.org/s/855841/ | serøutōnin--deprivəd |
| rifle_2 | « An AK-47 being shot » — https://freesound.org/s/855842/ | serøutōnin--deprivəd |
| rifle_3 | « An AK-47 being shot » — https://freesound.org/s/855843/ | serøutōnin--deprivəd |
| cannon_1 | « Autocannon Three Shot Burst » — https://freesound.org/s/854186/ | qubodup |
| cannon_2 | « GUNArtl_69thFieldArtilleryGun01 » — https://freesound.org/s/702245/ | InMotionAudio |
| wind | « Strong Wind Blowing Through Trees » — https://freesound.org/s/646549/ | HECKFRICKER |
| rain | « SuburbRain_OutdoorLoop » — https://freesound.org/s/238431/ | PhilllChabbb |
| drone_fpv | « Tiny Hawk 2 short flight » — https://freesound.org/s/677833/ | Sadiquecat |
| drone_camera | « Dji Mini 3 Idle, Takeoff, Hover, Landing Sound » — https://freesound.org/s/706891/ | DrinkingPeter |
| drone_heavy | « UAS Drone Hover 01 » — https://freesound.org/s/387985/ | DCPoke |
| drone_plane | « 75 Hz Flying Plane Sound Loop » — https://freesound.org/s/607776/ | TheRandomSoundByte2637 |
| drone_scooter | « Scooter engine loop » — https://freesound.org/s/747916/ | Dmitry_mansurev64 |
