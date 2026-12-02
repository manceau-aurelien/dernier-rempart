'use strict';
/* LE DERNIER REMPART — arbre de compétences de l'Invocateur (chargé après data.js).
   Le confort coûte peu, la puissance coûte cher. Au départ : main de 3, pioche 7 s, invocation 35 s, fusion jusqu'au rang 2,
   murs et soldats deux fois moins durables. Le rang 3 (Forge) et chaque rang 4 se débloquent ici. */

function invStat(k, l) {
  switch (k) {
    case 'pioche': return l >= 8 ? 3 : 7 * Math.pow(0.92, l);
    case 'invoc': return l >= 8 ? 15 : 35 * Math.pow(0.92, l);
    case 'recyclage': return [0, 1, 2, 3, 5][l];
    case 'tri': return l >= 5 ? 0.2 : 0.03 * l;
    case 'r2': return l >= 5 ? 0.15 : 0.02 * l;
    case 'murPv': return 1 + (l >= 10 ? 2.5 : 0.13 * l);
    case 'murVie': return 1 + (l >= 8 ? 1.2 : 0.09 * l);
    case 'barbeles': return l >= 5 ? 0.6 : 0.08 * l;
    case 'murDps': return 1 + (l >= 5 ? 2.5 : 0.25 * l);
    case 'solPv': return 1 + (l >= 10 ? 2.5 : 0.13 * l);
    case 'solDmg': return 1 + (l >= 10 ? 2.0 : 0.11 * l);
    case 'solVie': return 1 + (l >= 8 ? 1.2 : 0.09 * l);
    case 'solEsquive': return l >= 5 ? 0.35 : 0.05 * l;
    case 'infirmier': return l >= 5 ? 5 : 0.6 * l;
    case 'artDmg': return 1 + (l >= 10 ? 2.5 : 0.13 * l);
    case 'artRayon': return 1 + (l >= 6 ? 0.5 : 0.05 * l);
    case 'napalm': return l >= 5 ? 10 : 1.2 * l;
    case 'artDelai': return l >= 4 ? 0.4 : 1 - 0.1 * l;
    case 'artDouble': return l >= 5 ? 0.35 : 0.05 * l;
    case 'ia': return l >= 10 ? 1 : 0.6 + 0.035 * l;
  }
  return 0;
}

// Réglages de l'Invocateur selon son arbre.
function computeInv(levels) {
  const L = id => (levels && levels[id]) || 0;
  const r3 = L('forge_r3') > 0;
  return {
    mainMax: 3 + L('log_main'), piocheTous: invStat('pioche', L('log_pioche')), invocTous: invStat('invoc', L('log_invoc')),
    recyclage: invStat('recyclage', L('log_recyclage')), charges: L('log_reserve') ? 2 : 1,
    rangMax: {
      mur: r3 ? (L('mur_rempart') ? 4 : 3) : 2,
      soldat: r3 ? (L('sol_goliath') ? 4 : 3) : 2,
      frappe: r3 ? (L('art_totale') ? 4 : 3) : 2,
    },
    tri: invStat('tri', L('forge_tri')), r2: invStat('r2', L('forge_r2')), triple: L('forge_triple') > 0,
    murPv: invStat('murPv', L('mur_pv')), murVie: 0.5 * invStat('murVie', L('mur_vie')), barbeles: invStat('barbeles', L('mur_barbeles')),
    murDps: invStat('murDps', L('mur_acier')), fondations: L('mur_fondations') > 0,
    solPv: invStat('solPv', L('sol_pv')), solDmg: invStat('solDmg', L('sol_dmg')), solVie: 0.5 * invStat('solVie', L('sol_vie')),
    solEsquive: invStat('solEsquive', L('sol_esquive')), infirmier: invStat('infirmier', L('sol_infirmier')),
    artDmg: invStat('artDmg', L('art_dmg')), artRayon: invStat('artRayon', L('art_rayon')), napalm: invStat('napalm', L('art_napalm')),
    artDelai: invStat('artDelai', L('art_vite')), artDouble: invStat('artDouble', L('art_double')),
    ia: invStat('ia', L('ia_entr')),
  };
}

