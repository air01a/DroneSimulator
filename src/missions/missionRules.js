// Missions : ordres de mission et règles, sans dépendance au rendu (testées dans tests/missions.test.mjs).
// Les objectifs eux-mêmes sont construits et animés dans missions.js.
//
//  id      nom de la méthode de Missions qui place les objectifs
//  hint    résumé affiché dans le menu
//  fleet   dotation en difficulté normale : nombre d'appareils de chaque type (voir fleetFor pour les autres niveaux)
//  limit   temps imparti (s), facultatif
//  deadline, late  libellé du compte à rebours et raison de l'échec quand il est écoulé
//  leaks   drones d'attaque qu'on peut laisser passer
//  first   type de drone préparé au départ (sinon : le dernier choisi)
//  person  la cible est une personne : le drone tireur peut remplir la mission
//  recon   mission d'observation : rien à détruire, images à rapporter à la base
export const MISSIONS = [
  {
    id: 'recon', name: 'Reconnaissance', fleet: { fpv: 1, mavic: 2, bomber: 0, wing: 0, vtol: 1, relay: 0, interceptor: 0, gunner: 0 }, recon: true,
    hint: 'Filmer trois sites et ramener le drone, sans rien détruire',
    brief: 'Trois sites ennemis à identifier (cercles orange). Restez quelques secondes à moins de 120 m de chacun (250 m avec le VTOL), puis '
      + "revenez vous poser à la base : les images d'un drone perdu sont perdues. Ne détruisez aucun site.",
  },
  {
    id: 'radar', name: 'Radar de surveillance', fleet: { fpv: 2, mavic: 1, bomber: 0, wing: 1, vtol: 1, relay: 0, interceptor: 0, gunner: 0 },
    hint: 'Trouver et détruire un radar caché',
    brief: 'Un radar de veille aérienne guide les tirs antiaériens ennemis. Sa position exacte est inconnue : '
      + 'fouillez la zone de recherche (cercle orange sur la carte), repérez-le — son antenne tourne — et détruisez-le.',
  },
  {
    id: 'depot', name: 'Dépôt de munitions', fleet: { fpv: 3, mavic: 2, bomber: 1, wing: 0, vtol: 1, relay: 0, interceptor: 0, gunner: 1 },
    hint: 'Trois piles de munitions gardées par des fantassins',
    brief: 'Un dépôt alimente les batteries du secteur : trois piles de caisses et d\'obus sous filet, gardées par des '
      + 'fantassins qui tirent. Une charge ou une grenade par pile suffit. Gardez vos distances : tout saute.',
  },
  {
    id: 'jammer', name: 'Station de brouillage', fleet: { fpv: 2, mavic: 1, bomber: 1, wing: 0, vtol: 0, relay: 1, interceptor: 0, gunner: 0 },
    hint: 'La liaison radio se dégrade à son approche',
    brief: 'Un camion de guerre électronique brouille nos liaisons : plus vous approchez, plus le signal baisse. Prenez de '
      + 'la hauteur pour garder la vue directe sur la base, trouvez ses mâts et détruisez-le.',
  },
  {
    id: 'blackout', name: 'Zone brouillée', fleet: { fpv: 3, mavic: 0, bomber: 1, wing: 1, vtol: 0, relay: 2, interceptor: 0, gunner: 1 },
    hint: 'Inaccessible sans relais radio : le poster, puis frapper',
    brief: 'Une station de brouillage lourde, gardée par un canon ZU-23-2, coupe toute liaison à moins de 400 m environ. Postez un drone '
      + 'relais en hauteur ({fire} pour l\'activer) entre la base et la zone, puis frappez les deux objectifs. Si le relais est abattu, le signal tombe.',
  },
  {
    id: 'arty', name: "Batterie d'artillerie", fleet: { fpv: 4, mavic: 1, bomber: 1, wing: 1, vtol: 1, relay: 0, interceptor: 0, gunner: 0 },
    hint: 'Trois obusiers D-30 camouflés',
    brief: "Trois obusiers D-30 camouflés pilonnent nos positions. Leurs départs de coup trahissent la batterie : "
      + 'trouvez-la dans la zone indiquée et détruisez les trois pièces (un impact direct par pièce).',
  },
  {
    id: 'sniper', name: "Tireur d'élite", person: true, fleet: { fpv: 3, mavic: 1, bomber: 1, wing: 0, vtol: 1, relay: 0, interceptor: 0, gunner: 1 },
    hint: "Un chasseur de drones isolé, trahi par ses coups de feu",
    brief: "Un tireur d'élite abat nos drones un à un. Il occupe l'un des cinq filets de la zone et en change après quelques tirs. Un drone "
      + 'immobile ou qui vole droit sur lui est une cible facile : bougez, repérez la lueur du coup, puis frappez avant qu\'il ne se déplace.',
  },
  {
    id: 'officer', name: 'Officier en inspection', person: true, fleet: { fpv: 3, mavic: 1, bomber: 0, wing: 0, vtol: 1, relay: 0, interceptor: 0, gunner: 2 }, limit: 600,
    deadline: "fin de l'inspection", late: "l'officier a quitté le secteur",
    hint: 'Un commandant à reconnaître parmi ses hommes, son abri est proche',
    brief: "Un commandant inspecte trois postes à pied, avec son escorte. Il est le seul en casquette, à bandeau rouge. Gardez-le en vue à moins de 110 m "
      + "(176 m avec le VTOL) pour l'identifier. S'il entend un drone, un tir ou une explosion, il court à son abri et n'en ressort qu'au calme.",
  },
  {
    id: 'aa', name: 'Batterie antiaérienne', fleet: { fpv: 4, mavic: 0, bomber: 1, wing: 1, vtol: 1, relay: 0, interceptor: 0, gunner: 1 },
    hint: 'Deux canons ZU-23-2 qui tirent sur le drone',
    brief: 'Deux canons ZU-23-2 protègent le secteur. Ils ouvrent le feu à plusieurs centaines de mètres : '
      + 'approchez à basse altitude, à couvert du relief, et attaquez vite. Détruisez les deux pièces.',
  },
  {
    id: 'bunker', name: 'Poste de commandement', fleet: { fpv: 2, mavic: 0, bomber: 2, wing: 2, vtol: 1, relay: 0, interceptor: 0, gunner: 0 },
    hint: 'Un abri enterré qui résiste à plusieurs impacts',
    brief: 'Un poste de commandement enterré, trahi par ses antennes. La terre et le béton encaissent quatre charges de FPV '
      + 'ou grenades antichar, deux charges d\'aile volante, et seuls les impacts directs comptent. Choisissez bien votre drone.',
  },
  {
    id: 'assault', name: 'Assaut blindé', fleet: { fpv: 4, mavic: 0, bomber: 2, wing: 2, vtol: 1, relay: 0, interceptor: 0, gunner: 0 }, limit: 480,
    deadline: 'assaut', late: 'les blindés ont atteint leur base de départ',
    hint: 'Arrêter un char et deux blindés avant leur assaut',
    brief: 'Un char et deux blindés avancent par bonds vers nos lignes. Un véhicule endommagé est immobilisé, mais il faut '
      + 'détruire les trois. Si un seul atteint sa base de départ avant la fin du temps imparti, la mission échoue.',
  },
  {
    id: 'raid', name: 'Raid en profondeur', fleet: { fpv: 5, mavic: 1, bomber: 1, wing: 2, vtol: 1, relay: 1, interceptor: 0, gunner: 1 },
    hint: 'Radar et dépôt protégés par un canon ZU-23-2',
    brief: 'Un radar et une pile de munitions sous la protection d\'un canon ZU-23-2. Neutralisez d\'abord le canon, ou passez '
      + 'au ras du sol. Les trois objectifs doivent être détruits.',
  },
  {
    id: 'general', name: 'Convoi du général', person: true, fleet: { fpv: 4, mavic: 0, bomber: 1, wing: 1, vtol: 1, relay: 0, interceptor: 0, gunner: 2 },
    deadline: 'arrivée du convoi', late: "le général a rejoint l'arrière",
    hint: 'Trois blindés, un seul transporte le général',
    brief: "Un général regagne l'arrière dans l'un de ces trois blindés : le sien porte deux grandes antennes et un fanion. S'il est seulement "
      + "endommagé, le général en descend et court vers un autre blindé. Attaqué, le convoi accélère. Seul le général compte.",
  },
  {
    id: 'hunt', name: 'Chasse aux drones', first: 'interceptor', fleet: { fpv: 1, mavic: 0, bomber: 0, wing: 0, vtol: 0, relay: 0, interceptor: 4, gunner: 0 }, limit: 300,
    deadline: 'fin du réglage', late: 'les observateurs ont réglé le tir ennemi',
    hint: "Abattre deux drones d'observation avec l'intercepteur",
    brief: "Deux drones d'observation tournent au-dessus du front et règlent le tir ennemi. Décollez avec l'intercepteur, visez le "
      + 'repère vert (point de rencontre), puis {guide} à portée : il se guide seul et explose au passage. Abattez les deux à temps.',
  },
  {
    id: 'swarm', name: "Vague d'attaque", first: 'interceptor', fleet: { fpv: 1, mavic: 0, bomber: 0, wing: 0, vtol: 0, relay: 0, interceptor: 7, gunner: 0 }, leaks: 1,
    hint: "Cinq drones d'attaque visent nos lignes, un seul peut passer",
    brief: "Cinq drones d'attaque arrivent du nord l'un après l'autre et piquent sur nos lignes. Interceptez-les avant : la mission "
      + "échoue si deux passent. Visez le repère vert, puis {guide} à portée pour laisser l'intercepteur se guider.",
  },
];

