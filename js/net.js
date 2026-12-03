'use strict';
/* LE DERNIER REMPART (repris de HORDE) — jeu en ligne à trois : liaison pair-à-pair (WebRTC via PeerJS).
   L'hôte accepte jusqu'à deux invités (places 1 et 2) ; chaque invité ne parle qu'à l'hôte.
   Un code de 5 caractères sert de salon ; le serveur public PeerJS ne sert qu'à mettre les navigateurs
   en relation, les données de jeu passent ensuite directement. */

const Net = (() => {
  const LIB = 'https://unpkg.com/peerjs@1.5.4/dist/peerjs.min.js';
  const PREFIX = 'dernier-rempart-';
  const ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const MAX_INVITES = 2;
  let peer = null, role = null, code = null;
  const links = new Map();          // place → { conn, live, pingTimer, pingAt, rtt, lastReceive, skipped }
  const encoder = new TextEncoder(), decoder = new TextDecoder();
  const MAX_PENDING = 16 * 1024;
  const h = {}; // onOpen(place), onData(m, place), onClose(place), onError

  function loadLib() {
    return new Promise((res, rej) => {
      if (window.Peer) return res();
      const s = document.createElement('script');
      s.src = LIB;
      s.onload = () => res();
      s.onerror = () => rej(new Error('Impossible de charger le module réseau (connexion Internet requise).'));
      document.head.appendChild(s);
    });
  }

  function makeCode() {
    let c = '';
    for (let i = 0; i < 5; i++) c += ALPHA[(Math.random() * ALPHA.length) | 0];
    return c;
  }

  function setup(c, place) {
    const lost = () => {
      const L = links.get(place);
      if (!L || L.conn !== c) return;
      clearLink(place);
      h.onClose && h.onClose(place);
    };
    c.on('open', () => {
      const L = { conn: c, live: null, pingTimer: null, pingAt: null, rtt: null, lastReceive: performance.now(), skipped: 0, route: null, tick: 0 };
      links.set(place, L);
      try {
        // Canal négocié des deux côtés : ne pas remplacer le ondatachannel de PeerJS.
        L.live = c.peerConnection.createDataChannel('rempart-live-v1', { negotiated: true, id: 42, ordered: false, maxRetransmits: 0 });
        L.live.binaryType = 'arraybuffer';
        L.live.onmessage = e => {
          if (links.get(place) !== L) return;
          try { receive(unpack(e.data), place); } catch (err) { /* paquet incomplet/invalide */ }
        };
      } catch (e) { L.live = null; /* repli fiable, avec limitation du tampon */ }
      L.pingTimer = setInterval(() => {
        if (links.get(place) !== L) return;
        // fenêtre fermée d'un coup, réseau coupé : sans nouvelles depuis 6 s, le joueur est parti
        if (performance.now() - L.lastReceive > 6000) { try { c.close(); } catch (e) { /* déjà fermé */ } lost(); return; }
        L.pingAt = performance.now();
        sendLatest({ t: '_ping', at: L.pingAt }, place);
        if (L.tick++ % 4 === 0) lireRoute(L);
      }, 1000);
      h.onOpen && h.onOpen(place);
    });
    c.on('data', d => { const L = links.get(place); if (L && L.conn === c) receive(d, place); });
    c.on('close', lost);
    c.on('error', lost);
  }

  // Liaison directe entre les deux navigateurs, ou relayée par un serveur (TURN) quand les box bloquent
  // le direct : le relais ajoute du retard et peut limiter le débit. Affiché à côté du ping.
  function lireRoute(L) {
    const pc = L.conn.peerConnection;
    if (!pc || !pc.getStats) return;
    pc.getStats().then(stats => {
      let paire = null;
      stats.forEach(s => { if (s.type === 'transport' && s.selectedCandidatePairId) paire = stats.get(s.selectedCandidatePairId); });
      if (!paire) stats.forEach(s => { if (s.type === 'candidate-pair' && (s.selected || (s.nominated && s.state === 'succeeded'))) paire = s; });
      if (!paire) return;
      const loc = stats.get(paire.localCandidateId), dist = stats.get(paire.remoteCandidateId);
      L.route = (loc && loc.candidateType === 'relay') || (dist && dist.candidateType === 'relay') ? 'relais' : 'direct';
    }).catch(() => { /* rien */ });
  }

  function clearLink(place) {
    const L = links.get(place);
    if (!L) return;
    clearInterval(L.pingTimer);
    if (L.live) { L.live.onmessage = null; try { L.live.close(); } catch (e) { /* fermé */ } }
    links.delete(place);
  }

  function receive(m, place) {
    if (!m || typeof m !== 'object') return;
    const L = links.get(place);
    if (L) L.lastReceive = performance.now();
    if (m.t === '_ping') { sendLatest({ t: '_pong', at: m.at }, place); return; }
    if (m.t === '_pong') { if (L && m.at === L.pingAt) L.rtt = Math.round(performance.now() - m.at); return; }
    h.onData && h.onData(m, place);
  }

  // Métadonnées JSON + blocs binaires bruts : pas de conversion des zombies en JSON/base64.
  function bytes(v) {
    return !v ? new Uint8Array(0) : v instanceof ArrayBuffer ? new Uint8Array(v) : new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
  }
  function pack(m) {
    const { z, h: heat, ...meta } = m, zb = bytes(z), hb = bytes(heat);
    const header = encoder.encode(JSON.stringify(meta));
    const out = new Uint8Array(8 + header.length + zb.length + hb.length);
    const dv = new DataView(out.buffer);
    dv.setUint32(0, header.length); dv.setUint32(4, zb.length);
    out.set(header, 8); out.set(zb, 8 + header.length); out.set(hb, 8 + header.length + zb.length);
    return out.buffer;
  }
  function unpack(buffer) {
    const dv = new DataView(buffer), len = dv.getUint32(0), zl = dv.getUint32(4);
    if (8 + len + zl > buffer.byteLength) throw new Error('Paquet tronqué');
    const m = JSON.parse(decoder.decode(new Uint8Array(buffer, 8, len)));
    if (m.t === 's') m.z = buffer.slice(8 + len, 8 + len + zl);
    if (8 + len + zl < buffer.byteLength) m.h = buffer.slice(8 + len + zl);
    return m;
  }

  function close() {
    const p = peer;
    for (const place of [...links.keys()]) clearLink(place);
    peer = null; role = null; code = null;
    if (p) { try { p.destroy(); } catch (e) { /* déjà fermé */ } }
  }

  // fermer la liaison avec un seul invité (hôte)
  function kick(place) {
    const L = links.get(place);
    if (!L) return;
    try { L.conn.close(); } catch (e) { /* déjà fermé */ }
    clearLink(place);
  }

  async function host() {
    await loadLib();
    close();
    role = 'host';
    for (let attempt = 0; attempt < 4; attempt++) {
      const c = makeCode();
      try {
        await new Promise((res, rej) => {
          const p = new Peer(PREFIX + c);
          peer = p;
          p.on('open', () => res());
          p.on('error', e => { if (peer === p && !p.open) rej(e); else if (h.onError) h.onError(e); });
          p.on('connection', cn => {
            let place = 0;
            for (let k = 1; k <= MAX_INVITES; k++) if (!links.has(k) && !pending.has(k)) { place = k; break; }
            if (!place) { cn.on('open', () => { try { cn.send({ t: 'complet' }); } catch (e) { /* rien */ } setTimeout(() => cn.close(), 300); }); return; }
            pending.add(place); cn._place = place;
            cn.on('open', () => pending.delete(place));
            cn.on('close', () => pending.delete(place));
            setup(cn, place);
          });
          p.on('disconnected', () => { if (peer === p && !p.destroyed) { try { p.reconnect(); } catch (e) { /* rien */ } } });
        });
        code = c;
        return c;
      } catch (e) {
        try { peer && peer.destroy(); } catch (e2) { /* rien */ }
        peer = null;
        if (!e || e.type !== 'unavailable-id') throw new Error('Serveur de mise en relation injoignable. Réessayez dans un instant.');
      }
    }
    throw new Error('Impossible de créer le salon.');
  }
  const pending = new Set();

  async function join(c) {
    await loadLib();
    close();
    role = 'guest';
    code = String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (code.length !== 5) { role = null; throw new Error('Le code comporte 5 caractères.'); }
    return new Promise((res, rej) => {
      const p = new Peer();
      peer = p;
      let done = false;
      const fail = msg => { if (done) return; done = true; close(); rej(new Error(msg)); };
      const timer = setTimeout(() => fail('Pas de réponse. Vérifiez le code, ou réessayez : certains réseaux bloquent les connexions directes.'), 20000);
      p.on('open', () => {
        const cn = p.connect(PREFIX + code, { reliable: true });
        setup(cn, 0);
        cn.on('data', d => { if (d && d.t === 'complet') fail('Le salon est complet (trois joueurs au plus).'); });
        cn.on('open', () => { if (done) return; done = true; clearTimeout(timer); res(); });
      });
      p.on('error', e => {
        clearTimeout(timer);
        fail(e && e.type === 'peer-unavailable' ? 'Aucune partie avec ce code.' : 'Connexion impossible (' + ((e && e.type) || 'erreur') + ').');
      });
    });
  }

  // place absente : à tout le monde (hôte) ou à l'hôte (invité)
  function targets(place) { return place === undefined || place === null ? [...links.keys()] : [place]; }

  function send(m, place) {
    let ok = false;
    for (const k of targets(place)) {
      const L = links.get(k);
      if (!L || !L.conn.open) continue;
      try { L.conn.send(m); ok = true; } catch (e) { /* rien */ }
    }
    return ok;
  }

  function sendLatest(m, place) {
    let ok = false;
    for (const k of targets(place)) {
      const L = links.get(k);
      if (!L || !L.conn.open) continue;
      // Ne jamais empiler les anciennes positions : la prochaine remplace celle-ci.
      if (L.live && L.live.readyState === 'open') {
        const data = pack(m);
        if (L.live.bufferedAmount + data.byteLength > MAX_PENDING) { L.skipped++; continue; }
        try { L.live.send(data); ok = true; } catch (e) { L.skipped++; }
        continue;
      }
      if (L.conn.bufferSize || (L.conn.dataChannel && L.conn.dataChannel.bufferedAmount > 0)) { L.skipped++; continue; }
      try { L.conn.send(m); ok = true; } catch (e) { /* rien */ }
    }
    return ok;
  }

  return {
    host, join, send, sendLatest, close, kick,
    // qualité de la liaison la plus faible
    get stats() {
      const now = performance.now();
      let rtt = null, silentMs = 0, fast = true, skipped = 0, route = null;
      for (const L of links.values()) {
        if (L.rtt !== null) rtt = Math.max(rtt || 0, L.rtt);
        silentMs = Math.max(silentMs, now - L.lastReceive);
        fast = fast && !!(L.live && L.live.readyState === 'open');
        skipped += L.skipped;
        if (L.route) route = route === 'relais' ? route : L.route;
      }
      return { rtt, silentMs, fast, skipped, route, lastReceive: now - silentMs };
    },
    set handlers(v) { Object.assign(h, v); },
    get connected() { return [...links.values()].some(L => L.conn.open); },
    get places() { return [...links.keys()]; },
    get role() { return role; },
    get code() { return code; },
  };
})();