CLASSES.invocateur = {
  name: "L'Invocateur", tagline: 'Murs, soldats et frappes',
  desc: 'Il survole le labyrinthe et protège les héros avec ses cartes.',
  color: '#e0b060',
};

TREES.invocateur = {
  branches: [
    { name: 'Logistique', x: 0.5 },
    { name: 'Forge', x: 2.5 },
    { name: 'Génie', x: 4.5 },
    { name: 'Caserne', x: 6.5 },
    { name: 'Artillerie', x: 8.5 },
    { name: 'Entraînement', x: 10.4 },
  ],
  nodes: [
    // --- Logistique (bon marché) ---
    { id: 'log_pioche', name: 'Pioche rapide', icon: '🃏', max: 8, cost: 5, mult: 1.32, ultCost: 3.5, x: 0.5, y: 0,
      desc: 'Les cartes arrivent plus vite dans la main.',
      fx: l => 'Une carte toutes les ' + fmt(invStat('pioche', l)) + ' s' },
    { id: 'log_main', name: 'Main élargie', icon: '🖐️', max: 3, cost: 9, mult: 1.6, ultCost: 2.5, x: 0, y: 1, req: [['log_pioche', 1]],
      desc: 'Une carte de plus dans la main.',
      fx: l => (3 + l) + ' cartes en main' },
    { id: 'log_invoc', name: 'Commandement', icon: '📯', max: 8, cost: 7, mult: 1.35, ultCost: 3.5, x: 1, y: 1, req: [['log_pioche', 1]],
      desc: 'Invoquer plus souvent.',
      fx: l => 'Une invocation toutes les ' + Math.round(invStat('invoc', l)) + ' s' },
    { id: 'log_recyclage', name: 'Recyclage', icon: '♻️', max: 4, cost: 10, mult: 1.5, ultCost: 2.5, x: 0.5, y: 2, req: [['log_invoc', 2]],
      desc: 'Jeter une carte avance la prochaine invocation (plus la carte est haute, plus on gagne de temps).',
      fx: l => !l ? '—' : '−' + invStat('recyclage', l) + ' s par rang de la carte jetée' },
    { id: 'log_reserve', name: 'Réserve', icon: '📦', max: 1, cost: 160, mult: 1, x: 0.5, y: 3, req: [['log_recyclage', 2], ['log_main', 2]],
      desc: 'Garder deux invocations prêtes d\'avance.',
      fx: l => l ? '2 invocations en réserve' : '1 invocation à la fois' },

    // --- Forge ---
    { id: 'forge_r3', name: 'Forge', icon: '🔨', max: 1, cost: 25, mult: 1, x: 2.5, y: 0,
      desc: 'Débloque les cartes de rang 3 : mur en acier, mitrailleuse lourde, ogive nucléaire.',
      fx: l => l ? 'Fusion jusqu\'au rang 3' : 'Fusion jusqu\'au rang 2' },
    { id: 'forge_tri', name: 'Tri', icon: '🗂️', max: 5, cost: 10, mult: 1.45, x: 2, y: 1, req: [['forge_r3', 1]],
      desc: 'Une partie des cartes piochées est de la famille la plus présente dans la main : on fusionne plus vite.',
      fx: l => Math.round(invStat('tri', l) * 100) + ' % des cartes piochées' },
    { id: 'forge_r2', name: 'Bonne pioche', icon: '🍀', max: 5, cost: 14, mult: 1.5, x: 3, y: 1, req: [['forge_r3', 1]],
      desc: 'Chance de piocher directement une carte de rang 2.',
      fx: l => Math.round(invStat('r2', l) * 100) + ' % de rang 2' },
    { id: 'forge_triple', name: 'Triple fusion', icon: '✨', max: 1, cost: 220, mult: 1, x: 2.5, y: 2, req: [['forge_tri', 3], ['forge_r2', 2]],
      desc: "Avec trois cartes identiques en main, la fusion les consomme toutes et saute un rang (jamais jusqu'au rang 4).",
      fx: l => l ? '3 cartes identiques = 2 rangs de plus' : '—' },

    // --- Génie (murs) ---
    { id: 'mur_pv', name: 'Charpente', icon: '🪵', max: 10, cost: 7, mult: 1.4, x: 4.5, y: 0,
      desc: 'Les murs sont plus solides.',
      fx: l => pc(invStat('murPv', l) - 1) + ' de solidité' },
    { id: 'mur_vie', name: 'Pérennité', icon: '⏳', max: 8, cost: 9, mult: 1.42, x: 4, y: 1, req: [['mur_pv', 1]],
      desc: 'Les murs tiennent plus longtemps.',
      fx: l => pc(invStat('murVie', l) - 1) + ' de durée' },
    { id: 'mur_barbeles', name: 'Barbelés', icon: '〰️', max: 5, cost: 14, mult: 1.5, x: 5, y: 1, req: [['mur_pv', 2]],
      desc: 'Les zombies sont ralentis près des murs.',
      fx: l => !l ? '—' : '−' + Math.round(invStat('barbeles', l) * 100) + ' % de vitesse près d\'un mur' },
    { id: 'mur_acier', name: 'Acier trempé', icon: '🛡️', max: 5, cost: 20, mult: 1.5, x: 4, y: 2, req: [['mur_vie', 2]],
      desc: 'L\'acier blesse plus fort les zombies qui le frappent.',
      fx: l => pc(invStat('murDps', l) - 1) + ' de dégâts de l\'acier' },
    { id: 'mur_fondations', name: 'Fondations', icon: '🏗️', max: 1, cost: 90, mult: 1, x: 5, y: 2, req: [['mur_barbeles', 2]],
      desc: 'Vos murs ne sont plus détruits quand le labyrinthe se reconfigure.',
      fx: l => l ? 'Les murs résistent' : '—' },
    { id: 'mur_rempart', name: 'Rempart', icon: '🏰', max: 1, cost: 420, mult: 1, x: 4.5, y: 3, req: [['mur_acier', 3], ['mur_fondations', 1]],
      desc: 'Débloque le rang 4 des murs (il faut aussi la Forge) : un rempart quasi indestructible que seuls les héros traversent.',
      fx: l => l ? 'Rempart débloqué' : 'Verrouillé' },

    // --- Caserne (soldats) ---
    { id: 'sol_pv', name: 'Gilets pare-balles', icon: '🦺', max: 10, cost: 7, mult: 1.4, x: 6.5, y: 0,
      desc: 'Les soldats invoqués ont plus de vie.',
      fx: l => pc(invStat('solPv', l) - 1) + ' de vie' },
    { id: 'sol_dmg', name: 'Armement', icon: '🔫', max: 10, cost: 9, mult: 1.42, x: 6, y: 1, req: [['sol_pv', 1]],
      desc: 'Les soldats font plus de dégâts.',
      fx: l => pc(invStat('solDmg', l) - 1) + ' de dégâts' },
    { id: 'sol_vie', name: 'Engagement', icon: '📜', max: 8, cost: 9, mult: 1.42, x: 7, y: 1, req: [['sol_pv', 1]],
      desc: 'Les soldats restent plus longtemps en service.',
      fx: l => pc(invStat('solVie', l) - 1) + ' de durée de service' },
    { id: 'sol_esquive', name: 'Instinct', icon: '💨', max: 5, cost: 18, mult: 1.5, x: 6, y: 2, req: [['sol_dmg', 2]],
      desc: 'Les soldats esquivent une partie des coups.',
      fx: l => Math.round(invStat('solEsquive', l) * 100) + ' % d\'esquive' },
    { id: 'sol_infirmier', name: 'Infirmier', icon: '🩹', max: 5, cost: 22, mult: 1.55, x: 7, y: 2, req: [['sol_vie', 2]],
      desc: 'Les soldats soignent un peu les héros proches.',
      fx: l => !l ? '—' : '+' + fmt(invStat('infirmier', l)) + ' PV / s aux héros à moins de 150 px' },
    { id: 'sol_goliath', name: 'Goliath', icon: '🤖', max: 1, cost: 420, mult: 1, x: 6.5, y: 3, req: [['sol_esquive', 2], ['sol_infirmier', 1]],
      desc: 'Débloque le rang 4 des soldats (il faut aussi la Forge) : un géant armé de deux mitrailleuses.',
      fx: l => l ? 'Goliath débloqué' : 'Verrouillé' },

    // --- Artillerie (frappes) ---
    { id: 'art_dmg', name: 'Charge explosive', icon: '💣', max: 10, cost: 7, mult: 1.4, x: 8.5, y: 0,
      desc: 'Les frappes font plus de dégâts.',
      fx: l => pc(invStat('artDmg', l) - 1) + ' de dégâts' },
    { id: 'art_rayon', name: 'Souffle', icon: '💥', max: 6, cost: 10, mult: 1.45, x: 8, y: 1, req: [['art_dmg', 1]],
      desc: 'Les frappes touchent une zone plus grande.',
      fx: l => pc(invStat('artRayon', l) - 1) + ' de rayon' },
    { id: 'art_napalm', name: 'Napalm tenace', icon: '🔥', max: 5, cost: 12, mult: 1.45, x: 9, y: 1, req: [['art_dmg', 2]],
      desc: 'Le napalm brûle plus longtemps.',
      fx: l => '+' + fmt(invStat('napalm', l)) + ' s de brûlure' },
    { id: 'art_vite', name: 'Frappe rapide', icon: '⚡', max: 4, cost: 18, mult: 1.5, x: 8, y: 2, req: [['art_rayon', 2]],
      desc: 'Les frappes tombent plus vite après la pose.',
      fx: l => '−' + Math.round((1 - invStat('artDelai', l)) * 100) + ' % de délai' },
    { id: 'art_double', name: 'Double frappe', icon: '🎯', max: 5, cost: 24, mult: 1.55, x: 9, y: 2, req: [['art_napalm', 2]],
      desc: 'Chance que la frappe tombe une deuxième fois au même endroit.',
      fx: l => Math.round(invStat('artDouble', l) * 100) + ' % de chance' },
    { id: 'art_totale', name: 'Frappe totale', icon: '🚀', max: 1, cost: 420, mult: 1, x: 8.5, y: 3, req: [['art_vite', 2], ['art_double', 2]],
      desc: 'Débloque le rang 4 des frappes (il faut aussi la Forge) : tous les zombies de la carte meurent, les boss perdent la moitié de leur vie.',
      fx: l => l ? 'Frappe totale débloquée' : 'Verrouillée' },

    // --- Entraînement de l'IA ---
    { id: 'ia_entr', name: 'Entraînement de l\'IA', icon: '🧠', max: 10, cost: 12, mult: 1.45, x: 10.4, y: 0,
      desc: 'Quand l\'Invocateur est joué par l\'IA, elle place mieux ses cartes, réagit plus vite et gâche moins ses fusions.',
      fx: l => 'Maîtrise de l\'IA : ' + Math.round(invStat('ia', l) * 100) + ' %' },
  ],
};

