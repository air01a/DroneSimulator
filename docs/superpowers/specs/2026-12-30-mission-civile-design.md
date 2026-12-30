# Mission « Cible en ville »

But : une mission à part, dans un bourg intact. Identifier une personne d'après son portrait et sa description, la
désigner depuis un drone de reconnaissance, puis l'atteindre avec un kamikaze avant qu'elle ne s'échappe.

Décisions prises avec Erwan
- Hors campagne, scène civile sans destruction ; personnage visé fictif, tiré au hasard parmi les modèles.
- Toucher un passant est une **pénalité** (points et crédits), pas un échec.
- Zoom optique sur le drone de reconnaissance pour analyser les gens de loin ; la désignation est transmise aux kamikazes.
- Modèles Sketchfab (CC BY) : civils et voitures.

Approches envisagées pour le lieu
- Réutiliser la carte Ville : écartée, elle est sur le front (ruines, tranchées, soldats).
- **Cinquième carte dédiée (retenue)** : bourg plat, sans front. Demande un rechargement de page.

Règles
- L'ouïe dépend du drone, de ses gaz, du vent et de la pluie (`manhunt.js`). Alerte, puis panique qui se propage.
- En panique, chacun court vers la porte la plus proche. La cible aussi ; au calme, elle ressort et part en voiture.
  La mission échoue si sa voiture quitte le bourg, ou s'il n'y a plus de kamikaze.
- L'analyse liste ce que voit la caméra (tenue, coiffure, détails) selon la taille à l'image ; elle ne donne jamais le verdict.
- La marque suit la personne tant qu'elle est dehors ; à l'abri, elle reste sur la porte et reprend dès la sortie.
  Elle n'est transmise que si le VTOL vole (piloté ou en poste).
- Le VTOL peut rester en poste en vol stationnaire pendant que le joueur prend un kamikaze. Mission terminée, on le reprend de partout pour le poser.

Campagne
- Quatre routes (`WAYS`) prolongent les rues en courbes douces jusqu'à l'horizon ; le terrain est aplani en travers, sans arbre dessus.
- Départ des drones (`carBase.js`) : voiture garée au bout d'un chemin (`TRACK`), à l'écart des routes.

Fichiers : `townPlan.js` (plan, calculs purs), `town.js` (décor), `manhunt.js` (règles pures), `citizens.js` (squelette,
foule), `spotter.js` (zoom, analyse, désignation). Tests : `tests/manhunt.test.mjs`, `tests/town.test.mjs`.
