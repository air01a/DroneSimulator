# Graphismes réglables

**But :** de plus belles images sur un PC avec carte graphique, un jeu fluide sur un PC sans.

**Constat (Iris Xe, 1920×1080, vol libre) :** 12 à 16 i/s avec les réglages d'origine, en dur. Occlusion ambiante ≈ 20 ms, ombres ≈ 7 ms,
pixels ≈ 35 ms, sommets et processeur ≈ 25 ms (dont 698 000 triangles de hérissons antichars).

**Décisions validées**
- Menu : Graphismes Auto / Bas / Moyen / Élevé / Ultra, mémorisé ; options détaillées réglables une à une.
- Auto : niveau de départ selon la carte détectée ; sous 45 i/s, la résolution baisse, puis remonte si possible.
- Élevé et Ultra : ombres jusqu'à 400 et 800 m, halo des feux et explosions, eau animée (reflets en Ultra), herbe plus loin.
- Équité : ni la vue des ennemis, ni les obstacles, ni la présence des arbres ne dépendent du niveau.

**Approches :** (1) réglages appliqués à chaud au moteur actuel — retenue ; (2) rechargement de page à chaque changement — plus simple,
mais la partie est perdue ; (3) autre moteur ou lancer de rayons — trop lourd pour le gain.

**Hors périmètre :** textures plus fines, nouveaux modèles.
