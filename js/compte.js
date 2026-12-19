'use strict';
/* LE DERNIER REMPART — compte du vaisseau « Coincés en orbite » et sauvegarde en ligne.
   Même projet Supabase et même clé de session que le site du vaisseau ("coinces-acces") : sur la même adresse
   (manceau-aurelien.github.io), un joueur connecté au vaisseau l'est aussi au jeu.
   La progression (toutes les parties enregistrées : âmes, arbres, records) va dans la table app_saves, ligne
   app = 'dernier-rempart' ; les règles RLS de la base ne laissent chacun lire et écrire que la sienne.
   La copie locale sert de cache (jeu hors ligne, coupures) et part en ligne quelques secondes après chaque changement.
   Compte obligatoire en ligne ; en local (file://, localhost) on peut jouer sans compte pour les essais. */

const ACCES_URL = 'https://dsessjeacvlsoncnlwmh.supabase.co';
const ACCES_CLE = 'sb_publishable_0q7q7nRw21calnx_Pi9Stw_09yQQ7TH';   // clé publique par conception (sécurité = RLS)
const ACCES_STOCKAGE = 'coinces-acces';
const APP_ID = 'dernier-rempart';
const SYNC_KEY = 'dernier-rempart-sync';
const VAISSEAU_URL = 'https://manceau-aurelien.github.io/coinces-en-orbite/';

