'use strict';
/* LE DERNIER REMPART — le Major (19/12/2026, demande d'Aurélien) : un chef de groupe, faible seul, fort de sa troupe.
   Cinq arbres : le sien et un par invocation (soldat, cogneur, gardien, soigneur). Chargé après arbre-invocateur.js.
   Chaque invocation améliore séparément sa durée, sa recharge, sa vie et ses talents propres. La recharge part dès l'invocation :
   si elle est plus courte que la durée, plusieurs exemplaires se battent en même temps (pas de limite de nombre).
   Toutes les valeurs passent par majStat(clé, niveau) : c'est le seul endroit à retoucher pour équilibrer. */

// Ordre = touches 1 à 4 ; a.tr dans R.allies = rang dans cette liste + 1 (0 : soldat d'une carte de l'Invocateur)
const TROUPES = [
  { id: 'soldat', pre: 's', nom: 'Soldat', icone: '🔫', couleur: '#8fbf6a', r: 13 },
  { id: 'cogneur', pre: 'c', nom: 'Cogneur', icone: '👊', couleur: '#e08a4a', r: 16 },
  { id: 'gardien', pre: 'g', nom: 'Gardien', icone: '🛡️', couleur: '#7fa8d8', r: 20 },
  { id: 'soigneur', pre: 'h', nom: 'Soigneur', icone: '➕', couleur: '#f0f0f0', r: 13 },
];

function majStat(k, l) {
  switch (k) {
    // --- soldat ---
    case 's_duree': return 20 + (l >= 8 ? 28 : 2.5 * l);
    case 's_rech': return l >= 10 ? 9 : 28 * Math.pow(0.91, l);
    case 's_vie': return 90 * (1 + (l >= 10 ? 4 : 0.25 * l));
    case 's_dmg': return 15 * (1 + (l >= 15 ? 6 : 0.22 * l));
    case 's_cad': return 3 * (1 + (l >= 8 ? 1.4 : 0.1 * l));
    case 's_perce': return l >= 3 ? 5 : l;
    case 's_gren': return l >= 4 ? 3.5 : 9 - l;             // secondes entre deux grenades
    // --- cogneur ---
    case 'c_duree': return 20 + (l >= 8 ? 25 : 2.2 * l);
    case 'c_rech': return l >= 10 ? 11 : 32 * Math.pow(0.915, l);
    case 'c_vie': return 260 * (1 + (l >= 10 ? 4.5 : 0.28 * l));
    case 'c_dmg': return 42 * (1 + (l >= 15 ? 6.5 : 0.24 * l));
    case 'c_cad': return 1.5 * (1 + (l >= 8 ? 1 : 0.08 * l));
    case 'c_portee': return 66 * (1 + (l >= 5 ? 0.6 : 0.08 * l));
    case 'c_recul': return l >= 4 ? 1 : 0.2 * l;            // étourdissement (s)
    case 'c_vol': return l >= 4 ? 0.02 : 0.004 * l;         // part de sa vie rendue par zombie touché
    case 'c_onde': return l >= 3 ? 3 : 7 - l;               // un coup sur N frappe le sol
    // --- gardien ---
    case 'g_duree': return 22 + (l >= 8 ? 28 : 2.5 * l);
    case 'g_rech': return l >= 10 ? 16 : 45 * Math.pow(0.915, l);
    case 'g_vie': return 900 * (1 + (l >= 15 ? 3.2 : 0.2 * l));
    case 'g_armure': return l >= 8 ? 0.35 : 0.035 * l;      // part des coups arrêtée
    case 'g_provoc': return 190 * (1 + (l >= 6 ? 0.9 : 0.09 * l));
    case 'g_epines': return l >= 5 ? 3 : 0.4 * l;           // dégâts renvoyés (× coup reçu)
    case 'g_rempart': return l >= 4 ? 0.4 : 0.07 * l;       // protection des héros proches
    case 'g_sursaut': return l >= 3 ? 3 : 0.8 * l;          // étourdissement autour de lui quand il s'en va
    // --- soigneur ---
    case 'h_duree': return 18 + (l >= 8 ? 27 : 2.4 * l);
    case 'h_rech': return l >= 10 ? 18 : 50 * Math.pow(0.915, l);
    case 'h_vie': return 120 * (1 + (l >= 10 ? 4 : 0.25 * l));
    case 'h_soin': return l >= 12 ? 22 : 4 + 0.9 * l;       // PV / s aux héros
    case 'h_rayon': return 130 * (1 + (l >= 5 ? 0.8 : 0.1 * l));
    case 'h_releve': return l >= 4 ? 1.6 : 0.5 + 0.18 * l;  // vitesse de relève (1 = un héros)
    case 'h_vigueur': return l >= 4 ? 0.35 : 0.06 * l;      // cadence de la troupe dans son rayon
    // --- le Major ---
    case 'm_dmg': return 18 * (1 + (l >= 10 ? 3 : 0.18 * l));
    case 'm_autorite': return l >= 10 ? 1.2 : 0.07 * l;     // dégâts de la troupe près de lui
    case 'm_ecran': return l >= 6 ? 420 : 60 + 35 * l;      // PV de l'écran
    case 'm_fum': return l >= 5 ? 0.7 : 0.3 + 0.05 * l;     // ralentissement dans la fumée
  }
  return 0;
}