// Missions à part, hors campagne : elles ont leur propre carte (voir setPlace dans maps.js)
export const SPECIAL = [
  {
    id: 'manhunt', name: 'Cible en ville', special: true, first: 'vtol', fleet: { fpv: 2, mavic: 0, bomber: 0, wing: 0, vtol: 1, relay: 0, interceptor: 0, gunner: 2 },
    hint: 'Un bourg paisible, un officier en civil à identifier, des passants à épargner',
    brief: 'Un officier ennemi se cache en civil dans un bourg.',
  },
];

// Dotation selon la difficulté : plus d'appareils en facile, moins en difficile, mais jamais zéro d'un type prévu
const FLEET_K = { easy: 1.5, normal: 1, hard: 0.7 };
export function fleetFor(def, level) {
  const k = FLEET_K[level] ?? 1, round = k > 1 ? Math.ceil : Math.round;
  return Object.fromEntries(Object.entries(def.fleet).map(([type, n]) => [type, n && Math.max(1, round(n * k))]));
}

export const fleetSize = (fleet) => Object.values(fleet).reduce((a, n) => a + n, 0);

// « 4 FPV · 1 bombardier · 2 ailes volantes » (types épuisés ou absents omis)
const SHORT = { fpv: ['FPV', 'FPV'], mavic: ['Mavic', 'Mavic'], bomber: ['bombardier', 'bombardiers'], wing: ['aile volante', 'ailes volantes'], vtol: ['VTOL', 'VTOL'], relay: ['relais', 'relais'], interceptor: ['intercepteur', 'intercepteurs'], gunner: ['tireur', 'tireurs'] };
export const fleetText = (fleet) => Object.entries(fleet).filter(([, n]) => n > 0).map(([t, n]) => `${n} ${SHORT[t][n > 1 ? 1 : 0]}`).join(' · ');

