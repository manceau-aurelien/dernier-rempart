'use strict';
/* LE DERNIER REMPART — IA de l'Invocateur (quand aucun humain ne tient ce rôle).
   Elle réfléchit toutes les ~0,4 à 1,1 s : fusionne d'abord, puis invoque ce qui protège le mieux les héros :
   frappe sur le plus gros groupe, mur dans le couloir par où arrive la horde, soldat à côté du héros en danger.
   Sa maîtrise vient de la branche « Entraînement de l'IA » (R.inv.st.ia, de 0,4 à 1) : moins entraînée, elle hésite,
   oublie des fusions et vise moins juste. */

const IAInv = (() => {
  let t = 1.5;
  const tuile = (x, y) => ((y / TILE) | 0) * GW + ((x / TILE) | 0);
  const centre = i => ({ x: (i % GW + 0.5) * TILE, y: ((i / GW | 0) + 0.5) * TILE });
  const heros = () => R.players.filter(p => !p.gone);
  const debout = () => R.players.filter(p => !p.gone && !p.down);

  // pression autour d'un héros : zombies à moins de r
  function autour(p, r) {
    let n = 0;
    near(p.x, p.y, r, z => { if (dist2(z.x, z.y, p.x, p.y) < r * r) n++; });
    return n;
  }

  // le meilleur centre de frappe : beaucoup de zombies près des héros
  function cibleFrappe(rayon) {
    const hs = heros();
    const cands = [];
    for (const z of R.zombies) {
      if (z.dead) continue;
      if (hs.some(h => Math.abs(z.x - h.x) < 900 && Math.abs(z.y - h.y) < 900)) cands.push(z);
    }
    if (!cands.length) return null;
    const pas = Math.max(1, Math.ceil(cands.length / 80)), r2 = rayon * rayon;
    let best = null;
    for (let i = 0; i < cands.length; i += pas) {
      const a = cands[i];
      let n = 0, sx = 0, sy = 0;
      near(a.x, a.y, rayon, z => { if (dist2(z.x, z.y, a.x, a.y) < r2) { const w = z.d.boss ? 8 : z.d.mass >= 4 ? 3 : 1; n += w; sx += z.x * w; sy += z.y * w; } });
      if (!best || n > best.n) best = { n, x: sx / n, y: sy / n };
    }
    return best;
  }

  // Le couloir par où arrive la horde : on suit le champ de flux depuis les zombies jusqu'à 5-7 tuiles des héros.
  function spotMur() {
    const compte = new Map();
    let vus = 0;
    for (const z of R.zombies) {
      if (z.dead || vus > 260) continue;
      let i = tuile(z.x, z.y), d = World.dist[i];
      if (d === 65535 || d < 6 || d > 30) continue;
      vus++;
      for (let k = 0; k < 40 && World.dist[i] > 6; k++) i = World.nextT[i];
      compte.set(i, (compte.get(i) || 0) + 1);
    }
    const tri = [...compte.entries()].sort((a, b) => b[1] - a[1]);
    for (const [i, n] of tri.slice(0, 12)) {
      if (World.roomT[i] || R.wallAt[i]) continue;
      const c = centre(i), plan = Cartes.planMur(c.x, c.y);
      if (!plan.ok || plan.tiles.length > (World.carte === 'ville' ? 5 : 3)) continue;
      if (R.players.some(p => !p.gone && plan.tiles.some(tt => { const q = centre(tt); return Math.abs(q.x - p.x) < TILE && Math.abs(q.y - p.y) < TILE; }))) continue;
      return { x: c.x, y: c.y, n };
    }
    return null;
  }

  // un soldat juste derrière le héros le plus menacé (à l'opposé de la horde)
  function spotSoldat() {
    let h = null, hn = -1;
    for (const p of heros()) { const n = autour(p, 300) + (p.down ? 20 : 0); if (n > hn) { hn = n; h = p; } }
    if (!h) return null;
    let sx = 0, sy = 0, n = 0;
    near(h.x, h.y, 300, z => { sx += z.x; sy += z.y; n++; });
    let dx = 0, dy = 0;
    if (n) { dx = h.x - sx / n; dy = h.y - sy / n; const l = Math.hypot(dx, dy) || 1; dx /= l; dy /= l; }
    for (const d of [70, 45, 0]) {
      const x = h.x + dx * d, y = h.y + dy * d;
      if (!World.solidAt(x, y) && !Cartes.murSolide(tuile(x, y), false)) return { x, y, n: hn };
    }
    return { x: h.x, y: h.y, n: hn };
  }

  function fusionner(I, skill) {
    // les paires identiques, du rang le plus haut au plus bas
    const ids = [...I.main].sort((a, b) => b.rang - a.rang);
    for (const a of ids) for (const b of ids) {
      if (a !== b && !Cartes.peutFusionner(a, b)) {
        if (Math.random() > 0.55 + 0.45 * skill) return false;   // oubli d'une IA peu entraînée
        Cartes.fusionner(a.id, b.id);
        return true;
      }
    }
    return false;
  }

  function poser(c, x, y, skill) {
    const err = (1 - skill) * 110;
    return !Cartes.invoquer(c.id, x + rand(-err, err), y + rand(-err, err)) || !Cartes.invoquer(c.id, x, y);
  }

  function penser() {
    const I = R.inv, skill = I.st.ia;
    if (Math.random() < (1 - skill) * 0.35) return;          // hésitation
    while (fusionner(I, skill)) { /* toutes les fusions possibles */ }
    const ds = debout();
    const danger = R.players.some(p => !p.gone && (p.down || (p.hp < p.maxHp * 0.35 && autour(p, 160) >= 5)));
    const pression = Math.max(0, ...heros().map(p => autour(p, 320)));
    if (I.charges > 0) {
      const parRang = fam => I.main.filter(c => c.fam === fam).sort((a, b) => b.rang - a.rang);
      // 1. frappes : du rang le plus haut au plus bas, si le groupe vaut la carte
      for (const c of parRang('frappe')) {
        if (c.rang === 4) { if (R.zombies.length >= 160 || (danger && R.zombies.length >= 60)) { Cartes.invoquer(c.id, R.cam.x, R.cam.y); return; } continue; }
        const C = carte(c), cib = cibleFrappe(C.rayon * I.st.artRayon);
        const seuil = [8, 12, 40][c.rang - 1] * (danger ? 0.6 : 1);
        // 18/12/2026 : l'ogive ne tue plus, elle étourdit ; l'IA la garde pour quand les héros sont pressés
        if (c.rang === 3 && !danger && pression < 25) continue;
        if (cib && cib.n >= seuil && poser(c, cib.x, cib.y, skill)) return;
      }
      // 2. murs : dans le couloir de la horde
      const murs = parRang('mur');
      if (murs.length) {
        const sp = spotMur();
        const seuil = murs[0].rang >= 3 ? 14 : 8;
        if (sp && sp.n >= seuil && !Cartes.invoquer(murs[0].id, sp.x, sp.y)) return;
      }
      // 3. soldats : près du héros menacé
      const sols = parRang('soldat');
      if (sols.length && (danger || pression >= 8 || I.main.length >= I.mainMax)) {
        const sp = spotSoldat();
        if (sp && poser(sols[0], sp.x, sp.y, skill)) return;
      }
    }
    // main pleine et rien d'utile : on jette la carte la plus faible (jamais un rang 3 ou 4)
    if (I.main.length >= I.mainMax && !ds.every(p => autour(p, 320) >= 6)) {
      const faible = [...I.main].sort((a, b) => a.rang - b.rang)[0];
      if (faible && faible.rang <= 2 && !I.main.some(c => c !== faible && c.fam === faible.fam && c.rang === faible.rang)) Cartes.defausser(faible.id);
    }
  }

  function update(dt) {
    if (!R.auth || !R.inv || !R.invAI) return;
    t -= dt;
    if (t > 0) return;
    t = 1.1 - 0.7 * R.inv.st.ia + Math.random() * 0.2;
    // la « caméra » de l'IA suit les héros (utile pour la frappe totale et l'affichage)
    const ds = debout(), l = ds.length ? ds : heros();
    if (R.role !== 'inv' && l.length) { /* le joueur garde sa caméra */ }
    penser();
  }

  return { update, cibleFrappe, spotMur, spotSoldat };
})();
