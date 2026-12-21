'use strict';
/* LE DERNIER REMPART — interface de l'Invocateur : caméra libre et main de cartes (HTML par-dessus le jeu).
   Glisser une carte : sur le terrain = invoquer, sur une carte identique = fusionner, sur la poubelle = jeter.
   Un simple clic sélectionne la carte ; un clic sur le terrain l'invoque alors. Clic droit sur une carte = la jeter. */

const InvUI = (() => {
  const $ = s => document.querySelector(s);
  let box, hand, trash, version = -1, drag = null, sel = null, last = performance.now();
  const ptr = { x: 0, y: 0, surJeu: false };
  const api = { msg: null };
  // En ligne, l'invité ne décide pas : il vérifie le geste puis l'envoie à l'hôte (sa main se met à jour à l'état suivant).
  const invite = () => R && R.mode === 'guest';
  const carteDe = id => R.inv.main.find(c => c.id === id);
  function fusion(a, b) {
    if (!invite()) return Cartes.fusionner(a, b);
    const err = Cartes.peutFusionner(carteDe(a), carteDe(b));
    if (!err) Net.send({ t: 'c', run: R.seed, a: 'f', id: a, id2: b });
    return err;
  }
  function jeter(id) { if (invite()) Net.send({ t: 'c', run: R.seed, a: 'j', id }); else Cartes.defausser(id); }
  function invoquer(id, x, y) {
    if (!invite()) return Cartes.invoquer(id, x, y);
    const c = carteDe(id);
    if (!c) return 'Carte introuvable';
    if (R.inv.charges <= 0) return 'Invocation en recharge : ' + Math.ceil(R.inv.invocT) + ' s';
    if (!Cartes.peutPoser(c, x, y)) return c.fam === 'mur' ? 'Impossible de construire ici' : 'Endroit inaccessible';
    Net.send({ t: 'c', run: R.seed, a: 'p', id, x: Math.round(x), y: Math.round(y) });
    R.inv.charges--;   // en attendant la réponse de l'hôte
    return '';
  }

  const actif = () => R && R.role === 'inv' && R.inv && document.body.classList.contains('in-game');
  const monde = (sx, sy) => ({ x: (sx - VW / 2) / zoom + R.cam.x, y: (sy - VH / 2) / zoom + R.cam.y });
  const dire = txt => { api.msg = { txt, t: 2.4 }; Sfx.empty(); };
  const baseZoom = () => clamp(Math.sqrt(VW * VH) / 800, 0.6, 1.2);

  /* ---------- au doigt : glisser = déplacer la caméra, pincer = zoom, toucher = poser la carte choisie ---------- */
  const doigts = new Map();
  let geste = null;
  function doigtPose(e) {
    if (e.pointerType !== 'touch' || !actif() || Game.paused) return;
    doigts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (doigts.size === 1) geste = { x0: e.clientX, y0: e.clientY, cx: R.cam.x, cy: R.cam.y, bouge: false };
    else if (doigts.size === 2) {
      const [a, b] = [...doigts.values()];
      geste = { pince: Math.max(20, Math.hypot(a.x - b.x, a.y - b.y)), z: R.inv.zoomMul, bouge: true };
    }
  }
  function doigtBouge(e) {
    if (!doigts.has(e.pointerId) || !geste) return;
    doigts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (geste.pince && doigts.size >= 2) {
      const [a, b] = [...doigts.values()];
      R.inv.zoomMul = clamp(geste.z * Math.hypot(a.x - b.x, a.y - b.y) / geste.pince, 0.5, 1.7);
      zoom = baseZoom() * R.inv.zoomMul;
      return;
    }
    if (geste.pince) return;
    const dx = e.clientX - geste.x0, dy = e.clientY - geste.y0;
    if (!geste.bouge && Math.hypot(dx, dy) > 10) geste.bouge = true;
    if (geste.bouge) aller(geste.cx - dx / zoom, geste.cy - dy / zoom);
  }
  function doigtLeve(e) {
    if (!doigts.has(e.pointerId)) return;
    doigts.delete(e.pointerId);
    if (doigts.size === 1) {   // fin du pincement : le doigt restant reprend le déplacement
      const [d] = [...doigts.values()];
      geste = { x0: d.x, y0: d.y, cx: R.cam.x, cy: R.cam.y, bouge: true };
    } else if (doigts.size === 0) {
      if (geste && !geste.bouge && e.type === 'pointerup' && actif()) toucher(e.clientX, e.clientY);
      geste = null;
    }
  }

  // clic de souris ou toucher bref sur le terrain : mini-carte, grande carte, ou poser la carte choisie
  function toucher(x, y) {
    const m = minimapRect();
    if (bigMap) {
      const ms = Math.min(VW, VH) * 0.82, mx = (VW - ms) / 2, my = (VH - ms) / 2;
      if (x > mx && x < mx + ms && y > my && y < my + ms) aller((x - mx) / ms * WORLD, World.haut(World.nivDe(R.cam.y)) + (y - my) / ms * WORLD);
      bigMap = false;
      return;
    }
    if (x > m.x && x < m.x + m.s && y > m.y && y < m.y + m.s) { aller((x - m.x) / m.s * WORLD, World.haut(World.nivDe(R.cam.y)) + (y - m.y) / m.s * WORLD); return; }
    if (sel) { const w = monde(x, y); poser(sel, w.x, w.y); }
  }

  function init() {
    box = $('#inv-ui'); hand = $('#inv-hand'); trash = $('#inv-trash');
    canvas.addEventListener('pointerdown', doigtPose);
    window.addEventListener('pointerup', doigtLeve);
    window.addEventListener('pointercancel', doigtLeve);
    $('#inv-cible').addEventListener('click', () => { if (actif()) { recentrer(); Sfx.click(); } });
    $('#inv-haut').addEventListener('click', () => { if (actif()) niveau(1); });
    $('#inv-bas').addEventListener('click', () => { if (actif()) niveau(-1); });
    window.addEventListener('pointermove', e => {
      ptr.x = e.clientX; ptr.y = e.clientY; ptr.surJeu = e.target === canvas;
      doigtBouge(e);
      if (drag) bougerDrag(e);
      else if (sel && actif()) R.inv.viser = ptr.surJeu ? Object.assign({ id: sel }, monde(e.clientX, e.clientY)) : null;
    });
    window.addEventListener('pointerup', e => { if (drag) lacher(e); });
    window.addEventListener('keydown', e => {
      if (!actif()) return;
      if (e.code === 'Escape' && (drag || sel)) { annuler(); e.stopImmediatePropagation(); }
    }, true);
    canvas.addEventListener('wheel', e => {
      if (!actif() || Game.paused) return;
      e.preventDefault(); e.stopImmediatePropagation();
      R.inv.zoomMul = clamp(R.inv.zoomMul * (e.deltaY > 0 ? 0.88 : 1.14), 0.5, 1.7);
    }, { passive: false, capture: true });
    canvas.addEventListener('mousedown', e => {
      if (!actif() || Game.paused || e.button !== 0) return;
      toucher(e.clientX, e.clientY);
    });
    requestAnimationFrame(boucle);
  }

  // la caméra reste dans son niveau (la ville en a quatre) ; k : un autre niveau
  function aller(x, y, k) {
    const b = World.haut(k === undefined ? World.nivDe(R.cam.y) : k);
    R.cam.x = clamp(x, 0, WORLD); R.cam.y = clamp(y, b, b + WORLD);
  }
  function recentrer() {
    const ps = R.players.filter(p => !p.gone && !p.down);
    const l0 = ps.length ? ps : R.players, k = World.nivDe(l0[0].y), l = l0.filter(p => World.nivDe(p.y) === k);
    aller(l.reduce((s, p) => s + p.x, 0) / l.length, l.reduce((s, p) => s + p.y, 0) / l.length, k);
  }
  // monter (+1) ou descendre (−1) d'un niveau, au même endroit
  function niveau(sens) {
    const nb = World.nivDe(R.cam.y), i = NIV_ORDRE.indexOf(nb) + sens;
    if (NIV < 2 || i < 0 || i >= NIV_ORDRE.length) return;
    R.cam.y += (NIV_ORDRE[i] - nb) * BANDE * TILE;
    Sfx.click();
  }

  /* ---------- caméra ---------- */
  let espace = false, touche = false;
  function camera(dt) {
    zoom = baseZoom() * R.inv.zoomMul;
    if (R.t < 0.05) recentrer();
    let mx = 0, my = 0;
    if (keys.KeyW || keys.ArrowUp) my -= 1;
    if (keys.KeyS || keys.ArrowDown) my += 1;
    if (keys.KeyA || keys.ArrowLeft) mx -= 1;
    if (keys.KeyD || keys.ArrowRight) mx += 1;
    // souris au bord de l'écran (pas en bas quand on vise la main de cartes)
    const E = 16;
    if (ptr.surJeu && !bigMap && !touchMode) {   // au doigt, on fait glisser le terrain à la place
      if (ptr.x < E) mx -= 1; else if (ptr.x > VW - E) mx += 1;
      if (ptr.y < E) my -= 1; else if (ptr.y > VH - E) my += 1;
    }
    const sp = 1000 / zoom;
    if (mx || my) aller(R.cam.x + mx * sp * dt, R.cam.y + my * sp * dt);
    if (keys.Space && !espace) recentrer();
    espace = !!keys.Space;
    // R / Page haut : monter d'un niveau ; F / Page bas : descendre
    const h = keys.KeyR || keys.PageUp, b = keys.KeyF || keys.PageDown;
    if ((h || b) && !touche) niveau(h ? 1 : -1);
    touche = !!(h || b);
    // l'aperçu suit la caméra quand on fait défiler
    if (R.inv.viser && (drag || sel)) Object.assign(R.inv.viser, monde(ptr.x, ptr.y));
  }

  /* ---------- main de cartes ---------- */
  function etoiles(r) { return '★'.repeat(r) + '<span class="vide">' + '★'.repeat(4 - r) + '</span>'; }
  function dessinerMain() {
    const I = R.inv;
    version = I.version;
    hand.innerHTML = '';
    for (const c of I.main) {
      const C = carte(c);
      const el = document.createElement('div');
      el.className = 'inv-carte fam-' + c.fam + ' rang-' + c.rang + (c.id === sel ? ' choisie' : '') + (c.neuve ? ' neuve' : '');
      el.dataset.id = c.id;
      const max = I.st.rangMax[c.fam];
      el.title = C.nom + ' — ' + C.texte + (c.rang < max ? '\nFusionnez avec une carte identique pour obtenir le rang ' + (c.rang + 1) + '.'
        : c.rang < 4 ? "\nRang " + (c.rang + 1) + " à débloquer dans l'arbre." : '');
      el.innerHTML = '<div class="ic">' + C.icone + '</div><div class="nm">' + C.nom + '</div><div class="rg">' + etoiles(c.rang) + '</div><div class="fm">' + FAMILLES[c.fam].nom + '</div>';
      el.addEventListener('pointerdown', e => saisir(e, c.id, el));
      el.addEventListener('contextmenu', e => { e.preventDefault(); jeter(c.id); if (sel === c.id) sel = null; });
      hand.appendChild(el);
    }
    for (let k = I.main.length; k < I.mainMax; k++) hand.appendChild(Object.assign(document.createElement('div'), { className: 'inv-carte vide' }));
  }

  function saisir(e, id, el) {
    if (e.button !== 0 || Game.paused) return;
    e.preventDefault();
    const ghost = el.cloneNode(true);
    ghost.classList.add('fantome');
    document.body.appendChild(ghost);
    drag = { id, el, ghost, x0: e.clientX, y0: e.clientY, bouge: false };
    el.classList.add('tenue');
    bougerDrag(e);
  }

  function sous(e) {
    drag.ghost.style.display = 'none';
    const t = document.elementFromPoint(e.clientX, e.clientY);
    drag.ghost.style.display = '';
    return t;
  }

  function bougerDrag(e) {
    if (Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) > 6) drag.bouge = true;
    drag.ghost.style.left = e.clientX + 'px'; drag.ghost.style.top = e.clientY + 'px';
    const t = sous(e);
    const cible = t && t.closest ? t.closest('.inv-carte[data-id]') : null;
    hand.querySelectorAll('.inv-carte').forEach(c => c.classList.remove('fusion', 'refus'));
    if (cible && +cible.dataset.id !== drag.id) {
      const a = R.inv.main.find(c => c.id === drag.id), b = R.inv.main.find(c => c.id === +cible.dataset.id);
      cible.classList.add(!Cartes.peutFusionner(a, b) ? 'fusion' : 'refus');
    }
    trash.classList.toggle('vise', !!(t && t.closest && t.closest('#inv-trash')));
    drag.ghost.classList.toggle('sur-terrain', t === canvas);
    R.inv.viser = t === canvas ? Object.assign({ id: drag.id }, monde(e.clientX, e.clientY - decalage(e))) : null;
  }

  function lacher(e) {
    const d = drag; drag = null;
    d.ghost.remove(); d.el.classList.remove('tenue');
    R.inv.viser = null;
    trash.classList.remove('vise');
    hand.querySelectorAll('.inv-carte').forEach(c => c.classList.remove('fusion', 'refus'));
    if (!d.bouge) { sel = sel === d.id ? null : d.id; version = -1; return; }   // simple clic : sélection
    const t = document.elementFromPoint(e.clientX, e.clientY);
    const cible = t && t.closest ? t.closest('.inv-carte[data-id]') : null;
    if (cible && +cible.dataset.id !== d.id) {
      const err = fusion(d.id, +cible.dataset.id);
      if (err) dire(err);
    } else if (t && t.closest && t.closest('#inv-trash')) jeter(d.id);
    else if (t === canvas) { const w = monde(e.clientX, e.clientY - decalage(e)); poser(d.id, w.x, w.y); }
    if (sel === d.id && !R.inv.main.some(c => c.id === d.id)) sel = null;
  }

  // au doigt, la carte se pose 60 px au-dessus du doigt (sinon le doigt cache l'endroit)
  function decalage(e) { return e.pointerType === 'touch' ? 60 : 0; }

  function poser(id, x, y) {
    const err = invoquer(id, x, y);
    if (err) dire(err); else { sel = null; R.inv.viser = null; }
  }

  function annuler() {
    if (drag) { drag.ghost.remove(); drag.el.classList.remove('tenue'); drag = null; }
    sel = null; if (R && R.inv) R.inv.viser = null; version = -1;
  }

  /* ---------- boucle ---------- */
  function boucle(now) {
    requestAnimationFrame(boucle);
    const dt = Math.min(0.1, (now - last) / 1000); last = now;
    const on = actif() && !R.over;
    if (box.hidden === on) { box.hidden = !on; if (!on) annuler(); }
    if (!on) return;
    if (api.msg) api.msg.t -= dt;
    if (!Game.paused) camera(dt);
    if (R.inv.version !== version && !drag) dessinerMain();
    box.classList.toggle('recharge', R.inv.charges <= 0);
    // les niveaux de la ville
    const nv = $('#inv-niv'), ville = NIV > 1;
    if (nv.hidden === ville) nv.hidden = !ville;
    if (ville) {
      const nb = World.nivDe(R.cam.y), i = NIV_ORDRE.indexOf(nb);
      if (nv.dataset.nb !== String(nb)) { nv.dataset.nb = nb; $('#inv-niv-nom').textContent = NIV_NOMS[nb]; $('#inv-haut').disabled = i >= NIV_ORDRE.length - 1; $('#inv-bas').disabled = i <= 0; }
    }
  }

  api.init = init;
  return api;
})();
