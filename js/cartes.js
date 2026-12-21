'use strict';
/* LE DERNIER REMPART — l'Invocateur : cartes, murs, soldats invoqués, frappes.
   Tout ce qui décide (pose, dégâts, morts) tourne chez l'hôte (R.auth). Le dessin est en bas du fichier.
   R.inv existe seulement quand un Invocateur est dans la partie. */

/* ---------------- Les cartes ---------------- */
const FAMILLES = {
  mur:    { nom: 'Murs',    couleur: '#b08a52' },
  soldat: { nom: 'Soldats', couleur: '#6fae5a' },
  frappe: { nom: 'Frappes', couleur: '#d0603a' },
};
// [famille][rang - 1]
const CARTES = {
  mur: [
    { nom: 'Mur en bois',  icone: '🪵', texte: 'Bouche un couloir. Fragile, dure peu.', hp: 320, vie: 30 },
    { nom: 'Mur en béton', icone: '🧱', texte: 'Solide, tient plus longtemps.', hp: 1300, vie: 50 },
    { nom: 'Mur en acier', icone: '🛡️', texte: 'Blesse les zombies qui le frappent.', hp: 3600, vie: 70, dps: 70 },
    { nom: 'Rempart',      icone: '🏰', texte: 'Quasi indestructible. Seuls les héros le traversent.', hp: 80000, vie: 120, dps: 140, heros: true },
  ],
  soldat: [
    { nom: 'Soldat au fusil',        icone: '🪖', texte: 'Tire au coup par coup, esquive la horde.', hp: 90,   r: 13, vitesse: 160, dmg: 18, cadence: 2.2, portee: 440, perce: 1, vie: 60 },
    { nom: 'Soldat à la mitraillette', icone: '🔫', texte: 'Arrose à courte portée.',            hp: 130,  r: 13, vitesse: 165, dmg: 10, cadence: 8,   portee: 380, perce: 0, vie: 75 },
    { nom: 'Mitrailleuse lourde',    icone: '💥', texte: 'Rafales perforantes, plus lent.',        hp: 230,  r: 15, vitesse: 125, dmg: 17, cadence: 11,  portee: 480, perce: 2, vie: 90 },
    { nom: 'Goliath',                icone: '🤖', texte: 'Un géant à deux mitrailleuses.',         hp: 2600, r: 26, vitesse: 110, dmg: 26, cadence: 22,  portee: 520, perce: 3, vie: 120 },
  ],
  frappe: [
    { nom: 'Grenade',         icone: '💣', texte: 'Explosion en petite zone.', rayon: 120, dmg: 150, delai: 0.7 },
    { nom: 'Zone de napalm',  icone: '🔥', texte: 'Le sol brûle pendant 8 s.', rayon: 155, dps: 75, duree: 8, delai: 0.6 },
    // 18/12/2026, demande d'Aurélien : l'ogive ne rase plus la zone, elle blesse et étourdit pour laisser fuir les héros
    { nom: 'Ogive nucléaire', icone: '☢️', texte: 'Blesse et étourdit 5 s la horde d\'une très grande zone : de quoi fuir ou se replacer.', rayon: 620, part: 0.3, etourdi: 5, delai: 2.5 },
    { nom: 'Frappe totale',   icone: '🚀', texte: 'Tue tous les zombies de la carte. Les boss perdent la moitié de leur vie.', delai: 3 },
  ],
};
const carte = c => CARTES[c.fam][c.rang - 1];
const FAM_ORDRE = ['mur', 'soldat', 'frappe'];