// mêmes réglages de coûts que les autres arbres (data.js)
{
  const T = TREES.invocateur;
  T.byId = {};
  // la logistique (confort) coûte 2 fois la base, la puissance 4 fois
  for (const n of T.nodes) { if (n.mult > 1) n.mult += 0.18; n.cost = Math.round(n.cost * (n.id.startsWith('log_') ? 2 : 4) * (1 + 1.2 * Math.floor(n.y))); T.byId[n.id] = n; }
}

// Branche « Entraînement de l'IA » ajoutée aux arbres des deux héros : quand l'IA joue ce héros, elle réagit plus vite
// et oublie moins ses pouvoirs (p.skill, de 40 % à 100 %).
for (const [cls, x] of [['samurai', 11.2], ['soldier', 11.6]]) {
  const T = TREES[cls];
  T.branches.push({ name: 'Entraînement', x });
  const n = { id: 'ia_entr', name: 'Entraînement de l\'IA', icon: '🧠', max: 10, cost: 12, mult: 1.45 + 0.18, x, y: 0,
    desc: 'Quand ce héros est joué par l\'IA, elle réagit plus vite et oublie moins ses pouvoirs.',
    fx: l => 'Maîtrise de l\'IA : ' + Math.round(invStat('ia', l) * 100) + ' %' };
  T.nodes.push(n); T.byId[n.id] = n;
}
