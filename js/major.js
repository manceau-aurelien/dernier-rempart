'use strict';
/* LE DERNIER REMPART — le Major et sa troupe : invocations, comportement, dessin (statistiques et arbres : arbre-major.js).
   Les invocations vivent dans R.allies avec les soldats des cartes de l'Invocateur (a.tr = 1 à 4 ; 0 ou absent : soldat d'une carte) :
   les zombies les voient, les frappent et les bousculent donc déjà. Elles sont indépendantes mais protègent leur Major (a.own).
   Comme le reste, tout ce qui décide ne tourne que chez l'hôte ; l'invité reçoit l'état (game.js, packRempart / packPlayer). */

const Major = (() => {
  const tuile = (x, y) => ((y / TILE) | 0) * GW + ((x / TILE) | 0);
  const SOLDAT = 1, COGNEUR = 2, GARDIEN = 3, SOIGNEUR = 4;

  /* ---------- chemin vers un héros (les unités suivent leur Major, pas le héros le plus proche) ---------- */
  const file = new Int32Array(GTOT);
  // champ gardé en mémoire sous une clé, refait quand il a plus de « age » secondes ; sources() donne les tuiles d'arrivée
  function champDe(cle, age, sources) {
    const C = R.champs || (R.champs = {});
    let c = C[cle];
    if (c && R.t - c.t < age && R.t >= c.t) return c;
    if (!c) c = C[cle] = { dist: new Uint16Array(GTOT), suiv: new Int32Array(GTOT) };
    c.t = R.t; c.dist.fill(65535);
    let h = 0, q = 0;
    for (const s of sources()) if (c.dist[s]) { c.dist[s] = 0; c.suiv[s] = s; file[q++] = s; }
    while (h < q) {
      const t = file[h++], d = c.dist[t] + 1;
      for (const n0 of [t - 1, t + 1, t - GW, t + GW]) {
        if (n0 < 0 || n0 >= GTOT || World.solid[n0] || Cartes.murSolide(n0, false)) continue;
        const n = World.portal[n0] >= 0 ? World.portal[n0] : n0;   // escalier : on arrive à l'autre niveau
        if (c.dist[n] <= d) continue;
        c.dist[n] = d; c.suiv[n] = t; file[q++] = n;
      }
    }
    return c;
  }
  const champ = p => champDe(p.id, 0.25, () => [tuile(p.x, p.y)]);
  // vers le zombie le plus proche par les couloirs (assaut)
  const champHorde = () => champDe('horde', 0.35, () => { const s = []; for (const z of R.zombies) if (!z.dead) { const t = tuile(z.x, z.y); if (!World.solid[t]) s.push(t); } return s; });
  // avance vers un point : tout droit s'il est en vue, sinon par les couloirs qui mènent au héros c
  function allerVers(a, x, y, c, arret) {
    const d = Math.hypot(x - a.x, y - a.y);
    if (d < arret) { a.mx = a.my = 0; return; }
    let gx = x, gy = y;
    if (!World.los(a.x, a.y, x, y)) {
      const t = tuile(a.x, a.y);
      if (c.dist[t] === 65535) { a.mx = a.my = 0; return; }
      const [n, n2] = prochains(c, t), centre = i => [(i % GW + 0.5) * TILE, ((i / GW | 0) + 0.5) * TILE];
      [gx, gy] = centre(n2);
      if (!World.los(a.x, a.y, gx, gy)) [gx, gy] = centre(n);
    }
    const l = Math.hypot(gx - a.x, gy - a.y) || 1;
    a.mx = (gx - a.x) / l; a.my = (gy - a.y) / l;
  }

  // les deux tuiles suivantes du chemin, ramenées au niveau où l'on est : l'escalier se prend en marchant dans sa tuile
  function prochains(c, t) {
    const k = World.nivT(t), s1 = c.suiv[t], s2 = c.suiv[s1];
    if (World.nivT(s1) !== k) { const p = World.versNiv(s1, k); return [p, p]; }
    return [s1, World.nivT(s2) === k ? s2 : s1];
  }
  // suit un champ, tuile par tuile, jusqu'à sa source
  function suivre(a, c) {
    const t = tuile(a.x, a.y);
    if (c.dist[t] === 65535) { a.mx = a.my = 0; return false; }
    const [n, n2] = prochains(c, t);
    let x = (n2 % GW + 0.5) * TILE, y = ((n2 / GW | 0) + 0.5) * TILE;
    if (!World.los(a.x, a.y, x, y)) { x = (n % GW + 0.5) * TILE; y = ((n / GW | 0) + 0.5) * TILE; }
    const l = Math.hypot(x - a.x, y - a.y) || 1;
    a.mx = (x - a.x) / l; a.my = (y - a.y) / l;
    return true;
  }

  /* ---------- les murs des gardiens ----------
     Un mur (o.murs) est un objet FIXE : un travers de couloir, une face, des gardiens côte à côte. On remonte le chemin des zombies (ou
     des brèches avant la vague) jusqu'au Major, et on pose le mur à un endroit étroit que le gardien atteint AVANT la tête de la horde :
     il ne la traverse jamais. Une fois planté (a.plante), un gardien ne bouge plus tant qu'on pousse son bouclier ; il glisse seulement
     jusqu'à sa place, ou tout le mur recule lentement, face à la horde, si le Major s'éloigne trop (prudence).
     Prudence : mur à 4 à 11 cases du Major. Assaut : jusqu'à ASSAUT_MAX cases, et il avance quand la voie est libre. */
  const ASSAUT_MAX = 24, VUE = 26, MURS_MAX = 3, LENT = 45;
  const BOUCLIER = 50, AVANT = 27, PLACE = BOUCLIER * 2 + 8;
  function largeur(t, horiz) {   // tuiles libres en travers du couloir : [début, nombre]
    const pas = horiz ? GW : 1;
    let a = t, n = 1;
    while (n < 8 && !World.solid[a - pas]) { a -= pas; n++; }
    let b = t;
    while (n < 8 && !World.solid[b + pas]) { b += pas; n++; }
    return [a, n];
  }
  // le travers du couloir à la tuile k, pour une horde qui vient selon l'axe horizontal (horiz) ou vertical
  function travers(k, horiz) {
    const [deb, n] = largeur(k, horiz);
    return { x: horiz ? (k % GW + 0.5) * TILE : (deb % GW + n / 2) * TILE, y: horiz ? ((deb / GW | 0) + n / 2) * TILE : ((k / GW | 0) + 0.5) * TILE, large: n * TILE, deb, n, pas: horiz ? GW : 1 };
  }
  const besoin = w => Math.max(1, Math.ceil(w.large / PLACE));   // gardiens côte à côte pour fermer le passage
  const presseDe = a => R.t - (a.contactT === undefined ? -9 : a.contactT) < 1.5;
  const engage = w => w.gardes.some(a => a.plante && presseDe(a));

  function placer(w) {
    const rang = besoin(w), G = w.gardes;
    G.forEach((a, i) => {
      const r = Math.floor(i / rang), k = Math.min(rang, G.length - r * rang), u = Math.min(w.large, k * PLACE), v = ((i % rang) + 0.5) / k * u - u / 2;
      a.poste = { x: w.x + w.dy * v - w.dx * r * 46, y: w.y - w.dx * v - w.dy * r * 46 };
      a.face = Math.atan2(w.dy, w.dx);
    });
  }
  function ranger(w) {   // ordre gauche-droite, refait seulement quand un gardien arrive ou s'en va
    w.gardes.sort((a, b) => (a.x * w.dy - a.y * w.dx) - (b.x * w.dy - b.y * w.dx));
    placer(w);
  }
  function entrer(w, a) { a.mur = w; a.plante = false; w.gardes.push(a); ranger(w); }
  function sortir(a) { const w = a.mur; a.mur = null; a.plante = false; a.poste = null; if (w) { w.gardes = w.gardes.filter(g => g !== a); ranger(w); } }
  function dissoudre(o, w) { for (const a of w.gardes) { a.mur = null; a.plante = false; a.poste = null; } w.gardes = []; o.murs = o.murs.filter(m => m !== w); }

  const marque = new Int16Array(GTOT);
  function murs(o) {
    if (o.mursT !== undefined && R.t - o.mursT < 0.35 && R.t >= o.mursT) return;
    o.mursT = R.t;
    const c = champ(o), assaut = o.ordre === 'assaut';
    if (!o.murs) o.murs = [];
    for (const w of o.murs) if (w.gardes.some(a => a.mort)) { w.gardes = w.gardes.filter(a => !a.mort); ranger(w); }
    o.murs = o.murs.filter(w => w.gardes.length);
    // 1. les chemins des zombies, regroupés par couloir ; un chemin arrêté par un mur déjà posé compte pour ce mur
    marque.fill(0);
    o.murs.forEach((w, i) => { w.n = 0; w.tete = 99; for (let k = 0; k < w.n2; k++) marque[w.deb + k * w.pas] = -(i + 1); });
    let src = [];
    for (const z of R.zombies) { if (z.dead) continue; const t = tuile(z.x, z.y), d = c.dist[t]; if (d <= VUE + (assaut ? 8 : 0)) src.push([t, d, z.d.boss ? 6 : 1]); }
    const attente = !src.length, vrais = src.length;
    // les brèches comptent tant qu'il en sortira des zombies : leur couloir reste gardé même s'il est encore vide
    if (R.breches && (R.phase === 'break' || R.spawned < R.normalTotal)) for (const b of R.breches) { const t = tuile(b.x, b.y); if (c.dist[t] !== 65535) src.push([t, c.dist[t] + 10, 3, true]); }
    src.sort((a, b) => a[1] - b[1]);
    const pasS = Math.max(1, Math.ceil(vrais / 110)), groupes = [];
    const tous = Math.ceil(vrais / pasS);
    for (let i = 0; i < src.length; i++) {
      const [t0, d0, poids, breche] = src[i];
      if (!breche && i % pasS) continue;
      const ch = [];
      for (let t = t0; ; t = c.suiv[t]) {
        const m = marque[t], d = c.dist[t];
        if (m < 0) { const w = o.murs[-m - 1]; w.n += poids; w.vu = R.t; if (!breche) w.tete = Math.min(w.tete, d0); break; }
        if (m > 0 && d >= 5) { const g = groupes[m - 1]; g.n += poids; g.breche = g.breche || breche; g.mem.push([d0, d, poids, t0]); break; }
        ch.push(t);
        if (d === 0 || m > 0) {   // un nouveau couloir
          groupes.push({ n: poids, breche, mem: [[d0, d0, poids, t0]] });
          const id = groupes.length;
          for (const k of ch) for (const p of [1, GW]) { if (!marque[k]) marque[k] = id; for (const s of [-1, 1]) for (let e = 1; e <= 2 && !World.solid[k + s * e * p]; e++) if (!marque[k + s * e * p]) marque[k + s * e * p] = id; }
          break;
        }
      }
    }
    // 2. les murs déjà posés : on les garde, sauf s'ils ne servent plus
    for (const w of o.murs.slice()) {
      const pris = engage(w), dw = c.dist[w.deb + (w.n2 >> 1) * w.pas];
      w.recule = false;
      if (pris) { if (!assaut && dw > 14) { if (dw > 30 && dw !== 65535) dissoudre(o, w); else w.recule = true; } continue; }
      const pose = w.gardes.some(a => a.plante);
      if (R.t - w.vu > 2.5 || (!assaut && (dw > 15 || dw < 2))) { dissoudre(o, w); continue; }
      // assaut : la voie est libre devant, on avance d'un bond vers la horde
      if (assaut && pose && !attente && R.t - w.t0 > 3 && w.tete < 99 && Math.min(ASSAUT_MAX, (w.tete - 2 + 0.55 * dw) / 1.55) - dw >= 5) dissoudre(o, w);
    }
    // 3. où poser un mur dans les couloirs encore ouverts
    const G = R.allies.filter(a => a.tr === GARDIEN && a.own === o.id && !a.mort), libres = G.filter(a => !a.mur);
    if (!libres.length) return;
    const dG = libres.reduce((m, a) => { const d = c.dist[tuile(a.x, a.y)]; return d < m ? d : m; }, 99);
    const propositions = [];
    for (const g of groupes) {
      if (!g.breche && g.n < Math.max(3, tous * 0.05) && (groupes.length > 1 || o.murs.length)) continue;   // quelques égarés : pas un mur pour eux
      // la tête de la horde : on ne compte pas deux ou trois zombies partis devant
      let cumul = 0, tete = g.mem[0];
      for (const m of g.mem) { cumul += m[2]; tete = m; if (cumul > Math.max(2, g.n * 0.08)) break; }
      const d0 = tete[0];
      let hi = assaut ? ASSAUT_MAX : 11;
      while (hi > 3 && d0 - hi < 2 + 0.55 * Math.max(0, hi - dG)) hi--;   // le gardien y sera avant la horde
      const lo = assaut ? Math.max(3, hi - 3) : Math.min(4, hi);
      let best = null, amont = tete[3];
      for (let t = tete[3]; ; amont = t, t = c.suiv[t]) {
        const d = c.dist[t];
        if (d < lo || d === 0) break;
        if (d > hi) continue;
        if (World.nivT(amont) !== World.nivT(t)) continue;   // on vient de prendre un escalier
        const dx = (amont % GW) - (t % GW), dy = (amont / GW | 0) - (t / GW | 0);
        if (!dx && !dy) continue;
        const horiz = dx !== 0, v = travers(t, horiz);
        let rate = 0; for (const m of g.mem) if (m[1] < d) rate += m[2];   // zombies qui rejoignent le chemin plus bas : ce mur les manquerait
        const note = v.n * 2 + (assaut ? (hi - d) * 0.5 : Math.abs(d - 7) * 0.5) + 8 * rate / g.n;
        if (!best || note < best.note) best = Object.assign(v, { note, dx: horiz ? Math.sign(dx) : 0, dy: horiz ? 0 : Math.sign(dy), d });
      }
      if (best) propositions.push({ n: g.n, w: best });
    }
    // 4. chaque gardien libre va au mur qui en a le plus besoin
    libres.sort((a, b) => c.dist[tuile(b.x, b.y)] - c.dist[tuile(a.x, a.y)]);
    for (const a of libres) {
      let choix = null;
      for (const w of o.murs) { const b = besoin(w); if (w.gardes.length >= b * 2) continue; const v = (w.n + 1) / (w.gardes.length / b + 0.35); if (!choix || v > choix.v) choix = { v, w }; }
      if (o.murs.length < MURS_MAX) for (const p of propositions) { if (p.pris) continue; const v = (p.n + 1) / 0.35 * 4; if (!choix   /* fermer un couloir ouvert avant d'en doubler un */ || v > choix.v) choix = { v, p }; }
      if (!choix) break;
      if (choix.p) { choix.p.pris = true; choix.w = nouveauMur(o, choix.p.w, choix.p.n); }
      entrer(choix.w, a);
    }
  }
  function nouveauMur(o, v, n) {
    const w = { x: v.x, y: v.y, dx: v.dx, dy: v.dy, large: v.large, deb: v.deb, n2: v.n, pas: v.pas, n: n || 1, tete: 99, gardes: [], vu: R.t, t0: R.t };
    o.murs.push(w);
    return w;
  }
  // La horde est déjà là : le gardien se plante où il est, face à elle, au lieu de la traverser.
  function horde(a, r) {
    let n = 0, dx = 0, dy = 0;
    near(a.x, a.y, r, z => { if (dist2(z.x, z.y, a.x, a.y) < r * r && World.los(a.x, a.y, z.x, z.y)) { n++; dx += z.x - a.x; dy += z.y - a.y; } });
    return { n, dx, dy };
  }
  function planterIci(a, o, h) {
    const t = tuile(a.x, a.y), horiz = Math.abs(h.dx) > Math.abs(h.dy), v = travers(t, horiz), sx = horiz ? Math.sign(h.dx) || 1 : 0, sy = horiz ? 0 : Math.sign(h.dy) || 1;
    const pres = o.murs && o.murs.find(w => w.dx === sx && w.dy === sy && Math.abs(w.x - v.x) + Math.abs(w.y - v.y) < 90 && w !== a.mur);
    if (a.mur && !a.mur.gardes.some(g => g.plante)) {   // personne n'est encore en place : c'est le mur qui vient ici
      const w = a.mur; Object.assign(w, { x: v.x, y: v.y, dx: sx, dy: sy, large: v.large, deb: v.deb, n2: v.n, pas: v.pas, vu: R.t, t0: R.t }); ranger(w);
    } else { sortir(a); if (!o.murs) o.murs = []; entrer(pres || nouveauMur(o, Object.assign(v, { dx: sx, dy: sy })), a); }
    a.plante = true; a.contactT = R.t;
  }
  // recul du mur entier, pas à pas et toujours face à la horde
  function reculerMurs(o, dt) {
    for (const w of o.murs || []) {
      if (!w.recule) continue;
      const c = champ(o), t = tuile(w.x, w.y), n = c.suiv[t];
      if (c.dist[t] === 65535 || n === t || World.nivT(n) !== World.nivT(t)) continue;
      const ex = (n % GW) - (t % GW), horiz = ex !== 0, v = travers(n, horiz), d = Math.hypot(v.x - w.x, v.y - w.y) || 1, m = Math.min(d, LENT * dt);
      w.x += (v.x - w.x) / d * m; w.y += (v.y - w.y) / d * m;
      if (horiz ? w.dx !== -ex : w.dy !== -Math.sign((n / GW | 0) - (t / GW | 0))) { w.dx = horiz ? -ex : 0; w.dy = horiz ? 0 : -Math.sign((n / GW | 0) - (t / GW | 0)); }
      w.large = v.large; w.deb = v.deb; w.n2 = v.n; w.pas = v.pas;
      placer(w);
    }
  }
  function penserGardien(a, o, c, loin, px, py) {
    murs(o); compterFoule(a);
    a.cible = choisirCible(a, o, 120, 1e9, 0);
    if (!a.plante) {
      const h = horde(a, 135);
      if (h.n >= 2) planterIci(a, o, h);
      else if (a.poste && Math.hypot(a.poste.x - a.x, a.poste.y - a.y) < 12) a.plante = true;
    }
    if (a.plante && a.poste) {
      a.mode = 'mur';
      const d = Math.hypot(a.poste.x - a.x, a.poste.y - a.y), k = Math.min(1, d / 14);
      if (d > 5) { a.mx = (a.poste.x - a.x) / d * k; a.my = (a.poste.y - a.y) / d * k; }
    } else if (a.poste) {
      a.mode = 'monte';
      const d = Math.hypot(a.poste.x - a.x, a.poste.y - a.y), k = Math.min(1, d / 40), w = a.mur;
      if (World.los(a.x, a.y, a.poste.x, a.poste.y)) { a.mx = (a.poste.x - a.x) / d * k; a.my = (a.poste.y - a.y) / d * k; }
      else suivre(a, champDe('m' + o.id + ':' + w.deb + ':' + w.pas, 2, () => [tuile(w.x, w.y)]));
    } else if (loin) { a.mode = 'rejoint'; allerVers(a, o.x, o.y, c, 80); }
    else allerVers(a, px, py, c, 26);
  }

  /* ---------- le bouclier : un vrai mur ----------
     Devant un gardien, un bouclier large de 2 × BOUCLIER arrête les zombies (pas les boss, qui passent en force) : deux gardiens
     ferment un couloir, un seul n'y laisse que deux fentes trop étroites pour un rôdeur. */
  // position du zombie par rapport au bouclier : u devant, v sur le côté ; null s'il n'est pas concerné
  function devantBouclier(a, z, marge) {
    const dx = z.x - a.x, dy = z.y - a.y;
    if (Math.abs(dx) > 90 + z.r || Math.abs(dy) > 90 + z.r) return null;
    const c = Math.cos(a.angle), s = Math.sin(a.angle), u = dx * c + dy * s, v = dy * c - dx * s;
    return u > 2 && u < AVANT + z.r + marge && Math.abs(v) < BOUCLIER + z.r * 0.6 ? { u, c, s } : null;
  }
  function arreter(a, z) {
    if (z.d.boss) return false;
    const q = devantBouclier(a, z, 0);
    if (!q) return false;
    const e = AVANT + z.r - q.u;
    z.x += q.c * e; z.y += q.s * e;
    a.contactT = R.t;
    return true;
  }
  // Un projectile (crachat) s'écrase sur le bouclier, ou sur le gardien lui-même. Appelé chez l'hôte comme chez l'invité.
  function parer(b) {
    for (const a of R.allies) {
      if (a.tr !== GARDIEN) continue;
      const dx = b.x - a.x, dy = b.y - a.y;
      if (Math.abs(dx) > 75 || Math.abs(dy) > 75) continue;
      const c = Math.cos(a.angle), s = Math.sin(a.angle), u = dx * c + dy * s, v = dy * c - dx * s;
      if ((u > -4 && u < AVANT + 12 && Math.abs(v) < BOUCLIER + 6 && b.vx * c + b.vy * s < 0) || dx * dx + dy * dy < (a.r + b.r) * (a.r + b.r)) {
        if (R.auth) blesser(a, b.dmg * 0.5, null);
        return true;
      }
    }
    return false;
  }
  const auBouclier = (a, z) => !!devantBouclier(a, z, 7);

  /* ---------- les ordres : R passe de l'assaut à la prudence, et inversement ---------- */
  function ordonner(p, ordre) {
    if (p.ordre === ordre) return;
    p.ordre = ordre; p.mursT = undefined;
    for (const w of (p.murs || []).slice()) if (!engage(w)) dissoudre(p, w);   // un mur qui tient la horde ne lâche pas
    for (const a of R.allies) if (a.tr && a.own === p.id) a.pensee = 0;
    fx('mordre', p.id, ordre === 'assaut' ? 1 : 0);
  }

  // d'où vient le danger pour ce héros ? (direction moyenne des zombies proches et en vue)
  function menace(o) {
    if (o.menace && R.t - o.menace.t < 0.2 && R.t >= o.menace.t) return o.menace;
    let dx = 0, dy = 0, n = 0;
    near(o.x, o.y, 420, z => {
      const ex = z.x - o.x, ey = z.y - o.y, d = Math.hypot(ex, ey) || 1;
      if (d > 420 || n > 40 || !World.los(o.x, o.y, z.x, z.y)) return;
      const w = (420 - d) / 420 * (z.d.boss ? 6 : 1);
      dx += ex / d * w; dy += ey / d * w; n++;
    });
    const l = Math.hypot(dx, dy);
    return o.menace = { t: R.t, n, dx: l > 0.01 ? dx / l : Math.cos(o.angle), dy: l > 0.01 ? dy / l : Math.sin(o.angle) };
  }

  /* ---------- invoquer ---------- */
  function debut(p) { p.tr = p.st.troupe.map(() => ({ n: p.st.charges, t: 0 })); p.ecran = 0; p.ecranT = 0; p.ecranCd = 0; p.fumCd = 0; p.ordre = 'prudent'; }
  const combien = (p, i) => { let n = 0; for (const a of R.allies) if (a.tr === i + 1 && a.own === p.id && !a.mort) n++; return n; };

  function invoquer(p, i) {
    const S = p.st.troupe[i], c = p.tr[i];
    if (!S || !S.ok || c.n <= 0) { fx('psfx', p.id, 'empty'); return false; }
    if (c.n >= p.st.charges) c.t = S.rech;   // la recharge part tout de suite, sans attendre la fin de l'invocation
    c.n--;
    const v = Math.max(1, R.wave), ech = waveDmgScale(v) * Math.sqrt(hardDmg(v)) * levelHp(R.level), D = TROUPES[i];
    for (let k = 0; k < (S.duo ? 2 : 1); k++) {
      const ang = p.angle + (S.duo ? (k ? 0.5 : -0.5) : 0);
      const a = { id: R.nextId++, tr: i + 1, own: p.id, rang: 1, S, ech, x: p.x + Math.cos(ang) * 48, y: p.y + Math.sin(ang) * 48, r: D.r, hp: S.vie * ech, maxHp: S.vie * ech,
        vie: S.duree, maxVie: S.duree, angle: p.angle, fireT: 0.2, grenT: 1.5, pensee: 0, mx: 0, my: 0, cible: null, muzzle: 0, hurtT: 0, coupT: 0, coups: 0, mode: 'escorte', vig: 0, aut: 0 };
      if (!World.los(p.x, p.y, a.x, a.y)) { a.x = p.x; a.y = p.y; }
      World.collide(a, a.r); Cartes.collideBarriers(a, a.r, false);
      R.allies.push(a);
    }
    fx('minvoc', p.id, i);
    return true;
  }

  /* ---------- le héros ---------- */
  function updateHeros(p, st, dt, inp) {
    p.fireT -= dt;
    p.rollCd = Math.max(0, p.rollCd - dt);
    p.ecranCd = Math.max(0, p.ecranCd - dt); p.fumCd = Math.max(0, p.fumCd - dt);
    if (p.ecranT > 0) { p.ecranT -= dt; if (p.ecranT <= 0) p.ecran = 0; }
    p.tr.forEach((c, i) => {
      if (c.n >= st.charges || !st.troupe[i].ok) { c.t = 0; return; }
      c.t -= dt;
      if (c.t <= 0) { c.n++; c.t = c.n < st.charges ? st.troupe[i].rech : 0; }
    });
    if (inp.pressed.ultimate || inp.pressed.ordre) ordonner(p, p.ordre === 'assaut' ? 'prudent' : 'assaut');   // R, ou le bouton au doigt
    for (let i = 0; i < 4; i++) if (inp.pressed['w' + i]) invoquer(p, i);
    if (inp.attack && p.fireT <= 0 && !p.dash) fire(p, st, st.weapons.pistol);
    if (inp.pressed.secondary && st.ecran && p.ecranCd <= 0) {
      p.ecran = st.ecran.pv * levelHp(R.level); p.ecranT = st.ecran.dur; p.ecranCd = st.ecran.cd; fx('psfx', p.id, 'heal');
    }
    if (inp.pressed.special && st.fumigene && p.fumCd <= 0) {
      const F = st.fumigene;
      R.fumees.push({ x: p.x, y: p.y, r: F.r, t: F.dur, max: F.dur, lent: F.lent });
      p.fumCd = F.cd; fx('psfx', p.id, 'crate');
    }
  }
  // fumigène : ralentit les zombies (appelé par updateZombies, après la remise à zéro des ralentis)
  function ralentir() {
    for (const f of R.fumees) near(f.x, f.y, f.r, z => { if (dist2(z.x, z.y, f.x, f.y) < f.r * f.r) z.slowF = Math.min(z.slowF, 1 - f.lent * (z.d.boss ? 0.4 : 1)); });
  }
  // part des dégâts que subit un héros à couvert d'un gardien (de loin : le mur se tient à plusieurs cases du Major)
  const COUVERT = 420;
  function couvert(p) {
    let m = 1;
    for (const a of R.allies) if (a.tr === GARDIEN && a.S.rempart && !a.mort && dist2(a.x, a.y, p.x, p.y) < COUVERT * COUVERT) m = Math.min(m, 1 - a.S.rempart);
    return m;
  }
  // Ange gardien : un soigneur proche empêche une chute (une fois par soigneur)
  function ange(p) {
    const a = R.allies.find(q => q.tr === SOIGNEUR && q.S.ange && !q.angeFait && !q.mort && dist2(q.x, q.y, p.x, p.y) < q.S.rayon * q.S.rayon);
    if (!a) return false;
    a.angeFait = true;
    p.hp = p.maxHp * 0.35; p.invuln = 1.5;
    fx('text', p.x, p.y - 34, 'ANGE GARDIEN', '#ffffff', 1.2, 1.3); fx('psfx', p.id, 'heal');
    return true;
  }
  // vitesse de relève apportée par les soigneurs au chevet d'un héros à terre
  function releve(p) {
    let v = 0;
    for (const a of R.allies) if (a.tr === SOIGNEUR && !a.mort && dist2(a.x, a.y, p.x, p.y) < 80 * 80) v = Math.max(v, a.S.releve);
    return v;
  }

  /* ---------- comportement de la troupe ---------- */
  // meilleure cible : proche de l'unité ET menaçante pour le Major
  function choisirCible(a, o, rayon, laisse, poids) {
    const c = [];
    near(a.x, a.y, rayon, z => {
      const d2 = dist2(z.x, z.y, a.x, a.y);
      if (z.dead || d2 > rayon * rayon) return;
      const dm = Math.hypot(z.x - o.x, z.y - o.y);
      if (dm > laisse) return;
      c.push([Math.sqrt(d2) + dm * poids - (z.d.boss ? 60 : 0), z]);
    });
    c.sort((p, q) => p[0] - q[0]);
    for (let i = 0; i < c.length && i < 10; i++) if (World.los(a.x, a.y, c[i][1].x, c[i][1].y)) return c[i][1];
    return null;
  }
  // recul : la direction libre la plus opposée aux zombies collés, en restant du côté du Major
  function reculer(a, o, rayon) {
    let rx = 0, ry = 0, n = 0;
    near(a.x, a.y, rayon, z => {
      const dx = a.x - z.x, dy = a.y - z.y, d = Math.hypot(dx, dy) || 1;
      if (d > rayon) return;
      rx += dx / d * (rayon - d) / rayon; ry += dy / d * (rayon - d) / rayon; n++;
    });
    if (!n) return false;
    const dO = Math.hypot(o.x - a.x, o.y - a.y) || 1;
    if (dO > 120) { rx += (o.x - a.x) / dO * 0.5; ry += (o.y - a.y) / dO * 0.5; }
    let best = null, bs = -1e9;
    for (let k = 0; k < 12; k++) {
      const g = k * TAU / 12, dx = Math.cos(g), dy = Math.sin(g);
      if (World.solidAt(a.x + dx * 40, a.y + dy * 40)) continue;
      const s = dx * rx + dy * ry;
      if (s > bs) { bs = s; best = [dx, dy]; }
    }
    if (best) { a.mx = best[0]; a.my = best[1]; a.mode = 'recul'; }
    return !!best;
  }

  function penser(a, o) {
    const c = champ(o), dO = Math.hypot(o.x - a.x, o.y - a.y), M = menace(o), S = a.S;
    a.mx = a.my = 0; a.mode = 'escorte';
    a.aut = dO < 350 ? o.st.autorite : 0;
    a.vig = 0;
    for (const b of R.allies) if (b.tr === SOIGNEUR && b.S.vigueur && !b.mort && dist2(b.x, b.y, a.x, a.y) < b.S.rayon * b.S.rayon) a.vig = Math.max(a.vig, b.S.vigueur);
    // place autour du Major quand rien ne presse (chacun la sienne)
    const g = a.id * 2.4, px = o.x + Math.cos(g) * 78, py = o.y + Math.sin(g) * 78;
    // Prudence : on reste à portée du Major. Assaut : on va chercher la horde, jusqu'à ASSAUT_MAX cases de lui.
    const assaut = o.ordre === 'assaut', dc = c.dist[tuile(a.x, a.y)];
    const loin = assaut ? dc > ASSAUT_MAX + 3 && dc !== 65535 : dO > 520 || (dc > 13 && dc !== 65535);
    const H = assaut ? champHorde() : null, dH = H ? H.dist[tuile(a.x, a.y)] : 65535;
    const avance = () => assaut && dH < 40 && dc <= ASSAUT_MAX && suivre(a, H);

    if (a.tr === SOLDAT) {
      a.cible = choisirCible(a, o, S.portee, S.portee + 260, 0.6);
      if (loin) { a.mode = 'rejoint'; allerVers(a, o.x, o.y, c, 90); }
      else if (reculer(a, o, assaut ? 70 : 85)) { /* il décroche en tirant */ }
      else if (assaut) { if (!a.cible || Math.hypot(a.cible.x - a.x, a.cible.y - a.y) > S.portee * 0.75) { a.mode = 'assaut'; if (!avance() && !a.cible) allerVers(a, px, py, c, 26); } }
      else if (dO > 190 || !a.cible) allerVers(a, px, py, c, 26);
    } else if (a.tr === COGNEUR) {
      a.cible = loin ? null : assaut ? choisirCible(a, o, 460, 1e9, 0) : choisirCible(a, o, 380, 380, 0.6);
      if (loin) { a.mode = 'rejoint'; allerVers(a, o.x, o.y, c, 80); }
      else if (a.cible) { a.mode = 'charge'; allerVers(a, a.cible.x, a.cible.y, c, a.r + a.cible.r + 12); }
      else if (avance()) a.mode = 'assaut';
      else allerVers(a, px, py, c, 26);
    } else if (a.tr === GARDIEN) {
      penserGardien(a, o, c, loin, px, py);
    } else {
      a.cible = null;
      const bas = R.players.find(q => q.down && !q.gone && champ(q).dist[tuile(a.x, a.y)] < 26);
      if (bas) { a.mode = 'relève'; allerVers(a, bas.x, bas.y, champ(bas), 34); return; }
      if (loin) { a.mode = 'rejoint'; allerVers(a, o.x, o.y, c, 70); return; }
      if (reculer(a, o, 70)) return;
      // la troupe tient la ligne : il soigne le plus abîmé, en restant derrière lui
      if (o.hp > o.maxHp * 0.5) {
        let pire = null, v = 0.8;
        for (const b of R.allies) if (b !== a && b.tr && b.own === a.own && !b.mort && b.hp / b.maxHp < v && (assaut || Math.hypot(b.x - o.x, b.y - o.y) < 480)) { v = b.hp / b.maxHp; pire = b; }
        if (pire) {
          const cb = champDe('s' + a.id, 0.4, () => [tuile(pire.x, pire.y)]);
          if (Math.hypot(pire.x - a.x, pire.y - a.y) > S.rayon * 0.65) { a.mode = 'soigne'; allerVers(a, pire.x, pire.y, cb, S.rayon * 0.55); }
          return;
        }
      }
      if (assaut) {   // il suit la troupe, un peu en retrait
        const tete = R.allies.find(b => (b.tr === GARDIEN || b.tr === COGNEUR) && b.own === a.own && !b.mort);
        if (tete) { allerVers(a, tete.x, tete.y, champDe('s' + a.id, 0.4, () => [tuile(tete.x, tete.y)]), S.rayon * 0.6); return; }
      }
      // un autre héros blessé tout près : on va le soigner, sinon à l'abri derrière le Major
      const bl = R.players.find(q => q !== o && !q.down && !q.gone && q.hp < q.maxHp * 0.6 && Math.hypot(q.x - o.x, q.y - o.y) < 360);
      if (bl && o.hp > o.maxHp * 0.5) allerVers(a, bl.x, bl.y, champ(bl), S.rayon * 0.6);
      else allerVers(a, o.x - M.dx * 52, o.y - M.dy * 52, c, 22);
    }
  }

  // coup circulaire ou en arc (cogneur, bouclier du gardien)
  function frapper(a, o, dmg, portee, arc, recul, etourdi) {
    let n = 0;
    near(a.x, a.y, portee + 50, z => {
      if (z.dead) return;
      const dx = z.x - a.x, dy = z.y - a.y, d = Math.hypot(dx, dy) || 1;
      if (d - z.r - a.r > portee || (arc < TAU && Math.abs(angDiff(Math.atan2(dy, dx), a.angle)) > arc / 2)) return;
      hitZombie(z, dmg, { kx: dx / d * recul / z.d.mass, ky: dy / d * recul / z.d.mass, canCrit: true, p: o });
      if (etourdi && !z.dead) z.stun = Math.max(z.stun, z.d.boss ? etourdi * 0.2 : etourdi);
      n++;
    });
    return n;
  }

  function agir(a, o, dt) {
    const S = a.S, cad = 1 + a.vig, z = a.cible && !a.cible.dead ? a.cible : null;
    a.fireT -= dt; a.grenT -= dt;
    if (a.tr === GARDIEN && a.plante) a.angle += angDiff(a.face, a.angle) * Math.min(1, dt * 10);   // face à la vague, sans se retourner
    else if (z) a.angle += angDiff(Math.atan2(z.y - a.y, z.x - a.x), a.angle) * Math.min(1, dt * 14);
    else if (a.mx || a.my) a.angle += angDiff(Math.atan2(a.my, a.mx), a.angle) * Math.min(1, dt * 8);
    if (a.tr === SOLDAT) {
      if (z && a.fireT <= 0) {
        a.fireT = 1 / (S.cad * cad); a.muzzle = 0.05;
        const g = Math.atan2(z.y - a.y, z.x - a.x) + rand(-0.04, 0.04);
        fx('mshot', a.own, Math.round(a.x + Math.cos(g) * (a.r + 8)), Math.round(a.y + Math.sin(g) * (a.r + 8)), Math.round(a.x), Math.round(a.y), Math.round(g * 1000) / 1000,
          Math.round(S.dmg * (1 + a.aut) * 10) / 10, S.perce, S.portee);
      }
      if (z && S.gren && a.grenT <= 0) {
        a.grenT = 0.5;
        let n = 0; near(z.x, z.y, 95, q => { if (dist2(q.x, q.y, z.x, z.y) < 95 * 95) n++; });
        if (n >= 5) { a.grenT = S.gren; fx('nade', a.own, Math.round(a.x), Math.round(a.y), Math.round(z.x), Math.round(z.y), 0.45, 0.1, S.dmg * 5 * (1 + a.aut), 95, 0, 1); }
      }
    } else if (a.tr === COGNEUR) {
      if (z && a.fireT <= 0 && Math.hypot(z.x - a.x, z.y - a.y) - z.r - a.r < S.portee * 0.8) {
        a.fireT = 1 / (S.cad * cad); a.coups++;
        const onde = S.onde && a.coups % S.onde === 0, por = onde ? S.portee * 1.7 : S.portee;
        a.angle = Math.atan2(z.y - a.y, z.x - a.x);
        const n = frapper(a, o, S.dmg * (1 + a.aut) * (onde ? 1.5 : 1), por, onde ? TAU : 2.6, S.recul, S.etourdi);
        if (S.vol && n) a.hp = Math.min(a.maxHp, a.hp + a.maxHp * S.vol * Math.min(n, 8));
        fx('mcoup', Math.round(a.x), Math.round(a.y), Math.round(a.angle * 100) / 100, Math.round(por + a.r), onde ? 1 : 0);
        a.coupT = 0.18;
      }
    } else if (a.tr === GARDIEN) {
      if (z && a.fireT <= 0 && Math.hypot(z.x - a.x, z.y - a.y) - z.r - a.r < S.portee) {
        a.fireT = 1 / (S.cad * cad);   // il frappe sans repousser : le recul faisait partir et revenir la horde
        frapper(a, o, S.dmg * a.ech * (1 + a.aut), S.portee, 2.2, 0, 0);
      }
    } else {
      for (const p of R.players) if (!p.down && !p.gone && p.hp < p.maxHp && dist2(p.x, p.y, a.x, a.y) < S.rayon * S.rayon) healPlayer(p, S.soin * dt, false);
      // la troupe : un seul soigneur à la fois par blessé (leurs soins s'additionnaient et rendaient les gardiens immortels)
      for (const b of R.allies) if (b !== a && !b.mort && b.hp < b.maxHp && b.soigneT !== R.t && dist2(b.x, b.y, a.x, a.y) < S.rayon * S.rayon) { b.soigneT = R.t; b.hp = Math.min(b.maxHp, b.hp + S.soin * FOULE.soin * (a.ech || 1) * dt); }
    }
  }

  // usure du bouclier : part d'un coup de face, et zombies devant lui (à moins de FOULE.r px) qui doublent ce coup, jusqu'à FOULE.max
  const FOULE = { face: 0.4, par: 14, max: 40, r: 190, soin: 1 };
  function compterFoule(a) {
    let n = 0; const c = Math.cos(a.angle), s = Math.sin(a.angle);
    near(a.x, a.y, FOULE.r, z => { const dx = z.x - a.x, dy = z.y - a.y; if (dx * dx + dy * dy < FOULE.r * FOULE.r && dx * c + dy * s > 0) n += z.d.mass < 1 ? 0.6 : 1; });
    a.foule = n;
  }
  // coup reçu d'un zombie (corps à corps ou onde de boss)
  function blesser(a, dmg, z) {
    a.hurtT = 0.2;
    // un coup pris sur le bouclier fait moins mal : c'est son métier, il est toujours devant
    // … mais toute la horde pousse derrière : trois zombies seulement atteignent le bouclier, la foule compte donc dans chaque coup
    const face = a.tr === GARDIEN && z && auBouclier(a, z) ? FOULE.face * (1 + Math.min(a.foule || 0, FOULE.max) / FOULE.par) : 1;
    a.hp -= dmg * face * (1 - (a.S.armure || 0));
    if (z && a.S.epines) hitZombie(z, dmg * a.S.epines, { silent: true, p: R.players[a.own] });
  }

  function partir(a) {
    a.mort = true;
    const D = TROUPES[a.tr - 1], tombe = a.hp <= 0;
    fx('mfin', Math.round(a.x), Math.round(a.y), a.tr - 1, tombe ? 1 : 0);
    if (a.S.sursaut) {
      near(a.x, a.y, 200, z => {
        const dx = z.x - a.x, dy = z.y - a.y, d = Math.hypot(dx, dy) || 1;
        if (d > 200) return;
        z.kbx += dx / d * 700 / z.d.mass; z.kby += dy / d * 700 / z.d.mass;
        z.stun = Math.max(z.stun, z.d.boss ? 0.5 : a.S.sursaut);
      });
      fx('ring', Math.round(a.x), Math.round(a.y), 0, TAU, 200, 0.4, '160,200,255');
    }
    return D;
  }

  function update(dt) {
    for (const f of R.fumees) f.t -= dt;
    if (R.fumees.some(f => f.t <= 0)) R.fumees = R.fumees.filter(f => f.t > 0);
    const T = R.allies.filter(a => a.tr);
    if (!T.length) return;
    for (const o of R.players) if (o.murs && o.murs.length) reculerMurs(o, dt);
    for (const a of T) {
      const o = R.players[a.own];
      a.vie -= dt; a.muzzle = Math.max(0, a.muzzle - dt); a.hurtT = Math.max(0, a.hurtT - dt); a.coupT = Math.max(0, a.coupT - dt);
      if (a.hp <= 0 || a.vie <= 0) { partir(a); continue; }
      a.pensee -= dt;
      if (a.pensee <= 0) { a.pensee = 0.15 + Math.random() * 0.05; penser(a, o); }
      agir(a, o, dt);
      const dO = Math.hypot(o.x - a.x, o.y - a.y);
      // à la traîne : on court ; un gardien court à son poste, puis ne fait plus que glisser
      const v = a.tr === GARDIEN && a.plante ? LENT + 10 : a.S.vit * (a.tr === GARDIEN ? 1.35 : a.mode === 'rejoint' || (dO > 330 && o.ordre !== 'assaut') ? 1.4 : 1);
      a.x += a.mx * v * dt; a.y += a.my * v * dt;
    }
    // elles ne s'empilent pas
    for (let i = 0; i < T.length; i++) for (let j = i + 1; j < T.length; j++) {
      const a = T[i], b = T[j], dx = b.x - a.x, dy = b.y - a.y, m = a.r + b.r + 2;
      if (Math.abs(dx) > m || Math.abs(dy) > m) continue;
      const d = Math.hypot(dx, dy) || 0.01;
      if (a.plante && b.plante) continue;
      if (a.plante) { if (d < m) { b.x += dx / d * (m - d) * 0.5; b.y += dy / d * (m - d) * 0.5; } continue; }   // le mur ne bouge pas
      if (b.plante) { if (d < m) { a.x -= dx / d * (m - d) * 0.5; a.y -= dy / d * (m - d) * 0.5; } continue; }
      if (d < m) { const k = (m - d) * 0.25 / d; a.x -= dx * k; a.y -= dy * k; b.x += dx * k; b.y += dy * k; }
    }
    for (const a of T) if (!a.mort) { World.collide(a, a.r); Cartes.collideBarriers(a, a.r, false); }
    if (T.some(a => a.mort)) R.allies = R.allies.filter(a => !a.mort);
  }

  /* ---------- effets (rejoués chez l'invité) ---------- */
  FX.minvoc = (pid, i) => {
    const p = R.players[pid], D = TROUPES[i];
    if (!audible(p.x, p.y)) return;
    for (let k = 0; k < 14; k++) particle(p.x + Math.cos(p.angle) * 48, p.y + Math.sin(p.angle) * 48, rand(-110, 110), rand(-110, 110), rand(0.25, 0.5), rand(3, 6), D.couleur);
    addText(p.x, p.y - 34, D.nom, D.couleur, 1.1, 1);
    Sfx.crate();
  };
  FX.mordre = (pid, assaut) => {
    const p = R.players[pid];
    if (!audible(p.x, p.y)) return;
    addText(p.x, p.y - 40, assaut ? 'À L\'ASSAUT !' : 'TENEZ LA LIGNE !', assaut ? '#ff8a4a' : '#9fd0ff', 1.3, 1.2);
    FX.ring(p.x, p.y, 0, TAU, 170, 0.45, assaut ? '255,130,70' : '150,205,255');
    if (assaut) Sfx.wave ? Sfx.wave() : Sfx.thump(); else Sfx.crate();
  };
  FX.mfin = (x, y, i, tombe) => {
    if (!audible(x, y)) return;
    addText(x, y - 24, TROUPES[i].nom + (tombe ? ' tombé' : ' : fin de service'), tombe ? '#ff8a7a' : '#cfe8c8', 0.95, 1.1);
    for (let k = 0; k < 12; k++) particle(x, y, rand(-110, 110), rand(-110, 110), rand(0.3, 0.6), rand(2, 4), tombe ? '#7a0f12' : TROUPES[i].couleur, tombe ? 'blood' : undefined);
  };
  // balle d'un soldat du Major : comptée pour lui (victimes, critiques)
  FX.mshot = (pid, x, y, px, py, ang, dmg, pierce, portee) => {
    R.bullets.push({ kind: 'b', owner: pid, x, y, px, py, vx: Math.cos(ang) * 1100, vy: Math.sin(ang) * 1100, r: 2.5, dmg, pierce, life: portee / 1100, hit: [], color: '#ffe0a0' });
    if (audible(x, y)) Sfx.shot();
  };
  FX.mcoup = (x, y, ang, r, onde) => {
    R.fx.push({ kind: 'push', x, y, angle: ang, arc: onde ? TAU : 2.6, range: r, t: 0, dur: onde ? 0.3 : 0.18, color: onde ? '255,170,90' : '255,215,160' });
    if (audible(x, y)) { if (onde) { Sfx.thump(); shakeAt(x, y, 3); } else Sfx.hit(); }
  };

  /* ---------- dessin ---------- */
  function dessiner(a) {
    const D = TROUPES[a.tr - 1], touche = a.hurtT > 0, S = R.players[a.own] && R.players[a.own].st.troupe ? R.players[a.own].st.troupe[a.tr - 1] : null;
    ctx.save(); ctx.translate(a.x, a.y);
    if (a.tr === SOIGNEUR && S) {   // zone de soin
      ctx.strokeStyle = 'rgba(130,255,170,' + (0.16 + 0.08 * Math.sin(R.t * 3)) + ')'; ctx.lineWidth = 2; ctx.fillStyle = 'rgba(110,255,160,0.05)';
      ctx.beginPath(); ctx.arc(0, 0, S.rayon, 0, TAU); ctx.fill(); ctx.stroke();
    }
    ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.beginPath(); ctx.ellipse(3, 5, a.r, a.r * 0.85, 0, 0, TAU); ctx.fill();
    ctx.strokeStyle = 'rgba(255,214,120,0.55)'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(0, 0, a.r + 4, 0, TAU); ctx.stroke();
    ctx.rotate(a.angle);
    const disque = (x, y, r, col) => { ctx.fillStyle = touche ? '#ffffff' : col; ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill(); };
    const corps = (col, bord, l, h) => { ctx.fillStyle = touche ? '#ffffff' : col; ctx.beginPath(); ctx.ellipse(-2, 0, l, h, 0, 0, TAU); ctx.fill(); ctx.strokeStyle = bord; ctx.lineWidth = 2; ctx.stroke(); };
    if (a.tr === SOLDAT) {
      ctx.fillStyle = '#2d2f2a'; ctx.fillRect(4, 3, 22, 5);
      if (a.muzzle > 0) { ctx.fillStyle = 'rgba(255,230,150,0.9)'; ctx.beginPath(); ctx.arc(28, 5, 5, 0, TAU); ctx.fill(); }
      corps('#5f7f46', '#26331c', 9, 13); disque(1, 0, 8, '#8fbf6a');
    } else if (a.tr === COGNEUR) {
      const av = a.coupT > 0 ? 16 : 0;   // le poing part en avant
      disque(13 + av, 11, 6.5, '#c98a5c'); disque(13 + (av ? 0 : 3), -11, 6.5, '#c98a5c');
      corps('#a34f26', '#3d1c0c', 12, 18); disque(1, 0, 9, '#d9a077');
      ctx.fillStyle = '#5a1c10'; ctx.fillRect(-6, -2, 13, 4);
    } else if (a.tr === GARDIEN) {
      corps('#41566f', '#17212d', 14, 20); disque(0, 0, 10, '#7fa8d8');
      const av = 0;
      // le grand bouclier, de la largeur qui arrête vraiment les zombies
      ctx.lineJoin = 'round'; ctx.lineCap = 'round';
      const pavois = () => { ctx.beginPath(); ctx.moveTo(AVANT - 9 + av, -BOUCLIER); ctx.lineTo(AVANT - 2 + av, -BOUCLIER * 0.55); ctx.lineTo(AVANT - 2 + av, BOUCLIER * 0.55); ctx.lineTo(AVANT - 9 + av, BOUCLIER); ctx.stroke(); };
      ctx.strokeStyle = '#2f4156'; ctx.lineWidth = 10; pavois();
      ctx.strokeStyle = touche ? '#ffffff' : '#b9cfe6'; ctx.lineWidth = 6; pavois();
      ctx.lineCap = 'butt'; ctx.lineJoin = 'miter';
    } else {
      ctx.fillStyle = '#8c2a2a'; ctx.fillRect(-15, -6, 8, 12);
      corps('#dfe6e2', '#6d7a74', 9, 13); disque(1, 0, 8, '#ffffff');
      ctx.fillStyle = '#d93636'; ctx.fillRect(-4, -1.5, 10, 3); ctx.fillRect(-0.5, -5, 3, 10);
    }
    ctx.restore();
    const w = a.r * 2.2;
    ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fillRect(a.x - w / 2, a.y - a.r - 14, w, 6);
    ctx.fillStyle = '#5ad86a'; ctx.fillRect(a.x - w / 2, a.y - a.r - 14, w * clamp(a.hp / a.maxHp, 0, 1), 3);
    ctx.fillStyle = D.couleur; ctx.fillRect(a.x - w / 2, a.y - a.r - 11, w * clamp(a.vie / a.maxVie, 0, 1), 2);
  }

  function dessinerFumees(vis) {
    for (const f of R.fumees) {
      if (!vis(f.x, f.y, f.r)) continue;
      const k = Math.min(1, f.t / 0.8, (f.max - f.t) / 0.4 + 0.2);
      for (let i = 0; i < 7; i++) {
        const g = i * TAU / 7 + R.t * 0.15, d = i ? f.r * 0.5 : 0, x = f.x + Math.cos(g) * d, y = f.y + Math.sin(g) * d, r = f.r * 0.62;
        const gr = ctx.createRadialGradient(x, y, 0, x, y, r);
        gr.addColorStop(0, 'rgba(190,196,190,' + 0.26 * k + ')'); gr.addColorStop(1, 'rgba(150,156,150,0)');
        ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
      }
    }
  }

  return { FOULE, arreter, auBouclier, parer, ordonner, SOLDAT, COGNEUR, GARDIEN, SOIGNEUR, debut, combien, invoquer, updateHeros, ralentir, couvert, ange, releve, update, blesser, dessiner, dessinerFumees };
})();
