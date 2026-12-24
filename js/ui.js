'use strict';
/* LE DERNIER REMPART (repris de HORDE) — menus, arbre de compétences, sauvegarde. */

const Save = (() => {
  const blank = () => ({
    v: 1, souls: 0, cls: 'samurai',
    levels: { samurai: {}, soldier: {}, major: {}, medium: {}, invocateur: {} },
    best: { samurai: 0, soldier: 0, major: 0, medium: 0, invocateur: 0 },
    equipe: {},   // qui accompagne chaque classe (coéquipier IA, ou duo de héros pour l'Invocateur)
    totals: { kills: 0, runs: 0, souls: 0 },
    settings: { volume: 0.6, muted: false, dmgNumbers: true, shake: true, autoAim: false, autoAttack: false },
  });
  /* Plusieurs parties nommées (une par coéquipier, par exemple).
     La première garde l'ancienne clé : une progression existante devient « Ma partie ».
     Les réglages (son, visée…) suivent le joueur d'une partie à l'autre. */
  const PROFILES_KEY = 'dernier-rempart-profiles-v1';
  const MAIN = 'main';
  const keyOf = id => (id === MAIN ? SAVE_KEY : SAVE_KEY + ':' + id);
  const cleanName = (name, fallback) => String(name || '').replace(/\s+/g, ' ').trim().slice(0, 24) || fallback;
  let index = { active: MAIN, list: [{ id: MAIN, name: 'Ma partie', created: Date.now() }] };
  let data = blank();
  let dirty = false;

  function readJSON(key) {
    try { const raw = localStorage.getItem(key); return raw ? JSON.parse(raw) : null; } catch (e) { return null; }
  }
  function writeJSON(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch (e) { return false; /* stockage indisponible */ }
  }
  function normalize(d) {
    const b = blank();
    if (!d || typeof d !== 'object') return b;
    const out = Object.assign(b, d);
    out.levels = Object.assign(blank().levels, d.levels || {});
    out.best = Object.assign(blank().best, d.best || {});
    out.totals = Object.assign(blank().totals, d.totals || {});
    out.settings = Object.assign(blank().settings, d.settings || {});
    return out;
  }
  function load() {
    const ix = readJSON(PROFILES_KEY);
    if (ix && Array.isArray(ix.list) && ix.list.length) index = ix;
    if (!index.list.some(p => p.id === index.active)) index.active = index.list[0].id;
    data = normalize(readJSON(keyOf(index.active)));
    signature = signer();
  }
  // On ne prévient le compte que si la progression a vraiment changé (pas à chaque fermeture d'onglet).
  let signature = '';
  function signer() { return JSON.stringify(Object.assign({}, data, { lastPlayed: 0 })) + JSON.stringify(index); }
  const localCopie = () => { try { return localStorage.getItem(keyOf(index.active)) !== null; } catch (e) { return false; } };
  // silencieux = vrai : ne prévient pas le compte (utilisé par l'envoi en ligne lui-même)
  function save(silencieux) {
    // Rien de neuf : on n'écrit pas. Sinon un vieil onglet qu'on ferme passait pour « plus récent » et SaveGuard
    // refusait ensuite, en silence, tout ce que l'onglet de la partie voulait enregistrer.
    if (!dirty && signer() === signature && localCopie()) return;
    data.lastPlayed = Date.now();
    if (writeJSON(keyOf(index.active), data)) dirty = false;
    writeJSON(PROFILES_KEY, index);
    const sig = signer();
    if (sig !== signature) { signature = sig; if (!silencieux && typeof Compte !== 'undefined') Compte.modifie(); }
  }
  // remet à zéro la partie en cours (son nom et les réglages sont gardés)
  function reset() { const settings = data.settings; data = blank(); data.settings = settings; save(); }
  // toutes les parties remises à zéro (progression d'un autre compte sur cet appareil)
  function resetAll() {
    for (const p of index.list) try { localStorage.removeItem(keyOf(p.id)); } catch (e) { /* navigation privée */ }
    const settings = data.settings;
    index = { active: MAIN, list: [{ id: MAIN, name: 'Ma partie', created: Date.now() }] };
    data = blank(); data.settings = settings; save(true);
  }

  function list() {
    return index.list.map(p => {
      const d = p.id === index.active ? data : normalize(readJSON(keyOf(p.id)));
      return { id: p.id, name: p.name, active: p.id === index.active, best: d.best, souls: d.souls, runs: d.totals.runs,
        lastPlayed: d.lastPlayed || p.created };
    });
  }
  function create(name) {
    const id = 'p' + Date.now().toString(36) + Math.floor(Math.random() * 1296).toString(36);
    index.list.push({ id, name: cleanName(name, 'Partie ' + (index.list.length + 1)), created: Date.now() });
    const fresh = blank(); fresh.settings = Object.assign({}, data.settings);
    writeJSON(keyOf(id), fresh);
    writeJSON(PROFILES_KEY, index);
    return id;
  }
  function switchTo(id) {
    if (!index.list.some(p => p.id === id) || id === index.active) return;
    save();                                   // on range la partie en cours
    const settings = data.settings;
    index.active = id;
    data = normalize(readJSON(keyOf(id)));
    data.settings = Object.assign({}, settings);
    save();
  }
  function rename(id, name) {
    const p = index.list.find(x => x.id === id);
    if (!p) return;
    p.name = cleanName(name, p.name);
    writeJSON(PROFILES_KEY, index);
  }
  function remove(id) {
    if (index.list.length <= 1) return;       // il reste toujours au moins une partie
    try { localStorage.removeItem(keyOf(id)); } catch (e) { /* navigation privée */ }
    index.list = index.list.filter(p => p.id !== id);
    if (index.active === id) {
      const settings = data.settings;
      index.active = index.list[0].id;
      data = normalize(readJSON(keyOf(index.active)));
      data.settings = settings;
    }
    save();
  }

  setInterval(() => { if (dirty) save(); }, 4000);
  return {
    load, save, reset, resetAll, list, create, switchTo, rename, remove,
    get d() { return data; },
    get activeName() { const p = index.list.find(x => x.id === index.active); return p ? p.name : 'Ma partie'; },
    get count() { return index.list.length; },
    addSouls(n) { data.souls += n; data.totals.souls += n; dirty = true; },
    markDirty() { dirty = true; },
  };
})();

