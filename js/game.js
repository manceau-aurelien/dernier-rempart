'use strict';
/* LE DERNIER REMPART (moteur repris de HORDE) — boucle principale, synchronisation réseau (hôte ↔ invité) et façade Game. */

/* ---------------- Synchronisation : hôte ---------------- */
const PF = ['hp', 'maxHp', 'energy', 'reviveT', 'invuln', 'grenades', 'atkT', 'pushCd', 'stasisCd', 'stasisT', 'stasisMax', 'ultCd', 'ultT', 'ultMax',
  'rollCd', 'adrenT', 'adrenCd', 'turretCd', 'nadeCd', 'souls', 'kills', 'fireT', 'attackCount'];
const r1 = v => Math.round(v * 10) / 10;
const SNAP_INTERVAL = 1 / 20;
// Zone envoyée à l'invité (demi-largeur, demi-hauteur) : un peu plus que son écran.
// L'invité ne montre une mort que dans la zone BURST, plus petite, pour ne pas confondre
// un zombie sorti de la zone avec un zombie tué.
const SEND_W = 1150, SEND_H = 860, BURST_W = 1070, BURST_H = 780;
// Au-delà de ce nombre, les zombies sont envoyés par lots tournants (1 lot par état) :
// une énorme horde ne sature plus la connexion.
const ZOMBIES_PER_SNAP = 320, MAX_LOTS = 4;
// Le Dernier Rempart a deux fois plus de zombies que Horde : ceux qui entourent l'invité (zone PROCHE, 380 au plus)
// partent à chaque état ; seuls les lointains attendent leur tour par lots. Le retard d'affichage n'a donc plus
// à grimper avec les lots (il montait à 0,225 s et l'invité voyait les zombies un quart de seconde en retard).
const PROCHE_R = 620, PROCHES_MAX = 300, LOINTAINS_PAR_LOT = 130;
let snapT = 0, snapN = 0, heatSendT = 0, inputT = 0, inputN = 0, actionN = 0;

function resetSync() {
  snapT = snapN = heatSendT = inputT = inputN = actionN = 0;
  acc = 0; lastTick = performance.now();
  R.net = { latest: null, arrival: 0, clock: null, jitter: 0, delay: 0.075, recus: 0, perdus: 0, fenT: 0, pertes: 0 };
}

function packPlayer(p) {
  const a = [r1(p.x), r1(p.y), Math.round(p.angle * 100) / 100, p.moving ? 1 : 0, p.dash ? 1 : 0, p.down ? 1 : 0, p.gone ? 1 : 0, WEAPON_ORDER.indexOf(p.weapon)];
  for (const f of PF) a.push(r1(p[f]));
  if (p.cls === 'soldier') for (const k of WEAPON_ORDER) a.push(p.ammo[k] === Infinity ? -1 : p.ammo[k]);
  if (p.cls === 'major') { a.push(r1(p.ecran), r1(p.ecranT), r1(p.ecranCd), r1(p.fumCd), p.ordre === 'assaut' ? 1 : 0); for (const c of p.tr) a.push(c.n, r1(c.t)); }
  if (p.cls === 'medium') a.push(...Medium.emballer(p));
  return a;
}
// le héros tenu par une place en ligne (trois héros possibles, deux par partie)
const herosDe = place => { const P = R.places || {}; return R.players.findIndex(p => P[p.cls] === place); };

// Ce que voit chaque invité : son héros, ou la caméra de l'Invocateur.
function vueInvite(place) {
  const P = R.places || {};
  const h = herosDe(place);
  if (h >= 0) return R.players[h];
  if (place === P.invocateur) return R.invCam || R.players[0];
  return null;
}

// Murs, soldats invoqués, napalm, frappes, éclair : petits, envoyés à chaque état.
function packRempart() {
  const f = v => Math.round(clamp(v, 0, 1) * 1000);
  return {
    w: R.walls.map(w => [w.id, w.rang, w.tiles, f(w.hp / w.maxHp), f(w.vie / w.maxVie), w.coup > 0 ? 1 : 0]),
    al: R.allies.map(a => [Math.round(a.x), Math.round(a.y), Math.round(a.angle * 100) / 100, a.rang, f(a.hp / a.maxHp), f(a.vie / a.maxVie), a.muzzle > 0 ? 1 : 0, a.hurtT > 0 ? 1 : 0, a.tr || 0, a.own || 0, a.coupT > 0 ? 1 : 0, a.id]),
    av: Medium.enAir(),
    fm: R.fumees.map(z => [Math.round(z.x), Math.round(z.y), z.r, r1(z.t), z.max]),
    zo: R.zones.map(z => [Math.round(z.x), Math.round(z.y), Math.round(z.r), r1(z.t), r1(z.max)]),
    sk: R.strikes.map(s => [s.rang, Math.round(s.x), Math.round(s.y), r1(s.t), r1(s.max)]),
    fl: r1(R.flash || 0),
    iv: R.inv ? [R.inv.main.length, R.inv.charges, r1(R.inv.invocT), R.invAI ? 1 : 0] : null,
  };
}
// la main de l'Invocateur, pour le joueur qui la tient
function packMain() {
  const I = R.inv;
  return { main: I.main.map(c => [c.id, c.fam, c.rang]), charges: I.charges, chargesMax: I.chargesMax, invocT: r1(I.invocT), piocheT: r1(I.piocheT) };
}

