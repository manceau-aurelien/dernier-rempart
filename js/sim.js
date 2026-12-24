'use strict';
/* LE DERNIER REMPART (moteur repris de HORDE) — simulation : partie, vagues, joueurs, zombies, projectiles, objets.
   Tout ce qui décide (dégâts, morts, butin) ne tourne que chez l'hôte (R.auth). */

/* ---------------- Création d'une partie ---------------- */
function blankInput() { return { mx: 0, my: 0, attack: false, pressed: {} }; }

function makePlayer(id, cls, levels, x, y, local, ai) {
  const st = computeStats(cls, levels || {});
  const p = {
    id, cls, st, local, sim: local || !!ai, isAI: !!ai, skill: ai ? invStat('ia', (levels && levels.ia_entr) || 0) : 1, x, y, tx: x, ty: y, r: 15, angle: 0, hp: st.maxHp, maxHp: st.maxHp, energy: st.energyMax || 0,
    atkT: 0, attackCount: 0, swingT: 0, swingDir: 1, swingArc: 0, swingDur: 0.16, swingAngle: 0, swingWhirl: false,
    dash: null, invuln: 0, stasisT: 0, stasisMax: 1, stasisCd: 0, ultT: 0, ultMax: 1, ultCd: 0, ultTick: 0, pushCd: 0,
    hurtT: 0, secondUsed: false, energyFlash: 0, moving: false, walkPhase: 0,
    weapon: 'pistol', ammo: {}, grenades: 0, fireT: 0, muzzle: 0, rollCd: 0, adrenT: 0, adrenCd: 0, turretCd: 0, nadeCd: 0, recoil: 0,
    souls: 0, kills: 0, down: false, reviveT: 0, gone: false, input: blankInput(), aimX: x, aimY: y,
  };
  if (cls === 'soldier') {
    for (const k of WEAPON_ORDER) p.ammo[k] = st.weapons[k].infinite ? Infinity : st.weapons[k].start;
    p.grenades = st.grenades ? st.grenades.start : 0;
    p.weapon = bestWeapon(p);
  }
  if (cls === 'major') { p.ammo.pistol = Infinity; Major.debut(p); }
  if (cls === 'medium') { p.ammo.pistol = Infinity; Medium.debut(p); }
  return p;
}

/* cfg : { mode: 'solo' | 'host' | 'guest', seed, startWave, players: [{ cls, levels }], me } */
function newRun(cfg) {
  World.generate(cfg.seed, cfg.carte);
  const c = World.rooms[0];
  const sw = Math.max(1, cfg.startWave | 0);
  R = {
    mode: cfg.mode, auth: cfg.mode !== 'guest', coop: cfg.players.length > 1, online: cfg.mode !== 'solo', me: cfg.me | 0, seed: cfg.seed,
    victory: false,
    t: 0, wave: sw - 1, phase: 'break', breakT: 4, waveT: 0, normalTotal: 0, spawned: 0, killedWave: 0, spawnT: 0,
    bossesPending: 0, bossT: 0, startWave: sw, cleared: sw - 1, carry: 0, left: 0,
    players: [], zombies: [], zmap: new Map(), bullets: [], eproj: [], particles: [], decals: [], orbs: [], crates: [], fx: [], texts: [],
    turrets: [], grenades: [], bombs: [], fumees: [], puits: [], apes: [],
    kills: 0, nextId: 1, crateT: 9, over: false, overT: 0, banner: null, hintT: 10,
    cam: { x: c.x, y: c.y, shake: 0 },
    level: 1, xp: 0, dmgMult: 1, levelFlash: 0, combo: 0, comboT: 0, comboBest: 0, furyT: 0,
    relic: null, relicT: 0, shift: null, lastSnap: 0, heat: new Uint8Array(MAZE_N * HEAT_RANGS * NIV_MAX), heatT: 0, flowT: 0, carte: World.carte,
  };
  gridClear();
  Cartes.reset();
  R.role = cfg.role || 'heros';
  // L'Invocateur est toujours là : joué par l'humain (rôle 'inv') ou par l'IA (quand l'humain joue un héros, ou en simulation)
  R.inv = Cartes.newInv(cfg.invLevels);
  R.invAI = cfg.invAI !== undefined ? !!cfg.invAI : R.role !== 'inv';
  R.places = cfg.places || null; R.invCam = null;
  if (R.role === 'inv') R.hintT = 24;
  cfg.players.forEach((pl, i) => {
    const off = cfg.players.length > 1 ? (i ? 46 : -46) : 0;
    R.players.push(makePlayer(i, pl.cls, pl.levels, c.x + off, c.y, i === R.me && !pl.ai && R.role !== 'inv', pl.ai && R.auth));
  });
  World.flow(R.players);
  choisirBreches(sw);
  paused = false; menuOpen = false; bigMap = false;
  evq = [];
  resetSync();
  for (const k in pressed) pressed[k] = false;
  resize();
  return R;
}

/* ---------------- Vagues ---------------- */
function startWave(n) {
  if (n > MAX_WAVES) return;
  const np = R.players.filter(p => !p.gone).length;
  R.wave = n;
  R.phase = 'fight';
  if (R.brechesPour !== n) choisirBreches(n);   // marée : la vague déferle sans pause, brèches choisies maintenant
  R.normalTotal = Math.round(waveTotal(n, np) * (R.inv ? INV_HORDE_MULT : 1)) + R.carry;
  R.carry = 0;
  R.spawned = 0;
  R.killedWave = 0;
  R.spawnT = 1.2;
  R.waveT = waveTimer(n);
  R.spawnRate = R.normalTotal / (R.waveT * 0.55);
  R.bossesPending = n % 5 === 0 ? 1 : 0;
  R.bossT = 6;
  fx('banner', 'VAGUE ' + n, R.bossesPending ? bossDe(n).annonce : waveSub(n) + ' · ' + texteBreches(), 2.6);
  fx('sfx', 'wave');
  for (const p of R.players) {
    if (p.gone || p.cls !== 'soldier' || !p.st.waveDrop || n <= R.startWave) continue;
    for (let i = 0; i < p.st.waveDrop; i++) {
      const a = Math.random() * TAU;
      spawnCrate(p.x + Math.cos(a) * rand(70, 110), p.y + Math.sin(a) * rand(70, 110), p.st.waveDrop >= 3);
    }
  }
  if (n >= 2 && !R.relic && R.relicT <= 0) spawnRelic();
  if (n % 3 === 0) {
    const plan = World.planShift(8, alivePlayers());
    if (plan.open.length || plan.close.length) fx('shiftwarn', plan.open, plan.close, 3.5);
  }
  hooks.onWave && hooks.onWave(n);
}

function waveSub(n) {
  if (n === 1) return 'Repérez la brèche (cible blanche sur la carte) : ils n\'arrivent que de là.';
  if (n === 2) return 'Des meutes de Rampants !';
  if (n === 3) return 'Des coureurs arrivent !';
  if (n === 4) return 'Attention aux Gonflés : ils explosent.';
  if (n === 5) return 'Les Brutes encaissent beaucoup.';
  if (n === 7) return 'Les Cracheurs attaquent à distance.';
  return R.normalTotal + ' zombies';
}

function viewHalf() {
  return { hx: Math.max(VW / 2 / zoom, 780) + 70, hy: Math.max(VH / 2 / zoom, 480) + 70 };
}

// Tuile libre choisie par sa distance de marche au joueur le plus proche, hors de vue.
function tileByDist(dmin, dmax, hidden) {
  const { hx, hy } = viewHalf();
  const ps = alivePlayers();
  for (let tries = 0; tries < 60; tries++) {
    const t = World.tuileHasard(), tx = t % GW, ty = t / GW | 0;
    if (World.solid[t] || World.portal[t] >= 0) continue;
    const d = World.dist[t];
    if (d < dmin || d > dmax) continue;
    const x = (tx + 0.5) * TILE, y = (ty + 0.5) * TILE;
    if (hidden && tries < 45 && ps.some(p => Math.abs(x - p.x) < hx && Math.abs(y - p.y) < hy && World.los(p.x, p.y, x, y))) continue;
    return { x, y };
  }
  return null;
}
function spawnPoint() {
  return tileByDist(11, 34, true) || tileByDist(8, 60, true) || tileByDist(5, 65000, false) || World.cellCenter(0, 0);
}

/* ---------------- Brèches (18/12/2026) ----------------
   À chaque vague, la horde ne sort que de quelques brèches fixes (1 jusqu'à la vague 4, 2 jusqu'à la 11, puis 3),
   loin des héros et écartées les unes des autres, en gros paquets. Elles sont choisies dès la pause qui précède la vague
   et montrées au sol et sur la carte : on sait d'où ils viendront, on peut préparer la fuite et tirer en reculant. */
function nbBreches(n) { return n < 5 ? 1 : n < 12 ? 2 : 3; }
function choisirBreches(n) {
  R.breches = []; R.brecheI = 0; R.brechesPour = n;
  for (let i = 0; i < nbBreches(n); i++) {
    let best = null;
    for (let essai = 0; essai < 24; essai++) {
      const c = tileByDist(16, 40, true) || tileByDist(11, 60, true) || tileByDist(6, 65000, false);
      if (!c) continue;
      const ecart = R.breches.reduce((m, b) => Math.min(m, Math.hypot(b.x - c.x, b.y - c.y)), Infinity);
      if (!best || ecart > best.ecart) best = { x: c.x, y: c.y, ecart };
      if (ecart > 1100) break;
    }
    R.breches.push(best ? { x: best.x, y: best.y } : World.cellCenter(0, 0));
  }
}
function texteBreches() {
  const k = R.breches ? R.breches.length : 1;
  return k === 1 ? '1 brèche' : k + ' brèches';
}
// point de sortie d'un paquet : les brèches à tour de rôle ; une brèche murée par la reconfiguration est déplacée
function pointBreche() {
  if (!R.breches || !R.breches.length) return spawnPoint();
  const i = (R.brecheI = ((R.brecheI || 0) + 1)) % R.breches.length;
  const b = R.breches[i];
  if (World.solidAt(b.x, b.y) || World.dist[tuileDe(b.x, b.y)] === 65535) deplacerBreche(b);
  return b;
}
const tuileDe = (x, y) => ((y / TILE) | 0) * GW + ((x / TILE) | 0);
// une brèche murée par la reconfiguration glisse sur la case libre la plus proche (elle reste au même endroit de la carte)
function deplacerBreche(b) {
  const tx0 = (b.x / TILE) | 0, ty0 = (b.y / TILE) | 0;
  for (let r = 1; r <= 8; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
    if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
    const tx = tx0 + dx, ty = ty0 + dy;
    if (tx < 1 || ty < 1 || tx >= GW - 1 || ty >= GH - 1) continue;
    const t = ty * GW + tx;
    if (World.solid[t] || World.portal[t] >= 0 || World.dist[t] === 65535 || World.nivT(t) !== World.nivDe(b.y)) continue;
    b.x = (tx + 0.5) * TILE; b.y = (ty + 0.5) * TILE; return;
  }
  const c = spawnPoint(); b.x = c.x; b.y = c.y;   // vraiment rien autour : nouvelle brèche
}
// la brèche la plus proche des héros (en marche) qui a un chemin jusqu'à eux
function brecheJoignable() {
  if (!R.breches || !R.breches.length) return tileByDist(11, 30, true);
  let best = null, bd = 65535;
  for (const b of R.breches) {
    if (World.solidAt(b.x, b.y)) deplacerBreche(b);
    const d = World.dist[tuileDe(b.x, b.y)];
    if (d < bd) { bd = d; best = b; }
  }
  return best;
}

