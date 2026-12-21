'use strict';
/* LE DERNIER REMPART — dessin de la ville (21/12/2026) : sols, murs, toits, barricades, épaves, arbres, escaliers,
   et la rue qu'on voit en contrebas depuis les étages. La carte elle-même est fabriquée dans world.js. */

const Ville = (() => {
  let S = null;
  const rnd = (() => { let s = 777; return () => { s = (s * 16807) % 2147483647; return s / 2147483647; }; })();
  const toile = (f) => { const c = document.createElement('canvas'); c.width = c.height = TILE; f(c.getContext('2d')); return c; };
  const bruit = (g, n, cols, w0, w1) => { for (let i = 0; i < n; i++) { g.fillStyle = cols[(rnd() * cols.length) | 0]; g.fillRect(rnd() * TILE, rnd() * TILE, w0 + rnd() * (w1 - w0), w0 + rnd() * (w1 - w0)); } };

  function fabriquer() {
    S = { sol: [], mur: [], toit: [] };
    // sols : 0 chaussée, 1 trottoir, 2 intérieur, 3 passerelle, 4 souterrain, 5 station, 6 herbe, 7 place, 8 gravats
    S.sol[0] = toile(g => { g.fillStyle = '#2c2e31'; g.fillRect(0, 0, TILE, TILE); bruit(g, 40, ['rgba(255,255,255,0.035)', 'rgba(0,0,0,0.18)'], 1, 3); });
    S.sol[1] = toile(g => {
      g.fillStyle = '#4a4845'; g.fillRect(0, 0, TILE, TILE);
      g.strokeStyle = 'rgba(0,0,0,0.3)'; g.lineWidth = 1;
      for (let i = 0; i <= TILE; i += 24) { g.beginPath(); g.moveTo(i + 0.5, 0); g.lineTo(i + 0.5, TILE); g.stroke(); g.beginPath(); g.moveTo(0, i + 0.5); g.lineTo(TILE, i + 0.5); g.stroke(); }
      bruit(g, 16, ['rgba(255,255,255,0.04)', 'rgba(0,0,0,0.12)'], 1, 3);
    });
    S.sol[2] = toile(g => {
      g.fillStyle = '#4a3828'; g.fillRect(0, 0, TILE, TILE);
      g.strokeStyle = 'rgba(0,0,0,0.32)'; g.lineWidth = 1;
      for (let y = 0; y < TILE; y += 8) { g.beginPath(); g.moveTo(0, y + 0.5); g.lineTo(TILE, y + 0.5); g.stroke(); const x = ((y / 8) % 3) * 16; g.beginPath(); g.moveTo(x + 0.5, y); g.lineTo(x + 0.5, y + 8); g.stroke(); }
      bruit(g, 14, ['rgba(255,220,170,0.05)', 'rgba(0,0,0,0.12)'], 1, 4);
    });
    S.sol[3] = toile(g => {
      g.fillStyle = '#4c5560'; g.fillRect(0, 0, TILE, TILE);
      g.strokeStyle = 'rgba(15,20,26,0.55)'; g.lineWidth = 1.5;
      for (let i = -TILE; i < TILE * 2; i += 8) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i + TILE, TILE); g.stroke(); }
      g.fillStyle = 'rgba(255,255,255,0.06)'; g.fillRect(0, 0, TILE, 2);
    });
    S.sol[4] = toile(g => { g.fillStyle = '#252e29'; g.fillRect(0, 0, TILE, TILE); bruit(g, 30, ['rgba(120,160,140,0.06)', 'rgba(0,0,0,0.22)'], 2, 6); if (rnd() < 0.6) { g.fillStyle = 'rgba(70,110,120,0.22)'; g.beginPath(); g.ellipse(rnd() * TILE, rnd() * TILE, 9, 5, rnd() * 3, 0, TAU); g.fill(); } });
    S.sol[5] = toile(g => {
      g.fillStyle = '#3b3e4a'; g.fillRect(0, 0, TILE, TILE);
      g.strokeStyle = 'rgba(220,225,240,0.12)'; g.lineWidth = 1;
      for (let i = 0; i <= TILE; i += 12) { g.beginPath(); g.moveTo(i + 0.5, 0); g.lineTo(i + 0.5, TILE); g.stroke(); g.beginPath(); g.moveTo(0, i + 0.5); g.lineTo(TILE, i + 0.5); g.stroke(); }
    });
    S.sol[6] = toile(g => {
      g.fillStyle = '#2b3c22'; g.fillRect(0, 0, TILE, TILE);
      bruit(g, 60, ['rgba(120,170,80,0.12)', 'rgba(0,0,0,0.15)', 'rgba(90,130,60,0.18)'], 1, 3);
    });
    S.sol[7] = toile(g => {
      g.fillStyle = '#463e32'; g.fillRect(0, 0, TILE, TILE);
      g.strokeStyle = 'rgba(0,0,0,0.35)'; g.lineWidth = 1;
      for (let y = 0; y < TILE; y += 12) for (let x = (y / 12) % 2 ? 6 : 0; x < TILE; x += 12) g.strokeRect(x + 0.5, y + 0.5, 11, 11);
      bruit(g, 12, ['rgba(255,230,180,0.05)'], 2, 5);
    });
    S.sol[8] = toile(g => { g.drawImage(S.sol[0], 0, 0); bruit(g, 14, ['#5a5048', '#3d3832', '#6a5f52'], 2, 6); });
    // murs : 0 béton, 1 brique, 2 roche, 3 rambarde, 4 bord ; 16 variantes selon les côtés ouverts (1 nord, 2 est, 4 sud, 8 ouest)
    const fonds = ['#5b5956', '#6a4434', '#34302b', '#344236', '#26241f'];
    for (let v = 0; v < 5; v++) for (let mask = 0; mask < 16; mask++) S.mur.push(toile(g => {
      g.fillStyle = fonds[v]; g.fillRect(0, 0, TILE, TILE);
      if (v === 1) {   // briques
        g.strokeStyle = 'rgba(0,0,0,0.35)'; g.lineWidth = 1;
        for (let row = 0; row < 6; row++) { const y = row * 8; g.beginPath(); g.moveTo(0, y + 0.5); g.lineTo(TILE, y + 0.5); g.stroke(); for (let x = row % 2 ? 8 : 0; x < TILE; x += 16) { g.beginPath(); g.moveTo(x + 0.5, y); g.lineTo(x + 0.5, y + 8); g.stroke(); } }
      } else if (v === 0) {   // béton : joints de dalles et fenêtres sombres
        g.strokeStyle = 'rgba(0,0,0,0.25)'; g.strokeRect(0.5, 0.5, TILE - 1, TILE - 1);
        bruit(g, 18, ['rgba(255,255,255,0.04)', 'rgba(0,0,0,0.12)'], 1, 4);
      } else if (v === 3) {   // rambarde : des barreaux sur du sol
        g.fillStyle = '#3b3a38'; g.fillRect(0, 0, TILE, TILE);
        g.fillStyle = '#7d8f6e'; for (let i = 4; i < TILE; i += 9) g.fillRect(i, 6, 3, TILE - 12);
        g.fillRect(0, 6, TILE, 3); g.fillRect(0, TILE - 9, TILE, 3);
      } else bruit(g, 30, ['rgba(255,255,255,0.035)', 'rgba(0,0,0,0.2)'], 2, 6);
      if (mask & 1) { g.fillStyle = 'rgba(200,190,175,0.45)'; g.fillRect(0, 0, TILE, 3); }
      if (mask & 8) { g.fillStyle = 'rgba(180,170,155,0.32)'; g.fillRect(0, 0, 3, TILE); }
      if (mask & 4) { g.fillStyle = 'rgba(0,0,0,0.55)'; g.fillRect(0, TILE - 5, TILE, 5); }
      if (mask & 2) { g.fillStyle = 'rgba(0,0,0,0.42)'; g.fillRect(TILE - 4, 0, 4, TILE); }
    }));
    // toits : gravier et rebord
    for (let mask = 0; mask < 16; mask++) S.toit.push(toile(g => {
      g.fillStyle = '#3d3632'; g.fillRect(0, 0, TILE, TILE);
      bruit(g, 50, ['rgba(255,240,220,0.05)', 'rgba(0,0,0,0.2)'], 1, 3);
      g.fillStyle = '#5c524a';
      if (mask & 1) g.fillRect(0, 0, TILE, 5);
      if (mask & 4) g.fillRect(0, TILE - 5, TILE, 5);
      if (mask & 8) g.fillRect(0, 0, 5, TILE);
      if (mask & 2) g.fillRect(TILE - 5, 0, 5, TILE);
    }));
    S.barr = toile(g => {
      g.drawImage(S.sol[0], 0, 0);
      g.fillStyle = '#8a6a3c';
      for (let r = 0; r < 3; r++) for (let i = 0; i < 3; i++) { g.beginPath(); g.ellipse(8 + i * 16 + (r % 2) * 6, 10 + r * 14, 9, 6, 0, 0, TAU); g.fill(); }
      g.strokeStyle = 'rgba(0,0,0,0.45)'; g.lineWidth = 1.5;
      for (let r = 0; r < 3; r++) for (let i = 0; i < 3; i++) { g.beginPath(); g.ellipse(8 + i * 16 + (r % 2) * 6, 10 + r * 14, 9, 6, 0, 0, TAU); g.stroke(); }
      g.strokeStyle = '#5a4026'; g.lineWidth = 4; g.beginPath(); g.moveTo(2, 4); g.lineTo(TILE - 2, TILE - 6); g.stroke();
    });
  }

  const N = { MUR: 1, VIDE: 2, TOIT: 3, BARR: 4, EPAVE: 5, ARBRE: 6 };
  const ouvert = t => { const k = World.kind[t]; return k === SOL || k === VIDE; };
  function masque(t, x, y, ly) {
    return (ly > 0 && ouvert(t - GW) ? 1 : 0) | (x < GW - 1 && ouvert(t + 1) ? 2 : 0) | (ly < GW - 1 && ouvert(t + GW) ? 4 : 0) | (x > 0 && ouvert(t - 1) ? 8 : 0);
  }

  // Sol du niveau affiché (tuiles x0..x1, lignes y0..y1 du plan) ; ombres des murs ; garde-corps au bord du vide.
  function sol(ctx, x0, x1, y0, y1) {
    if (!S) fabriquer();
    const kind = World.kind, deco = World.deco;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const t = y * GW + x;
      if (kind[t] !== SOL) continue;
      ctx.drawImage(S.sol[deco[t]] || S.sol[0], x * TILE, y * TILE);
      const n = kind[t - GW], w = kind[t - 1];
      if (n !== SOL && n !== VIDE) { ctx.fillStyle = 'rgba(0,0,0,0.38)'; ctx.fillRect(x * TILE, y * TILE, TILE, 13); }
      if (w !== SOL && w !== VIDE) { ctx.fillStyle = 'rgba(0,0,0,0.24)'; ctx.fillRect(x * TILE, y * TILE, 9, TILE); }
    }
    // garde-corps : là où le sol donne sur le vide
    ctx.fillStyle = '#9aa3ab';
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const t = y * GW + x;
      if (kind[t] !== SOL) continue;
      if (kind[t - GW] === VIDE) ctx.fillRect(x * TILE, y * TILE, TILE, 3);
      if (kind[t + GW] === VIDE) ctx.fillRect(x * TILE, y * TILE + TILE - 3, TILE, 3);
      if (kind[t - 1] === VIDE) ctx.fillRect(x * TILE, y * TILE, 3, TILE);
      if (kind[t + 1] === VIDE) ctx.fillRect(x * TILE + TILE - 3, y * TILE, 3, TILE);
    }
  }

  // Tout ce qui est plein : murs, toits, barricades, épaves, arbres (dessinés par-dessus les personnages, comme les murs du labyrinthe).
  function murs(ctx, x0, x1, y0, y1) {
    if (!S) fabriquer();
    const kind = World.kind, deco = World.deco;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const t = y * GW + x, k = kind[t];
      if (k === SOL || k === VIDE) continue;
      const ly = y % BANDE;
      if (k === N.MUR) ctx.drawImage(S.mur[Math.min(4, deco[t]) * 16 + masque(t, x, y, ly)], x * TILE, y * TILE);
      else if (k === N.TOIT) ctx.drawImage(S.toit[masque(t, x, y, ly) ^ 0], x * TILE, y * TILE);
      else if (k === N.BARR) ctx.drawImage(S.barr, x * TILE, y * TILE);
      else if (k === N.EPAVE) {
        if (deco[t]) continue;   // l'arrière de la voiture : dessinée depuis l'avant
        ctx.drawImage(S.sol[0], x * TILE, y * TILE); ctx.drawImage(S.sol[0], (x + 1) * TILE, y * TILE);
        const cx = (x + 1) * TILE, cy = y * TILE + TILE / 2, teinte = ['#6a3b30', '#3f4d5a', '#5a5a3a', '#4a3a52'][(x * 7 + y * 3) & 3];
        ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.beginPath(); ctx.roundRect(cx - 40, cy - 15, 84, 34, 10); ctx.fill();
        ctx.fillStyle = teinte; ctx.beginPath(); ctx.roundRect(cx - 43, cy - 18, 86, 34, 10); ctx.fill();
        ctx.fillStyle = 'rgba(20,28,36,0.85)'; ctx.beginPath(); ctx.roundRect(cx - 14, cy - 14, 30, 26, 5); ctx.fill();
        ctx.fillStyle = 'rgba(150,70,30,0.35)'; ctx.fillRect(cx - 38, cy - 10, 14, 8); ctx.fillRect(cx + 24, cy + 2, 12, 7);
      } else if (k === N.ARBRE) {
        ctx.drawImage(S.sol[6], x * TILE, y * TILE);
        const cx = x * TILE + TILE / 2, cy = y * TILE + TILE / 2, r = 30 + ((x * 13 + y * 7) % 7);
        ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.beginPath(); ctx.arc(cx + 6, cy + 8, r, 0, TAU); ctx.fill();
        ctx.fillStyle = '#28461f'; ctx.beginPath(); ctx.arc(cx, cy, r, 0, TAU); ctx.fill();
        ctx.fillStyle = '#35602a'; ctx.beginPath(); ctx.arc(cx - r * 0.25, cy - r * 0.25, r * 0.62, 0, TAU); ctx.fill();
      }
    }
  }

  // Les marches : elles montent vers « dx, dy » au niveau a, descendent au niveau b ; une flèche dit où elles mènent.
  function escaliers(ctx, nb, vis) {
    ctx.textAlign = 'center';
    for (const e of World.escaliers) {
      if (e.a !== nb && e.b !== nb) continue;
      const ex = e.dy ? 1 : 0, ey = e.dx ? 1 : 0, haut = e.a === nb;
      const ox = World.haut(nb);
      const x0 = Math.min(e.sx, e.sx + e.dx) * TILE, y0 = ox + Math.min(e.sy, e.sy + e.dy) * TILE;
      const w = (e.dx ? 2 : 3) * TILE, h = (e.dy ? 2 : 3) * TILE;
      if (!vis(x0 + w / 2, y0 + h / 2, 120)) continue;
      const vers = haut ? e.b : e.a, monte = NIV_ORDRE.indexOf(vers) > NIV_ORDRE.indexOf(nb);
      // dégradé : clair en haut des marches, sombre en bas
      const sx = e.dx, sy = e.dy, sens = haut ? 1 : -1;
      const gx0 = x0 + w / 2 - sx * w / 2 * sens, gy0 = y0 + h / 2 - sy * h / 2 * sens, gx1 = x0 + w / 2 + sx * w / 2 * sens, gy1 = y0 + h / 2 + sy * h / 2 * sens;
      const gr = ctx.createLinearGradient(gx0, gy0, gx1, gy1);
      gr.addColorStop(0, monte ? 'rgba(40,36,32,0.95)' : 'rgba(120,110,95,0.95)');
      gr.addColorStop(1, monte ? 'rgba(150,140,120,0.95)' : 'rgba(18,16,14,0.98)');
      ctx.fillStyle = gr; ctx.fillRect(x0, y0, w, h);
      ctx.strokeStyle = 'rgba(0,0,0,0.5)'; ctx.lineWidth = 2;
      for (let i = 1; i < 8; i++) {
        ctx.beginPath();
        if (e.dx) { const x = x0 + i * w / 8; ctx.moveTo(x, y0 + 2); ctx.lineTo(x, y0 + h - 2); }
        else { const y = y0 + i * h / 8; ctx.moveTo(x0 + 2, y); ctx.lineTo(x0 + w - 2, y); }
        ctx.stroke();
      }
      // flèche et destination
      const cx = x0 + w / 2, cy = y0 + h / 2;
      ctx.font = 'bold 13px system-ui, sans-serif';
      ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fillText((monte ? '▲ ' : '▼ ') + NIV_NOMS[vers], cx + 1, cy + 5);
      ctx.fillStyle = monte ? '#ffe7a0' : '#a8d8ff'; ctx.fillText((monte ? '▲ ' : '▼ ') + NIV_NOMS[vers], cx, cy + 4);
    }
  }

  /* Depuis un étage : la rue en contrebas, à travers le vide (sol, murs, horde), assombrie. vue = { x0, x1, y0, y1 } en tuiles du plan. */
  function dessous(ctx, nb, v, vx0, vy0, vx1, vy1) {
    if (!S) fabriquer();
    const kind = World.kind, deco = World.deco, dy = World.haut(nb), k0 = nb * BANDE;
    let rien = true;
    ctx.save();
    ctx.beginPath();
    for (let y = v.y0; y <= v.y1; y++) for (let x = v.x0; x <= v.x1; x++) if (kind[y * GW + x] === VIDE) { ctx.rect(x * TILE, y * TILE, TILE, TILE); rien = false; }
    if (rien) { ctx.restore(); return; }
    ctx.clip();
    ctx.translate(0, dy);
    // la rue : mêmes colonnes, lignes ramenées au niveau 0
    for (let y = v.y0; y <= v.y1; y++) for (let x = v.x0; x <= v.x1; x++) {
      const t0 = (y - k0) * GW + x;
      if (kind[y * GW + x] !== VIDE || t0 < 0) continue;
      const k = kind[t0];
      if (k === SOL) ctx.drawImage(S.sol[deco[t0]] || S.sol[0], x * TILE, (y - k0) * TILE);
      else if (k === N.BARR) ctx.drawImage(S.barr, x * TILE, (y - k0) * TILE);
      else { ctx.fillStyle = '#2a2724'; ctx.fillRect(x * TILE, (y - k0) * TILE, TILE, TILE); }
    }
    // la horde, les soldats et les héros qui sont dans la rue
    const yr0 = vy0 - dy - 60, yr1 = vy1 - dy + 60;
    for (const z of R.zombies) {
      if (z.dead || z.y < yr0 || z.y > yr1 || z.x < vx0 - 60 || z.x > vx1 + 60) continue;
      const set = Sprites.zombies[z.type][z.variant], im = spriteTourne(set.normal, z.angle);
      ctx.drawImage(im, z.x - im.width / 2, z.y - im.height / 2);
    }
    for (const a of R.allies) if (a.y > yr0 && a.y < yr1) { ctx.fillStyle = '#9fd28a'; ctx.beginPath(); ctx.arc(a.x, a.y, a.r || 12, 0, TAU); ctx.fill(); }
    for (const q of R.players) if (!q.gone && q.y > yr0 && q.y < yr1) { ctx.fillStyle = q.down ? '#ff6a6a' : '#e8f0ff'; ctx.beginPath(); ctx.arc(q.x, q.y, 15, 0, TAU); ctx.fill(); }
    // le tout un peu assombri (c'est loin en dessous), et l'ombre de l'étage portée sur la rue
    ctx.translate(0, -dy);
    ctx.fillStyle = 'rgba(10,16,28,0.34)'; ctx.fillRect(vx0, vy0, vx1 - vx0, vy1 - vy0);
    ctx.fillStyle = 'rgba(0,0,0,0.38)';
    for (let y = v.y0; y <= v.y1; y++) for (let x = v.x0; x <= v.x1; x++) if (kind[y * GW + x] !== VIDE) ctx.fillRect(x * TILE + 14, y * TILE + 18, TILE, TILE);
    ctx.restore();
  }

  // couleur d'une tuile sur la mini-carte
  const MINI_SOL = ['#2f3033', '#3d3c3a', '#55432f', '#5c6772', '#2a352e', '#41445a', '#27391f', '#4a4033', '#3a3631'];
  const MINI_MUR = ['#7b766e', '#80574a', '#4b453c', '#8a9a7a', '#5a554e'];
  function miniCouleur(t) {
    const k = World.kind[t];
    if (World.escalier[t]) return '#d8c070';
    if (k === SOL) return MINI_SOL[World.deco[t]] || MINI_SOL[0];
    if (k === N.MUR) return MINI_MUR[Math.min(4, World.deco[t])];
    if (k === N.TOIT) return '#5a4c44';
    if (k === N.BARR) return '#d08a3c';
    if (k === N.EPAVE) return '#8a5040';
    if (k === N.ARBRE) return '#2f5a2a';
    if (k === N.VIDE) { const t0 = t % (BANDE * GW); return World.kind[t0] === SOL ? '#17181a' : '#0f0f10'; }
    return '#000';
  }

  return { sol, murs, escaliers, dessous, miniCouleur };
})();