function netHostTick(dt) {
  // La fin doit contenir les derniers gains avant l'événement « over », même si un état se perd.
  const ending = evq.some(ev => ev[0] === 'over');
  if (evq.length && !ending) { Net.send({ t: 'e', run: R.seed, ev: evq }); evq = []; }
  snapT -= dt;
  if (snapT > 1e-8 && !ending) return;
  snapT += SNAP_INTERVAL;
  const places = Net.places;
  if (!places.length) { evq = []; return; }
  snapN++;
  const commun = {
    t: 's', run: R.seed, n: snapN, ts: R.t,
    g: [r1(R.t), R.wave, R.phase === 'fight' ? 1 : 0, r1(R.breakT), r1(R.waveT), R.left, R.normalTotal, R.level, r1(R.xp), R.combo, r1(R.comboT), r1(R.furyT), R.kills, R.cleared, R.surge || 0],
    p: R.players.map(packPlayer),
    tu: R.turrets.map(t => [Math.round(t.x), Math.round(t.y), Math.round(t.angle * 100) / 100, r1(t.t), r1(t.max), t.muzzle > 0 ? 1 : 0,
      t.shMax ? Math.ceil(t.sh / t.shMax * 100) : 0, t.shR || 0, t.shCoup > 0 ? 1 : 0]),
    br: R.breches ? R.breches.map(b => [Math.round(b.x), Math.round(b.y)]) : [],
    cr: R.crates.map(c => [Math.round(c.x), Math.round(c.y), c.big ? 1 : 0, r1(c.t)]),
    rp: packRempart(),
  };
  heatSendT -= SNAP_INTERVAL;
  const chaleur = heatSendT <= 0;
  if (chaleur) heatSendT = 1;
  for (const place of places) {
    const g = vueInvite(place);
    if (!g) continue;
    // seuls les zombies proches de ce que voit l'invité sont transmis
    const zs = R.zombies, proches = [], loin = [];
    for (let i = 0; i < zs.length; i++) {
      const z = zs[i];
      if (z.dead) continue;
      const dx = Math.abs(z.x - g.x), dy = Math.abs(z.y - g.y);
      if (dx >= SEND_W || dy >= SEND_H) continue;
      z._d = dx * dx + dy * dy;
      if (z.d.boss || z._d < PROCHE_R * PROCHE_R) proches.push(z); else loin.push(z);
    }
    // rayon où TOUS les zombies sont envoyés à chaque état (l'invité s'en sert pour savoir qu'un zombie absent est mort)
    let rayon = PROCHE_R;
    if (proches.length > PROCHES_MAX) {   // énorme horde : les plus proches d'abord, le reste rejoint les lots
      proches.sort((a, b) => (b.d.boss - a.d.boss) || a._d - b._d);
      for (const z of proches.splice(PROCHES_MAX)) if (!z.d.boss) loin.push(z);
      rayon = Math.sqrt(proches[proches.length - 1]._d);
    }
    const zk = Math.min(MAX_LOTS, Math.max(1, Math.ceil(loin.length / LOINTAINS_PAR_LOT)));
    const zp = snapN % zk;
    const part = zk > 1 ? proches.concat(loin.filter(z => (z.id & 0xffff) % zk === zp)) : proches.concat(loin);
    const buf = new ArrayBuffer(part.length * 9), dv = new DataView(buf);
    for (let i = 0; i < part.length; i++) {
      const z = part[i], o = i * 9;
      dv.setUint16(o, z.id & 0xffff);
      // position au quart de pixel (la ville empile ses niveaux : jusqu'à 16 000 px de haut)
      dv.setUint16(o + 2, clamp(z.x * 4, 0, 65535));
      dv.setUint16(o + 4, clamp(z.y * 4, 0, 65535));
      dv.setUint8(o + 6, ZKEYS.indexOf(z.type) | (z.variant << 3) | (z.stun > 0 ? 32 : 0) | (z.inStasis ? 64 : 0) | (z.burn > 0 ? 128 : 0));
      dv.setUint8(o + 7, clamp(Math.ceil(z.hp / z.maxHp * 255), 0, 255));
      dv.setUint8(o + 8, ((z.angle % TAU + TAU) % TAU) / TAU * 255);
    }
    const m = Object.assign({}, commun, { z: buf, zk, zp, pr: Math.round(rayon) });
    if (place === (R.places || {}).invocateur && R.inv) m.ih = packMain();
    if (chaleur) m.h = R.heat.buffer.slice(0);
    if (ending) Net.send(m, place); else Net.sendLatest(m, place);
  }
  if (ending) { Net.send({ t: 'e', run: R.seed, ev: evq }); evq = []; }
}