function spawnZombie(type, x, y, bossKind) {
  const d = ZTYPES[type];
  const n = Math.max(1, R.wave);
  const hp = d.hp * waveHpScale(n) * (R.coop ? 1.15 : 1) * hardHp(n) * (R.inv ? INV_HP_MULT : 1);
  const z = {
    id: R.nextId++, type, d, x, y, r: d.r, hp, maxHp: hp,
    speed: rand(d.speed[0], d.speed[1]) * (1 + Math.min(0.2, n * 0.005)),
    dmg: d.dmg * waveDmgScale(n) * hardDmg(n) * Math.pow(1.5, R.surge || 0), atkT: rand(0, 0.5), angle: 0, kbx: 0, kby: 0, stun: 0, slowF: 1,
    flash: 0, burn: 0, burnDps: 0, burnBy: null, variant: (Math.random() * 4) | 0, wob: Math.random() * TAU, dead: false,
    spitT: d.ranged ? rand(1, d.ranged.cd) : 0, inStasis: false, vuln: 0, slamT: d.boss ? 3 : 0, windup: 0, spawnFade: 0,
    ox: rand(-16, 16) * (d.r < 20 ? 1 : 0.3), oy: rand(-16, 16) * (d.r < 20 ? 1 : 0.3),
  };
  if ((R.nextId & 0xffff) === 0) R.nextId++;
  if (d.boss) {
    const k = clamp(bossKind | 0, 0, 3), B = BOSSES[k];
    z.variant = k; z.r = B.r; z.hp *= B.hp; z.maxHp = z.hp; z.dmg *= B.dmg; z.speed = B.speed * (1 + Math.min(0.2, n * 0.005));
    z.ponteT = 5; z.acideT = 2.5; z.rugitT = 8;
  }
  R.zombies.push(z);
  return z;
}

function spawnGroup() {
  const remaining = R.normalTotal - R.spawned;
  if (remaining <= 0) return 0;
  const pack = Math.random() < crawlerShare(R.wave);
  // 18/12/2026 : moins de paquets mais plus gros, toujours par les brèches
  let size = Math.round(rand(9, 14 + R.wave * 1.1) * (pack ? 1.5 : 1));
  size = Math.min(remaining, size, 50, ALIVE_CAP - R.zombies.length);
  if (size <= 0) return 0;
  const c = pointBreche();
  for (let i = 0; i < size; i++) {
    const z = spawnZombie(pack ? 'crawler' : pickZombieType(R.wave, Math.random()), c.x + rand(-70, 70), c.y + rand(-70, 70));
    World.collide(z, z.r);
    R.spawned++;
  }
  if (Math.random() < 0.3 && audible(c.x, c.y)) Sfx.groan();
  return size;
}

function updateWaves(dt) {
  if (R.phase === 'break') {
    R.breakT -= dt;
    if (R.breakT <= 0) startWave(R.wave + 1);
    return;
  }
  R.waveT -= dt;
  R.spawnT -= dt;
  if (R.spawnT <= 0 && R.spawned < R.normalTotal && R.zombies.length < ALIVE_CAP) {
    const n = spawnGroup();
    R.spawnT = Math.max(0.25, n / R.spawnRate);
  }
  if (R.bossesPending > 0) {
    R.bossT -= dt;
    if (R.bossT <= 0) {
      const c = R.breches && R.breches.length ? R.breches[0] : spawnPoint();
      spawnZombie('boss', c.x, c.y, BOSSES.indexOf(bossDe(R.wave)));
      R.bossesPending--;
      R.bossT = 6;
      fx('sfx', 'groan'); fx('shake', 8);
    }
  }
  const allOut = R.spawned >= R.normalTotal && R.bossesPending === 0;
  const boss = R.zombies.some(z => z.d.boss);
  if (allOut && !boss && R.zombies.length <= Math.max(3, R.normalTotal * 0.04)) {
    // vague nettoyée : prime et courte accalmie
    const bonus = 4 + 3 * R.wave;
    gainSouls(bonus, true);
    R.cleared = R.wave;
    R.phase = 'break';
    R.breakT = 6;
    if (R.wave >= MAX_WAVES) { hooks.onWaveClear && hooks.onWaveClear(R.wave); victory(); return; }
    choisirBreches(R.wave + 1);
    fx('banner', 'VAGUE ' + R.wave + ' NETTOYÉE', '+' + bonus + ' âmes · prochaine vague : ' + texteBreches() + ' (cibles blanches sur la carte)', 3);
    fx('sfx', 'clear');
    hooks.onWaveClear && hooks.onWaveClear(R.wave);
  } else if (R.wave >= MAX_WAVES && (R.surge || 0) >= RENFORTS_FIN) {
    // les derniers renforts ont le temps d'une vague pour sortir, puis les brèches se referment : ceux qui attendaient encore ne viendront pas
    // (1 500 zombies au plus à la fois : sans cela, des milliers en attente sortaient encore un quart d'heure plus tard)
    if (!R.finRenforts && (R.waveT <= 0 || allOut)) {
      R.finRenforts = true; R.normalTotal = R.spawned; R.waveT = 0;
      fx('banner', 'LES BRÈCHES SE REFERMENT', boss || R.bossesPending ? 'Plus personne n\'arrive : nettoyez la zone et abattez le Titan' : 'Plus personne n\'arrive : nettoyez la zone, la victoire est à vous', 4);
      fx('sfx', 'clear');
    }
  } else if (R.waveT <= 0 && R.wave >= MAX_WAVES) {
    // dernière vague pas nettoyée à temps : la horde redouble, deux fois au plus (RENFORTS_FIN)
    R.surge = (R.surge || 0) + 1;
    for (const z of R.zombies) z.dmg *= 1.5;   // toute la horde, pas seulement les nouveaux venus
    R.normalTotal += Math.round(waveTotal(MAX_WAVES, R.players.filter(p => !p.gone).length) * 0.5);
    R.waveT = waveTimer(MAX_WAVES);
    fx('banner', R.surge < RENFORTS_FIN ? 'LA HORDE REDOUBLE' : 'DERNIERS RENFORTS',
      'Les zombies frappent ' + Math.pow(1.5, R.surge).toFixed(1).replace('.', ',') + ' fois plus fort' + (R.surge < RENFORTS_FIN ? '' : ', mais ce sont les derniers'), 3);
  } else if (R.waveT <= 0 && R.wave < MAX_WAVES) {
    // trop lent : la marée suivante déferle par-dessus la précédente
    R.carry = Math.max(0, R.normalTotal - R.spawned);
    R.cleared = R.wave;
    hooks.onWaveClear && hooks.onWaveClear(R.wave);
    startWave(R.wave + 1);
    fx('banner', 'LA MARÉE MONTE — VAGUE ' + R.wave, 'La horde précédente n\'a pas été contenue', 3);
  }
}

function gainSouls(n, flat) {
  const mult = flat ? 1 : 1 + Math.min(1, R.combo / 300);
  for (const p of R.players) {
    if (p.gone) continue;
    const v = n * p.st.soulMult * mult;
    p.souls += v;
    // le héros IA n'alimente pas la sauvegarde, sauf quand le joueur est l'Invocateur (il gagne comme le héros qu'il suit)
    if (p.local || (R.role === 'inv' && p.id === R.me)) hooks.onSouls && hooks.onSouls(v);
  }
}

function gainXp(n) {
  R.xp += n;
  while (R.xp >= xpNeed(R.level)) {
    R.xp -= xpNeed(R.level);
    R.level++;
    R.dmgMult = levelDmg(R.level);
    for (const p of R.players) {
      if (p.gone) continue;
      const old = p.maxHp;
      p.maxHp = p.st.maxHp * levelHp(R.level);
      if (p.down) continue;
      p.hp = Math.min(p.maxHp, p.hp + (p.maxHp - old) + p.maxHp * 0.12);
      near(p.x, p.y, 260, z => {
        const dx = z.x - p.x, dy = z.y - p.y, d = Math.hypot(dx, dy) || 1;
        if (d > 260) return;
        z.kbx += dx / d * 720 / z.d.mass; z.kby += dy / d * 720 / z.d.mass;
        if (!z.d.boss) z.stun = Math.max(z.stun, 0.7);
      });
    }
    fx('levelup', R.level);
  }
}

/* ---------------- Joueurs ---------------- */
function aimTarget(p) {
  if (p.aimTgt && !p.aimTgt.dead && R.t - p.aimTgtT < 0.12) return p.aimTgt;
  const maxR = 520, c = [];
  near(p.x, p.y, maxR, z => {
    if (z.air === 1 || z.air === 2) return;   // tenu ou lancé par le Médium : plus une cible
    const d = dist2(z.x, z.y, p.x, p.y);
    if (d < maxR * maxR) { z._d = d; c.push(z); }
  });
  c.sort((a, b) => a._d - b._d);
  let best = null;
  for (let i = 0; i < c.length && i < 14; i++) if (World.los(p.x, p.y, c[i].x, c[i].y)) { best = c[i]; break; }
  // On garde la cible précédente tant qu'elle reste presque aussi proche : moins de volte-face incessantes.
  const prev = p.aimTgt;
  if (best && prev && prev !== best && !prev.dead && (R.auth || R.zmap.get(prev.id) === prev)) {
    const dp = dist2(prev.x, prev.y, p.x, p.y);
    if (dp < maxR * maxR && dp < best._d * 1.6 && World.los(p.x, p.y, prev.x, prev.y)) best = prev;
  }
  p.aimTgt = best; p.aimTgtT = R.t;
  return best;
}

// Lit clavier / souris / tactile pour le joueur local.
function readLocalInput(p) {
  const inp = p.input;
  const m = menuOpen ? { mx: 0, my: 0 } : moveInput();
  inp.mx = m.mx; inp.my = m.my;
  let manualAim = false, attackHeld = false, target = null;
  if (sticks.aim) {
    const dx = sticks.aim.x - sticks.aim.ox, dy = sticks.aim.y - sticks.aim.oy;
    if (Math.hypot(dx, dy) > 12) { p.angle = Math.atan2(dy, dx); manualAim = true; }
    attackHeld = true;
  } else if (!touchMode && !settings.autoAim && mouse.inside) {
    const wx = (mouse.x - VW / 2) / zoom + R.cam.x, wy = (mouse.y - VH / 2) / zoom + R.cam.y;
    p.angle = Math.atan2(wy - p.y, wx - p.x);
    p.aimX = wx; p.aimY = wy;
    manualAim = true;
  }
  if (!manualAim) {
    target = aimTarget(p);
    if (target) {
      p.angle = Math.atan2(target.y - p.y, target.x - p.x);
      p.aimX = target.x; p.aimY = target.y;
    } else {
      if (m.mx || m.my) p.angle = Math.atan2(m.my, m.mx);
      p.aimX = p.x + Math.cos(p.angle) * 300; p.aimY = p.y + Math.sin(p.angle) * 300;
    }
  } else if (sticks.aim) {
    p.aimX = p.x + Math.cos(p.angle) * 300; p.aimY = p.y + Math.sin(p.angle) * 300;
  }
  if (mouse.left && !touchMode) attackHeld = true;
  if (held.attack) attackHeld = true;
  if ((touchMode || settings.autoAttack) && !sticks.aim) {
    const t = target || aimTarget(p);
    if (t) {
      const d = Math.hypot(t.x - p.x, t.y - p.y);
      if (p.cls === 'samurai' ? d - t.r < p.st.swordRange * 1.05 : d < (p.st.weapons[p.weapon].range || 600) + 40) attackHeld = true;
    }
  }
  inp.attack = attackHeld && !menuOpen && !p.down;
  // Grenade en visée automatique : lancée sur le plus gros paquet de zombies à portée.
  if (pressed.secondary && !manualAim && !menuOpen && p.cls === 'soldier' && p.st.grenades && p.grenades > 0) {
    const spot = grenadeSpot(p, p.st.grenades.radius);
    if (spot) {
      p.nadeAim = { x: spot.x, y: spot.y, t: R.t };
      p.aimX = spot.x; p.aimY = spot.y;
      p.angle = Math.atan2(spot.y - p.y, spot.x - p.x);
    }
  }
  // Médium en visée automatique : saisir, lancer et creuser le puits au meilleur endroit.
  if (p.cls === 'medium' && !manualAim && !menuOpen) for (const k of ['secondary', 'special']) if (pressed[k]) {
    const spot = Medium.viser(p, k);
    if (spot) p.nadeAim = { x: spot.x, y: spot.y, t: R.t };
  }
  for (const k of ACTIONS) if (pressed[k]) { if (!menuOpen) inp.pressed[k] = true; pressed[k] = false; }
}

