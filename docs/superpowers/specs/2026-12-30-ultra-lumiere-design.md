# Ultra : lumière et atmosphère

**But :** une image plus réaliste en Ultra sur une carte puissante, en gardant au moins 60 i/s en pleine partie.

**Constat (RTX 4050 mobile) :** 144 i/s annoncées par le joueur, sans doute le plafond de l'écran ; la marge réelle reste à mesurer.
Brouillard uniforme, ombres au flou constant, soleil sans nuages, résolution limitée à celle de l'écran.

## Ce qui change à l'image

1. **Atmosphère.** Le brouillard s'éclaircit et se réchauffe vers le soleil. Une brume légère se pose dans les creux et sur la rivière.
   Des rayons de soleil apparaissent entre les arbres et les bâtiments.
2. **Ombres douces.** Nettes au contact de l'objet, plus floues à mesure qu'il s'en éloigne.
3. **Suréchantillonnage.** Image calculée à 150 % puis réduite : feuillages, herbe et câbles plus nets. Sous 55 i/s, il baisse par paliers
   jusqu'à 100 %, jamais en dessous, et remonte quand il y a de la marge.
4. **Ombres de nuages.** Elles glissent sur le terrain avec le vent. Discrètes par temps couvert, marquées par beau temps, absentes sous la
   pluie, dans le brouillard et la nuit.

## Règles

- **Équité :** l'opacité du brouillard actuel ne change pas. La brume ajoute au plus 10 % d'opacité, les ombres de nuages assombrissent le
  soleil d'au plus 70 % (35 % au départ : invisible ; relevé à la demande du joueur, une cible à l'ombre est donc un peu plus sombre en Ultra).
  Ni les règles de repérage, ni la vue des ennemis ne dépendent de ces effets.
- **Capteurs :** aucun de ces effets en thermique ; la nuit, ni rayons ni nuages.
- **Autres niveaux :** Bas, Moyen et Élevé gardent exactement leur image et leur coût actuels.
- **Menu :** quatre options de plus, réglables une à une et à chaud : Atmosphère, Ombres douces, Suréchantillonnage, Nuages. Seul Ultra les active.
  Un réglage personnalisé déjà mémorisé les garde désactivées.

## Réalisation

- **`graphics.js` :** options `air`, `soft`, `ss` et `clouds`. `AutoScale` reçoit ses seuils en paramètres, pour servir aussi au suréchantillonnage.
- **`main.js` :** résolution = min(écran, `scale`) × `ss`, plafonnée à 2 (ou à la valeur actuelle si elle est supérieure).
- **`sensors.js` :** le brouillard de tous les matériaux y passe déjà ; teinte vers le soleil et brume basse s'y ajoutent, pilotées par uniformes.
  Le ciel reçoit la même teinte à l'horizon, sinon une ligne apparaît.
- **`sunShadows.js` :** flou variable (recherche des obstacles, puis filtre) sur la carte proche seulement ; ombres de nuages dans le même shader,
  par un bruit projeté selon la direction du soleil.
- **`sunRays.js` (nouveau) :** passe en demi-résolution qui parcourt la carte d'ombre proche entre la caméra et le décor, placée avant le halo.
  Elle a besoin de la profondeur de l'image anticrénelée : **c'est le principal risque technique, à vérifier en premier.**

## Approches

- **A. Effets ajoutés au moteur actuel — recommandée.** Three.js 0.170 est conservé, chaque effet se coupe séparément.
- **B. Tout en post-traitement.** Un seul fichier, mais la fumée et l'eau transparentes seraient mal brumées, et les ombres douces resteraient à faire ailleurs.
- **C. Passage à WebGPU.** Plus de possibilités, mais tous les shaders du jeu seraient à réécrire.

## Second lot : herbe et fumée

- **Herbe (`blades.js`, option `blades`) :** à moins de 20 m, brins courbés aux mêmes endroits et à la même hauteur que les touffes plates, qui
  prennent le relais au loin ; gazon ras entre elles. Les hautes herbes s'effacent en altitude comme avant : elles ne cachent personne de plus.
- **Fumée (`smokeLight.js`, option `smoke`) :** volutes éclairées par le soleil, fondues au contact du terrain, même opacité moyenne qu'avant.
  Les colonnes projettent une ombre, que les rayons traversent aussi. La coupure reste nette contre les murs et les véhicules.

## Vérification

- Temps GPU mesuré avant et après chaque effet, sur cinq vues fixes : forêt, front avec fumées, rivière, bourg, vue FPV au ras du sol.
- Objectif sur la RTX 4050, à la résolution de l'écran du joueur : moins de 16 ms par image dans les cinq vues, puis en partie réelle.
- Si l'objectif n'est pas tenu : réduire d'abord le suréchantillonnage, puis la finesse des rayons.
- Captures avant / après des cinq vues ; image d'Élevé comparée à l'actuelle, qui doit être identique.
- Tests automatiques : options et niveaux, réglages anciens, seuils du suréchantillonnage, plafond de résolution.

## Hors périmètre

- Nuages mobiles dans le ciel : l'image du ciel reste fixe, seules leurs ombres bougent.
- Textures plus fines, nouveaux modèles, choix automatique d'Ultra pour la RTX 4050.