function hostInput(m, place) {
  const P = R.places || {};
  // l'Invocateur invité : sa caméra, et ses cartes (fusion, défausse, invocation)
  if (place === P.invocateur) {
    if (Array.isArray(m.cam) && m.cam.length === 2 && m.cam.every(Number.isFinite)) R.invCam = { x: clamp(m.cam[0], 0, WORLD), y: clamp(m.cam[1], 0, WORLD_H) };
    if (m.t === 'c' && R.inv && !R.invAI) {
      if (m.a === 'f') Cartes.fusionner(+m.id, +m.id2);
      else if (m.a === 'j') Cartes.defausser(+m.id);
      else if (m.a === 'p' && Number.isFinite(m.x) && Number.isFinite(m.y)) Cartes.invoquer(+m.id, clamp(m.x, 0, WORLD), clamp(m.y, 0, WORLD_H));
    }
    return;
  }
  const p = R.players[herosDe(place)];
  if (!p || p.gone || p.isAI) return;
  const d = m.d;
  if (!Array.isArray(d) || d.length !== 8 || !d.every(Number.isFinite)) return;
  // Les actions restent fiables ; une action retardée ne rembobine pas la position.
  if (m.t === 'a' && m.a > (p.lastAction || 0)) {
    p.lastAction = m.a;
    if (Array.isArray(m.pr)) for (const k of m.pr) if (ACTIONS.includes(k)) p.input.pressed[k] = true;
    // point visé par une grenade en visée automatique
    if (Array.isArray(m.ng) && m.ng.length === 2 && m.ng.every(Number.isFinite))
      p.nadeAim = { x: clamp(m.ng[0], 0, WORLD), y: clamp(m.ng[1], 0, WORLD_H), t: R.t };
  }
  if (!Number.isFinite(m.n) || m.n <= (p.lastInput || 0)) return;
  p.lastInput = m.n; p.inputAge = 0;
  if (!p.down) { p.x = clamp(d[0], 20, WORLD - 20); p.y = clamp(d[1], 20, WORLD_H - 20); World.collide(p, p.r); Cartes.collideBarriers(p, p.r, true); }
  p.angle = d[2]; p.aimX = d[3]; p.aimY = d[4];
  p.input.mx = d[5]; p.input.my = d[6];
  p.moving = !!(d[5] || d[6]);
  p.input.attack = !!d[7];
}

/* ---------------- Synchronisation : invité ---------------- */
let replaying = false;

// Retour visuel immédiat uniquement. Dégâts, munitions et projectiles restent décidés par l'hôte.
function consumeAttackPreview(p, kind) {
  if (!p.local || !p.previews) return false;
  const now = performance.now();
  p.previews = p.previews.filter(v => now - v.at < 1000);
  const i = p.previews.findIndex(v => v.kind === kind);
  if (i < 0) return false;
  p.previews.splice(i, 1);
  return true;
}

function previewAttack(p, dt) {
  p.previewT = Math.max(0, (p.previewT || 0) - dt);
  if (!p.input.attack || p.down || p.dash || p.previewT > 1e-8) return;
  const st = p.st;
  let kind;
  if (p.cls === 'samurai') {
    if (p.ultT > 0 || (R.furyT <= 0 && p.energy < st.swordCost)) return;
    const count = Math.max(p.previewCount || 0, p.attackCount) + 1;
    p.previewCount = count;
    const whirl = st.whirlEvery && count % st.whirlEvery === 0;
    FX.swing(p.id, p.angle, whirl ? TAU : st.swordArc, !!whirl, whirl ? 0.24 : 0.16);
    p.previewT = st.swordCd; kind = 'swing';
  } else if (p.cls === 'medium') {
    if (!Medium.apercu(p)) return;
    p.previewT = st.deb.cyc / st.deb.nb; kind = 'deb';
  } else {
    const k = p.weapon, w = st.weapons[k];
    if (!w.infinite && p.ammo[k] <= 0) return;
    p.previewT = 1 / (w.rate * (p.adrenT > 0 ? (st.adren.rateMult || 1.5) : 1));
    kind = k === 'launcher' ? 'shell' : k === 'flamer' ? 'flame' : 'shot';
    p.muzzle = 0.05; p.recoil = k === 'shotgun' ? 1.6 : 0.6;
    if (k === 'launcher') Sfx.thump();
    else if (k === 'flamer') Sfx.flame();
    else if (k === 'shotgun') Sfx.shotgun();
    else if (k === 'pistol') Sfx.shot();
    else Sfx.rifle();
  }
  const now = performance.now();
  p.previews = (p.previews || []).filter(v => now - v.at < 1000);
  p.previews.push({ kind, at: now });
}