function useEnergy(p, cost) {
  if (R.furyT > 0) return true;
  if (p.energy < cost) { fx('psfx', p.id, 'empty'); return false; }
  p.energy -= cost;
  return true;
}

// Bond du Rōnin / roulade du Soldat. Lancé par le propriétaire du personnage et validé par l'hôte.
function tryDash(p) {
  const st = p.st, inp = p.input;
  if (p.dash || p.down) return false;
  let dur, dist, cut = 0, stun = 0, roll = false;
  if (p.cls === 'samurai') {
    if (!st.dash || !useEnergy(p, st.dash.cost)) return false;
    dur = 0.16; dist = st.dash.dist; cut = st.dash.cut; stun = st.dash.stun;
  } else {
    if (!st.roll || p.rollCd > 0) return false;
    p.rollCd = st.roll.cd;
    dur = st.roll.dur || 0.26; dist = st.roll.dist; roll = true;   // (dur : la lévitation du Médium dure plus longtemps)
  }
  let dx = inp.mx, dy = inp.my;
  if (!dx && !dy) { dx = Math.cos(p.angle); dy = Math.sin(p.angle); }
  const l = Math.hypot(dx, dy); dx /= l; dy /= l;
  p.dash = { t: dur, vx: dx * dist / dur, vy: dy * dist / dur, cut, stun, roll, hit: new Set() };
  p.invuln = Math.max(p.invuln, dur + 0.08);
  fx('dash', p.id, p.x, p.y);
  return true;
}

function playerSpeed(p) {
  const st = p.st;
  let speed = st.speed * (R.furyT > 0 ? 1.15 : 1);
  if (p.cls === 'samurai' && p.ultT > 0) speed *= 1.08;
  if (p.cls === 'soldier') {
    if (p.adrenT > 0) speed *= st.adren.speedMult || 1.3;
    if (p.weapon === 'minigun' && (p.input.attack || p.fireT > 0)) speed *= st.weapons.minigun.slow;
  }
  return speed;
}

// Déplacement du personnage par la machine qui le contrôle.
function moveLocal(p, dt) {
  const inp = p.input;
  if (p.down) { p.moving = false; return; }
  p.moving = inp.mx !== 0 || inp.my !== 0;
  const speed = playerSpeed(p);
  if (p.dash) { p.x += p.dash.vx * dt; p.y += p.dash.vy * dt; }
  else { p.x += inp.mx * speed * dt; p.y += inp.my * speed * dt; }
  if (p.moving) p.walkPhase += dt * speed / 22;
  World.collide(p, p.r);
  Cartes.collideBarriers(p, p.r, true);
}

function tickVisual(p, dt) {
  p.hurtT = Math.max(0, p.hurtT - dt);
  p.energyFlash = Math.max(0, p.energyFlash - dt);
  p.swingT = Math.max(0, p.swingT - dt);
  p.muzzle = Math.max(0, p.muzzle - dt);
  p.recoil = Math.max(0, p.recoil - dt * 8);
}

function updatePlayer(p, dt) {
  if (p.gone) return;
  const st = p.st, inp = p.input;
  if (!p.sim) {
    p.inputAge = (p.inputAge || 0) + dt;
    // Une dernière touche « tirer » perdue ne doit pas tirer indéfiniment.
    if (p.inputAge > 0.25) { inp.attack = false; inp.mx = inp.my = 0; p.moving = false; }
  }
  tickVisual(p, dt);
  p.invuln = Math.max(0, p.invuln - dt);
  if (p.down) {
    // un coéquipier debout à proximité relève le joueur à terre
    const helper = R.players.find(q => q !== p && !q.down && !q.gone && dist2(q.x, q.y, p.x, p.y) < 80 * 80);
    const vitesse = (helper ? 1 : 0) + Major.releve(p) + Medium.releve(p);   // un soigneur du Major relève aussi, seul ou avec le coéquipier
    p.reviveT = vitesse ? p.reviveT + dt * vitesse : Math.max(0, p.reviveT - dt * 0.5);
    if (p.reviveT >= 3) {
      p.down = false; p.reviveT = 0; p.hp = p.maxHp * 0.45; p.invuln = 2.5;
      near(p.x, p.y, 200, z => {
        const dx = z.x - p.x, dy = z.y - p.y, d = Math.hypot(dx, dy) || 1;
        z.kbx += dx / d * 600 / z.d.mass; z.kby += dy / d * 600 / z.d.mass; z.stun = Math.max(z.stun, 1);
      });
      fx('revive', p.id);
    }
    inp.pressed = {};
    return;
  }
  if (inp.pressed.mobility) tryDash(p);
  if (p.sim) moveLocal(p, dt);
  else if (p.moving) p.walkPhase += dt * st.speed / 22;
  if (p.dash) {
    p.dash.t -= dt;
    if (p.dash.cut) dashCut(p);
    if (p.dash.t <= 0) p.dash = null;
  }
  if (st.regen && p.hp < p.maxHp) p.hp = Math.min(p.maxHp, p.hp + st.regen * dt);
  if (p.cls === 'samurai') updateSamurai(p, st, dt, inp);
  else if (p.cls === 'major') Major.updateHeros(p, st, dt, inp);
  else if (p.cls === 'medium') Medium.updateHeros(p, st, dt, inp);
  else updateSoldier(p, st, dt, inp);
  inp.pressed = {};
}

/* ----- Rōnin ----- */
function updateSamurai(p, st, dt, inp) {
  p.energy = Math.min(st.energyMax, p.energy + st.energyRegen * dt);
  p.atkT -= dt;
  if (inp.attack && p.atkT <= 0 && !p.dash && p.ultT <= 0) swing(p, st);

  p.pushCd = Math.max(0, p.pushCd - dt);
  if (inp.pressed.secondary && p.pushCd <= 0) push(p, st);
  p.stasisCd = Math.max(0, p.stasisCd - dt);
  if (inp.pressed.special && st.stasis && p.stasisT <= 0) {
    if (p.stasisCd > 0) fx('psfx', p.id, 'empty');
    else if (useEnergy(p, st.stasis.cost)) { p.stasisT = st.stasis.dur; p.stasisMax = st.stasis.dur; fx('stasis', p.id); }
  }
  p.ultCd = Math.max(0, p.ultCd - dt);
  if (inp.pressed.ultimate && st.ult && p.ultT <= 0) {
    if (p.ultCd > 0) fx('psfx', p.id, 'empty');
    else if (useEnergy(p, st.ult.cost)) { p.ultT = st.ult.dur; p.ultMax = st.ult.dur; p.ultTick = 0; fx('ult', p.id); }
  }

  if (p.stasisT > 0) {
    p.stasisT -= dt;
    if (p.stasisT <= 0) p.stasisCd = st.stasis.cd;
    if (st.stasis.drain) {
      let caught = 0;
      const rad = st.stasis.radius;
      near(p.x, p.y, rad + 40, z => { if (dist2(z.x, z.y, p.x, p.y) < (rad + z.r * 0.5) * (rad + z.r * 0.5)) caught++; });
      p.energy = Math.min(st.energyMax, p.energy + st.stasis.drain * Math.min(30, caught) * dt);
    }
  }

  // Tempête de lames
  if (p.ultT > 0) {
    p.ultT -= dt;
    if (p.ultT <= 0) p.ultCd = st.ult.cd || 8;
    const rad = st.ult.radius;
    p.ultTick -= dt;
    if (p.ultTick <= 0) {
      p.ultTick = 0.10;
      near(p.x, p.y, rad + 34, z => {
        const dx = z.x - p.x, dy = z.y - p.y, d = Math.hypot(dx, dy) || 1;
        if (d < rad + z.r && World.los(p.x, p.y, z.x, z.y)) {
          const nx = dx / d, ny = dy / d;
          const kb = (st.ult.kb * (1.15 - 0.35 * Math.min(1, d / rad))) / z.d.mass;
          const cur = Math.hypot(z.kbx, z.kby);
          z.kbx = nx * Math.max(cur, kb);
          z.kby = ny * Math.max(cur, kb);
          if (!z.d.boss) z.stun = Math.max(z.stun, 0.14);
          hitZombie(z, st.swordDmg * st.ult.mult, { canCrit: true, melee: true, silent: true, p });
        }
      });
      if (p.local && Math.random() < 0.45) Sfx.whirl();
    }
  }
}

function swing(p, st) {
  if (!useEnergy(p, st.swordCost)) { p.atkT = 0.16; return; }
  p.attackCount++;
  const whirl = st.whirlEvery && p.attackCount % st.whirlEvery === 0;
  const arc = whirl ? TAU : st.swordArc;
  const range = st.swordRange * (whirl ? 1.12 : 1);
  const mult = whirl ? (st.whirlMult || 1.25) : 1;
  p.atkT = st.swordCd;
  let hits = 0;
  near(p.x, p.y, range + 50, z => {
    const dx = z.x - p.x, dy = z.y - p.y, d = Math.hypot(dx, dy);
    if (d - z.r > range) return;
    if (!whirl && Math.abs(angDiff(Math.atan2(dy, dx), p.angle)) > arc / 2 + Math.atan2(z.r, Math.max(d, 1))) return;
    if (!World.los(p.x, p.y, z.x, z.y)) return;
    const kb = (whirl ? 180 : 115) / z.d.mass;
    hitZombie(z, st.swordDmg * mult, { kx: dx / (d || 1) * kb, ky: dy / (d || 1) * kb, canCrit: true, melee: true, p });
    hits++;
  });
  if (hits && st.leech) healPlayer(p, st.leech * Math.min(hits, st.leechCap || 4), false);
  fx('swing', p.id, p.angle, arc, whirl ? 1 : 0, whirl ? 0.24 : 0.16);
  // Renvoi des crachats
  if (st.deflect) {
    for (const b of R.eproj) {
      if (b.friendly) continue;
      const dx = b.x - p.x, dy = b.y - p.y, d = Math.hypot(dx, dy);
      if (d > range + 20) continue;
      if (!whirl && Math.abs(angDiff(Math.atan2(dy, dx), p.angle)) > arc / 2 + 0.3) continue;
      const sp = Math.hypot(b.vx, b.vy) * 1.9;
      let ra = p.angle;
      if (st.deflect >= 3) {
        const tgt = aimTarget(p);
        if (tgt) ra = Math.atan2(tgt.y - b.y, tgt.x - b.x);
      }
      b.life = 0;
      fx('deflect', p.id, b.x, b.y, Math.cos(ra) * sp, Math.sin(ra) * sp, st.swordDmg * (st.deflect >= 3 ? 7 : 2 + 1.5 * (st.deflect - 1)));
    }
  }
  if (st.airWave && !whirl) {
    const dx = Math.cos(p.angle), dy = Math.sin(p.angle);
    fx('wave', p.id, p.x + dx * 20, p.y + dy * 20, p.angle);
  }
}
FX.deflect = (pid, x, y, vx, vy, dmg) => {
  // le crachat d'origine disparaît près du sabre, un tir renvoyé prend sa place
  for (const b of R.eproj) if (!b.friendly && dist2(b.x, b.y, x, y) < 40 * 40) { b.life = 0; break; }
  R.eproj.push({ x, y, vx, vy, r: 7, dmg, life: 1.4, friendly: true, owner: pid });
  for (let i = 0; i < 5; i++) particle(x, y, rand(-80, 80), rand(-80, 80), 0.25, 2, '#bff');
};