// Appelé par computeStats('major', …) dans data.js, après les réglages communs (vie, esquive, Chasseur de primes…).
function computeMajor(s, L) {
  s.maxHp = 125 + (L('body_hp') >= 15 ? 400 : 18 * L('body_hp'));
  s.speed = 192 * (1 + (L('body_speed') >= 6 ? 0.35 : 0.04 * L('body_speed')));
  s.regen = L('body_regen') >= 8 ? 5 : 0.38 * L('body_regen');
  s.healChance = 0.012; s.healAmt = 15;
  s.crit = 0.05; s.critMult = 2;
  // une seule arme, modeste : le pistolet d'ordonnance (le code du tir est celui du Soldat)
  const W = {};
  for (const k of WEAPON_ORDER) W[k] = { unlocked: k === 'pistol', dmg: 0, rate: 1, spread: 0.1, speed: 900, range: 560, pierce: 0, start: 0, cap: 1, crate: 1 };
  Object.assign(W.pistol, { dmg: majStat('m_dmg', L('m_dmg')), rate: 3.2 + 0.12 * L('m_dmg'), spread: 0.05, speed: 980, range: 600, pierce: 1 + (L('m_dmg') >= 5 ? 1 : 0), count: 1, infinite: true });
  s.weapons = W;
  // même clé que la roulade du Soldat : déplacement, invulnérabilité et réseau sont déjà écrits
  s.roll = L('m_dash') ? { cd: L('m_dash') >= 4 ? 1.8 : 5 - 0.6 * L('m_dash'), dist: L('m_dash') >= 4 ? 210 : 165 } : null;
  s.ecran = L('m_ecran') ? { pv: majStat('m_ecran', L('m_ecran')), dur: 6, cd: L('m_ecran') >= 6 ? 14 : 22 - 0.8 * L('m_ecran') } : null;
  s.fumigene = L('m_fum') ? { lent: majStat('m_fum', L('m_fum')), r: L('m_fum') >= 5 ? 230 : 160 + 8 * L('m_fum'), dur: L('m_fum') >= 5 ? 8 : 5, cd: L('m_fum') >= 5 ? 18 : 26 - L('m_fum') } : null;
  s.autorite = majStat('m_autorite', L('m_autorite'));
  s.charges = 1 + L('m_reserve');
  const base = (pre, plus) => Object.assign({ duree: majStat(pre + '_duree', L(pre + '_duree')), rech: majStat(pre + '_rech', L(pre + '_rech')), vie: majStat(pre + '_vie', L(pre + '_vie')) }, plus);
  s.troupe = [
    base('s', { ok: true, vit: 215, dmg: majStat('s_dmg', L('s_dmg')), cad: majStat('s_cad', L('s_cad')), perce: majStat('s_perce', L('s_perce')), portee: 430,
      gren: L('s_gren') ? majStat('s_gren', L('s_gren')) : 0, duo: L('s_duo') > 0 }),
    base('c', { ok: L('c_ok') > 0, vit: 245, dmg: majStat('c_dmg', L('c_dmg')), cad: majStat('c_cad', L('c_cad')), portee: majStat('c_portee', L('c_portee')),
      recul: 130 + 90 * L('c_recul'), etourdi: majStat('c_recul', L('c_recul')), vol: majStat('c_vol', L('c_vol')), onde: L('c_onde') ? majStat('c_onde', L('c_onde')) : 0 }),
    base('g', { ok: L('g_ok') > 0, vit: 205, armure: majStat('g_armure', L('g_armure')), provoc: majStat('g_provoc', L('g_provoc')), epines: majStat('g_epines', L('g_epines')),
      rempart: majStat('g_rempart', L('g_rempart')), sursaut: L('g_sursaut') ? majStat('g_sursaut', L('g_sursaut')) : 0, dmg: 14, cad: 1, portee: 60 }),
    base('h', { ok: L('h_ok') > 0, vit: 225, soin: majStat('h_soin', L('h_soin')), rayon: majStat('h_rayon', L('h_rayon')), releve: majStat('h_releve', L('h_releve')),
      vigueur: majStat('h_vigueur', L('h_vigueur')), ange: L('h_ange') > 0 }),
  ];
}