// Horloge de rendu distincte de la simulation : petit tampon adaptatif, extrapolation bornée.
function snapshotClock(ts, zk = 1) {
  const net = R.net, now = performance.now() / 1000;
  if (net.latest !== null) {
    const variation = Math.abs((now - net.arrival) - (ts - net.latest));
    net.jitter += (Math.min(0.3, variation) - net.jitter) * 0.15;
  }
  // avec des lots tournants, chaque zombie n'est revu que tous les zk états : on affiche un peu plus tard
  // les zombies proches arrivent à chaque état : seul le réseau (la gigue) règle le retard d'affichage
  net.delay = clamp(0.075 + net.jitter * 2, 0.075, 0.16);
  net.latest = ts; net.arrival = now;
  if (net.clock === null || Math.abs(ts - net.clock) > 0.6) net.clock = ts - net.delay;
}

function sampleEntity(e, x, y, angle, ts) {
  const samples = e.samples || (e.samples = []);
  if (Math.hypot(x - e.x, y - e.y) > 220) { samples.length = 0; e.x = x; e.y = y; }
  samples.push({ x, y, angle, ts });
  if (samples.length > 12) samples.shift();
}

function interpolateEntity(e, time) {
  const s = e.samples;
  if (!s || !s.length || time === null) return;
  while (s.length > 2 && s[1].ts <= time) s.shift();
  let a = s[0], b = s[1] || a;
  const duration = b.ts - a.ts;
  // Au plus 80 ms de mouvement deviné, puis arrêt en cas de coupure.
  const f = duration > 0 ? clamp((time - a.ts) / duration, 0, 1 + Math.min(0.08 / duration, 1)) : 0;
  e.x = a.x + (b.x - a.x) * f; e.y = a.y + (b.y - a.y) * f;
  e.angle = a.angle + angDiff(b.angle, a.angle) * Math.min(f, 1);
}

function applyEvents(list) {
  replaying = true;
  for (const ev of list) {
    try { FX[ev[0]](...ev.slice(1)); } catch (e) { console.warn('événement', ev[0], e); }
  }
  replaying = false;
}

// Murs, soldats, napalm, frappes et main de l'Invocateur reçus de l'hôte.
function applyRempart(rp, ih) {
  if (!rp) return;
  const tiles = new Set();
  R.walls = rp.w.map(a => ({ id: a[0], rang: a[1], tiles: a[2], hp: a[3], maxHp: 1000, vie: a[4], maxVie: 1000, coup: a[5] ? 0.1 : 0 }));
  R.wallAt.fill(0); R.wallMap.clear();
  for (const w of R.walls) { R.wallMap.set(w.id, w); for (const t of w.tiles) { R.wallAt[t] = w.id; tiles.add(t); } }
  // soldats : on garde les objets pour lisser leurs mouvements
  const avant = new Map(R.allies.map(a => [a.id, a]));
  R.allies = rp.al.map(a => {
    const o = avant.get(a[11]) || { id: a[11], x: a[0], y: a[1], r: a[8] ? TROUPES[a[8] - 1].r : CARTES.soldat[a[3] - 1].r };
    o.tr = a[8]; o.own = a[9]; o.coupT = a[10] ? 0.1 : 0;
    o.tx = a[0]; o.ty = a[1]; o.angle = a[2]; o.rang = a[3]; o.hp = a[4]; o.maxHp = 1000; o.vie = a[5]; o.maxVie = 1000;
    o.muzzle = a[6] ? 0.05 : 0; o.hurtT = a[7] ? 0.1 : 0;
    return o;
  });
  R.zones = rp.zo.map(a => ({ x: a[0], y: a[1], r: a[2], t: a[3], max: a[4] }));
  R.fumees = (rp.fm || []).map(a => ({ x: a[0], y: a[1], r: a[2], t: a[3], max: a[4] }));
  R.strikes = rp.sk.map(a => ({ rang: a[0], x: a[1], y: a[2], t: a[3], max: a[4] }));
  R.flash = Math.max(R.flash || 0, rp.fl || 0);
  if (R.inv && rp.iv) { R.inv.nMain = rp.iv[0]; R.inv.charges = rp.iv[1]; R.inv.invocT = rp.iv[2]; R.invAI = !!rp.iv[3]; }
  if (R.inv && ih) {
    const sig = ih.main.map(c => c.join(':')).join(',');
    if (sig !== R.inv.sigMain) {
      R.inv.sigMain = sig;
      const anciens = new Set(R.inv.main.map(c => c.id));
      R.inv.main = ih.main.map(([id, fam, rang]) => ({ id, fam, rang, neuve: anciens.has(id) ? 0 : 1 }));
      R.inv.version++;
    }
    R.inv.charges = ih.charges; R.inv.chargesMax = ih.chargesMax; R.inv.invocT = ih.invocT; R.inv.piocheT = ih.piocheT;
  }
}