function dashCut(p) {
  const st = p.st;
  near(p.x, p.y, 54, z => {
    if (p.dash.hit.has(z.id)) return;
    if (Math.hypot(z.x - p.x, z.y - p.y) < z.r + p.r + 16) {
      p.dash.hit.add(z.id);
      if (p.dash.stun) z.stun = Math.max(z.stun, p.dash.stun * (z.d.boss ? 0.4 : 1));
      hitZombie(z, st.swordDmg * p.dash.cut, { canCrit: true, melee: true, p });
    }
  });
}

function push(p, st) {
  const P = st.push;
  if (!useEnergy(p, P.cost)) return;
  p.pushCd = P.cd;
  const full = P.arc >= TAU - 0.01;
  near(p.x, p.y, P.range + 40, z => {
    const dx = z.x - p.x, dy = z.y - p.y, d = Math.hypot(dx, dy) || 1;
    if (d - z.r > P.range) return;
    if (!full && Math.abs(angDiff(Math.atan2(dy, dx), p.angle)) > P.arc / 2 + 0.15) return;
    if (!World.los(p.x, p.y, z.x, z.y)) return;
    const f = P.force * (1 - 0.45 * d / P.range) / z.d.mass;
    z.kbx += dx / d * f; z.kby += dy / d * f;
    if (P.stun) z.stun = Math.max(z.stun, P.stun * (z.d.boss ? (P.stunBoss ? 0.6 : 0.3) : 1));
    hitZombie(z, P.dmg, { canCrit: false, p });
  });
  for (const b of R.eproj) {
    if (b.friendly) continue;
    const dx = b.x - p.x, dy = b.y - p.y, d = Math.hypot(dx, dy);
    if (d < P.range && (full || Math.abs(angDiff(Math.atan2(dy, dx), p.angle)) < P.arc / 2 + 0.2)) { b.life = 0; fx('eprojKill', b.x, b.y); }
  }
  fx('push', p.x, p.y, p.angle, P.arc, P.range);
}
FX.eprojKill = (x, y) => {
  if (!R.auth) for (const b of R.eproj) if (!b.friendly && dist2(b.x, b.y, x, y) < 50 * 50) { b.life = 0; break; }
  for (let i = 0; i < 4; i++) particle(x, y, rand(-90, 90), rand(-90, 90), 0.22, 2, '#c8f4ff');
};

/* ----- Soldat ----- */
function bestWeapon(p) {
  for (let i = WEAPON_ORDER.length - 1; i >= 1; i--) {
    const k = WEAPON_ORDER[i];
    if (p.st.weapons[k].unlocked && p.ammo[k] > 0) return k;
  }
  return 'pistol';
}
function availableWeapons(p) { return WEAPON_ORDER.filter(k => p.st.weapons[k].unlocked); }
function cycleWeapon(p, dir) {
  const list = availableWeapons(p).filter(k => p.ammo[k] > 0);
  if (list.length < 2) return;
  let i = list.indexOf(p.weapon);
  i = (i + dir + list.length) % list.length;
  p.weapon = list[i];
  fx('psfx', p.id, 'click');
}

function updateSoldier(p, st, dt, inp) {
  p.fireT -= dt;
  p.rollCd = Math.max(0, p.rollCd - dt);
  p.adrenCd = Math.max(0, p.adrenCd - dt);
  p.turretCd = Math.max(0, p.turretCd - dt);
  p.nadeCd = Math.max(0, p.nadeCd - dt);
  p.adrenT = Math.max(0, p.adrenT - dt);

  for (let i = 0; i < 6; i++) {
    if (inp.pressed['w' + i]) {
      const k = WEAPON_ORDER[i];
      if (st.weapons[k].unlocked && p.ammo[k] > 0) { p.weapon = k; fx('psfx', p.id, 'click'); }
    }
  }
  if (inp.pressed.swap) cycleWeapon(p, 1);
  if (inp.pressed.swapPrev) cycleWeapon(p, -1);

  if (inp.attack && p.fireT <= 0 && !p.dash) fire(p, st, st.weapons[p.weapon]);

  if (inp.pressed.secondary && st.grenades && p.nadeCd <= 0) {
    if (p.grenades > 0) throwGrenade(p, st); else fx('psfx', p.id, 'empty');
  }
  if (inp.pressed.special && st.adren && p.adrenCd <= 0) {
    p.adrenT = st.adren.dur; p.adrenCd = st.adren.cd; fx('psfx', p.id, 'heal');
  }
  if (inp.pressed.ultimate && st.turret && p.turretCd <= 0) {
    const t = { owner: p.id, x: p.x + Math.cos(p.angle) * 30, y: p.y + Math.sin(p.angle) * 30, t: st.turret.dur, max: st.turret.dur, fireT: 0, angle: p.angle, muzzle: 0 };
    World.collide(t, 16);
    // bulle-bouclier : sa vie suit la force des zombies de la vague (comme leurs coups), sans lien avec la durée de la tourelle
    const nv = Math.max(1, R.wave);
    t.shMax = t.sh = st.turret.bouclier * waveDmgScale(nv) * hardDmg(nv);
    t.shR = st.turret.bouclierR; t.shCoup = 0;
    R.turrets.push(t);
    for (const z of R.zombies) repousserBulles(z);
    p.turretCd = st.turret.cd; fx('psfx', p.id, 'crate');
  }
}

function fire(p, st, w) {
  const k = p.weapon;
  if (!w.infinite && p.ammo[k] <= 0) { p.weapon = bestWeapon(p); return; }
  const rate = w.rate * (p.adrenT > 0 ? (st.adren.rateMult || 1.5) : 1);
  p.fireT = 1 / rate;
  const dx = Math.cos(p.angle), dy = Math.sin(p.angle);
  let mx = p.x + dx * 26 + -dy * 6, my = p.y + dy * 26 + dx * 6;
  if (World.solidAt(mx, my)) { mx = p.x + dx * 8; my = p.y + dy * 8; }
  const tir = w.infinite || R.furyT > 0 ? (w.count || 1) : Math.min(w.count || 1, p.ammo[k]);
  if (k === 'flamer') {
    flameTick(p, w, tir);
    fx('flame', p.id, mx, my, p.angle, tir);
  } else if (k === 'launcher') {
    const d = Math.min(w.range, Math.max(80, Math.hypot(p.aimX - p.x, p.aimY - p.y)));
    const angles = [];
    for (let i = 0; i < tir; i++) angles.push(Math.round((p.angle + (i - (tir - 1) / 2) * 0.12) * 1000) / 1000);
    fx('shell', p.id, mx, my, tir > 1 ? angles : angles[0], d / w.speed);
  } else {
    const n = k === 'shotgun' ? w.pellets * tir : tir;
    const arr = [];
    for (let i = 0; i < n; i++) {
      let a = p.angle;
      if (k === 'shotgun') a += (i / (n - 1) - 0.5) * w.spread + rand(-0.04, 0.04);
      else if (n > 1) a += (i - (n - 1) / 2) * 0.12 + rand(-w.spread, w.spread) * 0.5;
      else a += rand(-w.spread, w.spread);
      arr.push(Math.round(a * 1000) / 1000, Math.round(w.speed * (k === 'shotgun' ? rand(0.85, 1.1) : 1)));
    }
    fx('shot', p.id, k, mx, my, arr);
  }
  if (!w.infinite && R.furyT <= 0) {
    p.ammo[k] -= tir;
    if (p.ammo[k] <= 0) { p.ammo[k] = 0; p.weapon = bestWeapon(p); fx('psfx', p.id, 'empty'); }
  }
}

function flameTick(p, w, tir = 1) {
  const range = w.range;
  near(p.x, p.y, range + 40, z => {
    const dx = z.x - p.x, dy = z.y - p.y, d = Math.hypot(dx, dy);
    if (d - z.r > range) return;
    const zAng = Math.atan2(dy, dx);
    const tol = w.arc / 2 + Math.atan2(z.r, Math.max(d, 1));
    let hits = 0;
    for (let i = 0; i < tir; i++) {
      if (Math.abs(angDiff(zAng, p.angle + (i - (tir - 1) / 2) * 0.12)) <= tol) hits++;
    }
    if (!hits || !World.los(p.x, p.y, z.x, z.y)) return;
    hitZombie(z, w.dmg * hits, { canCrit: false, silent: true, p });
    z.burn = 2.5; z.burnDps = Math.max(z.burnDps, w.burn * hits * R.dmgMult); z.burnBy = p;
  });
}

// Visée automatique : point (à portée de lancer) qui touche le plus de zombies dans le rayon de la grenade.
const NADE_RANGE = 420;
function grenadeSpot(p, radius) {
  const c = [], minD = 70;
  near(p.x, p.y, NADE_RANGE + radius * 0.5, z => {
    if (z.air === 1) return;
    const d = dist2(z.x, z.y, p.x, p.y);
    if (d < NADE_RANGE * NADE_RANGE && d > minD * minD) c.push(z);
  });
  if (!c.length) return null;
  const step = Math.max(1, Math.ceil(c.length / 90)), rr = radius * 0.8, r2 = rr * rr;
  let best = null, bestS = 0;
  for (let i = 0; i < c.length; i += step) {
    const a = c[i];
    let s = 0, sx = 0, sy = 0;
    near(a.x, a.y, rr, z => {
      if (dist2(z.x, z.y, a.x, a.y) > r2) return;
      const w = z.d && z.d.boss ? 6 : z.d && z.d.mass >= 4 ? 3 : 1;
      s += w; sx += z.x * w; sy += z.y * w;
    });
    // à nombre égal, on préfère le groupe le plus proche
    const score = s - Math.sqrt(dist2(a.x, a.y, p.x, p.y)) / NADE_RANGE * 0.5;
    if (s > 0 && score > bestS) { bestS = score; best = { x: sx / s, y: sy / s }; }
  }
  return best;
}

function throwGrenade(p, st) {
  p.grenades--;
  p.nadeCd = 0.35;
  if (p.nadeAim && R.t - p.nadeAim.t < 0.6) { p.aimX = p.nadeAim.x; p.aimY = p.nadeAim.y; }
  p.nadeAim = null;
  let dx = p.aimX - p.x, dy = p.aimY - p.y, d = Math.hypot(dx, dy);
  const maxD = NADE_RANGE;
  if (d > maxD) { dx *= maxD / d; dy *= maxD / d; d = maxD; }
  if (d < 60) { dx = Math.cos(p.angle) * 60; dy = Math.sin(p.angle) * 60; }
  // les grenades passent par-dessus les murs mais ne restent pas dedans
  const land = { x: p.x + dx, y: p.y + dy };
  World.collide(land, 8, true);
  fx('nade', p.id, p.x, p.y, land.x, land.y, 0.55, 0.45, st.grenades.dmg, st.grenades.radius, st.grenades.frag, 0);
}