const Cartes = (() => {
  /* ---------- état ---------- */
  // levels : arbre de l'Invocateur (voir computeInv dans arbre-invocateur.js)
  function newInv(levels) {
    const st = computeInv(levels || {});
    return {
      st, main: [], nextId: 1, version: 0,
      mainMax: st.mainMax, piocheT: 2, piocheTous: st.piocheTous,
      invocT: 0, invocTous: st.invocTous, charges: st.charges, chargesMax: st.charges,
      viser: null,           // carte tenue au-dessus du terrain : { id, x, y } (pour l'aperçu)
      zoomMul: 1,
    };
  }
  const S = () => R.inv.st;

  function reset() {
    R.walls = []; R.wallAt = new Int32Array(GTOT); R.wallMap = new Map(); R.wallId = 1;
    R.allies = []; R.zones = []; R.strikes = []; R.flash = 0;
  }

  /* ---------- pioche, fusion, défausse, invocation ---------- */
  function pioche() {
    const I = R.inv;
    if (I.main.length >= I.mainMax) return;
    let fam = FAM_ORDRE[(Math.random() * 3) | 0];
    // Tri : une partie des cartes est de la famille la plus présente dans la main
    if (I.main.length && Math.random() < I.st.tri) {
      const n = {}; for (const c of I.main) n[c.fam] = (n[c.fam] || 0) + 1;
      fam = Object.keys(n).sort((a, b) => n[b] - n[a])[0];
    }
    const rang = Math.random() < I.st.r2 ? 2 : 1;
    I.main.push({ id: I.nextId++, fam, rang, neuve: 1 });
    I.version++;
  }

  const BRANCHE = { mur: 'Génie', soldat: 'Caserne', frappe: 'Artillerie' };
  // Renvoie '' si la fusion est possible, sinon la raison du refus.
  function peutFusionner(a, b) {
    if (!a || !b || a === b || a.fam !== b.fam || a.rang !== b.rang) return 'Seules deux cartes identiques (même famille, même rang) fusionnent';
    const max = R.inv.st.rangMax[a.fam];
    if (a.rang < max) return '';
    if (a.rang >= 4) return 'Rang maximum atteint';
    return max === 2 ? "Le rang 3 se débloque dans l'arbre (Forge)" : 'Le rang 4 se débloque au bout de la branche ' + BRANCHE[a.fam];
  }
  function fusionner(idA, idB) {
    const I = R.inv;
    const a = I.main.find(c => c.id === idA), b = I.main.find(c => c.id === idB);
    const err = peutFusionner(a, b);
    if (err) return err;
    I.main = I.main.filter(c => c !== a);
    b.rang++; b.neuve = 1;
    // Triple fusion : une troisième carte identique saute un rang de plus
    const c3 = I.st.triple && b.rang < Math.min(3, I.st.rangMax[b.fam]) && I.main.find(c => c !== b && c.fam === b.fam && c.rang === b.rang - 1);
    if (c3) { I.main = I.main.filter(c => c !== c3); b.rang++; fx('banner', 'TRIPLE FUSION', carte(b).nom, 1.8); }
    I.version++;
    fx('sfx', 'buy');
    if (b.rang === 4) fx('banner', carte(b).nom.toUpperCase(), 'Carte de rang 4 obtenue !', 2.4);
    return '';
  }

  function defausser(id) {
    const I = R.inv;
    const c = I.main.find(k => k.id === id);
    if (!c) return;
    I.main = I.main.filter(k => k !== c);
    I.version++; fx('sfx', 'click');
    // Recyclage : jeter une carte avance la prochaine invocation
    if (I.st.recyclage && I.charges < I.chargesMax) I.invocT = Math.max(0.01, I.invocT - I.st.recyclage * c.rang);
  }

  function peutPoser(c, x, y) {
    if (!c) return false;
    if (c.fam === 'mur') return planMur(x, y).ok;
    if (c.fam === 'soldat') return !World.solidAt(x, y) && !murSolide(tuile(x, y), false);
    return x > 0 && y > 0 && x < WORLD && y < WORLD_H;
  }

  // Renvoie un message d'erreur, ou '' si la carte est posée.
  function invoquer(id, x, y) {
    const I = R.inv;
    const c = I.main.find(k => k.id === id);
    if (!c) return 'Carte introuvable';
    if (I.charges <= 0) return 'Invocation en recharge : ' + Math.ceil(I.invocT) + ' s';
    if (!peutPoser(c, x, y)) return c.fam === 'mur' ? 'Impossible de construire ici' : 'Endroit inaccessible';
    if (c.fam === 'mur') poserMur(c.rang, planMur(x, y).tiles);
    else if (c.fam === 'soldat') poserSoldat(c.rang, x, y);
    else poserFrappe(c.rang, x, y);
    I.main = I.main.filter(k => k !== c);
    I.charges--;
    if (I.invocT <= 0) I.invocT = I.invocTous;
    I.version++;
    return '';
  }

  /* ---------- murs ---------- */
  const tuile = (x, y) => ((y / TILE) | 0) * GW + ((x / TILE) | 0);
  // tuile bloquée par un mur posé ? (heros = vrai : le Rempart les laisse passer)
  function murSolide(t, heros) {
    const id = R.wallAt[t];
    if (!id) return false;
    const w = R.wallMap.get(id);
    return !!w && !(heros && w.rang === 4);
  }

  // Le mur s'ajuste au couloir : on prend la direction la plus courte entre deux murs, au plus 5 tuiles.
  function planMur(x, y) {
    const tx = (x / TILE) | 0, ty = (y / TILE) | 0;
    // pas sur un escalier : on construit juste avant
    const libre = (a, b) => a > 0 && b > 0 && a < GW - 1 && b < GH - 1 && !World.solid[b * GW + a] && !R.wallAt[b * GW + a] && !World.escalier[b * GW + a];
    if (!libre(tx, ty)) return { ok: false, tiles: [] };
    const run = (dx, dy) => { let n = 0; while (n < 4 && libre(tx + dx * (n + 1), ty + dy * (n + 1))) n++; return n; };
    const l = run(-1, 0), r = run(1, 0), u = run(0, -1), d = run(0, 1);
    const horiz = l + r <= u + d;
    let a = horiz ? l : u, b = horiz ? r : d;
    while (a + b + 1 > 5) { if (a > b) a--; else b--; }
    const tiles = [];
    for (let k = -a; k <= b; k++) tiles.push(horiz ? ty * GW + tx + k : (ty + k) * GW + tx);
    return { ok: true, tiles, horiz };
  }

  function poserMur(rang, tiles) {
    const C = CARTES.mur[rang - 1];
    const st = S(), hp = C.hp * waveDmgScale(Math.max(1, R.wave)) * st.murPv, vie = C.vie * st.murVie;
    const w = { id: R.wallId++, rang, tiles, hp, maxHp: hp, vie, maxVie: vie, dps: (C.dps || 0) * st.murDps, coup: 0 };
    R.walls.push(w); R.wallMap.set(w.id, w);
    for (const t of tiles) R.wallAt[t] = w.id;
    // on pousse hors du mur ce qui s'y trouve
    for (const z of R.zombies) collideBarriers(z, z.r, false);
    for (const p of R.players) collideBarriers(p, p.r, true);
    fx('sfx', 'crate'); fx('shake', 3);
    const c = tiles[tiles.length >> 1];
    fx('text', (c % GW + 0.5) * TILE, ((c / GW | 0) + 0.5) * TILE - 20, CARTES.mur[rang - 1].nom, '#f0d8a0', 1.1, 1.2);
  }

  function retirerMur(w, detruit) {
    w.mort = true;
    for (const t of w.tiles) if (R.wallAt[t] === w.id) R.wallAt[t] = 0;
    R.wallMap.delete(w.id);
    if (detruit) {
      for (const t of w.tiles) {
        const x = (t % GW + 0.5) * TILE, y = ((t / GW | 0) + 0.5) * TILE;
        if (audible(x, y)) for (let i = 0; i < 5; i++) particle(x + rand(-18, 18), y + rand(-18, 18), rand(-90, 90), rand(-90, 90), rand(0.4, 0.8), rand(3, 6), w.rang === 1 ? '#8a6436' : '#8d8d8d');
      }
      fx('sfx', 'boom');
    }
  }

  function blesserMur(w, dmg) {
    if (w.mort) return;
    w.hp -= dmg; w.coup = 0.12;
    if (w.hp <= 0) retirerMur(w, true);
  }

  // Repousse un cercle hors des murs posés (même calcul que World.collide).
  function collideBarriers(e, r, heros) {
    if (!R.walls || !R.walls.length) return false;
    let hit = false;
    const x0 = Math.floor((e.x - r) / TILE), x1 = Math.floor((e.x + r) / TILE);
    const y0 = Math.floor((e.y - r) / TILE), y1 = Math.floor((e.y + r) / TILE);
    for (let ty = y0; ty <= y1; ty++) for (let tx = x0; tx <= x1; tx++) {
      if (tx < 0 || ty < 0 || tx >= GW || ty >= GH || !murSolide(ty * GW + tx, heros)) continue;
      const bx = tx * TILE, by = ty * TILE;
      const cx = e.x < bx ? bx : e.x > bx + TILE ? bx + TILE : e.x;
      const cy = e.y < by ? by : e.y > by + TILE ? by + TILE : e.y;
      const dx = e.x - cx, dy = e.y - cy, d2 = dx * dx + dy * dy;
      if (d2 >= r * r) continue;
      hit = true;
      if (d2 > 1e-6) { const d = Math.sqrt(d2); e.x = cx + dx / d * r; e.y = cy + dy / d * r; }
      else {
        // au milieu du mur : sortie par le côté libre le plus proche
        const opts = [[-1, 0, e.x - bx + r], [1, 0, bx + TILE - e.x + r], [0, -1, e.y - by + r], [0, 1, by + TILE - e.y + r]]
          .filter(([sx, sy]) => !World.tileSolid(tx + sx, ty + sy) && !murSolide((ty + sy) * GW + tx + sx, heros))
          .sort((a, b) => a[2] - b[2]);
        if (opts.length) { e.x += opts[0][0] * opts[0][2]; e.y += opts[0][1] * opts[0][2]; }
      }
    }
    return hit;
  }

  // Un zombie qui avance vers (gx, gy) bute-t-il sur un mur posé ? Renvoie le mur.
  function murDevant(z, gx, gy) {
    const reach = z.r + 8;
    const t = tuile(z.x + gx * reach, z.y + gy * reach);
    if (!R.wallAt[t]) return null;
    const w = R.wallMap.get(R.wallAt[t]);
    return w && !w.mort ? w : null;
  }

  /* ---------- soldats invoqués ---------- */
  function poserSoldat(rang, x, y) {
    const C = CARTES.soldat[rang - 1];
    const st = S(), hp = C.hp * (rang === 4 ? 1 : 0.6 + 0.4 * waveDmgScale(Math.max(1, R.wave))) * st.solPv, vie = C.vie * st.solVie;
    const a = { id: R.nextId++, rang, x, y, r: C.r, hp, maxHp: hp, vie, maxVie: vie, dmgMul: st.solDmg, angle: 0, fireT: 0.3, pensee: 0,
      mx: 0, my: 0, cible: null, muzzle: 0, hurtT: 0, coteTir: 1, mode: 'poste' };
    World.collide(a, a.r);
    R.allies.push(a);
    fx('text', x, y - 26, C.nom, '#bfffb0', 1.1, 1.2);
    fx('sfx', 'crate');
    for (let i = 0; i < 12; i++) particle(x, y, rand(-80, 80), rand(-80, 80), rand(0.3, 0.6), rand(3, 6), 'rgba(160,255,150,0.7)');
  }

  function heroProche(a) {
    let best = null, bd = 1e18;
    for (const p of R.players) {
      if (p.gone || p.down) continue;
      const d = dist2(p.x, p.y, a.x, a.y);
      if (d < bd) { bd = d; best = p; }
    }
    return best;
  }

  // aucun zombie près des points du trajet ?
  function cheminLibre(points) {
    for (const [x, y] of points) {
      let vu = false;
      near(x, y, 70, z => { if (!vu && dist2(z.x, z.y, x, y) < 70 * 70) vu = true; });
      if (vu) return false;
    }
    return true;
  }

  // Instinct de survie : fuir le contact, rejoindre le héros si la voie est libre, sinon tenir sa position.
  function penseSoldat(a, C) {
    let rx = 0, ry = 0, danger = 0, cible = null, cd = C.portee * C.portee;
    near(a.x, a.y, Math.max(C.portee, 170), z => {
      const d2 = dist2(z.x, z.y, a.x, a.y);
      if (d2 < 170 * 170) {
        const d = Math.sqrt(d2) || 1, w = (170 - d) / 170 * (z.d.boss ? 3 : 1);
        rx -= (z.x - a.x) / d * w; ry -= (z.y - a.y) / d * w;
        if (d < 110 + z.r) danger++;
      }
      if (d2 < cd && World.los(a.x, a.y, z.x, z.y)) { cd = d2; cible = z; }
    });
    a.cible = cible;
    a.mx = a.my = 0;
    if (danger && (rx || ry)) {
      // recul : la direction libre la plus proche de l'opposé de la horde
      const l = Math.hypot(rx, ry), ux = rx / l, uy = ry / l;
      let best = null, bs = -2;
      for (let k = 0; k < 16; k++) {
        const ang = k * TAU / 16, dx = Math.cos(ang), dy = Math.sin(ang);
        const px = a.x + dx * 44, py = a.y + dy * 44;
        if (World.solidAt(px, py) || murSolide(tuile(px, py), false)) continue;
        const s = dx * ux + dy * uy;
        if (s > bs) { bs = s; best = [dx, dy]; }
      }
      if (best) { a.mx = best[0]; a.my = best[1]; a.mode = 'recul'; return; }
    }
    const h = heroProche(a);
    if (!h) { a.mode = 'poste'; return; }
    const dh = Math.hypot(h.x - a.x, h.y - a.y);
    if (dh < 150) { a.mode = 'escorte'; return; }
    // vers le héros, seulement si aucun zombie ne se trouve entre eux
    if (World.los(a.x, a.y, h.x, h.y)) {
      const pts = [];
      for (let s = 60; s < dh - 40; s += 60) pts.push([a.x + (h.x - a.x) * s / dh, a.y + (h.y - a.y) * s / dh]);
      if (cheminLibre(pts)) { a.mx = (h.x - a.x) / dh; a.my = (h.y - a.y) / dh; a.mode = 'rejoint'; return; }
    } else {
      // par les couloirs : on suit le champ de flux (qui mène au héros le plus proche)
      let t = tuile(a.x, a.y);
      const pts = [];
      for (let k = 0; k < 6; k++) {
        const n = World.nextT[t];
        if (n === t || World.dist[t] === 65535) break;
        t = n; pts.push([(t % GW + 0.5) * TILE, ((t / GW | 0) + 0.5) * TILE]);
        if (World.portal[t] >= 0) break;   // un escalier : on y entre, la suite est à l'autre niveau
      }
      if (pts.length && cheminLibre(pts)) {
        const [px, py] = pts[Math.min(1, pts.length - 1)], d = Math.hypot(px - a.x, py - a.y) || 1;
        a.mx = (px - a.x) / d; a.my = (py - a.y) / d; a.mode = 'rejoint'; return;
      }
    }
    a.mode = 'tient';
  }

  function tirSoldat(a, C) {
    const z = a.cible;
    if (!z || z.dead) return;
    const ang = Math.atan2(z.y - a.y, z.x - a.x) + rand(-0.05, 0.05) * (a.rang === 2 ? 2 : 1);
    a.angle = ang;
    const sp = 1100, off = a.rang === 4 ? 14 * (a.coteTir = -a.coteTir) : 0;
    const ox = a.x + Math.cos(ang) * (a.r + 6) - Math.sin(ang) * off, oy = a.y + Math.sin(ang) * (a.r + 6) + Math.cos(ang) * off;
    fx('ashot', Math.round(ox), Math.round(oy), Math.round(a.x), Math.round(a.y), Math.round(ang * 1000) / 1000, a.rang, Math.round(C.dmg * a.dmgMul * 10) / 10, C.perce, C.portee);
    a.muzzle = 0.05;
  }

  function updateSoldats(dt) {
    for (const a of R.allies) {
      if (a.tr) continue;   // troupe du Major : major.js
      const C = CARTES.soldat[a.rang - 1];
      a.vie -= dt; a.muzzle = Math.max(0, a.muzzle - dt); a.hurtT = Math.max(0, a.hurtT - dt);
      if (a.hp <= 0 || a.vie <= 0) {
        a.mort = true;
        fx('text', a.x, a.y - 24, a.hp <= 0 ? C.nom + ' tombé' : 'Fin de service', a.hp <= 0 ? '#ff8a7a' : '#cfe8c8', 1, 1.2);
        if (a.hp <= 0) for (let i = 0; i < 14; i++) particle(a.x, a.y, rand(-120, 120), rand(-120, 120), rand(0.3, 0.7), rand(2, 4), '#7a0f12', 'blood');
        continue;
      }
      a.pensee -= dt;
      if (a.pensee <= 0) { a.pensee = 0.2; penseSoldat(a, C); }
      // on tire en se déplaçant
      a.fireT -= dt;
      if (a.cible && !a.cible.dead && a.fireT <= 0) { a.fireT = 1 / C.cadence; tirSoldat(a, C); }
      // Infirmier : les soldats soignent un peu les héros proches
      if (R.inv && S().infirmier) for (const p of R.players) if (!p.down && !p.gone && dist2(p.x, p.y, a.x, a.y) < 150 * 150) healPlayer(p, S().infirmier * dt, false);
      const vit = C.vitesse * (a.mode === 'recul' ? 1.15 : 1);
      a.x += a.mx * vit * dt; a.y += a.my * vit * dt;
      World.collide(a, a.r); collideBarriers(a, a.r, false);
      if (!a.cible && (a.mx || a.my)) a.angle = Math.atan2(a.my, a.mx);
    }
    if (R.allies.some(a => a.mort)) R.allies = R.allies.filter(a => !a.mort);
  }

  function blesserAllie(a, dmg, z) {
    if (a.tr) Major.blesser(a, dmg, z);
    else { a.hp -= dmg; a.hurtT = 0.2; }
  }

  // Les zombies au contact frappent les soldats invoqués (appelé par updateZombies). Renvoie vrai s'ils sont occupés.
  function zombieContreSoldat(z, zdt) {
    for (const a of R.allies) {
      const dx = a.x - z.x, dy = a.y - z.y, m = z.r + a.r + 5;
      if ((Math.abs(dx) > m || Math.abs(dy) > m || dx * dx + dy * dy > m * m) && !(a.tr === 3 && Major.auBouclier(a, z))) continue;
      z.atkT -= zdt;
      if (z.atkT <= 0) {
        z.atkT = z.d.atkCd;
        if (!a.tr && R.inv && Math.random() < S().solEsquive) { if (audible(a.x, a.y) && Math.random() < 0.3) addText(a.x, a.y - 20, 'ESQUIVE', '#9fe8ff', 0.9, 0.6); }
        else blesserAllie(a, z.dmg, z);
      }
      return true;
    }
    return false;
  }
  // un soldat tout proche attire les zombies qui passent
  function soldatAttirant(z) {
    let best = null, bd = 130 * 130, prov = null, pd = 1e18;
    for (const a of R.allies) {
      const d = dist2(a.x, a.y, z.x, z.y);
      if (a.tr === 3) { if (d < a.S.provoc * a.S.provoc && d < pd) { pd = d; prov = a; } }   // gardien : il provoque de loin
      else if (d < bd && !(a.tr === 4 && d > 60 * 60)) { bd = d; best = a; }                  // soigneur : discret
    }
    if (!prov) return best;
    // un gardien ne provoque que les zombies qui le voient (vérifié de temps en temps : des centaines de zombies par image)
    if (z.provId !== prov.id || !(R.t - z.provT < 0.3)) { z.provId = prov.id; z.provT = R.t; z.provVu = World.los(z.x, z.y, prov.x, prov.y); }
    return z.provVu ? prov : best;
  }

  /* ---------- frappes ---------- */
  function poserFrappe(rang, x, y) {
    const C = CARTES.frappe[rang - 1], delai = C.delai * S().artDelai;
    R.strikes.push({ rang, x, y, t: delai, max: delai });
    if (rang === 4) fx('banner', 'FRAPPE TOTALE', 'Impact dans ' + Math.ceil(delai) + ' secondes', 2.6);
    else if (rang === 3) fx('banner', 'OGIVE NUCLÉAIRE', 'Impact imminent', 2);
    fx('sfx', rang >= 3 ? 'wave' : 'dash');
  }

  function impact(s) {
    const C = CARTES.frappe[s.rang - 1], st = S(), rayon = (C.rayon || 0) * st.artRayon, dmg = (C.dmg || 0) * st.artDmg;
    // Double frappe : la frappe retombe une fois au même endroit
    if (s.rang < 4 && !s.double && Math.random() < st.artDouble) { R.strikes.push({ rang: s.rang, x: s.x, y: s.y, t: 0.7, max: 0.7, double: true }); fx('text', s.x, s.y - 40, 'DOUBLE FRAPPE', '#ffb070', 1.3, 1.2); }
    if (s.rang === 1) explode(s.x, s.y, rayon, dmg, true, 1.2, null);
    else if (s.rang === 2) {
      const duree = C.duree + st.napalm;
      R.zones.push({ x: s.x, y: s.y, r: rayon, t: duree, max: duree, dps: C.dps * st.artDmg, tick: 0 });
      fx('boom', Math.round(s.x), Math.round(s.y), Math.round(rayon), 1, 1.6);
    } else if (s.rang === 3) {
      // L'ogive traverse les murs du labyrinthe (explode() ne touche que les zombies visibles depuis l'impact :
      // dans un couloir, l'ogive ne touchait presque rien).
      // Depuis le 18/12/2026 : une part de la vie de chaque zombie (30 % au centre, 18 % au bord ; Charge explosive : jusqu'à +50 %),
      // 5 % pour les boss, jamais de mort sur le coup ; puis 5 s d'étourdissement (boss 1,5 s, le Titan y reste insensible).
      const part = C.part * (1 + 0.2 * (st.artDmg - 1)), nivS = World.nivDe(s.y);
      near(s.x, s.y, rayon + 40, z => {
        const dx = z.x - s.x, dy = z.y - s.y, d = Math.hypot(dx, dy) || 1;
        if (d - z.r > rayon || World.nivDe(z.y) !== nivS) return;   // la ville : pas à travers les étages
        const f = 1 - 0.4 * Math.min(1, d / rayon);
        const coup = Math.min(z.maxHp * part * f * (z.d.boss ? 1 / 6 : 1), z.hp - 1);
        if (coup > 0) hitZombie(z, coup, { kx: dx / d * 260 * f / z.d.mass, ky: dy / d * 260 * f / z.d.mass, silent: true, raw: true });
        z.stun = Math.max(z.stun, z.d.boss ? 1.5 : C.etourdi);
      });
      fx('boom', Math.round(s.x), Math.round(s.y), Math.round(rayon), 1, 5);
      R.flash = 1; fx('shake', 18);
    } else {
      let n = 0;
      for (const z of R.zombies) {
        if (z.dead) continue;
        if (z.d.boss) { z.hp -= z.maxHp * 0.5; z.flash = 0.3; if (z.hp <= 0) killZombie(z, null); }
        else { z.hp = 0; killZombie(z, null); n++; }
      }
      // les zombies pas encore sortis de terre disparaissent aussi
      R.spawned = R.normalTotal;
      R.flash = 1.4; fx('shake', 18);
      fx('banner', 'LA CARTE EST NETTOYÉE', n + ' zombies pulvérisés', 3);
      fx('sfx', 'boom');
    }
  }

  function updateFrappes(dt) {
    for (const s of R.strikes) { s.t -= dt; if (s.t <= 0) { s.fini = true; impact(s); } }
    if (R.strikes.some(s => s.fini)) R.strikes = R.strikes.filter(s => !s.fini);
    for (const zo of R.zones) {
      zo.t -= dt; zo.tick -= dt;
      if (zo.tick <= 0) {
        zo.tick = 0.25;
        const dps = zo.dps * R.dmgMult;
        near(zo.x, zo.y, zo.r, z => {
          if (dist2(z.x, z.y, zo.x, zo.y) > zo.r * zo.r) return;
          z.burn = Math.max(z.burn, 1.2); z.burnDps = Math.max(z.burnDps, dps); z.burnBy = null;
        });
      }
      if (audible(zo.x, zo.y) && Math.random() < 0.6) {
        const a = Math.random() * TAU, d = Math.sqrt(Math.random()) * zo.r;
        particle(zo.x + Math.cos(a) * d, zo.y + Math.sin(a) * d, rand(-15, 15), rand(-50, -15), rand(0.4, 0.8), rand(6, 12), null, 'fire');
      }
    }
    if (R.zones.some(z => z.t <= 0)) R.zones = R.zones.filter(z => z.t > 0);
  }

  // Barbelés : les zombies ralentissent près des murs (appelé par updateZombies, après la remise à zéro des ralentis)
  function barbeles() {
    if (!R.inv || !S().barbeles || !R.walls.length) return;
    const f = 1 - S().barbeles, r = TILE * 1.3;
    for (const w of R.walls) for (const t of w.tiles) {
      const x = (t % GW + 0.5) * TILE, y = ((t / GW | 0) + 0.5) * TILE;
      near(x, y, r, z => { if (dist2(z.x, z.y, x, y) < r * r) z.slowF = Math.min(z.slowF, f); });
    }
  }

  /* ---------- pas de simulation ---------- */
  function update(dt) {
    R.flash = Math.max(0, (R.flash || 0) - dt * 0.8);
    for (const w of R.walls) {
      w.coup = Math.max(0, w.coup - dt);
      w.vie -= dt;
      if (w.vie <= 0 && !w.mort) retirerMur(w, false);
    }
    if (R.walls.some(w => w.mort)) R.walls = R.walls.filter(w => !w.mort);
    updateSoldats(dt);
    Major.update(dt);
    updateFrappes(dt);
    const I = R.inv;
    if (!I) return;
    // les invocations se rechargent une par une (Réserve : deux d'avance)
    if (I.charges < I.chargesMax) {
      I.invocT -= dt;
      if (I.invocT <= 0) { I.charges++; I.invocT = I.charges < I.chargesMax ? I.invocTous : 0; }
    } else I.invocT = 0;
    for (const c of I.main) if (c.neuve) c.neuve = Math.max(0, c.neuve - dt * 2);
    if (I.main.length < I.mainMax) { I.piocheT -= dt; if (I.piocheT <= 0) { I.piocheT = I.piocheTous; pioche(); } }
    else I.piocheT = Math.max(I.piocheT, 0.5);
  }

  // après une reconfiguration du labyrinthe : un mur levé sur une carte posée la détruit
  function apresReconfig() {
    if (R.inv && S().fondations) return;   // Fondations : les murs tiennent
    for (const w of R.walls) if (!w.mort && w.tiles.some(t => World.solid[t])) retirerMur(w, true);
    R.walls = R.walls.filter(w => !w.mort);
    for (const a of R.allies) World.collide(a, a.r);
  }

  /* ---------------- Dessin (espace du monde) ---------------- */
  const MUR_COUL = ['#7a5a34', '#77797c', '#4f6b82', '#c9a240'];
  function dessinerMurs(vis) {
    for (const w of R.walls) {
      const c = MUR_COUL[w.rang - 1];
      for (const t of w.tiles) {
        const x = (t % GW) * TILE, y = (t / GW | 0) * TILE;
        if (!vis(x + TILE / 2, y + TILE / 2, TILE)) continue;
        ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.fillRect(x + 3, y + 5, TILE, TILE);
        ctx.fillStyle = w.coup > 0 ? '#fff4e0' : c; ctx.fillRect(x + 1, y + 1, TILE - 2, TILE - 2);
        ctx.strokeStyle = 'rgba(0,0,0,0.45)'; ctx.lineWidth = 2;
        if (w.rang === 1) { // planches
          for (let k = 1; k < 4; k++) { ctx.beginPath(); ctx.moveTo(x + 2, y + k * 12); ctx.lineTo(x + TILE - 2, y + k * 12); ctx.stroke(); }
        } else if (w.rang === 2) { // blocs
          ctx.strokeRect(x + 3, y + 3, TILE - 6, TILE / 2 - 3); ctx.strokeRect(x + 3, y + TILE / 2, TILE - 6, TILE / 2 - 3);
        } else if (w.rang === 3) { // plaques rivetées
          ctx.strokeRect(x + 4, y + 4, TILE - 8, TILE - 8);
          ctx.fillStyle = '#b8c8d8';
          for (const [ox, oy] of [[8, 8], [TILE - 8, 8], [8, TILE - 8], [TILE - 8, TILE - 8]]) { ctx.beginPath(); ctx.arc(x + ox, y + oy, 2.5, 0, TAU); ctx.fill(); }
        } else { // rempart doré
          ctx.strokeStyle = 'rgba(255,240,170,' + (0.5 + 0.3 * Math.sin(R.t * 4)) + ')'; ctx.lineWidth = 3; ctx.strokeRect(x + 4, y + 4, TILE - 8, TILE - 8);
        }
      }
      // barres de solidité et de durée au-dessus du mur
      // au-dessus de la tuile la plus haute (au milieu si le mur est horizontal)
      const top = w.tiles.reduce((a, t) => (t / GW | 0) < (a / GW | 0) ? t : a, w.tiles[0]);
      const mx = w.tiles.reduce((s, t) => s + (t % GW + 0.5) * TILE, 0) / w.tiles.length, my = (top / GW | 0) * TILE - 4;
      if (!vis(mx, my, 60)) continue;
      ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fillRect(mx - 26, my - 9, 52, 8);
      if (w.rang < 4) { ctx.fillStyle = '#e05a4a'; ctx.fillRect(mx - 25, my - 8, 50 * clamp(w.hp / w.maxHp, 0, 1), 3); }
      ctx.fillStyle = '#e8d49a'; ctx.fillRect(mx - 25, my - 4, 50 * clamp(w.vie / w.maxVie, 0, 1), 2);
    }
  }

  function dessinerZones(vis) {
    for (const zo of R.zones) {
      if (!vis(zo.x, zo.y, zo.r)) continue;
      const a = Math.min(1, zo.t / 1.5);
      const g = ctx.createRadialGradient(zo.x, zo.y, zo.r * 0.2, zo.x, zo.y, zo.r);
      g.addColorStop(0, 'rgba(255,120,30,' + 0.35 * a + ')'); g.addColorStop(1, 'rgba(160,40,10,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(zo.x, zo.y, zo.r, 0, TAU); ctx.fill();
    }
    for (const s of R.strikes) {
      const C = CARTES.frappe[s.rang - 1], k = 1 - s.t / s.max, R0 = C.rayon * (R.inv ? R.inv.st.artRayon : 1);
      if (s.rang === 4) continue;
      ctx.strokeStyle = 'rgba(255,80,60,' + (0.5 + 0.4 * Math.sin(R.t * 18)) + ')'; ctx.lineWidth = s.rang === 3 ? 6 : 3;
      ctx.setLineDash([12, 8]); ctx.beginPath(); ctx.arc(s.x, s.y, R0, 0, TAU); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = 'rgba(255,60,40,' + (0.08 + 0.18 * k) + ')'; ctx.beginPath(); ctx.arc(s.x, s.y, R0 * k, 0, TAU); ctx.fill();
      // l'engin qui tombe
      ctx.fillStyle = '#2b2b2b'; ctx.beginPath(); ctx.arc(s.x, s.y - (1 - k) * 160, s.rang === 3 ? 12 : 6, 0, TAU); ctx.fill();
    }
  }

  function dessinerSoldats(vis) {
    for (const a of R.allies) {
      if (!vis(a.x, a.y, a.tr === 4 ? 260 : 40)) continue;
      if (a.tr) { Major.dessiner(a); continue; }
      ctx.save(); ctx.translate(a.x, a.y);
      ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.beginPath(); ctx.ellipse(3, 5, a.r, a.r * 0.85, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = 'rgba(120,255,140,0.18)'; ctx.beginPath(); ctx.arc(0, 0, a.r + 7, 0, TAU); ctx.fill();
      ctx.rotate(a.angle);
      const guns = a.rang === 4 ? [-12, 12] : [5];
      ctx.fillStyle = '#2d2f2a';
      for (const o of guns) ctx.fillRect(a.r * 0.3, o - 2.5, a.r + (a.rang >= 3 ? 12 : 8), 5);
      if (a.muzzle > 0) { ctx.fillStyle = 'rgba(255,230,150,0.9)'; for (const o of guns) { ctx.beginPath(); ctx.arc(a.r * 1.3 + 10, o, 4, 0, TAU); ctx.fill(); } }
      ctx.fillStyle = a.hurtT > 0 ? '#ffffff' : a.rang === 4 ? '#5a6068' : '#4f6b3a';
      ctx.beginPath(); ctx.arc(0, 0, a.r, 0, TAU); ctx.fill();
      ctx.fillStyle = a.rang === 4 ? '#ff6a3a' : '#3a5028'; ctx.beginPath(); ctx.arc(-1, 0, a.r * 0.55, 0, TAU); ctx.fill();
      ctx.restore();
      // vie et rang
      const w = a.r * 2.2;
      ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fillRect(a.x - w / 2, a.y - a.r - 12, w, 6);
      ctx.fillStyle = '#5ad86a'; ctx.fillRect(a.x - w / 2, a.y - a.r - 12, w * clamp(a.hp / a.maxHp, 0, 1), 3);
      ctx.fillStyle = '#e8d49a'; ctx.fillRect(a.x - w / 2, a.y - a.r - 9, w * clamp(a.vie / a.maxVie, 0, 1), 2);
      ctx.fillStyle = '#ffe08a'; ctx.font = 'bold 10px system-ui'; ctx.textAlign = 'center';
      ctx.fillText('★'.repeat(a.rang), a.x, a.y + a.r + 12);
    }
  }

  // aperçu de la carte tenue au-dessus du terrain
  function dessinerApercu() {
    const I = R.inv;
    if (!I || !I.viser) return;
    const c = I.main.find(k => k.id === I.viser.id);
    if (!c) return;
    const { x, y } = I.viser, pret = I.charges > 0;
    if (c.fam === 'mur') {
      const plan = planMur(x, y);
      const ok = plan.ok && pret;
      ctx.fillStyle = ok ? 'rgba(120,255,140,0.35)' : 'rgba(255,80,60,0.35)';
      ctx.strokeStyle = ok ? 'rgba(160,255,170,0.95)' : 'rgba(255,110,90,0.95)'; ctx.lineWidth = 2;
      const tiles = plan.ok ? plan.tiles : [tuile(x, y)];
      for (const t of tiles) { const tx = (t % GW) * TILE, ty = (t / GW | 0) * TILE; ctx.fillRect(tx + 2, ty + 2, TILE - 4, TILE - 4); ctx.strokeRect(tx + 2, ty + 2, TILE - 4, TILE - 4); }
    } else if (c.fam === 'soldat') {
      const C = carte(c), ok = peutPoser(c, x, y) && pret;
      ctx.strokeStyle = ok ? 'rgba(160,255,170,0.9)' : 'rgba(255,110,90,0.9)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(x, y, C.r, 0, TAU); ctx.stroke();
      ctx.setLineDash([6, 6]); ctx.beginPath(); ctx.arc(x, y, C.portee, 0, TAU); ctx.stroke(); ctx.setLineDash([]);
    } else {
      const C = carte(c);
      ctx.strokeStyle = pret ? 'rgba(255,170,90,0.95)' : 'rgba(255,110,90,0.6)'; ctx.lineWidth = 3;
      if (c.rang === 4) {
        ctx.font = 'bold 18px system-ui'; ctx.textAlign = 'center'; ctx.fillStyle = '#ffb070';
        ctx.fillText('Toute la carte', x, y - 16);
      } else {
        ctx.fillStyle = 'rgba(255,140,60,0.15)';
        ctx.beginPath(); ctx.arc(x, y, C.rayon * I.st.artRayon, 0, TAU); ctx.fill(); ctx.stroke();
      }
    }
  }

  return {
    newInv, reset, update, pioche, fusionner, peutFusionner, barbeles, defausser, invoquer, peutPoser, planMur, collideBarriers, murSolide, murDevant,
    blesserMur, blesserAllie, zombieContreSoldat, soldatAttirant, apresReconfig, dessinerMurs, dessinerZones, dessinerSoldats, dessinerApercu,
  };
})();