function applySnapshot(m) {
  if (m.n <= R.lastSnap) return;
  // états perdus en route (part affichée à côté du ping, calculée toutes les 3 s)
  const net = R.net;
  if (R.lastSnap) net.perdus += Math.max(0, m.n - R.lastSnap - 1);
  net.recus++;
  const maintenant = performance.now();
  if (maintenant - net.fenT > 3000) {
    if (net.fenT) net.pertes = Math.round(100 * net.perdus / Math.max(1, net.perdus + net.recus));
    net.fenT = maintenant; net.perdus = net.recus = 0;
  }
  R.lastSnap = m.n;
  snapshotClock(m.ts, m.zk || 1);
  const g = m.g;
  R.t = m.ts; R.wave = g[1]; R.phase = g[2] ? 'fight' : 'break'; R.breakT = g[3]; R.waveT = g[4]; R.left = g[5]; R.normalTotal = g[6];
  R.level = Math.max(R.level, g[7]); R.dmgMult = levelDmg(R.level); R.xp = g[8]; R.combo = g[9]; R.comboBest = Math.max(R.comboBest, R.combo); R.comboT = g[10]; R.furyT = g[11]; R.kills = g[12]; R.surge = g[14] || 0;
  if (g[13] > R.cleared) { R.cleared = g[13]; hooks.onWaveClear && hooks.onWaveClear(R.cleared); }

  m.p.forEach((a, i) => {
    const p = R.players[i];
    if (!p) return;
    if (!p.local) { sampleEntity(p, a[0], a[1], a[2], m.ts); p.moving = !!a[3]; p.dashing = !!a[4]; }
    const wasDown = p.down;
    p.down = !!a[5]; p.gone = !!a[6];
    if (p.local && p.down && !wasDown) { p.dash = null; }
    p.weapon = WEAPON_ORDER[a[7]] || 'pistol';
    const oldSouls = p.souls;
    PF.forEach((f, k) => { p[f] = a[8 + k]; });
    if ((p.local || (R.role === 'inv' && i === R.me)) && p.souls > oldSouls) hooks.onSouls && hooks.onSouls(p.souls - oldSouls);
    if (p.cls === 'soldier') WEAPON_ORDER.forEach((k, j) => { const v = a[8 + PF.length + j]; p.ammo[k] = v < 0 ? Infinity : v; });
    if (p.cls === 'major') {
      const b = a.slice(8 + PF.length);
      p.ecran = b[0]; p.ecranT = b[1]; p.ecranCd = b[2]; p.fumCd = b[3]; p.ordre = b[4] ? 'assaut' : 'prudent';
      p.tr.forEach((c, j) => { c.n = b[5 + j * 2]; c.t = b[6 + j * 2]; });
    }
    if (p.cls === 'medium') Medium.deballer(p, a.slice(8 + PF.length));
    // un Médium peut tirer à lui un héros à terre : sa position vient alors de l'hôte
    if (p.local && p.down) { p.x = a[0]; p.y = a[1]; }
  });

  // zombies : interpolation entre deux instantanés ; un zombie qui disparaît à portée est mort
  const dv = new DataView(m.z instanceof ArrayBuffer ? m.z : m.z.buffer, m.z.byteOffset || 0, m.z.byteLength);
  const cnt = dv.byteLength / 9 | 0;
  const list = [], zmap = R.zmap, me1 = me();
  const hpScale = waveHpScale(Math.max(1, R.wave)) * 1.15 * hardHp(Math.max(1, R.wave)) * (R.inv ? INV_HP_MULT : 1);
  for (let i = 0; i < cnt; i++) {
    const o = i * 9, id = dv.getUint16(o);
    const x = dv.getUint16(o + 2) / 4, y = dv.getUint16(o + 4) / 4, f = dv.getUint8(o + 6);
    const hpf = dv.getUint8(o + 7) / 255, ang = dv.getUint8(o + 8) / 255 * TAU;
    let z = zmap.get(id);
    const type = ZKEYS[f & 7];
    if (!z || z.type !== type) {
      const d = ZTYPES[type];
      z = { id, type, d, x, y, r: d.boss ? BOSSES[(f >> 3) & 3].r : d.r, variant: (f >> 3) & 3, angle: ang, hp: 0, maxHp: d.hp * hpScale, flash: 0, wob: Math.random() * TAU,
        stun: 0, inStasis: false, burn: 0, dead: false, spawnFade: 1, hpf };
      z.hp = hpf * z.maxHp;
      zmap.set(id, z);
    }
    sampleEntity(z, x, y, ang, m.ts);
    if (hpf < z.hpf - 0.004) {
      z.flash = 0.08;
      if (audible(z.x, z.y)) {
        for (let k = 0; k < 2; k++) particle(z.x, z.y, rand(-90, 90), rand(-90, 90), 0.35, rand(2, 3.5), '#6a0f12', 'blood');
        if (settings.dmgNumbers) addText(z.x + rand(-8, 8), z.y - z.r, Math.max(1, Math.round((z.hpf - hpf) * z.maxHp)).toString(), '#ffffff', 1);
      }
    }
    z.hpf = hpf; z.hp = hpf * z.maxHp;
    z.stun = f & 32 ? 1 : 0; z.inStasis = !!(f & 64); z.burn = f & 128 ? 1 : 0;
    z.seen = m.n;
    list.push(z);
  }
  const zk = m.zk || 1, zp = m.zp || 0, vue = viewer();
  for (const z of R.zombies) {
    if (z.seen === m.n) continue;
    // zombie lointain d'un autre lot (ou qui vient de quitter la zone proche) : il sera mis à jour plus tard
    const ax = Math.abs(z.x - vue.x), ay = Math.abs(z.y - vue.y), pr = (m.pr || 0) * 0.85;
    const surementProche = ax * ax + ay * ay < pr * pr;
    if (zk > 1 && !z.d.boss && !surementProche && z.id % zk !== zp) { list.push(z); continue; }
    zmap.delete(z.id);
    if (ax < BURST_W && ay < BURST_H) { bloodBurst(z, true); if (z.d.boss) shake(14); }
  }
  R.zombies = list;
  Medium.recevoirAir(m.rp && m.rp.av);
  R.turrets = m.tu.map(a => ({ x: a[0], y: a[1], angle: a[2], t: a[3], max: a[4], muzzle: a[5] ? 0.05 : 0, sh: a[6] || 0, shMax: 100, shR: a[7] || 0, shCoup: a[8] ? 0.12 : 0 }));
  R.breches = (m.br || []).map(a => ({ x: a[0], y: a[1] }));
  R.crates = m.cr.map(a => ({ x: a[0], y: a[1], big: !!a[2], t: a[3], r: 16 }));
  if (m.h) R.heat = new Uint8Array(m.h instanceof ArrayBuffer ? m.h : m.h.buffer.slice(m.h.byteOffset, m.h.byteOffset + m.h.byteLength));
  applyRempart(m.rp, m.ih);
}