/* ---------------- Dégâts ---------------- */
function hitZombie(z, dmg, o) {
  if (!R.auth || z.dead) return;
  const p = o.p || null, st = p ? p.st : null;
  let crit = false;
  if (!o.raw) dmg *= R.dmgMult * (R.furyT > 0 ? 2 : 1);
  if (o.canCrit && st && Math.random() < st.crit) { dmg *= st.critMult; crit = true; }
  if (z.vuln) dmg *= 1 + z.vuln;
  z.hp -= dmg;
  z.flash = 0.08;
  if (o.kx) { z.kbx += o.kx; z.kby += o.ky; }
  if (audible(z.x, z.y)) {
    if (!o.silent) {
      for (let i = 0; i < (crit ? 4 : 2); i++) particle(z.x, z.y, rand(-90, 90), rand(-90, 90), 0.35, rand(2, 3.5), '#6a0f12', 'blood');
      if (o.melee) Sfx.hit();
    }
    if (settings.dmgNumbers && (!o.silent || Math.random() < 0.12)) addText(z.x + rand(-8, 8), z.y - z.r, Math.round(dmg).toString(), crit ? '#ffd23a' : '#ffffff', crit ? 1.25 : 1);
  }
  if (st) {
    const execThresh = z.d.boss ? (st.executeBoss || 0) : (st.execute || 0);
    if (execThresh && z.hp > 0 && z.hp < z.maxHp * execThresh) z.hp = 0;
  }
  if (z.hp <= 0) killZombie(z, p);
}

const COMBO_STEPS = [25, 50, 100, 200, 400, 800, 1600, 3200];
function killZombie(z, p) {
  if (z.dead) return;
  z.dead = true;
  R.kills++;
  R.killedWave++;
  if (p) p.kills++;
  R.combo++; R.comboT = 3.5;
  if (R.combo > R.comboBest) R.comboBest = R.combo;
  if (COMBO_STEPS.includes(R.combo)) fx('combo', R.combo);
  const souls = z.d.souls;
  gainXp(z.d.xp);
  if (R.orbs.length > 320) gainSouls(souls);
  else dropOrb('soul', z.x, z.y, souls);
  const ref = p || R.players[0];
  if (Math.random() < ref.st.healChance || z.d.boss) dropOrb('heal', z.x, z.y, z.d.boss ? 60 : ref.st.healAmt);
  const sol = R.players.find(q => q.cls === 'soldier' && !q.gone);
  if (sol) {
    if (sol.st.scavenge && Math.random() < sol.st.scavenge && availableWeapons(sol).length > 1) dropOrb('ammo', z.x, z.y, 0.25);
    if (z.d.boss) for (let i = 0; i < 2; i++) spawnCrate(z.x + rand(-40, 40), z.y + rand(-40, 40), true);
  }
  if (p && p.st.energyOnKill) p.energy = Math.min(p.st.energyMax, p.energy + p.st.energyOnKill);
  bloodBurst(z, true);
  if (z.d.explode && !z.desamorce) fx('bomb', z.x, z.y, 0.55, z.d.explode.r, z.d.explode.dmg * waveDmgScale(R.wave));
  if (z.d.boss) {
    fx('shake', 14); fx('banner', BOSSES[z.variant].titre, '+' + Math.round(souls) + ' âmes', 2.5);
    // la Mère libère sa dernière couvée en mourant
    if (z.variant === 1) for (let j = 0; j < 16; j++) { const q = spawnZombie('crawler', z.x + rand(-60, 60), z.y + rand(-60, 60)); World.collide(q, q.r); }
  }
}

function hurtPlayer(p, dmg, srcX, srcY) {
  if (!R.auth || R.over || p.down || p.gone || p.invuln > 0) return;
  // à l'abri d'une bulle-bouclier : un coup venu de dehors frappe la bulle
  if (srcX !== undefined && R.turrets.length) {
    const tb = bulleDe(p.x, p.y);
    if (tb && dist2(srcX, srcY, tb.x, tb.y) >= tb.shR * tb.shR) { blesserBulle(tb, dmg); return; }
  }
  const st = p.st;
  if (st.dodge && Math.random() < st.dodge) { fx('text', p.x, p.y - 26, 'ESQUIVE', '#9fe8ff', 1, 0.8); p.invuln = 0.15; return; }
  dmg *= st.dmgTaken;
  if (p.ultT > 0 && st.ult) dmg *= st.ult.dmgTakenMult || 0.4;
  if (R.allies.length) dmg *= Major.couvert(p);          // à couvert d'un gardien
  dmg *= Medium.bouclier(p);                              // derrière les zombies que le Médium tient en l'air
  if (p.ecran > 0) {                                      // écran de protection du Major
    const pris = Math.min(p.ecran, dmg);
    p.ecran -= pris; dmg -= pris;
    if (p.ecran <= 0) { p.ecranT = 0; fx('bullecasse', Math.round(p.x), Math.round(p.y), 26); }
    if (dmg <= 0) return;
  }
  p.hp -= dmg;
  fx('hurt', p.id, Math.round(dmg));
  if (p.sim && srcX !== undefined) {
    const dx = p.x - srcX, dy = p.y - srcY, d = Math.hypot(dx, dy) || 1;
    p.x += dx / d * 4; p.y += dy / d * 4;
  }
  if (p.hp > 0) return;
  if (R.allies.length && Major.ange(p)) return;
  if (st.second && !p.secondUsed) {
    p.secondUsed = true;
    p.hp = p.maxHp;
    p.invuln = 2.4;
    near(p.x, p.y, 350, z => {
      const dx = z.x - p.x, dy = z.y - p.y, d = Math.hypot(dx, dy) || 1;
      z.kbx += dx / d * 1050 / z.d.mass; z.kby += dy / d * 1050 / z.d.mass; z.stun = Math.max(z.stun, 1.5);
    });
    fx('second', p.id);
    return;
  }
  p.hp = 0;
  if (R.players.some(q => q !== p && !q.down && !q.gone)) {
    p.down = true; p.reviveT = 0; p.dash = null;
    fx('down', p.id);
  } else gameOver();
}

function healPlayer(p, v, show = true) {
  const before = p.hp;
  p.hp = Math.min(p.maxHp, p.hp + v);
  if (show && p.hp > before) fx('text', p.x, p.y - 28, '+' + Math.round(p.hp - before) + ' PV', '#7dff8a', 1, 0.8);
}

function explode(x, y, radius, dmg, friendly, scale, owner) {
  if (!R.auth) return;
  near(x, y, radius + 30, z => {
    const dx = z.x - x, dy = z.y - y, d = Math.hypot(dx, dy) || 1;
    if (d - z.r > radius || !World.los(x, y, z.x, z.y)) return;
    const f = 1 - 0.5 * Math.min(1, d / radius);
    hitZombie(z, dmg * f * (friendly ? 1 : 1.5), { kx: dx / d * 380 * f / z.d.mass, ky: dy / d * 380 * f / z.d.mass, canCrit: friendly, p: owner, raw: !friendly });
  });
  if (!friendly && R.walls.length) {
    const vus = new Set();
    for (const w of R.walls) for (const t of w.tiles) {
      if (vus.has(w)) break;
      const tx = (t % GW + 0.5) * TILE, ty = ((t / GW | 0) + 0.5) * TILE;
      if (Math.hypot(tx - x, ty - y) < radius + TILE / 2) { vus.add(w); Cartes.blesserMur(w, dmg * 2); }
    }
  }
  if (!friendly && R.turrets.length) {
    // une explosion ennemie abîme les bulles qu'elle touche ; les héros abrités dedans ne sont pas touchés (voir hurtPlayer)
    for (const t of R.turrets) if (t.sh > 0 && Math.hypot(t.x - x, t.y - y) < radius + t.shR && dist2(x, y, t.x, t.y) >= t.shR * t.shR) blesserBulle(t, dmg);
  }
  if (!friendly) {
    for (const p of R.players) {
      const d = Math.hypot(p.x - x, p.y - y);
      if (d >= radius + p.r || !World.los(x, y, p.x, p.y)) continue;
      const tb = R.turrets.length ? bulleDe(p.x, p.y) : null;
      if (tb && dist2(x, y, tb.x, tb.y) >= tb.shR * tb.shR) continue;   // la bulle a déjà pris le coup
      hurtPlayer(p, dmg * (1 - 0.4 * d / radius), x, y);
    }
  }
  fx('boom', Math.round(x), Math.round(y), Math.round(radius), friendly ? 1 : 0, scale || 1);
}