// appareils encore capables de remplir la mission : armés, ou n'importe lequel en reconnaissance
// Le tireur ne peut rien contre un véhicule ou un ouvrage : il ne compte que si la cible est une personne
const UNARMED = ['vtol', 'relay'];
export const usable = (def, fleet) => Object.entries(fleet).reduce((a, [t, n]) => a + (def.recon || (t === 'gunner' ? def.special || def.person : !UNARMED.includes(t)) ? n : 0), 0);

// type à préparer sur la base : celui demandé s'il en reste, sinon le premier disponible (null : plus rien)
export const pickType = (fleet, type) => (fleet[type] > 0 ? type : Object.keys(fleet).find((t) => fleet[t] > 0) ?? null);

// Progression « par bonds » (0 à 1) du véhicule i d'une colonne qui doit arriver à t = limit :
// à chaque période, le véhicule attend son tour, avance quelques secondes, puis s'arrête.
const BOUND = { period: 24, move: 6, stagger: 3 };
export function boundProgress(t, limit, i = 0) {
  if (t >= limit) return 1;
  const n = limit / BOUND.period, k = Math.floor(t / BOUND.period);
  const u = (t - k * BOUND.period - i * BOUND.stagger) / BOUND.move;
  return Math.min(1, (k + Math.min(1, Math.max(0, u))) / n);
}

// Part du signal perdue à la distance d (m) d'une station de brouillage en marche. Modérée : elle s'ajoute au
// brouillage du front (link.js), et la station doit rester atteignable.
const JAM = { max: 0.2, near: 200, far: 700 };
// station lourde : infranchissable en liaison directe
const HEAVY_JAM = { max: 0.65, near: 450, far: 750 };
export function jamming(d, heavy = false) {
  const j = heavy ? HEAVY_JAM : JAM;
  return j.max * Math.min(1, Math.max(0, (j.far - d) / (j.far - j.near)));
}

// Relais radio : hauteur minimale d'activation (m) ; portée utile sous brouillage lourd (m, cercle de la carte).
// Plus l'émetteur est proche, moins le brouillage pèse sur la liaison (il pèse entièrement à partir de `full` m).
export const RELAY = { minAlt: 30, radius: 450, full: 750 };
export const relayJam = (jam, d) => jam * Math.min(1, d / RELAY.full);

// Reconnaissance : portée (m) et durée d'observation (s) pour identifier un site
export const PHOTO = { range: 120, time: 3 };

// résistance du poste de commandement, en impacts directs d'une charge de FPV
export const BUNKER_HP = 4;