function stepGuest(dt) {
  R.t += dt;
  const net = R.net;
  if (net.clock !== null) {
    const age = Math.max(0, performance.now() / 1000 - net.arrival);
    const target = net.latest + Math.min(age, 0.2) - net.delay;
    net.clock = Math.min(net.latest + 0.08, net.clock + dt * clamp(1 + (target - net.clock) * 4, 0.8, 1.2));
  }
  // positions affichées des zombies et grille : une fois par image (guestFrame), pas à chaque pas
  for (const a of R.allies) if (a.tx !== undefined) { a.x += (a.tx - a.x) * 0.35; a.y += (a.ty - a.y) * 0.35; }
  R.flash = Math.max(0, (R.flash || 0) - dt * 0.8);
  if (R.role === 'inv') { stepGuestInv(dt); return; }
  const p = me();
  readLocalInput(p);
  const inp = p.input;
  previewAttack(p, dt);
  if (inp.pressed.mobility && !tryDash(p)) delete inp.pressed.mobility;
  moveLocal(p, dt);
  if (p.dash) { p.dash.t -= dt; if (p.dash.t <= 0) p.dash = null; }
  // les zombies bousculent un peu le joueur
  if (!p.dash && !p.down) {
    near(p.x, p.y, 60, z => {
      const dx = z.x - p.x, dy = z.y - p.y, m = z.r + p.r, d = Math.hypot(dx, dy);
      if (d < m && d > 0.01) { p.x -= dx / d * (m - d) * 0.15; p.y -= dy / d * (m - d) * 0.15; }
    });
    World.collide(p, p.r);
  }
  for (const q of R.players) {
    tickVisual(q, dt);
    if (q.local) continue;
    interpolateEntity(q, net.clock);
    if (q.moving) q.walkPhase += dt * q.st.speed / 22;
    q.dash = q.dashing ? (q.dash || { vx: Math.cos(q.angle) * 900, vy: Math.sin(q.angle) * 900, t: 1, hit: new Set() }) : null;
  }
  for (const z of R.zombies) {
    z.wob += dt * 6;
    if (z.flash > 0) z.flash -= dt;
    if (z.burn && Math.random() < 0.15 && audible(z.x, z.y)) particle(z.x + rand(-z.r, z.r) * 0.5, z.y + rand(-z.r, z.r) * 0.5, rand(-20, 20), rand(-40, -10), 0.4, rand(3, 6), null, 'fire');
  }
  updateBullets(dt);
  updatePickups(dt);
  updateFx(dt);
  if (R.phase === 'break') R.breakT -= dt; else R.waveT -= dt;
  // envoi des commandes : position, visée et actions
  inputT -= dt;
  const pr = Object.keys(inp.pressed);
  if (inputT <= 1e-8 || pr.length || inp.attack !== p.sentAttack) {
    inputT = 1 / 30;
    const msg = { t: 'i', run: R.seed, n: ++inputN, d: [r1(p.x), r1(p.y), Math.round(p.angle * 100) / 100, Math.round(p.aimX), Math.round(p.aimY), r1(inp.mx), r1(inp.my), inp.attack ? 1 : 0] };
    Net.sendLatest(msg);
    // Les pouvoirs ponctuels ne doivent pas disparaître avec un paquet de position.
    const act = { ...msg, t: 'a', a: ++actionN, pr };
    if (p.nadeAim && (pr.includes('secondary') || (p.cls === 'medium' && pr.includes('special')))) act.ng = [Math.round(p.nadeAim.x), Math.round(p.nadeAim.y)];
    if (pr.length && Net.send(act)) { inp.pressed = {}; p.nadeAim = null; }
    p.sentAttack = inp.attack;
  }
}

