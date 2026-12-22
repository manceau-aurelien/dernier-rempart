'use strict';
/* LE DERNIER REMPART — le Médium (22/12/2026, demande d'Aurélien) : la télékinésie. Il saisit les zombies selon leur poids
   (`mass` de ZTYPES : Rampant 0,4 · Rôdeur 1 · Gonflé 1,6 · Brute 4 · boss 30), les tient en l'air, les lance et les écrase.
   Chargé après arbre-major.js. Les pouvoirs sont dans medium.js.
   Toutes les valeurs passent par medStat(clé, niveau) : c'est le seul endroit à retoucher pour équilibrer.
   Les parts de vie (`l_part`, `l_bombe`) se comptent sur la vie des zombies SANS le gonflement des vagues 15 à 20 (Medium.vieRef) :
   sinon un seul lancer nettoierait la vague 20. */

function medStat(k, l) {
  switch (k) {
    // --- débris ---
    case 'd_dmg': return 20 * (1 + (l >= 20 ? 4 : 0.14 * l));
    case 'd_vite': return 0.9 * (l >= 8 ? 0.44 : Math.pow(0.93, l));   // secondes pour qu'un débris parte et revienne
    case 'd_nb': return 3 + l;
    case 'd_perce': return l >= 3 ? 6 : 1 + l;                         // zombies touchés à l'aller, et autant au retour
    case 'd_orbite': return l >= 4 ? 1 : 0.2 * l;                      // part des dégâts d'un débris au repos
    case 'd_recul': return l >= 4 ? 340 : l ? 120 + 40 * l : 0;         // recul donné aux zombies qui le touchent
    // --- emprise ---
    case 'e_poids': return l >= 12 ? 30 : 3 + l;
    case 'e_tenue': return l >= 6 ? 6 : 2 + 0.4 * l;
    case 'e_rech': return l >= 8 ? 1.2 : 4 * Math.pow(0.93, l);
    case 'e_portee': return 260 * (1 + (l >= 5 ? 0.8 : 0.1 * l));
    case 'e_etau': return l >= 8 ? 0.25 : 0.02 * l;                    // part de vie perdue par seconde
    case 'e_chair': return l >= 4 ? 0.5 : 0.1 * l;                     // part des coups arrêtée tant qu'il tient des zombies
    case 'e_crachat': return [0, 2, 4, 8][l];                          // crachats gardés en réserve
    // --- projection ---
    case 'l_part': return l >= 15 ? 0.6 : 0.3 + 0.018 * l;
    case 'l_quilles': return l >= 5 ? 6 : 2 + Math.ceil(l / 2);
    case 'l_mur': return l >= 8 ? 0.5 : 0.2 + 0.03 * l;
    case 'l_bombe': return l >= 4 ? 2.4 : 0.6 + 0.3 * l;               // × la vie de référence du Gonflé
    case 'l_domino': return l >= 3 ? 1.2 : 0.35 * l;                   // étourdissement des percutés (s)
    // --- gravité ---
    case 'v_duree': return l >= 6 ? 4 : 2 + 0.25 * l;
    case 'v_rech': return l >= 6 ? 12 : 19 - l;
    case 'v_rayon': return 160 * (1 + (l >= 6 ? 1 : 0.12 * l));
    case 'v_dens': return l >= 5 ? 0.6 : 0.08 * l;
    case 'v_levit': return l >= 4 ? 1.8 : 5.4 - 0.8 * l;
    case 'v_apes_r': return l >= 8 ? 380 : 230 + 10 * l;
    case 'v_apes_d': return l >= 8 ? 4 : 1.8 + 0.2 * l;
    case 'v_apes_p': return l >= 8 ? 0.45 : 0.14 + 0.02 * l;
    case 'v_apes_c': return l >= 8 ? 28 : 40 - l;
  }
  return 0;
}