CLASSES.major = {
  name: 'Le Major', tagline: 'Chef de groupe : sa troupe se bat pour lui',
  desc: 'Seul, il est faible. Il invoque des soldats, des cogneurs, des gardiens et des soigneurs qui se battent seuls et le protègent.',
  color: '#d8b25a',
};

{
  const sec = v => fmt(Math.round(v * 10) / 10) + ' s';
  const pct = v => Math.round(v * 100) + ' %';
  // les trois améliorations que toutes les invocations ont en commun (réglées séparément pour chacune)
  const communs = (pre, req, quoi, vieMax) => [
    { id: pre + '_duree', name: 'Engagement', icon: '⏳', max: 8, cost: 9, mult: 1.4, x: 0, y: 1, req, desc: quoi + ' reste plus longtemps sur le terrain.',
      fx: l => 'Reste ' + sec(majStat(pre + '_duree', l)) },
    { id: pre + '_rech', name: 'Rappel', icon: '📯', max: 10, cost: 10, mult: 1.38, x: 1, y: 1, req,
      desc: 'Réinvocation plus rapide. La recharge part dès l\'invocation : plus courte que la durée, elle permet d\'en avoir plusieurs à la fois.',
      fx: l => 'Recharge ' + sec(majStat(pre + '_rech', l)) },
    { id: pre + '_vie', name: 'Robustesse', icon: '❤️', max: vieMax, cost: 8, mult: 1.38, x: 2, y: 1, req, desc: quoi + ' encaisse davantage (sa vie grandit aussi avec les vagues).',
      fx: l => Math.round(majStat(pre + '_vie', l)) + ' PV' },
  ];
  const T = TREES.major = {
    // écran des compétences : un sous-onglet par arbre
    arbres: [
      { id: 'major', name: 'Le Major', icon: '⭐' }, { id: 'soldat', name: 'Soldat', icon: '🔫' }, { id: 'cogneur', name: 'Cogneur', icon: '👊' },
      { id: 'gardien', name: 'Gardien', icon: '🛡️' }, { id: 'soigneur', name: 'Soigneur', icon: '➕' },
    ],
    branches: [], nodes: [],
  };
  const arbre = (id, branches, nodes) => {
    for (const b of branches) T.branches.push(Object.assign({ arbre: id }, b));
    for (const n of nodes) T.nodes.push(Object.assign({ arbre: id }, n));
  };

  // --- 1. Le Major ---
  // body_* : mêmes compétences (et mêmes formules) que les deux autres héros, dont Chasseur de primes
  const duSoldat = id => { const n = TREES.soldier.byId[id]; return { id, name: n.name, icon: n.icon, max: n.max, desc: n.desc, fx: n.fx }; };
  arbre('major', [{ name: 'Commandement', x: 1 }, { name: 'Défense', x: 4 }, { name: 'Corps', x: 7.25 }, { name: 'Entraînement', x: 10 }], [
    { id: 'm_autorite', name: 'Autorité', icon: '🎖️', max: 10, cost: 12, mult: 1.42, x: 1, y: 0, desc: 'Sa troupe fait plus de dégâts quand elle se bat près de lui (350 px).',
      fx: l => '+' + pct(majStat('m_autorite', l)) + ' de dégâts pour la troupe' },
    { id: 'm_reserve', name: 'Réserves', icon: '📦', max: 3, cost: 60, mult: 2.1, ultCost: 4, x: 0.5, y: 1, req: [['m_autorite', 2]],
      desc: 'Les recharges se cumulent : gardez plusieurs invocations d\'avance de chaque type, et lancez-les d\'un coup.',
      fx: l => !l ? 'Une invocation prête par type' : (1 + l) + ' invocations en réserve par type' },
    { id: 'm_dmg', name: 'Arme de service', icon: '🔫', max: 10, cost: 9, mult: 1.38, x: 1.5, y: 1, req: [['m_autorite', 1]], desc: 'Son pistolet fait plus de dégâts et tire un peu plus vite.',
      fx: l => Math.round(majStat('m_dmg', l)) + ' de dégâts, traverse ' + (l >= 5 ? 2 : 1) + ' zombie' + (l >= 5 ? 's' : '') },
    { id: 'm_dash', name: 'Repli', icon: '💨', max: 4, cost: 18, mult: 1.6, x: 4, y: 0, desc: 'ESPACE : un bond rapide, invulnérable pendant le mouvement.',
      fx: l => !l ? 'Non débloqué' : 'Recharge ' + sec(l >= 4 ? 1.8 : 5 - 0.6 * l) },
    { id: 'm_ecran', name: 'Écran de protection', icon: '🔰', max: 6, cost: 25, mult: 1.5, x: 3.5, y: 1, req: [['m_dash', 1]], desc: 'CLIC DROIT ou E : un écran absorbe les coups pendant 6 s.',
      fx: l => !l ? 'Non débloqué' : 'Absorbe ' + Math.round(majStat('m_ecran', l)) + ' PV, recharge ' + sec(l >= 6 ? 14 : 22 - 0.8 * l) },
    { id: 'm_fum', name: 'Fumigène', icon: '🌫️', max: 5, cost: 28, mult: 1.5, x: 4.5, y: 1, req: [['m_dash', 1]], desc: 'F : un nuage de fumée ralentit les zombies qui le traversent.',
      fx: l => !l ? 'Non débloqué' : '−' + pct(majStat('m_fum', l)) + ' de vitesse pendant ' + (l >= 5 ? 8 : 5) + ' s, recharge ' + sec(l >= 5 ? 18 : 26 - l) },
    Object.assign(duSoldat('body_hp'), { cost: 8, mult: 1.42, x: 7.25, y: 0, fx: l => (125 + (l >= 15 ? 400 : 18 * l)) + ' PV maximum' }),
    Object.assign(duSoldat('body_speed'), { cost: 15, mult: 1.5, x: 6.5, y: 1, req: [['body_hp', 1]] }),
    Object.assign(duSoldat('body_armor'), { cost: 18, mult: 1.5, x: 8, y: 1, req: [['body_hp', 2]] }),
    Object.assign(duSoldat('body_souls'), { cost: 20, mult: 1.5, x: 6.5, y: 2, req: [['body_speed', 2]] }),
    Object.assign(duSoldat('body_regen'), { cost: 30, mult: 1.55, x: 7.6, y: 2, req: [['body_armor', 2]] }),
    Object.assign(duSoldat('body_dodge'), { cost: 50, mult: 1.6, x: 8.6, y: 2, req: [['body_armor', 3]] }),
    Object.assign(duSoldat('body_second'), { cost: 1100, mult: 1, x: 7.6, y: 3, req: [['body_regen', 3]] }),
    { id: 'ia_entr', name: 'Entraînement de l\'IA', icon: '🧠', max: 10, cost: 12, mult: 1.45, x: 10, y: 0, desc: 'Quand ce héros est joué par l\'IA, elle réagit plus vite et oublie moins ses pouvoirs.',
      fx: l => 'Maîtrise de l\'IA : ' + Math.round(invStat('ia', l) * 100) + ' %' },
  ]);

  // --- 2. Soldat (disponible dès le départ) ---
  arbre('soldat', [{ name: 'Service', x: 1 }, { name: 'Tir', x: 4 }], [
    ...communs('s', undefined, 'Le soldat', 10).map(n => Object.assign(n, { y: 0 })),
    { id: 's_duo', name: 'Binôme', icon: '👥', max: 1, cost: 400, mult: 1, x: 1, y: 2, req: [['s_rech', 5], ['s_duree', 3]], desc: 'Chaque invocation fait venir deux soldats au lieu d\'un.',
      fx: l => l ? '2 soldats par invocation' : '1 soldat par invocation' },
    { id: 's_dmg', name: 'Munitions', icon: '🎯', max: 15, cost: 9, mult: 1.4, x: 4, y: 0, desc: 'Ses balles font plus de dégâts.', fx: l => Math.round(majStat('s_dmg', l)) + ' de dégâts par balle' },
    { id: 's_cad', name: 'Cadence', icon: '⚡', max: 8, cost: 14, mult: 1.45, x: 3.5, y: 1, req: [['s_dmg', 2]], desc: 'Il tire plus vite.', fx: l => fmt(Math.round(majStat('s_cad', l) * 10) / 10) + ' tirs / s' },
    { id: 's_perce', name: 'Balles perforantes', icon: '📌', max: 3, cost: 40, mult: 1.8, x: 4.5, y: 1, req: [['s_dmg', 3]], desc: 'Ses balles traversent les zombies.',
      fx: l => !l ? 'Un zombie par balle' : 'Traverse ' + majStat('s_perce', l) + ' zombie' + (majStat('s_perce', l) > 1 ? 's' : '') + ' de plus' },
    { id: 's_gren', name: 'Grenadier', icon: '🧨', max: 4, cost: 60, mult: 1.6, x: 4, y: 2, req: [['s_cad', 2]], desc: 'Il lance une grenade sur les groupes serrés.',
      fx: l => !l ? 'Non débloqué' : 'Une grenade toutes les ' + sec(majStat('s_gren', l)) },
  ]);

  // --- 3. Cogneur ---
  arbre('cogneur', [{ name: 'Service', x: 1 }, { name: 'Poings', x: 4 }], [
    { id: 'c_ok', name: 'Recruter le cogneur', icon: '👊', max: 1, cost: 40, mult: 1, x: 2.5, y: 0, desc: 'Touche 2 : un costaud qui fonce au corps à corps et frappe tout ce qui approche du Major.', fx: l => l ? 'Recruté' : 'Verrouillé' },
    ...communs('c', [['c_ok', 1]], 'Le cogneur', 10),
    { id: 'c_vol', name: 'Rage', icon: '🩸', max: 4, cost: 40, mult: 1.6, x: 1.5, y: 2, req: [['c_vie', 3]], desc: 'Chaque zombie touché lui rend un peu de vie.', fx: l => '+' + fmt(Math.round(majStat('c_vol', l) * 1000) / 10) + ' % de sa vie par zombie touché' },
    { id: 'c_dmg', name: 'Force', icon: '💪', max: 15, cost: 9, mult: 1.4, x: 4, y: 1, req: [['c_ok', 1]], desc: 'Ses coups font plus de dégâts.', fx: l => Math.round(majStat('c_dmg', l)) + ' de dégâts par coup' },
    { id: 'c_cad', name: 'Enchaînement', icon: '⚡', max: 8, cost: 13, mult: 1.45, x: 3.5, y: 2, req: [['c_dmg', 2]], desc: 'Il frappe plus vite.', fx: l => fmt(Math.round(majStat('c_cad', l) * 10) / 10) + ' coups / s' },
    { id: 'c_portee', name: 'Allonge', icon: '📏', max: 5, cost: 16, mult: 1.5, x: 4.5, y: 2, req: [['c_dmg', 2]], desc: 'Ses coups balaient plus large.', fx: l => Math.round(majStat('c_portee', l)) + ' px de portée' },
    { id: 'c_recul', name: 'Poing lourd', icon: '🥊', max: 4, cost: 30, mult: 1.55, x: 3.5, y: 3, req: [['c_cad', 2]], desc: 'Il repousse et étourdit ce qu\'il frappe.', fx: l => !l ? 'Recul léger' : 'Recul fort, étourdit ' + sec(majStat('c_recul', l)) },
    { id: 'c_onde', name: 'Frappe au sol', icon: '💥', max: 3, cost: 70, mult: 1.8, x: 4.5, y: 3, req: [['c_portee', 2]], desc: 'Régulièrement, son coup ébranle le sol tout autour de lui (dégâts ×1,5).', fx: l => !l ? '—' : 'Un coup sur ' + majStat('c_onde', l) },
  ]);

  // --- 4. Gardien ---
  arbre('gardien', [{ name: 'Service', x: 1 }, { name: 'Bouclier', x: 4 }], [
    { id: 'g_ok', name: 'Recruter le gardien', icon: '🛡️', max: 1, cost: 70, mult: 1, x: 2.5, y: 0, desc: 'Touche 3 : très résistant, il monte au-devant de la vague et se plante et ferme le couloir de son grand bouclier, sans bouger. Il arrête aussi les crachats. À deux, rien ne passe (sauf les boss), mais plus la horde pousse, plus le bouclier s\'use.', fx: l => l ? 'Recruté' : 'Verrouillé' },
    ...communs('g', [['g_ok', 1]], 'Le gardien', 15),
    { id: 'g_sursaut', name: 'Dernier rempart', icon: '🌟', max: 3, cost: 60, mult: 1.8, x: 1, y: 2, req: [['g_duree', 3]], desc: 'Quand il tombe ou repart, une onde repousse et étourdit les zombies autour de lui.', fx: l => !l ? '—' : 'Étourdit ' + sec(majStat('g_sursaut', l)) },
    { id: 'g_provoc', name: 'Provocation', icon: '📢', max: 6, cost: 12, mult: 1.45, x: 4, y: 1, req: [['g_ok', 1]], desc: 'Il attire les zombies de plus loin.', fx: l => 'Attire à ' + Math.round(majStat('g_provoc', l)) + ' px' },
    { id: 'g_armure', name: 'Plaques d\'acier', icon: '🔩', max: 8, cost: 14, mult: 1.45, x: 3.5, y: 2, req: [['g_provoc', 1]], desc: 'Son armure arrête une partie des coups (en plus du bouclier).', fx: l => '−' + pct(majStat('g_armure', l)) + ' de dégâts subis' },
    { id: 'g_epines', name: 'Pointes', icon: '🌵', max: 5, cost: 20, mult: 1.5, x: 4.5, y: 2, req: [['g_provoc', 2]], desc: 'Les zombies qui le frappent se blessent.', fx: l => !l ? '—' : 'Renvoie ' + pct(majStat('g_epines', l)) + ' du coup' },
    { id: 'g_rempart', name: 'À couvert', icon: '🏰', max: 4, cost: 50, mult: 1.6, x: 4, y: 3, req: [['g_armure', 3]], desc: 'Tant qu\'il tient la ligne à moins de 420 px, les héros subissent moins de dégâts.', fx: l => !l ? '—' : '−' + pct(majStat('g_rempart', l)) + ' de dégâts pour les héros proches' },
  ]);

  // --- 5. Soigneur ---
  arbre('soigneur', [{ name: 'Service', x: 1 }, { name: 'Soins', x: 4 }], [
    { id: 'h_ok', name: 'Recruter le soigneur', icon: '➕', max: 1, cost: 100, mult: 1, x: 2.5, y: 0, desc: 'Touche 4 : il reste à l\'abri derrière le Major, soigne les héros et la troupe, et relève les héros à terre.', fx: l => l ? 'Recruté' : 'Verrouillé' },
    ...communs('h', [['h_ok', 1]], 'Le soigneur', 10),
    { id: 'h_vigueur', name: 'Stimulants', icon: '💉', max: 4, cost: 45, mult: 1.6, x: 1.5, y: 2, req: [['h_duree', 2]], desc: 'La troupe attaque plus vite dans son rayon de soin.', fx: l => !l ? '—' : '+' + pct(majStat('h_vigueur', l)) + ' de cadence' },
    { id: 'h_soin', name: 'Premiers soins', icon: '🩹', max: 12, cost: 10, mult: 1.42, x: 4, y: 1, req: [['h_ok', 1]], desc: 'Il soigne plus fort (pour la troupe, un seul soigneur à la fois par blessé).', fx: l => '+' + fmt(Math.round(majStat('h_soin', l) * 10) / 10) + ' PV / s' },
    { id: 'h_rayon', name: 'Trousse élargie', icon: '🎒', max: 5, cost: 15, mult: 1.5, x: 3.5, y: 2, req: [['h_soin', 2]], desc: 'Il soigne de plus loin.', fx: l => Math.round(majStat('h_rayon', l)) + ' px' },
    { id: 'h_releve', name: 'Secouriste', icon: '🚑', max: 4, cost: 25, mult: 1.55, x: 4.5, y: 2, req: [['h_soin', 2]], desc: 'Il relève plus vite un héros à terre.', fx: l => 'Relève en ' + sec(3 / majStat('h_releve', l)) },
    { id: 'h_ange', name: 'Ange gardien', icon: '😇', max: 1, cost: 600, mult: 1, x: 4, y: 3, req: [['h_releve', 2], ['h_rayon', 2]], desc: 'Une fois par soigneur : un héros dans son rayon qui devait tomber reste debout avec 35 % de sa vie.', fx: l => l ? 'Actif' : '—' },
  ]);

  // mêmes règles de coût que les autres arbres (data.js) ; les cinq arbres se partagent les âmes d'un seul héros
  T.byId = {};
  for (const n of T.nodes) { if (n.mult > 1) n.mult += 0.24; n.cost = Math.round(n.cost * (1 + 1.2 * Math.floor(n.y))); T.byId[n.id] = n; }
}