const UI = (() => {
  const $ = s => document.querySelector(s);
  const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html !== undefined) e.innerHTML = html; return e; };
  const nf = n => Math.floor(n).toLocaleString('fr-FR');

  let screen = 'menu';
  let treeCls = 'samurai';
  let sousArbre = 'major';   // le Major a cinq arbres : celui qui est affiché
  let selected = null;
  let view = { x: 0, y: 0, s: 1 };
  const UX = 132, UY = 128, PAD = 90;

  function setScreen(name) {
    screen = name;
    document.querySelectorAll('.screen').forEach(s => s.classList.toggle('show', s.id === 'scr-' + name));
    document.body.classList.toggle('in-game', name === 'game' || name === 'pause');
    $('#touch').classList.toggle('show', name === 'game' && Game.touchMode);
    if (name === 'menu') renderMenu();
    if (name === 'tree') renderTree(true);
    if (name === 'coop') { sendHello(); renderCoop(); }
    if (name === 'saves') renderSaves();
    if (name === 'compte') renderCompte();
    if (name === 'menu') compteChange();
    // de retour au menu, on rend la barre du téléphone : le plein écran ne sert que pendant la partie
    if (name === 'menu' && Game.touchMode && document.fullscreenElement) document.exitFullscreen().catch(() => {});
  }

  /* ---------------- Menu principal ---------------- */
  // Quatre héros, deux par partie (le troisième rôle est l'Invocateur).
  const HEROS = ['samurai', 'soldier', 'major', 'medium'];
  const NOM_COURT = { samurai: 'le Rōnin', soldier: 'le Soldat', major: 'le Major', medium: 'le Médium' };
  const DUOS = [];
  HEROS.forEach((a, i) => HEROS.slice(i + 1).forEach(b => DUOS.push([a, b])));
  function choixEquipe(cls) {
    if (cls === 'invocateur') return DUOS.map(x => ({ v: x.join('+'), t: NOM_COURT[x[0]] + ' et ' + NOM_COURT[x[1]] }));
    return HEROS.filter(h => h !== cls).map(h => ({ v: h, t: NOM_COURT[h] }));
  }
  function equipeDe(cls) {
    const o = choixEquipe(cls), v = Save.d.equipe && Save.d.equipe[cls];
    return o.some(x => x.v === v) ? v : o[0].v;
  }
  const majuscule = t => t.charAt(0).toUpperCase() + t.slice(1);

  function renderMenu() {
    const d = Save.d;
    $('#carte').value = d.carte === 'ville' ? 'ville' : 'labyrinthe';
    const eq = $('#equipe');
    eq.innerHTML = '';
    for (const x of choixEquipe(d.cls)) { const o = el('option'); o.value = x.v; o.textContent = majuscule(x.t) + ' (IA)'; eq.appendChild(o); }
    eq.value = equipeDe(d.cls);
    $('#equipe-lbl').textContent = d.cls === 'invocateur' ? 'Héros à protéger :' : 'Votre coéquipier :';
    $('#menu-souls').textContent = nf(d.souls);
    $('#menu-profile').textContent = Save.activeName;
    for (const cls of ['samurai', 'soldier', 'major', 'medium', 'invocateur']) {
      const card = document.querySelector('.class-card[data-cls="' + cls + '"]');
      card.classList.toggle('sel', d.cls === cls);
      card.querySelector('.best').textContent = d.best[cls] ? 'Record : vague ' + d.best[cls] : 'Jamais joué';
      card.querySelector('.spent').textContent = TREES[cls] ? nf(spentSouls(cls)) + ' âmes investies' : 'Arbre à venir (étape 4)';
    }
    $('#btn-play').innerHTML = '▶ Jouer<span class="grand"> (l\'IA joue ' + (d.cls === 'invocateur' ? 'les deux héros' : "l'autre héros") + ')</span>';
    // téléphone : les cartes de classe sont réduites à une icône et un nom, le texte de celle qu'on a choisie s'affiche dessous
    const choisie = document.querySelector('.class-card[data-cls="' + d.cls + '"]');
    $('#classe-choisie').innerHTML = ['tag', 'desc', 'meta'].map(c => '<p class="' + c + '">' + choisie.querySelector('.' + c).innerHTML + '</p>').join('');
    // départ
    const sel = $('#start-wave');
    sel.innerHTML = '';
    const best = d.best[d.cls] || 0;
    const opts = [1];
    for (let w = 5; w <= best; w += 5) opts.push(w);
    for (const w of opts) {
      const o = el('option'); o.value = w; o.textContent = 'Vague ' + w; sel.appendChild(o);
    }
    sel.value = opts[opts.length - 1] > 1 && d.lastStart && opts.includes(d.lastStart) ? d.lastStart : 1;
    $('#start-row').style.display = opts.length > 1 ? '' : 'none';
    $('#totals').textContent = d.totals.runs ? d.totals.runs + ' parties · ' + nf(d.totals.kills) + ' zombies abattus' : '';
    // indice : peut-on acheter quelque chose ?
    $('#btn-tree').classList.toggle('glow', !!TREES[d.cls] && canBuyAny(d.cls));
  }

  function spentSouls(cls) {
    const lv = Save.d.levels[cls];
    let tot = 0;
    for (const n of TREES[cls].nodes) for (let l = 0; l < (lv[n.id] || 0); l++) tot += nodeCost(n, l);
    return tot;
  }

  function canBuyAny(cls) {
    const lv = Save.d.levels[cls];
    return TREES[cls].nodes.some(n => nodeState(cls, n, lv) === 'buy');
  }

  /* ---------------- Parties enregistrées ---------------- */
  function openSaves(from) {
    $('#scr-saves').dataset.from = from || 'menu';
    setScreen('saves');
  }
  function renderSaves() {
    const box = $('#saves-list');
    box.innerHTML = '';
    const items = Save.list().sort((a, b) => (b.active - a.active) || (b.lastPlayed - a.lastPlayed));
    for (const p of items) {
      const best = [p.best.samurai ? 'Rōnin vague ' + p.best.samurai : '', p.best.soldier ? 'Soldat vague ' + p.best.soldier : '', p.best.major ? 'Major vague ' + p.best.major : '', p.best.medium ? 'Médium vague ' + p.best.medium : ''].filter(Boolean).join(' · ') || 'Jamais jouée';
      const when = p.lastPlayed ? new Date(p.lastPlayed).toLocaleDateString('fr-FR') : '';
      const it = el('div', 'save-item' + (p.active ? ' active' : ''));
      const main = el('div', 'si-main');
      const name = el('div', 'si-name'); name.textContent = p.name;
      if (p.active) name.appendChild(el('span', 'si-badge', 'EN COURS'));
      const meta = el('div', 'si-meta');
      meta.textContent = best + ' · 👻 ' + nf(p.souls) + ' âmes' + (when ? ' · jouée le ' + when : '');
      main.append(name, meta);
      const btns = el('div', 'si-btns');
      if (!p.active) {
        const b = el('button', 'btn small primary', 'Choisir');
        b.onclick = () => { Sfx.init(); Sfx.click(); Save.switchTo(p.id); applySettings(); renderSaves(); };
        btns.appendChild(b);
      }
      const rn = el('button', 'btn small', 'Renommer');
      rn.onclick = () => { const v = prompt('Nouveau nom de la partie :', p.name); if (v !== null) { Save.rename(p.id, v); renderSaves(); } };
      btns.appendChild(rn);
      if (Save.count > 1) {
        const del = el('button', 'btn small ghost danger', 'Supprimer');
        del.onclick = () => {
          if (!confirm('Supprimer la partie « ' + p.name + ' » ? Ses âmes, arbres et records seront perdus (une copie de secours est gardée un moment).')) return;
          Save.remove(p.id); applySettings(); renderSaves();
        };
        btns.appendChild(del);
      }
      it.append(main, btns);
      box.appendChild(it);
    }
  }
  function createSave() {
    const input = $('#save-new-name');
    const id = Save.create(input.value);
    input.value = '';
    Save.switchTo(id);
    applySettings();
    Sfx.init(); Sfx.buy();
    renderSaves();
  }

  /* ---------------- Compte du vaisseau ---------------- */
  function compteChange() {
    if (screen === 'compte') renderCompte();
    const chip = $('#compte-chip');
    if (!chip) return;
    if (Compte.connecte) {
      chip.hidden = false;
      chip.innerHTML = '🧑‍🚀 <b></b> <span>' + (Compte.enAttente ? '⏳ envoi en attente' : '☁️ sauvegardé en ligne') + '</span>';
      chip.querySelector('b').textContent = Compte.pseudo;
    } else if (Compte.etat === 'sans-compte') {
      chip.hidden = false; chip.innerHTML = '🧪 Essai local sans compte <span>se connecter</span>';
    } else chip.hidden = true;
  }
  function renderCompte() {
    const box = $('#compte-corps'), e = Compte.etat;
    const attente = { demarrage: 'Connexion au vaisseau…', synchro: 'Récupération de votre progression…', connexion: 'Connexion…', rechargement: 'Progression récupérée, rechargement…' };
    if (attente[e]) { box.innerHTML = '<p class="compte-attente">' + attente[e] + '</p>'; return; }
    if (e === 'connecte') {
      box.innerHTML = '<p>Connecté en tant que <b class="ps"></b>.</p><p class="compte-note">Votre progression (âmes, arbres, records) est gardée sur votre accès au vaisseau, sur tous vos appareils.</p>'
        + (Compte.message ? '<p class="compte-msg"></p>' : '')
        + '<div class="compte-btns"><button class="btn primary big" id="c-jouer">▶ Continuer</button><button class="btn" id="c-sortir">Se déconnecter</button></div>';
      box.querySelector('.ps').textContent = Compte.pseudo;
      if (Compte.message) box.querySelector('.compte-msg').textContent = Compte.message;
      $('#c-jouer').onclick = () => { if (invitation) rejoindreInvitation(); else setScreen('menu'); };
      $('#c-sortir').onclick = () => Compte.deconnexion();
      return;
    }
    box.innerHTML = (invitation ? '<p><b>Vous êtes invité dans une partie.</b> Connectez-vous : vous la rejoindrez aussitôt, et votre progression sera gardée.</p>' : '')
      + '<p class="compte-note">Pour jouer, connectez-vous avec votre <b>accès au vaisseau « Coincés en orbite »</b> : le même e-mail et le même mot de passe que sur le site du vaisseau.</p>'
      + (Compte.message ? '<p class="compte-msg"></p>' : '')
      + (e === 'injoignable' ? '' : '<form id="c-form" class="compte-form"><label>E-mail<input type="email" name="email" required autocomplete="email"></label>'
        + '<label>Mot de passe<input type="password" name="pass" required autocomplete="current-password"></label>'
        + '<button class="btn primary big">Se connecter</button></form>')
      + '<p class="compte-liens">Pas encore d\'accès, ou mot de passe oublié ? <a href="' + Compte.VAISSEAU_URL + '" target="_blank" rel="noopener">Rendez-vous au vaisseau</a> (terminal, « Mon accès »).</p>'
      + (Compte.local ? '<button class="btn ghost small" id="c-local">🧪 Jouer sans compte (essai local, rien n\'est envoyé)</button>' : '');
    if (Compte.message) box.querySelector('.compte-msg').textContent = Compte.message;
    const f = $('#c-form');
    if (f) f.onsubmit = ev => { ev.preventDefault(); const d = new FormData(f); Sfx.init(); Compte.connexion(String(d.get('email')).trim(), String(d.get('pass'))); };
    const l = $('#c-local');
    if (l) l.onclick = () => Compte.jouerSansCompte();
  }

  /* ---------------- Partie ---------------- */
  function startGame() {
    if (!Compte.peutJouer) { setScreen('compte'); return; }
    Sfx.init();
    const d = Save.d;
    const startWave = parseInt($('#start-wave').value, 10) || 1;
    d.lastStart = startWave;
    d.totals.runs++;
    Save.save();
    // Seul : le joueur incarne un héros, l'IA joue l'autre (avec l'arbre du joueur pour ce héros).
    // Invocateur : l'IA joue les deux héros, le joueur les protège avec ses cartes.
    const seed = (Math.random() * 2147483647) | 0, carte = d.carte === 'ville' ? 'ville' : 'labyrinthe';
    if (d.cls === 'invocateur') {
      Game.newRun({ mode: 'solo', seed, startWave, role: 'inv', me: 0, invLevels: d.levels.invocateur, carte,
        players: equipeDe('invocateur').split('+').map(h => ({ cls: h, levels: d.levels[h], ai: true })) });
    } else {
      const mate = equipeDe(d.cls);
      Game.newRun({ mode: 'solo', seed, startWave, invLevels: d.levels.invocateur, carte,
        players: [{ cls: d.cls, levels: d.levels[d.cls] }, { cls: mate, levels: d.levels[mate], ai: true }], me: 0 });
    }
    buildTouchButtons();
    pleinEcran();
    setScreen('game');
  }

  // Sur téléphone : plein écran et paysage pendant la partie (Android ; l'iPhone ne le permet pas, il garde la barre d'adresse).
  function pleinEcran() {
    if (!Game.touchMode || document.fullscreenElement || !document.documentElement.requestFullscreen) return;
    document.documentElement.requestFullscreen({ navigationUI: 'hide' })
      .then(() => window.screen.orientation && window.screen.orientation.lock && window.screen.orientation.lock('landscape').catch(() => {}))
      .catch(() => {});
  }

  // « Quitter l'appli » (appli installée sur Android) : on enregistre, on quitte le plein écran, puis on ferme.
  // Si le téléphone refuse la fermeture, on dit comment sortir ; la partie en pause est toujours là.
  async function quitterAppli() {
    Save.save();
    const attente = ms => new Promise(r => setTimeout(r, ms));
    try { await Promise.race([Compte.envoyerMaintenant(), attente(1500)]); } catch (e) { /* hors ligne : la copie locale partira au prochain lancement */ }
    if (document.fullscreenElement) await document.exitFullscreen().catch(() => {});
    window.close();
    await attente(600);
    if (!document.hidden) $('#sortie').hidden = false;
  }

  /* ---------------- Salon en ligne à trois ----------------
     Trois rôles : Rōnin, Soldat, Invocateur. Places : 0 = l'hôte, 1 et 2 = les invités. Un rôle sans joueur est tenu par l'IA
     (avec l'arbre de l'hôte pour ce rôle). Chaque joueur garde ses âmes et ses arbres. */
  const NET_VERSION = 18;   // 12 : bulle de la tourelle et brèches ; 13 : le Major et sa troupe ; 14 : ses ordres ; 15 : les deux ordres sur R ; 16 : la ville ; 17 : tir multiple sur toutes les armes ; 18 : le Médium
  // Deux héros sur quatre par partie : coop.roles[r] = place du joueur, 'ia', ou 'absent' (les héros qui ne jouent pas)
  const ROLES = ['samurai', 'soldier', 'major', 'medium', 'invocateur'];
  const NOM_ROLE = { samurai: 'Le Rōnin', soldier: 'Le Soldat', major: 'Le Major', medium: 'Le Médium', invocateur: "L'Invocateur" };
  const duoActif = r => HEROS.filter(h => r && r[h] !== undefined && r[h] !== 'absent');
  const coop = { role: null, place: 0, roles: null, peers: {}, status: '', busy: false };
  // rôle tenu par une place (null : aucun)
  const roleDe = place => coop.roles ? ROLES.find(r => coop.roles[r] === place) || null : null;
  const myCoopCls = () => roleDe(coop.place) || Save.d.cls;
  const humains = () => [0, ...Object.keys(coop.peers).map(Number).filter(k => coop.peers[k].here)].sort();

  function coopStatus(msg) { coop.status = msg || ''; if (screen === 'coop') renderCoop(); }

  // l'hôte garde son rôle préféré ; chaque invité prend le premier rôle libre ; le reste est à l'IA
  function repartir() {
    const r = coop.roles || {};
    const hs = humains();
    let duo = duoActif(r);
    if (duo.length !== 2) duo = Save.d.cls === 'invocateur' ? equipeDe('invocateur').split('+') : [Save.d.cls, equipeDe(Save.d.cls)];
    const res = { invocateur: 'ia' };
    for (const h of HEROS) res[h] = duo.includes(h) ? 'ia' : 'absent';
    for (const h of hs) { const old = ROLES.find(x => r[x] === h); if (old && res[old] === 'ia') res[old] = h; }
    if (!ROLES.some(x => res[x] === 0)) res[ROLES.includes(Save.d.cls) && res[Save.d.cls] === 'ia' ? Save.d.cls : ROLES.find(x => res[x] === 'ia')] = 0;
    for (const h of hs) if (!ROLES.some(x => res[x] === h)) { const libre = ROLES.find(x => res[x] === 'ia'); if (libre) res[libre] = h; }
    coop.roles = res;
  }

  // L'hôte change les deux héros de la partie : celui qui sort cède sa place (joueur ou IA) à celui qui entre.
  function changerDuo(duo) {
    const avant = duoActif(coop.roles);
    const sort = avant.filter(h => !duo.includes(h)), entre = duo.filter(h => !avant.includes(h));
    entre.forEach((h, i) => { coop.roles[h] = coop.roles[sort[i]]; coop.roles[sort[i]] = 'absent'; });
    sendCfg(); renderCoop();
  }
  // Un joueur prend un rôle libre : tenu par l'IA, ou héros absent (il remplace alors son héros, ou celui de l'IA). Vrai si accordé.
  function prendreRole(place, role) {
    const r = coop.roles, ancien = roleDe(place);
    if (r[role] === 'ia') { r[role] = place; if (ancien) r[ancien] = 'ia'; return true; }
    if (r[role] !== 'absent') return false;
    if (HEROS.includes(ancien)) { r[ancien] = 'absent'; r[role] = place; return true; }
    const ia = HEROS.find(h => r[h] === 'ia');
    if (!ia) return false;
    r[ia] = 'absent'; r[role] = place;
    if (ancien) r[ancien] = 'ia';
    return true;
  }

  // clic sur un rôle : il passe au joueur suivant, qui laisse son ancien rôle à l'ancien titulaire (ou à l'IA)
  function tournerRole(role) {
    const hs = humains(), cur = coop.roles[role];
    const i = hs.indexOf(cur);
    const next = hs[(i + 1) % hs.length];
    if (next === cur) return;
    const ancien = roleDe(next);
    coop.roles[role] = next;
    if (ancien) coop.roles[ancien] = cur;
    sendCfg(); renderCoop();
  }

  function nomPlace(place) {
    if (place === 'ia') return '🤖 IA';
    if (place === 'absent') return 'Ne joue pas';
    if (place === coop.place) return '🧑 Vous';
    if (place === 0) return '👑 Hôte' + (coop.hostName ? ' (' + coop.hostName + ')' : '');
    const p = coop.peers[place];
    return '👤 ' + ((p && p.name) || 'Coéquipier ' + place);
  }

  function renderCoop() {
    const inRoom = !!coop.role;
    $('#coop-profile').textContent = Save.activeName;
    $('#coop-idle').hidden = inRoom;
    $('#coop-room').hidden = !inRoom;
    $('#btn-coop-host').disabled = coop.busy;
    $('#btn-coop-join').disabled = coop.busy;
    $('#coop-status').textContent = coop.status;
    $('#btn-coop-back').textContent = inRoom ? 'Quitter le salon' : '← Retour';
    if (!inRoom) return;
    $('#coop-code-show').textContent = Net.code || '';
    const isHost = coop.role === 'host';
    // deux héros et un Invocateur par partie : à trois joueurs, l'un d'eux tient donc toujours l'Invocateur (équilibrage voulu par Aurélien)
    const nb = coop.roles ? ROLES.filter(r => typeof coop.roles[r] === 'number').length : 1;
    $('#coop-nombre').textContent = nb >= 3 ? '3 joueurs sur 3 · l\'un de vous tient l\'Invocateur' : nb + ' joueur' + (nb > 1 ? 's' : '') + ' sur 3 · encore ' + (3 - nb) + ' place' + (nb < 2 ? 's' : '') + ', avec le même code';
    const box = $('#coop-roles');
    box.innerHTML = '';
    for (const r of ROLES) {
      const who = coop.roles ? coop.roles[r] : 'ia';
      const d = el('button', 'role' + (who === coop.place ? ' me' : '') + (who === 'ia' ? ' wait' : '') + (who === 'absent' ? ' absent' : ''));
      d.innerHTML = '<div class="portrait ' + r + '">' + (r === 'invocateur' ? '🃏' : '') + '</div><b></b><span></span>';
      d.querySelector('b').textContent = NOM_ROLE[r];
      d.querySelector('span').textContent = nomPlace(who);
      if (isHost && who === 'absent') { d.title = 'Prendre ce héros'; d.onclick = () => { Sfx.click(); if (prendreRole(0, r)) { sendCfg(); renderCoop(); } }; }
      else if (isHost) { d.title = 'Cliquer pour donner ce rôle à un autre joueur'; d.onclick = () => { Sfx.click(); tournerRole(r); }; }
      else if (who === 'ia' || who === 'absent') {
        // un invité prend lui-même un rôle libre (tenu par l'IA) ; son ancien rôle revient à l'IA
        d.classList.add('libre'); d.title = 'Prendre ce rôle';
        d.onclick = () => { Sfx.click(); Net.send({ t: 'role', version: NET_VERSION, r }); };
      } else d.disabled = true;
      box.appendChild(d);
    }
    $('#coop-host-ctl').hidden = !isHost;
    $('#coop-guest-tip').hidden = isHost;
    $('#coop-share').hidden = !isHost;
    if (isHost) {
      $('#btn-coop-start').disabled = false;
      const duo = $('#coop-duo');
      duo.innerHTML = '';
      for (const x of DUOS) { const o = el('option'); o.value = x.join('+'); o.textContent = majuscule(NOM_COURT[x[0]]) + ' et ' + NOM_COURT[x[1]]; duo.appendChild(o); }
      duo.value = duoActif(coop.roles).join('+');
      const sel = $('#coop-wave'), cur = sel.value;
      sel.innerHTML = '';
      const best = Save.d.best[roleDe(0)] || 0;
      for (const w of [1].concat(Array.from({ length: Math.floor(best / 5) }, (_, i) => (i + 1) * 5))) {
        const o = el('option'); o.value = w; o.textContent = 'Vague ' + w; sel.appendChild(o);
      }
      if ([...sel.options].some(o => o.value === cur)) sel.value = cur;
    }
  }

  const monNom = () => (typeof Compte !== 'undefined' && Compte.pseudo) || 'Joueur';
  function sendHello() { if (coop.role === 'guest') Net.send({ t: 'hello', version: NET_VERSION, levels: Save.d.levels, name: monNom() }); }
  function sendCfg() {
    if (coop.role !== 'host') return;
    const names = {}; for (const k in coop.peers) names[k] = coop.peers[k].name;
    for (const k of Net.places) Net.send({ t: 'cfg', version: NET_VERSION, roles: coop.roles, place: k, hostName: monNom(), names }, k);
  }

  // Pas de partie en ligne sans compte : les âmes de l'invité ne seraient gardées que dans ce navigateur.
  let invitation = null;   // code du lien ?join=CODE, en attente de la connexion
  function rejoindreInvitation() {
    const code = invitation; invitation = null;
    $('#coop-code').value = code; setScreen('coop'); coopJoin(code);
  }

  function coopHost() {
    Sfx.init();
    coop.busy = true; coopStatus('Création du salon…');
    Net.host().then(() => {
      coop.busy = false; coop.role = 'host'; coop.place = 0; coop.peers = {}; coop.roles = null; repartir();
      coopStatus('Donnez ce code à vos coéquipiers (deux au plus). Les rôles sans joueur sont tenus par l\'IA.');
    }).catch(e => { coop.busy = false; coop.role = null; coopStatus(e.message); });
  }

  function coopJoin(code) {
    if (!Compte.peutJouer) { invitation = String(code || '').trim().toUpperCase() || null; setScreen('compte'); return; }
    Sfx.init();
    pleinEcran();   // la partie de l'invité démarre sur un message de l'hôte : le plein écran doit être demandé ici, au toucher
    coop.busy = true; coopStatus('Connexion…');
    Net.join(code).then(() => {
      coop.busy = false; coop.role = 'guest'; coop.roles = null;
      sendHello();
      coopStatus('Connecté ! L\'hôte répartit les rôles et lance la partie.');
    }).catch(e => { coop.busy = false; coop.role = null; coopStatus(e.message); });
  }

  function coopLeave() {
    Net.close();
    coop.role = null; coop.peers = {}; coop.roles = null; coop.status = ''; coop.place = 0;
  }

  function coopStart() {
    if (coop.role !== 'host') return;
    repartir();
    const levelsDe = role => { const w = coop.roles[role]; return w === 0 || w === 'ia' ? Save.d.levels[role] || {} : ((coop.peers[w] && coop.peers[w].levels) || {})[role] || {}; };
    const cfg = {
      t: 'start', version: NET_VERSION, seed: (Math.random() * 2147483647) | 0, startWave: parseInt($('#coop-wave').value, 10) || 1,
      roles: coop.roles,
      players: duoActif(coop.roles).map(h => ({ cls: h, levels: levelsDe(h), ai: coop.roles[h] === 'ia', place: coop.roles[h] })),
      invLevels: levelsDe('invocateur'), carte: $('#coop-carte').value === 'ville' ? 'ville' : 'labyrinthe',
    };
    for (const k of Net.places) Net.send(Object.assign({}, cfg, { place: k }), k);
    runCoop('host', cfg, 0);
  }

  // Lance la partie en ligne pour cette machine (place 0 = hôte).
  function runCoop(mode, cfg, place) {
    Sfx.init();
    if (Game.R) Game.quitRun();
    Save.d.totals.runs++;
    Save.save();
    const role = ROLES.find(r => cfg.roles[r] === place) || cfg.players[0].cls;
    const me = Math.max(0, cfg.players.findIndex(p => p.cls === role));   // l'Invocateur suit le premier héros
    Game.newRun({ mode, seed: cfg.seed, startWave: cfg.startWave, players: cfg.players, me, role: role === 'invocateur' ? 'inv' : 'heros',
      invLevels: cfg.invLevels, invAI: cfg.roles.invocateur === 'ia', places: cfg.roles, carte: cfg.carte });
    buildTouchButtons();
    pleinEcran();
    setScreen('game');
  }

  function bindNet() {
    Net.handlers = {
      onOpen: place => {
        if (Net.role !== 'host') return;
        coop.peers[place] = { here: false, levels: {}, name: '' };
        coopStatus('Un coéquipier arrive… vérification de sa version.');
        Sfx.crate();
      },
      onData: (m, place) => {
        if (!m || typeof m !== 'object') return;
        if ((m.t === 'hello' || m.t === 'cfg' || m.t === 'start') && m.version !== NET_VERSION) {
          coopStatus('Versions différentes : actualisez le jeu sur tous les appareils, puis recréez le salon.');
          if (coop.role === 'host') Net.kick(place);
          return;
        }
        if (m.t === 'hello' && coop.role === 'host') {
          coop.peers[place] = { here: true, levels: m.levels || {}, name: String(m.name || '').slice(0, 20) };
          repartir(); sendCfg();
          coopStatus(humains().length === 3 ? 'Salon complet. Lancez quand vous êtes prêts !' : 'Coéquipier connecté. Lancez quand vous êtes prêts (l\'IA tient les rôles libres).');
          if (screen === 'coop') renderCoop();
        } else if (m.t === 'role' && coop.role === 'host') {
          // un invité demande un rôle : accordé s'il est libre (tenu par l'IA)
          if (ROLES.includes(m.r) && coop.roles && humains().includes(place) && prendreRole(place, m.r)) Sfx.click();
          sendCfg(); renderCoop();
        } else if (m.t === 'cfg' && coop.role === 'guest') {
          coop.roles = m.roles; coop.place = m.place; coop.hostName = m.hostName;
          coop.peers = {}; for (const k in m.names || {}) coop.peers[k] = { here: true, name: m.names[k] };
          if (screen === 'coop') renderCoop();
        } else if (m.t === 'start' && coop.role === 'guest') runCoop('guest', m, m.place);
        else Game.netMessage(m, place);
      },
      onClose: place => {
        if (coop.role === 'guest') { Game.peerLeft(0); coopLeave(); coopStatus('Connexion avec l\'hôte perdue.'); return; }
        delete coop.peers[place];
        Game.peerLeft(place);
        if (coop.role === 'host') {
          if (!Game.R) { repartir(); sendCfg(); }
          coopStatus('Un coéquipier s\'est déconnecté. Le salon reste ouvert avec le même code ; l\'IA reprend son rôle.');
        }
      },
    };
  }

  function endGame(sum) {
    const d = Save.d;
    const isRecord = sum.wave > (d.best[sum.cls] || 0);
    d.best[sum.cls] = Math.max(d.best[sum.cls] || 0, sum.wave);
    d.totals.kills += sum.kills;
    Save.save();
    Compte.envoyerMaintenant();
    $('#over-title').textContent = sum.victory ? 'Le rempart a tenu : ' + MAX_WAVES + ' vagues repoussées !' : 'Les deux héros sont tombés à la vague ' + sum.wave;
    $('#over-stats').innerHTML =
      '<div><b>' + sum.wave + '</b><span>vague atteinte' + (isRecord ? ' · <em>record !</em>' : '') + '</span></div>' +
      '<div><b>' + nf(sum.kills) + '</b><span>zombies abattus' + (sum.coop && sum.cls !== 'invocateur' ? ' (dont ' + nf(sum.myKills) + ' par vous)' : '') + '</span></div>' +
      '<div><b>' + nf(sum.souls) + '</b><span>âmes récoltées</span></div>' +
      '<div><b>' + Math.floor(sum.time / 60) + ' min ' + String(Math.floor(sum.time % 60)).padStart(2, '0') + '</b><span>de survie</span></div>' +
      '<div><b>' + (sum.level || 1) + '</b><span>niveau atteint</span></div>' +
      '<div><b>×' + nf(sum.combo || 0) + '</b><span>meilleur carnage</span></div>';
    lastCoop = !!sum.online;
    $('#btn-over-again').textContent = lastCoop ? '👥 Retour au salon' : '↻ Rejouer';
    $('#over-souls').textContent = nf(d.souls);
    $('#over-tip').textContent = tipFor(sum);
    $('#btn-over-tree').classList.toggle('glow', !!TREES[sum.cls] && canBuyAny(sum.cls));
    Game.quitRun();
    setScreen('over');
  }

  let lastCoop = false;
  function tipFor(sum) {
    const tips = sum.cls === 'samurai' ? [
      'Même les coups de sabre consomment du Ki : améliorez Réservoir de Ki, Souffle et Maîtrise pour tenir la cadence.',
      'Le labyrinthe n\'a aucun cul-de-sac : regardez la carte (Tab), le rouge indique d\'où vient la horde, et gardez toujours une sortie.',
      'Les reliques violettes valent le détour : Fureur, Nova ou Glaciation peuvent retourner une vague entière.',
      'Le dernier rang de chaque compétence coûte très cher mais offre un bond de puissance massif (comme l\'arrêt total du temps pour la Stase).',
      'Moisson de Ki rend de l\'énergie à chaque zombie tué : indispensable face aux grandes hordes.',
      'Le Pas du vent rend invulnérable pendant le bond : parfait pour franchir une brèche envahie.',
    ] : sum.cls === 'major' ? [
      'La recharge part dès l\'invocation : si elle est plus courte que la durée, vous avez plusieurs exemplaires à la fois.',
      'Réserves cumule les recharges : gardez vos invocations pour la brèche la plus dangereuse et lancez-les d\'un coup.',
      'Les gardiens ferment le couloir par où arrive la vague : deux suffisent à le boucher, les soldats tirent par-dessus.',
      'R lance la troupe à l\'assaut, R encore la rappelle près de vous. Lâchez-la quand la horde est contenue, rappelez-la avant d\'être débordé.',
      'Autorité ne compte que si la troupe se bat près de vous (350 px) : restez au milieu du groupe.',
      'Le soigneur relève les héros à terre, même vous.',
      'Chaque invocation s\'améliore à part : mieux vaut deux arbres solides que quatre arbres timides.',
    ] : sum.cls === 'medium' ? [
      'Un zombie lancé frappe selon sa propre vie : une Brute vaut mieux que quatre Rôdeurs, surtout contre un boss.',
      'Dos à un couloir, lancez vers le mur : ceux qui s\'y écrasent perdent une grosse part de leur vie.',
      'Tant que vous tenez des zombies, vos débris s\'arrêtent : saisissez, visez, lancez.',
      'Le puits de gravité tasse la horde : posez-le juste avant la grenade du Soldat, le napalm ou votre propre lancer.',
      'Un Gonflé lancé dans la foule est une bombe : avec Bombe vivante, il ne blesse plus les héros.',
      'Dans la ville, depuis une passerelle, lancez-les par-dessus le bord : la chute fait le reste.',
      'Vous êtes le plus fragile des héros : la Lévitation sort d\'un encerclement, l\'Apesanteur l\'arrête.',
    ] : [
      'Vous commencez avec très peu de munitions lourdes : utilisez le pistolet et cherchez vite les caisses dans les ruines !',
      'Dans un couloir, la horde se tasse : le fusil à pompe, le lance-flammes et les grenades (qui passent par-dessus les murs) y font des ravages.',
      'Enchaîner les victimes sans pause fait grimper le Carnage : jusqu\'à deux fois plus d\'âmes.',
      'Le dernier rang de chaque compétence demande énormément d\'âmes mais transforme radicalement son efficacité.',
      'Le Radar indique les caisses hors de l\'écran pour planifier vos déplacements dans le labyrinthe.',
      'La roulade rend invulnérable : utilisez-la pour sortir d\'une maison encerclée.',
    ];
    return '💡 ' + tips[(Math.random() * tips.length) | 0];
  }

  /* ---------------- Commandes tactiles ---------------- */
  function buildTouchButtons() {
    const box = $('#touch-btns');
    box.innerHTML = '';
    boutonsLarg = 0;
    const R = Game.R;
    if (!R || R.role === 'inv') return;   // l'Invocateur n'a pas de pouvoirs de héros : ses cartes suffisent
    const me = R.players[R.me], st = me.st;
    const defs = [];
    if (me.cls === 'samurai') {
      defs.push({ a: 'secondary', icon: '✋', name: 'Poussée' });
      if (st.dash) defs.push({ a: 'mobility', icon: '🍃', name: 'Bond' });
      if (st.stasis) defs.push({ a: 'special', icon: '⏳', name: 'Stase' });
      if (st.ult) defs.push({ a: 'ultimate', icon: '⚔️', name: 'Tempête' });
    } else if (me.cls === 'major') {
      TROUPES.forEach((D, i) => { if (st.troupe[i].ok) defs.push({ a: 'w' + i, icon: D.icone, name: D.nom }); });
      defs.push({ a: 'ordre', icon: '🛡️', name: 'Prudence' });   // un seul bouton : il bascule d'un ordre à l'autre
      if (st.ecran) defs.push({ a: 'secondary', icon: '🔰', name: 'Écran' });
      if (st.roll) defs.push({ a: 'mobility', icon: '💨', name: 'Repli' });
      if (st.fumigene) defs.push({ a: 'special', icon: '🌫️', name: 'Fumée' });
    } else if (me.cls === 'medium') {
      defs.push({ a: 'secondary', icon: '✊', name: 'Saisir' });   // devient « Lancer » tant qu'il tient des zombies
      if (st.roll) defs.push({ a: 'mobility', icon: '🪶', name: 'Léviter' });
      if (st.puits) defs.push({ a: 'special', icon: '🌀', name: 'Puits' });
      if (st.apes) defs.push({ a: 'ultimate', icon: '🌌', name: 'Apesant.' });
    } else {
      if (st.grenades) defs.push({ a: 'secondary', icon: '🧨', name: 'Grenade' });
      if (st.roll) defs.push({ a: 'mobility', icon: '🤸', name: 'Roulade' });
      if (st.adren) defs.push({ a: 'special', icon: '💉', name: 'Adré.' });
      if (st.turret) defs.push({ a: 'ultimate', icon: '🗼', name: 'Tourelle' });
      defs.push({ a: 'swap', icon: '🔄', name: 'Arme' });
    }
    for (const d of defs) {
      const b = el('button', 'tbtn', '<span class="ti">' + d.icon + '</span><span class="tn">' + d.name + '</span><span class="tc"></span>');
      b.dataset.a = d.a;
      const fire = e => { e.preventDefault(); e.stopPropagation(); Game.virtualPress(d.a); b.classList.add('down'); };
      let doigt = -1e9;   // un toucher est parfois suivi d'un clic simulé : il ne doit pas compter double (Saisir puis Lancer, ordres du Major)
      b.addEventListener('touchstart', e => { doigt = performance.now(); fire(e); }, { passive: false });
      b.addEventListener('touchend', () => b.classList.remove('down'));
      b.addEventListener('mousedown', e => { if (performance.now() - doigt > 700) fire(e); });
      b.addEventListener('mouseup', () => b.classList.remove('down'));
      box.appendChild(b);
    }
    placerBoutons();
  }

  // Autant de colonnes qu'il en faut pour que les boutons restent sous la mini-carte, quel que soit l'écran :
  // le Major en a huit, qui sortaient par le haut en portrait. Refait à chaque changement de taille (rotation).
  function placerBoutons() {
    const box = $('#touch-btns'), n = box.children.length;
    if (!n) { boutonsLarg = 0; return; }
    const bas = VH < 500, t = bas ? 58 : 68, e = bas ? 8 : 10, m = minimapRect();   // mêmes tailles que dans style.css
    const libre = VH - bords.b - (bas ? 14 : 90) - (m.y + m.s) - 10;
    const rangs = Math.max(1, Math.floor((libre + e) / (t + e)));
    const cols = Math.max(bas ? 2 : 1, Math.ceil(n / rangs));
    boutonsLarg = cols * t + (cols - 1) * e;
    box.style.width = boutonsLarg + 'px';
  }

  function updateTouchButtons() {
    const R = Game.R;
    if (!R || R.role === 'inv' || screen !== 'game' || !Game.touchMode) return;
    const p = R.players[R.me], st = p.st;
    document.querySelectorAll('#touch-btns .tbtn').forEach(b => {
      const a = b.dataset.a;
      let ready = true, txt = '';
      if (a === 'swap') return;
      if (p.cls === 'samurai') {
        const cost = a === 'secondary' ? st.push.cost : a === 'mobility' ? st.dash.cost : a === 'special' ? st.stasis.cost : st.ult.cost;
        ready = p.energy >= cost; txt = Math.round(cost);
        if (a === 'special' && p.stasisCd > 0) { ready = false; txt = Math.ceil(p.stasisCd) + ' s'; }
        if (a === 'ultimate' && p.ultCd > 0) { ready = false; txt = Math.ceil(p.ultCd) + ' s'; }
        if (a === 'secondary' && p.pushCd > 0) ready = false;
      } else if (p.cls === 'major') {
        if (a === 'ordre') { const A = p.ordre === 'assaut'; b.querySelector('.ti').textContent = A ? '⚔️' : '🛡️'; b.querySelector('.tn').textContent = A ? 'Assaut' : 'Prudence'; }
        if (a[0] === 'w') { const c = p.tr[+a[1]]; ready = c.n > 0; txt = ready ? (st.charges > 1 ? c.n : '') : Math.ceil(c.t); }
        if (a === 'mobility') { ready = p.rollCd <= 0; txt = ready ? '' : Math.ceil(p.rollCd); }
        if (a === 'secondary') { ready = p.ecranCd <= 0; txt = ready ? '' : Math.ceil(p.ecranCd); }
        if (a === 'special') { ready = p.fumCd <= 0; txt = ready ? '' : Math.ceil(p.fumCd); }
      } else if (p.cls === 'medium') {
        if (a === 'secondary') { const t = p.nTenus > 0; ready = t || p.saisieCd <= 0; txt = t ? p.nTenus : ready ? '' : Math.ceil(p.saisieCd); b.querySelector('.ti').textContent = t ? '🫱' : '✊'; b.querySelector('.tn').textContent = t ? 'Lancer' : 'Saisir'; }
        if (a === 'mobility') { ready = p.rollCd <= 0; txt = ready ? '' : Math.ceil(p.rollCd); }
        if (a === 'special') { ready = p.puitsCd <= 0; txt = ready ? '' : Math.ceil(p.puitsCd); }
        if (a === 'ultimate') { ready = p.apesCd <= 0; txt = ready ? '' : Math.ceil(p.apesCd); }
      } else {
        if (a === 'secondary') { ready = p.grenades > 0; txt = p.grenades; }
        if (a === 'mobility') { ready = p.rollCd <= 0; txt = ready ? '' : Math.ceil(p.rollCd); }
        if (a === 'special') { ready = p.adrenCd <= 0; txt = ready ? '' : Math.ceil(p.adrenCd); }
        if (a === 'ultimate') { ready = p.turretCd <= 0; txt = ready ? '' : Math.ceil(p.turretCd); }
      }
      b.classList.toggle('off', !ready);
      b.querySelector('.tc').textContent = txt;
    });
  }

  /* ---------------- Arbre de compétences ---------------- */
  function reqMet(n, lv) {
    return !n.req || n.req.every(([id, l]) => (lv[id] || 0) >= l);
  }
  function nodeState(cls, n, lv) {
    const l = lv[n.id] || 0;
    if (l >= n.max) return 'max';
    if (!reqMet(n, lv)) return 'locked';
    return Save.d.souls >= nodeCost(n, l) ? 'buy' : 'poor';
  }

  // Sous-onglets du Major (un arbre pour lui, un par invocation) ; les autres classes n'en ont pas.
  function renderSousArbres(T, lv) {
    const box = $('#tree-sous');
    box.hidden = !T.arbres;
    box.innerHTML = '';
    for (const a of T.arbres || []) {
      const ns = T.nodes.filter(n => n.arbre === a.id), tot = ns.reduce((s, n) => s + n.max, 0), pris = ns.reduce((s, n) => s + (lv[n.id] || 0), 0);
      const b = el('button', a.id === sousArbre ? 'sel' : '', a.icon + ' ' + a.name + '<small>' + pris + '/' + tot + '</small>');
      b.onclick = () => { sousArbre = a.id; selected = null; renderTree(true); };
      box.appendChild(b);
    }
  }

  function renderTree(recenter) {
    const entier = TREES[treeCls];
    renderSousArbres(entier, Save.d.levels[treeCls]);
    const T = entier.arbres ? { byId: entier.byId, nodes: entier.nodes.filter(n => n.arbre === sousArbre), branches: entier.branches.filter(b => b.arbre === sousArbre) } : entier;
    const lv = Save.d.levels[treeCls];
    $('#tree-souls').textContent = nf(Save.d.souls);
    document.querySelectorAll('.tree-tab').forEach(t => t.classList.toggle('sel', t.dataset.cls === treeCls));
    const inner = $('#tree-inner');
    inner.innerHTML = '';
    const maxX = Math.max(...T.nodes.map(n => n.x)), maxY = Math.max(...T.nodes.map(n => n.y));
    const w = maxX * UX + PAD * 2, h = maxY * UY + PAD * 2 + 30;
    inner.style.width = w + 'px'; inner.style.height = h + 'px';
    const pos = n => ({ x: PAD + n.x * UX, y: PAD + 30 + n.y * UY });
    // liens
    const svgNS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(svgNS, 'svg');
    svg.setAttribute('width', w); svg.setAttribute('height', h);
    for (const n of T.nodes) {
      if (!n.req) continue;
      for (const [id, l] of n.req) {
        const a = pos(T.byId[id]), b = pos(n);
        const line = document.createElementNS(svgNS, 'path');
        const my = (a.y + b.y) / 2;
        line.setAttribute('d', 'M' + a.x + ' ' + a.y + ' C' + a.x + ' ' + my + ' ' + b.x + ' ' + my + ' ' + b.x + ' ' + b.y);
        const ok = (lv[id] || 0) >= l;
        line.setAttribute('class', 'link' + (ok ? ' ok' : ''));
        svg.appendChild(line);
        if (!ok) {
          const t = document.createElementNS(svgNS, 'text');
          t.setAttribute('x', (a.x + b.x) / 2 + 4); t.setAttribute('y', my + 4);
          t.setAttribute('class', 'reqlbl');
          t.textContent = 'niv. ' + l;
          svg.appendChild(t);
        }
      }
    }
    inner.appendChild(svg);
    // titres de branches
    for (const br of T.branches) {
      const t = el('div', 'branch', br.name);
      t.style.left = (PAD + br.x * UX) + 'px'; t.style.top = (PAD - 40) + 'px';
      inner.appendChild(t);
    }
    // nœuds
    for (const n of T.nodes) {
      const p = pos(n);
      const l = lv[n.id] || 0;
      const state = nodeState(treeCls, n, lv);
      const b = el('button', 'node ' + state + (selected === n.id ? ' sel' : '') + (l > 0 ? ' owned' : ''),
        '<span class="ic">' + n.icon + '</span><span class="lv">' + l + '/' + n.max + '</span>');
      b.style.left = p.x + 'px'; b.style.top = p.y + 'px';
      b.title = n.name;
      b.dataset.id = n.id;
      const nm = el('div', 'nname', n.name);
      b.appendChild(nm);
      b.addEventListener('click', e => {
        if (drag.moved) return;
        if (e.shiftKey) { buy(n, true); return; }
        selected = n.id;
        renderTree(false);
      });
      inner.appendChild(b);
    }
    renderDetail();
    if (recenter) centerTree();
    poserFiche();
    applyView();
  }

  // Au doigt : la fiche reste dans la zone de l'arbre (elle défile si elle est longue), se ferme par ✕,
  // et l'arbre se décale quand elle couvre la compétence choisie.
  function poserFiche() {
    const box = $('#tree-detail'), vp = $('#tree-view');
    box.classList.toggle('vide', !selected);
    if (!Game.touchMode) { box.style.maxHeight = ''; return; }
    const bas = VH < 500, vh = vp.clientHeight;
    box.style.maxHeight = Math.max(150, Math.round(bas ? vh - 16 - bords.b : vh * 0.6)) + 'px';
    if (!selected) return;
    const dh = box.querySelector('.dh');
    if (dh) {
      const x = el('button', 'fermer', '✕');
      x.setAttribute('aria-label', 'Fermer');
      x.addEventListener('click', () => { selected = null; renderTree(false); });
      dh.appendChild(x);
    }
    const n = document.querySelector('.node[data-id="' + selected + '"]');
    if (!n) return;
    const b = box.getBoundingClientRect(), v = vp.getBoundingClientRect();
    const nx = v.left + view.x + parseFloat(n.style.left) * view.s, ny = v.top + view.y + parseFloat(n.style.top) * view.s, r = 50 * view.s;
    if (nx + r < b.left || nx - r > b.right || ny + r < b.top || ny - r > b.bottom) return;
    if (b.left - v.left > 130) view.x += v.left + (b.left - v.left) / 2 - nx;   // fiche à droite : la compétence passe à gauche
    else view.y += v.top + Math.max(46, (b.top - v.top) / 2) - ny;             // fiche en bas : elle remonte
  }

  function renderDetail() {
    const box = $('#tree-detail');
    const T = TREES[treeCls];
    const lv = Save.d.levels[treeCls];
    if (!selected || !T.byId[selected]) {
      box.innerHTML = '<div class="hint">Touchez une compétence pour voir ses effets.<br><small>' + (Game.touchMode ? 'Glisser : se déplacer · pincer : zoom'
        : 'Maj + clic : acheter directement · molette : zoom · glisser : se déplacer') + '</small></div>';
      return;
    }
    const n = T.byId[selected];
    const l = lv[n.id] || 0;
    const state = nodeState(treeCls, n, lv);
    let html = '<div class="dh"><span class="dic">' + n.icon + '</span><div><b>' + n.name + '</b><small>Niveau ' + l + ' / ' + n.max + '</small></div></div>';
    html += '<p>' + n.desc + '</p>';
    html += '<div class="fx"><span>Actuel</span>' + n.fx(l) + '</div>';
    const isUltNext = n.max > 1 && l === n.max - 1;
    if (l < n.max) html += '<div class="fx next"><span>' + (isUltNext ? '★ Rang ultime' : 'Suivant') + '</span>' + n.fx(l + 1) + '</div>';
    if (state === 'locked') {
      const miss = n.req.filter(([id, rl]) => (lv[id] || 0) < rl).map(([id, rl]) => T.byId[id].name + ' niv. ' + rl);
      html += '<div class="lock">🔒 Nécessite : ' + miss.join(', ') + '</div>';
    }
    if (l < n.max) {
      const c = nodeCost(n, l);
      html += '<button id="btn-buy" class="btn ' + (state === 'buy' ? 'primary' : '') + '" ' + (state === 'buy' ? '' : 'disabled') + '>' + (isUltNext ? '★ Rang ultime' : 'Améliorer') + ' — 👻 ' + nf(c) + '</button>';
      if (state === 'buy' && n.max - l > 1) html += '<button id="btn-buymax" class="btn small">Au maximum possible</button>';
    } else html += '<div class="maxed">★ Niveau maximum</div>';
    box.innerHTML = html;
    const bb = $('#btn-buy');
    if (bb) bb.addEventListener('click', () => buy(n, false));
    const bm = $('#btn-buymax');
    if (bm) bm.addEventListener('click', () => buy(n, true));
  }

  function buy(n, max) {
    const lv = Save.d.levels[treeCls];
    let bought = 0;
    do {
      const l = lv[n.id] || 0;
      if (l >= n.max || !reqMet(n, lv)) break;
      const c = nodeCost(n, l);
      if (Save.d.souls < c) break;
      Save.d.souls -= c;
      lv[n.id] = l + 1;
      bought++;
    } while (max);
    if (bought) {
      Sfx.init(); Sfx.buy();
      Save.save();
      selected = n.id;
      renderTree(false);
      const nodeEl = document.querySelector('.node[data-id="' + n.id + '"]');
      if (nodeEl) { nodeEl.classList.add('pop'); }
    } else { Sfx.init(); Sfx.empty(); }
  }

  function resetTree() {
    const spent = spentSouls(treeCls);
    if (!spent) return;
    if (!confirm('Réinitialiser l\'arbre de ' + CLASSES[treeCls].name + ' ? Les ' + nf(spent) + ' âmes investies seront entièrement rendues.')) return;
    Save.d.souls += spent;
    Save.d.levels[treeCls] = {};
    Save.save();
    selected = null;
    renderTree(false);
  }

  // déplacement et zoom de l'arbre
  const drag = { on: false, moved: false, sx: 0, sy: 0, vx: 0, vy: 0, pts: new Map(), pinch: null };
  function applyView() {
    $('#tree-inner').style.transform = 'translate(' + view.x + 'px,' + view.y + 'px) scale(' + view.s + ')';
  }
  function centerTree() {
    const vp = $('#tree-view');
    const inner = $('#tree-inner');
    const w = parseFloat(inner.style.width), h = parseFloat(inner.style.height);
    const vw = vp.clientWidth || window.innerWidth, vh = vp.clientHeight || window.innerHeight;
    // l'arbre en haut, lisible ; le panneau de détail reste en bas
    view.s = Math.max(Game.touchMode ? 0.8 : 0.62, Math.min(1, vw / w, (vh - 170) / h));   // au doigt : assez grand pour lire et toucher
    view.x = w * view.s < vw ? (vw - w * view.s) / 2 : 8;
    view.y = 4;
  }
  function bindTreeView() {
    const vp = $('#tree-view');
    vp.addEventListener('pointerdown', e => {
      drag.pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (drag.pts.size === 1) {
        drag.on = true; drag.moved = false;
        drag.sx = e.clientX; drag.sy = e.clientY; drag.vx = view.x; drag.vy = view.y;
      } else if (drag.pts.size === 2) {
        const [a, b] = [...drag.pts.values()];
        drag.pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), s: view.s, cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2, vx: view.x, vy: view.y };
        drag.moved = true;
      }
    });
    vp.addEventListener('pointermove', e => {
      if (!drag.pts.has(e.pointerId)) return;
      drag.pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (drag.pinch && drag.pts.size >= 2) {
        const [a, b] = [...drag.pts.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        const ns = Math.max(0.35, Math.min(1.6, drag.pinch.s * d / drag.pinch.d));
        const r = vp.getBoundingClientRect();
        const cx = drag.pinch.cx - r.left, cy = drag.pinch.cy - r.top;
        view.x = cx - (cx - drag.pinch.vx) * ns / drag.pinch.s;
        view.y = cy - (cy - drag.pinch.vy) * ns / drag.pinch.s;
        view.s = ns;
        applyView();
        return;
      }
      if (!drag.on) return;
      const dx = e.clientX - drag.sx, dy = e.clientY - drag.sy;
      if (Math.abs(dx) + Math.abs(dy) > 6) drag.moved = true;
      if (drag.moved) { view.x = drag.vx + dx; view.y = drag.vy + dy; applyView(); }
    });
    const up = e => {
      drag.pts.delete(e.pointerId);
      if (drag.pts.size < 2) drag.pinch = null;
      if (drag.pts.size === 0) { drag.on = false; setTimeout(() => { drag.moved = false; }, 0); }
    };
    vp.addEventListener('pointerup', up);
    vp.addEventListener('click', e => {
      if (!e.target.closest('.node') && !drag.moved && selected) { selected = null; renderTree(false); }
    });
    vp.addEventListener('pointercancel', up);
    vp.addEventListener('wheel', e => {
      e.preventDefault();
      const r = vp.getBoundingClientRect();
      const cx = e.clientX - r.left, cy = e.clientY - r.top;
      const ns = Math.max(0.35, Math.min(1.6, view.s * (e.deltaY < 0 ? 1.1 : 1 / 1.1)));
      view.x = cx - (cx - view.x) * ns / view.s;
      view.y = cy - (cy - view.y) * ns / view.s;
      view.s = ns;
      applyView();
    }, { passive: false });
  }

  /* ---------------- Options ---------------- */
  function openOptions(from) {
    const s = Save.d.settings;
    $('#opt-sound').checked = !s.muted;
    $('#opt-volume').value = Math.round(s.volume * 100);
    $('#opt-dmg').checked = s.dmgNumbers;
    $('#opt-shake').checked = s.shake;
    $('#opt-autoaim').checked = s.autoAim;
    $('#opt-autoatk').checked = s.autoAttack;
    $('#scr-options').dataset.from = from;
    setScreen('options');
  }
  function applySettings() {
    const s = Save.d.settings;
    Sfx.setVolume(s.volume);
    Sfx.setMuted(s.muted);
    Game.settings = { dmgNumbers: s.dmgNumbers, shake: s.shake, autoAim: s.autoAim, autoAttack: s.autoAttack };
  }
  function readOptions() {
    const s = Save.d.settings;
    s.muted = !$('#opt-sound').checked;
    s.volume = $('#opt-volume').value / 100;
    s.dmgNumbers = $('#opt-dmg').checked;
    s.shake = $('#opt-shake').checked;
    s.autoAim = $('#opt-autoaim').checked;
    s.autoAttack = $('#opt-autoatk').checked;
    applySettings();
    Save.save();
  }

  /* ---------------- Initialisation ---------------- */
  function init() {
    Save.load();
    Game.init($('#game'));
    InvUI.init();
    applySettings();
    Game.hooks = {
      onSouls: n => Save.addSouls(n),
      getSouls: () => Save.d.souls,
      onWaveClear: w => {
        const d = Save.d;
        const R = Game.R;
        if (!R) return;
        const cls = R.role === 'inv' ? 'invocateur' : R.players[R.me].cls;
        if (w > (d.best[cls] || 0)) d.best[cls] = w;
        Save.save();
      },
      onEnd: sum => endGame(sum),
      onPause: p => setScreen(p ? 'pause' : 'game'),
      onResize: () => { placerBoutons(); if (screen === 'tree') renderTree(false); },
      onTouchMode: on => { $('#touch').classList.toggle('show', on && screen === 'game'); document.body.classList.toggle('touch', on); },
      onMute: () => { Save.d.settings.muted = !Save.d.settings.muted; applySettings(); Save.save(); },
    };
    // téléphone ou tablette : commandes tactiles dès le départ (sans attendre un premier toucher sur le jeu)
    if (window.matchMedia && matchMedia('(hover: none) and (pointer: coarse)').matches) Game.setTouchMode(true);

    document.querySelectorAll('.class-card').forEach(c => c.addEventListener('click', () => {
      Sfx.init(); Sfx.click();
      Save.d.cls = c.dataset.cls; Save.save(); renderMenu();
    }));
    $('#btn-play').addEventListener('click', startGame);
    $('#equipe').addEventListener('change', e => { Save.d.equipe = Object.assign({}, Save.d.equipe, { [Save.d.cls]: e.target.value }); Save.save(); });
    $('#carte').addEventListener('change', e => { Save.d.carte = e.target.value; $('#coop-carte').value = e.target.value; Save.save(); });
    $('#coop-carte').value = Save.d.carte === 'ville' ? 'ville' : 'labyrinthe';
    $('#coop-duo').addEventListener('change', e => changerDuo(e.target.value.split('+')));
    $('#btn-tree').addEventListener('click', () => { Sfx.init(); treeCls = TREES[Save.d.cls] ? Save.d.cls : 'samurai'; selected = null; $('#scr-tree').dataset.from = 'menu'; setScreen('tree'); });
    bindNet();
    $('#btn-coop').addEventListener('click', () => { Sfx.init(); setScreen(Compte.peutJouer ? 'coop' : 'compte'); });
    $('#btn-coop-host').addEventListener('click', coopHost);
    $('#btn-coop-join').addEventListener('click', () => coopJoin($('#coop-code').value));
    $('#coop-code').addEventListener('keydown', e => { e.stopPropagation(); if (e.code === 'Enter') coopJoin($('#coop-code').value); });
    $('#btn-coop-start').addEventListener('click', coopStart);
    $('#btn-coop-copy').addEventListener('click', () => {
      const url = location.origin + location.pathname + '?join=' + Net.code;
      const done = () => { $('#btn-coop-copy').textContent = 'Lien copié ✔'; setTimeout(() => { $('#btn-coop-copy').textContent = 'Copier le lien d\'invitation'; }, 1800); };
      // téléphone : la feuille de partage (SMS, WhatsApp…) ; sinon le presse-papiers
      if (Game.touchMode && navigator.share) navigator.share({ title: 'Le Dernier Rempart', text: 'Rejoins ma partie (code ' + Net.code + ')', url }).catch(() => {});
      else if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(url).then(done, () => prompt('Lien d\'invitation :', url));
      else prompt('Lien d\'invitation :', url);
    });
    $('#btn-coop-tree').addEventListener('click', () => { treeCls = coop.role ? myCoopCls() : Save.d.cls; selected = null; $('#scr-tree').dataset.from = 'coop'; setScreen('tree'); });
    $('#btn-coop-back').addEventListener('click', () => { coopLeave(); setScreen('menu'); });
    $('#btn-options').addEventListener('click', () => openOptions('menu'));
    $('#btn-profile').addEventListener('click', () => openSaves('menu'));
    $('#btn-coop-profile').addEventListener('click', () => openSaves('coop'));
    $('#btn-saves-back').addEventListener('click', () => setScreen($('#scr-saves').dataset.from === 'coop' ? 'coop' : 'menu'));
    $('#btn-save-new').addEventListener('click', createSave);
    $('#save-new-name').addEventListener('keydown', e => { e.stopPropagation(); if (e.key === 'Enter') createSave(); });
    $('#btn-tree-back').addEventListener('click', () => setScreen($('#scr-tree').dataset.from || 'menu'));
    $('#btn-tree-reset').addEventListener('click', resetTree);
    $('#btn-tree-play').addEventListener('click', () => {
      if (coop.role) { setScreen('coop'); return; }
      Save.d.cls = treeCls; Save.save(); renderMenu(); startGame();
    });
    document.querySelectorAll('.tree-tab').forEach(t => t.addEventListener('click', () => { treeCls = t.dataset.cls; selected = null; renderTree(true); }));
    bindTreeView();

    $('#btn-resume').addEventListener('click', () => { Game.togglePause(false); pleinEcran(); });   // le geste « retour » d'Android ou « Quitter » ont pu l'enlever
    $('#btn-pause-options').addEventListener('click', () => openOptions('pause'));
    $('#btn-quit').addEventListener('click', () => {
      const R = Game.R;
      if (!R) return;
      // abandon : on garde les âmes, la partie compte comme terminée
      R.over = true; R.endSent = true;
      const sum = Game.summary();
      if (R.online) coopLeave(); // quitter une partie à deux ferme la liaison
      endGame(sum);
    });
    // appli installée (pas un onglet) ; l'iPhone interdit à une appli web de se fermer, le bouton n'y servirait à rien
    const installee = matchMedia('(display-mode: fullscreen), (display-mode: standalone), (display-mode: minimal-ui)').matches && navigator.standalone === undefined;
    document.body.classList.toggle('appli', installee);
    document.querySelectorAll('.quitter-appli').forEach(b => b.addEventListener('click', quitterAppli));
    $('#btn-sortie-ok').addEventListener('click', () => { $('#sortie').hidden = true; });
    $('#btn-touch-pause').addEventListener('click', () => Game.togglePause(true));
    $('#btn-touch-pause').addEventListener('touchstart', e => { e.preventDefault(); Game.togglePause(true); }, { passive: false });

    $('#btn-over-again').addEventListener('click', () => { if (lastCoop) setScreen('coop'); else startGame(); });
    $('#btn-over-tree').addEventListener('click', () => {
      treeCls = coop.role ? myCoopCls() : (TREES[Save.d.cls] ? Save.d.cls : 'samurai'); selected = null;
      $('#scr-tree').dataset.from = coop.role ? 'coop' : 'menu'; setScreen('tree');
    });
    $('#btn-over-menu').addEventListener('click', () => { coopLeave(); setScreen('menu'); });

    document.querySelectorAll('#scr-options input').forEach(i => i.addEventListener('input', readOptions));
    $('#btn-opt-back').addEventListener('click', () => {
      const from = $('#scr-options').dataset.from;
      setScreen(from === 'pause' ? 'pause' : 'menu');
    });
    $('#btn-wipe').addEventListener('click', () => {
      if (!confirm('Effacer toute la progression (âmes, arbres, records) ? C\'est définitif.')) return;
      Save.reset(); applySettings(); setScreen('menu');
    });

    window.addEventListener('keydown', e => {
      if (screen === 'menu' && (e.code === 'Enter')) startGame();
      if (screen === 'over' && e.code === 'Enter' && !lastCoop) startGame();
      if (screen === 'tree' && e.code === 'Escape') setScreen($('#scr-tree').dataset.from || 'menu');
    });

    setInterval(updateTouchButtons, 120);
    window.addEventListener('beforeunload', () => Save.save());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) { Save.save(); if (screen === 'game' && Game.R && !Game.R.online) Game.togglePause(true); }
    });
    // compte obligatoire : on attend la connexion (et la reprise de la progression en ligne) avant le menu
    $('#compte-chip').addEventListener('click', () => setScreen('compte'));
    // lien d'invitation (?join=CODE) : le salon ne s'ouvre qu'une fois le compte prêt. Avant le 19/12/2026 il s'ouvrait tout de suite :
    // un invité non connecté jouait sans compte et ne gardait presque rien.
    const jm = /[?&]join=([A-Za-z0-9]{5})/.exec(location.search);
    if (jm) invitation = jm[1].toUpperCase();
    setScreen('compte');
    Compte.demarrer(() => { if (invitation) rejoindreInvitation(); else if (screen === 'compte') setScreen('menu'); });
  }

  return { init, setScreen, compteChange, get screen() { return screen; } };
})();

window.addEventListener('DOMContentLoaded', () => {
  UI.init();
  // Pas de service worker pendant le développement : on veut toujours la dernière version des fichiers.
});
