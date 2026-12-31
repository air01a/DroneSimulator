// Habitants du bourg, un par modèle de assets/models/citizens.glb, dans l'ordre du fichier. Données pures.
//  look : allure commune à plusieurs personnages — les sosies de la cible sont ceux du même groupe
//  hair, top, bottom, detail : ce que la caméra révèle, du moins au plus difficile à voir
//  wear : vêtements ajoutés au modèle (garments.js) ; la description doit dire exactement ce qu'ils montrent
const WEST = [
  { f: false, look: 'costume', hair: 'cheveux noirs courts, sans barbe', top: 'veste de costume grise', bottom: 'pantalon gris', detail: 'cravate noire unie' },
  { f: true, look: 'jupe', hair: 'carré court avec frange', top: 'chemisier blanc', bottom: 'jupe sombre à fleurs', detail: 'escarpins bleu nuit' },
  { f: false, look: 'ouvert', hair: 'cheveux mi-longs, sans barbe', top: 'veste de sport bleu nuit', bottom: 'jogging gris foncé', detail: 't-shirt gris sous la veste' },
  { f: false, look: 'costume', hair: 'cheveux noirs courts, petit bouc', top: 'veste de costume noire', bottom: 'pantalon noir', detail: 'cravate verte à rayures' },
  { f: true, look: 'tailleur', hair: 'cheveux longs', top: 'veste de tailleur grise', bottom: 'jupe droite grise', detail: 'haut blanc sous la veste' },
  { f: false, look: 'pull', hair: 'cheveux mi-longs, barbe', top: 'pull rouge', bottom: 'pantalon gris foncé', detail: 'col de chemise blanc' },
  { f: true, look: 'jupe', hair: 'cheveux mi-longs, sans frange', top: 'chemisier blanc', bottom: 'jupe bleu clair à fleurs', detail: 'chaussures blanches' },
  { f: false, look: 'costume', hair: 'cheveux courts, barbe', top: 'blazer bleu nuit', bottom: 'pantalon beige-gris', detail: 'chemise à carreaux et cravate sombre' },
  { f: true, look: 'jupe', hair: 'cheveux aux épaules', top: 'haut rose pâle à manches courtes', bottom: 'jupe orange', detail: 'fine ceinture' },
  { f: false, look: 'ouvert', hair: 'cheveux mi-longs, moustache et bouc', top: 'chemise verte ouverte', bottom: 'pantalon gris foncé', detail: 't-shirt blanc sous la chemise' },
  { f: false, look: 'pull', hair: 'crâne presque rasé, grisonnant', top: 'chemise bleue', bottom: 'jean noir', detail: 'ceinture grise à grosse boucle' },
  { f: false, look: 'ouvert', hair: 'crâne presque rasé, bouc', top: 'chemise bleu nuit ouverte', bottom: 'pantalon beige', detail: 't-shirt blanc sous la chemise' },
  { f: true, look: 'jupe', hair: 'cheveux aux épaules', top: 'gilet beige', bottom: 'jupe prune', detail: 'motif brodé sur le gilet' },
  { f: true, look: 'tailleur', hair: 'cheveux courts avec frange', top: 'chemise beige', bottom: 'pantalon blanc', detail: 'large ceinture rouge' },
];

// Moyen-Orient : mêmes modèles, mêmes groupes. Coiffes et robes se retrouvent d'un groupe à l'autre ; elles ne désignent personne.
const RED = 0x9c2b26, BLACK = 0x1b1b1e, WHITE = 0xe9e5da, CREAM = 0xdccfae, SAND = 0xb99f74, NAVY = 0x202c48, GREY = 0x75777b, WINE = 0x6d2233, TEAL = 0x1f5f66, GOLD = 0xc79a3a, ROSE = 0xc58a8f, OLIVE = 0x5d6538;
const EAST = {
  0: { hair: 'keffieh rouge et blanc, sans barbe', top: 'longue robe blanche', bottom: 'gilet gris', detail: 'cordon noir sur la coiffe', wear: { robe: WHITE, vest: GREY, scarf: { check: RED }, cord: BLACK } },
  1: { hair: 'voile crème', top: 'tunique bordeaux', bottom: 'longue jupe noire', detail: 'ceinture dorée', wear: { skirt: BLACK, tunic: WINE, veil: CREAM, belt: GOLD } },
  3: { hair: 'keffieh noir et blanc, petit bouc', top: 'longue robe blanche', bottom: 'gilet noir', detail: 'cordon noir sur la coiffe', wear: { robe: WHITE, vest: BLACK, scarf: { check: BLACK }, cord: BLACK } },
  5: { hair: 'calotte blanche, barbe', wear: { cap: WHITE } },
  6: { hair: 'voile noir', top: 'tunique bordeaux', bottom: 'longue jupe noire', detail: 'bordure dorée au bas de la jupe', wear: { skirt: BLACK, tunic: WINE, veil: BLACK, hem: GOLD } },
  7: { hair: 'keffieh blanc uni, barbe', top: 'longue robe beige', bottom: 'gilet bleu nuit', detail: 'cordon doré sur la coiffe', wear: { robe: SAND, vest: NAVY, scarf: { plain: WHITE }, cord: GOLD } },
  8: { hair: 'voile crème', top: 'tunique bleu canard', bottom: 'longue jupe noire', detail: 'ceinture noire', wear: { skirt: BLACK, tunic: TEAL, veil: CREAM, belt: BLACK } },
  9: { detail: 'écharpe à carreaux rouges et blancs', wear: { shawl: { check: RED } } },
  11: { hair: 'calotte noire, bouc', wear: { cap: BLACK } },
  12: { hair: 'voile rose', top: 'tunique bleu canard', bottom: 'longue jupe beige', detail: 'bordure noire au bas de la jupe', wear: { skirt: SAND, tunic: TEAL, veil: ROSE, hem: BLACK } },
  13: { hair: 'voile vert olive', wear: { veil: OLIVE } },
};
export const PEOPLE_OF = { west: WEST, mideast: WEST.map((p, i) => ({ ...p, ...EAST[i] })) };