// L'Invocateur invité : pas de héros à piloter, il envoie sa caméra (et ses cartes, voir invui.js).
function stepGuestInv(dt) {
  for (const q of R.players) {
    tickVisual(q, dt);
    interpolateEntity(q, R.net.clock);
    if (q.moving) q.walkPhase += dt * q.st.speed / 22;
    q.dash = q.dashing ? (q.dash || { vx: Math.cos(q.angle) * 900, vy: Math.sin(q.angle) * 900, t: 1, hit: new Set() }) : null;
  }
  for (const z of R.zombies) { z.wob += dt * 6; if (z.flash > 0) z.flash -= dt; }
  updateBullets(dt);
  updateFx(dt);
  if (R.phase === 'break') R.breakT -= dt; else R.waveT -= dt;
  inputT -= dt;
  if (inputT <= 1e-8) { inputT = 1 / 10; Net.sendLatest({ t: 'i', run: R.seed, cam: [Math.round(R.cam.x), Math.round(R.cam.y)] }); }
}

function netMessage(m, place) {
  if (!R || !m || m.run !== R.seed) return;
  if ((m.t === 'i' || m.t === 'a' || m.t === 'c') && R.mode === 'host') hostInput(m, place);
  else if (R.mode === 'guest') {
    if (m.t === 's') applySnapshot(m);
    else if (m.t === 'e') applyEvents(m.ev);
  }
}

// Un joueur s'en va : l'IA reprend son rôle (hôte) ; l'hôte s'en va : la partie s'arrête (invité).
function peerLeft(place) {
  if (!R || R.over) return;
  if (R.mode === 'host') {
    const P = R.places || {};
    if (place === P.invocateur) { R.invAI = true; FX.banner("L'INVOCATEUR EST PARTI", "L'IA reprend ses cartes", 3); evq.push(['banner', "L'INVOCATEUR EST PARTI", "L'IA reprend ses cartes", 3]); return; }
    const p = R.players[herosDe(place)];
    if (p && !p.isAI) {
      p.isAI = true; p.sim = true; p.skill = 0.8; p.inputAge = 0;
      fx('banner', CLASSES[p.cls].name.toUpperCase() + ' EST REPRIS PAR L\'IA', 'Son joueur s\'est déconnecté', 3);
    }
  } else if (R.mode === 'guest') {
    FX.banner('CONNEXION PERDUE', 'Vos âmes sont conservées', 3);
    FX.over();
  }
}