/* ---------------- Zombies ---------------- */
function updateZombies(dt) {
  const zs = R.zombies;
  const ps = alivePlayers();
  for (let i = 0; i < zs.length; i++) { const z = zs[i]; z.slowF = 1; z.inStasis = false; z.vuln = 0; }
  gridBuild();
  for (const p of R.players) {
    if (p.cls !== 'samurai' || p.stasisT <= 0 || p.gone) continue;
    const S = p.st.stasis, rad = S.radius, fullStop = S.slow >= 1;
    near(p.x, p.y, rad + 40, z => {
      if (dist2(z.x, z.y, p.x, p.y) < (rad + z.r * 0.5) * (rad + z.r * 0.5)) {
        z.slowF = Math.min(z.slowF, 1 - S.slow * (z.d.boss ? (fullStop ? 0.85 : 0.6) : 1));
        z.inStasis = true; z.vuln = S.vuln;
      }
    });
  }
  Cartes.barbeles();
  if (R.fumees.length) Major.ralentir();
  if (R.puits.length) Medium.attirer(dt);
  Medium.enLAir(dt);
  const p0 = ps[0], p1 = ps[1];
  const dist = World.dist, nextT = World.nextT;
  const decay = Math.exp(-5 * dt);

  for (let i = 0; i < zs.length; i++) {
    const z = zs[i];
    if (z.dead) continue;
    const sf = z.slowF, zdt = dt * sf;
    if (z.flash > 0) z.flash -= dt;
    if (z.spawnFade < 1) z.spawnFade = Math.min(1, z.spawnFade + dt * 2);
    if (z.burn > 0) {
      z.burn -= dt;
      z.hp -= z.burnDps * dt;
      if (Math.random() < 0.2 && audible(z.x, z.y)) particle(z.x + rand(-z.r, z.r) * 0.5, z.y + rand(-z.r, z.r) * 0.5, rand(-20, 20), rand(-40, -10), 0.4, rand(3, 6), null, 'fire');
      if (z.hp <= 0) { killZombie(z, z.burnBy); continue; }
      if (z.burn <= 0) z.burnDps = 0;
    }
    if (z.air) continue;   // en l'air : c'est medium.js qui le déplace
    if (!p0) continue;
    // cible : le joueur debout le plus proche
    let p = p0, dx = p0.x - z.x, dy = p0.y - z.y, d2 = dx * dx + dy * dy;
    if (p1) {
      const ex = p1.x - z.x, ey = p1.y - z.y, e2 = ex * ex + ey * ey;
      if (e2 < d2) { p = p1; dx = ex; dy = ey; d2 = e2; }
    }
    let d = Math.sqrt(d2) || 1;
    let versSoldat = false;
    if (R.allies.length) {
      const al = Cartes.soldatAttirant(z);
      if (al) { const ad = Math.hypot(al.x - z.x, al.y - z.y) || 1; if (ad < d || al.tr === 3) { dx = al.x - z.x; dy = al.y - z.y; d = ad; versSoldat = true; } }
    }
    const nx = dx / d, ny = dy / d;
    if (sf > 0) z.wob += zdt * (z.speed / 12);
    if (z.d.boss && z.variant === 3) z.stun = 0;   // le Titan ne se laisse pas étourdir
    if (z.stun > 0) z.stun -= dt;
    let vx = 0, vy = 0;
    if (z.stun <= 0) {
      let sp = z.speed;
      // direction : le long du champ de flux, puis tout droit quand le joueur est à portée
      let gx = nx, gy = ny;
      const t = ((z.y / TILE) | 0) * GW + ((z.x / TILE) | 0);
      const fd = dist[t];
      // (d > 300 : le héros est à un autre niveau, on suit l'escalier même tout près)
      if (!versSoldat && (fd > 2 || d > 300) && fd !== 65535 && !(d < 140 && fd <= 4)) {
        const nt = nextT[t];
        const ax = (nt % GW + 0.5) * TILE + z.ox - z.x, ay = ((nt / GW | 0) + 0.5) * TILE + z.oy - z.y;
        const al = Math.hypot(ax, ay) || 1;
        gx = ax / al; gy = ay / al;
      }
      const R0 = z.d.ranged;
      if (R0 && d < R0.range + 40) {
        const see = World.los(z.x, z.y, p.x, p.y);
        if (see) {
          if (d < R0.keep) { sp = z.speed * 0.6; gx = -nx; gy = -ny; }
          else if (d < R0.range) sp = 0;
          z.spitT -= zdt;
          if (z.spitT <= 0) {
            z.spitT = R0.cd * rand(0.85, 1.15);
            fx('spit', Math.round(z.x + nx * z.r), Math.round(z.y + ny * z.r), Math.round(nx * R0.speed), Math.round(ny * R0.speed), Math.round(R0.dmg * waveDmgScale(R.wave)));
          }
        }
      }
      if (z.d.boss) {
        const k = z.variant, titan = k === 3, enrage = titan && z.hp < z.maxHp * 0.5;
        const rayon = titan ? 210 : k === 1 ? 120 : 150;
        if (titan) { z.stun = 0; if (enrage) sp *= 1.35; }
        // le Fléau garde ses distances et crache de l'acide par-dessus les murs
        if (k === 2) {
          const voit = d < 620 && World.los(z.x, z.y, p.x, p.y);
          if (voit && d < 260) { gx = -nx; gy = -ny; sp *= 0.8; } else if (voit && d < 560) sp = 0;
          z.acideT -= zdt;
          if (z.acideT <= 0 && d < 700) {
            z.acideT = 2.6;
            const tx = p.x + rand(-40, 40), ty = p.y + rand(-40, 40);
            fx('bomb', Math.round(tx), Math.round(ty), 1.1, 105, Math.round(z.dmg * 1.3));
            fx('spit', Math.round(z.x), Math.round(z.y), Math.round((tx - z.x) * 0.9), Math.round((ty - z.y) * 0.9), 0);
          }
        }
        // la Mère des Rampants pond des meutes
        if (k === 1) {
          z.ponteT -= zdt;
          if (z.ponteT <= 0) {
            z.ponteT = 6.5;
            const n2 = Math.min(8 + Math.floor(R.wave / 2), Math.max(0, ALIVE_CAP + 150 - R.zombies.length));
            for (let j = 0; j < n2; j++) { const q = spawnZombie('crawler', z.x + rand(-50, 50), z.y + rand(-50, 50)); World.collide(q, q.r); }
            if (n2) fx('text', Math.round(z.x), Math.round(z.y) - 50, 'PONTE !', '#ffb080', 1.4, 1.2);
          }
        }
        // le Titan rugit : des coureurs accourent
        if (titan) {
          z.rugitT -= zdt;
          if (z.rugitT <= 0) {
            z.rugitT = enrage ? 6 : 9;
            // brèches refermées : plus personne ne répond à son appel
            const seul = !!R.finRenforts, n2 = seul ? 0 : Math.min(10, Math.max(0, ALIVE_CAP + 150 - R.zombies.length));
            for (let j = 0; j < n2; j++) { const a2 = j / n2 * TAU; const q = spawnZombie('runner', z.x + Math.cos(a2) * 90, z.y + Math.sin(a2) * 90); World.collide(q, q.r); }
            fx('banner', 'LE TITAN RUGIT', enrage ? 'Il est enragé !' : seul ? 'Plus personne ne lui répond' : 'Des coureurs accourent', 1.6);
            fx('shake', 10);
          }
        }
        if (z.windup > 0) {
          z.windup -= zdt;
          sp = 0;
          if (z.windup <= 0) {
            fx('slam', Math.round(z.x), Math.round(z.y), rayon);
            for (const q of ps) if (Math.hypot(q.x - z.x, q.y - z.y) < rayon + q.r) hurtPlayer(q, z.dmg * (titan ? 1.2 : 0.8), z.x, z.y);
            for (const a2 of R.allies) if (Math.hypot(a2.x - z.x, a2.y - z.y) < rayon + a2.r) Cartes.blesserAllie(a2, z.dmg, z);
          }
        } else if (k !== 2) {
          z.slamT -= zdt;
          if (z.slamT <= 0 && d < rayon + 20) { z.slamT = titan ? (enrage ? 2 : 3) : 3.8; z.windup = titan ? 0.7 : 0.8; fx('slamwarn', Math.round(z.x), Math.round(z.y), rayon, z.windup); }
        }
      }
      vx = gx * sp; vy = gy * sp;
      // un mur posé barre la route : on le frappe (l'acier rend les coups)
      let occupe = false;
      if (R.walls.length) {
        const w = Cartes.murDevant(z, gx, gy);
        if (w) {
          occupe = true; vx = 0; vy = 0;
          z.atkT -= zdt;
          if (z.atkT <= 0) { z.atkT = z.d.atkCd; Cartes.blesserMur(w, z.dmg * (z.d.boss ? 4 : 2)); }
          if (w.dps) { hitZombie(z, w.dps * dt, { silent: true }); if (z.dead) continue; }
        }
      }
      // une bulle-bouclier barre la route (ou abrite sa cible) : on la frappe
      if (!occupe && R.turrets.length) {
        const tb = bulleDevant(z, gx, gy, p);
        if (tb) {
          occupe = true; vx = 0; vy = 0;
          z.atkT -= zdt;
          if (z.atkT <= 0) {
            z.atkT = z.d.atkCd;
            if (z.d.explode) { z.hp = 0; killZombie(z, null); continue; }
            blesserBulle(tb, z.dmg * (z.d.boss ? 2 : 1));
          }
        }
      }
      if (!occupe && R.allies.length && Cartes.zombieContreSoldat(z, zdt)) { occupe = true; vx = 0; vy = 0; }
      // contact → attaque
      if (occupe) { /* déjà occupé */ }
      else if (d < z.r + p.r + 5 && !versSoldat) {
        vx = 0; vy = 0;
        z.atkT -= zdt;
        if (z.atkT <= 0) {
          z.atkT = z.d.atkCd;
          if (z.d.explode) { z.hp = 0; killZombie(z, null); continue; }
          hurtPlayer(p, z.dmg, z.x, z.y);
        }
      } else if (z.atkT < z.d.atkCd * 0.4) z.atkT += dt * 0.5;
    }
    z.x += (vx * sf + z.kbx) * dt;
    z.y += (vy * sf + z.kby) * dt;
    z.kbx *= decay; z.kby *= decay;
    if (sf > 0.01 && z.stun <= 0) {
      const ta = Math.atan2(vy || ny, vx || nx);
      z.angle += angDiff(ta, z.angle) * Math.min(1, dt * 8 * sf);
    }
  }

  // séparation entre zombies : c'est elle qui fait enfler la horde dans les couloirs
  for (let i = 0; i < zs.length; i++) {
    const z = zs[i];
    if (z.dead || z.air) continue;
    const rr = z.r + 24;
    const x0 = clamp(((z.x - rr) / CELL) | 0, 0, GN - 1), x1 = clamp(((z.x + rr) / CELL) | 0, 0, GN - 1);
    const y0 = clamp(((z.y - rr) / CELL) | 0, 0, GNY - 1), y1 = clamp(((z.y + rr) / CELL) | 0, 0, GNY - 1);
    for (let cy = y0; cy <= y1; cy++) for (let cx = x0; cx <= x1; cx++) {
      const c = grid[cy * GN + cx];
      for (let j = 0; j < c.length; j++) {
        const o = c[j];
        if (o.id <= z.id || o.dead || o.air) continue;
        const dx = o.x - z.x, dy = o.y - z.y;
        const m = z.r + o.r;
        const d2 = dx * dx + dy * dy;
        if (d2 >= m * m) continue;
        const d = Math.sqrt(d2) || 0.01;
        const ov = (m - d) * 0.5;
        const nx = d > 0.01 ? dx / d : Math.random() - 0.5, ny = d > 0.01 ? dy / d : Math.random() - 0.5;
        const wz = o.d.mass / (z.d.mass + o.d.mass), wo = 1 - wz;
        const fz = z.slowF < 0.02 ? 0 : 1, fo = o.slowF < 0.02 ? 0 : 1;
        z.x -= nx * ov * wz * 1.6 * fz;
        z.y -= ny * ov * wz * 1.6 * fz;
        o.x += nx * ov * wo * 1.6 * fo;
        o.y += ny * ov * wo * 1.6 * fo;
        if (Math.abs(z.kbx) + Math.abs(z.kby) > 120) {
          o.kbx += z.kbx * 0.25; o.kby += z.kby * 0.25;
          z.kbx *= 0.85; z.kby *= 0.85;
        }
      }
    }
  }
  // murs et joueurs
  let anyDead = false;
  for (let i = 0; i < zs.length; i++) {
    const z = zs[i];
    if (z.dead) { anyDead = true; continue; }
    if (z.air) continue;
    if (R.turrets.length) repousserBulles(z);
    World.collide(z, z.r);
    if (R.walls.length) Cartes.collideBarriers(z, z.r, false);
    for (const a of R.allies) {
      if (a.tr === 3 && Major.arreter(a, z)) continue;   // le bouclier d'un gardien : un mur
      const dx = z.x - a.x, dy = z.y - a.y, m = z.r + a.r;
      if (Math.abs(dx) > m || Math.abs(dy) > m) continue;
      const d = Math.hypot(dx, dy), recul = a.plante ? 0 : a.tr === 3 ? 0.04 : 0.2;   // un gardien planté ne bouge pas
      if (d < m && d > 0.01) { const ov = m - d; z.x += dx / d * ov * (1 - recul); z.y += dy / d * ov * (1 - recul); a.x -= dx / d * ov * recul; a.y -= dy / d * ov * recul; }
    }
    for (let k = 0; k < ps.length; k++) {
      const p = ps[k];
      const dx = z.x - p.x, dy = z.y - p.y, m = z.r + p.r;
      if (Math.abs(dx) > m || Math.abs(dy) > m || p.dash) continue;
      const d = Math.hypot(dx, dy);
      if (d < m && d > 0.01) {
        const ov = m - d;
        z.x += dx / d * ov * 0.85; z.y += dy / d * ov * 0.85;
        if (p.sim) { p.x -= dx / d * ov * 0.15; p.y -= dy / d * ov * 0.15; }
      }
    }
  }
  if (anyDead) R.zombies = zs.filter(z => !z.dead);
}