const Compte = (() => {
  const local = location.protocol === 'file:' || /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
  const st = { sb: null, user: null, pseudo: '', etat: 'demarrage', message: '', enLigne: null, envoiT: null, envoiEnCours: false, sansCompte: false };
  let surPret = null;
  let changements = 0;     // compte les changements, pour savoir s'il y en a eu pendant un envoi
  const DELAI_ENVOI = 8000, DELAI_REPRISE = 20000;

  const lireSync = () => { try { return JSON.parse(localStorage.getItem(SYNC_KEY)) || {}; } catch (e) { return {}; } };
  const ecrireSync = o => { try { localStorage.setItem(SYNC_KEY, JSON.stringify(o)); } catch (e) { /* stockage indisponible */ } };

  // total des âmes gagnées dans toutes les parties d'une sauvegarde (pour comparer deux copies)
  function progres(paquet) {
    let n = 0;
    try { for (const k in paquet.data) if (/^dernier-rempart-save-v1/.test(k)) { const d = JSON.parse(paquet.data[k]); n += (d.totals && d.totals.souls) || d.souls || 0; } } catch (e) { /* copie abîmée */ }
    return n;
  }

  /* Âmes gagnées sans compte (invité arrivé par un lien avant le 19/12/2026) alors que le compte a déjà une progression :
     on garde la plus avancée des deux et on y ajoute les âmes gagnées dans l'autre. Une seule fois : la copie est ensuite reliée. */
  function reunir(a, b) {
    const pa = progres(a), pb = progres(b);
    const base = JSON.parse(JSON.stringify(pa >= pb ? a : b)), plus = Math.min(pa, pb);
    if (!plus || pa === pb) return base;           // rien à ajouter, ou la même progression des deux côtés
    const k = 'dernier-rempart-save-v1' in base.data ? 'dernier-rempart-save-v1' : Object.keys(base.data).find(x => /^dernier-rempart-save-v1/.test(x));
    const d = JSON.parse(base.data[k]);
    d.souls = (d.souls || 0) + plus;
    d.totals = Object.assign({}, d.totals, { souls: ((d.totals && d.totals.souls) || 0) + plus });
    base.data[k] = JSON.stringify(d);
    return base;
  }

  function pret() { if (surPret) { const f = surPret; surPret = null; f(); } }

  /* ---------- démarrage ---------- */
  function demarrer(onPret) {
    surPret = onPret;
    if (!(window.supabase && window.supabase.createClient)) {
      st.etat = 'injoignable';
      st.message = 'Le relais d\'accès du vaisseau ne répond pas. Vérifiez votre connexion internet puis rechargez la page.';
      UI.compteChange();
      return;
    }
    st.sb = window.supabase.createClient(ACCES_URL, ACCES_CLE, {
      auth: { storageKey: ACCES_STOCKAGE, persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
    });
    st.sb.auth.onAuthStateChange((ev, session) => {
      if (ev === 'SIGNED_OUT' && st.user) { st.user = null; st.etat = 'deconnecte'; UI.compteChange(); }
      // accès créé ou connexion faite dans un autre onglet (site du vaisseau) : on continue ici sans ressaisir le mot de passe
      if (ev === 'SIGNED_IN' && session && session.user && !st.user && st.etat === 'deconnecte') setTimeout(() => { if (!st.user && st.etat === 'deconnecte') connecte(session.user); }, 0);
    });
    st.sb.auth.getSession().then(({ data }) => {
      const s = data && data.session;
      if (s) connecte(s.user); else { st.etat = 'deconnecte'; UI.compteChange(); }
    }).catch(() => { st.etat = 'deconnecte'; UI.compteChange(); });
  }

  async function connexion(email, pass) {
    st.etat = 'connexion'; st.message = ''; UI.compteChange();
    try {
      const { data, error } = await st.sb.auth.signInWithPassword({ email, password: pass });
      if (error) throw error;
      await connecte(data.user);
    } catch (e) {
      st.etat = 'deconnecte';
      const m = String((e && e.message) || e);
      st.message = /invalid login|invalid credentials/i.test(m) ? 'E-mail ou mot de passe incorrect.'
        : /email not confirmed/i.test(m) ? 'Cet e-mail n\'est pas encore confirmé : ouvrez le lien reçu par e-mail.'
        : /fetch|network/i.test(m) ? 'Pas de connexion au relais du vaisseau. Réessayez dans un instant.' : 'Connexion impossible : ' + m;
      UI.compteChange();
    }
  }

  async function deconnexion() {
    await envoyerMaintenant();
    try { await st.sb.auth.signOut({ scope: 'local' }); } catch (e) { /* hors ligne */ }
    st.user = null; st.etat = 'deconnecte'; st.message = '';
    UI.compteChange();
  }

  function jouerSansCompte() { if (!local) return; st.sansCompte = true; st.etat = 'sans-compte'; UI.compteChange(); pret(); }

  /* ---------- synchronisation ---------- */
  async function connecte(user) {
    st.user = user; st.etat = 'synchro'; UI.compteChange();
    try {
      const { data } = await st.sb.from('profiles').select('username').eq('id', user.id).maybeSingle();
      st.pseudo = (data && data.username) || (user.user_metadata && user.user_metadata.username) || 'Terrien';
    } catch (e) { st.pseudo = (user.user_metadata && user.user_metadata.username) || 'Terrien'; }
    try {
      const { data: row, error } = await st.sb.from('app_saves').select('data, updated_at').eq('user_id', user.id).eq('app', APP_ID).maybeSingle();
      if (error) throw error;
      const sync = lireSync();
      const memeJoueur = sync.owner === user.id;
      if (!row) {
        // première fois en ligne : on envoie la progression locale, si elle est à ce joueur (ou à personne)
        if (sync.owner && !memeJoueur) Save.resetAll();
        ecrireSync({ owner: user.id, syncedAt: null, dirty: true });
        await envoyerMaintenant();
      } else if (!sync.owner && progres(SaveGuard.export()) > 0) {
        // progression locale jamais reliée à un compte : on la réunit à la copie en ligne au lieu d'en perdre une
        const tout = reunir(SaveGuard.export(), row.data);
        ecrireSync({ owner: user.id, syncedAt: row.updated_at, dirty: true });
        if (SaveGuard.apply(tout)) { st.etat = 'rechargement'; UI.compteChange(); setTimeout(() => location.reload(), 400); return; }
      } else if (memeJoueur && sync.syncedAt === row.updated_at && sync.dirty) {
        await envoyerMaintenant();                       // parties jouées hors ligne depuis la dernière synchro
      } else if (!memeJoueur || sync.syncedAt !== row.updated_at) {
        // la sauvegarde en ligne est plus récente (autre appareil) : on la reprend, puis on recharge la page
        ecrireSync({ owner: user.id, syncedAt: row.updated_at, dirty: false });
        if (SaveGuard.apply(row.data)) { st.etat = 'rechargement'; UI.compteChange(); setTimeout(() => location.reload(), 400); return; }
      }
      st.enLigne = Date.now();
      st.etat = 'connecte';
    } catch (e) {
      st.etat = 'connecte';           // on joue quand même : la copie locale partira plus tard
      st.message = 'Sauvegarde en ligne indisponible pour le moment (' + ((e && e.message) || e) + '). La partie est gardée sur cet appareil.';
    }
    UI.compteChange();
    pret();
  }

  // appelé par Save.save() : on note qu'il y a du neuf et on envoie quelques secondes plus tard
  function modifie() {
    changements++;
    const s = lireSync();
    if (!s.dirty) { s.dirty = true; ecrireSync(s); }
    programmer(DELAI_ENVOI);
  }
  // Un envoi déjà prévu n'est pas repoussé : en pleine partie tout change sans arrêt, et rien ne partait avant la fin.
  function programmer(delai) {
    if (!st.user || st.envoiT) return;
    const enPartie = typeof Game !== 'undefined' && Game.R;
    st.envoiT = setTimeout(envoyerMaintenant, enPartie ? Math.max(delai, 30000) : delai);
  }

  async function envoyerMaintenant() {
    clearTimeout(st.envoiT); st.envoiT = null;
    if (!st.user || !st.sb) return;
    if (st.envoiEnCours) { st.encore = true; return; }   // on renverra la suite dès que l'envoi en cours est fini
    const s = lireSync();
    if (!s.dirty && s.syncedAt) return;
    st.envoiEnCours = true; st.encore = false;
    let rate = false, avant = changements;
    try {
      // La copie en ligne a-t-elle changé ailleurs (autre appareil) depuis notre dernière synchro ? Alors on ne l'écrase pas :
      // c'est elle qu'on reprend (sinon un vieil onglet fermé effacerait la progression faite sur un autre appareil).
      const { data: enLigne, error: e1 } = await st.sb.from('app_saves').select('data, updated_at').eq('user_id', st.user.id).eq('app', APP_ID).maybeSingle();
      if (e1) throw e1;
      if (enLigne && s.syncedAt && enLigne.updated_at !== s.syncedAt) {
        st.envoiEnCours = false;
        if (typeof Game !== 'undefined' && Game.R) return;   // en pleine partie on ne touche à rien : réglé à la fin
        ecrireSync({ owner: st.user.id, syncedAt: enLigne.updated_at, dirty: false });
        st.message = 'Votre progression a avancé sur un autre appareil : elle est reprise ici.';
        if (!(typeof Game !== 'undefined' && Game.R) && SaveGuard.apply(enLigne.data)) { st.etat = 'rechargement'; UI.compteChange(); setTimeout(() => location.reload(), 400); }
        else UI.compteChange();
        return;
      }
      Save.save(true);   // la copie locale à jour, sans relancer d'envoi
      const corps = SaveGuard.export();
      avant = changements;
      const { data, error } = await st.sb.from('app_saves')
        .upsert({ user_id: st.user.id, app: APP_ID, data: corps, updated_at: new Date().toISOString() }, { onConflict: 'user_id,app' })
        .select('updated_at').single();
      if (error) throw error;
      // ce qui a été gagné pendant l'envoi reste à envoyer
      if (st.user) ecrireSync({ owner: st.user.id, syncedAt: data.updated_at, dirty: changements !== avant });
      st.enLigne = Date.now(); st.message = '';
    } catch (e) {
      rate = true;
      st.message = 'Envoi en ligne impossible pour le moment : la partie reste gardée sur cet appareil.';
    }
    st.envoiEnCours = false;
    if (rate) programmer(DELAI_REPRISE);                       // coupure : on réessaie tout seul
    else if (changements !== avant) { if (st.encore) envoyerMaintenant(); else programmer(DELAI_ENVOI); }
    UI.compteChange();
  }

  window.addEventListener('pagehide', () => { if (st.user && lireSync().dirty) envoyerMaintenant(); });

  return {
    demarrer, connexion, deconnexion, jouerSansCompte, modifie, envoyerMaintenant,
    get etat() { return st.etat; }, get pseudo() { return st.pseudo; }, get message() { return st.message; },
    get connecte() { return !!st.user; }, get local() { return local; }, get enLigne() { return st.enLigne; },
    get enAttente() { return !!lireSync().dirty; }, get peutJouer() { return st.etat === 'connecte' || st.etat === 'sans-compte'; },
    VAISSEAU_URL,
  };
})();