/* ---------------- Boucle ---------------- */
function step(dt) {
  if (!R) return;
  if (R.over) {
    R.overT += dt;
    updateFx(dt * Math.max(0.15, 1 - R.overT));
    for (const z of R.zombies) z.wob += dt * 2;
    if (R.mode === 'host' && evq.length) netHostTick(0);
    if (R.overT > 1.8 && !R.endSent) {
      R.endSent = true;
      hooks.onEnd && hooks.onEnd(summary());
    }
    return;
  }
  if (R.mode === 'guest') stepGuest(dt);
  else {
    stepAuth(dt);
    if (R.mode === 'host') netHostTick(dt);
  }
}

let lastTick = 0, acc = 0;
function advance(now) {
  const dt = Math.min(0.25, (now - lastTick) / 1000 || 0);
  lastTick = now;
  if (!R || paused) return;
  acc += dt;
  let n = 0;
  while (acc >= 1 / 60 && n < 8) { step(1 / 60); acc -= 1 / 60; n++; }
  if (n >= 8) acc = 0;
}
// Invité : les zombies sont placés à l'heure de l'affichage une seule fois par image (avant, à chaque pas de 1/60 s :
// quand un téléphone peinait, il refaisait ce travail deux ou trois fois par image pour rien).
function guestFrame() {
  if (!R || R.mode !== 'guest' || R.over) return;
  for (const z of R.zombies) interpolateEntity(z, R.net.clock);
  gridBuild();
}
// Téléphone : si les images ralentissent (moins de 36 par seconde pendant 3 s), l'image devient un peu moins fine.
const suivi = { t: 0, n: 0, last: 0 };
function suivreImages(now) {
  const dt = now - suivi.last; suivi.last = now;
  if (!R || R.over || !touchMode || paused || menuOpen || dt > 500) { suivi.t = suivi.n = 0; return; }
  suivi.t += dt; suivi.n++;
  if (suivi.t < 3000) return;
  if (suivi.t / suivi.n > 28 && dprMax > 1 && (window.devicePixelRatio || 1) > 1) { dprMax = Math.max(1, Math.min(dprMax, window.devicePixelRatio) - 0.5); resize(); }
  suivi.t = suivi.n = 0;
}
function frame() {
  requestAnimationFrame(frame);
  suivreImages(performance.now());
  advance(performance.now());
  guestFrame();
  if (R) render();
}
// En coop, la partie continue même si l'onglet passe en arrière-plan (sinon le coéquipier serait figé).
function startBackgroundTicker() {
  try {
    const src = 'setInterval(() => postMessage(0), 16);';
    const w = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
    // relais dès que l'affichage ne fait plus avancer la partie (onglet masqué, fenêtre réduite…)
    w.onmessage = () => { const now = performance.now(); if (R && R.online && now - lastTick > 60) advance(now); };
  } catch (e) { /* pas de Worker : tant pis */ }
}

function togglePause(force) {
  if (!R || R.over) return;
  const want = force !== undefined ? force : !(paused || menuOpen);
  if (R.online) menuOpen = want; else paused = want;
  mouse.left = false;
  for (const k in held) held[k] = false;
  hooks.onPause && hooks.onPause(want);
}

function quitRun() {
  if (!R) return null;
  const sum = summary();
  R = null;
  paused = false; menuOpen = false;
  return sum;
}

function initGame(cv) {
  canvas = cv;
  ctx = canvas.getContext('2d');
  Sprites.build();
  bindInput();
  // après une rotation, l'iPhone ne donne les bords de l'encoche qu'un instant plus tard : on les relit
  window.addEventListener('resize', () => { resize(); setTimeout(() => { if (lireBords()) resize(); }, 350); });
  resize();
  startBackgroundTicker();
  requestAnimationFrame(frame);
}

const Game = {
  init: initGame, newRun, step, render, resize, togglePause, quitRun, virtualPress, virtualHold, setTouchMode, netMessage, peerLeft, summary,
  get R() { return R; }, get paused() { return paused || menuOpen; }, get touchMode() { return touchMode; },
  set settings(v) { settings = Object.assign(settings, v); }, get settings() { return settings; },
  set hooks(v) { hooks = Object.assign(hooks, v); },
};