// Carte de chaleur de la horde (mini-carte) et rappel des égarés.
function updateHeat() {
  const h = R.heat, N = MAZE_N;
  const cnt = new Uint16Array(h.length);
  let moved = 0;
  for (const z of R.zombies) {
    const tx = (z.x / TILE) | 0, ty = (z.y / TILE) | 0;
    const k = (ty / BANDE) | 0, cx = Math.min(N - 1, (tx / PITCH) | 0), cy = Math.min(HEAT_RANGS - 1, ((ty - k * BANDE) / PITCH) | 0);
    cnt[(k * HEAT_RANGS + cy) * N + cx]++;
    const fd = World.dist[ty * GW + tx];
    // 18/12/2026 : avec les brèches, un zombie loin des héros continue de marcher (on peut les distancer) ;
    // seul celui qui n'a plus de chemin (muré) est replacé, et toujours sur une brèche, jamais au hasard
    if (fd === 65535 && moved < 24 && !z.d.boss && !z.air && alivePlayers().length) {
      const s = brecheJoignable();
      if (s) { z.x = s.x + rand(-30, 30); z.y = s.y + rand(-30, 30); z.kbx = z.kby = 0; World.collide(z, z.r); moved++; }
    }
  }
  for (let i = 0; i < h.length; i++) h[i] = Math.min(255, cnt[i] * 6);
}

/* ---------------- Projectiles ---------------- */
function updateBullets(dt) {
  Medium.debris(dt);   // débris du Médium, chez l'hôte comme chez l'invité
  const bs = R.bullets;
  for (const b of bs) {
    b.px = b.x; b.py = b.y;
    b.x += b.vx * dt; b.y += b.vy * dt;
    b.life -= dt;
    const owner = R.players[b.owner];
    if (b.kind === 'shell' && b.life <= 0) { explode(b.x, b.y, b.radius, b.dmg, true, 1, owner); continue; }
    if (b.life <= 0) continue;
    if (World.solidAt(b.x, b.y)) {
      if (b.kind === 'shell') explode(b.px, b.py, b.radius, b.dmg, true, 1, owner);
      else if (audible(b.x, b.y)) for (let i = 0; i < 3; i++) particle(b.px, b.py, rand(-60, 60), rand(-60, 60), 0.2, 1.5, b.kind === 'wave' ? '#bfeaff' : '#ffd27a');
      b.life = 0; continue;
    }
    const sx = b.px, sy = b.py, ex = b.x, ey = b.y;
    const segx = ex - sx, segy = ey - sy, segL2 = segx * segx + segy * segy || 1;
    near((sx + ex) / 2, (sy + ey) / 2, Math.sqrt(segL2) / 2 + b.r + 40, z => {
      if (b.life <= 0 || b.hit.includes(z.id)) return;
      let t = ((z.x - sx) * segx + (z.y - sy) * segy) / segL2;
      t = clamp(t, 0, 1);
      const cx = sx + segx * t, cy = sy + segy * t;
      const rr = z.r + b.r;
      if (dist2(cx, cy, z.x, z.y) > rr * rr) return;
      if (b.kind === 'shell') { b.x = cx; b.y = cy; explode(cx, cy, b.radius, b.dmg, true, 1, owner); b.life = 0; return; }
      b.hit.push(z.id);
      const sp = Math.hypot(b.vx, b.vy) || 1;
      const kb = (b.kind === 'wave' ? 70 : 45) / z.d.mass;
      hitZombie(z, b.dmg, { kx: b.vx / sp * kb, ky: b.vy / sp * kb, canCrit: true, p: owner });
      if (b.pierce > 0) b.pierce--; else b.life = 0;
    });
  }
  R.bullets = bs.filter(b => b.life > 0);

  // crachats (et crachats renvoyés)
  const ps = alivePlayers();
  for (const b of R.eproj) {
    let f = 1;
    for (const p of R.players) {
      if (p.cls !== 'samurai' || p.gone) continue;
      if (!b.friendly && p.stasisT > 0 && dist2(b.x, b.y, p.x, p.y) < p.st.stasis.radius ** 2) f = Math.min(f, 1 - p.st.stasis.slow * 0.9);
      if (!b.friendly && p.ultT > 0 && dist2(b.x, b.y, p.x, p.y) < (p.st.ult.radius + 12) ** 2) {
        b.life = 0;
        for (let i = 0; i < 4; i++) particle(b.x, b.y, rand(-90, 90), rand(-90, 90), 0.22, 2, '#c8f4ff');
      }
    }
    b.x += b.vx * dt * f; b.y += b.vy * dt * f;
    b.life -= dt;
    if (b.life <= 0) continue;
    if (World.solidAt(b.x, b.y)) { b.life = 0; splat(b.x, b.y); continue; }
    // … ou sur le bouclier d'un gardien du Major (les jets du Fléau, sans dégâts propres, passent par-dessus)
    if (!b.friendly && b.dmg && R.allies.length && Major.parer(b)) { b.life = 0; for (let i = 0; i < 5; i++) particle(b.x, b.y, rand(-90, 90), rand(-90, 90), 0.22, 2, '#b9cfe6'); continue; }
    // un crachat qui entre dans une bulle-bouclier s'y écrase
    if (!b.friendly && R.turrets.length) {
      const tb = bulleDe(b.x, b.y);
      if (tb) { blesserBulle(tb, b.dmg); b.life = 0; for (let i = 0; i < 4; i++) particle(b.x, b.y, rand(-90, 90), rand(-90, 90), 0.22, 2, '#9fe8ff'); continue; }
    }
    if (b.friendly) {
      near(b.x, b.y, 40, z => {
        if (b.life <= 0) return;
        if (dist2(z.x, z.y, b.x, b.y) < (z.r + b.r) ** 2) { hitZombie(z, b.dmg, { canCrit: true, p: R.players[b.owner] }); b.life = 0; splat(b.x, b.y); }
      });
    } else {
      for (const p of ps) {
        if (b.life > 0 && dist2(p.x, p.y, b.x, b.y) < (p.r + b.r) ** 2) {
          hurtPlayer(p, b.dmg, b.x - b.vx, b.y - b.vy);
          b.life = 0; splat(b.x, b.y);
        }
      }
    }
    if (Math.random() < 0.3) particle(b.x, b.y, rand(-15, 15), rand(-15, 15), 0.3, 3, b.friendly ? 'rgba(150,230,255,0.7)' : 'rgba(150,230,60,0.7)');
  }
  R.eproj = R.eproj.filter(b => b.life > 0);

  // grenades lancées
  for (const g of R.grenades) {
    if (g.t < g.dur) {
      g.t += dt;
      const k = Math.min(1, g.t / g.dur);
      g.x = g.sx + (g.tx - g.sx) * k; g.y = g.sy + (g.ty - g.sy) * k;
      g.h = Math.sin(k * Math.PI) * 60;
    } else {
      g.fuse -= dt;
      if (g.fuse <= 0) {
        g.done = true;
        if (!R.auth) continue;
        explode(g.x, g.y, g.radius, g.dmg, true, g.mini ? 0.5 : 1.3, R.players[g.owner]);
        for (let i = 0; i < g.frag; i++) {
          const a = i / g.frag * TAU + rand(-0.3, 0.3), dd = rand(60, 120);
          const land = { x: g.x + Math.cos(a) * dd, y: g.y + Math.sin(a) * dd };
          World.collide(land, 6, true);
          fx('nade', g.owner, Math.round(g.x), Math.round(g.y), Math.round(land.x), Math.round(land.y), 0.3, 0.15 + i * 0.06, g.dmg * 0.4, g.radius * 0.55, 0, 1);
        }
      }
    }
  }
  R.grenades = R.grenades.filter(g => !g.done);

  for (const b of R.bombs) {
    b.t -= dt;
    if (b.t <= 0) explode(b.x, b.y, b.r, b.dmg, false, 1, null);
  }
  R.bombs = R.bombs.filter(b => b.t > 0);

  if (!R.auth) return;
  // tourelles
  for (const t of R.turrets) {
    t.t -= dt;
    t.fireT -= dt;
    t.muzzle = Math.max(0, t.muzzle - dt);
    t.shCoup = Math.max(0, (t.shCoup || 0) - dt);
    const owner = R.players[t.owner], tst = owner.st.turret, portee = (tst && tst.range) || 480;
    if (!t.tgt || t.tgt.dead || (t.scanT -= dt) <= 0) {
      t.scanT = 0.25;
      const c = [];
      near(t.x, t.y, portee, z => { const d = dist2(z.x, z.y, t.x, t.y); if (d < portee * portee) { z._d = d; c.push(z); } });
      c.sort((a, b) => a._d - b._d);
      t.tgt = null;
      for (let i = 0; i < c.length && i < 10; i++) if (World.los(t.x, t.y, c[i].x, c[i].y)) { t.tgt = c[i]; break; }
    }
    if (t.tgt) {
      const ta = Math.atan2(t.tgt.y - t.y, t.tgt.x - t.x);
      t.angle += angDiff(ta, t.angle) * Math.min(1, dt * 12);
      if (t.fireT <= 0 && Math.abs(angDiff(ta, t.angle)) < 0.3) {
        // l'Adrénaline du Soldat accélère aussi sa tourelle
        t.fireT = 1 / (tst.rate * (owner.adrenT > 0 && owner.st.adren ? (owner.st.adren.rateMult || 1.5) : 1));
        t.muzzle = 0.05;
        fx('tshot', t.owner, Math.round(t.x), Math.round(t.y), Math.round((t.angle + rand(-0.05, 0.05)) * 1000) / 1000);
      }
    }
  }
  R.turrets = R.turrets.filter(t => t.t > 0);
}

/* ---------------- Bulle-bouclier des tourelles (18/12/2026) ----------------
   Une bulle autour de chaque tourelle : les zombies ne peuvent pas y entrer et la frappent, les héros et les soldats
   invoqués la traversent. Les coups venus de dehors (corps à corps, crachats, explosions, onde des boss) frappent la bulle
   au lieu des héros abrités. Elle a sa propre vie (t.sh) : quand elle cède, la tourelle continue de tirer jusqu'à la fin
   de sa durée. Le Gilet pare-balles du Soldat réduit aussi les dégâts qu'elle encaisse. */
function bulleDe(x, y) {
  for (const t of R.turrets) if (t.sh > 0 && dist2(x, y, t.x, t.y) < t.shR * t.shR) return t;
  return null;
}
function blesserBulle(t, dmg) {
  if (!R.auth || !(t.sh > 0)) return;
  const owner = R.players[t.owner];
  t.sh -= dmg * (owner && owner.st ? owner.st.dmgTaken : 1);
  t.shCoup = 0.12;
  if (t.sh <= 0) { t.sh = 0; fx('bullecasse', Math.round(t.x), Math.round(t.y), t.shR); }
}
// Le zombie (qui avance selon gx, gy vers sa cible) bute-t-il sur une bulle ? Au contact, s'il veut entrer ou si sa cible est dedans.
function bulleDevant(z, gx, gy, cible) {
  for (const t of R.turrets) {
    if (!(t.sh > 0)) continue;
    const dx = t.x - z.x, dy = t.y - z.y, m = t.shR + z.r + 6;
    if (Math.abs(dx) > m || Math.abs(dy) > m) continue;
    const d = Math.hypot(dx, dy) || 0.01;
    if (d > m) continue;
    if ((gx * dx + gy * dy) / d > 0.15 || (cible && dist2(cible.x, cible.y, t.x, t.y) < t.shR * t.shR)) return t;
  }
  return null;
}
// repousse un zombie hors des bulles
function repousserBulles(z) {
  for (const t of R.turrets) {
    if (!(t.sh > 0)) continue;
    const dx = z.x - t.x, dy = z.y - t.y, m = t.shR + z.r;
    if (Math.abs(dx) > m || Math.abs(dy) > m) continue;
    const d2 = dx * dx + dy * dy;
    if (d2 >= m * m) continue;
    const d = Math.sqrt(d2);
    const a = d > 0.01 ? Math.atan2(dy, dx) : Math.random() * TAU;
    z.x = t.x + Math.cos(a) * m; z.y = t.y + Math.sin(a) * m;
  }
}
FX.bullecasse = (x, y, r) => {
  if (!audible(x, y)) return;
  for (let i = 0; i < 26; i++) {
    const a = i / 26 * TAU;
    particle(x + Math.cos(a) * r, y + Math.sin(a) * r, Math.cos(a) * rand(60, 160), Math.sin(a) * rand(60, 160), rand(0.3, 0.6), rand(2, 4), '#9fe8ff');
  }
  Sfx.boom && Sfx.boom();
};

