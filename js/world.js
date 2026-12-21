'use strict';
/* LE DERNIER REMPART — la carte. Deux cartes :
   - le labyrinthe de Horde (un seul niveau), généré à partir d'une graine, qui se reconfigure ;
   - la ville (21/12/2026) : rues, immeubles jusqu'à deux étages reliés par des passerelles, souterrains du métro.
   Les niveaux sont posés les uns sous les autres dans le même plan, séparés par des rangées pleines :
   le niveau k occupe les lignes k × BANDE … k × BANDE + GW − 1, et une tuile reste t = ligne × GW + colonne.
   Un escalier = deux rangées de 3 tuiles ; on change de niveau en entrant dans la seconde (un « portail »),
   à la même place x, y : il suffit de décaler y d'un nombre entier de niveaux. */

const TILE = 48;          // taille d'une tuile en pixels
const MAZE_N = 19;        // cellules par côté
const PITCH = 4;          // 3 tuiles de couloir + 1 tuile de mur
const GW = MAZE_N * PITCH + 1;
const WORLD = GW * TILE;  // largeur du monde (et hauteur d'un niveau) en pixels
const BANDE = GW + 8;     // lignes par niveau, séparation comprise
const NIV_MAX = 4;
const GTOT = GW * BANDE * NIV_MAX;   // taille des tableaux « une case par tuile »
let NIV = 1, GH = GW, WORLD_H = WORLD;   // niveaux, lignes et hauteur en pixels de la carte en cours
const NIV_NOMS = ['La rue', 'Étage 1', 'Étage 2', 'Souterrains'];
const NIV_ORDRE = [3, 0, 1, 2];      // du plus bas au plus haut
const HEAT_RANGS = Math.ceil(GW / PITCH);   // rangées de la carte de chaleur, par niveau
// nature d'une tuile (ville) : on ne marche que sur SOL
const SOL = 0, MUR = 1, VIDE = 2, TOIT = 3, BARR = 4, EPAVE = 5, ARBRE = 6;
// décor du sol : 0 chaussée, 1 trottoir, 2 intérieur, 3 passerelle, 4 souterrain, 5 station, 6 herbe, 7 place, 8 gravats
// décor des murs : 0 béton, 1 brique, 2 roche, 3 rambarde, 4 bord