// Appelé par computeStats('medium', …) dans data.js, après les réglages communs (armure, esquive, âmes…).
function computeMedium(s, L) {
  s.maxHp = 110 + (L('body_hp') >= 15 ? 400 : 18 * L('body_hp'));
  s.speed = 192 * (1 + (L('body_speed') >= 6 ? 0.35 : 0.04 * L('body_speed')));
  s.regen = L('body_regen') >= 8 ? 5 : 0.38 * L('body_regen');
  s.healChance = 0.012; s.healAmt = 15;
  s.crit = L('d_crit') >= 8 ? 0.5 : 0.05 + 0.035 * L('d_crit');
  s.critMult = L('d_crit') >= 8 ? 2.6 : 2;
  const v = id => medStat(id, L(id));
  const cyc = v('d_vite'), portee = 430;
  s.deb = { dmg: v('d_dmg'), nb: v('d_nb'), cyc, perce: v('d_perce'), portee, vit: portee * 2.1 / cyc, orbite: v('d_orbite'), recul: medStat('d_recul', L('d_orbite')) };
  s.emprise = { poids: v('e_poids'), boss: L('e_poids') >= 12, tenue: v('e_tenue'), cd: v('e_rech'), portee: v('e_portee'), etau: v('e_etau'),
    rayon: Math.min(230, 105 + 7 * v('e_poids')) };
  s.chair = v('e_chair');
  s.crachat = L('e_crachat') ? { max: v('e_crachat'), rayon: [0, 80, 105, 160][L('e_crachat')], mult: [0, 3, 4.5, 7][L('e_crachat')] } : null;
  s.lancer = { part: v('l_part'), quilles: v('l_quilles'), mur: v('l_mur'), bombe: L('l_bombe') ? v('l_bombe') : 0, brutes: L('l_bombe') >= 4,
    domino: v('l_domino'), chaine: L('l_domino') >= 3, vit: 950, dur: 0.5 };
  s.puits = L('v_puits') ? { dur: medStat('v_duree', L('v_puits')), cd: medStat('v_rech', L('v_puits')), force: 120 + 22 * L('v_puits'), boss: L('v_puits') >= 6,
    r: v('v_rayon'), vuln: v('v_dens'), portee: 430 } : null;
  // même clé que la roulade du Soldat : déplacement, invulnérabilité et réseau sont déjà écrits
  s.roll = L('v_levit') ? { cd: v('v_levit'), dist: L('v_levit') >= 4 ? 300 : 230, dur: 0.5, vole: true } : null;
  s.main = L('v_main');
  if (s.main) s.magnet *= 1 + 0.4 * s.main;
  s.apes = L('v_apes') ? { r: medStat('v_apes_r', L('v_apes')), dur: medStat('v_apes_d', L('v_apes')), part: medStat('v_apes_p', L('v_apes')), cd: medStat('v_apes_c', L('v_apes')) } : null;
  // le code commun (visée et attaque automatiques, IA) lit la portée de l'arme en main
  const W = {};
  for (const k of WEAPON_ORDER) W[k] = { unlocked: k === 'pistol', dmg: 0, rate: 1, spread: 0, speed: 900, range: portee, pierce: 0, start: 0, cap: 1, crate: 1 };
  Object.assign(W.pistol, { dmg: s.deb.dmg, rate: s.deb.nb / cyc, count: 1, infinite: true });
  s.weapons = W;
}

CLASSES.medium = {
  name: 'Le Médium', tagline: 'Télékinésie : la horde est son arme',
  desc: 'Il soulève les zombies à distance, les tient en l\'air et les lance sur les autres ou contre les murs. Fragile, il aspire la horde en un point pour toute l\'équipe.',
  color: '#b48cff',
};