/* ---------------- Objets au sol ---------------- */
function dropOrb(kind, x, y, v) {
  const a = Math.random() * TAU, sp = rand(40, 120);
  fx('orb', R.nextId++, kind, Math.round(x), Math.round(y), Math.round(Math.cos(a) * sp), Math.round(Math.sin(a) * sp), v);
}

function spawnCrate(x, y, big) {
  const c = { x: clamp(x, 60, WORLD - 60), y: clamp(y, 60, WORLD_H - 60), t: 0, big: !!big, r: 16 };
  World.collide(c, 22);
  R.crates.push(c);
}

function openCrate(c, p) {
  const st = p.st;
  const list = availableWeapons(p).filter(k => k !== 'pistol');
  const msgs = [];
  const giveAmmo = (k, f) => {
    const w = st.weapons[k];
    const before = p.ammo[k];
    p.ammo[k] = Math.min(w.cap, p.ammo[k] + Math.max(1, Math.round(w.crate * f)));
    const got = p.ammo[k] - before;
    if (got > 0) msgs.push('+' + got + ' ' + WEAPON_NAMES[k]);
  };
  if (list.length) {
    const weights = list.map(k => 1.2 - p.ammo[k] / st.weapons[k].cap);
    const pick = () => {
      let tot = weights.reduce((a, b) => a + b, 0), r = Math.random() * tot;
      for (let i = 0; i < list.length; i++) { r -= weights[i]; if (r <= 0) return i; }
      return list.length - 1;
    };
    const i = pick();
    giveAmmo(list[i], c.big ? 1.5 : 1);
    if (list.length > 1 && (c.big || Math.random() < 0.35)) {
      weights[i] = 0;
      giveAmmo(list[pick()], 0.5);
    }
  }
  if (Math.random() < st.medChance || c.big) {
    const before = p.hp;
    healPlayer(p, st.medHeal, false);
    if (p.hp > before) msgs.push('+' + Math.round(p.hp - before) + ' PV');
  }
  if (st.grenades && (Math.random() < 0.45 || c.big) && p.grenades < st.grenades.max) {
    const before = p.grenades;
    p.grenades = Math.min(st.grenades.max, p.grenades + (c.big ? 2 : 1));
    msgs.push('+' + (p.grenades - before) + ' grenade' + (p.grenades - before > 1 ? 's' : ''));
  }
  if (!msgs.length) {
    const v = 3 + R.wave;
    gainSouls(v, true);
    msgs.push('+' + v + ' âmes');
  }
  fx('crateOpen', Math.round(c.x), Math.round(c.y), msgs, p.id);
}

const RELICS = ['fury', 'nova', 'frost'];
function spawnRelic() {
  const s = tileByDist(16, 44, false) || tileByDist(8, 65000, false);
  if (!s) return;
  fx('relicSpawn', s.x, s.y, RELICS[(Math.random() * RELICS.length) | 0]);
}
function takeRelic(p) {
  const { kind, x, y } = R.relic;
  if (kind === 'fury') R.furyT = 20;
  else if (kind === 'nova') {
    near(x, y, 620, z => {
      const dx = z.x - x, dy = z.y - y, d = Math.hypot(dx, dy) || 1;
      if (d > 620) return;
      hitZombie(z, 140 * waveHpScale(R.wave) * (1.2 - d / 620), { raw: true, p, kx: dx / d * 500 / z.d.mass, ky: dy / d * 500 / z.d.mass, silent: true });
    });
  } else {
    near(x, y, 900, z => { if (dist2(z.x, z.y, x, y) < 900 * 900) z.stun = Math.max(z.stun, z.d.boss ? 2.5 : 6); });
  }
  R.relicT = 22;
  fx('relic', kind, Math.round(x), Math.round(y), p.id);
}

function afterShift() {
  // ville : une passerelle a cédé sous eux, ils tombent dans la rue et s'y font mal
  for (const z of R.zombies) if (!z.air && World.chute(z)) { z.hp -= z.maxHp * 0.3; z.stun = Math.max(z.stun, 1.2); if (z.hp <= 0) killZombie(z, null); }
  for (const a of R.allies) World.chute(a);
  for (const z of R.zombies) World.collide(z, z.r);
  for (const p of R.players) World.collide(p, p.r);
  for (const c of R.crates) World.collide(c, 22);
  for (const t of R.turrets) World.collide(t, 16);
  if (R.relic) World.collide(R.relic, 20);
  World.flow(alivePlayers());
}

function updatePickups(dt) {
  const ps = alivePlayers();
  for (const o of R.orbs) {
    o.t += dt;
    o.life -= dt;
    // attiré par le joueur le plus proche (les chargeurs ne suivent que le Soldat)
    let p = null, d = 1e9, dx = 0, dy = 0;
    for (const q of ps) {
      if (o.kind === 'ammo' && q.cls !== 'soldier') continue;
      const ex = q.x - o.x, ey = q.y - o.y, e = Math.hypot(ex, ey);
      if (e < d) { p = q; d = e; dx = ex; dy = ey; }
    }
    if (p) {
      const mag = o.kind === 'soul' ? p.st.magnet : p.st.magnet * 0.6;
      if (d < mag || (o.attract && d < mag * 3)) {
        o.attract = true;
        const sp = 300 + o.t * 300;
        o.vx = dx / (d || 1) * sp; o.vy = dy / (d || 1) * sp;
      } else {
        o.attract = false;
        const dec = Math.exp(-4 * dt); o.vx *= dec; o.vy *= dec;
      }
    }
    o.x += o.vx * dt; o.y += o.vy * dt;
    if (!o.attract && World.solidAt(o.x, o.y)) { o.x -= o.vx * dt; o.y -= o.vy * dt; o.vx = o.vy = 0; }
    if (R.auth && p && d < p.r + 10) {
      o.life = 0;
      if (o.kind === 'soul') gainSouls(o.v);
      else if (o.kind === 'heal') healPlayer(p, o.v);
      else {
        const list = availableWeapons(p).filter(k => k !== 'pistol');
        if (list.length) {
          const k = list[(Math.random() * list.length) | 0];
          const w = p.st.weapons[k];
          const g = Math.max(1, Math.round(w.crate * o.v));
          p.ammo[k] = Math.min(w.cap, p.ammo[k] + g);
          fx('text', p.x, p.y - 30, '+' + g + ' ' + WEAPON_NAMES[k], '#ffd86a', 0.9, 0.8);
        }
      }
      fx('pick', o.id, p.id, o.kind);
    }
  }
  R.orbs = R.orbs.filter(o => o.life > 0);
  if (R.relic) R.relic.t += dt;
  for (const c of R.crates) c.t += dt;
  if (!R.auth) return;

  if (R.relic) {
    const p = ps.find(q => dist2(q.x, q.y, R.relic.x, R.relic.y) < 40 * 40);
    if (p) takeRelic(p);
  } else if (R.relicT > 0) {
    R.relicT -= dt;
    if (R.relicT <= 0 && R.wave >= 2) spawnRelic();
  }

  const sol = ps.find(q => q.cls === 'soldier');
  if (sol) {
    R.crateT -= dt;
    if (R.crateT <= 0) {
      R.crateT = sol.st.crateInterval * rand(0.85, 1.15);
      if (R.crates.length < 5) {
        const s = tileByDist(5, 20, false);
        if (s) spawnCrate(s.x, s.y, false);
      }
    }
    for (const c of R.crates) {
      if (c.t > 0.6 && Math.hypot(sol.x - c.x, sol.y - c.y) < sol.r + 24) { c.opened = true; openCrate(c, sol); }
    }
    R.crates = R.crates.filter(c => !c.opened);
  }
}

/* ---------------- Effets ---------------- */
function updateFx(dt) {
  for (const q of R.particles) {
    q.life -= dt;
    q.x += q.vx * dt; q.y += q.vy * dt;
    const drag = q.kind === 'fire' ? 3 : q.kind === 'smoke' ? 1.2 : q.kind === 'shell' ? 6 : 4;
    const dec = Math.exp(-drag * dt);
    q.vx *= dec; q.vy *= dec;
    if (q.kind === 'smoke') q.size += dt * 14;
  }
  R.particles = R.particles.filter(q => q.life > 0);
  for (const f of R.fx) f.t += dt;
  R.fx = R.fx.filter(f => f.t < f.dur);
  for (const t of R.texts) { t.t += dt; t.y -= dt * 30; }
  R.texts = R.texts.filter(t => t.t < t.dur);
  for (const d of R.decals) if (d.kind !== 'blood') d.a -= dt * 0.03;
  if (R.banner) { R.banner.t += dt; if (R.banner.t > R.banner.dur) R.banner = null; }
  R.hintT -= dt;
  R.levelFlash = Math.max(0, R.levelFlash - dt * 1.5);
  R.cam.shake *= Math.exp(-8 * dt);
  if (R.shift) R.shift.t = Math.max(0, R.shift.t - dt);
}

/* ---------------- Fin de partie ---------------- */
function gameOver() {
  if (R.over) return;
  fx('over');
}

function victory() {
  if (R.over) return;
  R.victory = true;
  fx('banner', 'LE REMPART A TENU', 'Les ' + MAX_WAVES + ' vagues sont repoussées', 5);
  fx('over');
}

function summary() {
  const p = me();
  return { cls: R.role === 'inv' ? 'invocateur' : p.cls, wave: Math.max(1, R.wave), kills: R.kills, myKills: p.kills, souls: Math.round(p.souls), time: R.t,
    cleared: R.cleared, startWave: R.startWave, coop: R.coop, online: R.online, level: R.level, combo: R.comboBest, victory: R.victory };
}

/* ---------------- Pas de simulation (solo / hôte) ---------------- */
function stepAuth(dt) {
  R.t += dt;
  const hum = me();
  if (hum && hum.local) readLocalInput(hum);   // (l'hôte Invocateur ne pilote aucun héros)
  for (const p of R.players) if (p.isAI && !p.gone) IA.control(p, dt);
  R.flowT -= dt;
  if (R.flowT <= 0) { R.flowT = 0.15; World.flow(alivePlayers()); }
  R.heatT -= dt;
  if (R.heatT <= 0) { R.heatT = 0.5; updateHeat(); }
  updateWaves(dt);
  for (const p of R.players) updatePlayer(p, dt);
  Cartes.update(dt);
  IAInv.update(dt);
  updateZombies(dt);
  updateBullets(dt);
  updatePickups(dt);
  updateFx(dt);
  if (R.furyT > 0) R.furyT -= dt;
  if (R.comboT > 0) { R.comboT -= dt; if (R.comboT <= 0) R.combo = 0; }
  if (R.shift && R.shift.t <= 0) fx('shift', R.shift.open, R.shift.close);
  R.left = Math.max(0, R.normalTotal - R.spawned) + R.zombies.length + R.bossesPending;
  if (!alivePlayers().length) gameOver();
}
