'use strict';
/* LE DERNIER REMPART — IA des héros (Rōnin, Soldat, Major, Médium).
   Reprise du pilote automatique de Horde, généralisée : elle remplit p.input pour n'importe quel héros,
   reste près de son coéquipier et va le relever quand il est à terre.
   Réfléchit toutes les ~0,12 s ; entre deux réflexions elle garde son objectif et vise à chaque image.
   p.skill (0 → 1) : plus tard réglé par la branche « Entraînement de l'IA » ; à 1 elle ne fait plus d'erreur. */

const IA = (() => {
  const N = GTOT;
  const zd = new Uint8Array(N), bd = new Uint8Array(N), par = new Int32Array(N), q = new Int32Array(N);
  const NB = [-1, 1, -GW, GW];
  const tileOf = (x, y) => ((y / TILE) | 0) * GW + ((x / TILE) | 0);
  const center = i => ({ x: (i % GW + 0.5) * TILE, y: ((i / GW | 0) + 0.5) * TILE });

  // zd : distance (en tuiles) au zombie le plus proche ; bd : distance de marche depuis le héros, en évitant les zombies.
  function fields(p) {
    zd.fill(255);
    let h = 0, t = 0;
    for (const z of R.zombies) {
      if (z.dead || z.air) continue;   // (en l'air grâce au Médium : inoffensif)
      const i = tileOf(z.x, z.y);
      if (!World.solid[i] && zd[i]) { zd[i] = 0; q[t++] = i; }
    }
    while (h < t) {
      const i = q[h++], d = zd[i] + 1;
      if (d > 14) continue;
      // les zombies ne passent pas les murs posés : derrière un mur, on est à l'abri
      for (const o of NB) { let n = i + o; if (World.solid[n] || R.wallAt[n]) continue; if (World.portal[n] >= 0) n = World.portal[n]; if (zd[n] > d) { zd[n] = d; q[t++] = n; } }
    }
    bd.fill(255);
    const s = tileOf(p.x, p.y);
    h = 0; t = 0; bd[s] = 0; par[s] = -1; q[t++] = s;
    while (h < t) {
      const i = q[h++], d = bd[i] + 1;
      if (d > 70) continue;
      for (const o of NB) {
        let n = i + o;
        if (World.solid[n] || Cartes.murSolide(n, true)) continue;
        if (World.portal[n] >= 0) n = World.portal[n];   // escalier : on arrive à l'autre niveau
        if (bd[n] <= d || zd[n] <= 1) continue;
        bd[n] = d; par[n] = i; q[t++] = n;
      }
    }
    return { s, n: t };
  }

  // prochain point de passage vers la tuile visée (on remonte le chemin jusqu'à 2 tuiles du héros) ;
  // si ce chemin prend un escalier, on vise la tuile d'escalier du niveau où l'on est
  let nivH = 0;
  function stepToward(i) {
    if (bd[i] === 255) return null;
    while (bd[i] > 2 && par[i] >= 0) i = par[i];
    if (World.nivT(i) !== nivH) {
      let k = i;
      while (par[k] >= 0 && World.nivT(par[k]) !== nivH) k = par[k];
      return center(World.versNiv(k, nivH));
    }
    return center(i);
  }
  // aller vers w : tout droit s'il est tout près et au même niveau, sinon par le chemin
  const vers = (w, i) => bd[i] <= 2 && World.nivDe(w.y) === nivH ? { x: w.x, y: w.y } : stepToward(i);

  function mateOf(p) { return R.players.find(o => o !== p && !o.gone) || null; }

  function think(p) {
    const st = p.st, sam = p.cls === 'samurai', major = p.cls === 'major', medium = p.cls === 'medium', skill = p.skill == null ? 1 : p.skill;
    const mate = mateOf(p);
    const { s, n } = fields(p);
    nivH = World.nivDe(p.y);
    let close = 0, mid = 0;
    for (const z of R.zombies) {
      if (z.dead || z.air) continue;
      const dx = Math.abs(z.x - p.x), dy = Math.abs(z.y - p.y);
      if (dx > 240 || dy > 240) continue;
      const d = Math.hypot(dx, dy);
      if (d < 115) close++;
      if (d < 240) mid++;
    }
    for (const b of R.bombs) if (Math.hypot(b.x - p.x, b.y - p.y) < b.r + 40) close += 6;
    const hpf = p.hp / p.maxHp;
    let goal = null, mode = 'libre';

    // 1. relever le coéquipier à terre, sauf si c'est du suicide
    // (un Médium qui relève à distance n'a pas besoin d'aller jusqu'à lui : il se bat de là où il est)
    const deLoin = medium && st.main >= 3 && mate && dist2(mate.x, mate.y, p.x, p.y) < 380 * 380;
    if (mate && mate.down && !deLoin && !(close >= 10 && hpf < 0.35)) {
      const mi = tileOf(mate.x, mate.y);
      const d = Math.hypot(mate.x - p.x, mate.y - p.y);
      // combien de zombies sur le coéquipier à terre ?
      let surMate = 0;
      near(mate.x, mate.y, 120, z => { if (dist2(z.x, z.y, mate.x, mate.y) < 120 * 120) surMate++; });
      if (!sam && !major && surMate >= 4 && d > 110 && d < 420 && (!medium || World.los(p.x, p.y, mate.x, mate.y))) {
        // le Soldat dégage d'abord la zone à distance (grenade sur le paquet, puis tir) avant d'approcher
        goal = { x: p.x, y: p.y }; mode = 'couvre';
        if (p.st.grenades && p.grenades > 0 && p.nadeCd <= 0) { p.nadeAim = { x: mate.x, y: mate.y, t: R.t }; p.input.pressed.secondary = true; }
      } else {
        if (d < 55) goal = { x: p.x, y: p.y };                      // on reste à côté : la relève avance
        else if (bd[mi] !== 255) goal = vers(mate, mi);
        else if (World.memeNiv(mate, p)) goal = { x: mate.x, y: mate.y };   // chemin bouché : on fonce quand même
        mode = 'relève';
        // le Rōnin repousse la horde autour du coéquipier pendant la relève
        if (sam && d < 140 && surMate >= 3) {
          if (p.st.push && p.pushCd <= 0 && p.energy > p.st.push.cost) p.input.pressed.secondary = true;
          if (p.st.ult && p.ultCd <= 0 && p.energy > p.st.ult.cost && surMate >= 6) p.input.pressed.ultimate = true;
        }
      }
    }

    // 2. fuir quand la pression est trop forte
    // le Major : sa troupe fait écran, il ne décroche que si la horde le touche ou s'il est seul
    let troupe = 0;
    if (major) for (const a of R.allies) if (a.own === p.id && a.tr && dist2(a.x, a.y, p.x, p.y) < 260 * 260) troupe++;
    const flee = sam ? (close >= 6 || (hpf < 0.4 && close >= 2)) : major && troupe >= 2 ? close >= 3 || (hpf < 0.5 && close >= 1) : zd[s] <= 4 || close >= 1;
    if (!goal && flee) {
      let best = -1e9, bi = s;
      for (let k = 0; k < n; k++) {
        const i = q[k];
        if (bd[i] > 10) break;
        let sc = Math.min(zd[i], 14) * 3 - bd[i] * 0.4 + (World.roomT[i] ? 1 : 0);
        // ne pas abandonner le coéquipier : on préfère fuir de son côté
        if (mate && !mate.down) {
          const c = center(i);
          sc -= Math.min(12, Math.hypot(c.x - mate.x, c.y - mate.y) / TILE) * 0.35;
        }
        if (sc > best) { best = sc; bi = i; }
      }
      goal = stepToward(bi);
      mode = 'fuite';
    }

    // 3. sinon : rejoindre le coéquipier s'il est loin, puis relique, caisses, âmes, et le Rōnin va au contact
    if (!goal) {
      const want = [];
      const far = mate && !mate.down && Math.hypot(mate.x - p.x, mate.y - p.y) > 380;
      if (far) want.push(mate);
      if (R.relic) want.push(R.relic);
      if (p.cls === 'soldier') for (const c of R.crates) if (Math.hypot(c.x - p.x, c.y - p.y) < 900) want.push(c);
      let bo = null, bod = 500;
      for (const o of R.orbs) { const d = Math.hypot(o.x - p.x, o.y - p.y); if (d < bod) { bod = d; bo = o; } }
      if (bo && (zd[s] > 6 || sam)) want.push(bo);
      if (sam && !far) {
        const t = aimTarget(p);
        if (t) { const d = Math.hypot(t.x - p.x, t.y - p.y); if (d < 420 && d > 50) want.unshift(t); }
      }
      for (const w of want) {
        const i = tileOf(w.x, w.y);
        if (bd[i] !== 255) { goal = vers(w, i); mode = w === mate ? 'regroupe' : 'cherche'; break; }
      }
    }
    p.ai.goal = goal; p.ai.mode = mode;

    // pouvoirs (une IA peu entraînée en oublie)
    const inp = p.input, use = k => { if (Math.random() < 0.5 + skill * 0.5) inp.pressed[k] = true; };
    if (major) {
      // invoque quand la horde approche : gardien et cogneur si elle est au contact, soigneur si quelqu'un souffre
      const T = st.troupe, pret = i => T[i].ok && p.tr[i].n > 0, plein = i => p.tr[i].n >= st.charges;
      if (zd[s] <= 12 || mid) {
        if (pret(2) && (mid >= 3 || plein(2))) use('w2');
        if (pret(1) && (mid >= 2 || plein(1))) use('w1');
        if (pret(0)) use('w0');
        if (pret(3) && (plein(3) || hpf < 0.7 || (mate && mate.hp < mate.maxHp * 0.6))) use('w3');
      }
      if (mate && mate.down && pret(3)) use('w3');
      // ordres : à l'assaut avec une troupe fournie et le champ libre autour de lui, sinon prudence
      let total = 0; for (const a of R.allies) if (a.own === p.id && a.tr) total++;
      if (p.ordre === 'prudent' ? total >= 7 && hpf > 0.7 && close === 0 && mid < 6 : total < 4 || hpf < 0.5 || close >= 3) use('ordre');
      if (st.ecran && p.ecranCd <= 0 && close >= 2 && hpf < 0.8) use('secondary');
      if (st.fumigene && p.fumCd <= 0 && (close >= 4 || (mode === 'relève' && mid >= 4))) use('special');
      if (st.roll && p.rollCd <= 0 && close >= 4 && mode === 'fuite') use('mobility');
      return;
    }
    if (medium) {
      // coéquipier à terre et encerclé : le puits, posé derrière lui, décolle la horde pendant que la Main secourable le tire
      const dm = mate && mate.down ? Math.hypot(mate.x - p.x, mate.y - p.y) : 1e9;
      if (st.puits && p.puitsCd <= 0 && dm < 420 && World.los(p.x, p.y, mate.x, mate.y)) {
        const k = 1 + st.puits.r * 0.7 / (dm || 1);
        p.nadeAim = { x: p.x + (mate.x - p.x) * k, y: p.y + (mate.y - p.y) * k, t: R.t };
        inp.pressed.special = true;
        return;
      }
      const vise = k => { const s = Medium.viser(p, k); if (s) p.nadeAim = { x: s.x, y: s.y, t: R.t }; return !!s; };
      if (st.puits && p.puitsCd <= 0 && (mid >= 10 || (close >= 3 && mid >= 6)) && !p.nTenus && vise('special')) use('special');
      else if (p.nTenus) { if (p.tenueT < st.emprise.tenue - 0.3 && (vise('secondary') || p.tenueT < 0.6)) use('secondary'); }   // lance sur le plus gros paquet
      else if (p.saisieCd <= 0 && (mid >= 3 || close) && vise('secondary')) use('secondary');
      if (st.apes && p.apesCd <= 0 && (close >= 6 || (close >= 3 && (hpf < 0.5 || mode === 'relève')))) use('ultimate');
      if (st.roll && p.rollCd <= 0 && mode === 'fuite' && (close >= 3 || (close >= 1 && hpf < 0.5))) use('mobility');
      return;
    }
    if (mode === 'relève' && close < 3) return;
    if (sam) {
      if (st.push && close >= 5 && p.pushCd <= 0 && p.energy > st.push.cost + st.swordCost * 2) use('secondary');
      if (st.stasis && mid >= 10 && p.stasisT <= 0 && p.stasisCd <= 0 && p.energy > st.stasis.cost + st.swordCost * 2) use('special');
      if (st.ult && close >= 8 && p.ultCd <= 0 && p.energy > st.ult.cost) use('ultimate');
      if (st.dash && close >= 8 && hpf < 0.4 && p.energy > st.dash.cost) use('mobility');
    } else {
      if (st.grenades && mid >= 10 && p.grenades > 0 && p.nadeCd <= 0) {
        const spot = grenadeSpot(p, st.grenades.radius);
        if (spot) { p.nadeAim = { x: spot.x, y: spot.y, t: R.t }; use('secondary'); }
      }
      if (st.roll && close >= 4 && p.rollCd <= 0) use('mobility');
      if (st.adren && mid >= 12 && p.adrenCd <= 0) use('special');
      if (st.turret && mid >= 8 && p.turretCd <= 0) use('ultimate');
      // toujours la meilleure arme chargée
      const bw = bestWeapon(p);
      if (bw !== p.weapon && p.ammo[bw] > 0) p.weapon = bw;
    }
  }

  // À chaque pas : réfléchit de temps en temps, puis se dirige vers l'objectif et vise la horde.
  function control(p, dt) {
    if (!p.ai) p.ai = { t: Math.random() * 0.1, goal: null, mode: 'libre' };
    const inp = p.input, skill = p.skill == null ? 1 : p.skill;
    if (p.down) { inp.mx = inp.my = 0; inp.attack = false; return; }
    p.ai.t -= dt;
    if (p.ai.t <= 0) { p.ai.t = 0.12 + (1 - skill) * 0.3; think(p); }
    const g = p.ai.goal;
    inp.mx = inp.my = 0;
    if (g) {
      const dx = g.x - p.x, dy = g.y - p.y, d = Math.hypot(dx, dy);
      if (d > 6) { inp.mx = dx / d; inp.my = dy / d; }
    }
    let t = aimTarget(p);
    if (p.ai.mode === 'couvre') {
      const mate = mateOf(p);
      if (mate) { let best = null, bd2 = 1e18; near(mate.x, mate.y, 160, z => { const d = dist2(z.x, z.y, mate.x, mate.y); if (d < bd2 && World.los(p.x, p.y, z.x, z.y)) { bd2 = d; best = z; } }); if (best) t = best; }
    }
    if (t) {
      p.angle = Math.atan2(t.y - p.y, t.x - p.x);
      p.aimX = t.x; p.aimY = t.y;
      const d = Math.hypot(t.x - p.x, t.y - p.y);
      inp.attack = p.cls === 'samurai' ? d - t.r < p.st.swordRange * 1.05 : d < (p.st.weapons[p.weapon].range || 600) + 40;
    } else {
      inp.attack = false;
      if (inp.mx || inp.my) p.angle = Math.atan2(inp.my, inp.mx);
      p.aimX = p.x + Math.cos(p.angle) * 300; p.aimY = p.y + Math.sin(p.angle) * 300;
    }
  }

  return { control, think };
})();