{
  const sec = v => fmt(Math.round(v * 10) / 10) + ' s';
  const pct = v => Math.round(v * 100) + ' %';
  const px = v => Math.round(v) + ' px';
  const S = medStat;
  // body_* : mêmes compétences et mêmes formules que le Soldat
  const duSoldat = (id, plus) => { const n = TREES.soldier.byId[id]; return Object.assign({ id, name: n.name, icon: n.icon, max: n.max, desc: n.desc, fx: n.fx }, plus); };
  const T = TREES.medium = {
    branches: [{ name: 'Débris', x: 0.5 }, { name: 'Emprise', x: 3 }, { name: 'Projection', x: 5.4 }, { name: 'Gravité', x: 7.9 }, { name: 'Corps', x: 10.9 }, { name: 'Entraînement', x: 13.2 }],
    nodes: [
      // --- Débris ---
      { id: 'd_dmg', name: 'Gravats', icon: '🪨', max: 20, cost: 9, mult: 1.42, x: 0.5, y: 0,
        desc: 'CLIC GAUCHE : des débris tournent autour de lui, partent sur la cible et reviennent. Ils frappent à l\'aller et au retour. Ils font ici plus de dégâts.',
        fx: l => Math.round(S('d_dmg', l)) + ' de dégâts par débris' },
      { id: 'd_vite', name: 'Rappel', icon: '🔁', max: 8, cost: 14, mult: 1.45, x: 0, y: 1, req: [['d_dmg', 2]],
        desc: 'Les débris volent plus vite et reviennent plus tôt.',
        fx: l => 'Aller-retour en ' + fmt(Math.round(S('d_vite', l) * 100) / 100) + ' s' },
      { id: 'd_nb', name: 'Nuée', icon: '☄️', max: 5, cost: 26, mult: 1.6, ultCost: 5.5, x: 1, y: 1, req: [['d_dmg', 3]],
        desc: 'Davantage de débris tournent autour de lui.',
        fx: l => S('d_nb', l) + ' débris' },
      { id: 'd_crit', name: 'Point faible', icon: '🎯', max: 8, cost: 20, mult: 1.45, x: 0, y: 2, req: [['d_vite', 2]],
        desc: 'Chance de coup critique pour les débris.',
        fx: l => l >= 8 ? '50 % de critique (dégâts ×2,6)' : Math.round(5 + 3.5 * l) + ' % de critique (dégâts ×2)' },
      { id: 'd_perce', name: 'Ferraille', icon: '🔩', max: 3, cost: 50, mult: 1.9, ultCost: 5.5, x: 1, y: 2, req: [['d_nb', 2]],
        desc: 'Les débris traversent plusieurs zombies, à l\'aller comme au retour.',
        fx: l => 'Touche ' + S('d_perce', l) + ' zombie' + (S('d_perce', l) > 1 ? 's' : '') + ' par trajet' },
      { id: 'd_orbite', name: 'Orbite', icon: '🪐', max: 4, cost: 60, mult: 1.6, ultCost: 5.2, x: 1, y: 3, req: [['d_perce', 1]],
        desc: 'Les débris au repos blessent et écartent les zombies qui le touchent. Au rang ultime, ils les repoussent violemment.',
        fx: l => !l ? '—' : pct(S('d_orbite', l)) + ' des dégâts d\'un débris, ' + (l >= 4 ? 'repousse fort' : 'écarte') },

      // --- Emprise ---
      { id: 'e_poids', name: 'Emprise', icon: '✊', max: 12, cost: 10, mult: 1.42, x: 3, y: 0,
        desc: 'CLIC DROIT ou E : soulève les zombies autour du point visé ; un second appui les lance. Rampant 0,4 · Rôdeur 1 · Gonflé 1,6 · Brute 4 · boss 30. Tant qu\'il tient des zombies, ses débris s\'arrêtent.',
        fx: l => 'Soulève un poids de ' + S('e_poids', l) + (l >= 12 ? ' : même un boss, sauf le Titan' : '') },
      { id: 'e_tenue', name: 'Tenue', icon: '⏳', max: 6, cost: 14, mult: 1.48, x: 2.5, y: 1, req: [['e_poids', 1]],
        desc: 'Tient les zombies en l\'air plus longtemps avant de les lâcher.',
        fx: l => 'Tient ' + sec(S('e_tenue', l)) },
      { id: 'e_rech', name: 'Récupération', icon: '🧘', max: 8, cost: 18, mult: 1.46, x: 3.5, y: 1, req: [['e_poids', 2]],
        desc: 'Peut saisir de nouveau plus tôt.',
        fx: l => 'Recharge ' + sec(S('e_rech', l)) },
      { id: 'e_portee', name: 'Longue main', icon: '📡', max: 5, cost: 16, mult: 1.52, x: 2.5, y: 2, req: [['e_tenue', 1]],
        desc: 'Saisit de plus loin.',
        fx: l => px(S('e_portee', l)) + ' de portée' },
      { id: 'e_etau', name: 'Étau', icon: '🗜️', max: 8, cost: 24, mult: 1.48, x: 3.5, y: 2, req: [['e_tenue', 2]],
        desc: 'Broie les zombies tant qu\'il les tient (6 fois moins fort sur les boss).',
        fx: l => !l ? '—' : '−' + pct(S('e_etau', l)) + ' de vie par seconde' },
      { id: 'e_chair', name: 'Bouclier de chair', icon: '🧟', max: 4, cost: 40, mult: 1.6, ultCost: 5.2, x: 2.5, y: 3, req: [['e_portee', 2]],
        desc: 'Les zombies qu\'il tient devant lui prennent une partie des coups à sa place.',
        fx: l => !l ? '—' : '−' + pct(S('e_chair', l)) + ' de dégâts subis quand il tient des zombies' },
      { id: 'e_crachat', name: 'Attrape-crachats', icon: '🟢', max: 3, cost: 50, mult: 1.8, ultCost: 5.2, x: 2.5, y: 4, req: [['e_chair', 1]],
        desc: 'Les crachats d\'acide qui l\'approchent restent en suspens autour de lui, puis repartent avec ses débris.',
        fx: l => !l ? '—' : S('e_crachat', l) + ' crachats en réserve, renvoyés à ×' + fmt([0, 3, 4.5, 7][l]) + ' les dégâts d\'un débris' },

      // --- Projection ---
      { id: 'l_part', name: 'Projection', icon: '🫱', max: 15, cost: 10, mult: 1.42, x: 5.4, y: 0, req: [['e_poids', 1]],
        desc: 'Un zombie lancé frappe ceux qu\'il percute selon sa propre vie : plus il est solide, plus il fait mal. (Le gonflement de vie des vagues 15 à 20 ne compte pas.)',
        fx: l => pct(S('l_part', l)) + ' de la vie du zombie lancé' },
      { id: 'l_quilles', name: 'Quilles', icon: '🎳', max: 5, cost: 24, mult: 1.55, ultCost: 5.2, x: 4.9, y: 1, req: [['l_part', 2]],
        desc: 'Un zombie lancé en percute davantage avant de retomber.',
        fx: l => 'Percute ' + S('l_quilles', l) + ' zombies' },
      { id: 'l_mur', name: 'Écrasement', icon: '🧱', max: 8, cost: 20, mult: 1.47, x: 5.9, y: 1, req: [['l_part', 3]],
        desc: 'Un zombie lancé contre un mur s\'y écrase : murs de la carte, murs de l\'Invocateur, boucliers des gardiens (6 fois moins fort sur les boss).',
        fx: l => 'Perd ' + pct(S('l_mur', l)) + ' de sa vie contre un mur' },
      { id: 'l_bombe', name: 'Bombe vivante', icon: '💥', max: 4, cost: 45, mult: 1.6, ultCost: 5.2, x: 4.9, y: 2, req: [['l_quilles', 2]],
        desc: 'Un Gonflé lancé explose au premier choc, sans blesser les héros. Au rang ultime, les Brutes aussi.',
        fx: l => !l ? 'Les Gonflés lancés gardent leur explosion ordinaire' : 'Explosion : ' + pct(S('l_bombe', l)) + ' de la vie du Gonflé' + (l >= 4 ? ', Brutes comprises' : '') },
      { id: 'l_domino', name: 'Domino', icon: '🁫', max: 3, cost: 70, mult: 1.8, ultCost: 5.5, x: 5.9, y: 2, req: [['l_mur', 3]],
        desc: 'Les zombies percutés sont étourdis et bousculent ceux de derrière. Au rang ultime, ils s\'envolent à leur tour.',
        fx: l => !l ? '—' : 'Étourdit ' + sec(S('l_domino', l)) + (l >= 3 ? ', réaction en chaîne' : '') },

      // --- Gravité ---
      { id: 'v_puits', name: 'Puits de gravité', icon: '🌀', max: 6, cost: 16, mult: 1.6, ultCost: 6, x: 7.4, y: 0,
        desc: 'F : aspire les zombies vers le point visé et les tasse. Au rang ultime, les boss aussi.',
        fx: l => !l ? 'Non débloqué' : sec(S('v_duree', l)) + ', recharge ' + sec(S('v_rech', l)) + (l >= 6 ? ', attire les boss' : '') },
      { id: 'v_rayon', name: 'Horizon', icon: '⭕', max: 6, cost: 20, mult: 1.5, x: 7.4, y: 1, req: [['v_puits', 1]],
        desc: 'Le puits aspire de plus loin.',
        fx: l => px(S('v_rayon', l)) + ' de rayon' },
      { id: 'v_dens', name: 'Densité', icon: '⚫', max: 5, cost: 40, mult: 1.58, ultCost: 5.2, x: 7.4, y: 2, req: [['v_rayon', 2]],
        desc: 'Les zombies pris dans le puits subissent plus de dégâts, de toute l\'équipe.',
        fx: l => !l ? '—' : '+' + pct(S('v_dens', l)) + ' de dégâts subis dans le puits' },
      { id: 'v_levit', name: 'Lévitation', icon: '🪶', max: 4, cost: 20, mult: 1.7, ultCost: 5.2, x: 8.7, y: 0,
        desc: 'ESPACE : s\'élève et passe au-dessus de la horde, intouchable pendant le vol.',
        fx: l => !l ? 'Non débloqué' : (l >= 4 ? 300 : 230) + ' px, recharge ' + sec(S('v_levit', l)) },
      { id: 'v_main', name: 'Main secourable', icon: '🤝', max: 3, cost: 45, mult: 1.8, ultCost: 5, x: 9.2, y: 1, req: [['v_levit', 1]],
        desc: 'Niveau 1 : attire les âmes de plus loin et pousse les caisses vers le Soldat. Niveau 2 : tire à lui un héros à terre. Niveau 3 : le relève à distance.',
        fx: l => ['—', 'Âmes et caisses', '+ tire un héros à terre (420 px)', '+ le relève à distance'][l] },
      { id: 'v_apes', name: 'Apesanteur', icon: '🌌', max: 8, cost: 130, mult: 1.42, ultCost: 5.5, x: 8.1, y: 3, req: [['v_dens', 2], ['v_levit', 1]],
        desc: 'R : tous les zombies autour de lui s\'élèvent, sans défense, puis s\'écrasent au sol (6 fois moins fort sur les boss ; le Titan est trop lourd).',
        fx: l => !l ? 'Non débloqué' : px(S('v_apes_r', l)) + ', ' + sec(S('v_apes_d', l)) + ', −' + pct(S('v_apes_p', l)) + ' de vie à la chute, recharge ' + sec(S('v_apes_c', l)) },

      // --- Corps ---
      duSoldat('body_hp', { cost: 8, mult: 1.42, x: 10.9, y: 0, fx: l => (110 + (l >= 15 ? 400 : 18 * l)) + ' PV maximum' }),
      duSoldat('body_speed', { cost: 15, mult: 1.5, x: 10.3, y: 1, req: [['body_hp', 1]] }),
      duSoldat('body_armor', { cost: 18, mult: 1.5, x: 11.5, y: 1, req: [['body_hp', 2]], name: 'Peau psychique', icon: '🔮' }),
      duSoldat('body_souls', { cost: 20, mult: 1.5, x: 10.3, y: 2, req: [['body_speed', 2]] }),
      duSoldat('body_regen', { cost: 30, mult: 1.55, x: 11.25, y: 2, req: [['body_armor', 2]] }),
      duSoldat('body_dodge', { cost: 50, mult: 1.6, x: 12.2, y: 2, req: [['body_armor', 3]] }),
      duSoldat('body_second', { cost: 1100, mult: 1, x: 11.25, y: 3, req: [['body_regen', 3]] }),

      { id: 'ia_entr', name: 'Entraînement de l\'IA', icon: '🧠', max: 10, cost: 12, mult: 1.45, x: 13.2, y: 0,
        desc: 'Quand ce héros est joué par l\'IA, elle réagit plus vite et oublie moins ses pouvoirs.',
        fx: l => 'Maîtrise de l\'IA : ' + Math.round(invStat('ia', l) * 100) + ' %' },
    ],
  };
  // mêmes règles de coût que les autres arbres (data.js)
  T.byId = {};
  for (const n of T.nodes) { if (n.mult > 1) n.mult += 0.18; n.cost = Math.round(n.cost * (1 + 1.2 * Math.floor(n.y))); T.byId[n.id] = n; }
}