function mulberry32(a) {
  return () => {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

const World = (() => {
  const N = MAZE_N;
  const solid = new Uint8Array(GTOT);
  const roomT = new Uint8Array(GTOT);   // tuiles de salle (sol différent)
  const dist = new Uint16Array(GTOT);   // distance (en tuiles) au joueur le plus proche
  const nextT = new Int32Array(GTOT);   // tuile suivante vers le joueur
  const queue = new Int32Array(GTOT);
  const kind = new Uint8Array(GTOT);    // nature (ville)
  const deco = new Uint8Array(GTOT);    // décor (ville)
  const portal = new Int32Array(GTOT).fill(-1);   // tuile d'arrivée quand on entre dans un portail
  const pdir = new Uint8Array(GTOT);    // sens d'entrée du portail : 1 +x, 2 −x, 3 +y, 4 −y
  const escalier = new Uint8Array(GTOT); // tuiles d'escalier (on n'y construit pas)
  let portes = [], escaliers = [], verrous = [], carte = 'labyrinthe';
  // liens entre cellules : [0, N*N) = vers la droite, [N*N, 2*N*N) = vers le bas
  const link = new Uint8Array(2 * N * N);
  const locked = new Uint8Array(2 * N * N); // liens de salles : jamais refermés
  let rooms = [];
  let version = 0;

  const T = (k, x, y) => (k * BANDE + y) * GW + x;
  const nivT = t => ((t / GW | 0) / BANDE) | 0;
  const nivDe = y => Math.max(0, Math.min(NIV - 1, (y / (BANDE * TILE)) | 0));
  const haut = k => k * BANDE * TILE;
  const versNiv = (t, k) => t + (k - nivT(t)) * BANDE * GW;
  const memeNiv = (a, b) => nivDe(a.y) === nivDe(b.y);

  const H = (cx, cy) => cy * N + cx;
  const V = (cx, cy) => N * N + cy * N + cx;
  const validLink = id => {
    if (id < N * N) return id % N < N - 1;
    return ((id - N * N) / N | 0) < N - 1;
  };
  function linkCells(id) {
    if (id < N * N) { const cx = id % N, cy = id / N | 0; return [cx, cy, cx + 1, cy]; }
    const k = id - N * N, cx = k % N, cy = k / N | 0;
    return [cx, cy, cx, cy + 1];
  }
  function linkTiles(id) {
    if (carte === 'ville') return verrous[id] ? verrous[id].tiles : [];
    const out = [];
    if (id < N * N) {
      const cx = id % N, cy = id / N | 0, x = (cx + 1) * PITCH;
      for (let i = 1; i <= 3; i++) out.push((cy * PITCH + i) * GW + x);
    } else {
      const k = id - N * N, cx = k % N, cy = k / N | 0, y = (cy + 1) * PITCH;
      for (let i = 1; i <= 3; i++) out.push(y * GW + cx * PITCH + i);
    }
    return out;
  }
  function cellLinks(cx, cy) {
    const out = [];
    if (cx < N - 1) out.push(H(cx, cy));
    if (cx > 0) out.push(H(cx - 1, cy));
    if (cy < N - 1) out.push(V(cx, cy));
    if (cy > 0) out.push(V(cx, cy - 1));
    return out;
  }
  const degree = (cx, cy) => cellLinks(cx, cy).reduce((n, id) => n + link[id], 0);
  function setLink(id, open) {
    link[id] = open ? 1 : 0;
    for (const t of linkTiles(id)) { solid[t] = open ? 0 : 1; kind[t] = open ? SOL : MUR; }
  }

  function reinit() {
    solid.fill(1); roomT.fill(0); kind.fill(MUR); deco.fill(0); portal.fill(-1); pdir.fill(0); escalier.fill(0);
    link.fill(0); locked.fill(0);
    portes = []; escaliers = []; verrous = []; rooms = [];
  }

  function generate(seed, quelle) {
    carte = quelle === 'ville' ? 'ville' : 'labyrinthe';
    if (carte === 'ville') { genererVille(seed); version++; return rooms; }
    NIV = 1; GH = GW; WORLD_H = WORLD;
    reinit();
    const rng = mulberry32(seed);
    for (let cy = 0; cy < N; cy++) for (let cx = 0; cx < N; cx++)
      for (let j = 1; j <= 3; j++) for (let i = 1; i <= 3; i++) solid[(cy * PITCH + j) * GW + cx * PITCH + i] = 0;

    // labyrinthe parfait (parcours en profondeur)
    const seen = new Uint8Array(N * N);
    const stack = [H(N >> 1, N >> 1)];
    seen[stack[0]] = 1;
    while (stack.length) {
      const c = stack[stack.length - 1], cx = c % N, cy = c / N | 0;
      const opts = [];
      if (cx < N - 1 && !seen[c + 1]) opts.push([c + 1, H(cx, cy)]);
      if (cx > 0 && !seen[c - 1]) opts.push([c - 1, H(cx - 1, cy)]);
      if (cy < N - 1 && !seen[c + N]) opts.push([c + N, V(cx, cy)]);
      if (cy > 0 && !seen[c - N]) opts.push([c - N, V(cx, cy - 1)]);
      if (!opts.length) { stack.pop(); continue; }
      const [nc, id] = opts[(rng() * opts.length) | 0];
      seen[nc] = 1; setLink(id, true); stack.push(nc);
    }
    // plus aucun cul-de-sac : on peut toujours fuir… ou être pris en tenaille
    for (let cy = 0; cy < N; cy++) for (let cx = 0; cx < N; cx++) {
      let guard = 0;
      while (degree(cx, cy) < 2 && guard++ < 8) {
        const closed = cellLinks(cx, cy).filter(id => !link[id]);
        if (!closed.length) break;
        setLink(closed[(rng() * closed.length) | 0], true);
      }
    }
    // boucles supplémentaires
    for (let id = 0; id < 2 * N * N; id++) if (validLink(id) && !link[id] && rng() < 0.09) setLink(id, true);

    // salles : une grande place centrale et quelques places secondaires
    const carve = (cx, cy, w, h) => {
      for (let y = cy; y < cy + h; y++) for (let x = cx; x < cx + w; x++) {
        if (x < cx + w - 1) { setLink(H(x, y), true); locked[H(x, y)] = 1; }
        if (y < cy + h - 1) { setLink(V(x, y), true); locked[V(x, y)] = 1; }
      }
      for (let ty = cy * PITCH + 1; ty < (cy + h) * PITCH; ty++)
        for (let tx = cx * PITCH + 1; tx < (cx + w) * PITCH; tx++) { solid[ty * GW + tx] = 0; roomT[ty * GW + tx] = 1; }
      rooms.push({ cx, cy, w, h, x: (cx + w / 2) * PITCH * TILE + TILE / 2, y: (cy + h / 2) * PITCH * TILE + TILE / 2 });
    };
    const c = (N >> 1) - 1;
    carve(c, c, 3, 3);
    for (let tries = 0; rooms.length < 9 && tries < 300; tries++) {
      const cx = 1 + (rng() * (N - 3)) | 0, cy = 1 + (rng() * (N - 3)) | 0;
      if (rooms.some(r => Math.abs(r.cx + r.w / 2 - cx - 1) < 4.5 && Math.abs(r.cy + r.h / 2 - cy - 1) < 4.5)) continue;
      carve(cx, cy, 2, 2);
    }
    for (let t = 0; t < GW * GW; t++) kind[t] = solid[t] ? MUR : SOL;
    version++;
    return rooms;
  }

  /* ================================================================== */
  /* La ville                                                            */
  /* ================================================================== */
  function genererVille(seed) {
    NIV = 4; GH = (NIV - 1) * BANDE + GW; WORLD_H = GH * TILE;
    // la génération ne dépend que de la graine : l'hôte et les invités fabriquent la même ville
    for (let essai = 0; essai < 40; essai++) {
      reinit();
      if (construireVille(mulberry32((seed ^ (essai * 0x9E3779B1)) >>> 0)) && connecteVille()) return;
    }
  }

  function construireVille(rng) {
    const ent = (a, b) => a + ((rng() * (b - a + 1)) | 0);
    const pile = () => rng() < 0.5;
    const melange = a => { for (let i = a.length - 1; i > 0; i--) { const j = (rng() * (i + 1)) | 0; [a[i], a[j]] = [a[j], a[i]]; } return a; };
    const res = new Uint8Array(GTOT);   // tuiles réservées : escaliers, leurs abords, seuils
    const P = (k, x, y, kd, dc = 0) => { const t = T(k, x, y); kind[t] = kd; deco[t] = dc; solid[t] = kd === SOL ? 0 : 1; };
    const K = (k, x, y) => kind[T(k, x, y)];
    const dedans = (x, y) => x > 0 && y > 0 && x < GW - 1 && y < GW - 1;

    // 1. la rue : chaussée partout, bord de carte en mur
    for (let k = 0; k < NIV; k++) for (let i = 0; i < GW; i++) for (const [x, y] of [[i, 0], [i, GW - 1], [0, i], [GW - 1, i]]) P(k, x, y, MUR, 4);
    for (let y = 1; y < GW - 1; y++) for (let x = 1; x < GW - 1; x++) P(0, x, y, SOL, 0);
    // 5 × 5 pâtés séparés par des rues de 3 tuiles (plus un trottoir de chaque côté)
    const coupe = () => {
      const L = [11, 11, 11, 12, 12];
      for (let i = 0; i < 14; i++) { const a = ent(0, 4), b = ent(0, 4); if (a !== b && L[a] > 9 && L[b] < 14) { L[a]--; L[b]++; } }
      melange(L);
      const out = []; let p = 4;
      for (const l of L) { out.push([p, l]); p += l + 3; }
      return out;
    };
    const CX = coupe(), CY = coupe();
    const blocs = [];
    for (let j = 0; j < 5; j++) for (let i = 0; i < 5; i++)
      blocs.push({ i, j, x0: CX[i][0], y0: CY[j][0], x1: CX[i][0] + CX[i][1] - 1, y1: CY[j][0] + CY[j][1] - 1, type: 'immeuble' });
    const B = (i, j) => blocs[j * 5 + i];
    B(2, 2).type = 'place';
    const autres = melange(blocs.filter(b => b.type === 'immeuble'));
    autres[0].type = autres[1].type = 'parc'; autres[2].type = autres[3].type = 'parking';
    for (const b of blocs) for (let y = b.y0; y <= b.y1; y++) for (let x = b.x0; x <= b.x1; x++) {
      const bord = x === b.x0 || x === b.x1 || y === b.y0 || y === b.y1;
      P(0, x, y, SOL, bord ? 1 : b.type === 'parc' ? 6 : b.type === 'place' ? 7 : b.type === 'parking' ? 0 : 1);
      if (b.type === 'place' && !bord) roomT[T(0, x, y)] = 1;
    }
    const pl = B(2, 2);
    const cxP = (pl.x0 + pl.x1 + 1) / 2, cyP = (pl.y0 + pl.y1 + 1) / 2;
    rooms.push({ x: cxP * TILE, y: cyP * TILE, niv: 0 });

    // 2. immeubles : 0, 1 ou 2 étages ; au-dessus des rues, le vide ; au-dessus des immeubles bas, leur toit
    const bats = [];
    for (const b of blocs) if (b.type === 'immeuble') {
      const r = rng();
      b.bat = { x0: b.x0 + 1, y0: b.y0 + 1, x1: b.x1 - 1, y1: b.y1 - 1, h: r < 0.18 ? 0 : r < 0.5 ? 1 : 2, i: b.i, j: b.j, mur: pile() ? 0 : 1 };
      if (b.bat.h === 2 && Math.min(b.x1 - b.x0, b.y1 - b.y0) < 10) b.bat.h = 1;   // deux étages : seulement les grands immeubles
      bats.push(b.bat);
    }
    const etage = (k, a) => {
      for (let y = a.y0; y <= a.y1; y++) for (let x = a.x0; x <= a.x1; x++) {
        const bord = x === a.x0 || x === a.x1 || y === a.y0 || y === a.y1;
        P(k, x, y, bord ? MUR : SOL, bord ? a.mur : 2);
      }
    };
    const toit = (k, a) => { for (let y = a.y0; y <= a.y1; y++) for (let x = a.x0; x <= a.x1; x++) P(k, x, y, TOIT, a.mur); };
    for (let k = 1; k <= 2; k++) {
      for (let y = 1; y < GW - 1; y++) for (let x = 1; x < GW - 1; x++) P(k, x, y, VIDE);
      for (const a of bats) toit(k, a);
    }
    for (const a of bats) { etage(0, a); for (let k = 1; k <= a.h; k++) etage(k, a); }
    // souterrains : de la roche, creusée plus loin
    for (let y = 1; y < GW - 1; y++) for (let x = 1; x < GW - 1; x++) P(3, x, y, MUR, 2);

    /* Escalier : rangées P1 (sx, sy … +2 e) et P2 = P1 + d, sur 3 tuiles de large.
       Niveau a : on arrive par P1 ; P2 mène au niveau b ; mur derrière P2 et sur les côtés de P2.
       Niveau b : P1 mène au niveau a ; mur derrière P1 et sur ses côtés ; on repart tout droit (P2 + d).
       creuser : au niveau b, on creuse d'abord une salle autour (souterrains). */
    // Les tuiles où l'on marche d'une zone (rectangle d'un niveau) restent-elles d'un seul tenant après les changements chg ?
    // Les portails ne comptent pas : on vérifie qu'on peut aller de l'arrivée de l'escalier au reste de l'étage.
    function connexeLocal(k, z, chg, nouveauxP) {
      const marche = t => (chg.has(t) ? chg.get(t) : kind[t]) === SOL && portal[t] < 0 && !nouveauxP.has(t);
      let total = 0, s = -1;
      for (let y = z.y0; y <= z.y1; y++) for (let x = z.x0; x <= z.x1; x++) { const t = T(k, x, y); if (marche(t)) { total++; if (s < 0) s = t; } }
      if (s < 0) return true;
      const vu = new Set([s]), file = [s];
      while (file.length) {
        const t = file.pop();
        for (const o of [-1, 1, -GW, GW]) {
          const m = t + o, x = m % GW, y = (m / GW | 0) - k * BANDE;
          if (x < z.x0 || x > z.x1 || y < z.y0 || y > z.y1 || vu.has(m) || !marche(m)) continue;
          vu.add(m); file.push(m);
        }
      }
      return vu.size === total;
    }

    function poserEscalier(a, b, sx, sy, dx, dy, dm, creuser, za, zb) {
      const ex = dy ? 1 : 0, ey = dx ? 1 : 0;
      // res : 1 = ouvrage (escalier, ses murs, seuils), 2 = passage à garder libre (devant un escalier, derrière une porte)
      const ok = (k, x, y, sol, pass) => { const r = res[T(k, x, y)]; return dedans(x, y) && (r === 0 || (pass && r === 2)) && (!sol || K(k, x, y) === SOL); };
      const solB = !creuser;
      for (let o = 0; o < 3; o++) {
        const x1 = sx + ex * o, y1 = sy + ey * o, x2 = x1 + dx, y2 = y1 + dy;
        if (!ok(a, x1, y1, 1) || !ok(a, x2, y2, 1) || !ok(a, x2 + dx, y2 + dy, 0) || !ok(a, x1 - dx, y1 - dy, 1, 1)) return false;
        if (!ok(b, x1, y1, solB) || !ok(b, x2, y2, solB) || !ok(b, x1 - dx, y1 - dy, 0) || !ok(b, x2 + dx, y2 + dy, solB, 1)) return false;
      }
      if (!ok(a, sx + dx - ex, sy + dy - ey, 0) || !ok(a, sx + dx + 3 * ex, sy + dy + 3 * ey, 0)) return false;
      if (!ok(b, sx - ex, sy - ey, 0) || !ok(b, sx + 3 * ex, sy + 3 * ey, 0)) return false;
      // l'escalier ne doit couper aucun des deux étages en morceaux
      const chgA = new Map(), chgB = new Map(), pA = new Set(), pB = new Set();
      for (let o = 0; o < 3; o++) {
        const x1 = sx + ex * o, y1 = sy + ey * o, x2 = x1 + dx, y2 = y1 + dy;
        chgA.set(T(a, x2 + dx, y2 + dy), MUR); pA.add(T(a, x2, y2));
        chgB.set(T(b, x1 - dx, y1 - dy), MUR); pB.add(T(b, x1, y1));
      }
      chgA.set(T(a, sx + dx - ex, sy + dy - ey), MUR); chgA.set(T(a, sx + dx + 3 * ex, sy + dy + 3 * ey), MUR);
      chgB.set(T(b, sx - ex, sy - ey), MUR); chgB.set(T(b, sx + 3 * ex, sy + 3 * ey), MUR);
      if (za && !connexeLocal(a, za, chgA, pA)) return false;
      if (zb && !connexeLocal(b, zb, chgB, pB)) return false;
      if (creuser) {   // salle de 5 × 7 tuiles : de P1 jusqu'à 3 rangées devant P2, deux tuiles de marge sur les côtés
        for (let l = 0; l <= 4; l++) for (let m = -2; m <= 4; m++) {
          const x = sx + dx * l + ex * m, y = sy + dy * l + ey * m;
          if (dedans(x, y) && res[T(b, x, y)] !== 1) P(b, x, y, SOL, 4);
        }
        const c = { x: sx + dx * 3 + ex, y: sy + dy * 3 + ey };
        noeuds.push(c);
      }
      const dcA = deco[T(a, sx - dx, sy - dy)], dcB = deco[T(b, sx + 2 * dx, sy + 2 * dy)];
      const dmB = b === 3 ? 2 : dm;   // sous terre : de la roche, pas une rambarde
      for (let o = 0; o < 3; o++) {
        const x1 = sx + ex * o, y1 = sy + ey * o, x2 = x1 + dx, y2 = y1 + dy;
        P(a, x1, y1, SOL, dcA); P(a, x2, y2, SOL, dcA); P(a, x2 + dx, y2 + dy, MUR, dm);
        P(b, x1, y1, SOL, dcB); P(b, x2, y2, SOL, dcB); P(b, x1 - dx, y1 - dy, MUR, dmB);
        lier(T(a, x2, y2), T(b, x2, y2), dx, dy);       // entrer dans P2 (sens d) au niveau a → niveau b
        lier(T(b, x1, y1), T(a, x1, y1), -dx, -dy);     // entrer dans P1 (sens −d) au niveau b → niveau a
        for (const k of [a, b]) { escalier[T(k, x1, y1)] = 1; escalier[T(k, x2, y2)] = 1; }
        for (const [k, x, y] of [[a, x1, y1], [a, x2, y2], [a, x2 + dx, y2 + dy], [b, x1, y1], [b, x2, y2], [b, x1 - dx, y1 - dy]]) res[T(k, x, y)] = 1;
        for (const [k, x, y] of [[a, x1 - dx, y1 - dy], [b, x2 + dx, y2 + dy]]) if (dedans(x, y) && !res[T(k, x, y)]) res[T(k, x, y)] = 2;
      }
      P(a, sx + dx - ex, sy + dy - ey, MUR, dm); P(a, sx + dx + 3 * ex, sy + dy + 3 * ey, MUR, dm);
      P(b, sx - ex, sy - ey, MUR, dmB); P(b, sx + 3 * ex, sy + 3 * ey, MUR, dmB);
      for (const [k, x, y] of [[a, sx + dx - ex, sy + dy - ey], [a, sx + dx + 3 * ex, sy + dy + 3 * ey], [b, sx - ex, sy - ey], [b, sx + 3 * ex, sy + 3 * ey]]) res[T(k, x, y)] = 1;
      escaliers.push({ a, b, sx, sy, dx, dy });
      return true;
    }
    const noeuds = [];   // salles des souterrains à relier

    // escalier contre un mur de l'immeuble (cote : 0 nord, 1 sud, 2 ouest, 3 est), dans le sens du mur
    function escalierContre(at, cote, a, b, creuser) {
      for (let essai = 0; essai < 10; essai++) {
        const sens = pile() ? 1 : -1;
        let sx, sy, dx = 0, dy = 0;
        if (cote >= 2) {   // contre un mur ouest / est : l'escalier monte vers le nord ou le sud
          sx = cote === 3 ? at.x1 - 3 : at.x0 + 1; dy = sens;
          sy = sens < 0 ? ent(at.y0 + 3, at.y1 - 2) : ent(at.y0 + 2, at.y1 - 3);
        } else {
          sy = cote === 1 ? at.y1 - 3 : at.y0 + 1; dx = sens;
          sx = sens < 0 ? ent(at.x0 + 3, at.x1 - 2) : ent(at.x0 + 2, at.x1 - 3);
        }
        if (poserEscalier(a, b, sx, sy, dx, dy, at.mur, creuser, at, creuser ? null : at)) return true;
      }
      return false;
    }

    // escalier n'importe où dans l'immeuble (il fait lui-même ses murs) ; ou dans le prolongement d'un escalier qui arrive à cet étage
    function escalierLibre(at, a, b) {
      for (let essai = 0; essai < 24; essai++) {
        const dir = ent(0, 3), dx = [1, -1, 0, 0][dir], dy = [0, 0, 1, -1][dir], ex = dy ? 1 : 0, ey = dx ? 1 : 0;
        const sx = ent(at.x0 + 2, at.x1 - 2), sy = ent(at.y0 + 2, at.y1 - 2);
        let tient = true;
        for (let l = -1; l <= 2 && tient; l++) for (let m = -1; m <= 3; m++) {
          const x = sx + dx * l + ex * m, y = sy + dy * l + ey * m;
          if (x <= at.x0 || x >= at.x1 || y <= at.y0 || y >= at.y1) { tient = false; break; }
        }
        if (tient && poserEscalier(a, b, sx, sy, dx, dy, at.mur, false, at, at)) return true;
      }
      return false;
    }
    function escalierSuite(at, a, b) {
      for (const e of escaliers.slice()) {
        if (e.b !== a || e.sx < at.x0 || e.sx > at.x1 || e.sy < at.y0 || e.sy > at.y1) continue;
        if (poserEscalier(a, b, e.sx + 3 * e.dx, e.sy + 3 * e.dy, e.dx, e.dy, at.mur, false, at, at)) return true;
      }
      return false;
    }

    // 3. escaliers des immeubles : deux pour monter à l'étage 1 (on peut faire des boucles), un ou deux vers l'étage 2
    // Un étage doit avoir deux escaliers (jamais de cul-de-sac) : sinon l'immeuble perd cet étage.
    const instantane = at => {
      const z = [];
      for (let k = 0; k <= 2; k++) for (let y = at.y0 - 1; y <= at.y1 + 1; y++) for (let x = at.x0 - 1; x <= at.x1 + 1; x++) {
        const t = T(k, x, y); z.push([t, kind[t], deco[t], solid[t], portal[t], pdir[t], escalier[t], res[t]]);
      }
      return { z, np: portes.length, ne: escaliers.length };
    };
    const restaurer = sv => {
      for (const [t, a, b, c, d, e, f, g] of sv.z) { kind[t] = a; deco[t] = b; solid[t] = c; portal[t] = d; pdir[t] = e; escalier[t] = f; res[t] = g; }
      portes.length = sv.np; escaliers.length = sv.ne;
    };
    for (const at of bats) {
      if (at.h < 1) continue;
      const axe = pile(), s0 = instantane(at);
      let n = 0;
      for (const c of (axe ? [3, 2, 1, 0] : [1, 0, 3, 2])) { if (escalierContre(at, c, 0, 1)) n++; if (n >= 2) break; }
      while (n < 2 && escalierLibre(at, 0, 1)) n++;
      if (n < 2) { restaurer(s0); at.h = 0; toit(1, at); toit(2, at); continue; }
      if (at.h === 2) {
        const s1 = instantane(at);
        let m = 0;
        while (m < 2 && escalierSuite(at, 1, 2)) m++;
        for (const c of (axe ? [1, 0, 3, 2] : [3, 2, 1, 0])) { if (m >= 2) break; if (escalierContre(at, c, 1, 2)) m++; }
        while (m < 2 && escalierLibre(at, 1, 2)) m++;
        // faute de place à l'étage 1 : un escalier direct depuis le rez-de-chaussée
        for (const c of (axe ? [1, 0, 3, 2] : [3, 2, 1, 0])) { if (m >= 2) break; if (escalierContre(at, c, 0, 2)) m++; }
        while (m < 2 && escalierLibre(at, 0, 2)) m++;
        if (m < 2) { restaurer(s1); at.h = 1; toit(2, at); }
      }
    }
    // caves : cinq immeubles descendent dans les souterrains
    let caves = 0;
    for (const at of melange(bats.slice())) {
      if (caves >= 5) break;
      for (const c of melange([0, 1, 2, 3])) if (escalierContre(at, c, 0, 3, true)) { caves++; break; }
    }
    // bouches de métro : dans la place, les parcs et les parkings
    for (const b of blocs) {
      if (b.type === 'immeuble') continue;
      for (let essai = 0; essai < 30; essai++) {
        const dir = ent(0, 3), dx = [1, -1, 0, 0][dir], dy = [0, 0, 1, -1][dir];
        const sx = ent(b.x0 + 2, b.x1 - 4), sy = ent(b.y0 + 2, b.y1 - 4);
        if (b.type === 'place' && Math.abs(sx + 1 - cxP) < 4 && Math.abs(sy + 1 - cyP) < 4) continue;   // le centre reste libre (départ)
        // tout doit tenir dans le pâté, sans toucher le trottoir
        const ex = dy ? 1 : 0, ey = dx ? 1 : 0;
        let dedansBloc = true;
        for (let l = -1; l <= 2; l++) for (let m = -1; m <= 3; m++) {
          const x = sx + dx * l + ex * m, y = sy + dy * l + ey * m;
          if (x <= b.x0 || x >= b.x1 || y <= b.y0 || y >= b.y1) dedansBloc = false;
        }
        if (dedansBloc && poserEscalier(0, 3, sx, sy, dx, dy, 3, true, b, null)) break;
      }
    }

    // 4. passerelles entre deux immeubles voisins assez hauts, au-dessus de la rue
    for (let k = 1; k <= 2; k++) for (const at of bats) for (const [di, dj] of [[1, 0], [0, 1]]) {
      if (at.h < k) continue;
      const voisin = blocs.find(b => b.i === at.i + di && b.j === at.j + dj);
      const bt = voisin && voisin.bat;
      if (!bt || bt.h < k || rng() > (k === 1 ? 0.8 : 0.9)) continue;
      const lo = di ? Math.max(at.y0, bt.y0) + 2 : Math.max(at.x0, bt.x0) + 2;
      const hi = di ? Math.min(at.y1, bt.y1) - 4 : Math.min(at.x1, bt.x1) - 4;
      if (hi < lo) continue;
      for (let essai = 0; essai < 14; essai++) {
        const p0 = ent(lo, hi);
        const lignes = [0, 1, 2].map(o => p0 + o);
        const xy = (u, v) => di ? [u, v] : [v, u];   // u : le long de la passerelle, v : en travers
        const a1 = di ? at.x1 : at.y1, b0 = di ? bt.x0 : bt.y0;
        const okL = lignes.every(v => {
          const [ax, ay] = xy(a1, v), [ix, iy] = xy(a1 - 1, v), [bx, by] = xy(b0, v), [jx, jy] = xy(b0 + 1, v);
          return !res[T(k, ax, ay)] && !res[T(k, bx, by)] && K(k, ix, iy) === SOL && K(k, jx, jy) === SOL && res[T(k, ix, iy)] !== 1 && res[T(k, jx, jy)] !== 1 && !escalier[T(k, ix, iy)] && !escalier[T(k, jx, jy)];
        });
        if (!okL) continue;
        const pont = [];
        for (const v of lignes) {
          const [ax, ay] = xy(a1, v), [bx, by] = xy(b0, v);
          P(k, ax, ay, SOL, 2); P(k, bx, by, SOL, 2);
          res[T(k, ax, ay)] = res[T(k, bx, by)] = 1;
          for (const [x, y] of [xy(a1 - 1, v), xy(b0 + 1, v)]) if (!res[T(k, x, y)]) res[T(k, x, y)] = 2;
          for (let u = a1 + 1; u < b0; u++) { const [x, y] = xy(u, v); P(k, x, y, SOL, 3); pont.push(T(k, x, y)); }
        }
        verrous.push({ type: 'passerelle', tiles: pont, ouvert: true });
        break;
      }
    }

    // 5. portes des immeubles (au moins deux, sur des côtés différents)
    for (const at of bats) {
      let n = 0;
      for (const c of melange([0, 1, 2, 3])) {
        if (n >= 2 && rng() < 0.4) continue;
        for (let essai = 0; essai < 8; essai++) {
          const horiz = c < 2;
          const pos = horiz ? ent(at.x0 + 2, at.x1 - 4) : ent(at.y0 + 2, at.y1 - 4);
          const mur = c === 0 ? at.y0 : c === 1 ? at.y1 : c === 2 ? at.x0 : at.x1;
          const sIn = c === 0 || c === 2 ? 1 : -1;
          const tuiles = [0, 1, 2].map(o => horiz ? [pos + o, mur] : [mur, pos + o]);
          const dansI = tuiles.map(([x, y]) => horiz ? [x, y + sIn] : [x + sIn, y]);
          const dehors = tuiles.map(([x, y]) => horiz ? [x, y - sIn] : [x - sIn, y]);
          if (tuiles.some(([x, y]) => res[T(0, x, y)]) || dansI.some(([x, y]) => K(0, x, y) !== SOL || escalier[T(0, x, y)] || res[T(0, x, y)] === 1)
            || dehors.some(([x, y]) => !dedans(x, y) || K(0, x, y) !== SOL)) continue;
          for (const [x, y] of tuiles) { P(0, x, y, SOL, 2); res[T(0, x, y)] = 1; }
          for (const [x, y] of dansI) if (!res[T(0, x, y)]) res[T(0, x, y)] = 2;
          n++; break;
        }
      }
    }

    // 6. cloisons : un pan de mur par niveau dans les grands immeubles (jamais une pièce fermée)
    for (const at of bats) for (let k = 0; k <= at.h; k++) {
      const w = at.x1 - at.x0 - 1, hh = at.y1 - at.y0 - 1;
      if (w < 7 && hh < 7) continue;
      for (let essai = 0; essai < 8; essai++) {
        const vert = w >= hh;
        const span = vert ? hh : w, len = Math.round(span * (0.38 + rng() * 0.22));
        const tiles = [];
        if (vert) { const x = ent(at.x0 + 3, at.x1 - 3), y0 = pile() ? at.y0 + 1 : at.y1 - len; for (let y = y0; y < y0 + len; y++) tiles.push([x, y]); }
        else { const y = ent(at.y0 + 3, at.y1 - 3), x0 = pile() ? at.x0 + 1 : at.x1 - len; for (let x = x0; x < x0 + len; x++) tiles.push([x, y]); }
        if (tiles.some(([x, y]) => res[T(k, x, y)] || K(k, x, y) !== SOL)) continue;
        if (!connexeLocal(k, at, new Map(tiles.map(([x, y]) => [T(k, x, y), MUR])), new Set())) continue;
        for (const [x, y] of tiles) P(k, x, y, MUR, at.mur);
        break;
      }
    }

    // 7. souterrains : une station de métro, puis des tunnels de 3 tuiles entre toutes les salles
    for (let essai = 0; essai < 30; essai++) {
      const horiz = pile(), w = horiz ? 17 : 7, h = horiz ? 7 : 17;
      const x0 = ent(6, GW - 7 - w), y0 = ent(6, GW - 7 - h);
      let libre = true;
      for (let y = y0 - 1; y <= y0 + h && libre; y++) for (let x = x0 - 1; x <= x0 + w; x++) if (res[T(3, x, y)] === 1) { libre = false; break; }
      if (!libre) continue;
      for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) {
        const pilier = (horiz ? (y === y0 + 2 || y === y0 + 4) && (x - x0) % 4 === 2 : (x === x0 + 2 || x === x0 + 4) && (y - y0) % 4 === 2);
        P(3, x, y, pilier ? MUR : SOL, pilier ? 0 : 5);
        if (!pilier) roomT[T(3, x, y)] = 1;
      }
      noeuds.push({ x: x0 + (w >> 1), y: y0 + (h >> 1) });
      rooms.push({ x: (x0 + w / 2) * TILE, y: haut(3) + (y0 + h / 2) * TILE, niv: 3 });
      break;
    }
    const creuserLigne = (x0, y0, x1, y1) => {
      const sx = Math.sign(x1 - x0), sy = Math.sign(y1 - y0);
      let x = x0, y = y0;
      for (;;) {
        for (let m = -1; m <= 1; m++) {
          const tx = sx ? x : x + m, ty = sx ? y + m : y;
          if (dedans(tx, ty) && res[T(3, tx, ty)] !== 1 && K(3, tx, ty) === MUR) P(3, tx, ty, SOL, 4);
        }
        if (x === x1 && y === y1) break;
        x += sx; y += sy;
      }
    };
    const relier = (a, b) => {
      if (pile()) { creuserLigne(a.x, a.y, b.x, a.y); creuserLigne(b.x, a.y, b.x, b.y); }
      else { creuserLigne(a.x, a.y, a.x, b.y); creuserLigne(a.x, b.y, b.x, b.y); }
    };
    if (noeuds.length > 1) {
      // arbre couvrant le plus court (Prim), puis quelques boucles en plus
      const dans = [0], d1 = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
      const pris = new Set();
      while (dans.length < noeuds.length) {
        let best = null;
        for (const i of dans) for (let j = 0; j < noeuds.length; j++) {
          if (dans.includes(j)) continue;
          const d = d1(noeuds[i], noeuds[j]);
          if (!best || d < best.d) best = { i, j, d };
        }
        dans.push(best.j); pris.add(best.i + ',' + best.j); relier(noeuds[best.i], noeuds[best.j]);
      }
      for (let i = 0; i < noeuds.length; i++) {
        if (rng() > 0.6) continue;
        const proches = noeuds.map((n, j) => [j, d1(noeuds[i], n)]).filter(([j]) => j !== i).sort((a, b) => a[1] - b[1]);
        const j = proches[Math.min(1, proches.length - 1)][0];
        if (!pris.has(i + ',' + j) && !pris.has(j + ',' + i)) { pris.add(i + ',' + j); relier(noeuds[i], noeuds[j]); }
      }
    }

    // 8. décor des pâtés : arbres dans les parcs, épaves dans les parkings
    for (const b of blocs) {
      if (b.type === 'parc') for (let y = b.y0 + 2; y <= b.y1 - 2; y += 3) for (let x = b.x0 + 2; x <= b.x1 - 2; x += 3) {
        const tx = x + ent(0, 1), ty = y + ent(0, 1);
        if (tx < b.x1 && ty < b.y1 && rng() < 0.55 && !res[T(0, tx, ty)] && K(0, tx, ty) === SOL) P(0, tx, ty, ARBRE, 0);
      }
      if (b.type === 'parking') for (let y = b.y0 + 2; y <= b.y1 - 2; y += 3) for (let x = b.x0 + 2; x < b.x1 - 2; x += 3) {
        if (rng() > 0.6) continue;
        const ok = [[x, y], [x + 1, y]].every(([tx, ty]) => tx < b.x1 && !res[T(0, tx, ty)] && K(0, tx, ty) === SOL);
        if (ok) { P(0, x, y, EPAVE, 0); P(0, x + 1, y, EPAVE, 1); }
      }
    }

    // 9. barricades : au milieu de chaque tronçon de rue, d'un trottoir à l'autre ; quelques-unes fermées au départ
    const rues = c => {   // lignes (ou colonnes) de chaussée entre les pâtés, bords compris
      const out = [[1, 3]];
      for (const [p, l] of c) out.push([p + l, p + l + 2]);
      return out;
    };
    for (const [y0, y1] of rues(CY)) for (const [p, l] of CX) {
      const x = p + (l >> 1), tiles = [];
      for (let y = Math.max(1, y0 - 1); y <= Math.min(GW - 2, y1 + 1); y++) if (K(0, x, y) === SOL && !res[T(0, x, y)]) tiles.push(T(0, x, y));
      if (tiles.length >= 3) verrous.push({ type: 'barricade', tiles, ouvert: true });
    }
    for (const [x0, x1] of rues(CX)) for (const [p, l] of CY) {
      const y = p + (l >> 1), tiles = [];
      for (let x = Math.max(1, x0 - 1); x <= Math.min(GW - 2, x1 + 1); x++) if (K(0, x, y) === SOL && !res[T(0, x, y)]) tiles.push(T(0, x, y));
      if (tiles.length >= 3) verrous.push({ type: 'barricade', tiles, ouvert: true });
    }
    for (const v of verrous) if (v.type === 'barricade') for (const t of v.tiles) deco[t] = 8;
    if (!connecteVille()) return false;
    let fermees = 0;
    for (const i of melange(verrous.map((v, i) => i))) {
      const v = verrous[i];
      if (fermees >= 8 || v.type !== 'barricade') continue;
      etatVerrou(v, false);
      if (connecteVille()) fermees++; else etatVerrou(v, true);
    }
    return true;
  }

  // relie un portail à sa tuile d'arrivée
  function lier(t, u, dx, dy) {
    portal[t] = u; pdir[t] = dx > 0 ? 1 : dx < 0 ? 2 : dy > 0 ? 3 : 4;
    portes.push(t);
  }

  function etatVerrou(v, ouvert) {
    v.ouvert = ouvert;
    for (const t of v.tiles) {
      if (v.type === 'barricade') { kind[t] = ouvert ? SOL : BARR; deco[t] = 8; }
      else { kind[t] = ouvert ? SOL : VIDE; deco[t] = 3; }
      solid[t] = ouvert ? 0 : 1;
    }
  }

  // toutes les tuiles où l'on marche sont-elles reliées (escaliers compris) ?
  function connecteVille() {
    const r0 = rooms[0];
    if (!r0) return false;
    const s = ((r0.y / TILE) | 0) * GW + ((r0.x / TILE) | 0);
    if (solid[s]) return false;
    const vu = new Uint8Array(GTOT);
    let h = 0, q = 0, n = 0;
    queue[q++] = s; vu[s] = 1;
    while (h < q) {
      const t = queue[h++]; n++;
      for (const o of [-1, 1, -GW, GW]) {
        let m = t + o;
        if (solid[m]) continue;
        if (portal[m] >= 0) m = portal[m];
        if (!vu[m]) { vu[m] = 1; queue[q++] = m; }
      }
    }
    let total = 0;
    const fin = GH * GW;
    for (let t = 0; t < fin; t++) if (!solid[t] && portal[t] < 0) total++;
    return n === total;
  }

  /* ================================================================== */
  /* Collisions, passages, champ de flux                                 */
  /* ================================================================== */
  const solidAt = (x, y) => {
    const tx = (x / TILE) | 0, ty = (y / TILE) | 0;
    return x < 0 || y < 0 || tx >= GW || ty >= GH || solid[ty * GW + tx] === 1;
  };
  const tileSolid = (tx, ty) => tx < 0 || ty < 0 || tx >= GW || ty >= GH || solid[ty * GW + tx] === 1;

  // tuile libre la plus proche (même niveau), pour sortir quelqu'un d'un mur
  function plusProcheLibre(tx, ty) {
    const k = (ty / BANDE) | 0, y0 = k * BANDE;
    for (let r = 1; r <= 8; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
      const x = tx + dx, y = ty + dy;
      if (x < 1 || x >= GW - 1 || y < y0 + 1 || y >= y0 + GW - 1) continue;
      if (!solid[y * GW + x] && portal[y * GW + x] < 0) return [x, y];
    }
    return null;
  }

  // Repousse un cercle hors des murs, puis lui fait prendre l'escalier s'il y entre (sauf fixe : objets posés).
  function collide(e, r, fixe) {
    let hit = false;
    const x0 = Math.floor((e.x - r) / TILE), x1 = Math.floor((e.x + r) / TILE);
    const y0 = Math.floor((e.y - r) / TILE), y1 = Math.floor((e.y + r) / TILE);
    for (let ty = y0; ty <= y1; ty++) for (let tx = x0; tx <= x1; tx++) {
      if (!tileSolid(tx, ty)) continue;
      const bx = tx * TILE, by = ty * TILE;
      const cx = e.x < bx ? bx : e.x > bx + TILE ? bx + TILE : e.x;
      const cy = e.y < by ? by : e.y > by + TILE ? by + TILE : e.y;
      const dx = e.x - cx, dy = e.y - cy, d2 = dx * dx + dy * dy;
      if (d2 >= r * r) continue;
      hit = true;
      if (d2 > 1e-6) {
        const d = Math.sqrt(d2);
        e.x = cx + dx / d * r; e.y = cy + dy / d * r;
      } else {
        // centre dans le mur : sortir par le côté libre le plus proche
        let best = 1e9, ox = 0, oy = 0;
        const tryS = (free, pen, sx, sy) => { if (free && pen < best) { best = pen; ox = sx * pen; oy = sy * pen; } };
        tryS(!tileSolid(tx - 1, ty), e.x - bx + r, -1, 0);
        tryS(!tileSolid(tx + 1, ty), bx + TILE - e.x + r, 1, 0);
        tryS(!tileSolid(tx, ty - 1), e.y - by + r, 0, -1);
        tryS(!tileSolid(tx, ty + 1), by + TILE - e.y + r, 0, 1);
        if (best < 1e9) { e.x += ox; e.y += oy; }
        else if (carte === 'ville') {   // au cœur d'un bloc : vers la tuile libre la plus proche
          const l = plusProcheLibre(tx, ty);
          if (l) { e.x = (l[0] + 0.5) * TILE; e.y = (l[1] + 0.5) * TILE; }
          else { e.x = rooms[0].x; e.y = rooms[0].y; }
        } else { // au cœur d'un bloc : vers le centre de la cellule la plus proche
          const ccx = Math.min(N - 1, Math.max(0, Math.round((e.x / TILE - 2.5) / PITCH)));
          const ccy = Math.min(N - 1, Math.max(0, Math.round((e.y / TILE - 2.5) / PITCH)));
          e.x = (ccx * PITCH + 2.5) * TILE; e.y = (ccy * PITCH + 2.5) * TILE;
        }
      }
    }
    if (!fixe && portes.length) passage(e);
    return hit;
  }

  /* Escalier : entrer dans un portail fait changer de niveau à la même place. On est poussé un peu plus loin
     dans la tuile d'arrivée (14 px) : il faut revenir de 28 px pour redescendre, donc pas d'aller-retour en boucle. */
  function passage(e) {
    const tx = (e.x / TILE) | 0, ty = (e.y / TILE) | 0;
    if (tx < 0 || ty < 0 || tx >= GW || ty >= GH) return false;
    const t = ty * GW + tx, u = portal[t];
    if (u < 0) return false;
    e.y += (nivT(u) - nivT(t)) * BANDE * TILE;
    const m = 14, d = pdir[t];
    if (d === 1) e.x = Math.max(e.x, tx * TILE + m);
    else if (d === 2) e.x = Math.min(e.x, (tx + 1) * TILE - m);
    else if (d === 3) e.y = Math.max(e.y, (u / GW | 0) * TILE + m);
    else e.y = Math.min(e.y, ((u / GW | 0) + 1) * TILE - m);
    if (e.samples) e.samples.length = 0;
    return true;
  }

  // Ligne de vue entre deux points.
  function los(x0, y0, x1, y1) {
    const dx = x1 - x0, dy = y1 - y0, d = Math.hypot(dx, dy);
    const n = Math.ceil(d / 16);
    for (let i = 1; i < n; i++) {
      const k = i / n;
      if (solidAt(x0 + dx * k, y0 + dy * k)) return false;
    }
    return true;
  }

  // Champ de flux : distance de chaque tuile au joueur le plus proche, par les couloirs et les escaliers.
  function flow(sources) {
    dist.fill(65535);
    let qh = 0, qt = 0;
    for (const s of sources) {
      const tx = (s.x / TILE) | 0, ty = (s.y / TILE) | 0;
      if (tileSolid(tx, ty)) continue;
      let t = ty * GW + tx;
      if (portal[t] >= 0) t = portal[t];
      if (dist[t] !== 0) { dist[t] = 0; queue[qt++] = t; }
    }
    if (portes.length) {
      while (qh < qt) {
        const t = queue[qh++], d = dist[t] + 1;
        for (const o of [-1, 1, -GW, GW]) {
          let n = t + o;
          if (solid[n]) continue;
          if (portal[n] >= 0) n = portal[n];
          if (dist[n] > d) { dist[n] = d; queue[qt++] = n; }
        }
      }
      for (const t of portes) dist[t] = dist[portal[t]];
    } else {
      while (qh < qt) {
        const t = queue[qh++], d = dist[t] + 1;
        let n = t - 1; if (!solid[n] && dist[n] > d) { dist[n] = d; queue[qt++] = n; }
        n = t + 1; if (!solid[n] && dist[n] > d) { dist[n] = d; queue[qt++] = n; }
        n = t - GW; if (!solid[n] && dist[n] > d) { dist[n] = d; queue[qt++] = n; }
        n = t + GW; if (!solid[n] && dist[n] > d) { dist[n] = d; queue[qt++] = n; }
      }
    }
    // pas de diagonale vers une tuile d'escalier : on y entre de face
    const libre = n => !solid[n] && portal[n] < 0;
    for (let i = 0; i < qt; i++) {
      const t = queue[i];
      let best = t, bd = dist[t];
      const l = !solid[t - 1], r = !solid[t + 1], u = !solid[t - GW], dn = !solid[t + GW];
      if (l && dist[t - 1] < bd) { bd = dist[t - 1]; best = t - 1; }
      if (r && dist[t + 1] < bd) { bd = dist[t + 1]; best = t + 1; }
      if (u && dist[t - GW] < bd) { bd = dist[t - GW]; best = t - GW; }
      if (dn && dist[t + GW] < bd) { bd = dist[t + GW]; best = t + GW; }
      if (l && u && libre(t - GW - 1) && dist[t - GW - 1] < bd) { bd = dist[t - GW - 1]; best = t - GW - 1; }
      if (r && u && libre(t - GW + 1) && dist[t - GW + 1] < bd) { bd = dist[t - GW + 1]; best = t - GW + 1; }
      if (l && dn && libre(t + GW - 1) && dist[t + GW - 1] < bd) { bd = dist[t + GW - 1]; best = t + GW - 1; }
      if (r && dn && libre(t + GW + 1) && dist[t + GW + 1] < bd) { bd = dist[t + GW + 1]; best = t + GW + 1; }
      nextT[t] = best;
    }
    for (const t of portes) nextT[t] = portal[t];
  }

  function connected() {
    const seen = new Uint8Array(N * N);
    const st = [0]; seen[0] = 1; let n = 1;
    while (st.length) {
      const c = st.pop(), cx = c % N, cy = c / N | 0;
      const go = (nc, id) => { if (link[id] && !seen[nc]) { seen[nc] = 1; n++; st.push(nc); } };
      if (cx < N - 1) go(c + 1, H(cx, cy));
      if (cx > 0) go(c - 1, H(cx - 1, cy));
      if (cy < N - 1) go(c + N, V(cx, cy));
      if (cy > 0) go(c - N, V(cx, cy - 1));
    }
    return n === N * N;
  }

  // Prépare une reconfiguration : k murs s'ouvrent, k passages se ferment (loin des joueurs).
  // Dans la ville : des barricades tombent et d'autres se dressent, une passerelle cède et une autre est réparée.
  function planShift(k, avoid) {
    if (carte === 'ville') return planVille(avoid);
    const cellOf = v => Math.min(N - 1, Math.max(0, ((v / TILE) / PITCH) | 0));
    const nearAvoid = id => {
      const [ax, ay, bx, by] = linkCells(id);
      return avoid.some(p => {
        const px = cellOf(p.x), py = cellOf(p.y);
        return (Math.abs(px - ax) <= 2 && Math.abs(py - ay) <= 2) || (Math.abs(px - bx) <= 2 && Math.abs(py - by) <= 2);
      });
    };
    const open = [], close = [];
    for (let tries = 0; close.length < k && tries < 400; tries++) {
      const id = (Math.random() * 2 * N * N) | 0;
      if (!validLink(id) || !link[id] || locked[id] || close.includes(id) || nearAvoid(id)) continue;
      const [ax, ay, bx, by] = linkCells(id);
      link[id] = 0;
      const ok = degree(ax, ay) >= 2 && degree(bx, by) >= 2 && connected();
      if (ok) close.push(id); else link[id] = 1;
    }
    for (const id of close) link[id] = 1; // on ne fait que planifier
    for (let tries = 0; open.length < k && tries < 400; tries++) {
      const id = (Math.random() * 2 * N * N) | 0;
      if (!validLink(id) || link[id] || open.includes(id)) continue;
      open.push(id);
    }
    return { open, close };
  }
  function planVille(avoid) {
    const loin = v => avoid.every(p => v.tiles.every(t => {
      if (nivT(t) !== nivDe(p.y)) return true;
      const tx = t % GW, ty = t / GW | 0, px = (p.x / TILE) | 0, py = (p.y / TILE) | 0;
      return Math.abs(tx - px) + Math.abs(ty - py) > 9;
    }));
    const melange = a => { for (let i = a.length - 1; i > 0; i--) { const j = (Math.random() * (i + 1)) | 0; [a[i], a[j]] = [a[j], a[i]]; } return a; };
    const ids = melange(verrous.map((v, i) => i));
    const open = [], close = [];
    const quota = { barricade: 3, passerelle: 1 };
    const fermes = { barricade: 0, passerelle: 0 }, ouverts = { barricade: 0, passerelle: 0 };
    for (const i of ids) {
      const v = verrous[i];
      if (!v.ouvert || fermes[v.type] >= quota[v.type] || !loin(v)) continue;
      etatVerrou(v, false);
      if (connecteVille()) { close.push(i); fermes[v.type]++; }
      etatVerrou(v, true);
    }
    // on rouvre autant qu'on ferme (en appliquant d'abord les fermetures prévues, pour vérifier l'ensemble)
    for (const i of close) etatVerrou(verrous[i], false);
    if (!connecteVille()) { for (const i of close) etatVerrou(verrous[i], true); close.length = 0; }
    else for (const i of close) etatVerrou(verrous[i], true);
    for (const i of ids) {
      const v = verrous[i];
      if (v.ouvert || ouverts[v.type] >= quota[v.type]) continue;
      open.push(i); ouverts[v.type]++;
    }
    return { open, close };
  }
  function applyShift(plan) {
    if (carte === 'ville') {
      for (const id of plan.open) if (verrous[id]) etatVerrou(verrous[id], true);
      for (const id of plan.close) if (verrous[id]) etatVerrou(verrous[id], false);
    } else {
      for (const id of plan.open) setLink(id, true);
      for (const id of plan.close) setLink(id, false);
    }
    version++;
  }

  // Quelqu'un sur une passerelle qui vient de céder tombe dans la rue (à la même place, au premier niveau où l'on tient).
  function chute(e) {
    const tx = (e.x / TILE) | 0, ty = (e.y / TILE) | 0;
    if (carte !== 'ville' || tx < 0 || ty < 0 || tx >= GW || ty >= GH) return false;
    const t = ty * GW + tx;
    if (kind[t] !== VIDE) return false;
    for (let k = nivT(t) - 1; k >= 0; k--) {
      const u = versNiv(t, k);
      if (!solid[u]) { e.y += (k - nivT(t)) * BANDE * TILE; if (e.samples) e.samples.length = 0; return true; }
    }
    return false;
  }

  // Tuile au hasard d'un niveau où la horde peut sortir (la rue et les souterrains dans la ville)
  function tuileHasard() {
    const k = carte === 'ville' ? (Math.random() < 0.7 ? 0 : 3) : 0;
    const tx = 1 + (Math.random() * (GW - 2)) | 0, ty = 1 + (Math.random() * (GW - 2)) | 0;
    return T(k, tx, ty);
  }

  const cellCenter = (cx, cy) => ({ x: (cx * PITCH + 2.5) * TILE, y: (cy * PITCH + 2.5) * TILE });

  return {
    N, solid, roomT, dist, nextT, link, kind, deco, portal, escalier, generate, solidAt, tileSolid, collide, passage, chute, los, flow,
    planShift, applyShift, linkTiles, cellCenter, tuileHasard, nivT, nivDe, haut, versNiv, memeNiv, T,
    get rooms() { return rooms; }, get version() { return version; }, get carte() { return carte; },
    get escaliers() { return escaliers; }, get verrous() { return verrous; }, get portes() { return portes; },
  };
})();
