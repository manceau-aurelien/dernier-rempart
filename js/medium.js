'use strict';
/* LE DERNIER REMPART — le Médium : débris, emprise, lancer, puits de gravité, apesanteur, dessin (statistiques et arbre : arbre-medium.js).
   Un zombie en l'air porte z.air : TENU (devant le Médium), VOL (lancé, z.vol) ou APES (apesanteur). Tant qu'il est en l'air, le code
   ordinaire des zombies (sim.js) ne le déplace plus, ne le fait plus attaquer et ne le bouscule plus : c'est ce fichier qui s'en charge.
   Comme le reste, tout ce qui décide ne tourne que chez l'hôte. Les débris volent chez tout le monde (comme les balles), et l'invité
   reçoit la liste des zombies en l'air à chaque état (enAir / recevoirAir). */

const Medium = (() => {
  const TENU = 1, VOL = 2, APES = 3;
  const VIDE = 2;                       // World.kind : le vide au-dessus des rues (la ville)
  const HAUTEUR = [0, 26, 18, 36];      // hauteur dessinée selon z.air
  const tuile = (x, y) => ((y / TILE) | 0) * GW + ((x / TILE) | 0);
  const present = () => R.players.some(p => p.cls === 'medium' && !p.gone);
  // Vie de référence d'un zombie pour les dégâts « en part de vie » : sans le gonflement des vagues 15 à 20 (HARD_FIN, data.js).
  const vieRef = z => { const f = Math.max(0, R.wave - 14); return z.maxHp / (1 + HARD_FIN * f * f * f); };
  const boss6 = z => z.d.boss ? 1 / 6 : 1;

  function debut(p) {
    p.deb = Array.from({ length: p.st.deb.nb }, (_, i) => ({ i, e: 0, x: p.x, y: p.y, vx: 0, vy: 0, t: 9, reste: 0, perce: 0, hit: [], rot: Math.random() * TAU }));
    p.debAng = 0; p.orbT = 0;
    p.tenus = []; p.nTenus = 0; p.poidsTenu = 0; p.tenueT = 0; p.saisieCd = 0; p.puitsCd = 0; p.apesCd = 0; p.acides = 0;
  }

  /* ---------- où viser : le point choisi en visée automatique (p.nadeAim, comme la grenade), sinon la souris ---------- */
  function but(p, portee) {
    const auto = p.nadeAim && R.t - p.nadeAim.t < 0.6 ? p.nadeAim : null;
    p.nadeAim = null;
    let x = auto ? auto.x : p.aimX, y = auto ? auto.y : p.aimY;
    const dx = x - p.x, dy = y - p.y, d = Math.hypot(dx, dy) || 1;
    if (portee && d > portee) { x = p.x + dx / d * portee; y = p.y + dy / d * portee; }
    return { x, y, ang: Math.atan2(dy, dx) };
  }
  // Visée automatique et IA : le meilleur point pour le pouvoir demandé (null : rien d'intéressant)
  function viser(p, pouvoir) {
    const st = p.st;
    if (pouvoir === 'special') {
      const s = st.puits ? grenadeSpot(p, st.puits.r) : null;
      if (!s) return null;
      // jamais sur ses propres pieds : le puits attirerait la horde sur lui
      const dx = s.x - p.x, dy = s.y - p.y, d = Math.hypot(dx, dy) || 1, m = Math.max(d, st.puits.r * 0.8);
      return { x: p.x + dx / d * m, y: p.y + dy / d * m };
    }
    if (p.nTenus) return grenadeSpot(p, 100);
    let best = null, bd = st.emprise.portee * st.emprise.portee;
    near(p.x, p.y, st.emprise.portee, z => { if (z.air || z.d.mass > st.emprise.poids) return; const d = dist2(z.x, z.y, p.x, p.y); if (d < bd && World.los(p.x, p.y, z.x, z.y)) { bd = d; best = z; } });
    return best && { x: best.x, y: best.y };
  }

  /* ---------- débris (clic gauche) ---------- */
  const pret = (p, b) => b.e === 0 && b.t >= p.st.deb.cyc;
  FX.deb = (pid, i, angle) => {
    const p = R.players[pid];
    if (!p || !p.deb) return;
    if (replaying && consumeAttackPreview(p, 'deb')) return;   // déjà parti sur l'écran de celui qui joue
    const D = p.st.deb, b = p.deb[i] && p.deb[i].e === 0 ? p.deb[i] : p.deb.find(q => q.e === 0);
    if (!b) return;
    b.e = 1; b.t = 0; b.reste = D.portee; b.perce = D.perce; b.hit = [];
    b.vx = Math.cos(angle) * D.vit; b.vy = Math.sin(angle) * D.vit;
    b.x = p.x + Math.cos(angle) * 18; b.y = p.y + Math.sin(angle) * 18;
    p.muzzle = 0.08;
    if (audible(p.x, p.y)) Sfx.dash();
  };
  // Apercu immédiat chez l'invité qui joue le Médium (previewAttack, game.js) : même débris, sans dégâts.
  function apercu(p) {
    if (p.nTenus) return false;
    const b = p.deb.find(q => pret(p, q));
    if (!b) return false;
    FX.deb(p.id, b.i, p.angle);
    return true;
  }
  function lancerDebris(p) {
    const b = p.deb.find(q => pret(p, q));
    if (!b) return false;
    fx('deb', p.id, b.i, Math.round(p.angle * 1000) / 1000);
    if (p.acides > 0) {
      p.acides--;
      const v = 620;
      fx('acide', p.id, Math.round(p.x), Math.round(p.y), Math.round(Math.cos(p.angle) * v), Math.round(Math.sin(p.angle) * v), Math.round(p.st.deb.dmg * p.st.crachat.mult));
    }
    return true;
  }
  FX.acide = (pid, x, y, vx, vy, dmg) => { R.eproj.push({ x, y, vx, vy, r: 8, dmg, life: 1, friendly: true, owner: pid }); if (audible(x, y)) Sfx.spit(); };

  function toucher(p, b, ax, ay) {
    if (b.perce <= 0) return;
    const D = p.st.deb, sx = b.x - ax, sy = b.y - ay, l2 = sx * sx + sy * sy || 1, rb = 9;
    near((ax + b.x) / 2, (ay + b.y) / 2, Math.sqrt(l2) / 2 + rb + 40, z => {
      if (b.perce <= 0 || z.air === TENU || b.hit.includes(z.id)) return;
      const k = clamp(((z.x - ax) * sx + (z.y - ay) * sy) / l2, 0, 1), m = z.r + rb;
      if (dist2(ax + sx * k, ay + sy * k, z.x, z.y) > m * m) return;
      b.hit.push(z.id); b.perce--;
      const v = Math.hypot(b.vx, b.vy) || 1;
      hitZombie(z, D.dmg, { kx: b.vx / v * 70 / z.d.mass, ky: b.vy / v * 70 / z.d.mass, canCrit: true, melee: true, p });
    });
  }
  // Avance les débris et les effets de gravité : chez l'hôte, l'invité et l'Invocateur invité (appelé par updateBullets).
  function debris(dt) {
    let ici = false;
    for (const p of R.players) {
      if (p.cls !== 'medium' || p.gone) continue;
      ici = true;
      const D = p.st.deb, revenir = b => { b.e = 2; b.perce = D.perce; b.hit = []; };
      p.debAng += dt * 2.4;
      for (const b of p.deb) {
        b.t += dt; b.rot += dt * (b.e ? 14 : 2);
        if (b.e === 0) {
          const a = p.debAng + b.i / D.nb * TAU;
          b.x = p.x + Math.cos(a) * 33; b.y = p.y + Math.sin(a) * 33;
          continue;
        }
        const ax = b.x, ay = b.y;
        if (b.e === 1) {
          b.x += b.vx * dt; b.y += b.vy * dt; b.reste -= D.vit * dt;
          toucher(p, b, ax, ay);
          if (World.solidAt(b.x, b.y)) {
            b.x = ax; b.y = ay; revenir(b);
            if (audible(ax, ay)) for (let i = 0; i < 3; i++) particle(ax, ay, rand(-80, 80), rand(-80, 80), 0.25, 2, '#cbb8e8');
          } else if (b.perce <= 0 || b.reste <= 0) revenir(b);
        } else {
          // le retour passe à travers tout : c'est la pensée du Médium qui le ramène
          const dx = p.x - b.x, dy = p.y - b.y, d = Math.hypot(dx, dy) || 1, pas = D.vit * 1.1 * dt;
          if (d <= pas + 24 || d > 1200) { b.e = 0; continue; }
          b.vx = dx / d * D.vit; b.vy = dy / d * D.vit;
          b.x += dx / d * pas; b.y += dy / d * pas;
          toucher(p, b, ax, ay);
        }
      }
    }
    if (!ici) return;
    for (const u of R.puits) u.t -= dt;
    if (R.puits.some(u => u.t <= 0)) R.puits = R.puits.filter(u => u.t > 0);
    // hauteur affichée des zombies en l'air : ils montent et retombent en douceur
    for (const z of R.zombies) if (z.air || z.h) { z.h = (z.h || 0) + (HAUTEUR[z.air || 0] - (z.h || 0)) * Math.min(1, dt * 12); if (!z.air && z.h < 0.6) z.h = 0; }
  }

  /* ---------- saisir, tenir, lancer (clic droit ou E) ---------- */
  function saisir(p, st) {
    const E = st.emprise, b = but(p, E.portee), liste = [];
    const candidats = (x, y) => near(x, y, E.rayon, z => {
      if (z.air || z.d.mass > E.poids || (z.d.boss && (!E.boss || z.variant === 3))) return;   // le Titan est trop lourd
      const d = dist2(z.x, z.y, x, y);
      if (d > E.rayon * E.rayon || dist2(z.x, z.y, p.x, p.y) > (E.portee + z.r) * (E.portee + z.r) || !World.los(p.x, p.y, z.x, z.y)) return;
      z._d = d; liste.push(z);
    });
    candidats(b.x, b.y);
    // rien sous la souris : les zombies les plus proches de lui
    if (!liste.length) candidats(p.x, p.y);
    if (!liste.length) { fx('psfx', p.id, 'empty'); return false; }
    liste.sort((a, c) => a._d - c._d);
    let poids = 0;
    for (const z of liste) {
      if (poids + z.d.mass > E.poids + 1e-6) continue;
      poids += z.d.mass;
      z.air = TENU; z.kbx = z.kby = 0; z.stun = 0; z.windup = 0;
      p.tenus.push(z);
    }
    p.tenueT = E.tenue; p.etauT = 0.25;
    fx('saisie', p.id, p.tenus.length);
    return true;
  }
  function atterrir(z, stun) {
    z.air = 0; z.vol = null; z.kbx = z.kby = 0;
    z.stun = Math.max(z.stun, z.d.boss ? stun * 0.4 : stun);
    World.collide(z, z.r); Cartes.collideBarriers(z, z.r, false);
  }
  function lacher(p) {
    for (const z of p.tenus) if (!z.dead && z.air === TENU) atterrir(z, 0.6);
    p.tenus = []; p.nTenus = 0; p.poidsTenu = 0; p.tenueT = 0;
    p.saisieCd = p.st.emprise.cd;
  }
  function lancer(p, st) {
    const P = st.lancer, b = but(p, 0), c = Math.cos(b.ang), s = Math.sin(b.ang);
    let n = 0;
    for (const z of p.tenus) {
      if (z.dead || z.air !== TENU) continue;
      z.air = VOL; n++;
      z.vol = { vx: c * P.vit, vy: s * P.vit, t: P.dur, n: P.quilles, hit: [z.id], p, part: P.part, mur: P.mur, gen: 0 };
    }
    p.tenus = []; p.nTenus = 0; p.poidsTenu = 0; p.tenueT = 0;
    p.saisieCd = st.emprise.cd;
    fx('lance', p.id, Math.round(b.ang * 100) / 100, n);
  }
  // Tant qu'il tient des zombies : ils flottent devant lui en grappe, tournent lentement, l'étau les broie.
  function tenir(p, st, dt) {
    p.tenus = p.tenus.filter(z => !z.dead && z.air === TENU);
    if (!p.tenus.length) { if (p.nTenus) { p.nTenus = 0; p.poidsTenu = 0; p.tenueT = 0; p.saisieCd = st.emprise.cd; } return; }
    p.tenueT -= dt;
    if (p.tenueT <= 0) { lacher(p); return; }
    let poids = 0, gros = 0;
    for (const z of p.tenus) { poids += z.d.mass; gros = Math.max(gros, z.r); }
    p.nTenus = p.tenus.length; p.poidsTenu = poids;
    const pas = 11 + (gros > 16 ? 4 : 0), ray = pas * Math.sqrt(p.tenus.length), cx = p.x + Math.cos(p.angle) * (48 + ray + gros * 0.5), cy = p.y + Math.sin(p.angle) * (48 + ray + gros * 0.5);
    p.etauT -= dt;
    const broie = st.emprise.etau && p.etauT <= 0;
    if (broie) p.etauT = 0.25;
    p.tenus.forEach((z, i) => {
      // le Médium a pris un escalier : sa grappe change de niveau avec lui
      const k = World.nivDe(p.y) - World.nivDe(z.y);
      if (k) z.y += k * BANDE * TILE;
      const a = i * 2.4 + R.t * 1.1, r = pas * Math.sqrt(i + 0.3), tx = cx + Math.cos(a) * r, ty = cy + Math.sin(a) * r;
      const dx = tx - z.x, dy = ty - z.y, d = Math.hypot(dx, dy) || 1, v = Math.min(1000, d * 10) * dt;
      z.x += dx / d * Math.min(d, v); z.y += dy / d * Math.min(d, v);
      if (d < 160) World.collide(z, z.r, true);   // resté derrière un angle : il passe par-dessus le mur pour rejoindre la grappe
      z.angle += dt * 1.5;
      if (broie) hitZombie(z, z.maxHp * st.emprise.etau * 0.25 * boss6(z), { raw: true, silent: true, p });
    });
  }

  /* ---------- zombies en vol ---------- */
  // Un Gonflé (ou une Brute, au rang ultime) explose au premier choc : les héros ne sont pas blessés.
  function exploser(z, V) {
    const P = V.p.st.lancer;
    if (!P.bombe || V.fait || V.gen) return false;
    const gonfle = !!z.d.explode;
    if (!gonfle && !(P.brutes && z.type === 'brute')) return false;
    V.fait = true;
    const dmg = vieRef(z) * P.bombe * (gonfle ? 1 : 0.35), x = z.x, y = z.y;
    if (gonfle) { z.desamorce = true; z.hp = 0; killZombie(z, V.p); }
    explode(x, y, gonfle ? 120 : 105, dmg, true, 1.1, V.p);
    return gonfle;
  }
  function percuter(z, V) {
    const v = Math.hypot(V.vx, V.vy) || 1, ux = V.vx / v, uy = V.vy / v, P = V.p.st.lancer;
    near(z.x, z.y, z.r + 44, o => {
      if (V.n <= 0 || z.dead || o === z || o.air || V.hit.includes(o.id)) return;
      const m = z.r + o.r + 5;
      if (dist2(o.x, o.y, z.x, z.y) > m * m) return;
      V.hit.push(o.id); V.n--;
      const dx = o.x - z.x, dy = o.y - z.y, d = Math.hypot(dx, dy) || 1, kb = (260 + 300 * P.domino) / o.d.mass;
      hitZombie(o, vieRef(z) * V.part, { kx: (ux * 0.75 + dx / d * 0.45) * kb, ky: (uy * 0.75 + dy / d * 0.45) * kb, p: V.p, silent: V.hit.length > 3 });
      if (!o.dead && P.domino) o.stun = Math.max(o.stun, P.domino * (o.d.boss ? 0.3 : 1));
      // réaction en chaîne : le percuté s'envole à son tour (une seule fois, à moitié de la force)
      if (P.chaine && !V.gen && !o.dead && o.d.mass <= 4) {
        o.air = VOL; o.kbx = o.kby = 0;
        o.vol = { vx: V.vx * 0.75 + dx / d * 180, vy: V.vy * 0.75 + dy / d * 180, t: 0.3, n: 2, hit: V.hit.slice(), p: V.p, part: V.part * 0.5, mur: V.mur * 0.5, gen: 1 };
      }
      exploser(z, V);
    });
  }
  function ecraser(z, V) {
    fx('choc', Math.round(z.x), Math.round(z.y), Math.round(z.r));
    if (exploser(z, V)) return;
    hitZombie(z, z.maxHp * V.mur * boss6(z), { raw: true, silent: true, p: V.p });
    if (!z.dead) atterrir(z, 0.9);
  }
  function voler(z, dt) {
    const V = z.vol;
    if (!V) { atterrir(z, 0.4); return; }
    V.t -= dt;
    const v = Math.hypot(V.vx, V.vy) || 1, nx = z.x + V.vx * dt, ny = z.y + V.vy * dt;
    const ax = nx + V.vx / v * z.r, ay = ny + V.vy / v * z.r, t = tuile(ax, ay);
    if (World.solidAt(ax, ay)) {
      if (World.kind[t] !== VIDE) { ecraser(z, V); return; }
      // la ville : au-dessus de la rue, il n'y a plus rien sous ses pieds
      const c = { x: ax, y: ay };
      if (World.chute(c)) {
        z.x = c.x; z.y = c.y;
        fx('text', Math.round(ax), Math.round(ay) - 12, 'DANS LE VIDE', '#d9c2ff', 1, 0.9);
        hitZombie(z, z.maxHp * Math.max(0.3, V.mur) * boss6(z), { raw: true, silent: true, p: V.p });
        if (!z.dead) atterrir(z, 1.2);
        return;
      }
      ecraser(z, V); return;
    }
    if (Cartes.murSolide(t, false)) { ecraser(z, V); return; }
    for (const a of R.allies) if (a.tr === 3 && V.vx * Math.cos(a.angle) + V.vy * Math.sin(a.angle) < 0 && Major.auBouclier(a, z)) { ecraser(z, V); return; }
    z.x = nx; z.y = ny; z.angle += dt * 9;
    percuter(z, V);
    if (z.dead) return;
    if (V.n <= 0 || V.t <= 0) { if (!V.fait && z.d.explode && exploser(z, V)) return; atterrir(z, 0.7); }
  }

  /* ---------- puits de gravité (F) et apesanteur (R) ---------- */
  function creuser(p, st) {
    const U = st.puits, b = but(p, U.portee);
    // le puits s'arrête au premier mur : on ne vise pas à travers
    const pt = { x: p.x, y: p.y }, d = Math.hypot(b.x - p.x, b.y - p.y), n = Math.ceil(d / 16);
    for (let i = 1; i <= n; i++) { const x = p.x + (b.x - p.x) * i / n, y = p.y + (b.y - p.y) * i / n; if (World.solidAt(x, y)) break; pt.x = x; pt.y = y; }
    p.puitsCd = U.cd;
    fx('puits', p.id, Math.round(pt.x), Math.round(pt.y), Math.round(U.r), r1(U.dur));
  }
  FX.puits = (pid, x, y, r, dur) => {
    R.puits.push({ pid, x, y, r, t: dur, max: dur });
    if (audible(x, y)) { Sfx.stasis(); shakeAt(x, y, 3); }
  };
  // Appelé par updateZombies juste après la stase : aspire, ralentit et fragilise ce qui est pris dans un puits.
  function attirer(dt) {
    for (const u of R.puits) {
      const U = R.players[u.pid].st.puits;
      if (!U || u.t <= 0) continue;
      near(u.x, u.y, u.r + 20, z => {
        if (z.air) return;
        const dx = u.x - z.x, dy = u.y - z.y, d = Math.hypot(dx, dy) || 1;
        if (d > u.r) return;
        if (U.vuln) z.vuln = Math.max(z.vuln, U.vuln);
        if (z.d.boss && !U.boss) return;
        const f = z.d.boss ? 0.5 : z.d.mass >= 4 ? 0.75 : 1, v = U.force * f * Math.min(1, d / 45);
        z.slowF = Math.min(z.slowF, 1 - 0.65 * f);
        z.x += dx / d * v * dt; z.y += dy / d * v * dt;
      });
    }
  }
  function elever(p, st) {
    const A = st.apes, ids = [];
    near(p.x, p.y, A.r + 30, z => {
      if (z.air || (z.d.boss && z.variant === 3) || dist2(z.x, z.y, p.x, p.y) > A.r * A.r) return;
      z.air = APES; z.kbx = z.kby = 0; z.windup = 0; ids.push(z);
    });
    p.apesCd = A.cd;
    R.apes.push({ p, zs: ids, t: A.dur, part: A.part, x: p.x, y: p.y, r: A.r });
    fx('apes', Math.round(p.x), Math.round(p.y), A.r, r1(A.dur));
  }
  function retomber(o) {
    for (const z of o.zs) {
      if (z.dead || z.air !== APES) continue;
      atterrir(z, 0.8);
      hitZombie(z, z.maxHp * o.part * boss6(z), { raw: true, silent: true, p: o.p });
    }
    fx('retombe', Math.round(o.x), Math.round(o.y), o.r);
  }
  // Tout ce qui est en l'air : appelé par updateZombies (hôte), une fois la grille des zombies refaite.
  function enLAir(dt) {
    if (!present()) return;
    for (const p of R.players) if (p.cls === 'medium' && (p.down || p.gone) && p.tenus.length) lacher(p);
    for (const o of R.apes) { o.t -= dt; if (o.t <= 0) retomber(o); }
    if (R.apes.some(o => o.t <= 0)) R.apes = R.apes.filter(o => o.t > 0);
    const zs = R.zombies;
    for (let i = 0; i < zs.length; i++) { const z = zs[i]; if (z.dead || !z.air) continue; if (z.flash > 0) z.flash -= dt; if (z.air === VOL) voler(z, dt); }
  }

  /* ---------- le héros ---------- */
  function updateHeros(p, st, dt, inp) {
    p.fireT -= dt;
    for (const k of ['rollCd', 'saisieCd', 'puitsCd', 'apesCd']) p[k] = Math.max(0, p[k] - dt);
    tenir(p, st, dt);
    if (inp.pressed.secondary) {
      if (p.tenus.length) lancer(p, st);
      else if (p.saisieCd <= 0) saisir(p, st);
      else fx('psfx', p.id, 'empty');
    }
    if (inp.pressed.special && st.puits) { if (p.puitsCd <= 0) creuser(p, st); else fx('psfx', p.id, 'empty'); }
    if (inp.pressed.ultimate && st.apes) { if (p.apesCd <= 0) elever(p, st); else fx('psfx', p.id, 'empty'); }
    if (inp.attack && p.fireT <= 0 && !p.dash && !p.tenus.length && lancerDebris(p)) p.fireT = st.deb.cyc / st.deb.nb;
    // débris au repos : ils blessent ce qui le touche
    p.orbT -= dt;
    if (st.deb.orbite && p.orbT <= 0) {
      p.orbT = 0.35;
      let n = p.deb.filter(b => b.e === 0).length;
      near(p.x, p.y, 80, z => {
        const dx = z.x - p.x, dy = z.y - p.y, d = Math.hypot(dx, dy) || 1;
        if (n <= 0 || z.air || d > 44 + z.r) return;
        n--;
        const kb = st.deb.recul / z.d.mass;
        hitZombie(z, st.deb.dmg * st.deb.orbite, { kx: dx / d * kb, ky: dy / d * kb, canCrit: true, silent: true, p });
      });
    }
    if (st.crachat && p.acides < st.crachat.max) for (const b of R.eproj) {
      if (b.friendly || !b.dmg || b.life <= 0 || p.acides >= st.crachat.max || dist2(b.x, b.y, p.x, p.y) > st.crachat.rayon * st.crachat.rayon) continue;
      b.life = 0; p.acides++;
      fx('eprojKill', b.x, b.y);
    }
    // Main secourable : les caisses glissent vers le Soldat, un héros à terre glisse vers le Médium
    if (st.main) {
      const sol = R.players.find(q => q.cls === 'soldier' && !q.down && !q.gone);
      if (sol) for (const c of R.crates) {
        const dx = sol.x - c.x, dy = sol.y - c.y, d = Math.hypot(dx, dy) || 1;
        if (d > 20 && d < 900 && dist2(c.x, c.y, p.x, p.y) < 520 * 520) { c.x += dx / d * 150 * dt; c.y += dy / d * 150 * dt; }
      }
      if (st.main >= 2) for (const q of R.players) {
        if (q === p || !q.down || q.gone) continue;
        const d = Math.hypot(p.x - q.x, p.y - q.y);
        if (d < 62 || d > AIDE) continue;
        // en vue : tout droit ; derrière un mur : par les couloirs (le champ de flux mène au héros debout le plus proche)
        let tx = p.x, ty = p.y;
        if (!World.los(q.x, q.y, p.x, p.y)) {
          const t = tuile(q.x, q.y), k = World.nivT(t);
          if (World.dist[t] > 16) continue;
          let n = World.nextT[t];
          if (World.nivT(n) !== k) n = World.versNiv(n, k);
          tx = (n % GW + 0.5) * TILE; ty = ((n / GW | 0) + 0.5) * TILE;
        }
        const dx = tx - q.x, dy = ty - q.y, l = Math.hypot(dx, dy) || 1;
        q.x += dx / l * 130 * dt; q.y += dy / l * 130 * dt;
        World.collide(q, q.r);
      }
    }
  }
  const AIDE = 420;
  // vitesse de relève à distance (1 = un héros à côté) pour un héros à terre
  function releve(p) {
    for (const q of R.players) if (q !== p && q.cls === 'medium' && !q.down && !q.gone && q.st.main >= 3) { const d = dist2(q.x, q.y, p.x, p.y); if (d >= 80 * 80 && d < AIDE * AIDE) return 0.8; }
    return 0;
  }
  // part des coups reçus tant qu'il tient des zombies devant lui
  const bouclier = p => p.cls === 'medium' && p.tenus.length ? 1 - p.st.chair : 1;

  /* ---------- réseau ---------- */
  // identifiants (16 bits) des zombies en l'air : [tenus, les autres]
  function enAir() {
    if (!present()) return null;
    const a = [], b = [];
    for (const z of R.zombies) if (z.air && !z.dead) (z.air === TENU ? a : b).push(z.id & 0xffff);
    return a.length + b.length ? [a, b] : null;
  }
  function recevoirAir(av) {
    for (const z of R.zombies) if (z.air) z.air = 0;
    if (!av) return;
    for (const id of av[0]) { const z = R.zmap.get(id); if (z) z.air = TENU; }
    for (const id of av[1]) { const z = R.zmap.get(id); if (z) z.air = APES; }
  }
  const emballer = p => [p.nTenus, r1(p.poidsTenu), r1(p.tenueT), r1(p.saisieCd), r1(p.puitsCd), r1(p.apesCd), p.acides];
  function deballer(p, b) { [p.nTenus, p.poidsTenu, p.tenueT, p.saisieCd, p.puitsCd, p.apesCd, p.acides] = b; }

  /* ---------- effets (rejoués chez l'invité) ---------- */
  const LILAS = '190,150,255';
  FX.saisie = (pid, n) => {
    const p = R.players[pid];
    if (!audible(p.x, p.y)) return;
    FX.ring(p.x, p.y, 0, TAU, 90, 0.3, LILAS);
    if (p.local) addText(p.x, p.y - 36, n + (n > 1 ? ' zombies' : ' zombie'), '#d9c2ff', 1.05, 0.7);
    Sfx.whirl();
  };
  FX.lance = (pid, ang, n) => {
    const p = R.players[pid];
    p.muzzle = 0.18;
    if (!audible(p.x, p.y)) return;
    FX.ring(p.x, p.y, ang, 1.5, 200, 0.28, LILAS);
    Sfx.push(); shakeAt(p.x, p.y, Math.min(7, 2 + n * 0.4));
  };
  FX.choc = (x, y, r) => {
    if (!audible(x, y)) return;
    for (let i = 0; i < 7; i++) particle(x, y, rand(-190, 190), rand(-190, 190), rand(0.25, 0.5), rand(2, 4), i % 2 ? '#8a8272' : '#7a1216', i % 2 ? undefined : 'blood');
    R.decals.push({ x, y, r: r * 1.1, rot: Math.random() * TAU, a: 0.7, kind: 'blood' });
    Sfx.thump();
  };
  FX.apes = (x, y, r, dur) => {
    R.fx.push({ kind: 'apes', x, y, r, t: 0, dur });
    if (audible(x, y)) { Sfx.ult(); shakeAt(x, y, 5); }
  };
  FX.retombe = (x, y, r) => {
    R.fx.push({ kind: 'boom', x, y, r, t: 0, dur: 0.45, color: LILAS });
    if (audible(x, y)) { Sfx.boom(); shakeAt(x, y, 11); }
  };

  /* ---------- dessin ---------- */
  function dessinerPuits(vis) {
    for (const u of R.puits) {
      if (!vis(u.x, u.y, u.r)) continue;
      const k = clamp(Math.min(u.t / 0.4, (u.max - u.t) / 0.25), 0, 1);
      ctx.save(); ctx.translate(u.x, u.y);
      const g = ctx.createRadialGradient(0, 0, 0, 0, 0, u.r);
      g.addColorStop(0, 'rgba(20,6,40,' + 0.85 * k + ')'); g.addColorStop(0.16, 'rgba(60,24,110,' + 0.5 * k + ')'); g.addColorStop(1, 'rgba(120,70,200,0.03)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, u.r, 0, TAU); ctx.fill();
      ctx.lineWidth = 2;
      for (let i = 0; i < 6; i++) {   // bras de spirale qui se resserrent
        ctx.strokeStyle = 'rgba(' + LILAS + ',' + 0.4 * k + ')';
        ctx.beginPath();
        for (let s = 0; s <= 14; s++) { const f = s / 14, a = i * TAU / 6 + f * 2.6 - R.t * 3.2, r = u.r * (1 - f * 0.92); ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r); }
        ctx.stroke();
      }
      ctx.restore();
    }
  }
  // un effet « apesanteur » en cours (appelé par drawFx)
  function dessinerApes(f) {
    const k = f.t / f.dur, a = Math.min(1, f.t * 5, (f.dur - f.t) * 4);
    ctx.strokeStyle = 'rgba(' + LILAS + ',' + 0.6 * a + ')'; ctx.lineWidth = 2; ctx.setLineDash([12, 9]); ctx.lineDashOffset = -R.t * 40;
    ctx.beginPath(); ctx.arc(f.x, f.y, f.r * Math.min(1, 0.4 + k * 6), 0, TAU); ctx.stroke(); ctx.setLineDash([]);
    ctx.fillStyle = 'rgba(' + LILAS + ',' + 0.07 * a + ')'; ctx.fill();
  }
  // Les zombies en l'air, au-dessus des autres, et les fils qui les relient au Médium.
  function dessinerAir(vis) {
    if (!present()) return;
    const zs = R.zombies;
    for (const p of R.players) {
      if (p.cls !== 'medium' || p.gone || p.down || !p.nTenus) continue;
      ctx.lineWidth = 1.4; ctx.strokeStyle = 'rgba(' + LILAS + ',0.35)'; ctx.beginPath();
      let n = 0;
      for (const z of zs) if (z.air === TENU && !z.dead && n < 24) { n++; const mx = (p.x + z.x) / 2 + Math.sin(R.t * 5 + z.id) * 9, my = (p.y + z.y - (z.h || 0)) / 2 + Math.cos(R.t * 4 + z.id) * 9; ctx.moveTo(p.x, p.y); ctx.quadraticCurveTo(mx, my, z.x, z.y - (z.h || 0)); }
      ctx.stroke();
    }
    for (const z of zs) {
      if (z.dead || !(z.air || z.h) || !vis(z.x, z.y, z.r * 3)) continue;
      const h = (z.h || 0) + (z.air === APES ? Math.sin(R.t * 3 + z.id) * 4 : 0), y = z.y - h;
      if (z.air) { ctx.fillStyle = 'rgba(' + LILAS + ',0.28)'; ctx.beginPath(); ctx.arc(z.x, y, z.r * 1.35, 0, TAU); ctx.fill(); }
      const set = Sprites.zombies[z.type][z.variant], t = spriteTourne(z.flash > 0 ? set.white : set.normal, z.angle + Math.sin(R.t * 7 + z.id) * 0.25), e = 1 + h / 220;
      ctx.drawImage(t, z.x - t.width * e / 2, y - t.height * e / 2, t.width * e, t.height * e);
    }
  }
  function caillou(x, y, r, rot, i) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(rot);
    ctx.fillStyle = i % 3 === 1 ? '#7d6a58' : i % 3 === 2 ? '#6c7078' : '#8b8478'; ctx.strokeStyle = '#2b2620'; ctx.lineWidth = 1.2;
    ctx.beginPath();
    for (let k = 0; k < 6; k++) { const a = k * TAU / 6, q = r * (0.78 + 0.3 * ((k * 7 + i * 3) % 5) / 4); ctx.lineTo(Math.cos(a) * q, Math.sin(a) * q); }
    ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.restore();
  }
  function dessinerDebris(vis) {
    for (const p of R.players) {
      if (p.cls !== 'medium' || p.gone || p.down) continue;
      for (const b of p.deb) {
        if (!vis(b.x, b.y, 30)) continue;
        if (b.e) {
          ctx.strokeStyle = 'rgba(' + LILAS + ',0.45)'; ctx.lineWidth = 5; ctx.lineCap = 'round';
          ctx.beginPath(); ctx.moveTo(b.x - b.vx * 0.022, b.y - b.vy * 0.022); ctx.lineTo(b.x, b.y); ctx.stroke(); ctx.lineCap = 'butt';
        }
        ctx.globalAlpha = b.e || pret(p, b) ? 1 : 0.5;
        caillou(b.x, b.y, 7, b.rot, b.i);
        ctx.globalAlpha = 1;
      }
      for (let i = 0; i < p.acides; i++) {
        const a = -p.debAng * 1.3 + i * TAU / p.acides, x = p.x + Math.cos(a) * 46, y = p.y + Math.sin(a) * 46;
        ctx.fillStyle = 'rgba(150,220,50,0.9)'; ctx.beginPath(); ctx.arc(x, y, 5.5, 0, TAU); ctx.fill();
        ctx.fillStyle = '#e6ff8a'; ctx.beginPath(); ctx.arc(x - 1.5, y - 1.5, 2, 0, TAU); ctx.fill();
      }
    }
  }
  // Le héros (le contexte est déjà placé sur lui) : manteau sombre à capuche, mains levées, regard lilas.
  function dessinerHeros(p) {
    const vol = p.dash ? 1 : 0, tient = p.nTenus > 0, geste = p.muzzle > 0 ? 7 : tient ? 5 : 0;
    if (vol) { ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.beginPath(); ctx.ellipse(8, 26, 15, 11, 0, 0, TAU); ctx.fill(); ctx.translate(0, -14); ctx.scale(1.12, 1.12); }
    const halo = ctx.createRadialGradient(0, 0, 8, 0, 0, tient || vol ? 34 : 25);
    halo.addColorStop(0, 'rgba(' + LILAS + ',' + (tient || vol ? 0.55 : 0.34) + ')'); halo.addColorStop(1, 'rgba(' + LILAS + ',0)');
    ctx.fillStyle = halo; ctx.beginPath(); ctx.arc(0, 0, tient || vol ? 34 : 25, 0, TAU); ctx.fill();
    ctx.rotate(p.angle);
    const pas = p.moving && !vol ? Math.sin(p.walkPhase) * 2 : 0;
    // manteau qui flotte derrière
    ctx.fillStyle = '#4b3380'; ctx.strokeStyle = '#1a0f2e'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(4, -13); ctx.quadraticCurveTo(-14, -17 - pas, -20, -8 + pas); ctx.quadraticCurveTo(-15, 0, -20, 8 + pas); ctx.quadraticCurveTo(-14, 17 - pas, 4, 13); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#7a56b8'; ctx.beginPath(); ctx.ellipse(-1, 0, 9, 13, 0, 0, TAU); ctx.fill();
    // bras et mains ouvertes
    ctx.strokeStyle = '#7a56b8'; ctx.lineWidth = 5;
    ctx.beginPath(); ctx.moveTo(0, 11); ctx.lineTo(9 + geste, 12); ctx.moveTo(0, -11); ctx.lineTo(9 + geste, -12); ctx.stroke();
    for (const s of [-1, 1]) {
      ctx.fillStyle = 'rgba(' + LILAS + ',' + (tient ? 0.75 : 0.35) + ')'; ctx.beginPath(); ctx.arc(12 + geste, 12 * s, tient ? 6.5 : 5, 0, TAU); ctx.fill();
      ctx.fillStyle = '#e3c3a4'; ctx.beginPath(); ctx.arc(11 + geste, 12 * s, 3.4, 0, TAU); ctx.fill();
    }
    // capuche et regard
    const hg = ctx.createRadialGradient(-2, -3, 1, 0, 0, 11);
    hg.addColorStop(0, '#a884e0'); hg.addColorStop(1, '#5a3d92');
    ctx.fillStyle = hg; ctx.beginPath(); ctx.arc(0, 0, 10.5, 0, TAU); ctx.fill(); ctx.strokeStyle = '#170d28'; ctx.lineWidth = 1.5; ctx.stroke();
    ctx.fillStyle = '#150c22'; ctx.beginPath(); ctx.ellipse(4.5, 0, 4.2, 6.6, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = tient || p.muzzle > 0 ? '#ffffff' : '#d9c2ff';
    ctx.beginPath(); ctx.arc(5.5, -2.7, 1.5, 0, TAU); ctx.arc(5.5, 2.7, 1.5, 0, TAU); ctx.fill();
  }

  return { TENU, VOL, APES, vieRef, debut, viser, apercu, debris, enLAir, attirer, updateHeros, releve, bouclier, lacher, enAir, recevoirAir, emballer, deballer,
    dessinerPuits, dessinerApes, dessinerAir, dessinerDebris, dessinerHeros };
})();
