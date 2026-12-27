// Version 20 : connexion, équipe, stock, check-in, commandes, notifications, lien client, résumé, messages, remises de cash, dettes, mode focus, fin de soirée, historique, pastille sur l'icône (Firebase) — app « Gotham ».
import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js';
import { getAuth, initializeAuth, inMemoryPersistence, onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword, signOut, setPersistence, browserLocalPersistence }
  from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';
import { initializeFirestore, persistentLocalCache, doc, getDoc, getDocs, getDocFromServer, onSnapshot, writeBatch, setDoc, increment, serverTimestamp, collection, query, where, orderBy, limit, deleteDoc, deleteField }
  from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';
import { getMessaging, getToken, isSupported as msgSupported } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-messaging.js';

const firebaseConfig = {
  apiKey: 'AIzaSyAn12YxRVuAgkyQDx056TVErnKyYzVIOLI',
  authDomain: 'livreurs-app-6dafd.firebaseapp.com',
  projectId: 'livreurs-app-6dafd',
  storageBucket: 'livreurs-app-6dafd.firebasestorage.app',
  messagingSenderId: '279678565038',
  appId: '1:279678565038:web:d1155d66ea0abaee450b3f'
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
// Cache local : l'app reste utilisable quelques minutes sans signal et renvoie les actions au retour.
const db = initializeFirestore(app, { localCache: persistentLocalCache() });
setPersistence(auth, browserLocalPersistence).catch(() => {});

// Deuxième connexion, seulement en mémoire : sert au propriétaire à créer les comptes des autres
// sans se déconnecter lui-même.
const app2 = initializeApp(firebaseConfig, 'creation');
const auth2 = initializeAuth(app2, { persistence: inMemoryPersistence });

const $ = (id) => document.getElementById(id);
const OWNER = 'Wayne'; // v33 : nom affiché du propriétaire
const dispName = (n) => (n === 'Propriétaire' ? OWNER : n);
// v56 : personnes cachées d'office pour le dispatch limité (Lost) : jamais visibles nulle part.
const CACHES = ['jabari', 'moo'];
const hidId = (x) => !!(me && me.role === 'limite' && x && CACHES.includes(x));
const hidDoc = (r) => !!(me && me.role === 'limite' && r && ['livreur', 'mid', 'de', 'vers', 'par', 'responsable'].some((k) => CACHES.includes(r[k])));
const ROLES = { proprio: 'Propriétaire', complet: 'Dispatch complet', limite: 'Dispatch limité', livreur: 'Livreur' };
const DESC = {
  complet: 'Tout sauf les prix, les paies, les mots de passe, l’équipe et les ajouts à la réserve.',
  limite: 'Check-in et loads, commandes, EMT, messages. Pas l’argent des livreurs, pas la fermeture.',
  livreur: 'Sa soirée seulement. Ne voit jamais les montants EMT.'
};
const DOMAINE = '@livreurs-app-6dafd.firebaseapp.com';
const LIEN = 'https://pourquejemerappel-maker.github.io/livreurs/';

// Le nom devient un identifiant simple : « Mickey Mouse » → « mickey.mouse ».
export function slugFor(nom) {
  return String(nom || '').trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '.').replace(/^\.+|\.+$/g, '');
}
export function emailFor(nom) { const s = slugFor(nom); return s ? s + DOMAINE : ''; }
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function show(id) { ['loading', 'login', 'home'].forEach((x) => $(x).classList.toggle('hide', x !== id)); $('logout').classList.toggle('hide', id !== 'home'); }
function msg(e) {
  const c = (e && e.code) || '';
  if (c.includes('invalid-credential') || c.includes('wrong-password') || c.includes('user-not-found') || c.includes('invalid-email')) return 'Nom ou mot de passe incorrect.';
  if (c.includes('too-many-requests')) return 'Trop d’essais. Réessaie dans quelques minutes.';
  if (c.includes('weak-password')) return 'Le mot de passe doit avoir au moins 6 caractères.';
  if (c.includes('email-already-in-use')) return 'Ce nom est déjà utilisé.';
  if (c.includes('permission-denied')) return 'Tu n’as pas la permission.';
  if (c.includes('network') || c.includes('unavailable')) return 'Pas de connexion Internet.';
  return (e && e.message) || 'Erreur.';
}

let stops = [];
let creating = false; // pendant la création du compte propriétaire
let me = null;        // { uid, nom, role, ... }
const ss = { list: null, ask: null, busy: false, err: '' }; // sessions (v21)
let lastPing = 0;

function stopAll() { stops.forEach((f) => f()); stops = []; }

onAuthStateChanged(auth, async (user) => {
  if (creating) return;
  stopAll(); me = null;
  if (!user) {
    show('login');
    try { const s = await getDoc(doc(db, 'public', 'setup')); $('setupCard').classList.toggle('hide', s.exists()); }
    catch (e) { $('setupCard').classList.add('hide'); }
    return;
  }
  const u = await getDocFromServer(doc(db, 'users', user.uid)).catch(() => getDoc(doc(db, 'users', user.uid)).catch(() => null));
  const data = u && u.exists() ? u.data() : null;
  if (!data || data.actif === false) { $('lErr').textContent = 'Ce compte n’est pas actif.'; await signOut(auth); return; }
  me = Object.assign({ uid: user.uid }, data);
  if (me.role === 'proprio') me.nom = OWNER; // v33 : le propriétaire s'appelle Wayne
  me.mid = data.mid || 'proprietaire';
  $('who').textContent = data.nom;
  // lost (dispatch limité) : on lit sa soirée avant tout, pour savoir s'il fait le dispatch ce soir (les règles le vérifient aussi).
  if (me.role === 'limite') {
    mySoiree = null;
    try { const qs = await getDocs(query(collection(db, 'soirees'), where('mid', '==', me.mid), where('statut', 'in', ACTIVES))); qs.forEach((d) => { mySoiree = Object.assign({ id: d.id }, d.data()); }); } catch (e) {}
  }
  buildTabs();
  show('home');
  // Si le compte est désactivé ou son mot de passe changé, il est déconnecté tout de suite.
  // Le propriétaire peut aussi déconnecter quelqu'un à distance (Équipe → Sessions) : « forceOut ».
  stops.push(onSnapshot(doc(db, 'users', user.uid), (s) => {
    if (!s.exists() || s.data().actif === false) { $('lErr').textContent = 'Ce compte n’est plus actif.'; signOut(auth); return; }
    const fo = s.data().forceOut, depuis = Date.parse((user.metadata && user.metadata.lastSignInTime) || '') || 0;
    if (fo && fo > depuis) { $('lErr').textContent = 'Tu as été déconnecté. Reconnecte-toi.'; signOut(auth); }
  }, () => {}));
  // v53 : livreur Uber déconnecté par le dispatch → il doit être accepté pour revenir.
  if (me.mid) { const depuis2 = Date.parse((user.metadata && user.metadata.lastSignInTime) || '') || 0;
    stops.push(onSnapshot(doc(db, 'sortis', me.mid), (s) => {
      const x = s.exists() ? s.data() : null;
      if (!x) return sortiGate(null);
      if (x.etat === 'dehors') {
        if ((Number(x.le) || 0) > depuis2) { $('lErr').textContent = 'Tu as été déconnecté par le dispatch. Reconnecte-toi : le dispatch devra accepter ton retour.'; signOut(auth); return; }
        sortiGate({ etat: 'attente' });
        writeBatch(db).update(doc(db, 'sortis', me.mid), { etat: 'attente', demandeLe: Date.now() }).commit().then(() => notifyDispatch('🔒 ' + me.nom + ' veut revenir — à accepter')).catch(() => {});
        return;
      }
      sortiGate(x);
    }, () => {})); }
  startLive();
});

// ---------- Connexion ----------
$('lGo').onclick = async () => {
  $('lErr').textContent = '';
  const slug = slugFor($('lName').value);
  if (!slug || !$('lPwd').value) { $('lErr').textContent = 'Écris ton nom et ton mot de passe.'; return; }
  $('lGo').disabled = true;
  try {
    let email = slug + DOMAINE;
    try { const l = await getDoc(doc(db, 'logins', slug)); if (l.exists() && l.data().email) email = l.data().email; } catch (e) {}
    await signInWithEmailAndPassword(auth, email, $('lPwd').value);
    $('lPwd').value = '';
  } catch (e) { $('lErr').textContent = msg(e); }
  $('lGo').disabled = false;
};
$('lPwd').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('lGo').click(); });

$('sGo').onclick = async () => {
  $('sErr').textContent = '';
  if ($('sPwd').value.length < 6) { $('sErr').textContent = 'Au moins 6 caractères.'; return; }
  if ($('sPwd').value !== $('sPwd2').value) { $('sErr').textContent = 'Les deux mots de passe ne sont pas pareils.'; return; }
  $('sGo').disabled = true;
  creating = true;
  try {
    const cred = await createUserWithEmailAndPassword(auth, emailFor('proprietaire'), $('sPwd').value);
    const b = writeBatch(db);
    b.set(doc(db, 'users', cred.user.uid), { nom: 'Propriétaire', login: 'proprietaire', role: 'proprio', actif: true, creeLe: serverTimestamp() });
    b.set(doc(db, 'public', 'setup'), { ownerUid: cred.user.uid, le: serverTimestamp() });
    await b.commit();
    location.reload();
  } catch (e) { creating = false; $('sErr').textContent = msg(e); $('sGo').disabled = false; if (auth.currentUser) signOut(auth); }
};

$('logout').onclick = () => signOut(auth);

// ---------- Onglets (selon le rôle) ----------
const isOwner = () => me && me.role === 'proprio';
// lost (limité) compte comme dispatch seulement quand MOUSSE ou le propriétaire a ouvert sa soirée « Dispatch » ou « Les deux ».
const isStaff = () => me && (me.role === 'complet' || (me.role === 'limite' && !locked()));
const delivers = () => me && (me.role === 'livreur' || me.livre || me.role === 'limite');
// Le dispatch limité doit être autorisé (par MOUSSE ou le propriétaire) avant de pouvoir travailler.
const isDispMode = (s) => !!(s && s.mode === 'dispatch');
const working = (s) => s.statut === 'ouverte' && !isDispMode(s); // en service comme livreur
const doesDisp = (s) => !!(s && (s.mode === 'dispatch' || s.mode === 'les2')); // lost : dispatch seul, ou livreur + dispatch
// v57 : Lost (limité) peut faire le dispatch seulement lundi et mardi (jour de la soirée : avant 6 h = la veille). MOUSSE : n'importe quand.
const LIM_JOURS = [1, 2];
const limJourOk = () => LIM_JOURS.includes(soirStart().getDay());
const locked = () => me && me.role === 'limite' && !(mySoiree && mySoiree.statut === 'ouverte' && doesDisp(mySoiree) && limJourOk());
function buildTabs() {
  const t = [];
  if (me.role === 'limite') t.push(['soiree', 'Ma soirée']);
  if (isOwner() || isStaff()) t.push(['direct', 'En direct'], ['stock', 'Stock']);
  if (delivers() && me.role !== 'limite') t.push(['soiree', 'Ma soirée']);
  if (delivers() && !isOwner() && me.role !== 'complet') t.push(['mhist', 'Mon historique'], ['mcash', 'Mon cash'], ['mstock', 'Mon stock']); // v72 + v73
  if (isOwner() || isStaff()) t.push(['histo', 'Historique']); // v36 : lost aussi quand il fait le dispatch
  if (isOwner() || isStaff()) t.push(['cash', '💵 Cash']); // v44
  if (isOwner()) t.push(['equipe', 'Équipe']);
  $('tabs').innerHTML = t.map((x) => '<button data-t="' + x[0] + '">' + x[1] + '</button>').join('');
  $('tabs').classList.toggle('hide', t.length < 2);
  document.querySelectorAll('#tabs button').forEach((b) => { b.onclick = () => setTab(b.dataset.t); });
  setTab(t[0][0]);
  try { nrBadge(); } catch (e) {}
}
let curTab = '';
// v97 : les pages calculées (Historique, 💵 Cash, Maths, Mon cash) se rechargent toutes seules quand une commande ou une dette change.
let arT = null, arOn = false;
function autoRefresh() {
  if (!arOn) return; clearTimeout(arT);
  arT = setTimeout(() => { try {
    const ae = document.activeElement; if (ae && /INPUT|TEXTAREA|SELECT/.test(ae.tagName)) return autoRefresh(); // pas pendant qu'on écrit
    const y = window.scrollY, keep = () => setTimeout(() => window.scrollTo(0, y), 0);
    if (curTab === 'histo' && hs.text != null && !hs.busy && !hx.edit && !hx.mode && !ad.open) loadHisto().then(keep).catch(() => {});
    if (curTab === 'cash' && !cs.busy) loadCash().then(keep).catch(() => {});
    if (curTab === 'mcash') v73Load().catch(() => {});
    if (v92.open === 'maths') (v92Appr() ? loadCash() : v73Load()).then(() => v92Maths()).catch(() => {});
  } catch (e) {} }, 2500);
}
setTimeout(() => { arOn = true; }, 8000);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') autoRefresh(); });
function setTab(t) {
  if (t === 'histo' && typeof drawHisto === 'function') setTimeout(drawHisto, 0);
  if (t === 'cash') setTimeout(() => loadCash(), 0);
  if (typeof fx !== 'undefined' && fx.id && t !== 'direct') closeFocus();
  if (locked() && (t === 'direct' || t === 'stock' || t === 'cash')) t = 'soiree';
  curTab = t;
  document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('on', b.dataset.t === t));
  if (t === 'mhist') setTimeout(v72Hist, 0); if (t === 'mstock') setTimeout(v72Stock, 0); if (t === 'mcash') { v73.sel = null; setTimeout(v73Load, 0); } // v72 + v73
  ['direct', 'stock', 'soiree', 'equipe', 'histo', 'cash', 'mhist', 'mstock', 'mcash'].forEach((x) => { const el = $('tab' + x[0].toUpperCase() + x.slice(1)); if (el) el.classList.toggle('hide', x !== t); });
}

// ---------- Équipe (propriétaire seulement) ----------
// members/{id} : nom, rôle, fait aussi des livraisons, actif, compte de connexion actuel.
// paies/{id}   : paie par livraison (seulement le propriétaire et la personne elle-même la voient).
let team = {}, paies = {}, retires = new Set(); // v139 : retires = personnes enlevées de partout (historique gardé)
const paieTxt = (p) => (p == null ? 'paie à entrer' : p + ' $ / livraison');
// v48 : Alpha = compte de test (seulement lui). Le robot efface ses traces 15 min après chaque action (v62).
const isAlpha = (id) => id === 'alpha';
const alphaTag = (id) => isAlpha(id) ? ' <span style="font-size:11px;font-weight:700;background:#7c3aed;color:#fff;border-radius:6px;padding:2px 6px;vertical-align:middle">🧪 TEST</span>' : '';
function renderTeam() {
  const ids = Object.keys(team).sort((a, b) => (team[a].nom || '').localeCompare(team[b].nom || '', 'fr'));
  let d = '', l = '';
  ids.forEach((id) => {
    const p = team[id];
    const sub = isAlpha(id) ? '🧪 Compte de test · effacé 15 min après chaque action' : p.role === 'livreur' ? (p.uber ? '🚕 Uber / pick-up · ' : '') + paieTxt(paies[id]) : (p.livre ? 'Fait aussi des livraisons · ' + paieTxt(paies[id]) : 'Ne livre pas');
    const h = '<div class="row' + (p.actif ? '' : ' off') + '" data-id="' + esc(id) + '"><div><div class="n">' + esc(p.nom) + alphaTag(id) +
      '<span class="pill p-' + (p.actif ? p.role : 'off') + '">' + (p.actif ? ROLES[p.role] : 'Désactivé') + '</span></div><div class="s">' + sub + '</div></div><span class="small">›</span></div>';
    if (p.role === 'livreur') l += h; else d += h;
  });
  $('lDisp').innerHTML = d || '<div class="small">Personne pour l’instant</div>';
  $('lLiv').innerHTML = l || '<div class="small">Personne pour l’instant</div>';
  document.querySelectorAll('#tabEquipe .row').forEach((r) => { r.onclick = () => openMember(r.dataset.id); });
}

let F = null; // fiche ouverte
function closeSheet() { $('sheet').classList.add('hide'); F = null; }
$('sheet').onclick = (e) => { if (e.target.id === 'sheet') closeSheet(); };
$('addBtn').onclick = () => { F = { mode: 'add', nom: '', role: 'livreur', livre: false, paie: null, pwd: '' }; drawSheet(); $('sheet').classList.remove('hide'); };
function openMember(id) {
  const p = team[id]; if (!p) return;
  F = { mode: 'edit', id, nom: p.nom, role: p.role, livre: !!p.livre, uber: !!p.uber, paie: paies[id] == null ? null : paies[id], pwd: '' };
  drawSheet(); $('sheet').classList.remove('hide');
}
const needPaie = () => F.role === 'livreur' || F.livre;

function roleBlock() {
  return '<div class="label">Rôle</div><div class="seg">' + ['livreur', 'limite', 'complet'].map((r) =>
    '<button data-r="' + r + '" class="' + (F.role === r ? 'on' : '') + '">' + ROLES[r] + '</button>').join('') + '</div>' +
    '<p class="small" style="margin-top:0">' + DESC[F.role] + '</p>' +
    (F.role !== 'livreur' ? '<label class="chk"><input type="checkbox" id="fLivre" ' + (F.livre ? 'checked' : '') + '> Fait aussi des livraisons</label>' : '') +
    (F.role === 'livreur' ? '<label class="chk"><input type="checkbox" id="fUber" ' + (F.uber ? 'checked' : '') + '> 🚕 Fait seulement Uber et pick-up</label>' +
      (F.uber ? '<p class="small" style="margin-top:0">Il ne reçoit jamais de commande automatique : le dispatch lui envoie avec « 🚕 Uber » ou « 📍 Pick-up ».</p>' : '') : '') +
    (needPaie() ? '<div class="label">Paie par livraison ($)</div><input id="fPaie" type="number" inputmode="numeric" min="0" value="' + (F.paie == null ? '' : F.paie) + '">' : '');
}
function drawSheet() {
  let h = '';
  if (F.mode === 'add') {
    h = '<div class="label">Ajouter quelqu’un</div>' +
      '<input id="fNom" placeholder="Nom (ex. FMJ)" autocapitalize="words" value="' + esc(F.nom) + '">' + '<div class="small" id="fAlpha" style="color:#c4b5fd;margin:4px 0 8px' + (isAlpha(slugFor(F.nom)) ? '' : ';display:none') + '">🧪 Compte de test activé tout seul (nom « Alpha »). Le robot effacera ses affaires 15 min après chaque action et remettra le stock d’où il vient.</div>' + roleBlock() +
      '<div class="label">Mot de passe (tu le choisis, 6 caractères min.)</div><input id="fPwd" type="text" autocomplete="off" autocapitalize="none" value="' + esc(F.pwd) + '">' +
      '<div class="err" id="fErr"></div>' +
      '<div class="two"><button class="btn ghost" id="fCancel">Annuler</button><button class="btn ok" id="fSave">Ajouter</button></div>';
  } else if (F.mode === 'edit') {
    const p = team[F.id];
    h = '<div class="label">' + esc(p.nom) + '</div>' +
      (isOwner() && p.role !== 'proprio' ? '<button class="btn" id="fHist" style="margin-bottom:10px;border-color:#4b5563">📜 Historique avec le dispatch</button>' : '') + // v64
      (p.actif && ['livreur', 'limite'].includes(p.role) ? '<button class="btn" id="fMsg" style="margin-bottom:10px">💬 Envoyer un message à ' + esc(p.nom) + '</button>' : '') +
      roleBlock() + '<div class="err" id="fErr"></div>' +
      '<button class="btn ok" id="fSave" style="margin-bottom:8px">Enregistrer</button>' +
      '<button class="btn ghost" id="fPwdBtn" style="margin-bottom:8px">🔑 Nouveau mot de passe</button>' +
      (p.actif ? '<button class="btn red" id="fToggle" style="margin-bottom:8px">Désactiver (ne peut plus se connecter)</button>'
               : '<button class="btn ghost" id="fToggle" style="margin-bottom:8px">Réactiver</button>') +
      '<button class="btn ghost" id="fCancel">Fermer</button>';
  } else if (F.mode === 'pwd') {
    h = '<div class="label">Nouveau mot de passe pour ' + esc(team[F.id].nom) + '</div>' +
      '<input id="fPwd" type="text" autocomplete="off" autocapitalize="none" placeholder="6 caractères min.">' +
      '<p class="small" style="margin-top:0">Il sera déconnecté de ses téléphones et devra utiliser le nouveau.</p><div class="err" id="fErr"></div>' +
      '<div class="two"><button class="btn ghost" id="fBack">Retour</button><button class="btn ok" id="fSave">Changer</button></div>';
  } else if (F.mode === 'give') {
    h = '<div class="label">✅ C’est fait. À envoyer à ' + esc(F.nom) + '</div>' +
      '<div class="give" id="give">Lien : ' + LIEN + '\nNom : ' + esc(F.nom) + '\nMot de passe : ' + esc(F.pwd) + '</div>' +
      '<p class="small" style="margin-top:0">Envoie-le par Signal. Le mot de passe n’est montré qu’une seule fois ici.</p>' +
      '<div class="two"><button class="btn ghost" id="fCopy">Copier</button><button class="btn ok" id="fCancel">OK</button></div>';
  }
  $('sheetBody').innerHTML = h;
  const on = (id, ev, fn) => { const el = $(id); if (el) el[ev] = fn; };
  on('fNom', 'oninput', (e) => { F.nom = e.target.value; const a = $('fAlpha'); if (a) a.style.display = isAlpha(slugFor(F.nom)) ? '' : 'none'; });
  on('fPwd', 'oninput', (e) => { F.pwd = e.target.value; });
  on('fPaie', 'oninput', (e) => { F.paie = e.target.value === '' ? null : Number(e.target.value); });
  on('fLivre', 'onchange', (e) => { F.livre = e.target.checked; drawSheet(); });
  on('fUber', 'onchange', (e) => { F.uber = e.target.checked; if (F.uber && F.paie == null) F.paie = 25; drawSheet(); });
  document.querySelectorAll('#sheetBody .seg button').forEach((b) => { b.onclick = () => { F.role = b.dataset.r; drawSheet(); }; });
  on('fCancel', 'onclick', closeSheet);
  on('fBack', 'onclick', () => { F.mode = 'edit'; drawSheet(); });
  on('fPwdBtn', 'onclick', () => { F.mode = 'pwd'; F.pwd = ''; drawSheet(); });
  on('fMsg', 'onclick', () => { const id = F.id; closeSheet(); openDmWith(id); });
  on('fHist', 'onclick', () => { const id = F.id; closeSheet(); openLh(id); });
  on('fToggle', 'onclick', () => busy(toggleMember));
  on('fCopy', 'onclick', () => { try { navigator.clipboard.writeText($('give').textContent).catch(() => {}); $('fCopy').textContent = 'Copié ✓'; } catch (e) {} });
  on('fSave', 'onclick', () => busy(F.mode === 'add' ? addMember : F.mode === 'edit' ? saveMember : changePwd));
}
const err = (t) => { if ($('fErr')) $('fErr').textContent = t; };
async function busy(fn) {
  const btns = document.querySelectorAll('#sheetBody button'); btns.forEach((b) => { b.disabled = true; });
  try { await fn(); } catch (e) { err(msg(e)); }
  document.querySelectorAll('#sheetBody button').forEach((b) => { b.disabled = false; });
}

// Crée un compte de connexion sans déconnecter le propriétaire.
async function newLogin(email, pwd) {
  const cred = await createUserWithEmailAndPassword(auth2, email, pwd);
  const uid = cred.user.uid;
  await signOut(auth2);
  return uid;
}

async function addMember() {
  const nom = F.nom.trim().replace(/\s+/g, ' ');
  const id = slugFor(nom);
  if (!id) return err('Écris un nom.');
  if (id === 'proprietaire' || team[id]) return err('Ce nom existe déjà.');
  if (needPaie() && (F.paie == null || isNaN(F.paie) || F.paie < 0)) return err('Écris la paie par livraison.');
  if (F.pwd.length < 6) return err('Mot de passe : au moins 6 caractères.');
  const ex = await getDoc(doc(db, 'logins', id));
  if (ex.exists()) return err('Ce nom existe déjà.');
  const email = id + DOMAINE;
  const uid = await newLogin(email, F.pwd);
  const livre = F.role !== 'livreur' && F.livre, uber = F.role === 'livreur' && !!F.uber;
  const b = writeBatch(db);
  b.set(doc(db, 'members', id), { nom, role: F.role, livre, uber, actif: true, uid, creeLe: serverTimestamp(), ...(isAlpha(id) ? { test: true } : {}) });
  b.set(doc(db, 'paies', id), { paie: needPaie() ? Number(F.paie) : 0 });
  b.set(doc(db, 'users', uid), { nom, mid: id, role: F.role, livre, uber, actif: true });
  b.set(doc(db, 'logins', id), { email });
  await b.commit();
  F.nom = nom; F.mode = 'give'; drawSheet();
}

async function saveMember() {
  if (needPaie() && (F.paie == null || isNaN(F.paie) || F.paie < 0)) return err('Écris la paie par livraison.');
  const p = team[F.id];
  const livre = F.role !== 'livreur' && F.livre, uber = F.role === 'livreur' && !!F.uber;
  const b = writeBatch(db);
  b.update(doc(db, 'members', F.id), { role: F.role, livre, uber });
  b.set(doc(db, 'paies', F.id), { paie: needPaie() ? Number(F.paie) : 0 });
  if (p.uid) b.update(doc(db, 'users', p.uid), { role: F.role, livre, uber });
  await b.commit();
  closeSheet();
}

async function toggleMember() {
  const p = team[F.id];
  const actif = !p.actif;
  const b = writeBatch(db);
  b.update(doc(db, 'members', F.id), { actif });
  if (p.uid) b.update(doc(db, 'users', p.uid), { actif });
  await b.commit();
  closeSheet();
}

// Nouveau mot de passe : on crée un nouveau compte de connexion pour la même personne
// et on supprime l'ancien accès (la personne est déconnectée partout).
async function changePwd() {
  if (F.pwd.length < 6) return err('Au moins 6 caractères.');
  const p = team[F.id];
  const email = F.id + '.' + Date.now().toString(36) + DOMAINE;
  const uid = await newLogin(email, F.pwd);
  const b = writeBatch(db);
  b.set(doc(db, 'users', uid), { nom: p.nom, mid: F.id, role: p.role, livre: !!p.livre, uber: !!p.uber, actif: !!p.actif });
  if (p.uid) b.delete(doc(db, 'users', p.uid));
  b.update(doc(db, 'members', F.id), { uid });
  b.set(doc(db, 'logins', F.id), { email });
  await b.commit();
  F.nom = p.nom; F.mode = 'give'; drawSheet();
}

// =====================================================================
// Version 3 : stock des dispatchs + check-in
// =====================================================================
// stocks/{id}     : { L, XL } ce que chaque personne a sur elle (id = nom simplifié).
// mouvements/{…}  : historique : de → vers, quantités, par qui.
// soirees/{…}     : la soirée d'un livreur : demande → load → ouverte (ou refusée / annulée).

const RESERVE = 'reserve';
// v108 : drinks (bouteilles) — même chemin que L/XL ; paye du livreur inchangée.
const DK = ['CASAR', 'GRE', 'R1800'], DKN = { CASAR: 'CASAR', GRE: 'GRE', R1800: '1800R' }, DKP = { CASAR: 150, GRE: 100, R1800: 100 };
const dkN = (o) => (o ? DK.reduce((a, k) => a + (Number(o[k]) || 0), 0) : 0);
const dkTot = (o) => (o ? DK.reduce((a, k) => a + (Number(o[k]) || 0) * DKP[k], 0) : 0);
const dkTxt = (o) => DK.filter((k) => o && o[k]).map((k) => o[k] + ' ' + DKN[k]).join(' · ');
const dkPick = (o) => { const r = {}; DK.forEach((k) => { const v = Math.round(Number(o && o[k]) || 0); if (v) r[k] = v; }); return r; };
const dkRowH = (k, v, attr, prix) => '<div style="display:flex;align-items:center;justify-content:space-between;margin:6px 0"><span style="font-weight:800;white-space:nowrap">' + DKN[k] + (prix ? ' <small style="color:var(--muted);font-weight:400">' + DKP[k] + ' $</small>' : '') + '</span><span style="display:flex;align-items:center;gap:8px"><button class="btn ghost" type="button" style="width:44px;height:40px;padding:0;margin:0;font-size:20px" ' + attr + '="' + k + '" data-d="-1">−</button><b style="min-width:28px;text-align:center;font-size:20px' + (v ? ';color:#c084fc' : '') + '">' + v + '</b><button class="btn ghost" type="button" style="width:44px;height:40px;padding:0;margin:0;font-size:20px" ' + attr + '="' + k + '" data-d="1">+</button></span></div>';
const dkRowS = (k, v, attr, mx) => '<div style="display:flex;align-items:center;justify-content:space-between;margin:6px 0"><span style="font-weight:800;white-space:nowrap">' + DKN[k] + ' <small style="color:var(--muted);font-weight:400">sur ' + (mx || 0) + '</small></span><span style="display:flex;align-items:center;gap:8px"><button class="btn ghost" type="button" style="width:44px;height:40px;padding:0;margin:0;font-size:20px" ' + attr + '="' + k + '|-1">−</button><b style="min-width:28px;text-align:center;font-size:20px' + (v ? ';color:#c084fc' : '') + '">' + v + '</b><button class="btn ghost" type="button" style="width:44px;height:40px;padding:0;margin:0;font-size:20px" ' + attr + '="' + k + '|1">+</button></span></div>';
const dkBox = (inner, xId) => '<div style="border:1px solid #6b21a8;background:#140c1f;border-radius:12px;padding:8px 10px;margin:8px 0"><div style="display:flex;justify-content:space-between;font-size:13px;font-weight:800;color:#d8b4fe"><span>🍾 Drinks</span>' + (xId ? '<button class="linkbtn" type="button" id="' + xId + '" style="color:#d8b4fe">✕</button>' : '') + '</div>' + inner + '</div>';
const dkInc = (o, sg) => { const r = {}; DK.forEach((k) => { const v = Math.round(Number(o && o[k]) || 0); if (v) r[k] = increment(sg * v); }); return r; };
// Le dispatch complet (MOUSSE) a deux piles : ce qu'il a sur lui, et son dépôt (ce qu'il garde ailleurs).
const DEP = (id) => id + '-depot';
const isDep = (id) => /-depot$/.test(id || '');
const ACTIVES = ['demande', 'load', 'ouverte'];
let stocks = {}, soirees = {}, mySoiree = null, mvts = [];
const nomDe = (id) => (id === RESERVE ? 'Réserve' : id === 'proprietaire' ? OWNER : isDep(id) ? 'Dépôt de ' + nomDe(id.replace(/-depot$/, '')) : (team[id] && team[id].nom) || id);
const hhmm = (ts) => { const d = ts && ts.toDate ? ts.toDate() : (ts ? new Date(ts) : null); return d ? d.getHours() + ':' + String(d.getMinutes()).padStart(2, '0') : ''; };
const qty = (o) => (o.L || 0) + ' L · ' + (o.XL || 0) + ' XXL' + (dkN(o) ? ' · 🍾 ' + dkTxt(o) : '');

function startLive() {
  finState.team = null; finState.me = null; setTimeout(initFin, 0);
  dm.all = []; dm.lus = {}; dm.mine = []; dm.open = null; dm.ready = false; setTimeout(startDm, 0);
  rm.mine = []; rm.toMe = []; rm.dispos = {}; dispoOn = null; setTimeout(startRemises, 0); setTimeout(startFil, 0);
  dt.all = []; dt.mine = []; dt.okRappel = false; setTimeout(startDettes, 0);
  ret.toMe = []; ret.mine = []; ret.f = null; setTimeout(startRetours, 0);
  dons.list = []; setTimeout(startDons, 0);
  setTimeout(startV72, 0); // v72
  setTimeout(startV73, 0); // v73
  setTimeout(startV123, 0); // v123 : ajustements obligatoires
  setTimeout(startV125, 0); // v125 : appels anonymes (438)
  setTimeout(startV75, 0); // v75
  setTimeout(startV78, 0); // v78
  setTimeout(startV82, 0); // v82
  setTimeout(startV86, 0); // v86
  setTimeout(startV92, 0); // v92 : dépenses
  ss.list = null; ss.ask = null; lastPing = 0; setTimeout(startSessions, 0);
  sortis = {}; setTimeout(startSortis, 0);
  stops.push(onSnapshot(collection(db, 'members'), (qs) => { team = {}; retires = new Set(); qs.forEach((d) => { if (d.data().retire) { retires.add(d.id); return; } if (!hidId(d.id)) team[d.id] = d.data(); }); renderTeam(); limStocks(); renderAll(); }, () => {}));
  if (isOwner()) stops.push(onSnapshot(collection(db, 'paies'), (qs) => { paies = {}; qs.forEach((d) => { paies[d.id] = d.data().paie; }); renderTeam(); }, () => {}));
  else if (me.mid) stops.push(onSnapshot(doc(db, 'paies', me.mid), (s) => { if (s.exists()) paies[me.mid] = s.data().paie; }, () => {}));
  // Stock : le propriétaire et le dispatch complet voient tout ; les autres seulement le leur.
  if (isOwner() || me.role === 'complet') {
    stops.push(onSnapshot(collection(db, 'stocks'), (qs) => { stocks = {}; qs.forEach((d) => { stocks[d.id] = d.data(); }); renderAll(); }, () => {}));
  } else {
    stops.push(onSnapshot(doc(db, 'stocks', me.mid), (s) => { if (s.exists()) stocks[me.mid] = s.data(); else delete stocks[me.mid]; renderAll(); }, () => {}));
    stops.push(() => { Object.keys(limSt).forEach((k) => { limSt[k](); delete limSt[k]; }); stocks = {}; });
  }
  if (isOwner() || isStaff()) {
    stops.push(onSnapshot(query(collection(db, 'soirees'), where('statut', 'in', ACTIVES)), (qs) => { soirees = {}; qs.forEach((d) => { if (!hidDoc(d.data())) soirees[d.id] = d.data(); }); renderAll(); }, (e) => console.warn(e)));
    stops.push(onSnapshot(query(collection(db, 'mouvements'), orderBy('le', 'desc'), limit(15)), (qs) => { mvts = []; qs.forEach((d) => { if (!hidDoc(d.data())) mvts.push(d.data()); }); renderAll(); }, () => {}));
  }
  if (delivers()) {
    stops.push(onSnapshot(query(collection(db, 'soirees'), where('mid', '==', me.mid), where('statut', 'in', ACTIVES)), (qs) => {
      const wasLocked = locked();
      mySoiree = null; qs.forEach((d) => { mySoiree = Object.assign({ id: d.id }, d.data()); }); renderSoiree();
      // lost : quand il commence ou arrête le dispatch, on recharge pour ouvrir (ou fermer) l'accès aux données du dispatch.
      if (me.role === 'limite' && wasLocked !== locked()) { setTimeout(() => location.reload(), 300); return; }
      document.querySelectorAll('#tabs button').forEach((b) => { b.disabled = locked() && (b.dataset.t === 'direct' || b.dataset.t === 'stock'); });
      if (locked()) setTab('soiree'); else if (wasLocked) setTab('direct');
      drawDm(); drawMine(); drawCashBtn(); syncDispo(); try { v72Alerts(); } catch (e) {} // v75 : « Es-tu encore là ? »
    }, (e) => console.warn(e)));
  }
  startOrders();
  renderAll(); renderSoiree();
  if (delivers() || isStaff() || isOwner()) saveToken(false);
}
// v106 : En direct réorganisé — sur moi (petit) · à faire · À ASSIGNER (gros) · Maintenant (si quelqu'un attend) · livreurs en lignes (+ file du livreur choisi)
let v106Done = false;
function v106Layout() {
  if (v106Done || !$('tabDirect')) return; v106Done = true;
  const T = $('tabDirect'), at = (id) => $(id);
  const css = document.createElement('style');
  css.textContent = '.v106me{font-size:13px;color:var(--muted);margin:0 2px}.v106me b{color:var(--text)}' +
    '.v106free{background:#3a2a0e;border:2px solid #f5b301;border-radius:16px;padding:12px 12px 4px;margin-bottom:14px}.v106free #freeLbl{color:#fde68a;font-size:17px;font-weight:900;letter-spacing:0;text-transform:none;margin:0 0 8px}' +
    '.v106n2{display:inline-block;background:#f5b301;color:#111;border-radius:99px;padding:0 9px;margin-left:4px;font-size:15px}' +
    '.v106free .dc.org,.v106free .dc.red{background:var(--card)}' +
    '.v106ok{background:#0f2a1a;border:1px solid #166534;border-radius:14px;padding:11px 13px;margin-bottom:14px;color:#86efac;font-weight:800}.v106ok #freeLbl{display:none}' +
    '#pills.lvps{display:block;overflow:visible;margin-bottom:6px}' +
    '.v106r{display:flex;align-items:center;gap:10px;background:var(--card);border:1px solid var(--line);border-radius:14px;padding:10px 12px;margin-bottom:6px;cursor:pointer}.v106r.on{border-color:var(--accent)}' +
    '.v106r .dt{flex:0 0 9px;width:9px;height:9px;border-radius:50%}.v106n{flex:1;min-width:0}.v106n b{font-size:15px}.v106s{font-size:13px;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.v106s b{color:var(--text);font-size:13px}' +
    '#tabDirect{padding-bottom:90px}#tabDirect #dErr:empty{display:none}.v106w{font-size:12px;color:#fcd34d;font-weight:600;margin-left:4px}.v106w.old{color:#fca5a5}' +
    '#pills #service{margin:-2px 0 10px 10px;padding-left:10px;border-left:2px solid var(--accent)}' +
    '.v106k{font-weight:800;font-size:15px;white-space:nowrap}.v106k span{color:var(--muted);font-weight:600;font-size:12px}.v106k.low{color:#fb923c}.v106c{color:var(--muted)}';
  document.head.appendChild(css);
  // ordre : stockBar (sur moi) → todo → nouvelle commande → À assigner → Maintenant → livreurs → file choisie
  const lbl = [...T.children].find((e) => e.classList.contains('label') && /Maintenant/.test(e.textContent)); if (lbl) lbl.id = 'nowLbl';
  const order = ['focusView', 'notifD', 'detteRappelD', 'donCard', 'remCard', 'retCard', 'detteCard', 'stockBar', 'todoCard', 'cmdNew', 'dErr', 'freeCard', 'nowLbl', 'nowBox', 'pills', 'service', 'doneLine', 'dmCard', 'finTeam', 'myStockCard'];
  order.forEach((id) => { const e = at(id); if (e) T.appendChild(e); });
  if (at('myStockCard')) at('myStockCard').style.display = 'none';
  if (at('freeLbl')) at('freeLbl').style.marginTop = '0';
}
function renderAll() { try { v106Layout(); } catch (e) {} if (!me) return; if (isOwner() || isStaff()) { renderDirect(); renderStock(); } if (typeof drawDm === 'function') drawDm(); }
const st = (id) => stocks[id] || { L: 0, XL: 0 };

// ---------- En direct (dispatch) ----------
const drafts = {}; // load en cours de préparation par demande
function renderDirect() {
  const mine = st(me.mid);
  $('myStockCard').classList.toggle('hide', isOwner());
  $('msL').textContent = mine.L || 0; $('msXL').textContent = mine.XL || 0;
  const dep = st(DEP(me.mid));
  $('msDep').classList.toggle('hide', me.role !== 'complet');
  $('msDep').textContent = 'Au dépôt : ' + qty(dep);
  // v26 : en haut d'En direct, ce qui reste à MOUSSE (sur lui) et dans son dépôt — pour le propriétaire et MOUSSE.
  const bar = $('stockBar');
  if (bar) {
    const cid = me.role === 'complet' ? me.mid : Object.keys(team).find((id) => team[id].actif && team[id].role === 'complet');
    if ((isOwner() || me.role === 'complet') && cid) {
      const a = st(cid), d = st(DEP(cid)), moi = cid === me.mid;
      // v106 : une petite ligne « sur moi » (le dépôt reste dans 📦 Stock)
      bar.innerHTML = '<div class="v106me">📦 ' + (moi ? 'Sur moi' : esc(nomDe(cid)) + ' (sur lui)') + ' : <b>' + (a.L || 0) + ' L · ' + (a.XL || 0) + ' XXL' + (dkN(a) ? ' · 🍾 ' + esc(dkTxt(a)) : '') + '</b></div>';
      bar.classList.remove('hide');
    } else if (isStaff() && me.mid) { const a = st(me.mid); bar.innerHTML = '<div class="v106me">📦 Sur moi : <b>' + (a.L || 0) + ' L · ' + (a.XL || 0) + ' XXL' + (dkN(a) ? ' · 🍾 ' + esc(dkTxt(a)) : '') + '</b></div>'; bar.classList.remove('hide'); } // v106 : lost aussi
    else bar.classList.add('hide');
  }
  const list = Object.keys(soirees).map((id) => Object.assign({ id }, soirees[id])).sort((a, b) => ((a.demandeLe && a.demandeLe.seconds) || 0) - ((b.demandeLe && b.demandeLe.seconds) || 0));
  const todo = list.filter((s) => s.statut === 'demande');
  const att = list.filter((s) => s.statut === 'load');
  const srv = list.filter((s) => s.statut === 'ouverte');
  $('todoN').textContent = todo.length; $('todoN').classList.toggle('hide', !todo.length);
  if ($('todoCard')) $('todoCard').classList.toggle('hide', !todo.length && !att.length);
  // Ne pas redessiner une demande pendant qu'on tape dedans.
  const focused = document.activeElement && document.activeElement.closest && document.activeElement.closest('#todo');
  if (!focused) {
    $('todo').innerHTML = (todo.map(reqHtml).join('') + att.map((s) => '<div class="item"><div class="wait"><span class="dot"></span><b>' + esc(s.nom) + '</b>&nbsp;vérifie son load…</div><div class="small">' + qty(s.load || {}) + ' de ' + esc(nomDe(s.load && s.load.de)) + '</div></div>').join('')) ||
      '<div class="small">Rien pour l’instant. Les demandes de check-in apparaissent ici toutes seules.</div>';
    todo.forEach(bindReq);
  }
  if (!NF) renderNew();
  renderQueues();
}
function loadSrc(d) { return isOwner() ? RESERVE : me.role === 'complet' && d.src === DEP(me.mid) ? DEP(me.mid) : me.mid; }
function canAuthorize(s) { return isOwner() || me.role === 'complet' || s.mid !== me.mid; }
function reqHtml(s) {
  const d = drafts[s.id] || (drafts[s.id] = { L: (s.load && s.load.L) || 0, XL: (s.load && s.load.XL) || 0, adr: s.adresse || '' });
  if (isDispMode(s)) { d.L = 0; d.XL = 0; }
  const self = s.mid === me.mid;
  if (isDispMode(s) && !self) return '<div class="item" data-sid="' + s.id + '"><b>' + esc(s.nom) + ' veut faire le 🧭 DISPATCH</b> <span class="small">· ' + hhmm(s.demandeLe) + '</span>' +
    '<input class="rAdr hide" value="' + esc(d.adr) + '"><p class="small">Il pourra voir les commandes, les messages et faire des loads de son stock.</p>' +
    '<div class="two"><button class="btn red rNo">Refuser</button><button class="btn ok rYes">Autoriser</button></div><div class="err rErr"></div></div>';
  if (self && !canAuthorize(s)) return '<div class="item"><div class="wait"><span class="dot"></span><b>Ta soirée</b>&nbsp;attend MOUSSE ou Wayne.</div></div>';
  const src = loadSrc(d);
  const have = st(src);
  const over = !isOwner() && (d.L > (have.L || 0) || d.XL > (have.XL || 0));
  const gard = st(s.mid);
  return '<div class="item" data-sid="' + s.id + '"><b>' + esc(s.nom) + (s.mode === 'les2' ? ' veut LIVRER + faire le 🧭 DISPATCH' : ' veut commencer') + '</b> <span class="small">· ' + hhmm(s.demandeLe) + '</span>' +
    (s.refusLe ? '<div class="small" style="color:var(--danger)">A refusé le dernier load (pas le bon compte).</div>' : '') +
    '<div class="label" style="margin-top:10px">Adresse de départ (tu peux corriger)</div><input class="rAdr" value="' + esc(d.adr) + '">' +
    ((isOwner() || me.role === 'complet') && (gard.L || gard.XL) ? '<div class="small" style="margin:-2px 0 8px">Il a déjà sur lui : ' + qty(gard) + '</div>' : '') +
    (self ? '<div class="small" style="margin-bottom:8px">C’est toi : ta soirée s’ouvre avec ton stock.</div>' :
      '<div class="label">Load à lui envoyer' + (isOwner() ? ' (de la réserve)' : me.role === 'limite' ? ' (de ton stock)' : '') + '</div>' +
      (me.role === 'complet' ? '<div class="who">' + [[me.mid, 'De moi (' + qty(st(me.mid)) + ')'], [DEP(me.mid), 'Du dépôt (' + qty(st(DEP(me.mid))) + ')']].map((x) =>
        '<button class="rSrc ' + (src === x[0] ? 'on' : '') + '" data-src="' + x[0] + '">' + x[1] + '</button>').join('') + '</div>' : '') +
      '<div class="step"><span>L</span><button data-k="L" data-d="-1">−</button><div class="v">' + d.L + '</div><button data-k="L" data-d="1">+</button></div>' +
      '<div class="step"><span>XXL</span><button data-k="XL" data-d="-1">−</button><div class="v">' + d.XL + '</div><button data-k="XL" data-d="1">+</button></div>' +
      (over ? '<div class="err">Tu n’as que ' + qty(have) + '.</div>' : '') +
      (!d.L && !d.XL ? '<div class="small" style="margin-bottom:8px">Sans load, il part avec ce qu’il a déjà.</div>' : '')) +
    (canAuthorize(s) ? '<div class="two"><button class="btn red rNo">Refuser</button><button class="btn ok rYes" ' + (over ? 'disabled' : '') + '>' + (self ? 'Ouvrir ma soirée' : 'Autoriser + envoyer') + '</button></div>'
      : '<div class="small">MOUSSE ou Wayne doit autoriser ta propre soirée.</div>') +
    '<div class="err rErr"></div></div>';
}
function bindReq(s) {
  const el = document.querySelector('#todo [data-sid="' + s.id + '"]'); if (!el || !el.querySelector('.rAdr')) return;
  const d = drafts[s.id];
  el.querySelector('.rAdr').oninput = (e) => { d.adr = e.target.value; };
  el.querySelectorAll('.rSrc').forEach((b) => { b.onclick = () => { d.src = b.dataset.src; renderDirect(); }; });
  el.querySelectorAll('.step button').forEach((b) => { b.onclick = () => { d[b.dataset.k] = Math.max(0, d[b.dataset.k] + Number(b.dataset.d)); document.activeElement.blur(); renderDirect(); }; });
  const yes = el.querySelector('.rYes'), no = el.querySelector('.rNo');
  if (yes) yes.onclick = () => run(el, () => authorize(s, d));
  if (no) no.onclick = () => run(el, () => refuseReq(s));
}
async function run(el, fn) {
  el.querySelectorAll('button').forEach((b) => { b.disabled = true; });
  try { await fn(); } catch (e) { const er = el.querySelector('.rErr'); if (er) er.textContent = msg(e); el.querySelectorAll('button').forEach((b) => { b.disabled = false; }); }
}
async function authorize(s, d) {
  const b = writeBatch(db);
  const ref = doc(db, 'soirees', s.id);
  if (s.mid === me.mid || (!d.L && !d.XL)) {
    // Sa propre soirée, ou aucun load à envoyer (il part avec ce qu'il a déjà) : ouverte tout de suite.
    b.update(ref, { statut: 'ouverte', adresse: d.adr, autorisePar: me.mid, ouverteLe: serverTimestamp() });
  } else {
    const src = loadSrc(d);
    b.update(ref, { statut: 'load', adresse: d.adr, autorisePar: me.mid, autoriseLe: serverTimestamp(), load: { L: d.L, XL: d.XL, de: src } });
    if (src !== RESERVE && (d.L || d.XL)) b.set(doc(db, 'stocks', src), { L: increment(-d.L), XL: increment(-d.XL) }, { merge: true });
  }
  // lost fait le dispatch ce soir : la permission (vérifiée par les règles) pointe vers cette soirée.
  if (team[s.mid] && team[s.mid].role === 'limite' && doesDisp(s)) b.set(doc(db, 'dispatchOk', s.mid), { sid: s.id, par: me.mid, le: serverTimestamp() });
  await b.commit();
  delete drafts[s.id];
}
async function refuseReq(s) {
  await writeBatch(db).update(doc(db, 'soirees', s.id), { statut: 'refusee', refuseePar: me.mid, finLe: serverTimestamp() }).commit();
  delete drafts[s.id];
}

// ---------- Stock (propriétaire et dispatchs) ----------
const give = { to: null, from: null, L: 0, XL: 0 };
const livreursIds = () => Object.keys(team).filter((id) => team[id].actif && team[id].role === 'livreur');
function giveSources() {
  if (isOwner()) return [RESERVE].concat(Object.keys(team).filter((id) => team[id].actif && team[id].role === 'complet').map(DEP));
  if (me.role === 'complet') return [me.mid, DEP(me.mid)];
  return [me.mid];
}
function giveTargets(from) {
  const disp = Object.keys(team).filter((id) => team[id].actif && (team[id].role === 'complet' || team[id].role === 'limite'));
  const complets = disp.filter((id) => team[id].role === 'complet');
  if (isOwner()) return from === RESERVE ? disp.concat(complets.map(DEP)).concat(livreursIds()) : [RESERVE].concat(disp).concat(livreursIds()); // v138 : du dépôt → ma réserve // propriétaire → MOUSSE, son dépôt, lost, ou un livreur (de la réserve ou du dépôt)
  if (me.role === 'complet') {                                                               // MOUSSE : entre lui et son dépôt, ou à lost
    const other = from === DEP(me.mid) ? me.mid : DEP(me.mid);
    return [other].concat(disp.filter((id) => id !== me.mid)).concat(livreursIds());    // + n'importe quel livreur (il accepte)
  }
  return complets.concat(complets.map(DEP));                                                // lost : seulement retourner à MOUSSE ou à son dépôt
}
// v56 : Lost voit le stock des livreurs (jamais ceux de CACHES), un document à la fois (permis par les règles).
const limSt = {};
const limIds = () => Object.keys(team).filter((id) => id !== me.mid && team[id].role === 'livreur' && !hidId(id) && (team[id].actif || (stocks[id] && (stocks[id].L || stocks[id].XL))))
  .sort((a, b) => team[a].nom.localeCompare(team[b].nom, 'fr'));
function limStocks() {
  if (!me || me.role !== 'limite') return;
  const want = Object.keys(team).filter((id) => id !== me.mid && team[id].role === 'livreur' && !hidId(id));
  Object.keys(limSt).forEach((id) => { if (!want.includes(id)) { limSt[id](); delete limSt[id]; delete stocks[id]; } });
  want.forEach((id) => { if (!limSt[id]) limSt[id] = onSnapshot(doc(db, 'stocks', id), (s) => { if (s.exists()) stocks[id] = s.data(); else delete stocks[id]; renderAll(); }, () => {}); });
}
function renderStock() {
  const all = isOwner() || me.role === 'complet';
  const ids = all ? [].concat(...Object.keys(team).filter((id) => team[id].actif || (stocks[id] && (stocks[id].L || stocks[id].XL)))
    .sort((a, b) => ({ complet: 0, limite: 1, livreur: 2 }[team[a].role] - { complet: 0, limite: 1, livreur: 2 }[team[b].role]) || team[a].nom.localeCompare(team[b].nom, 'fr'))
    .map((id) => (team[id].role === 'complet' ? [id, DEP(id)] : [id]))) : me.role === 'limite' ? [me.mid].concat(limIds()) : [me.mid];
  $('stockList').innerHTML = ids.map((id) => '<div class="srow"><span>' + (isDep(id) ? '&nbsp;&nbsp;↳ ' : '') + esc(isDep(id) ? 'au dépôt' : nomDe(id) + (team[id] && team[id].role === 'complet' ? ' (sur lui)' : '')) + (id === me.mid ? ' · moi' : '') + '</span><b>' + qty(st(id)) + (isOwner() ? ' <button class="linkbtn" data-fix="' + id + '" style="padding:0 0 0 8px">✏️</button>' : '') + '</b></div>' + (isOwner() && fixS.id === id ? fixForm(id) : '')).join('') +
    (isOwner() ? '<button class="linkbtn" id="fixAll" style="margin-top:8px;color:var(--danger)">' + (fixS.all ? 'Appuie encore : tout le monde à 0 L · 0 XXL' : '🔄 Remettre tout le monde à 0') + '</button><div class="err" id="fixErr"></div>' : '');
  bindFix(ids);
  const srcs = giveSources();
  if (srcs.indexOf(give.from) < 0) give.from = srcs[0];
  const tg = giveTargets(give.from);
  $('giveCard').classList.toggle('hide', !tg.length);
  if (give.to && tg.indexOf(give.to) < 0) give.to = null;
  if (!give.to && tg.length === 1) give.to = tg[0];
  const lbl = (id) => (isOwner() && id === RESERVE ? 'Ma réserve' : me.role === 'complet' && id === me.mid ? 'Sur moi' : me.role === 'complet' && id === DEP(me.mid) ? 'Mon dépôt' : nomDe(id));
  $('giveTitle').textContent = isOwner() ? 'Donner du stock' : me.role === 'complet' ? 'Déplacer / donner du stock' : 'Retourner du stock';
  $('giveWho').innerHTML = (srcs.length > 1 ? '<div class="small" style="margin-bottom:6px">De :</div><div class="who" id="giveFrom">' + srcs.map((id) => '<button data-id="' + id + '" class="' + (give.from === id ? 'on' : '') + '">' + esc(id === RESERVE ? 'Réserve' : lbl(id)) + (id === RESERVE ? '' : ' (' + qty(st(id)) + ')') + '</button>').join('') + '</div><div class="small" style="margin-bottom:6px">Vers :</div>' : '') +
    '<div class="who" id="giveTo">' + tg.map((id) => '<button data-id="' + id + '" class="' + (give.to === id ? 'on' : '') + '">' + esc(lbl(id)) + '</button>').join('') + '</div>';
  document.querySelectorAll('#giveFrom button').forEach((b) => { b.onclick = () => { give.from = b.dataset.id; give.to = null; renderStock(); }; });
  document.querySelectorAll('#giveTo button').forEach((b) => { b.onclick = () => { give.to = b.dataset.id; renderStock(); }; });
  $('gL').textContent = give.L; $('gXL').textContent = give.XL;
  { let gd = $('gDk'); if (!gd) { const g0 = $('gXL').closest('.step'); if (g0 && g0.parentNode) { gd = document.createElement('div'); gd.id = 'gDk'; g0.parentNode.insertBefore(gd, g0.nextSibling); } } // v108 : drinks
    if (gd) { gd.innerHTML = '<div class="small" style="margin:6px 0 4px;color:#d8b4fe;font-weight:800">🍾 Drinks</div>' + DK.map((k) => dkRowH(k, give[k] || 0, 'data-gk', false)).join('');
      gd.querySelectorAll('[data-gk]').forEach((b) => { b.onclick = () => { give[b.dataset.gk] = Math.max(0, (give[b.dataset.gk] || 0) + Number(b.dataset.d)); $('gErr').textContent = ''; renderStock(); }; }); } }
  $('gGo').textContent = (isOwner() && give.to === RESERVE ? 'Reprendre' : me.role === 'limite' ? 'Retourner' : me.role === 'complet' && (give.to === me.mid || give.to === DEP(me.mid)) ? 'Déplacer' : 'Donner') + (give.to ? ' → ' + lbl(give.to) : '');
  $('mvts').innerHTML = mvts.map((m) => m.type === 'correction' ? hhmm(m.le) + ' · ✏️ ' + esc(nomDe(m.de)) + ' corrigé : ' + qty(m.avant || {}) + ' → ' + qty(m.apres || {}) + ' · par ' + esc(nomDe(m.par)) : hhmm(m.le) + ' · ' + esc(nomDe(m.de)) + ' → ' + esc(nomDe(m.vers)) + ' : ' + qty(m) + (m.type === 'load' ? ' (load)' : m.type === 'recharge' ? ' (recharge)' : m.type === 'annulation' ? ' (livraison annulée' + (m.client ? ' : ' + esc(m.client) : '') + ')' : m.type === 'ajustement' ? ' (livraison ajustée' + (m.client ? ' : ' + esc(m.client) : '') + ')' : '') + (m.par && m.par !== m.de ? ' · par ' + esc(nomDe(m.par)) : '')).join('<br>') || 'Aucun mouvement pour l’instant.';
}
document.querySelectorAll('#giveCard .step button').forEach((b) => { b.onclick = () => { give[b.dataset.k] = Math.max(0, give[b.dataset.k] + Number(b.dataset.d)); $('gErr').textContent = ''; renderStock(); }; });
$('gGo').onclick = async () => {
  $('gErr').textContent = '';
  if (!give.to) return ($('gErr').textContent = 'Choisis à qui.');
  if (!give.L && !give.XL && !dkN(give)) return ($('gErr').textContent = 'Mets une quantité.');
  const src = give.from || giveSources()[0];
  if (src !== RESERVE && (give.L > (st(src).L || 0) || give.XL > (st(src).XL || 0) || DK.some((k) => (give[k] || 0) > (st(src)[k] || 0)))) return ($('gErr').textContent = 'Tu n’as que ' + qty(st(src)) + '.');
  $('gGo').disabled = true;
  try {
    // v24 : à un livreur → il doit accepter. Le stock sort tout de suite de la source (il y retourne s'il refuse).
    if (team[give.to] && team[give.to].role === 'livreur') {
      const w = writeBatch(db);
      w.set(doc(collection(db, 'dons')), Object.assign({ de: src, vers: give.to, L: give.L, XL: give.XL, par: me.mid, statut: 'attente', le: serverTimestamp() }, dkPick(give)));
      if (src !== RESERVE) w.set(doc(db, 'stocks', src), Object.assign({ L: increment(-give.L), XL: increment(-give.XL) }, dkInc(give, -1)), { merge: true });
      await w.commit();
      notifyMsg(give.to, '📦 ' + nomDe(me.mid) + ' te donne ' + qty(give) + ' — accepte dans Gotham');
      give.L = 0; give.XL = 0; DK.forEach((k) => { give[k] = 0; }); renderStock(); $('gGo').disabled = false; return;
    }
    // v23 : ce que le propriétaire donne à MOUSSE (sur lui ou au dépôt) attend que MOUSSE l'accepte.
    const toComplet = isOwner() && (isDep(give.to) || (team[give.to] && team[give.to].role === 'complet'));
    if (toComplet) {
      const w0 = writeBatch(db);
      w0.set(doc(collection(db, 'dons')), Object.assign({ de: src, vers: give.to, L: give.L, XL: give.XL, par: me.mid, statut: 'attente', le: serverTimestamp() }, dkPick(give)));
      if (src !== RESERVE) w0.set(doc(db, 'stocks', src), Object.assign({ L: increment(-give.L), XL: increment(-give.XL) }, dkInc(give, -1)), { merge: true }); // ex. du dépôt de MOUSSE vers MOUSSE
      await w0.commit();
      const qui = isDep(give.to) ? give.to.replace(/-depot$/, '') : give.to;
      notifyDispatch('📦 Le propriétaire te donne ' + qty(give) + (isDep(give.to) ? ' (au dépôt)' : isDep(src) ? ' (pris de ton dépôt)' : '') + ' — accepte dans Gotham', qui);
      give.L = 0; give.XL = 0; DK.forEach((k) => { give[k] = 0; }); renderStock(); $('gGo').disabled = false; return;
    }
    if (isOwner() && give.to === RESERVE) { // v138 : le propriétaire reprend du dépôt vers sa réserve (rien à accepter, la réserve ne compte rien)
      if (src === RESERVE) return ($('gErr').textContent = 'Choisis le dépôt.');
      const wr = writeBatch(db);
      wr.set(doc(db, 'stocks', src), Object.assign({ L: increment(-give.L), XL: increment(-give.XL) }, dkInc(give, -1)), { merge: true });
      wr.set(doc(collection(db, 'mouvements')), { ...dkPick(give), de: src, vers: RESERVE, L: give.L, XL: give.XL, type: 'retour', par: me.mid, le: serverTimestamp() });
      await wr.commit();
      give.L = 0; give.XL = 0; DK.forEach((k) => { give[k] = 0; }); renderStock(); $('gGo').disabled = false; return;
    }
    const b = writeBatch(db);
    if (src !== RESERVE) b.set(doc(db, 'stocks', src), Object.assign({ L: increment(-give.L), XL: increment(-give.XL) }, dkInc(give, -1)), { merge: true });
    b.set(doc(db, 'stocks', give.to), Object.assign({ L: increment(give.L), XL: increment(give.XL) }, dkInc(give, 1)), { merge: true });
    b.set(doc(collection(db, 'mouvements')), { ...dkPick(give), de: src, vers: give.to, L: give.L, XL: give.XL, type: me.role === 'limite' ? 'retour' : (isDep(src) || isDep(give.to)) && !isOwner() ? 'depot' : 'don', par: me.mid, le: serverTimestamp() });
    await b.commit();
    give.L = 0; give.XL = 0; DK.forEach((k) => { give[k] = 0; }); renderStock();
  } catch (e) { $('gErr').textContent = msg(e); }
  $('gGo').disabled = false;
};

// ---------- Ma soirée (livreur) ----------
const ci = { q: '', pick: null, sugs: [], timer: null, seq: 0 };
// v136 : l'écran du livreur se met à jour tout de suite, même s'il écrit (on garde ce qu'il a tapé).
let v136Key = '';
const v136KeyNow = () => (mySoiree ? mySoiree.id + ':' + mySoiree.statut : '-') + '|' + myCmds.map((c) => c.id + ':' + c.statut + ':' + (c.adresse || '') + ':' + c.ordre).join(',');
function renderSoiree(force) {
  if (!me || !delivers()) return;
  const v136Chg = force === true || v136KeyNow() !== v136Key;
  const v136Typing = document.activeElement && (['mcCash', 'chatTxt', 'dtAmt', 'dtNote', 'lvMix', 'ciPick', 'lvPayTxt'].includes(document.activeElement.id) || (document.activeElement.tagName === 'INPUT' && /^ub/.test(document.activeElement.id || '')));
  if (v136Typing && !v136Chg) return;
  const v136Busy = typeof ret !== 'undefined' && ret.busy;
  if (!v136Chg && v136Busy) return; // ne pas effacer ce qu'il tape
  const v136Keep = v136Typing || v136Busy; // avant, on ne redessinait pas dans ces cas : on garde tout ce qu'il a tapé
  const v136Old = myCmds[0] ? myCmds[0].id : '', v136Was = v136Key.split('|')[1] || '';
  const v136Same = v136Was.split(',')[0].split(':')[0] === v136Old;
  const v136Vals = {}; const v136Ae = document.activeElement, v136Fid = v136Keep && v136Ae && $('soiree') && $('soiree').contains(v136Ae) ? v136Ae.id : '';
  const v136Sel = v136Fid && v136Ae.selectionStart != null ? [v136Ae.selectionStart, v136Ae.selectionEnd] : null;
  if (v136Keep && $('soiree')) $('soiree').querySelectorAll('input[id],textarea[id]').forEach((x) => { if (x.type !== 'checkbox' && x.type !== 'radio' && x.type !== 'file') v136Vals[x.id] = x.value; });
  v136Key = v136KeyNow();
  try { v136Body(); } finally {
    // remettre ce qu'il écrivait (sauf les cases de paiement si sa commande en cours a changé)
    const perCmd = ['lvPayTxt', 'lvMix', 'mcCash'];
    Object.keys(v136Vals).forEach((id) => { const x = $(id); if (!x || (!v136Same && perCmd.includes(id))) return; if (x.value !== v136Vals[id]) x.value = v136Vals[id]; });
    if (v136Fid && $(v136Fid) && document.activeElement !== $(v136Fid) && (v136Same || !perCmd.includes(v136Fid))) { try { $(v136Fid).focus({ preventScroll: true }); if (v136Sel) $(v136Fid).setSelectionRange(v136Sel[0], v136Sel[1]); } catch (e) {} }
  }
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { try { renderSoiree(true); } catch (e) {} } });
window.addEventListener('pageshow', () => { try { renderSoiree(true); } catch (e) {} });
function v136Body() {
  const s = mySoiree, mine = st(me.mid);
  let h = '';
  if (!s) {
    if (me.role === 'limite' && !limJourOk()) ci.mode = 'livreur';
    const dmode = me.role === 'limite' && ci.mode === 'dispatch';
    h = '<div class="card"><div class="label">Commencer ma soirée</div>' +
      (me.role === 'limite' && limJourOk() ? '<p class="small" style="margin-top:0">Ce soir je fais :</p><div class="seg" id="ciMode">' + [['livreur', '🚗 Livreur'], ['dispatch', '🧭 Dispatch'], ['les2', '🚗+🧭 Les deux']].map((x) =>
        '<button data-m="' + x[0] + '" class="' + ((ci.mode || 'livreur') === x[0] ? 'on' : '') + '">' + x[1] + '</button>').join('') + '</div>' : '') +
      (me.role === 'limite' && !limJourOk() ? '<p class="small" style="margin-top:0">🧭 Le dispatch, c’est seulement le lundi et le mardi. Ce soir tu livres.</p>' : '') +
      (dmode ? '' : (me.uber ? ciUberPre() + '<p class="small" style="margin-top:0"><b style="color:var(--text)">1. D’où tu envoies les Uber ?</b><br>Le dispatch s’en sert pour savoir où tu es.</p>' : '<p class="small" style="margin-top:0">Où es-tu en ce moment ?</p>') +
      '<input id="ciAdr" placeholder="Ex. 1400 Sainte-Catherine" autocomplete="off" value="' + esc(ci.q) + '">' +
      '<div id="ciSugs"></div>' +
      '<p class="small" style="margin-top:0">Tu peux aussi écrire une adresse qui n’est pas dans la liste.</p>' + (me.uber ? ciPickHtml() : '')) +
      ((mine.L || mine.XL) ? '<p class="small">Tu as déjà sur toi : <b style="color:var(--text)">' + qty(mine) + '</b></p>' : '') +
      (me.role === 'limite' ? '<p class="small">MOUSSE ou Wayne doit t’autoriser' + (limJourOk() && (ci.mode === 'dispatch' || ci.mode === 'les2') ? ' avant que tu puisses faire le dispatch.' : '.') + '</p>' : '') +
      '<div class="err" id="ciErr"></div><button class="btn ok" id="ciGo">Envoyer la demande</button></div>';
  } else if (s.statut === 'demande') {
    h = '<div class="card"><div class="wait"><span class="dot"></span><b>' + (me.role === 'limite' ? 'En attente de MOUSSE ou de Wayne…' : 'En attente du dispatch…') + '</b></div>' +
      '<p class="small">Adresse envoyée : ' + esc(s.adresse) + '</p><div class="err" id="ciErr"></div><button class="btn ghost" id="ciCancel">Annuler ma demande</button></div>';
  } else if (s.statut === 'load') {
    const L = s.load || {};
    h = '<div class="card alert"><div class="label">Ton load est arrivé</div>' +
      '<p style="margin:0 0 10px">' + esc(nomDe(L.de)) + ' t’envoie <b>' + (L.L || 0) + ' L</b> et <b>' + (L.XL || 0) + ' XXL</b>.</p>' +
      '<p class="small" style="margin-top:0">Compte avant d’accepter. Avec ce que tu as déjà, tu auras ' + ((L.L || 0) + (mine.L || 0)) + ' L · ' + ((L.XL || 0) + (mine.XL || 0)) + ' XXL.</p>' +
      '<div class="err" id="ciErr"></div><div class="two"><button class="btn red" id="ciRefuse">Pas le bon compte</button><button class="btn ok" id="ciAccept">J’accepte</button></div></div>';
  } else if (s.statut === 'ouverte' && isDispMode(s)) {
    h = '<div class="card"><div class="label">🧭 Tu fais le dispatch ce soir</div><p class="small" style="margin-top:0">Va dans En direct. Tu ne reçois pas de commandes à livrer.</p>' +
      '<div class="err" id="ciErr"></div><button class="btn ghost" id="ciEnd">' + (ci.endAsk ? 'Appuie encore pour confirmer' : 'Terminer mon dispatch') + '</button></div>';
  } else if (s.statut === 'ouverte') {
    h = rcLivreur(s) + (me.uber ? uberHtml(s) : myOrdersHtml(s));
  }
  const keepFocus = document.activeElement && document.activeElement.id === 'ciAdr';
  const pos = keepFocus ? document.activeElement.selectionStart : null;
  $('soiree').innerHTML = notifCard() + donsLivreur() + h;
  bindDonsLivreur();
  if ($('notifGo')) $('notifGo').onclick = () => { if (notifBusy) return; notifBusy = true; saveToken(true).finally(() => { notifBusy = false; }); };
  document.querySelectorAll('#ciMode button').forEach((b) => { b.onclick = () => { ci.mode = b.dataset.m; renderSoiree(); }; });
  if ($('ciEnd')) $('ciEnd').onclick = () => { if (!ci.endAsk) { ci.endAsk = true; renderSoiree(); return; } ci.endAsk = false; soirAct(() => writeBatch(db).update(doc(db, 'soirees', s.id), { statut: 'terminee', finLe: serverTimestamp() }).commit()); };
  if (!$('ciAdr') && $('ciGo')) $('ciGo').onclick = () => soirAct(requestStart);
  if ($('ciAdr')) {
    $('ciAdr').oninput = (e) => { ci.q = e.target.value; ci.pick = null; lookup(); };
    if (keepFocus) { $('ciAdr').focus(); try { $('ciAdr').setSelectionRange(pos, pos); } catch (e) {} }
    drawSugs();
    $('ciGo').onclick = () => soirAct(requestStart);
  }
  if ($('ciSame')) $('ciSame').onchange = (e) => { ci.same = e.target.checked; renderSoiree(); };
  if ($('ciPick')) $('ciPick').oninput = (e) => { ci.pickQ = e.target.value; };
  if ($('ciCancel')) $('ciCancel').onclick = () => soirAct(() => writeBatch(db).update(doc(db, 'soirees', s.id), { statut: 'annulee', finLe: serverTimestamp() }).commit());
  if ($('ciAccept')) $('ciAccept').onclick = () => soirAct(() => acceptLoad(s));
  if ($('ciRefuse')) $('ciRefuse').onclick = () => soirAct(() => refuseLoad(s));
  if (s && s.statut === 'ouverte') { if (me.uber) bindUber(s); else bindMyOrders(s); bindFinCard(s); bindRcLivreur(s); }
}
async function soirAct(fn) {
  document.querySelectorAll('#soiree button').forEach((b) => { b.disabled = true; });
  try { await fn(); } catch (e) { if ($('ciErr')) $('ciErr').textContent = msg(e); }
  document.querySelectorAll('#soiree button').forEach((b) => { b.disabled = false; });
}
// Suggestions d'adresses (Photon / OpenStreetMap, gratuit) : on attend que la personne arrête de taper.
function lookup() {
  clearTimeout(ci.timer);
  const q = ci.q.trim();
  if (q.length < 4) { ci.sugs = []; drawSugs(); return; }
  ci.timer = setTimeout(async () => {
    const my = ++ci.seq;
    const sg = await photon(q);
    if (my !== ci.seq) return;
    ci.sugs = sg;
    drawSugs();
  }, 250);
}
function drawSugs() {
  const box = $('ciSugs'); if (!box) return;
  box.innerHTML = ci.sugs.length && !ci.pick ? '<div class="sugs">' + ci.sugs.map((x, i) => '<div data-i="' + i + '">' + esc(x.l1) + '<div class="s2">' + esc(x.l2) + '</div></div>').join('') + '</div>' : '';
  box.querySelectorAll('[data-i]').forEach((d) => { d.onclick = () => { const x = ci.sugs[+d.dataset.i]; ci.pick = x; ci.q = x.l1 + ', ' + x.l2; $('ciAdr').value = ci.q; drawSugs(); }; });
}
async function requestStart() {
  const mode = me.role === 'limite' && limJourOk() && (ci.mode === 'dispatch' || ci.mode === 'les2') ? ci.mode : 'livreur';
  const adr = mode === 'dispatch' ? 'Dispatch' : ci.q.trim();
  if (adr.length < 4) { $('ciErr').textContent = me.uber ? 'Écris d’où tu envoies les Uber.' : 'Écris où tu es.'; return; }
  if (me.uber) { // v31 : Samuel donne aussi son adresse de pick-up (gardée pour la prochaine fois)
    const pk = (ci.same ? adr : String(ci.pickQ || '')).trim();
    if (pk.length < 6) { $('ciErr').textContent = 'Écris l’adresse de pick-up (où les clients viennent chercher).'; return; }
    await setDoc(doc(db, 'reglages', me.mid), { pickAdr: pk.slice(0, 200), uberAdr: adr.slice(0, 200) });
  }
  const data = { mid: me.mid, nom: me.nom, statut: 'demande', mode, adresse: adr, demandeLe: serverTimestamp() };
  if (ci.pick && ci.pick.lat) { data.lat = ci.pick.lat; data.lon = ci.pick.lon; }
  await setDoc(doc(collection(db, 'soirees')), data);
  notifyDispatch('🙋 ' + me.nom + ' veut commencer' + (mode === 'dispatch' ? ' (dispatch)' : mode === 'les2' ? ' (livrer + dispatch)' : ' sa soirée'));
  ci.q = ''; ci.pick = null; ci.sugs = []; ci.pre = false;
}
async function acceptLoad(s) {
  const L = s.load || {};
  const b = writeBatch(db);
  b.update(doc(db, 'soirees', s.id), { statut: 'ouverte', ouverteLe: serverTimestamp() });
  b.set(doc(db, 'stocks', me.mid), { L: increment(L.L || 0), XL: increment(L.XL || 0), via: s.id }, { merge: true });
  b.set(doc(collection(db, 'mouvements')), { de: L.de || RESERVE, vers: me.mid, L: L.L || 0, XL: L.XL || 0, type: 'load', par: me.mid, soiree: s.id, le: serverTimestamp() });
  await b.commit();
}
async function refuseLoad(s) {
  const L = s.load || {};
  const b = writeBatch(db);
  b.update(doc(db, 'soirees', s.id), { statut: 'demande', refusLe: serverTimestamp() });
  if (L.de && L.de !== RESERVE && (L.L || L.XL)) b.set(doc(db, 'stocks', L.de), { L: increment(L.L || 0), XL: increment(L.XL || 0), via: s.id }, { merge: true });
  await b.commit();
}

// =====================================================================
// Version 5 : commandes, file 1-2-3, temps de route (Google Maps)
// =====================================================================
// commandes/{id}   : ce que le livreur a besoin de voir (client, adresse, L/XL, ce qu'il doit encaisser, bloqué ou non).
// cmdPrive/{id}    : montants et paiement complet (EMT) : propriétaire et dispatchs seulement.
// config/app       : prix et clé Google Maps (entrés par le propriétaire).
// Règles de temps (décidées par le propriétaire) : 4 min de marge pour partir sur la 1re commande,
// 2 min pour chacune des suivantes, 7 min sur place. Retard : gris jusqu'à 10 min, rouge après.
// « Sur son chemin » : proposé si le détour est de 10 min ou moins, jamais avant la commande où il s'en va.

const SUR_PLACE = 7, MARGE1 = 4, MARGE = 2, DETOUR_MAX = 10;
let cfg = { prixL: 150, prixXL: 240, mapsKey: '' };
let cmds = {}, prive = {}, myCmds = [], myDone = 0;
const ttMem = {}; // mémoire des temps de route (15 min)

function startOrders() {
  startTestSweep();
  stops.push(onSnapshot(doc(db, 'config', 'app'), (s) => { if (s.exists()) cfg = Object.assign({ prixL: 150, prixXL: 240, mapsKey: '' }, s.data()); renderAll(); renderSoiree(); renderCfg(); }, () => {}));
  if (isOwner() || isStaff()) {
    stops.push(onSnapshot(query(collection(db, 'commandes'), where('statut', 'in', ['attente', 'assignee', 'ici'])), (qs) => {
      cmds = {}; qs.forEach((d) => { if (!hidDoc(d.data())) cmds[d.id] = Object.assign({ id: d.id }, d.data()); }); renderAll(); qtySync(); autoRefresh(); try { siteWatch('o', Object.values(cmds)); } catch (e) {}
    }, (e) => console.warn(e)));
    stops.push(onSnapshot(query(collection(db, 'commandes'), where('nonRecu', '==', true)), (qs) => { // v41
      nr.list = []; qs.forEach((d) => nr.list.push(Object.assign({ id: d.id }, d.data()))); nr.list = nr.list.filter((c) => c.statut === 'livree' && !hidDoc(c)).sort((a, b) => tsMs(a.livreeLe) - tsMs(b.livreeLe));
      nrPrv(); nrBadge(); if (curTab === 'histo') drawHisto();
    }, (e) => console.warn(e)));
    { const k0 = dayKey(soirStart()), k1 = dayKey(new Date(soirStart().getTime() - 86400000)); // v42 : ventes des livreurs
      stops.push(onSnapshot(query(collection(db, 'commandes'), where('venteJour', 'in', [k0, k1])), (qs) => {
        qs.forEach((d) => { const c = Object.assign({ id: d.id }, d.data()); if (c.vente && !hidDoc(c)) ventePop(c); }); }, (e) => console.warn(e))); }
    stops.push(onSnapshot(query(collection(db, 'commandes'), where('livreeLe', '>=', new Date(soirStart().getTime() - 12 * 3600000))), () => autoRefresh(), () => {})); // v97 : livraisons, ventes, changements du jour
    stops.push(onSnapshot(query(collection(db, 'remises'), where('le', '>=', new Date(soirStart().getTime() - 12 * 3600000))), () => autoRefresh(), () => {})); // v97 : argent remis
    stops.push(onSnapshot(collection(db, 'reglages'), (qs) => { regs = {}; qs.forEach((d) => { if (!hidId(d.id)) regs[d.id] = d.data(); }); }, () => {}));
    stops.push(onSnapshot(query(collection(db, 'cmdPrive'), where('actif', '==', true)), (qs) => {
      prive = {}; qs.forEach((d) => { prive[d.id] = d.data(); }); renderAll();
    }, (e) => console.warn(e)));
  }
  if (delivers() && me.uber) stops.push(onSnapshot(doc(db, 'reglages', me.mid), (s) => { myReg = s.exists() ? s.data() : {}; renderSoiree(); }, () => {}));
  if (delivers()) {
    stops.push(onSnapshot(query(collection(db, 'commandes'), where('livreur', '==', me.mid), where('statut', 'in', ['assignee', 'ici'])), (qs) => {
      myCmds = []; qs.forEach((d) => myCmds.push(Object.assign({ id: d.id }, d.data()))); myCmds.sort((a, b) => a.ordre - b.ordre); renderSoiree(); try { siteWatch('m', myCmds); } catch (e) {} try { v72Alerts(); } catch (e) {}
    }, (e) => console.warn(e)));
    // v40 : commandes ajoutées et changements vers cash à approuver
    stops.push(onSnapshot(query(collection(db, 'commandes'), where('livreur', '==', me.mid), where('aValider', '==', true)), (qs) => {
      av.list = []; qs.forEach((d) => av.list.push(Object.assign({ id: d.id }, d.data()))); av.list.sort((a, b) => tsMs(a.livreeLe) - tsMs(b.livreeLe)); drawVal();
    }, (e) => console.warn(e)));
  }
}

// ---------- Temps de route ----------
function km(a, b) {
  const R = 6371, dl = (b.lat - a.lat) * Math.PI / 180, dg = (b.lon - a.lon) * Math.PI / 180;
  const x = Math.sin(dl / 2) ** 2 + Math.cos(a.lat * Math.PI / 180) * Math.cos(b.lat * Math.PI / 180) * Math.sin(dg / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}
const rive = (p) => (p.lon > -73.52 ? 's' : p.lat > 45.55 && p.lon < -73.66 ? 'l' : 'm'); // Rive-Sud / Laval / Montréal (ponts)
function estime(a, b) { if (!a || !b || a.lat == null || b.lat == null) return 15; return Math.round(km(a, b) * 2.2 + 3 + (rive(a) !== rive(b) ? 8 : 0)); }
const kOf = (a, b) => [a.lat, a.lon, b.lat, b.lon].map((x) => Number(x).toFixed(3)).join(',');
// Demande à Google le temps de route de plusieurs départs vers une arrivée (avec ou sans trafic).
async function googleTimes(origins, dest, trafic) {
  const out = origins.map((o) => { const m = o && dest && o.lat != null && dest.lat != null ? ttMem[kOf(o, dest)] : null; return m && Date.now() - m.t < 15 * 60000 ? m.min : null; }); // v114 : départ sans position (adresse pas trouvée) → plus de plantage
  const need = origins.map((o, i) => (out[i] == null && o && o.lat != null ? i : -1)).filter((i) => i >= 0);
  if (!need.length || !cfg.mapsKey || dest.lat == null) return out.map((v, i) => (v == null ? estime(origins[i], dest) : v));
  try {
    const body = {
      origins: need.map((i) => ({ waypoint: { location: { latLng: { latitude: origins[i].lat, longitude: origins[i].lon } } } })),
      destinations: [{ waypoint: { location: { latLng: { latitude: dest.lat, longitude: dest.lon } } } }],
      travelMode: 'DRIVE', routingPreference: trafic ? 'TRAFFIC_AWARE' : 'TRAFFIC_UNAWARE', regionCode: 'CA'
    };
    const r = await fetch('https://routes.googleapis.com/distanceMatrix/v2:computeRouteMatrix', {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': cfg.mapsKey, 'X-Goog-FieldMask': 'originIndex,destinationIndex,duration,condition' }, body: JSON.stringify(body)
    });
    const j = await r.json();
    (Array.isArray(j) ? j : []).forEach((e) => {
      const i = need[e.originIndex || 0];
      if (e.condition === 'ROUTE_EXISTS' && e.duration) { const min = Math.max(1, Math.round(parseInt(e.duration, 10) / 60)); out[i] = min; ttMem[kOf(origins[i], dest)] = { min, t: Date.now() }; }
    });
  } catch (e) { console.warn('Google Maps', e); }
  return out.map((v, i) => (v == null ? estime(origins[i], dest) : v));
}

// ---------- Plan d'un livreur : heures d'arrivée ----------
const pos = (c) => (c && c.lat != null ? { lat: c.lat, lon: c.lon } : null);
const tsMs = (t) => (t && t.toMillis ? t.toMillis() : t || Date.now());
function queueOf(mid) { return Object.values(cmds).filter((c) => c.livreur === mid && (c.statut === 'assignee' || c.statut === 'ici')).sort((a, b) => a.ordre - b.ordre); }
function soireeOf(mid) { return Object.values(soirees).find((s) => s.mid === mid && working(s)); }
// trajet = minutes depuis l'arrêt d'avant (enregistré à l'assignation) ; depart = quand la 1re commande a commencé.
function planOf(list) {
  const out = []; let t = null;
  list.forEach((c, i) => {
    if (c.statut === 'ici') { t = tsMs(c.iciLe); out.push(t); t += SUR_PLACE * 60000; return; }
    // v83 : 1re commande — en route : depuis le départ réel ; pas encore parti : « s'il part maintenant ».
    if (i === 0) t = c.enRouteLe ? tsMs(c.enRouteLe) : c.statut === 'assignee' ? Math.max(tsMs(c.depart) + MARGE1 * 60000, Date.now()) : tsMs(c.depart) + MARGE1 * 60000;
    else t += MARGE * 60000;
    t += ((c.trajet || 15) + (c.retard || 0)) * 60000;
    out.push(t); t += SUR_PLACE * 60000;
  });
  return out;
}
const hm = (ms) => { const d = new Date(ms); return d.getHours() + ':' + String(d.getMinutes()).padStart(2, '0'); };
const lateTag = (m) => (m < 0 ? '<span class="small" style="color:var(--cash)">−' + (-m) + ' min</span>' : m > 10 ? '<span class="late">+' + m + ' min retard</span>' : '<span class="small">+' + m + ' min</span>');

// ---------- Prix et paiement ----------
const totalOf = (o) => (o.L || 0) * cfg.prixL + (o.XL || 0) * cfg.prixXL + dkTot(o) + (o.frais || 0);
function payTag(c) { const p0 = prive[c.id] || {}; return payTag0(c) + (p0.padPart ? '<span class="pay p-int" style="background:#374151;color:#e5e7eb">🧾 PAD ' + p0.padPart + ' $' + (c.padRef ? ' · ' + esc(c.padRef) : '') + '</span>' : ''); }
function payTag0(c) {
  const p = prive[c.id] || {};
  if (c.bloque) return '<span class="pay p-no">' + (p.mode === 'mix3' ? (p.cash ? p.cash + ' $ cash + ' : '') + 'EMT + crypto pas reçus' : p.mode === 'mix' ? p.cash + ' $ cash + EMT pas reçu' : p.mode === 'mixc' ? p.cash + ' $ cash + crypto pas reçu' : p.mode === 'cry' ? 'Crypto pas reçu' : 'EMT pas reçu') + '</span>';
  if (p.mode === 'mix3') return (p.cash ? '<span class="pay p-cash">' + p.cash + ' $ cash</span>' : '') + '<span class="pay p-int">+ EMT ' + (p.interac || 0) + ' $</span><span class="pay p-int" style="background:#3b2350;color:#c4b5fd">+ crypto ' + (p.cryPart || 0) + ' $ reçus</span>'; // v101
  if (p.mode === 'mixc') return '<span class="pay p-cash">' + p.cash + ' $ cash</span><span class="pay p-int" style="background:#3b2350;color:#c4b5fd">+ crypto reçu' + (c.crypto ? ' · ' + esc(c.crypto) : '') + '</span>';
  if (p.mode === 'cry') return '<span class="pay p-int" style="background:#3b2350;color:#c4b5fd">🟣 Crypto reçu' + (c.crypto ? ' · ' + esc(c.crypto) : '') + '</span>';
  if (p.mode === 'mix') return '<span class="pay p-cash">' + p.cash + ' $ cash</span><span class="pay p-int">+ EMT reçu</span>';
  if (p.mode === 'int') return p.padPart && p.padPart >= (p.total || 0) ? '' : '<span class="pay p-int">EMT reçu</span>';
  return '<span class="pay p-cash">Cash ' + (c.encaisser || 0) + ' $</span>';
}

// ---------- Créer une commande (dispatch) ----------
let NF = null; // formulaire en cours
const nf = { timer: null, seq: 0, sugs: [] };
function newOrder() { NF = { client: '', tel: '', q: '', pick: null, L: 1, XL: 0, CASAR: 0, GRE: 0, R1800: 0, dkOpen: false, frais: 0, meth: 'cash', recu: false, cashPart: 0, note: '', plus: false, more: false, opts: null, busy: false, payTxt: '', refs: [''], rab: null, rabOpen: false }; nfSync(NF); renderNew(); }
// ---------- v101 : paiement en mots-clés ----------
// Ce qui dépasse le prix = frais du livreur (sa paye) ; il manque → bloqué, ou 🏷️ rabais (combien + pourquoi, pris sur la part de Wayne).
const NF_KEY = (w) => (/^(pad|terminal)$/.test(w) ? 'pad' : /^(emt|imt|interac|int|virement|etransfer|e-transfer)$/.test(w) ? 'emt' : /^(crypto|cryptos|btc|eth|usdt|usdc|bitcoin)$/.test(w) ? 'cry' : /^(cash|comptant|cache|cach|cashe)$/.test(w) ? 'cash' : null);
function nfParse(f) {
  const txt = String(f.payTxt || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  const base = f.base != null ? f.base : (f.L || 0) * cfg.prixL + (f.XL || 0) * cfg.prixXL + dkTot(f), rab = f.rab ? f.rab.m : 0, need = Math.max(0, base - rab);
  const r = { cash: 0, emt: 0, cry: 0, pad: 0, recu: false, base, rab, need, sum: 0, frais: 0, manque: 0, mode: '', err: '', ok: false, empty: !txt.trim() };
  if (r.empty) { r.err = 'Écris comment le client paie (ex. 150 cash).'; return r; }
  const toks = txt.replace(/\$/g, ' ').replace(/[,+;:/]/g, ' ').replace(/(\d)([a-z])/g, '$1 $2').replace(/([a-z])(\d)/g, '$1 $2').split(/\s+/).filter(Boolean), bad = []; // v132 : « 100cash200emt » aussi
  let num = null, rest = null;
  for (let i = 0; i < toks.length; i++) {
    const w = toks[i], m = w.match(/^(\d+)([a-z-]+)$/);
    if (/^\d+(\.\d+)?$/.test(w)) { if (num != null) { r.err = 'Le ' + num + ' $, c’est cash, emt ou crypto ?'; return r; } num = Math.round(Number(w)); continue; }
    if (m && NF_KEY(m[2])) { if (num != null) { r.err = 'Le ' + num + ' $, c’est cash, emt ou crypto ?'; return r; } r[NF_KEY(m[2])] += Number(m[1]); continue; }
    if (/^(recu|recus|recue|ok)$/.test(w)) { r.recu = true; continue; }
    if (/^(en|et|de|le|la|du|pour|par)$/.test(w)) continue;
    if (w === 'reste' || w === 'tout') { const k = NF_KEY(toks[i + 1] || ''); if (k) { rest = k; i++; } else bad.push(w); continue; }
    const k = NF_KEY(w);
    if (k) { if (num != null) { r[k] += num; num = null; } else rest = k; continue; }
    bad.push(w);
  }
  if (bad.length) { r.err = '❓ « ' + bad.join(' ') + ' » pas compris · mots reconnus : cash, emt, crypto, reçu'; return r; }
  if (num != null) { r.err = 'Le ' + num + ' $, c’est cash, emt ou crypto ?'; return r; }
  if (rest) r[rest] += Math.max(0, need - (r.cash + r.emt + r.cry + r.pad));
  r.sum = r.cash + r.emt + r.cry + r.pad;
  // v103 : PAD (terminal) = payé d'avance, séparé de l'EMT ; réservé à MOUSSE (et Wayne) pour l'instant.
  if (r.pad && !(isOwner() || me.role === 'complet')) { r.err = '🧾 PAD : réservé à ' + nomDe('mousse') + ' pour l’instant.'; return r; }
  if (r.pad && !r.emt && !r.cry) r.recu = true;
  if (r.pad && (r.emt || r.cry) && !r.recu) { r.err = 'Avec un PAD, l’EMT / la crypto doit être déjà reçu : ajoute « reçu ».'; return r; }
  const E = r.emt + r.pad;
  r.mode = E && r.cry ? 'mix3' : r.cash ? (E ? 'mix' : r.cry ? 'mixc' : 'cash') : E ? 'int' : r.cry ? 'cry' : ''; // v101 : mix3 = (cash +) EMT + crypto · v103 : PAD compté avec l'EMT (argent chez Wayne), noté à part (padPart)
  if (!r.mode) { r.err = 'Écris un montant (ex. 150 cash).'; return r; }
  if (r.mode === 'cash') r.recu = false;
  r.manque = Math.max(0, need - r.sum); r.frais = Math.max(0, r.sum - need);
  if (r.manque) { r.err = '⚠️ Il manque ' + r.manque + ' $ (' + (f.base != null ? 'total' : 'prix ' + qtyTxt({ L: f.L, XL: f.XL })) + ' = ' + base + ' $' + (rab ? ', rabais ' + rab + ' $' : '') + ')'; return r; }
  if (f.exact && r.frais) { r.err = '⚠️ ' + r.frais + ' $ de trop (total = ' + base + ' $)'; return r; }
  r.ok = true; return r;
}
// v103 : n° de réf. PAD = mois (français, 3 lettres) + jour (1–31) + heure (0–23) + minutes (2 chiffres), ex. DEC10454 = 10 déc. 4 h 54, DEC101654 = 16 h 54.
// Accepté seulement dans les 24 dernières heures (pas dans le futur).
const PAD_MOIS = { JAN: 0, FEV: 1, FEB: 1, MAR: 2, AVR: 3, APR: 3, MAI: 4, MAY: 4, JUN: 5, JUI: 5, JUL: 6, AOU: 7, AUG: 7, SEP: 8, OCT: 9, NOV: 10, DEC: 11 };
const PAD_NOM = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
const padNorm = (t) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/[^A-Z0-9]/g, '');
function padParse(t, now) {
  const R = padNorm(t), m = R.match(/^([A-Z]{3})(\d{3,6})$/); now = now || Date.now();
  if (!m || PAD_MOIS[m[1]] == null) return { ok: false, R, err: '❌ Format : mois + jour + heure + minutes (ex. DEC101654)' };
  const mo = PAD_MOIS[m[1]], d = m[2], mi = +d.slice(-2), dh = d.slice(0, -2), c = [];
  if (mi > 59) return { ok: false, R, err: '❌ Minutes impossibles (' + mi + ')' };
  for (let i = 1; i < dh.length; i++) { const day = +dh.slice(0, i), hr = +dh.slice(i); if (day < 1 || day > 31 || hr > 23 || dh.slice(i).length > 2 || dh.slice(0, i).length > 2) continue;
    const y0 = new Date(now).getFullYear(); [y0, y0 - 1].forEach((y) => { const x = new Date(y, mo, day, hr, mi); if (x.getMonth() === mo && x.getDate() === day) c.push(x.getTime()); }); }
  const ok = c.filter((x) => x <= now + 120000 && now - x <= 86400000);
  if (!ok.length) return { ok: false, R, err: c.some((x) => x > now) ? '❌ Dans le futur' : c.length ? '❌ Plus vieux que 24 h' : '❌ Jour ou heure impossible' };
  if (ok.length > 1) return { ok: false, R, err: '❌ Ambigu : vérifie le jour et l’heure' };
  const x = new Date(ok[0]); return { ok: true, R, t: ok[0], txt: x.getDate() + ' ' + PAD_NOM[x.getMonth()] + ' à ' + x.getHours() + ' h ' + String(x.getMinutes()).padStart(2, '0') };
}
function nfSync(f) { const r = nfParse(f); f.pay = r; f.frais = r.ok ? r.frais : 0; f.meth = r.mode || 'cash'; f.recu = r.recu; f.cashPart = r.cash; return r; }
const nfChip = (bg, fg, t) => '<span style="display:inline-block;border-radius:99px;padding:3px 10px;font-size:13px;font-weight:800;margin:0 6px 6px 0;background:' + bg + ';color:' + fg + '">' + t + '</span>';
function nfPayHtml(f) {
  const r = f.pay || nfSync(f); let h = '<div style="margin:6px 0 2px">';
  if (r.cash) h += nfChip('#1e3a5f', '#93c5fd', '💵 ' + r.cash + ' $ cash');
  if (r.emt) h += nfChip('#4a3b12', '#fde68a', '📲 ' + r.emt + ' $ EMT · ' + (r.recu ? '✓ reçu' : '⏳ à recevoir'));
  if (r.cry) h += nfChip('#3b2350', '#c4b5fd', '🟣 ' + r.cry + ' $ crypto · ' + (r.recu ? '✓ reçu' : '⏳ à recevoir'));
  if (r.pad) h += nfChip('#374151', '#e5e7eb', '🧾 ' + r.pad + ' $ PAD (terminal)');
  if (f.rab) h += '<span style="display:inline-block;border-radius:99px;padding:3px 10px;font-size:13px;font-weight:800;margin:0 6px 6px 0;background:#3a1d0b;color:#fdba74">🏷️ Rabais ' + f.rab.m + ' $ · ' + esc(f.rab.r) + ' <a href="#" id="nfRabX" style="color:#f87171;text-decoration:none;margin-left:4px">✕</a></span>';
  h += '</div>';
  if (r.ok && r.emt && r.recu) {
    h += '<div class="small" style="margin-top:4px"><b style="color:var(--text)">N° de réf. de l’EMT</b> (obligatoire)</div>' + (f.refs || ['']).map((v, i) => '<div class="crow" style="margin:4px 0"><input data-nfref="' + i + '" id="nfRef' + i + '" value="' + esc(v || '') + '" placeholder="Ex. CA7K2QM9XP" autocapitalize="characters" autocomplete="off" spellcheck="false" style="font-family:ui-monospace,Menlo,monospace;letter-spacing:.03em"><button class="btn sm ghost" type="button" data-paste="nfRef' + i + '" style="width:auto;white-space:nowrap">📋</button>' + (i ? '<button class="btn sm ghost" type="button" data-nfrefx="' + i + '" style="width:auto;color:#f87171">✕</button>' : '') + '</div>').join('') +
      '<button class="btn ghost sm" type="button" id="nfRefAdd" style="border-style:dashed;margin-bottom:6px">＋ Un autre n° de réf.</button>';
  }
  if (r.ok && r.pad) { const pv = padParse(f.padRef || '');
    h += '<div class="small" style="margin-top:4px"><b style="color:var(--text)">N° de réf. PAD</b> (mois · jour · heure · minutes, ex. DEC101654)</div><input id="nfPad" value="' + esc(f.padRef || '') + '" placeholder="DEC101654" autocapitalize="characters" autocomplete="off" spellcheck="false" style="font-family:ui-monospace,Menlo,monospace"><div class="small" id="nfPadV" style="font-weight:700;color:' + (pv.ok ? 'var(--cash)' : 'var(--danger)') + '">' + (f.padRef ? esc(pv.ok ? '✓ ' + pv.txt : pv.err) : '') + '</div>'; }
  if (f.rabOpen) {
    h += '<div class="card" style="border:2px solid #fb923c;margin:8px 0;padding:12px"><b style="font-size:16px">🏷️ Rabais</b><div class="small" style="margin-top:6px">Combien ?</div><input id="nfRabM" type="text" inputmode="numeric" value="' + esc(String(f.rabM != null ? f.rabM : r.manque || '')) + '" style="font-size:20px;font-weight:800">' +
      '<div class="small">Pourquoi ? (obligatoire)</div><input id="nfRabR" value="' + esc(f.rabR || '') + '" placeholder="ex. Client fidèle">' +
      '<div style="margin:2px 0 8px">' + ['Client fidèle', 'Retard', 'Erreur de commande'].map((x) => '<button type="button" class="btn ghost sm" data-nfrabc="' + esc(x) + '" style="width:auto;margin:0 6px 6px 0">' + x + '</button>').join('') + '</div>' +
      '<div class="err" id="nfRabErr"></div><div class="two"><button class="btn ghost" type="button" id="nfRabNo">Annuler</button><button class="btn ok" type="button" id="nfRabOk">OK</button></div></div>';
  }
  if (r.ok) h += '<div class="small" style="margin:4px 0 8px;color:var(--cash);font-weight:700">✓ ' + r.sum + ' $' + (r.rab ? ' + ' + r.rab + ' $ rabais' : '') + ' = prix ' + qtyTxt(Object.assign({ L: f.L, XL: f.XL }, dkPick(f))) + ' (' + r.base + ' $)' + (r.frais ? ' · 🚗 +' + r.frais + ' $ de frais pour le livreur' : '') + '</div>';
  else if (!r.empty) h += '<div class="small" style="margin:4px 0 8px;color:var(--danger);font-weight:700">' + esc(r.err) + '</div>' + (r.manque && !f.rabOpen && !f.rab ? '<button class="btn ghost" type="button" id="nfRabOpen" style="border:2px solid #fb923c;color:#fdba74;margin-bottom:8px">🏷️ Faire un rabais</button>' : '');
  else h += '<div class="small" style="margin:2px 0 8px">Mots : cash · emt · crypto · reçu — ex. « 130 cash 20 emt », « emt recu »</div>';
  return h;
}
function nfPayDraw(f) { nfSync(f); const v = $('nfPayV'); if (v) { v.innerHTML = nfPayHtml(f); nfPayBind(f); } drawAssign(); }
function nfPayBind(f) {
  const v = $('nfPayV'); if (!v) return;
  v.querySelectorAll('[data-nfref]').forEach((el) => { el.oninput = () => { f.refs[+el.dataset.nfref] = el.value; }; });
  if ($('nfPad')) $('nfPad').oninput = (e) => { f.padRef = e.target.value; const pv = padParse(f.padRef), o = $('nfPadV'); if (o) { o.textContent = f.padRef ? (pv.ok ? '✓ ' + pv.txt : pv.err) : ''; o.style.color = pv.ok ? 'var(--cash)' : 'var(--danger)'; } };
  v.querySelectorAll('[data-nfrefx]').forEach((el) => { el.onclick = () => { f.refs.splice(+el.dataset.nfrefx, 1); nfPayDraw(f); }; });
  if ($('nfRefAdd')) $('nfRefAdd').onclick = () => { f.refs.push(''); nfPayDraw(f); const x = $('nfRef' + (f.refs.length - 1)); if (x) x.focus(); };
  if ($('nfRabOpen')) $('nfRabOpen').onclick = () => { f.rabOpen = true; f.rabM = null; f.rabR = ''; nfPayDraw(f); };
  if ($('nfRabX')) $('nfRabX').onclick = (e) => { e.preventDefault(); f.rab = null; nfPayDraw(f); };
  if ($('nfRabM')) $('nfRabM').oninput = (e) => { f.rabM = e.target.value; };
  if ($('nfRabR')) $('nfRabR').oninput = (e) => { f.rabR = e.target.value; };
  v.querySelectorAll('[data-nfrabc]').forEach((el) => { el.onclick = () => { f.rabR = el.dataset.nfrabc; if ($('nfRabR')) $('nfRabR').value = f.rabR; }; });
  if ($('nfRabNo')) $('nfRabNo').onclick = () => { f.rabOpen = false; nfPayDraw(f); };
  if ($('nfRabOk')) $('nfRabOk').onclick = () => {
    const m = Math.round(Number(String(f.rabM != null ? f.rabM : (f.pay && f.pay.manque) || '').replace(',', '.').replace(/[^0-9.]/g, '')) || 0), r = String(f.rabR || '').trim();
    const base = (f.L || 0) * cfg.prixL + (f.XL || 0) * cfg.prixXL + dkTot(f);
    if (!(m > 0 && m <= base)) { $('nfRabErr').textContent = 'Écris le montant du rabais (1 à ' + base + ' $).'; return; }
    if (r.length < 3) { $('nfRabErr').textContent = 'Écris pourquoi (obligatoire).'; return; }
    f.rab = { m, r: r.slice(0, 120) }; f.rabOpen = false; nfPayDraw(f);
  };
}
function renderNew() {
  const box = $('cmdNew'); if (!box) return;
  if (!NF) { box.innerHTML = '<button class="fab" id="nfOpen" aria-label="Créer une commande">＋</button>'; $('nfOpen').onclick = () => { newOrder(); setTimeout(() => { const el = $('cmdNew'); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 50); }; return; }
  const f = NF, tot = totalOf(f);
  const focusId = document.activeElement && document.activeElement.id;
  box.innerHTML = '<div class="card"><div class="label">Nouvelle commande</div>' +
    (f.pasted ? '<div class="small" style="margin:-4px 0 8px;color:var(--cash)">✓ Rempli à partir du message. Vérifie l’adresse et les quantités, puis choisis le paiement.</div>' : '') +
    '<input id="nfClient" placeholder="Nom du client" value="' + esc(f.client) + '">' +
    '<input id="nfAdr" placeholder="Adresse (ex. 5000 jean-talon)" autocomplete="off" value="' + esc(f.q) + '"><div id="nfSugs"></div>' +
    '<div class="step"><span>L</span><button data-k="L" data-d="-1">−</button><div class="v">' + f.L + '</div><button data-k="L" data-d="1">+</button>' +
    '<span style="margin-left:10px">XXL</span><button data-k="XL" data-d="-1">−</button><div class="v">' + f.XL + '</div><button data-k="XL" data-d="1">+</button></div>' +
    (f.dkOpen || dkN(f) ? '<div style="border:1px solid #6b21a8;background:#140c1f;border-radius:12px;padding:8px 10px;margin:2px 0 10px"><div style="display:flex;justify-content:space-between;font-size:13px;font-weight:800;color:#d8b4fe;margin-bottom:4px"><span>🍾 Drinks</span><button class="linkbtn" id="nfDkX" style="color:#d8b4fe">✕</button></div>' +
      DK.map((k) => dkRowH(k, f[k] || 0, 'data-dkk', true)).join('') + '</div>'
      : '<button class="btn ghost" id="nfDk" style="border:1px dashed #6b21a8;color:#d8b4fe;margin:2px 0 10px;padding:9px">🍾 Drink +</button>') +
    // v101 : une seule case en mots-clés (« 130 cash 20 emt », « emt recu », « 100 cash reste crypto »).
    '<div class="small" style="margin-bottom:4px">Comment le client paie ?</div>' +
    '<input id="nfPayTxt" placeholder="ex. 150 cash · emt · 200 cash 100 emt recu" autocomplete="off" autocapitalize="off" spellcheck="false" value="' + esc(f.payTxt || '') + '" style="font-size:20px;font-weight:800">' +
    '<div id="nfPayV">' + nfPayHtml(f) + '</div>' +
    '<div id="nfAssign"></div><div class="err" id="nfErr"></div>' +
    '<div class="two"><button class="btn ghost" id="nfCancel">Annuler</button><button class="btn ghost" id="nfKeep">Garder sans assigner</button></div></div>';
  const on = (id, ev, fn) => { const el = $(id); if (el) el[ev] = fn; };
  on('nfClient', 'oninput', (e) => { f.client = e.target.value; });
  on('nfPaste', 'oninput', (e) => { clearTimeout(nf.pt); const v = e.target.value; if (v.trim().length > 8) nf.pt = setTimeout(() => applyPaste(v), 400); });
  on('nfAdr', 'oninput', (e) => { f.q = e.target.value; f.pick = null; f.opts = null; drawAssign(); nfLookup(); });
  on('nfTel', 'oninput', (e) => { f.tel = e.target.value; });
  on('nfNote', 'oninput', (e) => { f.note = e.target.value; });
  on('nfCancel', 'onclick', () => { NF = null; renderNew(); });
  on('nfKeep', 'onclick', () => saveOrder(null));
  on('nfDk', 'onclick', () => { f.dkOpen = true; renderNew(); });
  document.querySelectorAll('#cmdNew [data-dkk]').forEach((b) => { b.onclick = (e) => { e.preventDefault(); const k = b.dataset.dkk; f[k] = Math.max(0, (f[k] || 0) + Number(b.dataset.d)); f.opts = null; nfSync(f); renderNew(); computeOpts(); }; });
  on('nfDkX', 'onclick', (e) => { e.preventDefault(); f.dkOpen = false; DK.forEach((k) => { f[k] = 0; }); f.opts = null; nfSync(f); renderNew(); computeOpts(); });
  document.querySelectorAll('#cmdNew .step button').forEach((b) => { b.onclick = () => { f[b.dataset.k] = Math.max(0, (f[b.dataset.k] || 0) + Number(b.dataset.d)); f.opts = null; nfSync(f); renderNew(); computeOpts(); }; });
  on('nfPayTxt', 'oninput', (e) => { f.payTxt = e.target.value; nfPayDraw(f); });
  nfPayBind(f);
  if (focusId && $(focusId) && focusId.indexOf('nf') === 0) { const el = $(focusId); el.focus(); try { el.setSelectionRange(el.value.length, el.value.length); } catch (e) {} }
  drawNfSugs(); drawAssign();
}
function nfLookup() {
  clearTimeout(nf.timer);
  const q = NF.q.trim();
  if (q.length < 4) { nf.sugs = []; drawNfSugs(); return; }
  nf.timer = setTimeout(async () => { const my = ++nf.seq; const s = await photon(q); if (my === nf.seq) { nf.sugs = s; drawNfSugs(); } }, 250);
}
// Adresses : Adresses Québec (gouvernement, gratuit, toutes les adresses civiques) d'abord ;
// Photon / OpenStreetMap seulement en secours. Les adresses du Grand Montréal passent en premier.
const MTL = [45.508, -73.587];
function kmMtl(lat, lon) { const dx = (lon - MTL[1]) * 78.7, dy = (lat - MTL[0]) * 111.2; return Math.sqrt(dx * dx + dy * dy); }
function fmtCp(c) { c = (c || '').toUpperCase().replace(/\s/g, ''); return c.length === 6 ? c.slice(0, 3) + ' ' + c.slice(3) : c; }
async function icherche(q) {
  try {
    const r = await fetch('https://geoegl.msp.gouv.qc.ca/apis/icherche/geocode?type=adresses&geometry=true&limit=8&q=' + encodeURIComponent(q));
    const j = await r.json();
    return (j.features || []).map((f) => {
      const nom = String((f.properties || {}).nom || ''); const i = nom.lastIndexOf(',');
      const l1 = (i > 0 ? nom.slice(0, i) : nom).trim();
      const rest = i > 0 ? nom.slice(i + 1).trim() : '';
      const m = rest.match(/^(.*?)\s*([A-Z]\d[A-Z]\s?\d[A-Z]\d)?$/i);
      const ville = m ? m[1].trim() : rest; const cp = m && m[2] ? fmtCp(m[2]) : '';
      const c = f.geometry && f.geometry.coordinates;
      return { l1, l2: [ville, 'QC'].filter(Boolean).join(', ') + (cp ? ' ' + cp : ''), lat: c && c[1], lon: c && c[0] };
    }).filter((x) => x.l1);
  } catch (e) { return []; }
}
async function photon(q) {
  const ville = /montr[ée]al|laval|longueuil|brossard|[a-z]\d[a-z]\s?\d[a-z]\d/i.test(q);
  const [a, b] = await Promise.all([icherche(q), ville ? Promise.resolve([]) : icherche(q + ' Montréal')]);
  const near = (x) => !!(x.lat && kmMtl(x.lat, x.lon) < 40);
  let all = b.concat(a);
  if (!all.some(near)) all = all.concat(await photonRaw(q)); // secours seulement
  const seen = {};
  all = all.filter((x) => { const k = (x.l1 + '|' + x.l2).toLowerCase(); if (seen[k]) return false; seen[k] = 1; return true; });
  // Classement : les mots tapés retrouvés dans la rue, puis Montréal, puis le Grand Montréal, puis l'ordre reçu.
  const nrm = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const mots = nrm(q).split(/[^a-z0-9]+/).filter((w) => w.length >= 3 || /^\d+$/.test(w));
  all.forEach((x, i) => {
    const l1 = nrm(x.l1);
    x._i = i; x._m = mots.filter((w) => l1.indexOf(w) >= 0).length;
    x._n = /montreal/.test(nrm(x.l2)) ? 2 : near(x) ? 1 : 0;
  });
  all.sort((x, y) => (y._m - x._m) || (y._n - x._n) || (x._i - y._i));
  return all.slice(0, 5).map((x) => ({ l1: x.l1, l2: x.l2, lat: x.lat, lon: x.lon }));
}
async function photonRaw(q) {
  try {
    const r = await fetch('https://photon.komoot.io/api/?limit=6&lang=fr&lat=45.52&lon=-73.6&bbox=-79.8,44.9,-57.1,62.6&q=' + encodeURIComponent(q));
    const j = await r.json(); const seen = {};
    return (j.features || []).map((f) => {
      const p = f.properties || {};
      const l1 = [p.housenumber, p.street || p.name].filter(Boolean).join(' ');
      const l2 = [p.city || p.town || p.village || p.district, 'QC', p.postcode].filter(Boolean).join(' ').replace(' QC ', ', QC ');
      return { l1, l2, lat: f.geometry && f.geometry.coordinates[1], lon: f.geometry && f.geometry.coordinates[0], st: p.state };
    }).filter((x) => x.l1 && (!x.st || /qu[ée]bec/i.test(x.st))).filter((x) => { const k = x.l1 + x.l2; if (seen[k]) return false; seen[k] = 1; return true; })
  } catch (e) { return []; }
}
function drawNfSugs() {
  const box = $('nfSugs'); if (!box || !NF) return;
  box.innerHTML = nf.sugs.length && !NF.pick ? '<div class="sugs">' + nf.sugs.map((x, i) => '<div data-i="' + i + '">' + esc(x.l1) + '<div class="s2">' + esc(x.l2) + '</div></div>').join('') + '</div>' : '';
  box.querySelectorAll('[data-i]').forEach((d) => { d.onclick = () => { const x = nf.sugs[+d.dataset.i]; NF.pick = x; NF.q = x.l1 + ', ' + x.l2; $('nfAdr').value = NF.q; drawNfSugs(); computeOpts(); }; });
}

// Options : pour chaque livreur en service, à la fin de sa file, ou « sur son chemin » (détour ≤ 10 min).
function stockLeft(mid) { const s = st(mid); const q = queueOf(mid); const r = { L: (s.L || 0) - q.reduce((a, c) => a + (c.L || 0), 0), XL: (s.XL || 0) - q.reduce((a, c) => a + (c.XL || 0), 0) }; DK.forEach((k) => { r[k] = (s[k] || 0) - q.reduce((a, c) => a + (c[k] || 0), 0); }); return r; }
async function optionsFor(o, skipId) {
  const X = pos(o);
  const people = Object.values(soirees).filter((s) => working(s) && !isUberMid(s.mid) && (o.source !== 'site' || siteMids().includes(s.mid)) && (o.source === 'site' || !isAlpha(s.mid))); // v115 : Alpha (test) jamais proposé pour une commande faite à la main // v76 : commande du site → livreurs du test seulement
  const cand = [];
  people.forEach((s) => {
    const q = queueOf(s.mid).filter((c) => c.id !== skipId), plan = planOf(q);
    const left = stockLeft(s.mid); if (skipId && cmds[skipId] && cmds[skipId].livreur === s.mid) { left.L += cmds[skipId].L || 0; left.XL += cmds[skipId].XL || 0; DK.forEach((k) => { left[k] += cmds[skipId][k] || 0; }); }
    const ok = left.L >= (o.L || 0) && left.XL >= (o.XL || 0) && DK.every((k) => (left[k] || 0) >= (o[k] || 0));
    const start = pos(s.dernier) || pos(s) || X; // v45 : file vide = part de sa dernière livraison (sinon du check-in)
    const lastPos = q.length ? pos(q[q.length - 1]) : start;
    const endBase = q.length ? plan[plan.length - 1] + SUR_PLACE * 60000 + MARGE * 60000 : Date.now() + MARGE1 * 60000;
    cand.push({ mid: s.mid, nom: s.nom, kind: 'fin', idx: q.length, from: lastPos, base: endBase, est: estime(lastPos, X), ok, left, avant: q.length });
    for (let k = 1; k < q.length; k++) {
      const A = pos(q[k - 1]), B = pos(q[k]); if (!A || !B || !X) continue;
      const det = estime(A, X) + estime(X, B) - estime(A, B);
      if (det <= DETOUR_MAX) cand.push({ mid: s.mid, nom: s.nom, kind: 'chemin', idx: k, from: A, to: B, base: plan[k - 1] + SUR_PLACE * 60000 + MARGE * 60000, est: estime(A, X), detour: det, apres: q[k - 1].client, avantDe: q[k].client, ok, left, prevOrdre: q[k - 1].ordre, nextOrdre: q[k].ordre, nextId: q[k].id });
    }
  });
  cand.forEach((c) => { c.arr = c.base + c.est * 60000; });
  cand.sort((a, b) => (b.ok - a.ok) || (a.arr - b.arr));
  // Google (avec trafic) seulement pour les 2 meilleurs choix.
  const top = cand.filter((c) => c.ok).slice(0, 2);
  if (top.length && X) {
    const g = await googleTimes(top.map((c) => c.from), X, true);
    top.forEach((c, i) => { c.trajet = g[i]; c.arr = c.base + g[i] * 60000; });
    cand.sort((a, b) => (b.ok - a.ok) || (a.arr - b.arr));
  }
  cand.forEach((c) => { if (c.trajet == null) c.trajet = c.est; });
  return cand;
}
async function computeOpts() {
  if (!NF || !NF.pick || !(NF.L || NF.XL || dkN(NF))) { if (NF) { NF.opts = null; drawAssign(); } return; }
  const f = NF; f.opts = 'calc'; drawAssign();
  const o = await optionsFor(Object.assign({ lat: f.pick.lat, lon: f.pick.lon, L: f.L, XL: f.XL }, dkPick(f)));
  if (NF === f) { f.opts = o; drawAssign(); }
}
function optLine(c, best, i) {
  const title = c.kind === 'chemin' ? '🛣️ ' + esc(c.nom) + ' — sur son chemin' : esc(c.nom) + (c.avant ? ' — à la fin de sa file' : ' — libre');
  const det = !c.ok ? 'pas assez de stock (' + c.left.L + ' L, ' + c.left.XL + ' XXL' + (dkN(c.left) ? ', 🍾 ' + dkTxt(c.left) : '') + ')' : c.kind === 'chemin' ? 'entre ' + esc(c.apres) + ' et ' + esc(c.avantDe) + ' · détour +' + c.detour + ' min · arriverait ~' + hm(c.arr) : 'arriverait ~' + hm(c.arr) + (c.avant ? ' · après ' + c.avant + ' commande' + (c.avant > 1 ? 's' : '') : '');
  return '<div class="sugg' + (best ? ' best' : '') + (c.kind === 'chemin' ? ' road' : '') + '"><div><b>' + title + '</b><div class="t">' + det + '</div></div><button class="btn ' + (best ? 'ok' : 'ghost') + ' sm" data-o="' + i + '" ' + (c.ok ? '' : 'disabled') + '>' + (c.kind === 'chemin' ? 'Insérer' : 'Assigner') + '</button></div>';
}
function drawAssign() {
  const box = $('nfAssign'); if (!box || !NF) return;
  const f = NF;
  const ubH = uberBtns({ L: f.L, XL: f.XL, int: f.meth === 'int' || f.meth === 'cry', adr: !!f.q.trim() });
  if (ubH) { let a = $('nfUber'); if (!a) { a = document.createElement('div'); a.id = 'nfUber'; box.parentNode.insertBefore(a, box); } a.innerHTML = ubH; a.querySelectorAll('[data-ub]').forEach((el) => { el.onclick = () => saveOrder(uberOpt(el.dataset.ub)); }); }
  else if ($('nfUber')) $('nfUber').remove();
  if (!f.pick) { box.innerHTML = '<div class="small" style="margin-bottom:8px">Choisis une adresse dans la liste : l’app trouve le livreur qui arrive le plus vite.</div>'; return; }
  if (f.opts === 'calc') { box.innerHTML = '<div class="small" style="margin-bottom:8px">Calcul des temps de route…</div>'; return; }
  const o = f.opts || [];
  if (!o.length) { box.innerHTML = '<div class="small" style="margin-bottom:8px">Aucun livreur en service. Tu peux garder la commande sans l’assigner.</div>'; return; }
  const b = o[0];
  if (!b.ok) { box.innerHTML = '<div class="small" style="color:var(--danger);margin-bottom:8px">Aucun livreur n’a assez de stock.</div>' + o.map((c, i) => optLine(c, false, i)).join(''); }
  else {
    const why = b.kind === 'chemin' ? '🛣️ sur son chemin, entre ' + esc(b.apres) + ' et ' + esc(b.avantDe) + ' (détour +' + b.detour + ' min)' : b.avant ? 'après ses ' + b.avant + ' commande' + (b.avant > 1 ? 's' : '') : 'il est libre';
    box.innerHTML = '<button class="btn ok big" data-o="0" style="margin-bottom:6px">Assigner à ' + esc(b.nom) + ' · arrivée ~' + hm(b.arr) + '</button>' +
      '<div class="small" style="margin-bottom:8px">Le plus rapide : ' + why + '.</div>' +
      (f.more ? '<div class="label">Autres choix</div>' + o.slice(1).map((c, i) => optLine(c, false, i + 1)).join('') : (o.length > 1 ? '<button class="linkbtn" id="nfMore">Autre livreur ▾</button>' : ''));
  }
  box.querySelectorAll('[data-o]').forEach((el) => { el.onclick = () => saveOrder(o[+el.dataset.o]); });
  if ($('nfMore')) $('nfMore').onclick = () => { f.more = true; drawAssign(); };
  if (f.pay && !f.pay.ok) box.querySelectorAll('[data-o]').forEach((el) => { el.disabled = true; }); // v101 : paiement pas bon → pas d'assignation
}
// Enregistre la commande (et l'assigne si un choix est donné).
async function saveOrder(opt) {
  const f = NF; if (!f || f.busy) return;
  $('nfErr').textContent = '';
  if (!f.q.trim() && !(opt && opt.type === 'pickup')) return ($('nfErr').textContent = 'Écris l’adresse.');
  if (!f.L && !f.XL && !dkN(f)) return ($('nfErr').textContent = 'Mets au moins 1 L, 1 XXL ou 1 drink.');
  f.busy = true;
  try {
    // v101 : paiement en mots-clés
    const P = nfSync(f);
    if (!P.ok) { f.busy = false; return ($('nfErr').textContent = P.err || 'Écris comment le client paie.'); }
    const tot = P.sum, mode = P.mode, recu = mode === 'cash' ? true : P.recu, coin = '';
    const encaisser = mode === 'cash' ? tot : mode === 'mix' || mode === 'mixc' || mode === 'mix3' ? P.cash : 0;
    let R = [];
    if (recu && P.emt) {
      R = (f.refs || []).map(normRef).filter(Boolean);
      if (!R.length) { f.busy = false; return ($('nfErr').textContent = 'Écris le n° de réf. de l’EMT.'); }
      if (new Set(R).size !== R.length) { f.busy = false; return ($('nfErr').textContent = 'Le même n° de réf. est écrit 2 fois.'); }
      for (const x of R) { const bad = await refCheck(x); if (bad) { f.busy = false; return ($('nfErr').textContent = bad); } }
    }
    let PR = '';
    if (P.pad) { const pv = padParse(f.padRef || ''); if (!pv.ok) { f.busy = false; return ($('nfErr').textContent = 'N° de réf. PAD : ' + pv.err.replace('❌ ', '')); } PR = pv.R; const bad = await refCheck(PR); if (bad) { f.busy = false; return ($('nfErr').textContent = bad); } }
    const ref = doc(collection(db, 'commandes'));
    const code = newCode();
    const data = { test: isTestName(f.client), suivi: code, client: f.client.trim() || 'Client', tel: '', adresse: f.q.trim() || 'Pick-up', L: f.L, XL: f.XL, frais: f.frais, note: f.note.trim(),
      encaisser, paye: recu && (mode === 'int' || mode === 'cry'), bloque: !recu, statut: 'attente', livreur: null, retard: 0, creeLe: serverTimestamp(), creePar: myMid(), paieMode: mode };
    Object.assign(data, dkPick(f)); // v108
    if (R.length) { data.emtRef = R[0]; if (R.length > 1) data.emtRefs2 = R.slice(1); }
    if (PR) data.padRef = PR;
    if (f.rab) Object.assign(data, { rabais: f.rab.m, rabaisRaison: f.rab.r, rabaisPar: me.nom || OWNER });
    if (mode !== 'cash' && recu) Object.assign(data, { confirmePar: myMid(), confirmeNom: me.nom || OWNER, confirmeLe: serverTimestamp() }, coin ? { crypto: coin } : {});
    if (f.pick && f.pick.lat != null) { data.lat = f.pick.lat; data.lon = f.pick.lon; }
    const b = writeBatch(db);
    if (opt) Object.assign(data, await assignFields(opt, data));
    b.set(ref, data);
    b.set(doc(db, 'suivi', code), { actif: true, statut: opt ? 'assignee' : 'attente', eta: opt && !opt.type ? Math.round(opt.arr) : null, luid: opt ? uidOf(opt.mid) : null, prenom: prenom(data.client), le: serverTimestamp() });
    b.set(doc(db, 'cmdPrive', ref.id), Object.assign({ actif: true, total: tot, mode, cash: encaisser, interac: tot - encaisser, recu, prixL: cfg.prixL, prixXL: cfg.prixXL, tel: f.tel.trim(), telN: normTel(f.tel), le: serverTimestamp() }, mode === 'mixc' ? { interac: 0, cryPart: tot - encaisser } : mode === 'mix3' ? { interac: P.emt + P.pad, cryPart: P.cry } : {}, P.pad ? { padPart: P.pad, padRef: PR } : {}, f.rab ? { rabais: f.rab.m, rabaisRaison: f.rab.r } : {}));
    R.concat(PR ? [PR] : []).forEach((x) => refSet(b, x, { id: ref.id, client: data.client, livreur: data.livreur || '', livreurNom: data.livreurNom || '' }));
    if (opt) await nextFix(b, opt, data);
    await b.commit();
    if (opt) notifyOrder(ref.id);
    if (f.rab && !isOwner()) notifyMsg('proprietaire', '🏷️ Rabais ' + f.rab.m + ' $ · ' + data.client + ' · ' + f.rab.r + ' (par ' + (me.nom || '?') + ')');
    NF = null; nf.sugs = []; renderNew();
  } catch (e) { $('nfErr').textContent = msg(e); f.busy = false; }
}
// Champs d'assignation : ordre dans la file, temps de route depuis l'arrêt d'avant, départ si c'est la 1re.
async function assignFields(opt, c) {
  const q = queueOf(opt.mid);
  const ordre = opt.kind === 'chemin' ? (opt.prevOrdre + opt.nextOrdre) / 2 : (q.length ? q[q.length - 1].ordre + 1 : 1);
  const out = { livreur: opt.mid, livreurNom: opt.nom, statut: 'assignee', ordre, trajet: opt.trajet, assigneLe: serverTimestamp(), assignePar: me.mid };
  if (!q.length) out.depart = Date.now();
  if (opt.type) { out.type = opt.type; out.accepte = false; out.uberLien = null; out.uberEta = null; out.pickAdr = opt.type === 'pickup' ? ((regs[opt.mid] && regs[opt.mid].pickAdr) || '') : null; }
  return out;
}
// Quand on insère « sur le chemin », la commande d'après part maintenant du nouvel arrêt.
async function nextFix(b, opt, c) {
  if (opt.kind !== 'chemin' || !opt.nextId) return;
  const g = await googleTimes([pos(c)], opt.to, false);
  b.update(doc(db, 'commandes', opt.nextId), { trajet: g[0] });
}

// ---------- Files des livreurs (dispatch) ----------
let menuOpen = null, msgOpen = null, reassign = null;
// v22 : en haut les livreurs en pastilles (toucher = sa file), « Maintenant » = ce qui se passe chez les livreurs,
// « À assigner » = nouvelles commandes. Au plus 2 cartes visibles dans chaque bloc ; le reste attend derrière.
// Couleurs : rouge = urgent, orange = à assigner, vert = ça va, gris = le reste.
let svcSel = null, nowMore = false, freeMore = false;
const minDe = (t) => Math.max(0, Math.floor((Date.now() - tsMs(t)) / 60000));
const attendPaie = (c) => !!(c.bloque || c.demandePaie);
// v53 : 🔒 retour d'un livreur Uber déconnecté par le dispatch
let sortis = {}; const sx = { busy: null, ask: null };
function sortiGate(x) {
  let ov = $('sortiOv');
  if (!x || x.etat !== 'attente') { if (ov) ov.remove(); return; }
  if (!ov) { ov = document.createElement('div'); ov.id = 'sortiOv'; ov.style.cssText = 'position:fixed;inset:0;z-index:70;background:#0b0d11;color:#e8eaed;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;padding:24px'; document.body.appendChild(ov); }
  ov.innerHTML = '<div style="font-size:54px">⏳</div><div style="font-size:22px;font-weight:800;margin:10px 0 6px">En attente du dispatch…</div><div style="color:#9aa0a6">Le dispatch doit accepter ton retour.</div><button id="sortiOut" style="margin-top:28px;background:none;border:1px solid #3a414d;color:#cbd5e1;border-radius:12px;padding:10px 16px">Se déconnecter</button>';
  $('sortiOut').onclick = () => signOut(auth);
}
function startSortis() {
  if (!(isOwner() || isStaff())) return;
  stops.push(onSnapshot(collection(db, 'sortis'), (qs) => { sortis = {}; qs.forEach((d) => { if (!hidId(d.id)) sortis[d.id] = d.data(); }); renderQueues(); }, () => {}));
}
function sortisHtml() {
  const L = Object.entries(sortis).filter(([, x]) => x.etat === 'attente');
  return L.map(([mid, x]) => '<div class="item" style="border:1px solid #f5c518"><b>🔒 ' + esc(x.nom || nomDe(mid)) + ' veut revenir</b><div class="small" style="margin:2px 0 8px">Déconnecté par ' + esc(x.parNom || 'le dispatch') + '</div>' +
    '<div class="two"><button class="btn ok sm" data-srt="ok|' + esc(mid) + '"' + (sx.busy ? ' disabled' : '') + '>✅ Accepter</button><button class="btn ghost sm" data-srt="no|' + esc(mid) + '"' + (sx.busy ? ' disabled' : '') + '>❌ Refuser</button></div></div>').join('');
}
function uberAdmin(s) { // ⋯ du dispatch sur un livreur Uber : pas disponible / déconnecter
  const open = sx.ask && sx.ask.mid === s.mid;
  let h = '<div style="display:flex;justify-content:flex-end;margin:-2px 0 6px"><button class="btn ghost sm" style="width:auto;padding:4px 12px;margin:0" data-srt="menu|' + esc(s.mid) + '">⋯</button></div>';
  if (!open) return h;
  const k = sx.ask.k;
  return h + '<div class="msgc" style="margin-bottom:8px">' +
    '<button class="btn ' + (k === 'pause' ? 'red' : 'ghost') + ' sm" style="margin-bottom:6px" data-srt="pause|' + esc(s.mid) + '">' + (s.pause ? '🟢 Mettre disponible' : k === 'pause' ? 'Sûr ? Appuie encore : pas disponible' : '🔴 Mettre pas disponible') + '</button>' +
    '<button class="btn ' + (k === 'kick' ? 'red' : 'ghost') + ' sm" data-srt="kick|' + esc(s.mid) + '">' + (k === 'kick' ? 'Sûr ? Appuie encore : déconnecter' : '🔒 Déconnecter ' + esc(s.nom)) + '</button>' +
    '<div class="small" style="margin-top:6px">Déconnecté : son app se ferme et il devra être accepté pour revenir. Ses commandes restent.</div></div>';
}
async function sortiAct(a, mid) {
  const s = Object.keys(soirees).map((id) => Object.assign({ id }, soirees[id])).find((x) => x.mid === mid && working(x));
  if (a === 'menu') { sx.ask = sx.ask && sx.ask.mid === mid ? null : { mid, k: null }; return renderQueues(); }
  if ((a === 'pause' || a === 'kick') && s) {
    if (a === 'pause' && s.pause) { sx.ask = null; await writeBatch(db).update(doc(db, 'soirees', s.id), { pause: false }).commit(); notifyMsg(mid, '🟢 Le dispatch t’a mis disponible'); return renderQueues(); }
    if (!sx.ask || sx.ask.k !== a) { sx.ask = { mid, k: a }; return renderQueues(); }
    sx.ask = null; sx.busy = mid; renderQueues();
    try {
      const b = writeBatch(db); b.update(doc(db, 'soirees', s.id), { pause: true });
      if (a === 'kick') b.set(doc(db, 'sortis', mid), { etat: 'dehors', le: Date.now(), par: myMid(), parNom: me.nom || OWNER, nom: s.nom || nomDe(mid) });
      await b.commit();
      notifyMsg(mid, a === 'kick' ? '🔒 Tu as été déconnecté par le dispatch' : '🔴 Le dispatch t’a mis pas disponible');
    } catch (e) { alertErr(e); }
    sx.busy = null; return renderQueues();
  }
  if (a === 'ok' || a === 'no') {
    sx.busy = mid; renderQueues();
    try {
      if (a === 'ok') { await deleteDoc(doc(db, 'sortis', mid)); notifyMsg(mid, '✅ Le dispatch a accepté ton retour. Mets-toi disponible quand tu es prêt.'); }
      else await writeBatch(db).update(doc(db, 'sortis', mid), { etat: 'dehors', le: Date.now() }).commit();
    } catch (e) { alertErr(e); }
    sx.busy = null; renderQueues();
  }
}
function alertErr(e) { console.error('sortiAct', e); const b = $('service'); if (b) { const d = document.createElement('div'); d.className = 'err'; d.textContent = msg(e); b.prepend(d); } }
// v106 : livreurs en lignes (statut + stock dans la même ligne, orange sous 2 L)
function pillRow(s) {
  const q = queueOf(s.mid), q0 = q[0], plan = planOf(q), left = stockLeft(s.mid), seeStock = isOwner() || me.role === 'complet', on = svcSel === s.mid;
  let dot = 'var(--cash)', st = 'Libre';
  if (isUberMid(s.mid)) { st = sortis[s.mid] ? '🔒 déconnecté' : s.pause ? '🔴 pas disponible' : q.length ? q.length + ' en cours' : 'dispo'; dot = s.pause ? '#8b8b94' : q.some((c) => !c.accepte || attendPaie(c)) ? '#f5b301' : 'var(--cash)'; }
  else if (q0 && q0.statut === 'ici') { st = 'chez <b>' + esc(q0.client) + '</b> · ' + minDe(q0.iciLe) + ' min'; dot = attendPaie(q0) || minDe(q0.iciLe) >= 8 ? 'var(--danger)' : 'var(--cash)'; }
  else if (q0) { const m = Math.round((plan[0] - Date.now()) / 60000); dot = '#60a5fa'; st = '→ <b>' + esc(q0.client) + '</b> ~' + hm(plan[0]) + (m < -10 ? ' <span style="color:var(--danger)">+' + (-m) + ' min</span>' : m <= 3 && m >= 0 ? ' <span style="color:#fcd34d">proche</span>' : ''); }
  if (s.recharge) st += ' · 📦 recharge';
  const low = seeStock && left.L < 2;
  return '<div class="v106r' + (on ? ' on' : '') + '" data-pill="' + s.mid + '"><span class="dt" style="background:' + dot + '"></span><div class="v106n"><b>' + (isUberMid(s.mid) ? '🚕 ' : '') + esc(s.nom) + '</b><div class="v106s">' + (isUberMid(s.mid) ? esc(st) : st) + (q.length > 1 ? ' · ' + q.length + ' cmd' : '') + '</div></div>' +
    (seeStock ? '<div class="v106k' + (low ? ' low' : '') + '">' + left.L + ' L' + (left.XL ? '<span> · ' + left.XL + ' XXL</span>' : '') + (dkN(left) > 0 ? '<span style="color:#d8b4fe"> · 🍾 ' + dkN(left) + '</span>' : '') + '</div>' : '') + '<span class="v106c">' + (on ? '▴' : '›') + '</span></div>';
}
function pillOf(s) {
  const q = queueOf(s.mid), q0 = q[0], plan = planOf(q), left = stockLeft(s.mid);
  let dot = '#8b8b94', st = 'en route';
  if (!q0) { dot = 'var(--cash)'; st = 'libre'; }
  else if (q0.statut === 'ici') { st = 'chez ' + q0.client; dot = attendPaie(q0) || minDe(q0.iciLe) >= 8 ? 'var(--danger)' : 'var(--cash)'; }
  let nx = '';
  if (q0 && q0.statut !== 'ici') {
    const m = Math.round((plan[0] - Date.now()) / 60000);
    nx = '<div style="margin-top:3px">→ ' + esc(q0.client) + ' ~' + hm(plan[0]) + (m <= 3 && m >= 0 ? ' <span style="color:#fcd34d">● proche</span>' : '') + (m < -10 ? ' <span style="color:var(--danger)">+' + (-m) + '</span>' : '') + '</div>';
  }
  if (s.recharge) nx += '<div style="margin-top:3px">📦 recharge en attente</div>';
  if (isUberMid(s.mid)) { nx = ''; st = sortis[s.mid] ? '🔒 déconnecté' : s.pause ? '🔴 pas disponible' : q.length ? q.length + ' en cours' : 'dispo'; dot = s.pause ? '#8b8b94' : q.some((c) => !c.accepte || attendPaie(c)) ? '#f5b301' : 'var(--cash)'; if (q.some((c) => !c.accepte)) nx = '<div style="margin-top:3px">⏳ doit accepter</div>'; }
  return '<div class="lvp' + (svcSel === s.mid ? ' on' : '') + '" data-pill="' + s.mid + '"><b>' + (isUberMid(s.mid) ? '🚕 ' : '') + esc(s.nom) + '</b><span class="dt" style="background:' + dot + '"></span>' + esc(st) + nx +
    '<div class="small" style="margin-top:3px">' + q.length + ' cmd' + ((isOwner() || me.role === 'complet') ? ' · reste ' + left.L + ' L ' + left.XL + ' XXL' : '') + '</div></div>';
}
function cardsWithMore(list, more, key) {
  let h = list.slice(0, 2).map((x) => x.h).join('');
  const rest = list.slice(2);
  if (rest.length) {
    h += '<div class="dc more" data-more="' + key + '"><b>+ ' + rest.length + ' en attente</b><span class="small">' + (more ? '▴ cacher' : '▾ voir') + '</span></div>';
    h += more ? rest.map((x) => x.h).join('') : '<div class="small" style="margin:-2px 4px 8px">' + rest.map((x) => esc(x.s)).join(' · ') + '</div>';
  }
  return h;
}
function renderQueues() {
  const box = $('service'); if (!box) return;
  const rk = (s) => { const q0 = queueOf(s.mid)[0]; return q0 ? urgOf(q0).r : 9; };
  const people = Object.values(soirees).filter(working).sort((a, b) => rk(a) - rk(b) || a.nom.localeCompare(b.nom, 'fr'));
  if (svcSel && !people.some((s) => s.mid === svcSel)) svcSel = null;
  const seeStock = isOwner() || me.role === 'complet';
  const enRoute = Object.values(cmds).filter((c) => c.statut === 'assignee' && c.livreur).length;
  if ($('pills') && $('service') && $('service').parentElement !== $('tabDirect')) $('pills').after($('service')); // v106 : remettre la file avant de redessiner
  if ($('pills')) $('pills').innerHTML = (people.length ? '<div class="label" style="margin:4px 2px 6px">🛵 Livreurs (' + people.length + ')' + (enRoute ? ' · <span style="color:#93c5fd">🚗 ' + enRoute + ' en route</span>' : '') + '</div>' : '') + (people.map(pillRow).join('') || '<div class="small">Personne en service pour l’instant.</div>'); // v106
  let h = '';
  h += sortisHtml();
  people.filter((s) => s.mid === svcSel).forEach((s) => {
    const q = queueOf(s.mid), plan = planOf(q), left = stockLeft(s.mid);
    const low = seeStock && (left.L <= 2 && left.XL <= 1);
    h += '<div class="item"><div class="qhead"><b>' + esc(s.nom) + '</b><span class="small">' + (seeStock ? qty(st(s.mid)) + ' sur lui' : '') + (low ? ' <span class="pay p-int">stock bas</span>' : '') + '</span></div>';
    if (isUberMid(s.mid) && (isOwner() || isStaff())) h += uberAdmin(s);
    if (!q.length) h += '<div class="small">Libre · ' + esc(s.adresse || '') + '</div>';
    q.forEach((c, i) => {
      h += '<div class="q"><span class="qtap" data-focus="' + c.id + '"><span class="num">' + (i + 1) + '</span><b>' + esc(c.client) + '</b>' + payTag(c) + (i === 0 ? urgChip(c) : '') + ' <span class="small">⤢</span></span>' +
        '<div class="small" style="margin:3px 0 6px">' + esc(c.adresse) + ' · ' + c.L + ' L ' + c.XL + ' XXL · ' + (c.statut === 'ici' ? '<b style="color:var(--cash)">sur place</b>' : c.type ? '' : 'arrivée ~' + hm(plan[i])) + (c.retard ? ' ' + lateTag(c.retard) : '') + (c.note ? '<br>📝 ' + esc(c.note) : '') + '</div>' + (c.type ? uberInfo(c) : '') +
        '<div class="seg" style="margin:0">' + (c.bloque ? '<button class="on" data-a="paid" data-id="' + c.id + '">✓ ' + payWord(c) + ' reçu</button>' : '') +
        '<button data-a="modif" data-id="' + c.id + '">✏️ Modifier</button>' + // v104 : plus de 💬 Client ni 📒 Dette
        (menuOpen === c.id ? '<button data-a="unassign" data-id="' + c.id + '">Retirer</button><button data-a="cancel" data-id="' + c.id + '">Annuler</button>' : '<button data-a="menu" data-id="' + c.id + '" style="flex:0 0 46px">⋯</button>') + '</div>' +
        (msgOpen === c.id && !fx.id ? msgBox(c, plan[i]) : '') + (dt.disp && dt.disp.id === c.id && !fx.id ? detteDispForm(c) : '') + '</div>';
    });
    h += '</div>';
  });
  if (svcSel) h = rcBlock(Object.keys(soirees).map((id) => Object.assign({ id }, soirees[id])).find((x) => x.mid === svcSel && working(x))) + h;
  box.innerHTML = h;
  { const r0 = svcSel && document.querySelector('#pills [data-pill="' + svcSel + '"]'); if (r0) r0.after(box); } // v106 : la file s'ouvre juste sous le livreur choisi
  bindRc();
  // Maintenant : chez les livreurs
  const now = [];
  Object.values(cmds).filter((c) => c.statut === 'ici' || (c.statut === 'assignee' && c.demandePaie)).forEach((c) => {
    const nom = c.livreurNom || nomDe(c.livreur), m = c.statut === 'ici' ? minDe(c.iciLe) : 0, dp = c.demandePaie;
    const t = c.statut === 'ici' ? tsMs(c.iciLe) : tsMs(dp && dp.le);
    if (dp) now.push({ red: 1, t, s: nom + ' · ' + c.client, h: '<div class="dc red" data-focus="' + c.id + '"><b>💳 ' + esc(nom) + ' · ' + esc(c.client) + ' : paiement à confirmer</b><small>' + esc(demPaieTxt(dp, c)) + '</small></div>' });
    else if (c.bloque) now.push({ red: 1, t, s: nom + ' chez ' + c.client, h: '<div class="dc red" data-focus="' + c.id + '"><b>💳 ' + esc(nom) + ' est chez ' + esc(c.client) + '</b> · depuis ' + m + ' min<small>EMT pas reçu — il attend</small></div>' });
    else if (m >= 8) now.push({ red: 1, t, s: nom + ' chez ' + c.client + ' ' + m + ' min', h: '<div class="dc red" data-focus="' + c.id + '"><b>⏳ ' + esc(nom) + ' chez ' + esc(c.client) + ' depuis ' + m + ' min</b><small>Ça prend du temps</small></div>' });
    else if (c.type) now.push({ red: 0, t, s: c.client + ' chez ' + nom, h: '<div class="dc grn" data-focus="' + c.id + '"><b>📍 ' + esc(c.client) + ' est chez ' + esc(nom) + '</b>' + (c.type === 'uber' ? ' (Uber)' : ' (pick-up)') + '<small>' + (c.encaisser > 0 ? 'encaisse ' + c.encaisser + ' $ cash' : 'déjà payé ✓') + '</small></div>' });
    else now.push({ red: 0, t, s: nom + ' chez ' + c.client, h: '<div class="dc grn" data-focus="' + c.id + '"><b>📍 ' + esc(nom) + ' est chez ' + esc(c.client) + '</b> · depuis ' + m + ' min<small>' + (c.encaisser > 0 ? 'encaisse ' + c.encaisser + ' $ cash' : 'déjà payé ✓') + '</small></div>' });
  });
  now.sort((a, b) => (b.red - a.red) || (a.t - b.t));
  if ($('nowBox')) $('nowBox').innerHTML = now.length ? cardsWithMore(now, nowMore, 'now') : ''; // v106 : rien si personne n'attend
  if ($('nowLbl')) $('nowLbl').classList.toggle('hide', !now.length);
  // À assigner : nouvelles commandes (orange ; rouge après 5 min d'attente)
  const free = Object.values(cmds).filter((c) => c.statut === 'attente').map((c) => {
    const w = minDe(c.creeLe), old = w >= 5;
    return { red: old ? 1 : 0, t: tsMs(c.creeLe), s: c.client + ' · ' + qtyTxt(c) + (old ? ' · ' + w + ' min' : ''),
      h: '<div class="dc ' + (old ? 'red' : 'org') + '" data-focus="' + c.id + '"><b>' + (old ? '⚠️ ' : '') + esc(c.client) + '</b> · ' + esc(qtyTxt(c)) + ' <span class="v106w' + (old ? ' old' : '') + '">' + (w < 1 ? 'à l’instant' : 'depuis ' + w + ' min') + '</span>' + // v106
        '<small>' + esc(c.adresse) + ' · ' + esc(c.bloque ? 'EMT pas reçu' : c.encaisser > 0 ? 'cash ' + c.encaisser + ' $' : 'EMT reçu ✓') + '</small></div>' };
  }).sort((a, b) => (b.red - a.red) || (a.t - b.t));
  if ($('freeLbl')) $('freeLbl').innerHTML = free.length ? '⏳ À assigner <span class="v106n2">' + free.length + '</span>' : '';
  if ($('freeCard')) $('freeCard').className = free.length ? 'v106free' : 'v106ok';
  $('freeList').innerHTML = free.length ? cardsWithMore(free, freeMore, 'free') : '✓ Rien à assigner'; // v106 : à assigner en premier, en gros
  // Rond rouge sur l'onglet En direct = ce qui est urgent
  const nRed = now.filter((x) => x.red).length + free.filter((x) => x.red).length;
  const tb = document.querySelector('#tabs button[data-t="direct"]');
  if (tb) tb.dataset.n = nRed ? String(nRed) : '';
  livreesSoir = Object.values(soirees).reduce((a, x) => a + (x.livrees || 0), 0);
  if ($('doneLine')) $('doneLine').textContent = ''; // v106 : on ne montre que ce qui n'est pas fini
  document.querySelectorAll('#pills [data-pill]').forEach((el) => { el.onclick = () => { svcSel = svcSel === el.dataset.pill ? null : el.dataset.pill; renderQueues(); }; });
  document.querySelectorAll('[data-more]').forEach((el) => { el.onclick = () => { if (el.dataset.more === 'now') nowMore = !nowMore; else freeMore = !freeMore; renderQueues(); }; });
  document.querySelectorAll('#service [data-a]').forEach((el) => { el.onclick = () => qAct(el.dataset.a, el.dataset.id); });
  document.querySelectorAll('#service [data-srt]').forEach((el) => { el.onclick = () => { const [a, mid] = el.dataset.srt.split('|'); sortiAct(a, mid); }; });
  bindDetteDisp();
  document.querySelectorAll('#service [data-copy]').forEach((el) => { el.onclick = () => { try { navigator.clipboard.writeText(el.dataset.copy).catch(() => {}); } catch (e) {} el.textContent = 'Copié ✓'; }; });
  document.querySelectorAll('#service [data-focus], #nowBox [data-focus], #freeList [data-focus]').forEach((el) => { el.onclick = () => openFocus(el.dataset.focus); });
  renderFocus();
  if (NF && $('nfAssign')) drawAssign(); // v27 : les boutons Uber / pick-up suivent la pause
  dispoWatch(); // v112
}
const qtyTxt = (c) => [c.L ? c.L + ' L' : '', c.XL ? c.XL + ' XXL' : '', dkN(c) ? '🍾 ' + dkTxt(c) : ''].filter(Boolean).join(' · ');
let livreesSoir = 0;
setInterval(() => { if (me && (isOwner() || isStaff()) && curTab === 'direct' && !fx.id) renderQueues(); }, 30000);
function msgBox(c, eta) {
  const ctel = c.tel || (prive[c.id] && prive[c.id].tel) || ''; // v125 : le numéro est maintenant dans cmdPrive
  if (c.type === 'uber' && c.uberLien) eta = c.uberEta || eta;
  const t = c.type === 'pickup' ? 'Salut ' + prenom(c.client) + ' ! Tu peux venir chercher ta commande ici : ' + (c.pickAdr || '(adresse pas encore entrée)') + '. Écris-moi quand tu arrives.'
    : c.type === 'uber' ? (c.uberLien ? 'Salut ' + prenom(c.client) + ' ! Ta commande est en route en Uber, arrivée vers ' + hm(eta) + (ubL(c) ? '. Suis-la ici : ' + ubL(c) : '.') : 'Salut ' + prenom(c.client) + ' ! On commande ton Uber dès que l’EMT est confirmé.') : 'Salut ' + prenom(c.client) + ' ! Ton livreur arrive dans environ ' + Math.max(1, Math.round((eta - Date.now()) / 60000)) + ' minutes.' + (c.suivi ? ' Suis ta livraison ici : ' + SUIVI + c.suivi : '');
  return '<div class="msgc">' + esc(t) + '<div class="two" style="margin-top:8px"><button class="btn ghost sm" data-copy="' + esc(t) + '">Copier</button>' +
    (ctel ? '<a class="btn ok sm" style="text-align:center;text-decoration:none" href="sms:' + encodeURIComponent(ctel) + '?&body=' + encodeURIComponent(t) + '">Texto à ' + esc(ctel) + '</a>' : '<span class="small" style="align-self:center">Pas de téléphone : copie-le où tu parles au client.</span>') + '</div></div>';
}
async function qAct(a, id) {
  const c = cmds[id]; if (!c) return;
  try {
    if (a === 'menu') { menuOpen = id; return renderQueues(); }
    if (a === 'dette') { menuOpen = null; dt.disp = { id, resp: (cmds[id] && cmds[id].livreur) || myMid(), note: '' }; return renderQueues(); }
    if (a === 'msg') { msgOpen = msgOpen === id ? null : id; return renderQueues(); }
    if (a === 'modif') { const c0 = cmds[id]; if (c0) { openFocus(id); Object.assign(md, { id, L: c0.L || 0, XL: c0.XL || 0, payTxt: mdTxtOf(c0), refs: [''], padRef: '', err: '', busy: false }); renderFocus(); } return; } // v104
    if (a === 'paid') {
      if (needCoin(c) && !cry.ok) { cry.id = id; cry.kind = 'paid'; cry.coin = null; cry.autre = ''; cry.err = ''; return fx.id === id ? renderFocus() : openFocus(id); }
      const pm = (prive[id] && prive[id].mode) || c.paieMode || 'int', needR = !needCoin(c) && emtIn(pm === 'mixc' ? 'x' : pm);
      if (needR && !er.ok) { er.id = id; er.kind = 'paid'; er.txt = ''; er.err = ''; delete RX.erTxt; return fx.id === id ? renderFocus() : openFocus(id); }
      const coin = cry.ok || ''; cry.ok = null; cry.id = null; const R = needR ? er.ok : '', R2 = needR ? (er.rx || []) : []; er.ok = null; er.id = null; er.rx = null; delete RX.erTxt;
      const b = writeBatch(db);
      b.update(doc(db, 'commandes', id), Object.assign({ bloque: false, paye: !(c.encaisser > 0), confirmePar: myMid(), confirmeNom: me.nom || OWNER, confirmeLe: serverTimestamp() }, coin ? { crypto: coin, paieMode: c.paieMode === 'mixc' ? 'mixc' : 'cry' } : {}, R ? Object.assign({ emtRef: R }, rxObj(R2)) : {}));
      if (R) { refSet(b, R, c); rxSet(b, R2, c); }
      b.update(doc(db, 'cmdPrive', id), Object.assign({ recu: true }, coin ? { crypto: coin } : {}));
      await b.commit();
      if (c.type === 'uber' && c.livreur) notifyMsg(c.livreur, '✓ Paiement reçu pour ' + c.client + ' — tu peux commander le Uber');
      return;
    }
    if (a === 'unassign') {
      menuOpen = null;
      const b = writeBatch(db);
      b.update(doc(db, 'commandes', id), { statut: 'attente', livreur: null, livreurNom: null, retard: 0 });
      if (c.suivi) b.update(doc(db, 'suivi', c.suivi), { statut: 'attente', eta: null, luid: null });
      return await b.commit();
    }
    if (a === 'cancel') {
      menuOpen = null;
      const b = writeBatch(db);
      const dejaLivree = c.statut === 'livree'; // v140 : annulée après la livraison → le stock retourne au livreur (comme dans l'Historique)
      b.update(doc(db, 'commandes', id), Object.assign({ statut: 'annulee', annuleePar: me.mid, finLe: serverTimestamp() }, dejaLivree ? { annuleLe: serverTimestamp(), annulePar: me.mid } : {}));
      b.update(doc(db, 'cmdPrive', id), { actif: false });
      if (dejaLivree && c.livreur) {
        b.set(doc(db, 'stocks', c.livreur), Object.assign({ L: increment(c.L || 0), XL: increment(c.XL || 0) }, dkInc(c, 1)), { merge: true });
        b.set(doc(collection(db, 'mouvements')), { ...dkPick(c), de: 'annulation', vers: c.livreur, L: c.L || 0, XL: c.XL || 0, type: 'annulation', client: c.client || '', cmd: id, par: myMid(), le: serverTimestamp() });
      }
      if (await v92Promo(b, Object.assign({ id }, c)) && c.soiree) b.update(doc(db, 'soirees', c.soiree), { livrees: increment(1) }); // v92
      if (c.suivi) b.update(doc(db, 'suivi', c.suivi), { actif: false, statut: 'annulee' });
      return await b.commit();
    }
    if (a === 'assign') {
      reassign = { id, opts: 'calc' }; renderQueues();
      const o = await optionsFor(c, id);
      if (reassign && reassign.id === id) { reassign.opts = o; renderQueues(); }
    }
  } catch (e) { alertBar(msg(e)); }
}
async function assignExisting(id, opt) {
  const c = cmds[id]; if (!c || !opt || !opt.ok) return;
  try {
    const b = writeBatch(db);
    b.update(doc(db, 'commandes', id), await assignFields(opt, c));
    if (c.suivi) b.update(doc(db, 'suivi', c.suivi), { statut: 'assignee', eta: Math.round(opt.arr), luid: uidOf(opt.mid) });
    await nextFix(b, opt, c);
    await b.commit(); reassign = null;
    notifyOrder(id);
  } catch (e) { alertBar(msg(e)); }
}
function alertBar(t) { const el = $('dErr'); if (el) { el.textContent = t; setTimeout(() => { el.textContent = ''; }, 6000); } }

// ---------- Ma file (livreur) ----------
// v60 : Google Maps reçoit l'adresse écrite (le livreur voit l'adresse, pas des coordonnées GPS).
// Les coordonnées servent seulement si l'adresse est vide ou trop courte pour être trouvée (pas de virgule).
const mapsUrl = (c) => { const a = String(c.adresse || '').trim(); const ok = a && (a.includes(',') || c.lat == null);
  return 'https://www.google.com/maps/dir/?api=1&travelmode=driving&destination=' + encodeURIComponent(ok ? a : c.lat != null ? c.lat + ',' + c.lon : a); };
// v52 : écran livreur plein écran, une étape à la fois.
//  1. Reçue : adresse en gros (Google Maps), client en petit, 📦 Commande, « 🚗 Je suis en route » (avertit le dispatch).
//  2. En route : l'heure d'arrivée en gros, la commande en petit, « ⏱ +5 min » (sans alerte) et « 📍 Je suis arrivé ».
//  3. Sur place : « Le client veut quoi ? » (+ / −, bloqué au stock) → OK → « Le client paie comment ? » (il écrit : 150 emt reste cash).
//  4. « 💵 X $ cash reçu ? » + l'EMT / crypto que le dispatch confirme (Reçu · Pas reçu · Dette) → « Tu peux donner » → Commande suivante.
const lv = { panel: null, for: null, step: 'cmd', L: 0, XL: 0, pay: '', p: null, cashOk: false, ok: false, err: '', busy: false, waitDig: false };
const LV_KEY = 'gothamLv';
function lvSave() { try { localStorage.setItem(LV_KEY, JSON.stringify({ for: lv.for, step: lv.step, p: lv.p, cashOk: lv.cashOk, ok: lv.ok, L: lv.L, XL: lv.XL, CASAR: lv.CASAR || 0, GRE: lv.GRE || 0, R1800: lv.R1800 || 0 })); } catch (e) {} }
function lvLoad(id) { try { const x = JSON.parse(localStorage.getItem(LV_KEY) || 'null'); if (x && x.for === id) return x; } catch (e) {} return null; }
const totNow = (c, L, XL, D) => (c && c.source === 'site' && c.siteTot != null ? Number(c.siteTot) : L * cfg.prixL + XL * cfg.prixXL + dkTot(D || c) + (Number(c.frais) || 0)); // v76 : commande du site = prix du site
const dueOf = (c) => (c.bloque ? totNow(c, c.L || 0, c.XL || 0) : Math.max(0, Number(c.encaisser) || 0));
// v68 : EMT/crypto déjà reçu avant la livraison (commande mix/EMT confirmée à la création).
const dejaOf = (c) => (c.bloque ? 0 : Math.max(0, totNow(c, c.L || 0, c.XL || 0) - (Number(c.encaisser) || 0)));
// Si le livreur réécrit à la porte l'EMT déjà reçu (ex. Lala 20 nov. : « 220 cash 220 emt » sur 220 cash + 220 EMT déjà reçu),
// on ne le recompte pas : avant, cet EMT « couvrait » le cash à prendre et tout le cash devenait pourboire.
function payNorm(c, p) {
  const d = dejaOf(c); if (!p || !d) return p;
  const e = Math.min(p.emt, d), y = Math.min(p.cry, d - e);
  return Object.assign({}, p, { emt: p.emt - e, cry: p.cry - y, deja: e + y });
}
// « 150 emt reste cash », « 100 cash 80 crypto reste emt », « tout cash », « crypto » → { cash, emt, cry } ; null si on ne comprend pas.
function parsePaie(t, tot) {
  t = String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  const key = (w) => (/^(emt|imt|interac|int|virement|etransfer|e-transfer)$/.test(w) ? 'emt' : /^(crypto|btc|usdt|bitcoin)$/.test(w) ? 'cry' : /^(cash|comptant|cache|cach)$/.test(w) ? 'cash' : null);
  const r = { cash: 0, emt: 0, cry: 0 }; let ok = false, rest = null, m;
  const re = /(\d+)\s*\$?\s*(?:en\s+)?([a-z-]+)/g;
  while ((m = re.exec(t))) { const k = key(m[2]); if (k) { r[k] += Number(m[1]); ok = true; } }
  const rm = t.match(/(reste|tout)\s+(?:en\s+)?([a-z-]+)/); if (rm && key(rm[2])) { rest = key(rm[2]); ok = true; }
  if (!ok && key(t.trim())) { rest = key(t.trim()); ok = true; }
  if (/\d/.test(t.replace(/(\d+)\s*\$?\s*(?:en\s+)?([a-z-]+)/g, (a, n, w) => (key(w) ? '' : a)))) return null; // un chiffre sans « cash / emt / crypto »
  if (rest) r[rest] += Math.max(tot - r.cash - r.emt - r.cry, 0);
  return ok ? r : null;
}
const payLine = (p) => [p.cash ? '💵 ' + p.cash + ' $ cash' : '', p.emt ? '📲 ' + p.emt + ' $ EMT' : '', p.cry ? '🟣 ' + p.cry + ' $ crypto' : ''].filter(Boolean).join('<br>');
function lvFx(k) { // ✅ vert 2 secondes + vibration + petit son
  try { if (navigator.vibrate) navigator.vibrate([200, 100, 200]); } catch (e) {}
  try { const A = new (window.AudioContext || window.webkitAudioContext)(); [0, 0.18].forEach((d, i) => { const o = A.createOscillator(), g = A.createGain(); o.frequency.value = i ? 1320 : 880; g.gain.setValueAtTime(0.0001, A.currentTime + d); g.gain.exponentialRampToValueAtTime(0.3, A.currentTime + d + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, A.currentTime + d + 0.3); o.connect(g); g.connect(A.destination); o.start(A.currentTime + d); o.stop(A.currentTime + d + 0.32); }); } catch (e) {}
  const c = myCmds[0], ov = document.createElement('div');
  ov.style.cssText = 'position:fixed;inset:0;z-index:80;background:#16a34a;color:#fff;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;padding:20px';
  ov.innerHTML = '<div style="font-size:84px">✅</div><div style="font-size:34px;font-weight:900">' + esc(k) + ' REÇU</div><div style="font-size:21px;margin-top:10px">Tu peux donner<br><b>' + esc(c ? qtyTxt(c).replace(' · ', ' + ') : '') + '</b></div>';
  ov.onclick = () => ov.remove(); document.body.appendChild(ov); setTimeout(() => ov.remove(), 2200);
}
// v119/v120 : commande du site — DÉJÀ PAYÉ (vert) ; sinon PAS PAYÉ (rouge) : ramasser le montant et cocher avant OK.
function sitePayBand(c) {
  const tot = totNow(c, c.L || 0, c.XL || 0), due = dueOf(c);
  if (due <= 0) return '<div style="background:#0f2a1a;border:2px solid #16a34a;border-radius:14px;padding:14px;text-align:center;margin:8px 0"><div style="font-size:40px;line-height:1">✅</div><div style="font-size:28px;font-weight:900;color:#86efac">DÉJÀ PAYÉ</div><div style="font-size:13px;color:#86efac">' + money(tot) + ' en ligne · ne demande rien</div></div>';
  return '<div style="background:#3a1517;border:2px solid #dc2626;border-radius:14px;padding:14px;text-align:center;margin:8px 0"><div style="font-size:40px;line-height:1">⛔</div><div style="font-size:26px;font-weight:900;color:#fca5a5">PAS PAYÉ</div><div style="font-size:17px;font-weight:800;color:#fecaca;margin-top:4px">Ramasse ' + money(due) + ' avant de donner</div></div>' +
    '<label style="display:flex;align-items:center;gap:10px;padding:12px;margin:0 0 8px;border:2px solid ' + (lv.ram ? '#16a34a' : '#dc2626') + ';border-radius:12px;font-size:17px;font-weight:800;cursor:pointer"><input type="checkbox" id="lvRam" style="width:24px;height:24px"' + (lv.ram ? ' checked' : '') + '> Oui, j’ai ramassé ' + money(due) + '</label>';
}
function myOrdersHtml(s) {
  const mine = st(me.mid);
  const plan = myCmds.length ? planOf(myCmds) : [];
  const soir = '<details class="card" style="margin-top:4px"><summary class="small" style="cursor:pointer">Ma soirée ▾ · ' + (mine.L || 0) + ' L · ' + (mine.XL || 0) + ' XXL sur toi · ' + (s.livrees || 0) + ' livraison' + ((s.livrees || 0) > 1 ? 's' : '') + '</summary>' +
    (myCmds.length > 1 ? '<div class="label" style="margin-top:10px">Ensuite</div>' + myCmds.slice(1).map((d, i) => '<div class="q"><span class="num">' + (i + 2) + '</span><b>' + esc(d.client) + '</b> <span class="small">~' + hm(plan[i + 1]) + ' · ' + esc(qtyTxt(d)) + '</span><div class="small" style="margin-top:3px">📍 ' + esc(d.adresse) + '</div></div>').join('') : '<div class="small" style="margin-top:8px">Rien d’autre en attente.</div>') +
    '<p class="small" style="margin-bottom:0">Départ : ' + esc(s.adresse || '') + '</p></details>';
  if (!myCmds.length) return '<div class="card center" style="padding:28px 14px"><div style="font-size:38px">🌙</div><div style="font-size:18px;font-weight:700;margin:8px 0 4px">Pas de commande pour l’instant</div><div class="small">Le dispatch t’en enverra une ici.</div></div>' + soir + venteHtml(s) + finCard(s);
  const c = myCmds[0];
  if (lv.for !== c.id) { const x = lvLoad(c.id); Object.assign(lv, { for: c.id, tOk: false, panel: null, step: 'cmd', L: c.L || 0, XL: c.XL || 0, CASAR: c.CASAR || 0, GRE: c.GRE || 0, R1800: c.R1800 || 0, pay: '', p: null, cashOk: false, ok: false, err: '', busy: false, waitDig: false, ram: false }, x || {}); }
  const dp = c.demandePaie;
  // Le dispatch vient de répondre à l'EMT / crypto ?
  if (dp) lv.waitDig = true;
  else if (lv.waitDig) { lv.waitDig = false; if (!c.bloque) { lv.ok = true; lvSave(); const k = lv.p && lv.p.emt ? 'EMT' : 'CRYPTO'; setTimeout(() => lvFx(k), 50); } }
  const top = '<div class="small" style="display:flex;justify-content:space-between"><span>Commande 1 sur ' + myCmds.length + '</span>' + (myCmds[1] ? '<span>ensuite : ' + esc(myCmds[1].client) + '</span>' : '') + '</div>';
  const addr = '<a class="lvAddr" href="' + mapsUrl(c) + '" target="_blank" rel="noopener">' + esc(c.adresse) + '<small>touche pour ouvrir Google Maps ↗</small></a><div class="lvCli">' + esc(c.client) + '</div>' + testTag(c) + (c.note ? '<div class="note2">📝 ' + esc(c.note) + '</div>' : '');
  const more = '<div class="lvMore"><button class="linkbtn" id="lvMore">⋯ Autre</button></div>' + lvPanel(c);
  let h = '<div class="card now lvFull">' + top;
  if (c.statut !== 'ici' && !c.enRouteLe) {
    // v83 : heure choisie par le livreur AVANT de partir (+5 / −5), case « Temps bien calculé ? », puis « en route ».
    const r0 = c.retard || 0;
    h += '<div class="lvLbl">Nouvelle commande</div>' + addr + '<div class="lvCmdLine" style="margin-top:6px">📦 Commande : <b>' + esc(qtyTxt(c).replace(' · ', ' + ')) + '</b></div><div class="lvGrow"></div>' +
      '<div class="lvEta" style="font-size:44px"><small style="display:block;margin:0 0 2px">Si tu pars maintenant, arrivée vers</small><span id="lvEta0">' + hm(plan[0]) + '</span><small>trajet ' + (c.trajet || 15) + ' min' + (r0 ? ' · <b style="color:' + (r0 < 0 ? '#4ade80">−' + (-r0) : '#fbbf24">+' + r0) + ' min</b> (ton choix)' : '') + '</small></div>' +
      '<div class="lvTwo"><button class="btn lvBig lvGrey" id="mcEarly">⏱ −5 min</button><button class="btn lvBig lvGrey" id="mcLate">⏱ +5 min</button></div>' +
      '<label class="v83ok" style="display:flex;align-items:center;gap:10px;padding:12px;margin:8px 0;border:1px solid ' + (lv.tOk ? '#16a34a' : '#334155') + ';border-radius:12px;font-size:17px;font-weight:700;cursor:pointer"><input type="checkbox" id="lvTok" style="width:24px;height:24px"' + (lv.tOk ? ' checked' : '') + '> Temps bien calculé ?</label>' +
      '<div class="err" id="mcErr"></div><button class="btn lvBig lvGo" id="lvRoute"' + (lv.tOk ? '' : ' disabled style="opacity:.45"') + '>🚗 Je suis en route</button>' + more;
  } else if (c.statut !== 'ici') {
    h += '<span class="lvState">🚗 En route</span>' + addr + '<div class="lvGrow"></div><div class="lvEta">' + hm(plan[0]) + '<small>arrivée prévue' + (c.retard ? ' · <b style="color:' + (c.retard < 0 ? '#4ade80">−' + (-c.retard) : '#fbbf24">+' + c.retard) + ' min</b>' : '') + '</small></div><div class="lvGrow"></div>' +
      '<div class="lvCmdLine">📦 Commande : <b>' + esc(qtyTxt(c).replace(' · ', ' + ')) + '</b></div><div class="err" id="mcErr"></div>' +
      '<div class="lvTwo"><button class="btn lvBig lvGrey" id="mcEarly">⏱ −5 min</button><button class="btn lvBig lvGrey" id="mcLate">⏱ +5 min</button></div><button class="btn lvBig ok" id="mcHere">📍 Je suis arrivé</button>' + more;
  } else if (!dp && lv.step === 'cmd') {
    const others = myCmds.slice(1), maxL = (mine.L || 0) - others.reduce((a, x) => a + (x.L || 0), 0), maxXL = (mine.XL || 0) - others.reduce((a, x) => a + (x.XL || 0), 0);
    const row = (k, mx) => c.source === 'site' ? '<div class="lvCtr"><div style="flex:1;text-align:center"><span>' + (c[k] || 0) + '</span> ' + k + '</div></div>' : '<div class="lvCtr"><button data-lq="' + k + '|-1">−</button><div><span>' + lv[k] + '</span> ' + k + '</div><button data-lq="' + k + '|1"' + (!c.test && lv[k] >= mx ? ' style="opacity:.3"' : '') + '>+</button></div>';
    if (c.source === 'site') { lv.L = c.L || 0; lv.XL = c.XL || 0; DK.forEach((k) => { lv[k] = c[k] || 0; }); }
    const tot = totNow(c, lv.L, lv.XL, lv);
    const dkRow = c.source === 'site' ? '' : '<div style="display:flex;gap:6px;margin:0 0 8px">' + DK.map((k) => { const mxk = (mine[k] || 0) - others.reduce((a, x) => a + (x[k] || 0), 0); return '<div style="flex:1;background:#111827;border-radius:12px;padding:6px;text-align:center' + (lv[k] ? ';outline:2px solid #a855f7' : '') + '"><div style="font-size:13px;font-weight:900;color:#e9d5ff">🍾 ' + DKN[k] + '</div><div class="small">' + DKP[k] + ' $</div><div style="display:flex;align-items:center;justify-content:space-between;margin-top:4px"><button class="btn ghost" style="width:34px;padding:6px 0" data-lq="' + k + '|-1">−</button><b style="font-size:20px">' + (lv[k] || 0) + '</b><button class="btn ghost" style="width:34px;padding:6px 0" data-lq="' + k + '|1"' + (!c.test && (lv[k] || 0) >= mxk ? ' disabled' : '') + '>+</button></div></div>'; }).join('') + '</div>';
    h += '<span class="lvState lvSt2">📍 Sur place · ' + esc(c.client) + '</span><div class="lvQ">' + (c.source === 'site' ? 'Le client veut :' : 'Le client veut quoi ?') + '</div>' + row('L', maxL) + row('XL', maxXL) + dkRow +
      (c.source === 'site' ? sitePayBand(c) : '') +
      (c.source === 'site' ? '<div class="small" style="text-align:center;color:#93c5fd">🌐 Commande du site. Le client veut plus ? Donne celle-ci : tu pourras ajouter à l’étape suivante, <b>sur la même livraison</b>.</div>' : '') +
      '<div class="small" style="text-align:center">Sur toi : ' + esc(qty(mine)) + '</div><div class="err" id="mcErr" style="text-align:center">' + esc(lv.err) + '</div>' +
      (c.source === 'site' ? '' : '<div class="lvPrice">Prix<b>' + (lv.L + lv.XL + dkN(lv) ? money(tot) : '—') + '</b></div>') + '<div class="lvGrow"></div>' +
      '<button class="btn lvBig lvGrey" id="lvCmdOk"' + (lv.L + lv.XL + dkN(lv) && !lv.busy && !(c.source === 'site' && dueOf(c) > 0 && !lv.ram) ? '' : ' disabled') + '>' + (lv.busy ? '…' : 'OK') + '</button>' + more;
  } else if (!dp && lv.step === 'pay') {
    const due = dueOf(c), p = payNorm(c, parsePaie(lv.pay, due)), sum = p ? p.cash + p.emt + p.cry : 0, diff = due - sum, deja = dejaOf(c);
    h += '<span class="lvState lvSt2">📍 Sur place · ' + esc(c.client) + '</span><div class="lvOkBar"><span>✓ ' + esc(qtyTxt(c).replace(' · ', ' + ')) + '</span><b>' + (due < totNow(c, c.L || 0, c.XL || 0) ? 'À payer ' : 'Total ') + money(due) + '</b></div>' + (deja ? '<div class="small" style="text-align:center;color:#86efac;margin:-4px 0 6px">✓ ' + money(deja) + ' déjà reçu par ' + (c.paieMode === 'cry' ? 'crypto' : 'EMT') + ' · écris juste ce que le client te donne</div>' : '') +
      (c.source === 'site' ? '<div class="lvQ">Il t’a payé ' + money(due) + ' comment ?</div>' + [['cash', '💵 Cash'], ['emt', '📲 EMT'], ['crypto', '🪙 Crypto']].map((x, i) => '<button class="btn lvBig' + (i ? ' lvGrey' : '') + '" data-lvpm="' + x[0] + '" style="margin-bottom:8px;font-size:20px"' + (lv.busy ? ' disabled' : '') + '>' + x[1] + '</button>').join('') + '<div class="small" style="text-align:center">EMT ou crypto : attends que le dispatch confirme avant de donner</div>'
        : '<div class="lvQ">Le client paie comment ?</div><input id="lvPayTxt" class="lvTxt" autocomplete="off" autocapitalize="none" value="' + esc(lv.pay) + '">' +
      '<div id="lvPayRead">' + lvPayRead(p, due, diff) + '</div>') + '<div class="err" id="mcErr">' + esc(lv.err) + '</div><div class="lvGrow"></div>' +
      '<button class="btn lvBack" id="lvBack">↩️ Le client change d’avis (retour à la commande)</button><button class="btn lvBig ok" id="lvPayOk"' + (lv.busy ? ' disabled' : '') + (c.source === 'site' ? ' style="display:none"' : '') + '>' + (lv.busy ? '…' : 'OK') + '</button>';
  } else {
    const p = dp ? { cash: Number(dp.cashDonne != null ? dp.cashDonne : dp.cash) || 0, emt: Number(dp.emt) || 0, cry: Number(dp.cry) || 0 } : (lv.p || { cash: 0, emt: 0, cry: 0 });
    const dig = p.emt + p.cry, digOk = !dig || (!dp && !c.bloque), cashOk = !p.cash || lv.cashOk, all = digOk && cashOk && !c.bloque;
    const dl = [p.emt ? p.emt + ' $ EMT' : '', p.cry ? p.cry + ' $ crypto' : ''].filter(Boolean).join(' + ');
    h += '<div class="lvLbl">Paiement · ' + esc(c.client) + ' · ' + money(p.cash + dig) + '</div><div class="lvCli" style="margin-bottom:6px">' + esc(qtyTxt(c).replace(' · ', ' + ')) + '</div>' +
      (p.cash ? (lv.cashOk ? '<div class="lvPay lvDone">✅ ' + p.cash + ' $ cash reçu</div>' : '<button class="btn lvPay" id="lvCash">💵 ' + p.cash + ' $ cash reçu ?<small>appuie quand tu as l’argent en main</small></button>') : '') +
      (dig ? (digOk ? '<div class="lvPay lvDone">✅ ' + dl + ' reçu<small>confirmé par le dispatch</small></div>'
        : '<div class="lvPay lvWait">⏳ ' + dl + '<small' + (dp && dp.pasRecu ? ' style="color:#fca5a5">pas encore reçu — en attente, ne pas donner' : '>attends que le dispatch confirme') + '</small></div>') : '') +
      (!dig && !p.cash ? '<div class="lvPay lvDone">✅ Déjà payé</div>' : '') +
      '<div class="lvGrow"></div><div class="err" id="mcErr"></div>' + (all ? (xtBusy(c) ? '' : '<div class="lvGive">✅ Tu peux donner <b>' + esc(qtyTxt(c).replace(' · ', ' + ')) + '</b></div>') : '<div class="lvWarn">⚠️ Ne donne rien tant que tout n’est pas ✅</div>') +
      (all ? xtHtml(c) : '<button class="btn lvBig lvGo" id="mcDone" disabled>➡️ Commande suivante</button>');
  }
  h += siteChatBlock(c, dp) + '</div>' + soir + venteHtml(s);
  return h;
}
function lvPayRead(p, due, diff) {
  if (!lv.pay.trim()) return '';
  if (!p) return '<div class="err">⛔ Je comprends pas — écris le montant avec EMT, cash ou crypto.</div>';
  return '<div class="lvRead">' + (p.deja ? '<div style="color:#86efac">✓ ' + money(p.deja) + ' déjà reçu (pas à reconfirmer)</div>' : '') + payLine(p) + '<div style="margin-top:4px;font-weight:700;color:' + (diff > 0 ? '#fbbf24' : '#4ade80') + '">' + (diff === 0 ? '✓ ' + money(due) : diff > 0 ? 'Il manque ' + money(diff) : '+' + money(-diff) + ' de pourboire pour toi 🎉') + '</div></div>';
}
function lvPanel(c) {
  if (lv.panel === 'more') return '<div class="msgc" style="margin-bottom:8px"><a class="btn ghost sm" style="display:block;text-align:center;text-decoration:none;margin-bottom:6px" href="' + mapsUrl(c) + '" target="_blank" rel="noopener">🗺️ Ouvrir dans Google Maps</a>' +
    '<button class="btn ghost sm" style="margin-bottom:6px" data-lm="rep">📞 Le client répond pas</button><button class="btn ghost sm" style="margin-bottom:6px" data-lm="no">↩️ Je ne peux pas livrer</button><button class="linkbtn" data-lp="x">Fermer</button></div>';
  return '';
}
function bindMyOrders(s) {
  const c = myCmds[0];
  watchChat(c && c.suivi && !c.type && (c.source !== 'site' || siteOn()) ? c : null); syncEtas(); // v80 site ; v113 : aussi les commandes de Gotham
  if (!c) return;
  siteChatBind(c, s);
  const act = async (fn) => { document.querySelectorAll('#soiree button').forEach((b) => { b.disabled = true; }); try { await fn(); } catch (e) { if ($('mcErr')) $('mcErr').textContent = msg(e); } document.querySelectorAll('#soiree button').forEach((b) => { b.disabled = false; }); };
  if ($('lvMore')) $('lvMore').onclick = () => { lv.panel = lv.panel === 'more' ? null : 'more'; renderSoiree(); };
  document.querySelectorAll('#soiree [data-lp]').forEach((b) => { b.onclick = () => { lv.panel = null; renderSoiree(); }; });
  document.querySelectorAll('#soiree [data-lm]').forEach((b) => { b.onclick = () => { lv.panel = null; const t = b.dataset.lm === 'rep' ? c.client + ' répond pas à la porte' : 'Je ne peux pas livrer ' + c.client; act(() => sendMsg(me.mid, 'livreur', t)); }; });
  // 1 → 2
  // v83 : l'heure part avec « en route » : maintenant + trajet + son choix (même lot → le site reçoit la bonne heure).
  if ($('lvTok')) $('lvTok').onchange = (e) => { lv.tOk = e.target.checked; renderSoiree(); };
  if ($('lvRam')) $('lvRam').onchange = (e) => { lv.ram = e.target.checked; lvSave(); renderSoiree(); }; // v120
  clearInterval(window.__v83T); if ($('lvEta0')) window.__v83T = setInterval(() => { const el = $('lvEta0'); if (!el) return clearInterval(window.__v83T); el.textContent = hm(planOf(myCmds)[0]); }, 20000);
  const v83Eta = (dr) => { const p = planOf(myCmds)[0] || Date.now(); return Math.round(p + dr * 60000); };
  const v83Up = (b, eta) => { if (c.suivi) { b.update(doc(db, 'suivi', c.suivi), { eta, statut: 'assignee' }); etaSent[c.id] = eta; } };
  if ($('lvRoute')) $('lvRoute').onclick = () => { if (!lv.tOk) { if ($('mcErr')) $('mcErr').textContent = 'Coche « Temps bien calculé ? » d’abord.'; return; }
    act(() => { const b = writeBatch(db), eta = Math.round(Date.now() + ((c.trajet || 15) + (c.retard || 0)) * 60000); b.update(doc(db, 'commandes', c.id), { enRouteLe: serverTimestamp() }); v83Up(b, eta); if (c.suivi) b.update(doc(db, 'suivi', c.suivi), { enRoute: true }); /* v125 */ return b.commit().then(() => notifyDispatch('🚗 ' + me.nom + ' est en route chez ' + c.client)); }); };
  // 2 : +5 min (le dispatch voit juste la nouvelle heure) · arrivé (le dispatch est averti)
  // v66 : −5 min (il arrive plus tôt) — jamais avant maintenant
  if ($('mcEarly')) $('mcEarly').onclick = () => { const eta = planOf(myCmds)[0] || 0; if (eta - 5 * 60000 < Date.now()) { if ($('mcErr')) $('mcErr').textContent = 'L’heure d’arrivée ne peut pas être avant maintenant.'; return; } act(() => { const b = writeBatch(db); b.update(doc(db, 'commandes', c.id), { retard: (c.retard || 0) - 5 }); v83Up(b, v83Eta(-5)); return b.commit(); }); };
  if ($('mcLate')) $('mcLate').onclick = () => act(() => { const b = writeBatch(db); b.update(doc(db, 'commandes', c.id), { retard: (c.retard || 0) + 5 }); v83Up(b, v83Eta(5)); return b.commit(); });
  if ($('mcHere')) $('mcHere').onclick = () => act(() => { const b = writeBatch(db); b.update(doc(db, 'commandes', c.id), { statut: 'ici', iciLe: serverTimestamp() }); if (c.suivi) b.update(doc(db, 'suivi', c.suivi), { statut: 'ici' }); return b.commit().then(() => notifyDispatch('📍 ' + me.nom + ' est arrivé chez ' + c.client)); });
  // 3 : la commande
  document.querySelectorAll('#soiree [data-lq]').forEach((b) => { b.onclick = () => {
    const [k, d] = b.dataset.lq.split('|'), n = (lv[k] || 0) + Number(d), mine = st(me.mid);
    const mx = (mine[k] || 0) - myCmds.slice(1).reduce((a, x) => a + (x[k] || 0), 0);
    if (Number(d) > 0 && !c.test && n > mx) { lv.err = '⛔ Tu as seulement ' + Math.max(0, mx) + ' ' + (DKN[k] || k) + ' sur toi'; return renderSoiree(); }
    lv.err = ''; lv[k] = Math.max(0, n); renderSoiree();
  }; });
  if ($('lvCmdOk')) $('lvCmdOk').onclick = async () => {
    const L = lv.L, XL = lv.XL, dL = L - (c.L || 0), dXL = XL - (c.XL || 0), dD = DK.some((k) => (lv[k] || 0) !== (c[k] || 0)), dP = dkTot(lv) - dkTot(c);
    if (L + XL + dkN(lv) <= 0) return;
    if (c.source === 'site' && dueOf(c) > 0 && !lv.ram) return; // v120 : « j'ai ramassé » obligatoire
    if (dL || dXL || dD) {
      const d = dL * cfg.prixL + dXL * cfg.prixXL + dP, enc = (Number(c.encaisser) || 0) + d;
      if (enc < 0) { lv.err = 'Le client a déjà payé plus que ça : écris au dispatch.'; return renderSoiree(); }
      const pm = c.paieMode || payOld(c), nm = d > 0 && pm === 'int' ? 'mix' : d > 0 && pm === 'cry' ? 'mixc' : pm;
      lv.busy = true; renderSoiree();
      try {
        await writeBatch(db).update(doc(db, 'commandes', c.id), Object.assign({ L, XL, encaisser: enc, qtyDelta: (c.qtyDelta || 0) + d, qtyAvant: c.qtyAvant || Object.assign({ L: c.L || 0, XL: c.XL || 0 }, dkPick(c)), qtyLe: serverTimestamp(), qtyPorte: true }, dD ? { CASAR: lv.CASAR || 0, GRE: lv.GRE || 0, R1800: lv.R1800 || 0 } : {},
          c.paieMode && nm !== c.paieMode ? { paieMode: nm } : {}, enc > 0 && c.paye ? { paye: false } : {})).commit();
      } catch (e) { lv.busy = false; lv.err = msg(e); return renderSoiree(); }
      lv.busy = false;
    }
    const enc2 = (Number(c.encaisser) || 0) + dL * cfg.prixL + dXL * cfg.prixXL + dP;
    lv.err = ''; lv.pay = '';
    if (!c.bloque && enc2 <= 0) { lv.p = { cash: 0, emt: 0, cry: 0 }; lv.step = 'wait'; } // déjà payé : rien à demander
    else lv.step = 'pay';
    lvSave(); renderSoiree();
  };
  // 3b : le paiement
  if ($('lvPayTxt')) {
    $('lvPayTxt').oninput = (e) => { lv.pay = e.target.value; lv.err = ''; lv.tipOk = 0; const due = dueOf(c), p = payNorm(c, parsePaie(lv.pay, due)); $('lvPayRead').innerHTML = lvPayRead(p, due, due - (p ? p.cash + p.emt + p.cry : 0)); if ($('mcErr')) $('mcErr').textContent = ''; };
  }
  if ($('lvBack')) $('lvBack').onclick = () => { if ($('lvPayTxt')) $('lvPayTxt').blur(); lv.step = 'cmd'; lv.L = c.L || 0; lv.XL = c.XL || 0; DK.forEach((k) => { lv[k] = c[k] || 0; }); lv.err = ''; lvSave(); renderSoiree(); };
  document.querySelectorAll('[data-lvpm]').forEach((b) => { b.onclick = () => { lv.pay = b.dataset.lvpm; lv.err = ''; if ($('lvPayOk')) $('lvPayOk').click(); }; }); // v121 : 1 toucher
  if ($('lvPayOk')) $('lvPayOk').onclick = async () => {
    if ($('lvPayTxt')) { lv.pay = $('lvPayTxt').value; $('lvPayTxt').blur(); }
    const due = dueOf(c), p = payNorm(c, parsePaie(lv.pay, due));
    if (!p) { lv.err = '⛔ Je comprends pas — écris le montant avec EMT, cash ou crypto.'; return renderSoiree(); }
    const sum = p.cash + p.emt + p.cry;
    if (sum < due) { lv.err = '⛔ Il manque ' + money(due - sum) + ' — le total doit être payé.'; return renderSoiree(); }
    if (p.emt && p.cry) { lv.err = '⛔ EMT et crypto ensemble : pas possible. Garde un des deux (avec du cash si tu veux).'; return renderSoiree(); }
    const dig = p.emt + p.cry, tip = sum - due;
    // v68 : gros pourboire (20 $ et +) → le livreur doit le confirmer (2e appui sur OK).
    if (tip >= 20 && lv.tipOk !== tip) { lv.tipOk = tip; lv.err = '⚠️ Ça fait ' + money(tip) + ' de pourboire pour toi. C’est vrai ? Appuie encore sur OK. Sinon, corrige.'; return renderSoiree(); }
    lv.busy = true; renderSoiree();
    try {
      if (dig) {
        const mode = p.cash ? (p.emt ? 'mix' : 'mixc') : (p.emt ? 'int' : 'cry');
        const cashPart = Math.max(0, due - dig); // le cash qui compte pour la commande (le reste = pourboire)
        await writeBatch(db).update(doc(db, 'commandes', c.id), { demandePaie: { mode, cash: cashPart, emt: p.emt, cry: p.cry, cashDonne: p.cash, le: Date.now() } }).commit();
        notifyDispatch('💳 ' + me.nom + ' · ' + c.client + ' : ' + [p.emt ? p.emt + ' $ EMT' : '', p.cry ? p.cry + ' $ crypto' : ''].filter(Boolean).join(' + ') + ' à confirmer' + (p.cash ? ' · ' + p.cash + ' $ cash' : ''));
      } else if (c.bloque) {
        await writeBatch(db).update(doc(db, 'commandes', c.id), { bloque: false, encaisser: totNow(c, c.L || 0, c.XL || 0), paieMode: 'cash', paye: false, porteLe: serverTimestamp() }).commit();
      }
      lv.p = p; lv.step = 'wait'; lv.cashOk = !!(c.source === 'site' && lv.ram && p.cash && !dig); lv.ok = false; lv.err = ''; lvSave(); // v121 : déjà coché « j'ai ramassé »
    } catch (e) { lv.err = msg(e); }
    lv.busy = false; renderSoiree();
  };
  // 4
  if ($('lvCash')) $('lvCash').onclick = () => { lv.cashOk = true; lvSave(); renderSoiree(); };
  if ($('mcDone')) $('mcDone').onclick = () => act(async () => {
    const dp = c.demandePaie, p = lv.p || { cash: 0 }, cash = Math.max(0, Number(dp ? dp.cashDonne || dp.cash : p.cash) || 0);
    const b = writeBatch(db);
    b.update(doc(db, 'commandes', c.id), { statut: 'livree', livreeLe: serverTimestamp(), cashRecu: cash, soiree: s.id, ...(paies[me.mid] != null && !c.test ? { paie: paies[me.mid] } : {}) });
    const der = c.lat != null ? { dernier: { lat: c.lat, lon: c.lon, adresse: c.adresse || '', le: Date.now() } } : {}; // v45 : sa position = la dernière livraison
    if (!c.test) { // v30 : une commande test ne touche pas au stock ni au compteur
      b.set(doc(db, 'stocks', me.mid), Object.assign({ L: increment(-(c.L || 0)), XL: increment(-(c.XL || 0)), cmd: c.id }, dkInc(c, -1)), { merge: true });
      b.update(doc(db, 'soirees', s.id), Object.assign({ livrees: increment(1) }, der));
    } else if (c.lat != null) b.update(doc(db, 'soirees', s.id), der);
    const nx = myCmds[1];
    if (nx) b.update(doc(db, 'commandes', nx.id), { depart: Date.now() - (MARGE1 - MARGE) * 60000 }); // la suivante part maintenant (2 min de marge)
    await b.commit();
    try { localStorage.removeItem(LV_KEY); } catch (e) {}
    closeSuivi(c.suivi, 'livree', c.source === 'site');
  });
}

// v52 : styles de l'écran livreur plein écran
(function () { if (document.getElementById('lvCss')) return; const st2 = document.createElement('style'); st2.id = 'lvCss'; st2.textContent =
  '.lvFull{display:flex;flex-direction:column;min-height:calc(100dvh - 170px)}' +
  '.lvGrow{flex:1;min-height:10px}' +
  '.lvLbl{font-size:12px;color:#9aa0a6;text-transform:uppercase;letter-spacing:.04em;margin-top:8px}' +
  '.lvAddr{display:block;color:#fff;text-decoration:none;font-size:27px;font-weight:800;line-height:1.15;margin:6px 0 4px}' +
  '.lvAddr small{display:block;font-size:13px;color:#7fa8ff;font-weight:600;margin-top:4px}' +
  '.lvCli{font-size:15px;color:#b6bcc6}' +
  '.lvCmd{background:linear-gradient(180deg,#1f2a44,#182033);border:2px solid #3b82f6;border-radius:20px;padding:14px;text-align:center}' +
  '.lvCmdT{font-size:22px;font-weight:900;color:#60a5fa;margin-bottom:10px}' +
  '.lvTiles{display:flex;gap:10px;justify-content:center}.lvTiles div{flex:1;max-width:150px;background:#0f1626;border-radius:16px;padding:10px 0}' +
  '.lvTiles b{display:block;font-size:52px;line-height:1;color:#fff;font-weight:900}.lvTiles span{font-size:20px;font-weight:800;color:#93c5fd}' +
  '.lvBig{width:100%;padding:20px!important;font-size:20px!important;font-weight:800;border-radius:18px!important;margin-top:10px}' +
  '.lvGo{background:#3b82f6!important;color:#fff!important}.lvGrey{background:#2a303a!important;color:#fff!important}' +
  '.lvBig:disabled{opacity:.35}' +
  '.lvTwo{display:flex;gap:10px}.lvTwo .lvBig{flex:1;width:auto}' +
  '.lvState{align-self:flex-start;background:#1e3a8a;color:#bfdbfe;border-radius:999px;padding:4px 10px;font-size:13px;font-weight:700;margin:8px 0 4px}.lvSt2{background:#14532d;color:#bbf7d0}' +
  '.lvEta{font-size:68px;font-weight:900;text-align:center;line-height:1}.lvEta small{display:block;font-size:15px;color:#9aa0a6;font-weight:500;margin-top:6px}' +
  '.lvCmdLine{text-align:center;font-size:17px;color:#93c5fd;background:#141b29;border:1px solid #24324d;border-radius:12px;padding:9px}.lvCmdLine b{color:#dbeafe}' +
  '.lvQ{font-size:22px;font-weight:800;margin:10px 0}' +
  '.lvCtr{display:flex;align-items:center;justify-content:space-between;background:#1b2029;border-radius:14px;padding:12px 14px;margin-bottom:8px;font-size:18px}' +
  '.lvCtr span{font-size:30px;font-weight:900}.lvCtr button{width:56px;height:56px;border-radius:14px;border:0;background:#2a303a;color:#fff;font-size:28px;font-weight:800}' +
  '.lvPrice{text-align:center;font-size:16px;margin-top:8px;color:#cbd5e1}.lvPrice b{display:block;font-size:46px;color:#fff}' +
  '.lvOkBar{display:flex;justify-content:space-between;gap:8px;background:#0f2a1a;border:1px solid #166534;border-radius:12px;padding:10px 12px;font-size:15px;color:#bbf7d0}.lvOkBar b{color:#fff;font-size:17px}' +
  '.lvTxt{width:100%;background:#1b2029!important;border:2px solid #3a414d!important;border-radius:14px!important;color:#fff;font-size:22px!important;font-weight:700;padding:14px!important}' +
  '.lvRead{background:#1b2029;border-radius:14px;padding:12px 14px;margin-top:10px;font-size:16px;line-height:1.6}' +
  '.lvBack{width:100%;background:transparent!important;border:1px solid #3a414d!important;color:#cbd5e1!important;border-radius:14px!important;padding:12px!important;font-size:14.5px!important;font-weight:700}' +
  '.lvPay{display:block;width:100%;border:0;border-radius:18px;padding:18px;font-size:20px;font-weight:800;margin-top:10px;text-align:center;background:#f5c518;color:#111}' +
  '.lvPay small{display:block;font-size:13px;font-weight:600;margin-top:3px}.lvDone{background:#14532d;color:#bbf7d0}.lvWait{background:#2a2410;color:#fcd34d;border:2px dashed #b45309}' +
  '.lvGive{text-align:center;font-size:18px;color:#86efac;margin-bottom:4px}.lvGive b{color:#fff}.lvWarn{text-align:center;font-size:14px;color:#fbbf24}' +
  '.lvMore{text-align:center;margin-top:8px}';
  document.head.appendChild(st2); })();
// Le livreur dit comment le client paie vraiment ; le dispatch confirme (carte rouge chez lui).
async function askPaie(c, d) {
  await writeBatch(db).update(doc(db, 'commandes', c.id), { demandePaie: Object.assign({ le: Date.now() }, d) }).commit();
  notifyDispatch('💳 ' + me.nom + ' · ' + c.client + ' : ' + (d.mode === 'cash' ? 'tout en cash' : d.mode === 'int' ? 'tout en EMT' : d.mode === 'cry' ? 'tout en crypto' : d.cash + ' $ cash + reste EMT') + ' — à confirmer');
}
// ---------- Réglages (propriétaire) : prix + clé Google Maps ----------
function renderCfg() {
  if (!isOwner() || !$('cfgCard')) return;
  if (document.activeElement && document.activeElement.closest && document.activeElement.closest('#cfgCard')) return;
  $('cfgL').value = cfg.prixL; $('cfgXL').value = cfg.prixXL;
  $('cfgKeyState').textContent = cfg.mapsKey ? '✓ Clé Google Maps enregistrée (temps de route avec trafic).' : 'Pas encore de clé : les temps de route sont estimés.';
}
if ($('cfgSave')) $('cfgSave').onclick = async () => {
  $('cfgErr').textContent = '';
  const d = { prixL: Number($('cfgL').value) || 0, prixXL: Number($('cfgXL').value) || 0 };
  const k = $('cfgKey').value.trim(); if (k) d.mapsKey = k;
  try { await setDoc(doc(db, 'config', 'app'), d, { merge: true }); $('cfgKey').value = ''; $('cfgErr').textContent = 'Enregistré ✓'; if (k) $('cfgKeyState').textContent = '✓ Clé Google Maps enregistrée (temps de route avec trafic).'; } catch (e) { $('cfgErr').textContent = msg(e); }
};

// =====================================================================
// Version 6 : notifications (livreurs : nouvelle commande ; plus tard : messages du dispatch)
// =====================================================================
// tokens/{jeton} : un par téléphone ({ mid }). Le programme « notifier » (Google Cloud Run, Montréal)
// vérifie que l'appel vient d'un dispatch / du propriétaire connecté, puis envoie la notification.
const NOTIFIER = 'https://notifier-279678565038.northamerica-northeast1.run.app';
const VAPID = 'BKNZDBuUNQgPklKK0vtk_AlQH7eapf1NSdowusdoSsYW1frQp8_Q0pYNk_iGkgedZG3zSFn2gGgmUVVT0cy2YTo';
const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent);
const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
let notifState = 'inconnu', notifBusy = false;

async function pushOk() { try { return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window && (await msgSupported()); } catch (e) { return false; } }
async function saveToken(ask) {
  if (!me || !(delivers() || isStaff() || isOwner())) return;
  if (!(await pushOk())) { notifState = isIOS() && !isStandalone() ? 'installer' : 'impossible'; return notifRedraw(); }
  if (Notification.permission === 'denied') { notifState = 'refuse'; return notifRedraw(); }
  if (Notification.permission !== 'granted') {
    if (!ask) { notifState = 'a-activer'; return notifRedraw(); }
    const p = await Notification.requestPermission();
    if (p !== 'granted') { notifState = p === 'denied' ? 'refuse' : 'a-activer'; return notifRedraw(); }
  }
  try {
    const reg = await navigator.serviceWorker.ready;
    const tok = await getToken(getMessaging(app), { vapidKey: VAPID, serviceWorkerRegistration: reg });
    if (tok) { await setDoc(doc(db, 'tokens', tok), { mid: myMid(), le: serverTimestamp(), appareil: isIOS() ? 'iphone' : 'autre' }, { merge: true }); notifState = 'ok'; }
  } catch (e) { console.warn('notif', e); notifState = 'erreur'; }
  notifRedraw();
}
function notifRedraw() { renderSoiree(); if (typeof drawNotifD === 'function') drawNotifD(); }
function notifCard(forDisp) {
  if (!delivers() && !isStaff() && !isOwner()) return '';
  if (notifState === 'ok' || notifState === 'inconnu') return '';
  if (notifState === 'installer') return '<div class="card notif"><b>🔔 Pour recevoir les notifications sur iPhone</b><p class="small" style="margin:6px 0 0">1. Dans Safari, touche Partager → « Sur l’écran d’accueil ».<br>2. Ouvre l’app avec la nouvelle icône, puis active les notifications ici.</p></div>';
  if (notifState === 'refuse') return '<div class="card notif"><b>🔕 Notifications bloquées</b><p class="small" style="margin:6px 0 0">Va dans Réglages du téléphone → Notifications → Gotham, et autorise-les.</p></div>';
  if (notifState === 'impossible') return '<div class="card notif"><b>🔕 Ce téléphone ne peut pas recevoir les notifications de l’app.</b><p class="small" style="margin:6px 0 0">Mets à jour le téléphone (iPhone : iOS 16.4 ou plus).</p></div>';
  if (forDisp && isOwner()) return '<div class="card notif"><b>🔔 Reçois une notification quand on te remet de l’argent, ou quand l’argent change de main entre eux</b><button class="btn ok" id="notifGoD" style="margin-top:10px">Activer les notifications</button>' + (notifState === 'erreur' ? '<div class="err">Ça n’a pas marché, réessaie.</div>' : '') + '</div>';
  if (forDisp) return '<div class="card notif"><b>🔔 Reçois les messages des livreurs, les check-ins et les « arrivé » même téléphone verrouillé</b><button class="btn ok" id="notifGoD" style="margin-top:10px">Activer les notifications</button>' + (notifState === 'erreur' ? '<div class="err">Ça n’a pas marché, réessaie.</div>' : '') + '</div>';
  return '<div class="card notif"><b>🔔 Reçois tes nouvelles commandes même téléphone verrouillé</b><button class="btn ok" id="notifGo" style="margin-top:10px">Activer les notifications</button>' + (notifState === 'erreur' ? '<div class="err">Ça n’a pas marché, réessaie.</div>' : '') + '</div>';
}
// Prévenir le livreur qu'une commande vient de lui être assignée.
async function notifyOrder(cid) {
  try {
    const t = await auth.currentUser.getIdToken();
    fetch(NOTIFIER, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + t }, body: JSON.stringify({ type: 'commande', cid }) }).catch(() => {});
  } catch (e) {}
}

// « commande: 2 L 1 XL », « 2L », « 1 xl », « xl x2 », « 2 larges et 1 extra-large »…
function parseQty(t) {
  let s = ' ' + String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '') + ' ';
  let XL = null, L = null;
  const take = (re, fn) => { s = s.replace(re, (...m) => { fn(m); return ' '; }); };
  take(/(\d+)\s*(?:x\s*)?(?:xl|x-?large|extra[- ]?large|extra)\b/g, (m) => { XL = (XL || 0) + Number(m[1]); });
  take(/\b(?:xl|x-?large|extra[- ]?large)\s*[x×*]\s*(\d+)/g, (m) => { XL = (XL || 0) + Number(m[1]); });
  take(/\b(?:xl|x-?large|extra[- ]?large)\b/g, () => { XL = (XL || 0) + 1; });
  take(/(\d+)\s*(?:x\s*)?(?:l|large|larges|grand|grands|grande|grandes)\b/g, (m) => { L = (L || 0) + Number(m[1]); });
  take(/\b(?:l|large)\s*[x×*]\s*(\d+)/g, (m) => { L = (L || 0) + Number(m[1]); });
  take(/\b(?:large|larges|grand|grande)\b/g, () => { L = (L || 0) + 1; });
  take(/(^|\s)l(\s|$)/g, () => { L = (L || 0) + 1; });
  return (L == null && XL == null) ? {} : { L: L || 0, XL: XL || 0 };
}
// ---------- « Coller une commande » : le client a rempli « nom: / numero: / adresse avec code postal: » ----------
function parsePaste(txt) {
  const out = { nom: '', tel: '', adr: '', cmd: '' };
  const lines = String(txt || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const rest = [];
  lines.forEach((l) => {
    const m = l.match(/^([^:：]{2,40})[:：]\s*(.*)$/);
    const k = m ? m[1].toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '') : '';
    const v = m ? m[2].trim() : l;
    if (m && /nom|name|client/.test(k)) out.nom = v;
    else if (m && /num|tel|phone|cell/.test(k)) out.tel = v;
    else if (m && /adr|address|code postal/.test(k)) out.adr = v;
    else if (m && /commande|order|qte|quantite/.test(k)) out.cmd = v;
    else rest.push(v);
  });
  // Si le client n'a pas mis les titres : on devine (téléphone, code postal = adresse, le reste = nom).
  rest.forEach((v) => {
    if (!out.tel && /(\+?1[\s.-]?)?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}/.test(v) && v.replace(/\D/g, '').length <= 11) out.tel = v;
    else if (!out.adr && (/[a-z]\d[a-z]\s?\d[a-z]\d/i.test(v) || /^\d+\s+\S/.test(v))) out.adr = v;
    else if (!out.nom) out.nom = v;
  });
  Object.assign(out, parseQty(out.cmd));
  out.cp = ((out.adr.match(/[a-z]\d[a-z]\s?\d[a-z]\d/i) || [''])[0]).toUpperCase().replace(/\s/g, '');
  return out;
}
async function applyPaste(txt) {
  const f = NF; if (!f) return;
  const p = parsePaste(txt);
  if (!p.nom && !p.tel && !p.adr && p.L == null) return;
  if (p.nom) f.client = p.nom;
  if (p.tel) { f.tel = p.tel; f.plus = true; }
  if (p.adr) { f.q = p.adr; f.pick = null; }
  if (p.L != null) { f.L = p.L; f.XL = p.XL; }
  f.pasted = true; f.opts = null;
  renderNew();
  if (!p.adr) return;
  // Cherche l'adresse ; si le code postal correspond, on la choisit tout seul.
  const q = p.adr.replace(/[a-z]\d[a-z]\s?\d[a-z]\d/i, '').replace(/,\s*$/, '').trim() || p.adr;
  const sugs = await photon(q);
  if (NF !== f) return;
  nf.sugs = sugs;
  const cp3 = p.cp.slice(0, 3);
  const hit = sugs.find((x) => cp3 && (x.l2 || '').toUpperCase().replace(/\s/g, '').indexOf(cp3) >= 0) || (sugs.length === 1 ? sugs[0] : null);
  if (hit) { f.pick = hit; f.q = hit.l1 + ', ' + hit.l2; renderNew(); computeOpts(); }
  else drawNfSugs();
}

// =====================================================================
// Version 8 : lien de suivi pour le client (suivi.html#code) — heure d'arrivée, chat anonyme, photos
// =====================================================================
// suivi/{code}        : { actif, statut, eta, luid (compte du livreur), prenom } — lisible par qui a le lien.
// suivi/{code}/msgs   : messages { de: 'client' | 'livreur', txt, img? } — effacés quand la commande est livrée.
const SUIVI = 'https://pourquejemerappel-maker.github.io/livreurs/suivi.html#';
function newCode() { const a = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789', r = crypto.getRandomValues(new Uint8Array(22)); return Array.from(r, (x) => a[x % a.length]).join(''); }
const uidOf = (mid) => (team[mid] && team[mid].uid) || null;
const prenom = (n) => String(n || '').trim().split(/\s+/)[0] || 'Client';

// ----- Côté livreur : heure d'arrivée envoyée au client + chat -----
const etaSent = {};
function syncEtas() {
  if (!myCmds.length) return;
  const plan = planOf(myCmds);
  myCmds.forEach((c, i) => {
    if (!c.suivi || c.statut !== 'assignee') return;
    if (etaSent[c.id] && Math.abs(etaSent[c.id] - plan[i]) < 60000) return;
    etaSent[c.id] = plan[i];
    writeBatch(db).update(doc(db, 'suivi', c.suivi), { eta: Math.round(plan[i]), statut: 'assignee' }).commit().then(() => { if (c.source === 'site' && siteOn()) notifySite(c.id); }).catch(() => {}); // v124 : le serveur renvoie l'heure au site si elle a bougé de 10 min ou plus
  });
}
let chatSub = null, chatFor = null, chatMsgs = [];
function watchChat(c) {
  const code = c && c.suivi;
  if (code === chatFor) return;
  if (chatSub) { chatSub(); chatSub = null; } chatMsgs = []; chatFor = code;
  if (!code) return;
  chatSub = onSnapshot(query(collection(db, 'suivi', code, 'msgs'), orderBy('le', 'asc'), limit(60)), (qs) => {
    const before = chatMsgs.length; chatMsgs = []; qs.forEach((d) => chatMsgs.push(Object.assign({ id: d.id }, d.data())));
    if (chatMsgs.length > before && chatMsgs.length && chatMsgs[chatMsgs.length - 1].de === 'client') { bip(); try { if (navigator.vibrate) navigator.vibrate([150, 80, 150]); } catch (e) {} }
    drawChat(); if (typeof SC !== 'undefined' && !SC.open) try { renderSoiree(); } catch (e) {} // v80 : rond rouge sur 💬 Client
  }, () => {});
}
function bip() { try { const a = new (window.AudioContext || window.webkitAudioContext)(), o = a.createOscillator(), g = a.createGain(); o.frequency.value = 880; o.connect(g); g.connect(a.destination); g.gain.value = 0.15; o.start(); o.stop(a.currentTime + 0.25); if (navigator.vibrate) navigator.vibrate(200); } catch (e) {} }
function chatHtml(c) {
  if (!c || !c.suivi) return '';
  // v117 : fenêtre presque plein écran, sans suggestions (Wayne pourra les remettre plus tard)
  chatCss();
  return '<div class="chatPop"><div class="chatbox"><div class="chHead"><div style="flex:1;min-width:0"><div class="chT">Client' + (c.siteCmd ? ' · ' + esc(c.siteCmd) : '') + '</div>' + (c.adresse ? '<div class="chA">' + esc(c.adresse) + '</div>' : '') + '</div><button type="button" class="chX" data-sc="tog" aria-label="Fermer">✕</button></div>' +
    '<div id="chatFeed" class="cfeed"></div><div class="chFoot">' +
    (VOC.on ? vocRecRow() : '<div class="crow"><label class="cpic">📷<input type="file" id="chatPic" accept="image/*" class="hide"></label><input id="chatTxt" maxlength="300" placeholder="Message…">' + (vocOk() ? '<button type="button" class="cpic vocMic" id="chatMic" aria-label="Vocal">' + MIC_SVG + '</button>' : '') + '<button class="btn sm" id="chatSend">➤</button></div>') + '<div class="err" id="vocErr">' + esc(VOC.err || '') + '</div><div class="err" id="chatErr"></div></div></div></div>';
}
let chatCssOk = false;
function chatCss() {
  if (chatCssOk) return; chatCssOk = true;
  const st = document.createElement('style');
  st.textContent = '.chatPop{position:fixed;inset:0;z-index:45;background:rgba(0,0,0,.6);display:flex;flex-direction:column;justify-content:flex-end}' +
    '.chatPop .chatbox{margin:0;padding:0;height:calc(100% - 16px - env(safe-area-inset-top));display:flex;flex-direction:column;background:var(--bg);border-top:1px solid var(--line);border-radius:18px 18px 0 0;animation:chUp .18s ease-out}' +
    '@keyframes chUp{from{transform:translateY(40px);opacity:.4}to{transform:none;opacity:1}}' +
    '.chHead{display:flex;align-items:center;gap:10px;padding:12px 14px;border-bottom:1px solid var(--line)}.chT{font-size:16px;font-weight:600}.chA{font-size:12px;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
    '.chX{width:40px;height:40px;border-radius:20px;border:0;background:#2a2a30;color:#fff;font-size:18px;flex:none}' +
    '.chatPop .cfeed{flex:1;max-height:none;overflow:auto;padding:10px 12px;-webkit-overflow-scrolling:touch}' +
    '.chFoot{padding:10px 12px calc(10px + env(safe-area-inset-bottom));border-top:1px solid var(--line)}.chFoot .err:empty{display:none}' +
    '.chatPop .cm.cnew{outline:1.5px solid var(--blue)}.chatPop .crow input{border-radius:18px}' +
    'body:has(.chatPop){overflow:hidden}';
  document.head.appendChild(st);
}
function drawChat() {
  const box = $('chatFeed'); if (!box) return;
  let lastMe = -1; chatMsgs.forEach((m, i) => { if (m.de !== 'client') lastMe = i; }); box.innerHTML = chatMsgs.map((m, i) => { const neu = m.de === 'client' && i > lastMe; const t = m.le && m.le.toDate ? m.le.toDate() : new Date();
    return '<div class="cm ' + (m.de === 'client' ? 'cthem' : 'cme') + (neu ? ' cnew' : '') + '">' + (m.aud || (m.media && m.media.type === 'vocal') ? vocBulle(m) : m.media && m.media.type === 'photo' ? '<button type="button" class="btn ghost sm" data-mph="' + esc(m.id || '') + '" data-n="' + (Number(m.media.n) || 0) + '" data-mime="' + esc(m.media.mime || 'image/jpeg') + '">📷 Voir la photo</button>' : esc(m.txt || '')) + (m.img ? '<img src="' + esc(m.img) + '" alt="photo">' : '') + '<div class="ct">' + (m.de === 'client' ? 'Client' : 'Moi') + ' · ' + t.getHours() + ':' + String(t.getMinutes()).padStart(2, '0') + '</div></div>'; }).join('') ||
    '<div class="small">Le client voit ici tes messages. Il peut te répondre, envoyer une photo ou un vocal.</div>';
  // v117 : toujours sur le dernier message, sauf si le livreur remonte lire les anciens (et pas de nouveau message)
  const n = chatMsgs.length;
  if (SC.atBot !== false || n > (SC.lastN || 0)) { box.scrollTop = box.scrollHeight; SC.atBot = true; } else box.scrollTop = SC.st || 0;
  SC.lastN = n;
  box.onscroll = () => { SC.st = box.scrollTop; SC.atBot = box.scrollHeight - box.scrollTop - box.clientHeight < 40; };
  vocBindPlay(box);
}
// ---------------------------------------------------------------------------
// v113 : vocaux dans le chat client ↔ livreur (1 minute au plus, qualité voix, rangés dans le message comme les photos).
// ---------------------------------------------------------------------------
const MIC_SVG = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="2.5" width="6" height="12" rx="3" fill="currentColor"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0"/><path d="M12 17.5V21.5"/><path d="M8.5 21.5h7"/></svg>';
const VOC = { on: false, t0: 0, mr: null, parts: [], tm: null, err: '', annule: false, busy: false };
const VOC_MAX = 60;
const vocOk = () => !!(window.MediaRecorder && navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
(function () { try { const st = document.createElement('style'); st.textContent = '.vocMic{color:inherit}.vb{display:flex;align-items:center;gap:10px;min-width:190px}.vb button{width:34px;height:34px;border-radius:17px;border:none;background:rgba(255,255,255,.18);color:inherit;font-size:14px;display:flex;align-items:center;justify-content:center;padding:0;cursor:pointer}.vb i{flex:1;height:4px;border-radius:2px;background:rgba(255,255,255,.3);overflow:hidden}.vb i b{display:block;height:100%;width:0;background:#fff}.vb span{font-size:13px;opacity:.85;min-width:32px;text-align:right}.vrec{display:flex;align-items:center;gap:8px;background:#3b1d1d;border-radius:12px;padding:8px 10px}.vrec .dot{width:12px;height:12px;border-radius:6px;background:#ef4444;flex:none;animation:vbl 1s infinite}@keyframes vbl{50%{opacity:.25}}.vrec b{flex:1;white-space:nowrap;font-size:15px}'; document.head.appendChild(st); } catch (e) {} })();
const mmss = (n) => Math.floor(n / 60) + ':' + String(Math.floor(n % 60)).padStart(2, '0');
function vocRecRow() { const n = Math.min(VOC_MAX, Math.floor((Date.now() - VOC.t0) / 1000)); return '<div class="vrec"><span class="dot"></span><b id="vocT">Enregistre… ' + mmss(n) + '</b><button class="btn ghost sm" id="vocX">✕</button><button class="btn sm" id="vocGo">➤</button></div>'; }
const AUDS = {};
function vocBulle(m) {
  const md = m.media && !m.aud ? ' data-mid="' + esc(m.id || '') + '" data-n="' + (Number(m.media.n) || 0) + '" data-mime="' + esc(m.media.mime || 'audio/mp4') + '"' : '';
  return '<div class="vb"><button type="button" data-vp>▶</button><i><b></b></i><span>' + mmss(Number(m.dur || (m.media && m.media.duree)) || 0) + '</span></div><audio class="hide" preload="none"' + md + (m.aud ? ' src="' + esc(m.aud) + '"' : '') + '></audio>';
}
// v116 : gros fichiers (vocal iPhone, photo du client via Mongo) rangés en morceaux : suivi/{code}/msgs/{id}/p/{0..n-1} { d }.
const PART = 600000;
function mediaParts(dataUrl) { const out = []; for (let i = 0; i < dataUrl.length; i += PART) out.push(dataUrl.slice(i, i + PART)); return out; }
async function mediaLire(code, mid, n) {
  const qs = await getDocs(collection(db, 'suivi', code, 'msgs', mid, 'p')); const parts = [];
  qs.forEach((d) => { parts[Number(d.id)] = d.data().d || ''; });
  if (parts.length < n || parts.some((x) => x == null)) throw new Error('fichier incomplet');
  return parts.join('');
}
function vocBindPlay(box) {
  box.querySelectorAll('[data-vp]').forEach((bt) => {
    const vb = bt.parentElement, au = vb.nextElementSibling, bar = vb.querySelector('i b'), sp = vb.querySelector('span'), tot = sp.textContent;
    const maj = () => { const d = au.duration && isFinite(au.duration) ? au.duration : 0; bar.style.width = d ? Math.min(100, (au.currentTime / d) * 100) + '%' : '0'; bt.textContent = au.paused ? '▶' : '❚❚'; sp.textContent = au.paused && !au.currentTime ? tot : mmss(au.currentTime); };
    au.ontimeupdate = maj; au.onpause = maj; au.onplay = maj; au.onended = () => { au.currentTime = 0; maj(); };
    bt.onclick = async () => {
      document.querySelectorAll('audio').forEach((x) => { if (x !== au) x.pause(); });
      if (!au.getAttribute('src') && au.dataset.mid && chatFor) { bt.textContent = '…'; try { au.src = await mediaLire(chatFor, au.dataset.mid, Number(au.dataset.n)); } catch (e) { bt.textContent = '⚠️'; return; } }
      if (au.paused) au.play().catch(() => {}); else au.pause();
    };
  });
  box.querySelectorAll('[data-mph]').forEach((bt) => { bt.onclick = async () => {
    if (!chatFor) return; bt.textContent = '…';
    try { const src = await mediaLire(chatFor, bt.dataset.mph, Number(bt.dataset.n)); const im = document.createElement('img'); im.src = src; im.alt = 'photo'; bt.replaceWith(im); } catch (e) { bt.textContent = '⚠️ Photo pas disponible'; }
  }; });
}
async function vocStart(redraw) {
  VOC.err = '';
  try {
    const st = await navigator.mediaDevices.getUserMedia({ audio: true });
    const type = ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm'].find((t) => MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(t)) || '';
    const mr = new MediaRecorder(st, Object.assign({ audioBitsPerSecond: 24000 }, type ? { mimeType: type } : {}));
    VOC.parts = []; VOC.annule = false; VOC.mr = mr; VOC.on = true; VOC.t0 = Date.now();
    mr.ondataavailable = (e) => { if (e.data && e.data.size) VOC.parts.push(e.data); };
    mr.onstop = async () => {
      st.getTracks().forEach((t) => t.stop()); clearInterval(VOC.tm);
      const dur = Math.min(VOC_MAX, Math.round((Date.now() - VOC.t0) / 1000)); VOC.on = false;
      if (!VOC.annule && dur >= 1 && VOC.parts.length) {
        const blob = new Blob(VOC.parts, { type: mr.mimeType || type || 'audio/webm' });
        if (blob.size > 2000000) VOC.err = 'Vocal trop lourd, réessaie plus court.';
        else { const url = await new Promise((r) => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(blob); }); await chatSendVoc(url, dur); }
      }
      redraw();
    };
    mr.start(1000);
    VOC.tm = setInterval(() => { const n = Math.floor((Date.now() - VOC.t0) / 1000); if ($('vocT')) $('vocT').textContent = 'Enregistre… ' + mmss(Math.min(n, VOC_MAX)); if (n >= VOC_MAX && VOC.mr && VOC.mr.state === 'recording') VOC.mr.stop(); }, 250);
    redraw();
  } catch (e) { VOC.on = false; VOC.err = 'Micro refusé ou pas disponible. Autorise le micro dans ton téléphone.'; redraw(); }
}
function vocStop(annule) { VOC.annule = !!annule; if (VOC.mr && VOC.mr.state === 'recording') VOC.mr.stop(); else { VOC.on = false; } }
async function chatSendVoc(aud, dur) {
  if (!chatFor) return;
  try {
    const ref = doc(collection(db, 'suivi', chatFor, 'msgs'));
    if (aud.length <= PART) await setDoc(ref, { de: 'livreur', txt: '🎤 Vocal', aud, dur, le: serverTimestamp() });
    else { // v116 : gros vocal (iPhone) → en morceaux, tout dans la même écriture
      const parts = mediaParts(aud), b = writeBatch(db), mime = (aud.match(/^data:([^;,]+)/) || [])[1] || 'audio/mp4';
      parts.forEach((d, i) => b.set(doc(db, 'suivi', chatFor, 'msgs', ref.id, 'p', String(i)), { d }));
      b.set(ref, { de: 'livreur', txt: '🎤 Vocal', dur, media: { type: 'vocal', n: parts.length, mime, taille: Math.round(aud.length * 0.75) }, le: serverTimestamp() });
      await b.commit();
    }
  }
  catch (e) { VOC.err = 'Vocal pas envoyé : ' + msg(e); }
}
function vocBind(redraw) {
  if ($('chatMic')) $('chatMic').onclick = () => vocStart(redraw);
  if ($('vocX')) $('vocX').onclick = () => vocStop(true);
  if ($('vocGo')) $('vocGo').onclick = () => vocStop(false);
}
const PHONE_RE = /\d(\D{0,2}\d){6,}/; // v80 : pas de numéro de téléphone dans le chat (7 chiffres ou plus)
async function chatSend(txt, img) {
  if (!chatFor || (!txt && !img)) return;
  if (PHONE_RE.test(String(txt || ''))) { if ($('chatErr')) $('chatErr').textContent = '⛔ Pas de numéro de téléphone dans le chat.'; return; }
  const d = { de: 'livreur', txt: String(txt || '').slice(0, 300), le: serverTimestamp() }; if (img) d.img = img;
  try { await setDoc(doc(collection(db, 'suivi', chatFor, 'msgs')), d); } catch (e) { if ($('mcErr')) $('mcErr').textContent = msg(e); }
}
function bindChat() {
  drawChat();
  document.querySelectorAll('#soiree [data-say]').forEach((b) => { b.onclick = () => chatSend(b.dataset.say); });
  if ($('chatSend')) $('chatSend').onclick = () => { const v = $('chatTxt').value.trim(); if (v) { chatSend(v); $('chatTxt').value = ''; } };
  if ($('chatTxt')) $('chatTxt').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('chatSend').click(); });
  if ($('chatPic')) $('chatPic').onchange = async (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) { try { chatSend('📷 Photo', await shrinkImg(f, true)); } catch (x) {} } };
}
function shrinkImg(file, big) {
  return new Promise((ok, ko) => {
    const img = new Image(), url = URL.createObjectURL(file);
    img.onload = () => { const k = Math.min(1, (big ? 1400 : 900) / Math.max(img.width, img.height)), c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url); let q = big ? 0.85 : 0.7, out = c.toDataURL('image/jpeg', q); while (out.length > (big ? 800000 : 350000) && q > 0.3) { q -= 0.1; out = c.toDataURL('image/jpeg', q); } ok(out); };
    img.onerror = ko; img.src = url;
  });
}
// À la livraison : on ferme la page du client et on efface les messages et photos.
async function closeSuivi(code, statut, site) {
  if (!code) return;
  try {
    if (site) { await writeBatch(db).update(doc(db, 'suivi', code), { actif: false, statut, fermeLe: serverTimestamp() }).commit(); return; } // v80 : site → messages gardés 7 jours (Wayne seulement)
    await writeBatch(db).update(doc(db, 'suivi', code), { actif: false, statut }).commit();
    const qs = await getDocs(collection(db, 'suivi', code, 'msgs'));
    for (const d of qs.docs) { if (d.data().media) { const ps = await getDocs(collection(db, 'suivi', code, 'msgs', d.id, 'p')); for (const p of ps.docs) await deleteDoc(p.ref); } } // v116 : morceaux des gros fichiers
    const b = writeBatch(db); let n = 0; qs.forEach((d) => { b.delete(d.ref); n++; }); if (n) await b.commit();
  } catch (e) { console.warn('suivi', e); }
}

// =====================================================================
// Version 9 : résumé de fin de soirée à partager (Signal, etc.)
// =====================================================================
// Soirée = de 6 h à 6 h. Par livreur : cash reçu, livraisons, reste.
// reste = cash − livraisons × salaire − frais − pourboires. Pourboire = cash reçu − à encaisser (si plus) ; un manque est seulement noté.
function soirStart() { const d = new Date(); if (d.getHours() < 6) d.setDate(d.getDate() - 1); d.setHours(6, 0, 0, 0); return d; }
const money = (n) => Math.round(n).toLocaleString('fr-CA').replace(/\u202f|\u00a0/g, ' ') + ' $';
function sumUp(list, remis) {
  const by = {};
  list.forEach((c) => {
    if (c.test) return; // v30 : les commandes test ne comptent nulle part
    const k = c.livreur || '?';
    const r = by[k] || (by[k] = { mid: k, nom: c.livreurNom || nomDe(k), n: 0, cash: 0, frais: 0, tips: 0, manque: 0, paie: 0, paieOk: true });
    const cash = Number(c.cashRecu) || 0, enc = Number(c.encaisser) || 0;
    const p = c.extraDe ? 0 : c.paie != null ? c.paie : paies[k]; // v78 : un extra fait partie de la même livraison (pas de 2e paye)
    if (!c.extraDe) r.n++; r.cash += cash; r.frais += Number(c.frais) || 0;
    if (cash > enc) r.tips += cash - enc; else if (cash < enc) r.manque += enc - cash;
    if (p == null) r.paieOk = false; else r.paie += Number(p);
  });
  remis = remis || {};
  return Object.values(by).map((r) => Object.assign(r, { remis: remis[r.mid] || 0, reste: r.cash - r.paie - r.frais - r.tips - (remis[r.mid] || 0) })).sort((a, b) => a.nom.localeCompare(b.nom, 'fr'));
}
const jourTxt = (d) => d.toLocaleDateString('fr-CA', { weekday: 'long', day: 'numeric', month: 'short' });
function teamText(rows, d) {
  let t = 'Soirée du ' + jourTxt(d) + '\n';
  const T = { cash: 0, n: 0, reste: 0 };
  rows.forEach((r) => { T.cash += r.cash; T.n += r.n; T.reste += r.reste;
    t += '\n' + r.nom + ' : cash ' + money(r.cash) + ' · ' + r.n + ' livraison' + (r.n > 1 ? 's' : '') + ' · reste ' + (r.paieOk ? money(r.reste) : '? (paie inconnue)') +
      (r.tips ? ' (pourboires ' + money(r.tips) + ')' : '') + (r.manque ? ' ⚠️ manque ' + money(r.manque) : '') + (r.dette ? ' 📒 dette ' + money(r.dette) : ''); });
  t += '\n\nTOTAL : cash ' + money(T.cash) + ' · ' + T.n + ' livraison' + (T.n > 1 ? 's' : '') + ' · reste ' + money(T.reste);
  return t;
}
function myText(r, d) {
  if (!r) return 'Soirée du ' + jourTxt(d) + '\nAucune livraison.';
  return 'Ma soirée du ' + jourTxt(d) + '\n\nTotal cash : ' + money(r.cash) + '\nLivraisons : ' + r.n + (r.paieOk ? ' (paie ' + money(r.paie) + ')' : '') +
    (r.frais ? '\nFrais : ' + money(r.frais) : '') + (r.tips ? '\nPourboires : ' + money(r.tips) : '') + (r.manque ? '\n⚠️ Manque : ' + money(r.manque) : '') + (r.dette ? '\n📒 Dette (paie plus tard) : ' + money(r.dette) : '') +
    '\nReste à remettre : ' + (r.paieOk ? money(r.reste) : '?');
}
const finState = { team: null, me: null };
async function loadFin(which) {
  const d = soirStart();
  try {
    let list = [];
    if (which === 'team') {
      const qs = await getDocs(query(collection(db, 'commandes'), where('livreeLe', '>=', d)));
      qs.forEach((x) => { const c = x.data(); if (c.statut === 'livree') list.push(c); });
      const dts = await dettesDepuis(d);
      finState.team = teamText(withDettes(sumUp(list, await remisDepuis(d)), dts), d);
    } else {
      const qs = await getDocs(query(collection(db, 'commandes'), where('livreur', '==', me.mid), where('statut', '==', 'livree')));
      qs.forEach((x) => { const c = x.data(); const t = c.livreeLe && c.livreeLe.toDate ? c.livreeLe.toDate() : null; if (t && t >= d) list.push(c); });
      finState.me = myText(withDettes(sumUp(list, await remisDepuis(d, me.mid)), await dettesDepuis(d, me.mid))[0], d);
    }
  } catch (e) { finState[which] = 'Erreur : ' + msg(e); }
  drawFin(which);
}
function drawFin(which) {
  const box = $(which === 'team' ? 'finTeam' : 'finMe'); if (!box) return;
  const t = finState[which];
  box.innerHTML = '<div class="card"><div class="label">🌙 ' + (which === 'team' ? 'Résumé de la soirée (équipe)' : 'Mon résumé de la soirée') + '</div>' +
    (t == null ? '<button class="btn ghost" data-fin="load">Voir le résumé</button>' :
      '<pre class="fin">' + esc(t) + '</pre><div class="two"><button class="btn ghost sm" data-fin="load">↻ Actualiser</button><button class="btn ok sm" data-fin="share">Partager</button></div>') + '</div>';
  box.querySelectorAll('[data-fin]').forEach((b) => { b.onclick = async () => {
    if (b.dataset.fin === 'load') { b.textContent = 'Calcul…'; return loadFin(which); }
    try { if (navigator.share) await navigator.share({ text: t }); else { await navigator.clipboard.writeText(t); b.textContent = 'Copié ✓'; } }
    catch (e) { try { await navigator.clipboard.writeText(t); b.textContent = 'Copié ✓'; } catch (x) {} }
  }; });
}
function initFin() {
  if (!me) return;
  if ($('finTeam')) $('finTeam').innerHTML = ''; // v106 : résumé de la soirée (équipe) enlevé d'En direct
  if ($('finMe')) { if (delivers()) drawFin('me'); else $('finMe').innerHTML = ''; }
}

// =====================================================================
// Version 10 : messages dispatch ↔ livreur, « À tous », copie pour le propriétaire, bouton 💰
// =====================================================================
// messages/{id} : { mid (le livreur de la conversation), de: 'dispatch' | 'livreur', par, nom, txt, img?, le, tous? }
// lus/{mid}     : { dispatch: ms, livreur: ms } (dernière lecture de chaque côté, pour le rond rouge)
// archives/{id} : copie des messages effacés par le dispatch, lue et effacée seulement par le propriétaire.
const dm = { all: [], lus: {}, mine: [], open: null, eraseAsk: false, busy: false, arch: null, archAsk: false };
const isDispatcher = () => me && (isOwner() || me.role === 'complet' || (me.role === 'limite' && !locked()));
const chatsDriver = () => me && (me.role === 'livreur' || (me.role === 'limite' && mySoiree && mySoiree.statut === 'ouverte' && !doesDisp(mySoiree)));
const isDispPerson = (s) => (team[s.mid] && team[s.mid].role === 'complet') || s.mode === 'les2';
const DQ = ['Appelle-moi', 'Prends ton temps', 'Dépêche, client attend'];
const LQ = [['👍 OK', '👍 OK'], ['Recharge', 'Besoin d’une recharge'], ['Pause 10 min', 'Pause 10 min'], ['Client répond pas', 'Client répond pas']];
function startDm() {
  if (!me) return;
  if (isOwner() || isStaff()) {
    stops.push(onSnapshot(query(collection(db, 'messages'), orderBy('le', 'desc'), limit(400)), (qs) => {
      const seen = new Set(dm.all.map((m) => m.id)), had = dm.all.length > 0 || dm.ready;
      dm.all = []; qs.forEach((d) => { if (!hidDoc(d.data())) dm.all.push(Object.assign({ id: d.id }, d.data())); }); dm.all.reverse(); drawDm();
      const nw = dm.all.filter((m) => !seen.has(m.id) && m.de === 'livreur');
      if (had && nw.length) { const m = nw[nw.length - 1]; bulle(nomDe(m.mid), m.txt, () => { dm.open = m.mid; setTab('direct'); drawDm(); const el = $('dmCard'); if (el) el.scrollIntoView({ behavior: 'smooth' }); setTimeout(() => $('dmTxt') && $('dmTxt').focus(), 400); }); }
      dm.ready = true;
    }, () => {}));
    stops.push(onSnapshot(collection(db, 'lus'), (qs) => { dm.lus = {}; qs.forEach((d) => { if (!hidId(d.id)) dm.lus[d.id] = d.data(); }); drawDm(); }, () => {}));
  }
  if (me.role === 'livreur' || me.role === 'limite') {
    let first = true;
    stops.push(onSnapshot(query(collection(db, 'messages'), where('mid', '==', me.mid)), (qs) => {
      const before = dm.mine.length; dm.mine = [];
      qs.forEach((d) => dm.mine.push(Object.assign({ id: d.id }, d.data())));
      dm.mine.sort((a, b) => tsMs(a.le) - tsMs(b.le));
      if (!first && dm.mine.length > before && dm.mine[dm.mine.length - 1].de === 'dispatch' && chatsDriver()) bip();
      if (!first && dm.mine.length > before && dm.mine[dm.mine.length - 1].de === 'dispatch' && chatsDriver()) { const m = dm.mine[dm.mine.length - 1]; bulle((m.tous ? '📣 ' : '') + dispName(m.nom || 'Dispatch'), m.txt, () => { setTab('soiree'); const el = $('dmMe'); if (el) el.scrollIntoView({ behavior: 'smooth' }); setTimeout(() => $('lmTxt') && $('lmTxt').focus(), 400); }); }
      first = false; drawMine();
    }, () => {}));
    stops.push(onSnapshot(doc(db, 'lus', me.mid), (s) => { dm.myLu = s.exists() ? s.data() : {}; drawMine(); }, () => {}));
  }
  drawDm(); drawMine(); drawCashBtn(); drawArch();
}
function bubbles(list, mine) {
  return list.map((m) => { const t = new Date(tsMs(m.le));
    const who = m.par && m.par === myMid() ? 'Toi' : dispName(m.nom || (m.de === 'livreur' ? nomDe(m.mid) : 'Dispatch'));
    return '<div class="cm ' + (m.tous ? 'call' : m.de === mine ? 'cme' : 'cthem') + '"><div style="font-size:11px;font-weight:700;opacity:.85;margin-bottom:2px">' + esc(who) + '</div>' + (m.tous ? '📣 ' : '') + esc(m.txt || '') + (m.img ? '<img src="' + esc(m.img) + '" alt="photo">' : '') +
      '<div class="ct">' + (m.tous ? 'À tous · ' : '') + t.getHours() + ':' + String(t.getMinutes()).padStart(2, '0') + '</div></div>'; }).join('');
}
async function sendMsg(mid, de, txt, img, tous) {
  txt = String(txt || '').trim().slice(0, 300); if (!txt && !img) return;
  const d = { mid, de, par: me.mid, nom: me.nom || 'Dispatch', txt: txt || '📷 Photo', le: serverTimestamp() };
  if (img) d.img = img; if (tous) d.tous = true;
  await setDoc(doc(collection(db, 'messages')), d);
  if (de === 'dispatch') notifyMsg(mid, (me.nom || 'Dispatch') + ' : ' + d.txt); else notifyDispatch('💬 ' + me.nom + ' : ' + d.txt);
}
async function notifyMsg(mid, texte) {
  try { const t = await auth.currentUser.getIdToken();
    fetch(NOTIFIER, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + t }, body: JSON.stringify({ type: 'message', mid, texte }) }).catch(() => {}); } catch (e) {}
}
const luMem = {};
function markRead(mid, side) { const k = mid + side; if (Date.now() - (luMem[k] || 0) < 3000) return; luMem[k] = Date.now(); setDoc(doc(db, 'lus', mid), { [side]: Date.now() }, { merge: true }).catch(() => {}); }
function unreadFor(mid) { const lu = (dm.lus[mid] && dm.lus[mid].dispatch) || 0; return dm.all.filter((m) => m.mid === mid && m.de === 'livreur' && tsMs(m.le) > lu).length; }
const typing = (box) => document.activeElement && document.activeElement.closest && document.activeElement.closest('#' + box) && document.activeElement.tagName === 'INPUT';

// ----- Côté dispatch (propriétaire, MOUSSE, lost quand il est autorisé comme dispatch) -----
function drawDm() {
  if (typeof fx !== 'undefined' && fx.id) renderFocus();
  const box = $('dmCard'); if (!box || !me) return;
  if (!isDispatcher()) { box.innerHTML = ''; return; }
  const ids = new Set(Object.values(soirees).filter((s) => working(s) && !isDispPerson(s)).map((s) => s.mid));
  dm.all.forEach((m) => ids.add(m.mid));
  // v29 : tous les livreurs actifs de l'équipe, en service ou pas (on peut leur écrire n'importe quand).
  Object.keys(team).forEach((id) => { const p = team[id]; if (p.actif && ['livreur', 'limite'].includes(p.role) && id !== myMid()) ids.add(id); });
  const enSvc = (id) => Object.values(soirees).some((s) => s.mid === id && working(s));
  const total = 0; // v104 : messages cachés pour l'instant → pas de badge
  const tb = document.querySelector('#tabs button[data-t="direct"]'); if (tb) tb.textContent = 'En direct' + (total ? ' 🔴' + total : '');
  if (dm.open) {
    const mid = dm.open, list = dm.all.filter((m) => m.mid === mid);
    if (unreadFor(mid)) markRead(mid, 'dispatch');
    if (typing('dmCard') && $('dmFeed')) { $('dmFeed').innerHTML = bubbles(list, 'dispatch') || '<div class="small">Pas encore de message.</div>'; $('dmFeed').scrollTop = 1e6; return; }
    box.innerHTML = '<div class="card"><div class="dmhead"><button class="linkbtn" id="dmBack" style="font-size:17px">‹ Tous les livreurs</button></div><div class="label" style="margin-top:6px">💬 ' + esc(nomDe(mid)) + '</div>' +
      '<div class="cfeed" id="dmFeed">' + (bubbles(list, 'dispatch') || '<div class="small">Pas encore de message.</div>') + '</div>' +
      '<div class="seg" style="margin:6px 0">' + DQ.map((q) => '<button data-dq="' + esc(q) + '">' + esc(q) + '</button>').join('') + '</div>' +
      '<div class="crow"><input id="dmTxt" maxlength="300" placeholder="Écrire à ' + esc(nomDe(mid)) + '…"><label class="cpic">📷<input type="file" id="dmPic" accept="image/*" class="hide"></label><button class="btn sm" id="dmSend">➤</button></div><div class="err" id="dmErr"></div><button class="fback" id="dmBack2">‹ Fermer la conversation</button></div>';
    $('dmFeed').scrollTop = 1e6;
    $('dmBack2').onclick = () => { dm.open = null; drawDm(); };
    const go = (t, img) => sendMsg(mid, 'dispatch', t, img).catch((e) => { $('dmErr').textContent = msg(e); });
    $('dmBack').onclick = () => { dm.open = null; drawDm(); };
    box.querySelectorAll('[data-dq]').forEach((b) => { b.onclick = () => { $('dmTxt').value = b.dataset.dq; $('dmTxt').focus(); }; });
    $('dmSend').onclick = () => { const v = $('dmTxt').value; $('dmTxt').value = ''; go(v); };
    $('dmTxt').onkeydown = (e) => { if (e.key === 'Enter') $('dmSend').click(); };
    $('dmPic').onchange = async (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) { try { go('', await shrinkImg(f)); } catch (x) {} } };
    return;
  }
  box.innerHTML = ''; return; // v106 : le stock est maintenant dans les lignes des livreurs
  const sv = Object.values(soirees).filter((x) => working(x) && !isDispPerson(x) && !hidId(x.mid));
  const rows = sv.map((x) => ({ mid: x.mid, nom: nomDe(x.mid), s: st(x.mid), q: queueOf(x.mid) })).sort((a2, b2) => (a2.s.L || 0) - (b2.s.L || 0));
  const mx = Math.max(10, ...rows.map((r) => r.s.L || 0));
  box.innerHTML = '<div class="card"><div class="label">📦 Stock sur les livreurs</div>' + (rows.map((r) => { const L = r.s.L || 0, XL = r.s.XL || 0, low = L < 2;
    return '<div style="margin:8px 0"><div style="display:flex;justify-content:space-between;font-size:14px"><span><b>' + esc(r.nom) + '</b> <span class="small">· ' + (r.q.length ? (r.q[0].enRouteLe ? 'en route' : r.q.length + ' cmd') : 'libre') + '</span></span><b' + (low ? ' style="color:#fb923c"' : '') + '>' + L + ' L' + (XL ? ' · ' + XL + ' XXL' : '') + '</b></div>' +
      '<div style="height:7px;background:var(--line);border-radius:9px;margin-top:4px"><div style="height:7px;width:' + Math.round(Math.min(100, L * 100 / mx)) + '%;background:' + (low ? '#f97316' : '#22c55e') + ';border-radius:9px"></div></div></div>'; }).join('') || '<div class="small">Personne en service pour l’instant.</div>') +
    (rows.some((r) => (r.s.L || 0) < 2) ? '<div class="small" style="margin-top:6px">🟠 moins de 2 L → recharge à prévoir</div>' : '') + '</div>';
}
// Effacer : copie dans archives (pour le propriétaire), puis on efface les messages.
async function eraseAll() {
  if (dm.busy) return; dm.busy = true;
  try {
    const qs = await getDocs(collection(db, 'messages'));
    const docs = []; qs.forEach((d) => docs.push(d));
    for (let i = 0; i < docs.length; i += 200) {
      const b = writeBatch(db);
      docs.slice(i, i + 200).forEach((d) => { b.set(doc(db, 'archives', d.id), Object.assign({}, d.data(), { archiveLe: serverTimestamp(), archivePar: me.mid })); b.delete(d.ref); });
      await b.commit();
    }
  } catch (e) { if ($('dmErr')) $('dmErr').textContent = msg(e); }
  dm.busy = false; dm.arch = null; drawArch();
}

// ----- Côté livreur -----
function drawMine() {
  const box = $('dmMe'); if (!box || !me) return;
  if (!chatsDriver() || true) { box.innerHTML = ''; return; } // v104 : messages livreur ↔ dispatch enlevés pour l'instant
  const lu = (dm.myLu && dm.myLu.livreur) || 0;
  const n = dm.mine.filter((m) => m.de === 'dispatch' && tsMs(m.le) > lu).length;
  if (n && curTab === 'soiree' && document.visibilityState === 'visible') markRead(me.mid, 'livreur');
  const tb = document.querySelector('#tabs button[data-t="soiree"]'); if (tb) tb.textContent = 'Ma soirée' + (n ? ' 🔴' + n : '');
  if (typing('dmMe') && $('lmFeed')) { $('lmFeed').innerHTML = bubbles(dm.mine, 'livreur') || '<div class="small">Pas encore de message.</div>'; $('lmFeed').scrollTop = 1e6; return; }
  box.innerHTML = '<div class="card"><div class="label">💬 Dispatch' + (n ? ' <span class="badge">' + n + '</span>' : '') + '</div>' +
    '<div class="cfeed" id="lmFeed">' + (bubbles(dm.mine, 'livreur') || '<div class="small">Pas encore de message. Le dispatch peut t’écrire ici.</div>') + '</div>' +
    '<div class="seg" style="margin:6px 0">' + LQ.map((q) => '<button data-lq="' + esc(q[1]) + '">' + esc(q[0]) + '</button>').join('') + '</div>' +
    '<div class="crow"><input id="lmTxt" maxlength="300" placeholder="Écrire au dispatch…"><label class="cpic">📷<input type="file" id="lmPic" accept="image/*" class="hide"></label><button class="btn sm" id="lmSend">➤</button></div><div class="err" id="lmErr"></div></div>';
  $('lmFeed').scrollTop = 1e6;
  const go = (t, img) => sendMsg(me.mid, 'livreur', t, img).catch((e) => { $('lmErr').textContent = msg(e); });
  box.querySelectorAll('[data-lq]').forEach((b) => { b.onclick = () => { $('lmTxt').value = b.dataset.lq; $('lmTxt').focus(); }; });
  $('lmSend').onclick = () => { const v = $('lmTxt').value; $('lmTxt').value = ''; go(v); };
  $('lmTxt').onkeydown = (e) => { if (e.key === 'Enter') $('lmSend').click(); };
  $('lmPic').onchange = async (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) { try { go('', await shrinkImg(f)); } catch (x) {} } };
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') drawMine(); });
document.addEventListener('click', (e) => { if (e.target.closest && e.target.closest('#tabs button[data-t="soiree"]')) setTimeout(drawMine, 0); }, true);

// ----- Copie des messages : propriétaire seulement (Équipe) -----
async function drawArch() {
  const box = $('archCard'); if (!box) return;
  if (!isOwner()) { box.innerHTML = ''; return; }
  const a = dm.arch;
  let h = '<div class="card"><div class="label">🗂 Copie des messages effacés</div>';
  if (a == null) h += '<button class="btn ghost" id="arLoad">Voir la copie</button>';
  else if (!a.length) h += '<div class="small">Aucune copie.</div><button class="linkbtn" id="arLoad">↻ Actualiser</button>';
  else {
    const by = {}; a.forEach((m) => { (by[m.mid] = by[m.mid] || []).push(m); });
    h += Object.keys(by).sort((x, y) => nomDe(x).localeCompare(nomDe(y), 'fr')).map((mid) => '<details class="q"><summary><b>' + esc(nomDe(mid)) + '</b> <span class="small">· ' + by[mid].length + ' messages</span></summary>' +
      '<div class="cfeed" style="max-height:300px">' + bubbles(by[mid].sort((x, y) => tsMs(x.le) - tsMs(y.le)), 'dispatch') + '</div></details>').join('') +
      '<div class="two" style="margin-top:8px"><button class="btn ghost sm" id="arLoad">↻ Actualiser</button><button class="btn red sm" id="arDel">' + (dm.archAsk ? 'Appuie encore pour tout effacer' : '🗑 Effacer ma copie') + '</button></div>';
  }
  box.innerHTML = h + '<div class="err" id="arErr"></div></div>';
  if ($('arLoad')) $('arLoad').onclick = async () => { try { const qs = await getDocs(collection(db, 'archives')); dm.arch = []; qs.forEach((d) => dm.arch.push(Object.assign({ ref: d.ref }, d.data()))); } catch (e) { $('arErr').textContent = msg(e); return; } drawArch(); };
  if ($('arDel')) $('arDel').onclick = async () => {
    if (!dm.archAsk) { dm.archAsk = true; return drawArch(); }
    dm.archAsk = false;
    try { for (let i = 0; i < a.length; i += 400) { const b = writeBatch(db); a.slice(i, i + 400).forEach((m) => b.delete(m.ref)); await b.commit(); } dm.arch = []; } catch (e) { $('arErr').textContent = msg(e); return; }
    drawArch();
  };
}

// ----- Bouton 💰 discret (livreur) : cash sur lui + livraisons de la soirée -----
function drawCashBtn() {
  const b = $('cashBtn'); if (!b) return;
  b.classList.toggle('hide', !((delivers() && mySoiree && working(mySoiree)) || isDispatcher()));
  b.onclick = (e) => { if (e) e.stopPropagation(); const pop = $('cashPop'); if (!pop.classList.contains('hide')) { closePop(); return; } pop.classList.remove('hide'); try { pop.style.top = Math.round(b.getBoundingClientRect().bottom + 8) + 'px'; } catch (x) {} rm.open = false; rm.form = false; drawPop(); }; // v34 : la bulle s'ouvre juste sous le bouton 💰
  if (!drawCashBtn.outside) { drawCashBtn.outside = true;
    // v28 : toucher ailleurs ferme la bulle 💰
    document.addEventListener('click', (e) => { const pop = $('cashPop'); if (!pop || pop.classList.contains('hide')) return; if (pop.contains(e.target) || e.target === $('cashBtn')) return; closePop(); }, true); }
}

// =====================================================================
// Version 11 : remettre du cash au dispatch pendant la soirée (💰 → « Donner au dispatch »)
// =====================================================================
// remises/{id} : { de, deNom, vers, versNom, montant, statut: 'attente' | 'recue' | 'refusee', le, recueLe? }
// Le dispatch confirme « Reçu ✓ » : alors c'est enlevé du cash du livreur et ajouté à celui du dispatch.
// dispos/{mid} : les dispatchs qui ont l'app ouverte ce soir (pour que le livreur choisisse à qui donner).
const myMid = () => (me && me.mid) || 'proprietaire';
const rm = { mine: [], toMe: [], dispos: {}, open: false, form: false, to: null, err: '' };
async function remisDepuis(d, mid) {
  const out = {};
  try {
    const qs = await getDocs(mid ? query(collection(db, 'remises'), where('de', '==', mid)) : query(collection(db, 'remises'), where('le', '>=', d)));
    qs.forEach((x) => { const r = x.data(); const t = r.le && r.le.toDate ? r.le.toDate() : null; if (!hidDoc(r) && r.statut === 'recue' && t && t >= d) out[r.de] = (out[r.de] || 0) + (Number(r.montant) || 0); });
  } catch (e) {}
  return out;
}
const tonight = (r) => { const t = r.le && r.le.toDate ? r.le.toDate() : null; return !t || t >= soirStart(); };
function startRemises() {
  if (!me) return;
  stops.push(onSnapshot(query(collection(db, 'remises'), where('de', '==', myMid())), (qs) => { rm.mine = []; qs.forEach((d) => rm.mine.push(Object.assign({ id: d.id }, d.data()))); rm.mine = rm.mine.filter(tonight); drawPop(); filPoke(); }, () => {}));
  { // v54 : le livreur aussi (le dispatch lui rend de l'argent → il confirme « Reçu »)
    let n0 = -1;
    stops.push(onSnapshot(query(collection(db, 'remises'), where('vers', '==', myMid())), (qs) => {
      rm.toMe = []; qs.forEach((d) => rm.toMe.push(Object.assign({ id: d.id }, d.data()))); rm.toMe = rm.toMe.filter(tonight);
      const n = rm.toMe.filter((r) => r.statut === 'attente').length; if (n0 >= 0 && n > n0) bip(); n0 = n;
      if (isOwner() || isStaff()) drawRemCard(); else drawRemDrv();
      drawPop(); filPoke();
    }, () => {}));
  }
  stops.push(onSnapshot(collection(db, 'dispos'), (qs) => { rm.dispos = {}; qs.forEach((d) => { if (!hidId(d.id)) rm.dispos[d.id] = d.data(); }); drawPop(); }, () => {}));
  syncDispo();
}
// Le dispatch s'annonce (pour apparaître dans la liste « Donner à… » des livreurs).
let dispoOn = null;
function syncDispo() {
  if (!me || !isStaff()) return; // le propriétaire ne reçoit pas de cash ici : seulement MOUSSE et lost
  const on = isDispatcher();
  if (on === dispoOn) return; dispoOn = on;
  setDoc(doc(db, 'dispos', myMid()), { nom: me.nom, role: me.role, actif: on, le: serverTimestamp() }).catch(() => {});
}
function closePop() { const pop = $('cashPop'); if (pop) pop.classList.add('hide'); rm.open = false; rm.form = false; }
const popX = '<div style="display:flex;justify-content:flex-end;margin-top:8px"><button id="popClose" aria-label="Fermer" style="width:40px;height:40px;border-radius:50%;border:1px solid #4a5363;background:#2b3240;color:#fff;font-size:18px;line-height:1;cursor:pointer">✕</button></div>';
function cashNow() {
  const remis = rm.mine.filter((r) => r.statut === 'recue').reduce((a, r) => a + r.montant, 0);
  const recu = rm.toMe.filter((r) => r.statut === 'recue').reduce((a, r) => a + r.montant, 0);
  return { remis, recu };
}
async function drawPop() {
  const pop = $('cashPop'); if (!pop || pop.classList.contains('hide')) return;
  if (pop.contains(document.activeElement) && document.activeElement.tagName === 'INPUT') return;
  // v62 : jamais de bulle vide — « … » pendant le calcul, et le message d'erreur s'il y en a une.
  if (!pop.innerHTML.trim()) pop.innerHTML = '<span class="small">💰 Calcul…</span>' + popX;
  try { await drawPop2(pop); } catch (e) { console.warn('drawPop', e); pop.innerHTML = '<div class="err">💰 Problème : ' + esc((e && (e.code || e.message)) || String(e)) + '</div><div class="small">Ferme et réessaie. Si ça revient, envoie une capture.</div>' + popX; if ($('popClose')) $('popClose').onclick = (ev) => { ev.stopPropagation(); closePop(); }; }
}
async function drawPop2(pop) {
  const livre = delivers() && mySoiree && working(mySoiree);
  let base = { cash: 0, n: 0 };
  if (livre) {
    try {
      const d = soirStart(), list = [];
      const qs = await getDocs(query(collection(db, 'commandes'), where('livreur', '==', me.mid), where('statut', '==', 'livree')));
      qs.forEach((x) => { const c = x.data(); const t = c.livreeLe && c.livreeLe.toDate ? c.livreeLe.toDate() : null; if (t && t >= d) list.push(c); });
      base = sumUp(list)[0] || base;
    } catch (e) {}
  }
  const k = cashNow(); let sur = base.cash - k.remis + k.recu, so = null;
  if (!isOwner()) { try { so = await soldeMoi(); sur = so.tot; } catch (e) {} } // v44 : le solde continue d'un jour à l'autre
  if (isOwner()) {
    pop.innerHTML = '💰 <b>' + money(k.recu) + '</b> reçus de MOUSSE ce soir' + rm.toMe.filter((r) => r.statut === 'recue').slice(-4).map((r) => '<div class="small">✓ ' + money(r.montant) + ' de ' + esc(r.deNom) + '</div>').join('') + popX;
    $('popClose').onclick = (e) => { e.stopPropagation(); closePop(); };
    return;
  }
  const att = rm.mine.filter((r) => r.statut === 'attente');
  // v54 : il peut donner tout son cash (sa paye comprise) ; s'il donne plus que ce qu'il doit, le dispatch lui doit la différence.
  const PR = so && so.pret; // v107 : prêt → sa paye est déjà dans le prêt, il donne seulement le cash
  const garde = !PR && livre && !isStaff() ? Math.max(0, (base.paie || 0) + (base.frais || 0) + (base.tips || 0)) : 0, maxCash = PR ? Math.max(0, Math.round(PR.cash)) : Math.max(0, sur + garde);
  // v135 : on ne donne jamais plus que ce qu'on a sur soi (la paye est gardée) — et ce qui attend déjà « Reçu » compte (pas de double).
  const attT = att.reduce((a, r) => a + (r.montant || 0), 0), maxDon = Math.max(0, Math.round((PR ? maxCash : sur) - attT));
  let h;
  if (PR) h = v107Pret(PR, 'popTop');
  else if (!isStaff() && sur < 0) h = '<div style="cursor:pointer" id="popTop"><div style="font-size:22px;font-weight:900;color:#c4b5fd">' + money(sur) + '</div><b style="color:#c4b5fd">💜 Le dispatch te doit ' + money(-sur) + '</b>' + (livre ? '<div class="small">' + base.n + ' livraison' + (base.n > 1 ? 's' : '') + ' ce soir</div>' : '') + '</div>';
  else if (!isStaff()) h = '<div style="cursor:pointer" id="popTop">💰 <b>' + money(sur) + '</b> à remettre' + (livre ? ' · <b>' + base.n + '</b> livraison' + (base.n > 1 ? 's' : '') + ' ce soir' : '') + (garde ? '<div class="small">💵 ' + money(maxCash) + ' cash sur toi, dont ' + money(garde) + ' ta paye</div>' : '') + '</div>';
  else h = '<div style="cursor:pointer" id="popTop">💰 <b>' + money(sur) + '</b> sur toi' + (livre ? ' · <b>' + base.n + '</b> livraison' + (base.n > 1 ? 's' : '') + ' ce soir' : '') + '</div>';
  if (so && Math.round(so.avant)) h += '<div class="small">' + money(so.avant) + ' d’avant + ' + money(so.ceSoir) + ' ce soir</div>';
  if (k.recu && isStaff()) h += '<div class="small">dont ' + money(k.recu) + ' reçus des livreurs</div>';
  // v104 : les 2 dernières journées de travail (livraisons, cash ramassé, paye + frais, donné, reste)
  if (!isOwner() && me.role !== 'complet') { try {
    const dd = await v73Calc(30000), ds = (dd.days || []).filter((x) => x.n > 0).slice(0, 2);
    const dtx = (kk) => { const s0 = new Date(kk).toLocaleDateString('fr-CA', { weekday: 'short', day: 'numeric', month: 'short' }); return kk === soirOf(Date.now()).getTime() ? s0 + ' · ce soir' : s0; };
    const li = (a2, b2, c2) => '<div style="display:flex;justify-content:space-between;font-size:13px;margin-top:2px"><span class="small">' + a2 + '</span><b style="color:' + (c2 || 'inherit') + '">' + b2 + '</b></div>';
    if (ds.length) h += '<div style="margin-top:8px;min-width:240px">' + ds.map((d) => '<div style="background:var(--bg);border-radius:12px;padding:8px 10px;margin-top:6px"><div style="display:flex;justify-content:space-between"><b>' + esc(dtx(d.k)) + '</b><span class="small">' + d.n + ' livraison' + (d.n > 1 ? 's' : '') + '</span></div>' +
      li('Cash ramassé', money(d.cash), '#60a5fa') + li(dd.pret ? 'Ta paye → ton prêt' : 'Ta paye + frais', '−' + money((d.paie || 0) + (d.frais || 0) + (d.tips || 0)), '#4ade80') +
      (d.bonT ? li('🎁 Bonus', '−' + money(d.bonT), '#fbbf24') : '') + (d.depT ? li('🧾 Dépenses', '−' + money(d.depT), '#fca5a5') : '') +
      li('Donné au dispatch', '−' + money(d.remisT || 0)) + (d.recuT ? li('Reçu du dispatch', '+' + money(d.recuT), '#c4b5fd') : '') + (dd.pret ? '' : li('Reste', money(d.reste), '#fbbf24')) + '</div>').join('') + '</div>';
  } catch (e) {} }
  dt.mine.filter((x) => x.statut === 'ouverte' && x.responsable === myMid()).forEach((x) => { h += '<div class="small">📒 Ta dette : ' + money(x.montant) + ' (' + esc(x.client) + ')</div>'; });
  att.forEach((r) => { h += '<div class="small" style="margin-top:4px">⏳ ' + money(r.montant) + ' → ' + esc(r.versNom) + ' : en attente <button class="linkbtn" data-ann="' + r.id + '">Annuler</button></div>'; });
  rm.mine.filter((r) => r.statut !== 'attente').slice(-3).forEach((r) => { h += '<div class="small">' + (r.statut === 'recue' ? '✓ ' : '✗ ') + money(r.montant) + ' → ' + esc(r.versNom) + (r.statut === 'recue' ? ' (reçu)' : ' (pas reçu)') + '</div>'; });
  if (!rm.form) h += '<button class="btn ok sm" id="popGive" style="margin-top:8px">💵 Donner du cash ' + (me.role === 'complet' ? 'à ' + OWNER : me.role === 'limite' ? 'à MOUSSE' : 'au dispatch') + '</button>';
  else {
    // MOUSSE donne seulement au propriétaire ; lost seulement à MOUSSE ; un livreur à MOUSSE d'abord, puis lost.
    const on = Object.entries(rm.dispos).filter(([id, d]) => d.actif && id !== myMid() && id !== 'proprietaire');
    const ds = me.role === 'complet' ? [['proprietaire', { nom: OWNER }]]
      : me.role === 'limite' ? on.filter(([id, d]) => d.role === 'complet')
      : on.sort((a, b) => (a[1].role === 'complet' ? 0 : 1) - (b[1].role === 'complet' ? 0 : 1));
    h += '<div style="margin-top:8px;min-width:230px"><div class="small">À qui :</div><div class="seg" style="margin:4px 0">' +
      (ds.map(([id, d]) => '<button data-to="' + id + '" class="' + (rm.to === id ? 'on' : '') + '">' + esc(d.nom) + '</button>').join('') || '<span class="small">Aucun dispatch en ligne.</span>') + '</div>' +
      '<div class="crow"><input id="popAmt" type="number" inputmode="numeric" placeholder="Montant $"><button class="btn sm" id="popSend">Donner</button></div>' +
      (!isStaff() ? '<div class="small" id="popPlus" style="color:#c4b5fd"></div>' : '') +
      '<div class="err" id="popErr">' + esc(rm.err) + '</div><button class="linkbtn" id="popX">Fermer</button></div>';
  }
  pop.innerHTML = h + popX;
  if ($('popClose')) $('popClose').onclick = (e) => { e.stopPropagation(); closePop(); };
  if ($('popGive')) $('popGive').onclick = (e) => { e.stopPropagation(); rm.form = true; rm.err = ''; drawPop(); };
  if ($('popTop')) $('popTop').onclick = () => { if (!rm.form) { rm.form = true; drawPop(); } };
  if ($('popX')) $('popX').onclick = () => { rm.form = false; drawPop(); };
  if ($('popAmt') && $('popPlus')) { const ph = () => { const m = Math.round(Number($('popAmt').value) || 0); $('popPlus').style.color = m > maxDon ? '#f87171' : '#c4b5fd'; $('popPlus').textContent = m > maxDon ? '⛔ Tu as seulement ' + money(maxDon) + ' sur toi. Tu ne peux pas donner plus.' : 'Tu peux donner jusqu’à ' + money(maxDon) + '.'; }; $('popAmt').oninput = ph; ph(); }
  pop.querySelectorAll('[data-to]').forEach((b) => { b.onclick = () => { const v = $('popAmt') && $('popAmt').value; rm.to = b.dataset.to; drawPop().then(() => { if (v && $('popAmt')) $('popAmt').value = v; }); }; });
  pop.querySelectorAll('[data-ann]').forEach((b) => { b.onclick = () => deleteDoc(doc(db, 'remises', b.dataset.ann)).catch(() => {}); });
  if ($('popSend')) $('popSend').onclick = async () => {
    const m = Math.round(Number($('popAmt').value) || 0);
    if (!rm.to || (!rm.dispos[rm.to] && rm.to !== 'proprietaire')) { rm.err = 'Choisis à qui.'; return drawPop(); }
    if (m <= 0) { rm.err = 'Écris le montant.'; return drawPop(); }
    if (m > maxDon) { rm.err = '⛔ Tu as seulement ' + money(maxDon) + ' sur toi' + (attT ? ' (en plus des ' + money(attT) + ' déjà envoyés, en attente)' : '') + '. Tu ne peux pas donner plus.'; return drawPop(); }
    if (rm.busy) return; rm.busy = true; if ($('popSend')) $('popSend').disabled = true;
    try {
      const rref = doc(collection(db, 'remises'));
      await setDoc(rref, { de: myMid(), deNom: me.nom || OWNER, vers: rm.to, versNom: rm.to === 'proprietaire' ? OWNER : rm.dispos[rm.to].nom, montant: m, statut: 'attente', le: serverTimestamp() });
      if (rm.to === 'proprietaire') notifyRemise(rref.id);
      if (rm.to !== 'proprietaire') notifyDispatch('💵 ' + me.nom + ' te donne ' + money(m) + ' cash', rm.to);
      rm.form = false; rm.err = ''; rm.busy = false; drawPop();
    } catch (e) { rm.err = msg(e); rm.busy = false; drawPop(); }
  };
}
// Côté dispatch : « Fmj te donne 500 $ » → Reçu ✓ / Pas reçu
function drawRemCard() {
  const box = $('remCard'); if (!box) return;
  const att = rm.toMe.filter((r) => r.statut === 'attente');
  box.innerHTML = att.length ? '<div class="card alert"><div class="label">💵 Cash qu’on te donne</div>' + att.map((r) =>
    '<div class="item"><b>' + esc(r.deNom) + '</b> te donne <b>' + money(r.montant) + '</b> cash<div class="two" style="margin-top:8px"><button class="btn red sm" data-rno="' + r.id + '">Pas reçu</button><button class="btn ok sm" data-ryes="' + r.id + '">Reçu ✓</button></div></div>').join('') + '</div>' : '';
  box.querySelectorAll('[data-ryes]').forEach((b) => { b.onclick = () => updRemise(b.dataset.ryes, 'recue'); });
  box.querySelectorAll('[data-rno]').forEach((b) => { b.onclick = () => updRemise(b.dataset.rno, 'refusee'); });
}
function updRemise(id, statut) { writeBatch(db).update(doc(db, 'remises', id), { statut, recueLe: serverTimestamp() }).commit().then(() => { if (statut === 'recue' && !isOwner()) notifyRemise(id); }).catch((e) => alertBar(msg(e))); }
// v59 : Wayne est averti (notification) quand on lui remet de l'argent, ou quand l'argent change de main entre eux (confirmé « Reçu »).
async function notifyRemise(rid) {
  try { const t = await auth.currentUser.getIdToken();
    fetch(NOTIFIER, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + t }, body: JSON.stringify({ type: 'remise', rid }) }).catch(() => {}); } catch (e) {}
}
// v54 : le livreur a donné plus que ce qu'il devait (sa paye comprise) → le dispatch lui doit la différence.
function drawRemDrv() {
  let box = $('remDrv');
  const att = rm.toMe.filter((r) => r.statut === 'attente');
  if (!att.length) { if (box) box.remove(); return; }
  if (!box) { box = document.createElement('div'); box.id = 'remDrv'; box.style.cssText = 'position:fixed;left:12px;right:12px;bottom:12px;z-index:60;max-width:460px;margin:0 auto'; document.body.appendChild(box); }
  box.innerHTML = '<div class="card alert" style="box-shadow:0 10px 30px rgba(0,0,0,.6)"><div class="label">💵 Le dispatch te rend de l’argent</div>' + att.map((r) =>
    '<div class="item"><b>' + esc(r.deNom) + '</b> dit qu’il t’a donné <b>' + money(r.montant) + '</b><div class="two" style="margin-top:8px"><button class="btn red sm" data-rno="' + r.id + '">Pas reçu</button><button class="btn ok sm" data-ryes="' + r.id + '">Reçu ✓</button></div></div>').join('') + '</div>';
  box.querySelectorAll('[data-ryes]').forEach((b) => { b.onclick = () => updRemise(b.dataset.ryes, 'recue'); });
  box.querySelectorAll('[data-rno]').forEach((b) => { b.onclick = () => updRemise(b.dataset.rno, 'refusee'); });
}
async function rendreA(mid, nom, m) {
  // v67 : un seul don à la fois — si un don au livreur attend sa confirmation, on n'en crée pas un autre (bogue des 6 × 120 $ de Moo, 20 nov.).
  const q = await getDocs(query(collection(db, 'remises'), where('vers', '==', mid), where('statut', '==', 'attente')));
  let dej = 0; q.forEach((d) => { if (d.data().rend === true) dej += d.data().montant || 0; });
  if (dej) throw new Error('Déjà ' + money(dej) + ' donné, on attend que ' + (nom || nomDe(mid)) + ' confirme « Reçu ».');
  await setDoc(doc(collection(db, 'remises')), { de: myMid(), deNom: me.nom || OWNER, vers: mid, versNom: nom || nomDe(mid), montant: Math.round(m), statut: 'attente', le: serverTimestamp(), rend: true });
  notifyMsg(mid, '💵 ' + (me.nom || OWNER) + ' te rend ' + money(Math.round(m)) + ' — confirme « Reçu »');
}

// =====================================================================
// Version 12 : dettes (« le client paie plus tard »), surtout pour les EMT pas reçus
// =====================================================================
// dettes/{id} : { client, montant, responsable (mid du livreur, ou du dispatch ; 'dispatch' tant que pas accepté), livreur, livreurNom, cmd, note,
//                 statut: 'demande' | 'ouverte' | 'refusee' | 'reglee', creePar, creeParNom, creeLe, ... }
// Le livreur la demande à la porte → MOUSSE ou le propriétaire accepte. Eux deux voient toutes les dettes ;
// les autres voient seulement les leurs. Rappel au livreur responsable à chaque ouverture de l'app ; revue le lundi.
const dt = { all: [], mine: [], paid: [], door: {}, disp: null, page: false, okRappel: false, lundiVu: false };
// v97 : qui a le cash d'une dette payée en cash (regleCash) — sinon le responsable. payee_att = payée par MOUSSE, attend Wayne.
const detteHolder = (x) => x.regleCash || x.responsable;
const detteCashOn = (x) => (x.statut === 'reglee' || x.statut === 'payee_att') && x.regleMode === 'cash';
const canDette = () => me && (isOwner() || me.role === 'complet');
function startDettes() {
  if (!me) return;
  if (canDette()) stops.push(onSnapshot(query(collection(db, 'dettes'), where('statut', 'in', ['demande', 'ouverte', 'attente_livreur', 'payee_att'])), (qs) => {
    const n0 = dt.all.filter((x) => x.statut === 'demande').length;
    dt.all = []; qs.forEach((d) => dt.all.push(Object.assign({ id: d.id }, d.data())));
    if (dt.all.filter((x) => x.statut === 'demande').length > n0) bip();
    drawDettes(); if (dtv.open) dtvDraw(); autoRefresh();
  }, () => {}));
  if (isOwner()) stops.push(onSnapshot(query(collection(db, 'emtMail'), where('recuLe', '>=', new Date(Date.now() - 21 * 86400000))), (qs) => { // v99 : avis Interac lus dans le Gmail (Wayne seulement)
    EM.map = {}; qs.forEach((d) => { EM.map[d.id] = d.data(); }); EM.ok = true; if (ev.open) evDraw(); if (curTab === 'histo') drawHisto();
  }, () => {}));
  if (isOwner()) stops.push(onSnapshot(doc(db, 'config', 'emtBot'), (s2) => { EM.bot = s2.exists() ? s2.data() : null; if (ev.open) evDraw(); }, () => {}));
  if (canDette()) stops.push(onSnapshot(query(collection(db, 'dettes'), where('statut', '==', 'reglee')), (qs) => { // v97 : payées (3 semaines)
    dt.paid = []; qs.forEach((d) => dt.paid.push(Object.assign({ id: d.id }, d.data()))); if (dtv.open) dtvDraw();
  }, () => {}));
  // Les miennes : celles dont je suis responsable, et celles que j'ai demandées.
  const mine = {};
  const upd = () => { dt.mine = Object.values(mine); drawDettes(); drawPop(); if (typeof renderSoiree === 'function' && delivers()) renderSoiree(); };
  stops.push(onSnapshot(query(collection(db, 'dettes'), where('responsable', '==', myMid())), (qs) => { Object.keys(mine).forEach((k) => { if (mine[k]._r) delete mine[k]; }); qs.forEach((d) => { mine[d.id] = Object.assign({ id: d.id, _r: 1 }, d.data()); }); upd(); }, () => {}));
  stops.push(onSnapshot(query(collection(db, 'dettes'), where('creePar', '==', myMid())), (qs) => { qs.forEach((d) => { mine[d.id] = Object.assign({ id: d.id }, mine[d.id], d.data()); }); upd(); }, () => {}));
  if (!canDette()) stops.push(onSnapshot(query(collection(db, 'dettes'), where('livreur', '==', myMid())), (qs) => { qs.forEach((d) => { mine[d.id] = Object.assign({ id: d.id }, mine[d.id], d.data()); }); upd(); }, () => {}));
  drawDettes();
}
const dDate = (t) => { const x = t && t.toDate ? t.toDate() : t ? new Date(t) : null; return x ? x.toLocaleDateString('fr-CA', { day: 'numeric', month: 'short' }) : ''; };
const respNom = (x) => (x.responsable === 'dispatch' ? 'le dispatch' : x.responsable === 'proprietaire' ? OWNER : nomDe(x.responsable) || x.livreurNom);
function detteSur(c) { const x = dt.mine.find((y) => y.cmd === c.id && y.statut !== 'refusee'); return x && x.montant ? x.montant : 0; }
async function dettesDepuis(d, mid) {
  const out = {};
  try {
    const qs = await getDocs(mid ? query(collection(db, 'dettes'), where('livreur', '==', mid)) : query(collection(db, 'dettes'), where('creeLe', '>=', d)));
    qs.forEach((x) => { const r = x.data(); const t = r.creeLe && r.creeLe.toDate ? r.creeLe.toDate() : null; if (r.statut !== 'refusee' && t && t >= d) out[r.livreur] = (out[r.livreur] || 0) + (Number(r.montant) || 0); });
  } catch (e) {}
  return out;
}
function withDettes(rows, dts) { rows.forEach((r) => { r.dette = dts[r.mid] || 0; r.manque = Math.max(0, r.manque - r.dette); }); return rows; }

// ----- Livreur à la porte : « 📒 Le client paie plus tard » -----
function detteDoor(c) {
  const ex = dt.mine.find((y) => y.cmd === c.id && y.statut !== 'refusee');
  if (ex) return '<div class="small" style="margin-top:8px">📒 Dette ' + (ex.montant ? money(ex.montant) + ' ' : '') + '— ' + (ex.statut === 'demande' ? 'en attente du dispatch…' : 'acceptée ✓') + ' (responsable : ' + (ex.responsable === myMid() ? 'toi' : 'le dispatch') + ')</div>';
  const f = dt.door[c.id];
  if (!f) return ''; // v97 : plus de dette demandée par le livreur (le dispatch crée les dettes)
  return '<div class="msgc" style="margin-top:8px"><div class="small">Qui est responsable ?</div><div class="seg" id="dtResp" style="margin:4px 0">' +
    [['moi', 'Moi'], ['dispatch', 'Le dispatch']].map((x) => '<button data-r="' + x[0] + '" class="' + (f.resp === x[0] ? 'on' : '') + '">' + x[1] + '</button>').join('') + '</div>' +
    (c.bloque ? '<div class="small">Montant : l’EMT pas reçu (le dispatch le connaît).</div>' : '<div class="small">Montant pas payé</div><input id="dtAmt" type="number" inputmode="numeric" value="' + esc(f.amt) + '">') +
    '<input id="dtNote" maxlength="120" placeholder="Note (ex. paie demain)" value="' + esc(f.note) + '">' +
    '<div class="two"><button class="btn ghost sm" id="dtCancel">Annuler</button><button class="btn sm" id="dtSend">Envoyer au dispatch</button></div><div class="err" id="dtErr"></div></div>';
}
function bindDetteDoor(c) {
  if (!c) return;
  if ($('dtOpen')) $('dtOpen').onclick = () => { dt.door[c.id] = { resp: 'moi', amt: c.encaisser || '', note: '' }; renderSoiree(); };
  const f = dt.door[c.id]; if (!f) return;
  document.querySelectorAll('#dtResp button').forEach((b) => { b.onclick = () => { f.resp = b.dataset.r; renderSoiree(); }; });
  if ($('dtAmt')) $('dtAmt').oninput = (e) => { f.amt = e.target.value; };
  if ($('dtNote')) $('dtNote').oninput = (e) => { f.note = e.target.value; };
  if ($('dtCancel')) $('dtCancel').onclick = () => { delete dt.door[c.id]; lv.panel = null; renderSoiree(); };
  if ($('dtSend')) $('dtSend').onclick = async () => {
    const m = c.bloque ? 0 : Math.round(Number(f.amt) || 0);
    if (!c.bloque && (m <= 0 || m > c.encaisser)) { $('dtErr').textContent = 'Montant entre 1 et ' + c.encaisser + ' $.'; return; }
    try {
      await setDoc(doc(collection(db, 'dettes')), { client: c.client || 'Client', montant: m, responsable: f.resp === 'moi' ? me.mid : 'dispatch', livreur: me.mid, livreurNom: me.nom,
        cmd: c.id, note: String(f.note || '').slice(0, 120), statut: 'demande', creePar: me.mid, creeParNom: me.nom, creeLe: serverTimestamp() });
      notifyDispatch('📒 ' + me.nom + ' : dette demandée (' + (c.client || 'client') + ')');
      delete dt.door[c.id]; lv.panel = null; renderSoiree();
    } catch (e) { $('dtErr').textContent = msg(e); }
  };
}
// ----- Dispatch (⋯ sur une commande 🔴 EMT pas reçu) : 📒 Dette → débloque la commande -----
function detteDispForm(c) {
  const f = dt.disp;
  const def = c.bloque ? Math.round((prive[c.id] && prive[c.id].interac) || 0) : (c.encaisser || 0);
  if (f.amt == null) f.amt = def;
  return '<div class="msgc"><div class="small">📒 Dette' + (c.bloque ? ' (EMT pas reçu)' : '') + ' · montant</div><input id="ddAmt" type="number" inputmode="numeric" value="' + esc(f.amt) + '"><div class="small">Qui est responsable ?</div><div class="seg" id="ddResp" style="margin:4px 0">' +
    (c.livreur ? [[c.livreur, esc(c.livreurNom || nomDe(c.livreur))]] : []).concat([[myMid(), 'Moi (dispatch)']]).map((x) => '<button data-r="' + x[0] + '" class="' + (f.resp === x[0] ? 'on' : '') + '">' + x[1] + '</button>').join('') + '</div>' +
    '<input id="ddNote" maxlength="120" placeholder="Note (ex. paie demain)" value="' + esc(f.note) + '"><div class="two"><button class="btn ghost sm" id="ddCancel">Annuler</button><button class="btn sm" id="ddGo">Créer la dette</button></div><div class="err" id="ddErr"></div></div>';
}
function bindDetteDisp() {
  const f = dt.disp; if (!f || !$('ddGo')) return;
  const c = cmds[f.id]; if (!c) return;
  document.querySelectorAll('#ddResp button').forEach((b) => { b.onclick = () => { f.resp = b.dataset.r; renderQueues(); }; });
  $('ddNote').oninput = (e) => { f.note = e.target.value; };
  $('ddAmt').oninput = (e) => { f.amt = e.target.value; };
  $('ddCancel').onclick = () => { dt.disp = null; renderQueues(); };
  $('ddGo').onclick = async () => {
    try {
      const ref = doc(collection(db, 'dettes'));
      const b = writeBatch(db);
      const m = Math.round(Number(f.amt) || 0);
      if (m <= 0) { $('ddErr').textContent = 'Écris le montant.'; return; }
      // Si le livreur est nommé responsable, il doit confirmer.
      b.set(ref, { client: c.client || 'Client', montant: m, responsable: f.resp, livreur: c.livreur || '', livreurNom: c.livreurNom || '',
        cmd: c.id, note: String(f.note || '').slice(0, 120), statut: f.resp === myMid() ? 'ouverte' : 'attente_livreur', creePar: myMid(), creeParNom: me.nom || 'Propriétaire', creeLe: serverTimestamp() });
      b.update(doc(db, 'commandes', c.id), c.bloque ? { bloque: false, paye: !(c.encaisser > 0), dette: ref.id } : { dette: ref.id });
      b.update(doc(db, 'cmdPrive', c.id), { dette: ref.id });
      await b.commit(); dt.disp = null; renderQueues();
    } catch (e) { $('ddErr').textContent = msg(e); }
  };
}
// Accepter / refuser une demande du livreur. Si la commande était bloquée (EMT pas reçu), elle se débloque.
async function detteDecide(x, ok) {
  try {
    const b = writeBatch(db);
    if (!ok) b.update(doc(db, 'dettes', x.id), { statut: 'refusee', decidePar: myMid(), decideLe: serverTimestamp() });
    else {
      const c = cmds[x.cmd], p = prive[x.cmd];
      const m = x.montant || Math.round((p && p.interac) || 0);
      b.update(doc(db, 'dettes', x.id), Object.assign({ statut: 'ouverte', montant: m, decidePar: myMid(), decideLe: serverTimestamp() }, x.responsable === 'dispatch' ? { responsable: myMid() } : {}));
      if (c && c.bloque) { b.update(doc(db, 'commandes', x.cmd), { bloque: false, paye: !(c.encaisser > 0), dette: x.id }); b.update(doc(db, 'cmdPrive', x.cmd), { dette: x.id }); }
    }
    await b.commit();
  } catch (e) { alertBar(msg(e)); }
}
async function detteRegler(x, mode) {
  try { await writeBatch(db).update(doc(db, 'dettes', x.id), { statut: 'reglee', regleMode: mode, reglePar: myMid(), regleParNom: me.nom || OWNER, regleLe: serverTimestamp() }).commit(); }
  catch (e) { alertBar(msg(e)); }
}
// Le livreur nommé responsable par le dispatch : « Je confirme » ou « Pas moi » (alors ça revient au dispatch qui l'a créée).
async function detteConfirm(x, ok) {
  if (!x) return;
  try {
    await writeBatch(db).update(doc(db, 'dettes', x.id), ok ? { statut: 'ouverte', confirmeLe: serverTimestamp() }
      : { statut: 'ouverte', responsable: x.creePar, note: ((x.note ? x.note + ' · ' : '') + (me.nom || '') + ' a dit « pas moi »').slice(0, 160), confirmeLe: serverTimestamp() }).commit();
  } catch (e) { alertBar(msg(e)); }
}
const isMonday = () => new Date().getDay() === 1;
function drawDettes() {
  // 1) Dispatch : demandes à accepter (carte jaune en haut d'En direct) + revue du lundi
  const top = $('detteCard');
  if (top) {
    let h = '';
    if (canDette()) {
      const dem = dt.all.filter((x) => x.statut === 'demande');
      if (false && dem.length) h += '<div class="card alert"><div class="label">📒 Dette demandée</div>' + dem.map((x) => '<div class="item"><b>' + esc(x.livreurNom) + '</b> : ' + esc(x.client) + ' paie plus tard' +
        (x.montant ? ' · <b>' + money(x.montant) + '</b>' : ' · EMT pas reçu (' + money((prive[x.cmd] && prive[x.cmd].interac) || 0) + ')') +
        '<div class="small">Responsable : ' + (x.responsable === 'dispatch' ? 'le dispatch (toi si tu acceptes)' : esc(x.livreurNom)) + (x.note ? ' · 📝 ' + esc(x.note) : '') + '</div>' +
        '<div class="two" style="margin-top:8px"><button class="btn red sm" data-dno="' + x.id + '">Refuser</button><button class="btn ok sm" data-dyes="' + x.id + '">' + (x.responsable === 'dispatch' ? 'Je confirme (responsable)' : 'Accepter') + '</button></div></div>').join('') + '</div>';
      const open = dt.all.filter((x) => x.statut === 'ouverte');
      let vu = ''; try { vu = localStorage.getItem('dettesLundi') || ''; } catch (e) {}
      if (false && isMonday() && open.length && vu !== new Date().toDateString()) h += '<div class="card"><div class="label">📒 Lundi : on vérifie les dettes</div><div class="small">' + open.length + ' dette' + (open.length > 1 ? 's' : '') + ' pas réglée' + (open.length > 1 ? 's' : '') + ' · ' + money(open.reduce((a, x) => a + (x.montant || 0), 0)) + '</div>' +
        '<div class="two" style="margin-top:8px"><button class="btn ghost sm" id="dlVu">Vu</button><button class="btn sm" id="dlGo">Voir les dettes</button></div></div>';
    }
    top.innerHTML = h;
    top.querySelectorAll('[data-dyes]').forEach((b) => { b.onclick = () => detteDecide(dt.all.find((x) => x.id === b.dataset.dyes), true); });
    top.querySelectorAll('[data-dno]').forEach((b) => { b.onclick = () => detteDecide(dt.all.find((x) => x.id === b.dataset.dno), false); });
    if ($('dlVu')) $('dlVu').onclick = () => { try { localStorage.setItem('dettesLundi', new Date().toDateString()); } catch (e) {} drawDettes(); };
    if ($('dlGo')) $('dlGo').onclick = () => { try { localStorage.setItem('dettesLundi', new Date().toDateString()); } catch (e) {} dt.page = true; setTab('stock'); drawDettes(); };
  }
  // 2) Rappel au livreur responsable, à chaque ouverture de l'app (bouton OK)
  const rp = $(isOwner() || isStaff() ? 'detteRappelD' : 'detteRappel');
  if (rp) {
    const conf = dt.mine.filter((x) => x.statut === 'attente_livreur' && x.responsable === myMid());
    const mineOpen = dt.mine.filter((x) => x.statut === 'ouverte' && x.responsable === myMid());
    rp.innerHTML = conf.map((x) => '<div class="card alert"><div class="label">📒 À confirmer</div>' + esc(x.creeParNom || 'Le dispatch') + ' dit que tu es responsable de <b>' + money(x.montant) + '</b> (' + esc(x.client) + ')' +
      (x.note ? '<div class="small">📝 ' + esc(x.note) + '</div>' : '') + '<div class="two" style="margin-top:8px"><button class="btn red sm" data-cno="' + x.id + '">Pas moi</button><button class="btn ok sm" data-cyes="' + x.id + '">Je confirme</button></div></div>').join('') +
      (mineOpen.length && !dt.okRappel ? '<div class="card alert"><div class="label">📒 Rappel</div>' + mineOpen.map((x) => '<div>Tu es responsable de <b>' + money(x.montant) + '</b> (' + esc(x.client) + ', depuis le ' + dDate(x.creeLe) + '). À régler.</div>').join('') +
      '<button class="btn sm" id="drOk" style="margin-top:8px">OK</button></div>' : '');
    rp.querySelectorAll('[data-cyes]').forEach((b) => { b.onclick = () => detteConfirm(dt.mine.find((x) => x.id === b.dataset.cyes), true); });
    rp.querySelectorAll('[data-cno]').forEach((b) => { b.onclick = () => detteConfirm(dt.mine.find((x) => x.id === b.dataset.cno), false); });
    if ($('drOk')) $('drOk').onclick = () => { dt.okRappel = true; drawDettes(); };
  }
  // 3) Page 📒 Dettes (petit lien en bas de Stock) : tout pour toi et MOUSSE, seulement les siennes pour les autres
  if (!me) return;
  const pg = $(isOwner() || isStaff() ? 'dettePage' : 'dettePageMe'); if (!pg) return;
  if (canDette()) { pg.innerHTML = ''; return; } // v97 : Wayne et MOUSSE passent par ☰ › 📒 Dettes
  const list = (canDette() ? dt.all : dt.mine.filter((x) => x.responsable === myMid() || x.creePar === myMid())).filter((x) => x.statut === 'ouverte' || x.statut === 'attente_livreur' || (x.statut === 'demande' && !canDette()));
  const tot = list.filter((x) => x.statut === 'ouverte').reduce((a, x) => a + (x.montant || 0), 0);
  if (!list.length && !dt.page) { pg.innerHTML = '<button class="linkbtn small" id="dpOpen" style="opacity:.6">📒 Dettes</button>'; }
  else if (!dt.page) pg.innerHTML = '<button class="linkbtn small" id="dpOpen" style="opacity:.75">📒 ' + list.length + ' dette' + (list.length > 1 ? 's' : '') + ' · ' + money(tot) + '</button>';
  else pg.innerHTML = '<div class="card"><div class="label">📒 Dettes pas réglées <button class="linkbtn" id="dpClose" style="float:right">Fermer</button></div>' +
    (list.map((x) => '<div class="item"><b>' + esc(x.client) + '</b> · ' + (x.montant ? money(x.montant) : '?') + (x.statut === 'demande' ? ' <span class="small">(en attente du dispatch)</span>' : x.statut === 'attente_livreur' ? ' <span class="small">(à confirmer par ' + esc(respNom(x)) + ')</span>' : '') +
      '<div class="small">Depuis le ' + dDate(x.creeLe) + ' · responsable : ' + esc(respNom(x)) + ' · livreur : ' + esc(x.livreurNom || '—') + ' · créée par ' + esc(x.creeParNom || '') + (x.note ? '<br>📝 ' + esc(x.note) : '') + '</div>' +
      (canDette() && x.statut === 'ouverte' ? '<div class="seg" style="margin-top:6px">' + (dt.ask === x.id ? '<button data-reg="int" data-id="' + x.id + '">Réglé par EMT ✓</button><button data-reg="cash" data-id="' + x.id + '">Réglé en cash ✓</button>' : '<button data-ask="' + x.id + '">Réglé…</button>') + '</div>' : '') + '</div>').join('') ||
      '<div class="small">Aucune dette. 👍</div>') + (list.length ? '<div class="small" style="margin-top:6px">Total : ' + money(tot) + '</div>' : '') + '</div>';
  if ($('dpOpen')) $('dpOpen').onclick = () => { dt.page = true; drawDettes(); };
  if ($('dpClose')) $('dpClose').onclick = () => { dt.page = false; dt.ask = null; drawDettes(); };
  pg.querySelectorAll('[data-ask]').forEach((b) => { b.onclick = () => { dt.ask = b.dataset.ask; drawDettes(); }; });
  pg.querySelectorAll('[data-reg]').forEach((b) => { b.onclick = () => { dt.ask = null; detteRegler(dt.all.find((x) => x.id === b.dataset.id), b.dataset.reg); }; });
}

// =====================================================================
// v97 : ☰ › 📒 Dettes (Wayne + MOUSSE) — une seule page : à payer (plus récentes en haut, « + N autres »), payées en bas (3 semaines).
// Payer : cash (qui a le cash : Wayne / MOUSSE / le livreur) ou EMT (n° de réf.). Wayne → payée tout de suite ; MOUSSE → ⏳ attend Wayne.
// =====================================================================
const dtv = { open: false, id: null, n: 8, np: 6, f: null, err: '', busy: false, cmd: {} };
// v98 : la commande liée (pas toujours dans les commandes actives) — pour le n° de réf. EMT des vieilles dettes réglées toutes seules.
function dtvCmd(id) { if (!id) return null; if (cmds[id]) return cmds[id]; if (dtv.cmd[id] === undefined) { dtv.cmd[id] = null; getDoc(doc(db, 'commandes', id)).then((s) => { dtv.cmd[id] = s.exists() ? s.data() : false; if (dtv.open) dtvDraw(); }).catch(() => { dtv.cmd[id] = false; }); } return dtv.cmd[id] || null; }
const dtvRef = (x) => x.regleRef || ((dtvCmd(x.cmd) || {}).emtRef) || '';
const DT_KEEP = 21 * 86400000;
function openDettes() { dtv.open = true; dtv.id = null; dtv.f = null; dtv.err = ''; dtv.n = 8; dtv.np = 6; dtvDraw(); }
function dtvClose() { dtv.open = false; const o = $('dtvOv'); if (o) o.remove(); }
const dtvWhen = (t) => { const d = new Date(tsMs(t)); return d.toLocaleDateString('fr-CA', { weekday: 'short', day: 'numeric', month: 'short' }) + ' · ' + d.toLocaleTimeString('fr-CA', { hour: '2-digit', minute: '2-digit' }); };
const dtvRaison = (x) => (x.note || (x.cmd && prive[x.cmd] && prive[x.cmd].interac ? 'EMT pas rentré' : '') || 'Dette');
const dtvHold = (id) => (id === 'proprietaire' ? OWNER : nomDe(id));
// v102 : 4 façons de payer une dette (cash, EMT, PAD, crypto) + « baisser le montant » (MOUSSE → approuvé par Wayne).
const dtvPaid = (x) => (x.regleMode === 'cash' ? '💵 cash · chez ' + esc(dtvHold(detteHolder(x))) : x.regleMode === 'pad' ? '🧾 terminal · ' + esc(x.regleRef || '') : x.regleMode === 'cry' ? '🟣 crypto · chez ' + esc(nomDe('mousse')) : '📲 EMT' + (dtvRef(x) ? ' · réf. ' + esc(dtvRef(x)) : ' · réf. pas notée'));
const dtvPaidS = (y) => (y.regleMode === 'cash' ? '💵 cash' : y.regleMode === 'pad' ? '🧾 PAD ' + esc(y.regleRef || '') : y.regleMode === 'cry' ? '🟣 crypto' : '📲 EMT' + (dtvRef(y) ? ' · réf. ' + esc(dtvRef(y)) : ''));
function dtvDraw() {
  if (!dtv.open) return;
  let o = $('dtvOv'); if (!o) { o = document.createElement('div'); o.id = 'dtvOv'; o.style.cssText = 'position:fixed;inset:0;z-index:80;background:var(--bg);overflow-y:auto;-webkit-overflow-scrolling:touch'; document.body.appendChild(o); }
  const head = (t) => '<div style="display:flex;align-items:center;gap:12px;padding:calc(env(safe-area-inset-top, 0px) + 22px) 14px 10px;position:sticky;top:0;background:var(--bg);z-index:2;border-bottom:1px solid var(--line)"><button class="btn ghost" style="width:auto;padding:12px 18px;font-size:16px" id="dtvX">‹ Retour</button><b style="font-size:18px">' + t + '</b></div>';
  const open = dt.all.filter((x) => x.statut === 'ouverte' || x.statut === 'payee_att').sort((a, b) => tsMs(b.creeLe) - tsMs(a.creeLe));
  const paid = dt.paid.filter((x) => Date.now() - tsMs(x.approuveLe || x.regleLe) < DT_KEEP).sort((a, b) => tsMs(b.approuveLe || b.regleLe) - tsMs(a.approuveLe || a.regleLe));
  let h;
  const x = dtv.id ? dt.all.find((y) => y.id === dtv.id) || dt.paid.find((y) => y.id === dtv.id) : null;
  if (x) {
    const row = (k, v) => '<div style="display:flex;justify-content:space-between;gap:10px;padding:9px 0;border-bottom:1px solid var(--line)"><span class="small">' + k + '</span><b style="text-align:right">' + v + '</b></div>';
    const c = dtvCmd(x.cmd), jours = Math.floor((Date.now() - tsMs(x.creeLe)) / 86400000);
    h = head('📒 Dette') + '<div style="padding:10px 14px 40px"><div class="card"><b style="font-size:20px">' + esc(x.client || 'Client') + ' · ' + money(x.montant || 0) + '</b>' +
      row('Livreur', '🛵 ' + esc(x.livreurNom || nomDe(x.livreur) || '—')) + row('Créée le', esc(dtvWhen(x.creeLe))) + row('Créée par', esc(x.creeParNom || nomDe(x.creePar) || '—')) + row('Raison', esc(dtvRaison(x))) +
      (c ? row('Commande', (c.L ? c.L + ' L ' : '') + (c.XL ? c.XL + ' XXL ' : '') + (isFinite(totNow(c)) ? '· ' + money(totNow(c)) : '')) : '') + row('Responsable', esc(respNom(x))) + (x.montantAvant != null ? row('Montant baissé', money(x.montantAvant) + ' → ' + money(x.montant || 0) + ' · ' + esc(x.baisseRaison || '') + (x.baisseParNom ? ' (' + esc(x.baisseParNom) + ')' : '') + ' · ✓ ' + OWNER) : '') + (x.statut === 'reglee' || x.statut === 'payee_att' ? '' : row('Depuis', jours + ' jour' + (jours > 1 ? 's' : '')));
    if (x.statut === 'reglee' || x.statut === 'payee_att') {
      h += row('Payée', dtvPaid(x)) + (x.regleAuto ? row('Comment', 'réglée toute seule quand l’EMT a été confirmé') : '') + row('Le', esc(dtvWhen(x.regleLe))) + row('Par', esc(x.regleParNom || (x.regleAuto ? 'automatique' : '—'))) +
        (x.statut === 'reglee' ? row('Statut', '<span style="color:var(--cash)">✓ approuvée</span>') : row('Statut', '<span style="color:#fcd34d">⏳ attend ' + OWNER + '</span>'));
      if (x.statut === 'payee_att' && isOwner()) h += '<div class="err">' + esc(dtv.err) + '</div><div class="two" style="margin-top:10px"><button class="btn ghost" style="color:var(--danger)" id="dtvNo">❌ Pas payée</button><button class="btn" style="background:var(--cash);color:#04150b" id="dtvOk"' + (dtv.busy ? ' disabled' : '') + '>✅ J’approuve</button></div>';
    } else {
      const f = dtv.f, B = x.baisse;
      if (B) h += '<div style="margin-top:12px;border:2px solid #fbbf24;border-radius:14px;padding:12px"><b style="color:#fbbf24">✏️ ' + esc(B.parNom || '') + ' demande de baisser la dette</b><div style="margin:6px 0"><b>' + money(x.montant || 0) + ' → ' + money(B.montant) + '</b></div><div class="small">Raison : ' + esc(B.raison || '') + (B.le && isFinite(tsMs(B.le)) ? ' · ' + esc(dtvWhen(B.le)) : '') + '</div>' +
        (isOwner() ? '<div class="two" style="margin-top:10px"><button class="btn ghost" style="color:var(--danger)" id="dtvBNo">❌ Refuser</button><button class="btn" style="background:var(--cash);color:#04150b" id="dtvBOk"' + (dtv.busy ? ' disabled' : '') + '>✅ Approuver</button></div>' : '<div class="small" style="margin-top:6px;color:#fcd34d">⏳ attend ' + OWNER + ' · la dette reste à ' + money(x.montant || 0) + '</div>') + '</div>';
      if (x.baisseRefus && !isOwner() && !B) h += '<div class="small" style="margin-top:10px;color:var(--danger)">❌ ' + OWNER + ' a refusé de baisser à ' + money(x.baisseRefus.montant || 0) + '.</div>';
      if (!f) h += '<div style="margin-top:12px"><b>💵 Marquer payée</b><div class="two" style="margin-top:8px"><button class="btn" style="background:var(--cash);color:#04150b" id="dtvCash">💵 Cash</button><button class="btn ghost" id="dtvEmt">📲 EMT</button></div><div class="two" style="margin-top:8px"><button class="btn ghost" id="dtvPad">🧾 PAD (terminal)</button><button class="btn ghost" id="dtvCry" style="color:#c4b5fd">🟣 Crypto</button></div>' +
        (B ? '' : '<button class="btn ghost" id="dtvLow" style="margin-top:12px">✏️ Baisser le montant</button>') + '</div>';
      else if (f.mode === 'cash') { const opts = [['proprietaire', '👤 ' + OWNER], ['mousse', '🧑‍💼 ' + nomDe('mousse')]].concat(x.livreur && x.livreur !== 'mousse' ? [[x.livreur, '🛵 ' + (x.livreurNom || nomDe(x.livreur))]] : []);
        h += '<div style="margin-top:12px"><b>💵 Payée en cash · qui a le cash dans les mains ?</b><div style="display:flex;flex-direction:column;gap:6px;margin-top:8px">' + opts.map((o2) => '<button class="btn ' + (f.who === o2[0] ? '' : 'ghost') + '" data-dtvw="' + o2[0] + '">' + esc(o2[1]) + '</button>').join('') + '</div>' +
          '<div class="small" style="margin-top:6px">' + (f.who && f.who !== 'proprietaire' ? '+' + money(x.montant || 0) + ' dans ce qu’il doit remettre (💵 Cash)' : f.who ? 'Tu l’as déjà : rien à remettre.' : '') + '</div>'; }
      else if (f.mode === 'pad') h += '<div style="margin-top:12px"><b>🧾 Payée au terminal (PAD)</b><div class="small" style="margin:4px 0">Écris PAD + chiffres (ex. PAD123).' + (isOwner() ? '' : ' ' + OWNER + ' reçoit une notification et doit approuver.') + '</div><input id="dtvRef" value="' + esc(f.ref || '') + '" placeholder="PAD123" autocapitalize="characters" autocomplete="off" spellcheck="false" style="font-family:ui-monospace,Menlo,monospace"></div>';
      else if (f.mode === 'cry') h += '<div style="margin-top:12px"><b>🟣 Payée en crypto</b><div class="small" style="margin-top:4px">' + money(x.montant || 0) + ' s’ajoute à la 🟣 crypto chez ' + esc(nomDe('mousse')) + ' (à envoyer à ' + OWNER + ').</div></div>';
      else if (f.mode === 'low') h += '<div style="margin-top:12px"><b>✏️ Baisser la dette (' + money(x.montant || 0) + ')</b><div class="small" style="margin-top:6px">Nouveau montant</div><input id="dtvLowM" type="text" inputmode="numeric" value="' + esc(f.m || '') + '" style="font-size:20px;font-weight:800"><div class="small">Pourquoi ? (obligatoire)</div><input id="dtvLowR" value="' + esc(f.r || '') + '" placeholder="ex. Il a déjà donné 50 $ au livreur">' + (isOwner() ? '' : '<div class="small" style="margin-top:4px">' + OWNER + ' reçoit une notification et doit approuver. La dette ne change pas avant.</div>') + '</div>';
      else h += '<div style="margin-top:12px"><b>📲 Payée par EMT</b>' + refInput('dtvRef', f.ref || '') + '</div>';
      if (f) h += '<div class="err">' + esc(dtv.err) + '</div><div class="two" style="margin-top:8px"><button class="btn ghost" id="dtvBk">Retour</button><button class="btn" id="dtvGo"' + (dtv.busy ? ' disabled' : '') + '>' + (isOwner() || f.mode === 'cash' || f.mode === 'int' || f.mode === 'cry' ? 'Confirmer' : 'Envoyer à ' + OWNER) + '</button></div>';
    }
    h += '</div></div>';
  } else {
    const tot = open.reduce((a, y) => a + (y.montant || 0), 0), att = open.filter((y) => y.statut === 'payee_att' || y.baisse).length;
    const line = (y, done) => { const j = Math.floor((Date.now() - tsMs(y.creeLe)) / 86400000), old = !done && j >= 7;
      return '<div data-dtv="' + y.id + '" style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:10px 0;border-bottom:1px solid var(--line);cursor:pointer"><span><b style="' + (old ? 'color:var(--danger)' : '') + '">' + (done ? '<s>' : '') + esc(y.client || 'Client') + ' · ' + money(y.montant || 0) + (done ? '</s>' : '') + '</b><br><span class="small">🛵 ' + esc(y.livreurNom || nomDe(y.livreur) || '—') + ' · ' +
        (done ? dtvPaidS(y) + ' · payée ' + esc(dtvWhen(y.regleLe)) + ' · ✓ approuvée' : esc(dtvRaison(y)) + ' · ' + esc(dtvWhen(y.creeLe)) + (old ? ' · <b style="color:var(--danger)">' + j + ' jours</b>' : '')) + '</span>' +
        (y.statut === 'payee_att' ? '<br><span style="display:inline-block;margin-top:3px;background:#f5b301;color:#111;border-radius:99px;padding:1px 8px;font-size:12px;font-weight:800">⏳ ' + (y.regleMode === 'pad' ? 'PAD ' + esc(y.regleRef || '') : 'payée') + ' · attend ' + OWNER + '</span>' : '') +
        (y.baisse ? '<br><span style="display:inline-block;margin-top:3px;background:#fbbf24;color:#111;border-radius:99px;padding:1px 8px;font-size:12px;font-weight:800">✏️ baisser à ' + money(y.baisse.montant) + ' · attend ' + OWNER + '</span>' : '') + '</span><span class="small">›</span></div>'; };
    h = head('📒 Dettes') + '<div style="padding:10px 14px 40px"><div class="card center"><div class="small">Pas encore payé</div><div style="font-size:34px;font-weight:900;color:#fcd34d">' + money(tot) + '</div><div class="small">' + open.length + ' dette' + (open.length > 1 ? 's' : '') + (att ? ' · ' + att + ' attend' + (att > 1 ? 'ent' : '') + (isOwner() ? ' ton OK' : ' ' + OWNER) : '') + '</div></div>' +
      '<div class="card"><div class="label">À payer</div>' + (open.length ? open.slice(0, dtv.n).map((y) => line(y, false)).join('') : '<div class="small">Aucune dette. 👍</div>') +
      (open.length > dtv.n ? '<button class="btn ghost" id="dtvMore" style="margin-top:10px;border-style:dashed">＋ ' + (open.length - dtv.n) + ' autre' + (open.length - dtv.n > 1 ? 's' : '') + '</button>' : '') + '</div>' +
      '<div class="card" style="opacity:.85"><div class="label">✅ Payées</div><div class="small">restent 3 semaines, puis s’effacent de la liste</div>' + (paid.length ? paid.slice(0, dtv.np).map((y) => line(y, true)).join('') : '<div class="small" style="margin-top:6px">Aucune pour l’instant.</div>') +
      (paid.length > dtv.np ? '<button class="btn ghost" id="dtvMoreP" style="margin-top:10px;border-style:dashed">＋ ' + (paid.length - dtv.np) + ' autre' + (paid.length - dtv.np > 1 ? 's' : '') + '</button>' : '') + '</div></div>';
  }
  o.innerHTML = h;
  $('dtvX').onclick = () => { if (dtv.id) { dtv.id = null; dtv.f = null; dtv.err = ''; dtvDraw(); } else dtvClose(); };
  o.querySelectorAll('[data-dtv]').forEach((b) => { b.onclick = () => { dtv.id = b.dataset.dtv; dtv.f = null; dtv.err = ''; dtvDraw(); o.scrollTop = 0; }; });
  if ($('dtvMore')) $('dtvMore').onclick = () => { dtv.n += 10; dtvDraw(); };
  if ($('dtvMoreP')) $('dtvMoreP').onclick = () => { dtv.np += 10; dtvDraw(); };
  if ($('dtvCash')) $('dtvCash').onclick = () => { dtv.f = { mode: 'cash', who: null }; dtv.err = ''; dtvDraw(); };
  if ($('dtvEmt')) $('dtvEmt').onclick = () => { dtv.f = { mode: 'int', ref: '' }; dtv.err = ''; dtvDraw(); };
  if ($('dtvPad')) $('dtvPad').onclick = () => { dtv.f = { mode: 'pad', ref: '' }; dtv.err = ''; dtvDraw(); };
  if ($('dtvCry')) $('dtvCry').onclick = () => { dtv.f = { mode: 'cry' }; dtv.err = ''; dtvDraw(); };
  if ($('dtvLow')) $('dtvLow').onclick = () => { dtv.f = { mode: 'low', m: '', r: '' }; dtv.err = ''; dtvDraw(); };
  if ($('dtvLowM')) $('dtvLowM').oninput = (e) => { dtv.f.m = e.target.value; };
  if ($('dtvLowR')) $('dtvLowR').oninput = (e) => { dtv.f.r = e.target.value; };
  if ($('dtvBOk')) $('dtvBOk').onclick = () => dtvBaisse(x, true);
  if ($('dtvBNo')) $('dtvBNo').onclick = () => dtvBaisse(x, false);
  if ($('dtvBk')) $('dtvBk').onclick = () => { dtv.f = null; dtv.err = ''; dtvDraw(); };
  o.querySelectorAll('[data-dtvw]').forEach((b) => { b.onclick = () => { dtv.f.who = b.dataset.dtvw; dtvDraw(); }; });
  if ($('dtvRef')) $('dtvRef').oninput = (e) => { dtv.f.ref = e.target.value; };
  if ($('dtvGo')) $('dtvGo').onclick = () => dtvPay(x);
  if ($('dtvOk')) $('dtvOk').onclick = () => dtvDecide(x, true);
  if ($('dtvNo')) $('dtvNo').onclick = () => dtvDecide(x, false);
}
async function dtvPay(x) {
  const f = dtv.f; if (!x || !f || dtv.busy) return;
  if (f.mode === 'low') return dtvLow(x);
  const o = { regleMode: f.mode, reglePar: myMid(), regleParNom: me.nom || OWNER, regleLe: serverTimestamp() };
  if (f.mode === 'cash') { if (!f.who) { dtv.err = 'Choisis qui a le cash.'; return dtvDraw(); } o.regleCash = f.who; }
  else if (f.mode === 'pad') { const R = normRef(($('dtvRef') && $('dtvRef').value) || f.ref || ''); if (!isPad(R) || R.length < 6) { dtv.err = 'Écris PAD suivi d’au moins 3 chiffres ou lettres (ex. PAD123).'; return dtvDraw(); } o.regleRef = R; }
  else if (f.mode === 'int') { const R = normRef(($('dtvRef') && $('dtvRef').value) || f.ref || ''); if (isPad(R)) { dtv.err = 'C’est un PAD : choisis « 🧾 PAD ».'; return dtvDraw(); } const bad = await refCheck(R); if (bad) { dtv.err = bad; return dtvDraw(); } const rx = await rxPrep('dtvRef', R); if (rx.bad) { dtv.err = rx.bad; return dtvDraw(); } o.regleRef = R; if (rx.list.length) o.regleRefs2 = rx.list; delete RX.dtvRef; }
  const att = f.mode === 'pad' && !isOwner(); // v102 : seul le PAD de MOUSSE attend Wayne
  o.statut = att ? 'payee_att' : 'reglee'; if (!att) o.approuveLe = serverTimestamp();
  dtv.busy = true; dtvDraw();
  try { const bt = writeBatch(db); bt.update(doc(db, 'dettes', x.id), o);
    if (!att && x.cmd && String(x.id).startsWith('emt-')) { // v133 : dette d'un EMT pas reçu payée → la livraison passe à ✓ reçu
      bt.update(doc(db, 'commandes', x.cmd), { nonRecu: false, dette: null, confirmePar: myMid(), confirmeNom: me.nom || OWNER, confirmeLe: serverTimestamp() });
      bt.set(doc(db, 'cmdPrive', x.cmd), { recu: true, dette: null }, { merge: true }); }
    await bt.commit(); dtv.f = null; dtv.err = ''; dtv.id = null;
    if (att) notifyMsg('proprietaire', '🧾 ' + (me.nom || 'MOUSSE') + ' dit que la dette de ' + (x.client || 'client') + ' (' + money(x.montant || 0) + ', ' + (x.livreurNom || nomDe(x.livreur) || '') + ') est payée au terminal ' + o.regleRef + ' — à approuver');
  } catch (e) { dtv.err = msg(e); }
  dtv.busy = false; dtvDraw();
}
async function dtvLow(x) {
  const f = dtv.f, m = Math.round(Number(String(f.m || '').replace(',', '.').replace(/[^0-9.]/g, '')) || 0), r = String(f.r || '').trim();
  if (!(m >= 1 && m < (x.montant || 0))) { dtv.err = 'Le nouveau montant doit être entre 1 $ et ' + money((x.montant || 0) - 1) + '.'; return dtvDraw(); }
  if (r.length < 3) { dtv.err = 'Écris pourquoi (obligatoire).'; return dtvDraw(); }
  dtv.busy = true; dtvDraw();
  try {
    if (isOwner()) await writeBatch(db).update(doc(db, 'dettes', x.id), { montant: m, montantAvant: x.montant, baisseRaison: r.slice(0, 200), baisseParNom: OWNER, baisseLe: serverTimestamp(), baisse: deleteField() }).commit();
    else { await writeBatch(db).update(doc(db, 'dettes', x.id), { baisse: { montant: m, raison: r.slice(0, 200), par: myMid(), parNom: me.nom || 'MOUSSE', le: serverTimestamp() } }).commit();
      notifyMsg('proprietaire', '✏️ ' + (me.nom || 'MOUSSE') + ' veut baisser la dette de ' + (x.client || 'client') + ' (' + (x.livreurNom || nomDe(x.livreur) || '') + ', ' + dtvWhen(x.creeLe) + ') : ' + money(x.montant || 0) + ' → ' + money(m) + ' · « ' + r.slice(0, 120) + ' »'); }
    dtv.f = null; dtv.err = '';
  } catch (e) { dtv.err = msg(e); }
  dtv.busy = false; dtvDraw();
}
async function dtvBaisse(x, ok) {
  const B = x && x.baisse; if (!B || dtv.busy || !isOwner()) return; dtv.busy = true; dtvDraw();
  try {
    if (ok) await writeBatch(db).update(doc(db, 'dettes', x.id), { montant: B.montant, montantAvant: x.montant, baisseRaison: B.raison || '', baisseParNom: B.parNom || '', baisseLe: serverTimestamp(), baisse: deleteField(), baisseRefus: deleteField() }).commit();
    else await writeBatch(db).update(doc(db, 'dettes', x.id), { baisse: deleteField(), baisseRefus: { montant: B.montant, le: serverTimestamp() } }).commit();
    if (B.par) notifyMsg(B.par, '📒 ' + OWNER + (ok ? ' a approuvé' : ' a refusé') + ' : dette de ' + (x.client || 'client') + ' ' + money(x.montant || 0) + ' → ' + money(B.montant));
    dtv.err = '';
  } catch (e) { dtv.err = msg(e); }
  dtv.busy = false; dtvDraw();
}
async function dtvDecide(x, ok) {
  if (!x || dtv.busy) return; dtv.busy = true; dtvDraw();
  try {
    if (ok) { const bt = writeBatch(db); bt.update(doc(db, 'dettes', x.id), { statut: 'reglee', approuveLe: serverTimestamp() });
      if (x.cmd && String(x.id).startsWith('emt-')) { bt.update(doc(db, 'commandes', x.cmd), { nonRecu: false, dette: null, confirmePar: myMid(), confirmeNom: me.nom || OWNER, confirmeLe: serverTimestamp() }); bt.set(doc(db, 'cmdPrive', x.cmd), { recu: true, dette: null }, { merge: true }); }
      await bt.commit(); }
    else { await writeBatch(db).update(doc(db, 'dettes', x.id), { statut: 'ouverte', regleMode: deleteField(), regleCash: deleteField(), regleRef: deleteField(), reglePar: deleteField(), regleParNom: deleteField(), regleLe: deleteField(), refusLe: serverTimestamp() }).commit();
      if (x.reglePar && x.reglePar !== 'proprietaire') notifyMsg(x.reglePar, '📒 ' + OWNER + ' dit que la dette de ' + (x.client || 'client') + ' (' + money(x.montant || 0) + ') n’est pas payée'); }
    dtv.id = null; dtv.err = '';
  } catch (e) { dtv.err = msg(e); }
  dtv.busy = false; dtvDraw();
}

// =====================================================================
// v99 : 📲 Vérif. EMT (Wayne seulement) — n° de réf. entrés dans l'app comparés aux avis Interac du Gmail (emtMail, écrits par le notifier).
// =====================================================================
const EM = { map: {}, ok: false, bot: null };
const ev = { open: false, day: null, data: null, busy: false, n: 8, nx: 6 };
const emtAtt = (c, p) => { p = p || {}; const mode = c.paieMode || p.mode || 'int', total = p.total || ((c.L || 0) * cfg.prixL + (c.XL || 0) * cfg.prixXL + dkTot(c) + (c.frais || 0));
  const pad = Number(p.padPart) || 0; // v103 : la partie PAD n'est pas un EMT
  return (mode === 'mix3' ? (p.interac || 0) : mode === 'mix' ? (p.interac != null ? p.interac : Math.max(0, total - (c.encaisser || 0))) : (c.extraDe ? (Number(c.encaisser) || total) : total)) - pad; };
// v122 : retrouve le n° de l'email même s'il a été mal tapé (mots en trop, lettre doublée) → [clé, malTapé]
function emtFind(r) {
  if (EM.map[r]) return [r, false];
  const f = refFix(r); if (EM.map[f]) return [f, true];
  const k = Object.keys(EM.map).find((k2) => k2.length >= 8 && r.length - k2.length <= 16 && r.indexOf(k2) >= 0);
  return k ? [k, true] : [null, false];
}
function emtEtat(ref, m, t) { if (isPad(ref)) return { k: 'pad' };
  // v101 : plusieurs n° de réf. (« A + B ») → les montants de l'email sont additionnés.
  const rs = String(ref || '').toUpperCase().split(/\s*\+\s*/).filter(Boolean), fs = rs.map(emtFind), mal = fs.some((f) => f[1]), xs = fs.map((f) => (f[0] ? EM.map[f[0]] : null));
  const x = xs.every(Boolean) ? (xs.length > 1 ? { montant: xs.some((y) => y.montant == null) ? null : xs.reduce((s2, y) => s2 + y.montant, 0), de: xs.map((y) => y.de).filter(Boolean).join(', '), boites: xs.map((y) => y.boite || '') } : xs[0]) : null;
  if (x) return x.montant != null && Math.abs(x.montant - m) > 0.5 ? { k: 'diff', x, mal } : { k: 'ok', x, mal };
  return Date.now() - (t || 0) < 3600000 || !EM.ok ? { k: 'att' } : { k: 'pas' }; }
// v111 : dans quel courriel l'EMT est rentré → P = pokemonkeven9, G = guillaumepokemon93 (Wayne seulement)
const evBoite = (x) => { if (!x) return ''; const L = [...new Set((x.boites || [x.boite || '']).map((b) => (/^guillaume/i.test(b) ? 'G' : 'P')))]; return ' ' + L.join('+'); };
const EV_PILL = { ok: ['✓ email', '#14532d', '#86efac'], diff: ['⚠️ email', '#78350f', '#fde68a'], pas: ['❌ pas dans l’email', '#7f1d1d', '#fecaca'], att: ['⏳ pas encore lu', '#1f2937', '#d1d5db'], pad: ['🧾 terminal', '#374151', '#e5e7eb'] };
const evPill = (e) => { const P = EV_PILL[e.k]; return '<span style="display:inline-block;border-radius:99px;padding:1px 8px;font-size:12px;font-weight:800;white-space:nowrap;background:' + P[1] + ';color:' + P[2] + '">' + P[0] + (e.k === 'ok' || e.k === 'diff' ? evBoite(e.x) : '') + (e.k === 'diff' ? ' : ' + money(e.x.montant) : '') + (e.mal ? ' · mal tapé' : '') + '</span>'; };
function emtBadge(c) { if (!isOwner() || !c.emtRef) return ''; try { const p = (hs.prv && hs.prv[c.id]) || prive[c.id], e = emtEtat(refsOf(c), emtAtt(c, p), tsMs(c.livreeLe)); return EV_PILL[e.k][0] + (e.k === 'ok' || e.k === 'diff' ? evBoite(e.x) : '') + (e.k === 'diff' ? ' : ' + money(e.x.montant) : '') + (e.mal ? ' · mal tapé' : ''); } catch (e) { return ''; } }
function openEv() { ev.open = true; ev.day = ev.day || new Date(soirStart().getTime() - (Date.now() - soirStart().getTime() < 6 * 3600000 ? 86400000 : 0)); ev.data = null; ev.n = 8; ev.nx = 6; evLoad(); }
function evClose() { ev.open = false; const o = $('evOv'); if (o) o.remove(); }
async function evLoad() {
  ev.busy = true; evDraw();
  const a = new Date(ev.day), b = new Date(a.getTime() + 86400000);
  try {
    const cs = (await rangeDocs('commandes', 'livreeLe', a, b)).filter((c) => c.statut === 'livree' && !c.test && (c.emtRef || c.padRef));
    const pv = {}; await Promise.all(cs.map((c) => getDoc(doc(db, 'cmdPrive', c.id)).then((s2) => { if (s2.exists()) pv[c.id] = s2.data(); }).catch(() => {})));
    const ds = (await rangeDocs('dettes', 'regleLe', a, b)).filter((x) => x.regleRef && (x.statut === 'reglee' || x.statut === 'payee_att'));
    const items = cs.filter((c) => c.padRef).map((c) => ({ ref: 'PAD ' + c.padRef, m: Number((pv[c.id] || {}).padPart) || 0, t: tsMs(c.livreeLe), cl: c.client || 'Client', liv: c.livreurNom || nomDe(c.livreur), par: c.creeParNom || '' })).concat(cs.filter((c) => c.emtRef).map((c) => ({ ref: refsOf(c).toUpperCase(), m: emtAtt(c, pv[c.id]), t: tsMs(c.livreeLe), cl: c.client || 'Client', liv: c.livreurNom || nomDe(c.livreur), par: c.confirmeNom || '' })))
      .concat(ds.map((x) => ({ ref: String(x.regleRef).toUpperCase(), m: x.montant || 0, t: tsMs(x.regleLe), cl: '📒 ' + (x.client || 'Client'), liv: x.livreurNom || '', par: x.regleParNom || '' })));
    const mine = new Set([].concat(...items.map((x) => x.ref.split(' + ').map((r) => emtFind(r)[0] || r))));
    const extra = Object.keys(EM.map).map((k) => Object.assign({ k }, EM.map[k])).filter((x) => { const t = tsMs(x.recuLe); return t >= a.getTime() && t < b.getTime() && !mine.has(x.k); });
    const unk = []; await Promise.all(extra.map((x) => getDoc(doc(db, 'emtRefs', x.k)).then((s2) => { if (!s2.exists()) unk.push(x); }).catch(() => unk.push(x))));
    ev.data = { items: items.sort((x, y) => y.t - x.t), unk: unk.sort((x, y) => tsMs(y.recuLe) - tsMs(x.recuLe)) };
  } catch (e) { ev.data = { err: msg(e) }; }
  ev.busy = false; evDraw();
}
function evDraw() {
  if (!ev.open) return;
  let o = $('evOv'); if (!o) { o = document.createElement('div'); o.id = 'evOv'; o.style.cssText = 'position:fixed;inset:0;z-index:80;background:var(--bg);overflow-y:auto;-webkit-overflow-scrolling:touch'; document.body.appendChild(o); }
  const a = new Date(ev.day), lab = a.toLocaleDateString('fr-CA', { weekday: 'short', day: 'numeric', month: 'short' });
  let h = '<div style="display:flex;align-items:center;gap:12px;padding:calc(env(safe-area-inset-top, 0px) + 22px) 14px 10px;position:sticky;top:0;background:var(--bg);z-index:2;border-bottom:1px solid var(--line)"><button class="btn ghost" style="width:auto;padding:12px 18px;font-size:16px" id="evX">‹ Retour</button><b style="font-size:18px">📲 Vérif. EMT</b></div><div style="padding:10px 14px 40px">';
  h += '<div class="two" style="margin-bottom:10px"><button class="btn ghost" id="evP">‹</button><button class="btn ghost" id="evN"' + (a.getTime() >= soirStart().getTime() ? ' disabled' : '') + '>›</button></div>';
  const bot = EM.bot && EM.bot.dernier ? tsMs(EM.bot.dernier) : 0;
  if (ev.busy || !ev.data) h += '<div class="card small">Chargement…</div>';
  else if (ev.data.err) h += '<div class="card small">' + esc(ev.data.err) + '</div>';
  else {
    const E = ev.data.items.map((x) => Object.assign({ e: emtEtat(x.ref, x.m, x.t) }, x)), n = (k) => E.filter((x) => x.e.k === k).length;
    h += '<div class="card center"><div class="small">Nuit du ' + esc(lab) + ' · ' + E.length + ' EMT entrés dans l’app</div><div style="display:flex;justify-content:space-around;margin-top:8px">' +
      [['ok', '✓ trouvés', '#86efac'], ['diff', '⚠️ montant', '#fde68a'], ['pas', '❌ pas trouvés', '#fca5a5']].concat(n('pad') ? [['pad', '🧾 terminal', '#e5e7eb']] : []).map((z) => '<div><b style="font-size:26px;color:' + z[2] + '">' + n(z[0]) + '</b><div class="small">' + z[1] + '</div></div>').join('') + '</div>' +
      (n('att') ? '<div class="small">' + n('att') + ' ⏳ pas encore lu' + (n('att') > 1 ? 's' : '') + '</div>' : '') +
      '<div class="small" style="margin-top:6px">' + (bot ? 'dernier EMT reçu par email : ' + new Date(bot).toLocaleString('fr-CA', { weekday: 'short', hour: '2-digit', minute: '2-digit' }) + ' · le robot lit les emails chaque minute' : '⚠️ le robot Gmail n’a encore rien envoyé') + '</div></div>';
    const row = (x) => '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:10px 0;border-bottom:1px solid var(--line)"><span><b>' + esc(x.cl) + ' · ' + money(x.m) + '</b><br><span class="small">' + (x.liv ? '🛵 ' + esc(x.liv) + ' · ' : '') + 'réf. ' + esc(x.ref) + (x.e.x && x.e.x.de ? ' · de ' + esc(x.e.x.de) : '') + (x.par ? ' · entré par ' + esc(x.par) : '') + ' · ' + new Date(x.t).toLocaleTimeString('fr-CA', { hour: '2-digit', minute: '2-digit' }) + '</span></span>' + evPill(x.e) + '</div>';
    const bad = E.filter((x) => x.e.k === 'pas' || x.e.k === 'diff'), good = E.filter((x) => x.e.k === 'ok' || x.e.k === 'att');
    h += '<div class="card"><div class="label">À regarder</div>' + (bad.length ? bad.map(row).join('') : '<div class="small">Rien à regarder ✓</div>') + '</div>';
    if (ev.data.unk.length) h += '<div class="card"><div class="label">Reçus dans l’email mais pas dans l’app</div>' + ev.data.unk.map((x) => '<div style="display:flex;justify-content:space-between;gap:8px;padding:10px 0;border-bottom:1px solid var(--line)"><span><b>' + (x.montant != null ? money(x.montant) : '?') + '</b><br><span class="small">réf. ' + esc(x.ref || x.k) + (x.de ? ' · de ' + esc(x.de) : '') + ' · ' + new Date(tsMs(x.recuLe)).toLocaleTimeString('fr-CA', { hour: '2-digit', minute: '2-digit' }) + '</span></span></div>').join('') + '</div>';
    const pads = E.filter((x) => x.e.k === 'pad'); if (pads.length) h += '<div class="card"><div class="label">🧾 Terminal (PAD) — à vérifier toi-même</div>' + pads.map(row).join('') + '</div>';
    h += '<div class="card"><div class="label">✓ Trouvés dans l’email</div>' + (good.length ? good.slice(0, ev.n).map(row).join('') : '<div class="small">Aucun.</div>') + (good.length > ev.n ? '<button class="btn ghost" id="evMore" style="margin-top:10px;border-style:dashed">＋ ' + (good.length - ev.n) + ' autres</button>' : '') + '</div>';
  }
  o.innerHTML = h + '</div>';
  $('evX').onclick = evClose;
  $('evP').onclick = () => { ev.day = new Date(new Date(ev.day).getTime() - 86400000); ev.n = 8; evLoad(); };
  if ($('evN')) $('evN').onclick = () => { ev.day = new Date(new Date(ev.day).getTime() + 86400000); ev.n = 8; evLoad(); };
  if ($('evMore')) $('evMore').onclick = () => { ev.n += 20; evDraw(); };
}

// =====================================================================
// Version 13 : dispatch en mode focus — une commande en plein écran, le reste en petites pastilles en bas
// =====================================================================
// Ordre d'urgence : 🔴 livreur sur place chez le client → 🟠 proche (≤ 3 min) → 🟢 nouvelle commande pas assignée → 🔵 en route.
const fx = { id: null, opts: null, alt: false, cl: [], clSub: null, clFor: null, ask: null, client: false };
function urgOf(c) {
  if (c.statut === 'attente') return { k: 'new', r: 2 };
  if (c.statut === 'ici') return { k: 'ici', r: 0, min: Math.max(0, Math.floor((Date.now() - tsMs(c.iciLe)) / 60000)) };
  const q = queueOf(c.livreur), i = q.findIndex((x) => x.id === c.id), plan = planOf(q);
  const eta = i >= 0 ? Math.max(0, Math.round((plan[i] - Date.now()) / 60000)) : 0;
  return i === 0 && eta <= 3 ? { k: 'proche', r: 1, eta } : { k: 'route', r: 3, eta };
}
const UI = { ici: ['s-ici', '🔴', 'Sur place'], proche: ['s-proche', '🟠', 'Proche'], new: ['s-new', '🟢', 'Nouvelle'], route: ['s-route', '🔵', 'En route'] };
function urgChip(c) { const u = urgOf(c); if (u.k === 'route') return ''; return ' <span class="st ' + UI[u.k][0] + '">' + UI[u.k][1] + ' ' + UI[u.k][2] + (u.k === 'ici' ? ' · ' + u.min + ' min' : u.k === 'proche' ? ' · ~' + u.eta + ' min' : '') + '</span>'; }
function focusList() {
  const out = [];
  Object.values(soirees).filter(working).forEach((s) => { const q0 = queueOf(s.mid)[0]; if (q0) out.push(q0); });
  Object.values(cmds).filter((c) => c.statut === 'attente').forEach((c) => out.push(c));
  return out.map((c) => Object.assign({ c }, urgOf(c))).sort((a, b) => a.r - b.r || (a.k === 'ici' ? tsMs(a.c.iciLe) - tsMs(b.c.iciLe) : 0));
}
function openFocus(id) {
  if (fx.id !== id) { fx.opts = null; fx.alt = false; fx.ask = null; fx.client = false; dt.disp = null; }
  fx.id = id; menuOpen = null; msgOpen = null;
  document.body.classList.add('focusing');
  renderFocus();
  const c = cmds[id];
  if (c && c.statut === 'attente' && !fx.opts) { fx.opts = 'calc'; renderFocus(); optionsFor(c, id).then((o) => { if (fx.id === id) { fx.opts = o; renderFocus(); } }).catch(() => { fx.opts = []; renderFocus(); }); }
}
function closeFocus() {
  fx.id = null; dt.disp = null; if (fx.clSub) { fx.clSub(); fx.clSub = null; fx.clFor = null; }
  document.body.classList.remove('focusing');
  const v = $('focusView'); if (v) v.innerHTML = '';
  if (typeof renderQueues === 'function') renderQueues();
}
// Après une action finie : la prochaine chose urgente, ou retour à la liste.
function focusNext() {
  const n = focusList().find((x) => x.c.id !== fx.id && x.r <= 2);
  if (n) openFocus(n.c.id); else closeFocus();
}
function watchClient(c) {
  const code = c && c.suivi;
  if (code === fx.clFor) return;
  if (fx.clSub) { fx.clSub(); fx.clSub = null; } fx.cl = []; fx.clFor = code;
  if (!code) return;
  fx.clSub = onSnapshot(query(collection(db, 'suivi', code, 'msgs'), orderBy('le', 'asc'), limit(60)), (qs) => { fx.cl = []; qs.forEach((d) => fx.cl.push(d.data())); renderFocus(); }, () => {});
}
const fBtn = (a, l, cls) => '<button class="btn ' + (cls || 'ghost') + '" data-fa="' + a + '">' + l + '</button>';
function renderFocus() {
  const v = $('focusView'); if (!v) return;
  if (!fx.id) { v.innerHTML = ''; return; }
  if (v.contains(document.activeElement) && document.activeElement.tagName === 'INPUT') { drawFocusDock(); return; }
  const c = cmds[fx.id];
  if (!c || !['attente', 'assignee', 'ici'].includes(c.statut)) { return focusNext(); }
  const u = urgOf(c);
  let h = '<div class="fhead"><button class="linkbtn" id="fxBack">‹ Retour</button><span class="st ' + UI[u.k][0] + '">' + UI[u.k][1] + ' ' + UI[u.k][2] + '</span></div><div class="fbody">';
  if (u.k === 'new') {
    h += '<div class="small">Nouvelle commande</div><div class="fclient">' + esc(c.client) + '</div>' + testTag(c) + '<div class="faddr">📍 ' + esc(c.adresse) + ' · ' + c.L + ' L ' + c.XL + ' XXL</div>' + '<div style="margin:6px 0">' + payTag(c) + '</div>';
    if (fx.opts === 'calc' || fx.opts == null) h += '<div class="small" style="margin:10px 0">Calcul du meilleur livreur…</div>';
    else if (!fx.opts.length) h += '<div class="small" style="margin:10px 0">Aucun livreur en service.</div>';
    else {
      const b = fx.opts[0];
      h += b.ok ? '<button class="btn ok big" data-fo="0">Assigner à ' + esc(b.nom) + ' · arrivée ~' + hm(b.arr) + '</button>' : '<div class="small">Personne n’a assez de stock.</div>';
      h += fx.alt ? fx.opts.slice(1).map((o, i) => optLine(o, false, i + 1)).join('') : (fx.opts.length > 1 ? '<button class="linkbtn" id="fxAlt">Autre livreur ▾</button>' : '');
    }
    if (c.source !== 'site') h += uberBtns({ L: c.L, XL: c.XL, int: !(c.encaisser > 0), adr: c.adresse && c.adresse !== 'Pick-up' });
    h += (md.id === c.id ? mdHtml(c) : ''); // v104 : ✏️ Modifier remplace « 💳 Changer le paiement » et « 💬 Client »
    h += (cry.id === c.id ? cryBox() : er.id === c.id ? refBox() : c.bloque ? fBtn('paid', '✓ ' + payWord(c) + ' reçu') : '') + '<div class="two">' + fBtn('mdOpen', '✏️ Modifier') + fBtn('cancel', fx.ask === 'cancel' ? 'Sûr ? Appuie encore pour supprimer' : '🗑 Supprimer la commande', 'red') + '</div>';
  } else {
    const q = queueOf(c.livreur), plan = planOf(q), nx = q[1];
    h += '<div class="small">' + (c.type === 'uber' ? '🚕' : c.type === 'pickup' ? '📍' : '🚗') + ' <b style="color:var(--text)">' + esc(c.livreurNom || nomDe(c.livreur)) + '</b> ' + (c.type === 'uber' ? 'envoie un Uber à' : c.type === 'pickup' ? 'attend au pick-up' : u.k === 'ici' ? 'est chez' : 's’en va chez') + '</div><div class="fclient">' + esc(c.client) + '</div>' + testTag(c) +
      '<div class="faddr">📍 ' + esc(c.adresse) + ' · ' + c.L + ' L ' + c.XL + ' XXL</div>' +
      (c.type ? uberInfo(c) : '<div class="fban ' + UI[u.k][0] + '">' + UI[u.k][1] + ' ' + (u.k === 'ici' ? 'Sur place depuis ' + u.min + ' min' : u.k === 'proche' ? 'Arrive dans ~' + u.eta + ' min' : 'En route · arrivée ~' + hm(plan[0])) + (c.retard ? ' · ' + lateTag(c.retard) : '') + '</div>') +
      '<div style="margin:6px 0">Paiement : ' + payTag(c) + (c.note ? '<div class="small">📝 ' + esc(c.note) + '</div>' : '') + '</div>';
    if (false && fx.cl.length) h += '<div class="fchat"><div class="small">Livreur ↔ client</div>' + fx.cl.slice(-3).map((m) => '<div><b>' + (m.de === 'client' ? esc(prenom(c.client)) : esc(c.livreurNom || '')) + ' :</b> ' + esc(m.txt || '') + (m.img ? '<img class="thumb" src="' + esc(m.img) + '" alt="photo">' : '') + '</div>').join('') + '</div>';
    // Chat avec le livreur, directement ici
    const dl = dm.all.filter((m) => m.mid === c.livreur);
    if (unreadFor(c.livreur)) markRead(c.livreur, 'dispatch');
    if (false) h += '<div class="fchat"><div class="small">💬 ' + esc(c.livreurNom || '') + '</div>' + (dl.slice(-3).map((m) => '<div><b>' + (m.de === 'livreur' ? esc(c.livreurNom || '') : 'Toi') + ' :</b> ' + esc(m.txt || '') + (m.img ? '<img class="thumb" src="' + esc(m.img) + '" alt="photo">' : '') + '</div>').join('') || '<div class="small">Pas de message.</div>') +
      '<div class="crow" style="margin-top:6px"><input id="fxTxt" maxlength="300" placeholder="Écrire à ' + esc(c.livreurNom || '') + '…"><button class="btn sm" id="fxSend">➤</button></div></div>';
    if (c.demandePaie) { const dq = c.demandePaie, neuf = dq.emt != null || dq.cry != null;
      h += '<div class="fban s-ici">💳 ' + esc(c.livreurNom || '') + ' : ' + esc(demPaieTxt(dq, c)) + '</div>' + (neuf ? payCheck(dq, c) : '') + (dq.pasRecu ? '<div class="small" style="color:#fca5a5;margin:4px 0">❌ Marqué pas reçu — ' + esc(c.livreurNom || 'le livreur') + ' attend (il ne donne pas)</div>' : '');
      if (cry.id === c.id) h += cryBox();
      else if (er.id === c.id) h += refBox();
      else if (!neuf) h += fBtn('dpOk', dq.mode === 'cash' ? '✓ OK, il encaisse en cash' : dq.mode === 'cry' ? '✓ J’ai reçu la crypto' : '✓ J’ai reçu l’EMT', 'ok') + fBtn('dpNo0', 'Refuser (on garde comme avant)');
      else h += fBtn('dpOk', '✅ Reçu', 'ok') + '<div class="two">' + fBtn('dpNo', '❌ Pas reçu') + (canDette() ? fBtn('dpDette', '📒 Dette') : '') + '</div>' + (dpd.id === c.id ? dpdForm(c) : ''); }
    h += confLine(c) + (c.paieModLe ? '<div class="small">✏️ paiement changé par ' + esc(dispName(c.paieModNom || '')) + '</div>' : '');
    // v104 : « 💳 Changer le paiement » enlevé (✏️ Modifier le fait)
    h += (c.bloque && !c.demandePaie ? (cry.id === c.id ? cryBox() : er.id === c.id ? refBox() : fBtn('paid', '✓ ' + payWord(c) + ' reçu', 'ok')) : '') +
      (md.id === c.id ? mdHtml(c) : '') + fBtn('mdOpen', '✏️ Modifier') + // v103/v104 : plus de 💬 Client ni 📒 Dette
      (fx.client ? msgBox(c, plan[0]) : '') + (dt.disp && dt.disp.id === c.id ? detteDispForm(c) : '') +
      '<div class="two">' + fBtn('unassign', fx.ask === 'unassign' ? 'Confirmer : retirer' : 'Retirer') + fBtn('cancel', fx.ask === 'cancel' ? 'Sûr ? Appuie encore pour supprimer' : '🗑 Supprimer la commande', 'red') + '</div>' +
      (nx ? '<div class="small" style="margin-top:12px">Ensuite pour ' + esc(c.livreurNom || '') + ' : ' + esc(nx.client) + ' · ~' + hm(plan[1]) + '</div>' : '');
  }
  if (u.k === 'new' && fx.client) h += msgBox(c, Date.now() + 20 * 60000);
  h += '<div class="err" id="fxErr"></div></div><div id="focusDock" class="fdock"></div>';
  v.innerHTML = h;
  drawFocusDock();
  $('fxBack').onclick = closeFocus;
  if ($('fxAlt')) $('fxAlt').onclick = () => { fx.alt = true; renderFocus(); };
  v.querySelectorAll('[data-fo]').forEach((el) => { el.onclick = () => focusAssign(c, fx.opts[+el.dataset.fo]); });
  v.querySelectorAll('[data-ub]').forEach((el) => { el.onclick = () => focusAssign(c, uberOpt(el.dataset.ub)); });
  v.querySelectorAll('[data-o]').forEach((el) => { el.onclick = () => focusAssign(c, fx.opts[+el.dataset.o]); });
  v.querySelectorAll('[data-fa]').forEach((el) => { el.onclick = () => focusAct(c, el.dataset.fa); });
  if ($('dpdTxt')) $('dpdTxt').oninput = (e) => { dpd.txt = e.target.value; dpd.err = ''; if ($('dpdV')) $('dpdV').innerHTML = dpd.txt.trim() ? (raisonOk(dpd.txt) ? '<span style="color:#86efac">✓ Raison acceptée</span>' : '<span style="color:#fca5a5">⛔ Raison pas acceptée. Utilise un des mots ci-dessous.</span>') : ''; };
  bindLp();
  v.querySelectorAll('[data-ck]').forEach((el) => { el.onclick = () => { cry.coin = el.dataset.ck; cry.err = ''; renderFocus(); }; });
  if ($('cryA')) $('cryA').oninput = (e) => { cry.autre = e.target.value; };
  v.querySelectorAll('[data-copy]').forEach((el) => { el.onclick = () => { try { navigator.clipboard.writeText(el.dataset.copy).catch(() => {}); } catch (e) {} el.textContent = 'Copié ✓'; }; });
  if ($('fxSend')) { const go = () => { const t = $('fxTxt').value.trim(); if (!t) return; $('fxTxt').value = ''; sendMsg(c.livreur, 'dispatch', t).catch((e) => { $('fxErr').textContent = msg(e); }); }; $('fxSend').onclick = go; $('fxTxt').onkeydown = (e) => { if (e.key === 'Enter') go(); }; }
  bindDetteDisp();
}
function drawFocusDock() {
  const d = $('focusDock'); if (!d) return;
  const rest = focusList().filter((x) => x.c.id !== fx.id);
  d.innerHTML = '<div class="small" style="margin:0 4px 6px">En attente (' + rest.length + ')</div><div class="fchips">' + (rest.map((x) =>
    '<span class="fchip ' + UI[x.k][0] + '" data-fk="' + x.c.id + '">' + UI[x.k][1] + ' <b>' + esc(x.k === 'new' ? x.c.client : (x.c.livreurNom || nomDe(x.c.livreur)) + ' · ' + x.c.client) + '</b>' + (x.k === 'ici' ? ' ' + x.min + 'm' : '') + '</span>').join('') || '<span class="small">Rien d’autre. 👍</span>') + '</div><button class="fback" id="fxBack2">‹ Retour à la liste</button>';
  d.querySelectorAll('[data-fk]').forEach((el) => { el.onclick = () => openFocus(el.dataset.fk); });
  if ($('fxBack2')) $('fxBack2').onclick = closeFocus;
}
async function focusAssign(c, opt) {
  if (!opt || !opt.ok) return;
  try {
    const b = writeBatch(db);
    b.update(doc(db, 'commandes', c.id), await assignFields(opt, c));
    if (c.suivi) b.update(doc(db, 'suivi', c.suivi), { statut: 'assignee', eta: opt.type ? null : Math.round(opt.arr), luid: uidOf(opt.mid) });
    await nextFix(b, opt, c);
    await b.commit(); notifyOrder(c.id); focusNext();
  } catch (e) { if ($('fxErr')) $('fxErr').textContent = msg(e); }
}

// v68 : avant de confirmer, le dispatch voit le prix, ce qui est payé et le pourboire (s'il y en a).
function payCheck(dq, c) {
  const prix = totNow(c, c.L || 0, c.XL || 0), deja = dejaOf(c), paye = deja + (dq.cashDonne || dq.cash || 0) + (dq.emt || 0) + (dq.cry || 0), tip = Math.max(0, (dq.cashDonne || 0) - (dq.cash || 0));
  const sub = 'Prix ' + money(prix) + (deja ? ' · déjà reçu ' + money(deja) : '') + ' · payé en tout ' + money(paye);
  if (tip) return '<div style="background:#422006;border:1px solid #a16207;color:#fde68a;border-radius:10px;padding:8px 10px;margin:6px 0;font-weight:700">⚠️ ' + money(tip) + ' de pourboire pour ' + esc(c.livreurNom || 'le livreur') + '<div class="small" style="color:#fcd34d;font-weight:400">' + sub + '</div></div>';
  return '<div class="small" style="color:#86efac;margin:6px 0">' + sub + ' ✓ pas de pourboire</div>';
}
// Demande de paiement du livreur (« le client paie autrement ») : texte pour le dispatch, et confirmation.
function demPaieTxt(dp, c) {
  if (dp.emt != null || dp.cry != null) { // v52 : écrit par le livreur à la porte
    const a = []; if (dp.cashDonne || dp.cash) a.push((dp.cashDonne || dp.cash) + ' $ cash ✓'); if (dp.emt) a.push(dp.emt + ' $ EMT à confirmer'); if (dp.cry) a.push(dp.cry + ' $ crypto à confirmer');
    return a.join(' · ');
  }
  const tot = (prive[c.id] && prive[c.id].total) || 0;
  if (dp.mode === 'cash') return 'Tout en cash' + (tot ? ' (' + tot + ' $)' : '');
  if (dp.mode === 'int') return 'Tout en EMT' + (tot ? ' · ' + tot + ' $ à confirmer' : '');
  if (dp.mode === 'cry') return 'Tout en crypto' + (tot ? ' · ' + tot + ' $ à confirmer' : '');
  return dp.cash + ' $ cash + ' + (tot ? Math.max(0, tot - dp.cash) + ' $ ' : 'le reste en ') + 'EMT à confirmer';
}
async function paieOk(c, ok) {
  const dp = c.demandePaie; if (!dp) return;
  const b = writeBatch(db);
  if (!ok) { b.update(doc(db, 'commandes', c.id), { demandePaie: null }); await b.commit(); notifyMsg(c.livreur, 'Paiement refusé pour ' + c.client + ' : on garde comme avant'); return; }
  const tot = (prive[c.id] && prive[c.id].total) || ((c.L || 0) * cfg.prixL + (c.XL || 0) * cfg.prixXL + dkTot(c) + (c.frais || 0));
  const cash = dp.mode === 'cash' ? tot : (dp.mode === 'mix' || dp.mode === 'mixc') ? Math.min(tot, dp.cash) : 0;
  const coin = (dp.mode === 'cry' || dp.mode === 'mixc') ? (cry.ok || '') : ''; cry.ok = null;
  const R = emtIn(dp.mode) ? (er.ok || '') : '', R2 = emtIn(dp.mode) ? (er.rx || []) : []; er.ok = null; er.rx = null; delete RX.erTxt;
  if (emtIn(dp.mode) && !R) throw new Error('Numéro de référence de l’EMT manquant.');
  b.update(doc(db, 'commandes', c.id), Object.assign({ demandePaie: null, bloque: false, encaisser: cash, paye: cash === 0, paieMode: dp.mode, confirmePar: myMid(), confirmeNom: me.nom || OWNER, confirmeLe: serverTimestamp() }, coin ? { crypto: coin } : {}, R ? Object.assign({ emtRef: R }, rxObj(R2)) : {}));
  if (R) { refSet(b, R, c); rxSet(b, R2, c); }
  b.set(doc(db, 'cmdPrive', c.id), Object.assign({ mode: dp.mode, cash, interac: tot - cash, recu: true }, coin ? { crypto: coin } : {}), { merge: true });
  await b.commit();
  notifyMsg(c.livreur, dp.emt != null || dp.cry != null ? '✅ ' + (dp.cry ? 'Crypto' : 'EMT') + ' de ' + c.client + ' reçu — tu peux donner' : '✓ Paiement confirmé pour ' + c.client + (cash ? ' : encaisse ' + cash + ' $ cash' : ' : déjà payé'));
}
// v52 : 📒 Dette au lieu de « reçu » — le livreur voit exactement comme si c'était reçu. Raison obligatoire (mots acceptés seulement).
const DETTE_RAISONS = ['EMT envoyé mais pas rentré', 'Crédit'];
const dpd = { id: null, txt: '', err: '' };
function raisonOk(t) { const n = String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''); return /credit/.test(n) || (/(emt|imt|interac|virement)/.test(n) && /(envoy|rentr|pas recu|arrive)/.test(n)); }
function dpdForm(c) {
  const dp = c.demandePaie, m = (Number(dp.emt) || 0) + (Number(dp.cry) || 0);
  return '<div class="msgc" style="margin-top:8px;border:1px solid #b45309"><b style="color:#fdba74">📒 Dette de ' + money(m) + ' — raison obligatoire</b><input id="dpdTxt" maxlength="80" placeholder="Raison" value="' + esc(dpd.txt) + '">' +
    '<div class="small" id="dpdV">' + (dpd.txt.trim() ? (raisonOk(dpd.txt) ? '<span style="color:#86efac">✓ Raison acceptée</span>' : '<span style="color:#fca5a5">⛔ Raison pas acceptée. Utilise un des mots ci-dessous.</span>') : '') + '</div>' +
    '<div style="display:flex;flex-wrap:wrap;gap:6px;margin:6px 0">' + DETTE_RAISONS.map((r, k) => '<button class="btn ghost sm" style="width:auto;display:inline-block;padding:6px 10px" data-fa="dpk' + k + '">' + esc(r) + '</button>').join('') + '</div>' +
    '<div class="err">' + esc(dpd.err) + '</div><div class="two">' + fBtn('dpdX', 'Annuler') + fBtn('dpdGo', 'Confirmer la dette', 'ok') + '</div></div>';
}
async function paieDette(c, raison) {
  const dp = c.demandePaie; if (!dp) return;
  const tot = (prive[c.id] && prive[c.id].total) || ((c.L || 0) * cfg.prixL + (c.XL || 0) * cfg.prixXL + dkTot(c) + (c.frais || 0));
  const cash = (dp.mode === 'mix' || dp.mode === 'mixc') ? Math.min(tot, dp.cash) : 0, m = Math.max(0, tot - cash);
  const ref = doc(collection(db, 'dettes')), b = writeBatch(db);
  b.set(ref, { client: c.client || 'Client', montant: m, responsable: myMid(), livreur: c.livreur || '', livreurNom: c.livreurNom || '', cmd: c.id, note: String(raison).slice(0, 80),
    statut: 'ouverte', creePar: myMid(), creeParNom: me.nom || OWNER, creeLe: serverTimestamp() });
  b.update(doc(db, 'commandes', c.id), { demandePaie: null, bloque: false, encaisser: cash, paye: !(cash > 0), paieMode: dp.mode, dette: ref.id });
  b.set(doc(db, 'cmdPrive', c.id), { mode: dp.mode, cash, interac: tot - cash, recu: false, dette: ref.id }, { merge: true });
  await b.commit();
  notifyMsg(c.livreur, '✅ ' + (dp.cry ? 'Crypto' : 'EMT') + ' de ' + c.client + ' reçu — tu peux donner');
}
async function focusAct(c, a) {
  if (a === 'chpay' || a === 'lpX' || a === 'lpGo') return lpAct(c, a);
  if (a === 'cryX') { cry.id = null; return renderFocus(); }
  if (a === 'erX') { er.id = null; er.err = ''; return renderFocus(); }
  if (a === 'erGo') { const R = normRef(($('erTxt') && $('erTxt').value) || er.txt); er.txt = R; const bad = await refCheck(R); if (bad) { er.err = bad; return renderFocus(); }
    const rx = await rxPrep('erTxt', R); if (rx.bad) { er.err = rx.bad; return renderFocus(); } er.rx = rx.list; // v127
    er.ok = R; er.err = ''; const kind = er.kind; try { if (kind === 'dpOk') await paieOk(c, true); else await qAct('paid', c.id); } catch (e) { er.ok = null; er.err = msg(e); return renderFocus(); } er.id = null; return renderFocus(); }
  if (a === 'dpOk' && c.demandePaie && emtIn(c.demandePaie.mode) && !er.ok) { er.id = c.id; er.kind = 'dpOk'; er.txt = ''; er.err = ''; delete RX.erTxt; return renderFocus(); }
  if (a === 'cryGo') { const k = coinOf(cry.coin, cry.autre); if (!k) { cry.err = 'Choisis la crypto (BTC, ETH…).'; return renderFocus(); }
    cry.ok = k; const kind = cry.kind; try { if (kind === 'dpOk') await paieOk(c, true); else await qAct('paid', c.id); } catch (e) { cry.ok = null; if ($('fxErr')) $('fxErr').textContent = msg(e); } cry.id = null; return renderFocus(); }
  if (a === 'dpNo' && c.demandePaie) { try { await writeBatch(db).update(doc(db, 'commandes', c.id), { demandePaie: Object.assign({}, c.demandePaie, { pasRecu: Date.now() }) }).commit(); } catch (e) { if ($('fxErr')) $('fxErr').textContent = msg(e); } return renderFocus(); }
  if (a === 'dpNo0') a = 'dpNo';
  if (a === 'dpDette') { dpd.id = dpd.id === c.id ? null : c.id; dpd.txt = ''; dpd.err = ''; return renderFocus(); }
  if (a === 'dpdX') { dpd.id = null; return renderFocus(); }
  if (a.startsWith('dpk')) { dpd.txt = DETTE_RAISONS[Number(a.slice(3))] || ''; dpd.err = ''; return renderFocus(); }
  if (a === 'dpdGo') { const t = ($('dpdTxt') ? $('dpdTxt').value : dpd.txt).trim(); dpd.txt = t;
    if (!raisonOk(t)) { dpd.err = 'Raison pas acceptée : ' + DETTE_RAISONS.join(' ou ') + '.'; return renderFocus(); }
    try { await paieDette(c, t); dpd.id = null; } catch (e) { dpd.err = msg(e); } return renderFocus(); }
  if (a === 'dpOk' && c.demandePaie && (c.demandePaie.mode === 'cry' || c.demandePaie.mode === 'mixc') && !cry.ok) { cry.id = c.id; cry.kind = 'dpOk'; cry.coin = null; cry.autre = ''; cry.err = ''; return renderFocus(); }
  if (a === 'dpOk' || a === 'dpNo') { try { await paieOk(c, a === 'dpOk'); } catch (e) { if ($('fxErr')) $('fxErr').textContent = msg(e); } return renderFocus(); }
  if (a === 'msg') { fx.client = !fx.client; return renderFocus(); }
  if (a.startsWith('md')) return mdAct(c, a); // v103
  if (a === 'dette') { dt.disp = dt.disp ? null : { id: c.id, resp: c.livreur || myMid(), note: '' }; return renderFocus(); }
  if ((a === 'cancel' || a === 'unassign') && fx.ask !== a) { fx.ask = a; return renderFocus(); }
  fx.ask = null;
  await qAct(a, c.id);
  if (a === 'cancel' || a === 'unassign') focusNext(); else renderFocus();
}
setInterval(() => { if (fx.id) renderFocus(); }, 30000);

// =====================================================================
// Version 14 : fin de soirée — « Terminer ma soirée » : je garde mon stock, ou je le rends à MOUSSE (il confirme)
// =====================================================================
// retours/{id} : { de, deNom, vers, versNom, L, XL, statut: 'attente' | 'recue' | 'refusee', soiree, le }
// Ce qui n'est pas rendu reste sur le livreur pour la prochaine fois (il le voit au check-in).
const ret = { toMe: [], mine: [], f: null, busy: false };
function startRetours() {
  if (!me) return;
  if (me.role === 'complet') stops.push(onSnapshot(query(collection(db, 'retours'), where('vers', '==', myMid())), (qs) => {
    const n0 = ret.toMe.filter((x) => x.statut === 'attente').length;
    ret.toMe = []; qs.forEach((d) => ret.toMe.push(Object.assign({ id: d.id }, d.data())));
    if (ret.toMe.filter((x) => x.statut === 'attente').length > n0) bip();
    drawRetCard();
  }, () => {}));
  if (delivers()) stops.push(onSnapshot(query(collection(db, 'retours'), where('de', '==', myMid())), (qs) => {
    ret.mine = []; qs.forEach((d) => ret.mine.push(Object.assign({ id: d.id }, d.data()))); drawRetMine();
  }, () => {}));
}
// MOUSSE (dispatch complet) : à qui on rend le stock.
function mousseDispo() { const e = Object.entries(rm.dispos).find(([id, d]) => d.role === 'complet' && id !== myMid()); return e ? { id: e[0], nom: e[1].nom } : null; }
function finCard(s) {
  const mine = st(me.mid), f = ret.f;
  if (!f) return '<button class="btn ghost" id="finOpen" style="margin-top:4px">🌙 Terminer ma soirée</button>';
  const to = me.role === 'complet' ? null : mousseDispo();
  let h = '<div class="card"><div class="label">🌙 Terminer ma soirée</div><div>Il te reste <b>' + esc(qty(mine)) + '</b>.</div>';
  if (f.solde != null && Math.round(f.solde)) h += f.solde < 0 // v54 : ce que le dispatch lui doit (ou ce qu'il doit encore)
    ? '<div style="margin:10px 0;background:#2e1065;border-radius:12px;padding:12px;text-align:center"><div class="small" style="color:#ddd6fe">Argent</div><div style="font-size:21px;font-weight:900;color:#fff">💵 Le dispatch te doit ' + money(-f.solde) + '</div></div>'
    : '<div style="margin:10px 0;background:#1f2633;border-radius:12px;padding:12px;text-align:center"><div class="small">Argent</div><div style="font-size:21px;font-weight:900">💰 Tu dois encore remettre ' + money(f.solde) + '</div></div>';
  if (to) {
    h += '<div class="seg" id="finMode" style="margin:8px 0">' + [['garde', 'Je garde tout'], ['rends', 'Je rends à ' + esc(to.nom)]].map((x) => '<button data-m="' + x[0] + '" class="' + (f.mode === x[0] ? 'on' : '') + '">' + x[1] + '</button>').join('') + '</div>';
    if (f.mode === 'rends') h += ['L', 'XL'].map((k) => '<div class="step"><span>' + k + '</span><button data-fk="' + k + '" data-d="-1">−</button><div class="v">' + f[k] + '</div><button data-fk="' + k + '" data-d="1">+</button></div>').join('') +
      (dkN(st(me.mid)) > 0 ? dkBox(DK.map((k) => dkRowS(k, f[k] || 0, 'data-fdk', st(me.mid)[k] || 0)).join('')) : '') + // v110 : drinks rendus en fin de soirée
      '<div class="small">' + esc(to.nom) + ' devra confirmer « Reçu ✓ ». Ce que tu ne rends pas, tu le gardes pour la prochaine fois.</div>';
    else h += '<div class="small">Tu le gardes pour la prochaine fois. Tu le verras au prochain check-in.</div>';
  } else h += '<div class="small" style="margin-top:6px">' + (me.role === 'complet' ? 'Ton stock reste à toi.' : 'MOUSSE n’est pas en ligne : tu gardes ton stock pour la prochaine fois.') + '</div>';
  h += '<div class="err" id="finErr"></div><div class="two"><button class="btn ghost" id="finCancel">Annuler</button><button class="btn ok" id="finGo">Terminer</button></div></div>';
  return h;
}
function bindFinCard(s) {
  if ($('finOpen')) $('finOpen').onclick = () => { const m = st(me.mid); ret.f = Object.assign({ mode: 'garde', L: m.L || 0, XL: m.XL || 0, solde: null }, dkPick(m)); renderSoiree(); if (!isStaff()) soldeMoi().then((so) => { if (ret.f) { ret.f.solde = so.pret ? so.pret.cash : so.tot; renderSoiree(); } }).catch(() => {}); };
  const f = ret.f; if (!f) return;
  document.querySelectorAll('#finMode button').forEach((b) => { b.onclick = () => { f.mode = b.dataset.m; renderSoiree(); }; });
  document.querySelectorAll('[data-fk]').forEach((b) => { b.onclick = () => { const k = b.dataset.fk, m = st(me.mid); f[k] = Math.max(0, Math.min(m[k] || 0, f[k] + Number(b.dataset.d))); renderSoiree(); }; });
  document.querySelectorAll('[data-fdk]').forEach((b) => { b.onclick = () => { const [k, d] = b.dataset.fdk.split('|'), m = st(me.mid); f[k] = Math.max(0, Math.min(m[k] || 0, (f[k] || 0) + Number(d))); renderSoiree(); }; });
  if ($('finCancel')) $('finCancel').onclick = () => { ret.f = null; renderSoiree(); };
  if ($('finGo')) $('finGo').onclick = async () => {
    if (myCmds.length) { $('finErr').textContent = 'Tu as encore des commandes.'; return; }
    const to = me.role === 'complet' ? null : mousseDispo();
    ret.busy = true; $('finGo').disabled = true;
    try {
      const b = writeBatch(db);
      const fr = Object.assign({ L: f.L, XL: f.XL }, dkPick(f)); // v110
      if (to && f.mode === 'rends' && (f.L || f.XL || dkN(fr))) b.set(doc(collection(db, 'retours')), Object.assign({ de: me.mid, deNom: me.nom, vers: to.id, versNom: to.nom, L: f.L, XL: f.XL, statut: 'attente', soiree: s.id, le: serverTimestamp() }, dkPick(f)));
      b.update(doc(db, 'soirees', s.id), { statut: 'terminee', finLe: serverTimestamp() });
      await b.commit();
      if (to && f.mode === 'rends' && (f.L || f.XL || dkN(fr))) notifyDispatch('📦 ' + me.nom + ' te rend ' + qty(fr), to.id);
      ret.f = null; ret.busy = false; finState.me = null; renderSoiree(); initFin(); loadFin('me');
    } catch (e) { ret.busy = false; if ($('finErr')) $('finErr').textContent = msg(e); if ($('finGo')) $('finGo').disabled = false; }
  };
}
// Livreur : état de son retour (en attente / reçu)
function drawRetMine() {
  const box = $('retMine'); if (!box) return;
  const r = ret.mine.filter((x) => { const t = x.le && x.le.toDate ? x.le.toDate() : null; return !t || t >= soirStart(); }).slice(-1)[0];
  box.innerHTML = r ? '<div class="small" style="text-align:center;margin:6px 0">📦 ' + qty(r) + ' rendus à ' + esc(r.versNom) + ' — ' + (r.statut === 'attente' ? 'en attente de confirmation…' : r.statut === 'recue' ? 'reçu ✓' : 'pas reçu ✗ (tu les as encore)') + '</div>' : '';
}
// MOUSSE : « Fmj te rend 2 L · 2 XL » → Reçu ✓ / Pas reçu
function drawRetCard() {
  const box = $('retCard'); if (!box) return;
  const att = ret.toMe.filter((x) => x.statut === 'attente');
  box.innerHTML = att.length ? '<div class="card alert"><div class="label">📦 Stock qu’on te rend</div>' + att.map((r) => '<div class="item"><b>' + esc(r.deNom) + '</b> te rend <b>' + qty(r) + '</b> (fin de soirée)' +
    '<div class="two" style="margin-top:8px"><button class="btn red sm" data-rtno="' + r.id + '">Pas reçu</button><button class="btn ok sm" data-rtyes="' + r.id + '">Reçu ✓</button></div></div>').join('') + '</div>' : '';
  box.querySelectorAll('[data-rtyes]').forEach((b) => { b.onclick = () => retDecide(att.find((x) => x.id === b.dataset.rtyes), true); });
  box.querySelectorAll('[data-rtno]').forEach((b) => { b.onclick = () => retDecide(att.find((x) => x.id === b.dataset.rtno), false); });
}
async function retDecide(r, ok) {
  if (!r) return;
  try {
    const b = writeBatch(db);
    b.update(doc(db, 'retours', r.id), { statut: ok ? 'recue' : 'refusee', decideLe: serverTimestamp() });
    if (ok) {
      const d = st(r.de);
      const L = Math.min(r.L, d.L || 0), XL = Math.min(r.XL, d.XL || 0), D = {};
      DK.forEach((k) => { const v = Math.min(r[k] || 0, d[k] || 0); if (v > 0) D[k] = v; }); // v110 : drinks
      b.set(doc(db, 'stocks', r.de), Object.assign({ L: increment(-L), XL: increment(-XL) }, dkInc(D, -1)), { merge: true });
      b.set(doc(db, 'stocks', myMid()), Object.assign({ L: increment(L), XL: increment(XL) }, dkInc(D, 1)), { merge: true });
      b.set(doc(collection(db, 'mouvements')), Object.assign({ de: r.de, vers: myMid(), L, XL, type: 'retour', par: myMid(), le: serverTimestamp() }, D));
    }
    await b.commit();
  } catch (e) { alertBar(msg(e)); }
}

// =====================================================================
// Version 15 : historique des soirées (propriétaire et MOUSSE) — une soirée (6 h à 6 h) ou une semaine, partager, CSV
// =====================================================================
const hs = { day: null, week: false, text: null, rows: [], extra: '', busy: false };
function dayStart(d) { const x = new Date(d); x.setHours(6, 0, 0, 0); return x; }
// v126 : MOUSSE (dispatch complet) — une soirée à la fois, 14 jours en arrière au plus, pas de total après 7 jours. Wayne : inchangé.
const hsLim = () => !!me && !isOwner() && me.role === 'complet';
const hsMin = () => dayStart(new Date(soirStart().getTime() - 14 * 86400000));
const hsVieux = (a) => hsLim() && soirStart().getTime() - a.getTime() > 7 * 86400000;
function histoRange() {
  if (!hs.day) { const y = soirStart(); hs.day = new Date(y.getTime() - 86400000); }
  if (hsLim()) { hs.week = false; const mn = hsMin(); if (dayStart(hs.day) < mn) hs.day = new Date(mn.getTime() + 3600000); } // v126
  if (!hs.week) return [dayStart(hs.day), new Date(dayStart(hs.day).getTime() + 86400000)];
  const m = dayStart(hs.day); const k = (m.getDay() + 6) % 7; m.setDate(m.getDate() - k); // lundi
  return [m, new Date(m.getTime() + 7 * 86400000)];
}
async function rangeDocs(col, field, a, b) {
  const out = [];
  try { const qs = await getDocs(query(collection(db, col), where(field, '>=', a), where(field, '<', b))); qs.forEach((d) => { if (!hidDoc(d.data())) out.push(Object.assign({ id: d.id }, d.data())); }); } catch (e) { console.warn(col, e); }
  return out;
}
async function loadHisto() {
  const [a, b] = histoRange();
  hs.busy = true; drawHisto();
  const H12 = 12 * 3600000, bW = new Date(b.getTime() + 30 * 3600000); // v75 : on va chercher plus large, puis on garde le jour de la soirée du livreur
  const [cmdsW, remsW, dts, rets] = await Promise.all([
    rangeDocs('commandes', 'livreeLe', new Date(a.getTime() - H12), bW), rangeDocs('remises', 'le', new Date(a.getTime() - H12), bW),
    canDette() ? rangeDocs('dettes', 'creeLe', a, b) : Promise.resolve([]), rangeDocs('retours', 'le', a, b)]);
  const depsW = await rangeDocs('depenses', 'le', new Date(a.getTime() - H12), bW); // v92
  await soirLoad(cmdsW);
  const inR = (k) => k >= a.getTime() && k < b.getTime(), byP = {};
  cmdsW.forEach((c) => { if (c.statut === 'livree' && c.livreur) (byP[c.livreur] = byP[c.livreur] || []).push(c); });
  const cmdsH = cmdsW.filter((c) => inR(cmdDay(c)) && (tsMs(c.livreeLe) >= a.getTime() || c.soiree));
  const rems = remsW.filter((r) => inR(remDayOf(tsMs(r.le), byP[remWho(r)])));
  hs.rems = rems.filter((r) => r.statut === 'recue' || r.statut === 'attente');
  const livrees = cmdsH.filter((c) => c.statut === 'livree');
  const remis = {}; rems.forEach((r) => { if (r.statut === 'recue' && !remDispW(r)) remis[r.de] = (remis[r.de] || 0) + (r.montant || 0); }); // v85
  depsW.forEach((x) => { if (['ok', 'attente'].includes(x.statut) && inR(remDayOf(tsMs(x.le), byP[x.mid]))) remis[x.mid] = (remis[x.mid] || 0) + v92Val(x); }); // v92 : dépenses enlevées
  const dtt = {}; dts.forEach((x) => { if (x.statut !== 'refusee') dtt[x.livreur] = (dtt[x.livreur] || 0) + (x.montant || 0); });
  const rows = withDettes(sumUp(livrees, remis), dtt);
  let t = teamText(rows, a);
  if (hs.week) t = t.replace(/^Soirée du [^\n]*/, 'Semaine du ' + jourTxt(a) + ' au ' + jourTxt(new Date(b.getTime() - 86400000)));
  let x = '';
  const dOk = dts.filter((d) => d.statut !== 'refusee');
  if (dOk.length) x += '\n\n📒 Dettes : ' + dOk.map((d) => d.client + ' ' + money(d.montant || 0) + ' (resp. ' + respNom(d) + (d.statut === 'reglee' ? ', réglée' : '') + ')').join(' · ');
  const rOk = rets.filter((r) => r.statut === 'recue');
  if (rOk.length) x += '\n\n📦 Stock rendu : ' + rOk.map((r) => r.deNom + ' → ' + r.versNom + ' ' + r.L + ' L · ' + r.XL + ' XXL').join(' · ');
  const cash = rems.filter((r) => r.statut === 'recue');
  if (cash.length) x += '\n\n💵 Cash remis : ' + cash.map((r) => r.deNom + ' → ' + r.versNom + ' ' + money(r.montant)).join(' · ');
  hs.text = livrees.length || x ? t + x : (hs.week ? 'Semaine du ' + jourTxt(a) : 'Soirée du ' + jourTxt(a)) + '\nAucune livraison.';
  hs.rows = livrees.filter((c) => !c.test).sort((p, q) => tsMs(p.livreeLe) - tsMs(q.livreeLe));
  hs.all = cmdsH.filter((c) => c.statut === 'livree' || c.annuleTest || c.test || c.statut === 'ajout' || (c.statut === 'refusee' && c.ajoutPar)).sort((p, q) => tsMs(p.livreeLe) - tsMs(q.livreeLe));
  hs.sum = rows; hs.extra = x;
  hs.prv = {}; // v36 : montants (EMT / crypto) de chaque livraison, pour toi, MOUSSE et lost
  await Promise.all(hs.all.filter((c) => !c.test && !c.annuleTest && c.statut !== 'refusee').map((c) => getDoc(doc(db, 'cmdPrive', c.id)).then((d) => { if (d.exists()) hs.prv[c.id] = d.data(); }).catch(() => {})));
  hs.busy = false; drawHisto();
}
function histoCsv() {
  const head = ['date', 'heure', 'livreur', 'client', 'L', 'XL', 'a_encaisser', 'cash_recu', 'frais', 'paie', 'dette'];
  const q = (v) => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
  const lines = hs.rows.map((c) => { const d = new Date(tsMs(c.livreeLe)); return [d.toLocaleDateString('fr-CA'), hm(d.getTime()), c.livreurNom || c.livreur, c.client, c.L, c.XL, c.encaisser, c.cashRecu, c.frais || 0, c.paie == null ? '' : c.paie, c.dette ? 'oui' : ''].map(q).join(','); });
  const blob = new Blob(['﻿' + head.join(',') + '\n' + lines.join('\n')], { type: 'text/csv;charset=utf-8' });
  const [a] = histoRange(); const link = document.createElement('a');
  link.href = URL.createObjectURL(blob); link.download = 'gotham-' + (hs.week ? 'semaine-' : '') + a.toISOString().slice(0, 10) + '.csv'; link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 5000);
}
function drawHisto() {
  const box = $('histo'); if (!box || !me) return;
  if (!(isOwner() || isStaff())) { box.innerHTML = ''; return; }
  const [a, b] = histoRange();
  const label = hs.week ? 'Semaine du ' + jourTxt(a) : jourTxt(a);
  hsCss();
  if (hs.text == null && !hs.busy) setTimeout(() => { if (hs.text == null && !hs.busy) loadHisto(); }, 0); // v55 : plus de bouton « Voir »
  const lab2 = hs.week ? jourTxt(a) + ' → ' + jourTxt(new Date(b.getTime() - 86400000)) : jourTxt(a);
  const nrN = isDispatcher() ? nr.list.length : 0;
  box.innerHTML = '<div class="card" style="padding:10px 12px"><div class="hsBar"><button class="hsArr" id="hPrev"' + (hsLim() && a <= hsMin() ? ' disabled' : '') + '>‹</button>' +
    '<label class="hsDate">' + esc(lab2) + ' <span class="small">📅</span><input type="date" id="hDate" value="' + a.toISOString().slice(0, 10) + '"' + (hsLim() ? ' min="' + hsMin().toISOString().slice(0, 10) + '"' : '') + '></label>' +
    '<button class="hsArr" id="hNext"' + (b > new Date() ? ' disabled' : '') + '>›</button>' +
    (hsLim() ? '' : '<div class="hsTog">' + [['jour', 'Soirée'], ['sem', 'Semaine']].map((x) => '<button data-hm="' + x[0] + '" class="' + ((x[0] === 'sem') === hs.week ? 'on' : '') + '">' + x[1] + '</button>').join('') + '</div>') + '</div>' + // v126
    '<div class="hsChips">' + [['tout', 'Tout'], ['cash', '🔵 Cash'], ['emt', '🟡 EMT']].map((x) => '<button data-hf="' + x[0] + '" class="' + ((hs.f || 'tout') === x[0] ? 'on' : '') + '"' + (x[0] === 'ver' && nrN ? ' style="border-color:#ef4444"' : '') + '>' + x[1] + (x[0] === 'ver' && nrN ? ' <span class="hsDot">' + nrN + '</span>' : '') + '</button>').join('') + '</div>' +
    (false && nrN && hs.f !== 'ver' ? '<div class="hsPop" data-hf="ver">🔴 ' + nrN + ' paiement' + (nrN > 1 ? 's' : '') + ' à vérifier — touche ici</div>' : '') +
    (hs.busy ? '<div class="small" style="margin-top:6px">Chargement…</div>' : '') + '</div>' + (hs.f === 'ver' ? nrHtml() : '') +
    (!hs.busy && hs.text != null ? histoPeople() + (hsVieux(a) ? addHtml() : histoTotals() + addHtml() + '<div class="two"><button class="btn ghost sm" id="hCsv">⬇️ CSV (Sheet)</button><button class="btn ok sm" id="hShare">Partager</button></div>' +
      '<div class="small" style="margin-top:6px">Le CSV s’ouvre dans Google Sheets (Fichier → Importer) ou Excel.</div>') : '') /* v126 : pas de total ni d’export après 7 jours pour MOUSSE */;
  const move = (n) => { const d = new Date(dayStart(hs.day)); d.setDate(d.getDate() + n * (hs.week ? 7 : 1)); hs.day = d; hs.text = null; loadHisto(); };
  box.querySelectorAll('[data-hm]').forEach((x) => { x.onclick = () => { hs.week = x.dataset.hm === 'sem'; hs.text = null; loadHisto(); }; });
  $('hPrev').onclick = () => move(-1); $('hNext').onclick = () => move(1);
  $('hDate').onchange = (e) => { if (!e.target.value) return; const [y, m, d] = e.target.value.split('-').map(Number); hs.day = new Date(y, m - 1, d, 12); hs.text = null; loadHisto(); };
  box.querySelectorAll('[data-hf]').forEach((x) => { x.onclick = () => { hs.f = x.dataset.hf; hx.det = null; drawHisto(); }; });
  if ($('hCsv')) $('hCsv').onclick = histoCsv;
  bindHistoPeople(); bindAdd();
  if ($('hTot')) $('hTot').onclick = () => { hs.totOpen = !hs.totOpen; drawHisto(); };
  if ($('hShare')) $('hShare').onclick = async () => { try { if (navigator.share) await navigator.share({ text: hs.text }); else { await navigator.clipboard.writeText(hs.text); $('hShare').textContent = 'Copié ✓'; } } catch (e) {} };
}

// =====================================================================
// Version 16 : petit chiffre rouge sur l'icône de l'app (écran d'accueil)
// =====================================================================
// Livreur : ses commandes à faire + messages du dispatch pas lus + dette à confirmer.
// Dispatch (propriétaire, MOUSSE, lost autorisé) : check-ins, commandes pas assignées, messages pas lus, cash / stock à confirmer, dettes demandées.
let badgeLast = -1;
function badgeCount() {
  if (!me) return 0;
  let n = 0;
  if (chatsDriver() || (delivers() && mySoiree && working(mySoiree))) {
    n += myCmds.length;
    const lu = (dm.myLu && dm.myLu.livreur) || 0;
    if (chatsDriver()) n += dm.mine.filter((m) => m.de === 'dispatch' && tsMs(m.le) > lu).length;
    n += dt.mine.filter((x) => x.statut === 'attente_livreur' && x.responsable === myMid()).length;
  }
  if (isDispatcher()) {
    n += Object.values(soirees).filter((s) => s.statut === 'demande' && canAuthorize(s)).length;
    n += Object.values(cmds).filter((c) => c.statut === 'attente').length;
    const ids = new Set(dm.all.map((m) => m.mid)); ids.forEach((id) => { n += unreadFor(id); });
    n += rm.toMe.filter((r) => r.statut === 'attente').length + ret.toMe.filter((r) => r.statut === 'attente').length;
    if (canDette()) n += dt.all.filter((x) => x.statut === 'demande').length;
  }
  return n;
}
function updBadge() {
  if (!('setAppBadge' in navigator)) return;
  const n = me ? badgeCount() : 0;
  if (n === badgeLast) return; badgeLast = n;
  try { (n > 0 ? navigator.setAppBadge(n) : navigator.clearAppBadge()).catch(() => {}); } catch (e) {}
}
setInterval(updBadge, 4000);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    // L'app est ouverte : on enlève les notifications déjà vues, le chiffre redevient celui de l'app.
    if (navigator.serviceWorker) navigator.serviceWorker.getRegistration().then((r) => r && r.getNotifications().then((ns) => ns.forEach((x) => x.close()))).catch(() => {});
    badgeLast = -1; updBadge();
  }
});

// =====================================================================
// Version 18 : toucher une photo pour l'ouvrir en grand (chats livreur ↔ client, livreur ↔ dispatch, copie des messages)
// =====================================================================
function openPhoto(src) {
  let v = $('photoView');
  if (!v) { v = document.createElement('div'); v.id = 'photoView'; document.body.appendChild(v); v.onclick = () => { v.classList.remove('on'); v.innerHTML = ''; }; }
  v.innerHTML = '<button class="pvx" aria-label="Fermer">✕</button><img src="' + esc(src) + '" alt="photo">';
  v.classList.add('on');
}
document.addEventListener('click', (e) => {
  const im = e.target && e.target.closest && e.target.closest('.cm img, .fchat img, .cfeed img');
  if (im && !im.closest('#photoView')) { e.preventDefault(); openPhoto(im.getAttribute('src')); }
});

// =====================================================================
// Version 19 : notifications pour le dispatch (MOUSSE, et lost quand il fait le dispatch)
// =====================================================================
// Message d'un livreur, check-in, « arrivé chez le client », cash / stock / dette à confirmer → à tous les dispatchs en ligne.
async function notifyDispatch(texte, pour) {
  try {
    const t = await auth.currentUser.getIdToken();
    fetch(NOTIFIER, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + t }, body: JSON.stringify(Object.assign({ type: 'dispatch', texte: String(texte || '').slice(0, 140) }, pour ? { pour } : {})) }).catch(() => {});
  } catch (e) {}
}
// Carte « Activer les notifications » en haut d'En direct pour MOUSSE et lost.
function drawNotifD() {
  const box = $('notifD'); if (!box) return;
  if (!me || !(isOwner() || (isStaff() && isDispatcher()))) { box.innerHTML = ''; return; }
  box.innerHTML = notifCard(true);
  if ($('notifGoD')) $('notifGoD').onclick = () => { if (notifBusy) return; notifBusy = true; saveToken(true).finally(() => { notifBusy = false; }); };
}
setTimeout(() => { try { drawNotifD(); } catch (e) {} }, 3000);

// =====================================================================
// Version 20 : le propriétaire corrige le stock de n'importe qui (✏️), ou remet tout le monde à 0
// =====================================================================
// Chaque correction est notée dans les mouvements (type « correction », avant → après).
const fixS = { id: null, L: 0, XL: 0, all: false };
function fixForm(id) {
  return '<div class="msgc" style="margin:4px 0 10px"><div class="small">Corriger le stock de ' + esc(isDep(id) ? 'dépôt de ' + nomDe(id.replace(/-depot$/, '')) : nomDe(id)) + ' (le vrai compte)</div>' +
    ['L', 'XL'].map((k) => '<div class="step"><span>' + k + '</span><button data-fk2="' + k + '" data-d="-1">−</button><div class="v">' + fixS[k] + '</div><button data-fk2="' + k + '" data-d="1">+</button></div>').join('') +
    '<div class="two"><button class="btn ghost sm" id="fixCancel">Annuler</button><button class="btn ok sm" id="fixGo">Enregistrer</button></div></div>';
}
async function setStocks(list) {
  // list : [[id, L, XL], …] — au plus 200 personnes par lot
  for (let i = 0; i < list.length; i += 200) {
    const b = writeBatch(db);
    list.slice(i, i + 200).forEach(([id, L, XL]) => {
      const av = st(id);
      b.set(doc(db, 'stocks', id), { L, XL }, { merge: true });
      b.set(doc(collection(db, 'mouvements')), { de: id, vers: id, L: L - (av.L || 0), XL: XL - (av.XL || 0), avant: { L: av.L || 0, XL: av.XL || 0 }, apres: { L, XL }, type: 'correction', par: myMid(), le: serverTimestamp() });
    });
    await b.commit();
  }
}
function bindFix(ids) {
  if (!isOwner()) return;
  document.querySelectorAll('[data-fix]').forEach((b) => { b.onclick = () => { const id = b.dataset.fix, m = st(id); fixS.id = fixS.id === id ? null : id; fixS.L = m.L || 0; fixS.XL = m.XL || 0; fixS.all = false; renderStock(); }; });
  document.querySelectorAll('[data-fk2]').forEach((b) => { b.onclick = () => { const k = b.dataset.fk2; fixS[k] = Math.max(0, fixS[k] + Number(b.dataset.d)); renderStock(); }; });
  if ($('fixCancel')) $('fixCancel').onclick = () => { fixS.id = null; renderStock(); };
  if ($('fixGo')) $('fixGo').onclick = async () => { try { await setStocks([[fixS.id, fixS.L, fixS.XL]]); fixS.id = null; } catch (e) { $('fixErr').textContent = msg(e); } renderStock(); };
  if ($('fixAll')) $('fixAll').onclick = async () => {
    if (!fixS.all) { fixS.all = true; return renderStock(); }
    fixS.all = false;
    const tous = new Set(ids.concat(Object.keys(stocks)));
    try { await setStocks([...tous].filter((id) => { const m = st(id); return (m.L || 0) || (m.XL || 0); }).map((id) => [id, 0, 0])); } catch (e) { $('fixErr').textContent = msg(e); }
    renderStock();
  };
}

// =====================================================================
// Version 21 : sessions connectées (propriétaire seulement) — nom, appareil, adresse IP, « Déconnecter »
// =====================================================================
// Chaque téléphone ouvert envoie un signe de vie au programme « notifier » (toutes les 2 min, app visible).
// Le programme écrit sessions/{uid}_{appareil} avec l'adresse IP vue par le serveur. Seul le propriétaire lit.
function devId() {
  try { let d = localStorage.getItem('gDev'); if (!d) { d = Math.random().toString(36).slice(2, 12); localStorage.setItem('gDev', d); } return d; }
  catch (e) { return 'x' + String(navigator.userAgent.length); }
}
function appareil() {
  const ua = navigator.userAgent || '';
  const a = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? (((ua.match(/Android [^;]*;\s*([^;)]+)/) || [])[1] || 'Android').replace(/\s*Build.*$/, '').trim()) :
    /Macintosh/.test(ua) ? (navigator.maxTouchPoints > 1 ? 'iPad' : 'Mac') : /Windows/.test(ua) ? 'PC Windows' : /CrOS/.test(ua) ? 'Chromebook' : /Linux/.test(ua) ? 'Linux' : 'Appareil';
  const b = /Edg/.test(ua) ? 'Edge' : /CriOS|Chrome/.test(ua) ? 'Chrome' : /Firefox|FxiOS/.test(ua) ? 'Firefox' : /Safari/.test(ua) ? 'Safari' : '';
  const app = (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone;
  return a + (app ? ' · app Gotham' : b ? ' · ' + b : '');
}
async function callNotif(body) {
  const t = await auth.currentUser.getIdToken();
  const r = await fetch(NOTIFIER, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + t }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error(await r.text().catch(() => 'erreur'));
  return r.json();
}
function ping(force) {
  if (!me || !auth.currentUser || document.visibilityState !== 'visible') return;
  if (!force && Date.now() - lastPing < 60000) return;
  lastPing = Date.now();
  callNotif({ type: 'presence', dev: devId(), appareil: appareil() }).catch(() => {});
}
setInterval(() => ping(true), 120000);
document.addEventListener('visibilitychange', () => ping(false));
setInterval(() => { if (curTab === 'equipe') drawSess(); }, 60000);
function startSessions() {
  setTimeout(() => ping(true), 1500);
  if (!isOwner()) return;
  stops.push(onSnapshot(collection(db, 'sessions'), (qs) => { ss.list = []; qs.forEach((d) => ss.list.push(Object.assign({ id: d.id }, d.data()))); drawSess(); }, (e) => { ss.err = msg(e); drawSess(); }));
}
function ilYa(ms) {
  const m = Math.floor((Date.now() - ms) / 60000);
  if (m < 3) return '<span style="color:#16a34a;font-weight:600">● en ligne</span>';
  if (m < 60) return 'vu il y a ' + m + ' min';
  if (m < 1440) return 'vu il y a ' + Math.floor(m / 60) + ' h';
  return 'vu il y a ' + Math.floor(m / 1440) + ' j';
}
function drawSess() {
  let box = $('sessCard');
  if (!box) { const a = $('archCard'); if (!a) return; box = document.createElement('div'); box.id = 'sessCard'; a.parentNode.insertBefore(box, a); }
  if (!isOwner()) { box.innerHTML = ''; return; }
  const L = (ss.list || []).filter((x) => Date.now() - tsMs(x.vu) < 7 * 86400000).sort((x, y) => tsMs(y.vu) - tsMs(x.vu));
  let h = '<div class="card"><div class="label">🖥 Sessions connectées</div>';
  if (ss.list == null) h += '<div class="small">Chargement…</div>';
  else if (!L.length) h += '<div class="small">Personne pour l’instant. (Chaque téléphone apparaît ici quand il ouvre l’app.)</div>';
  else h += L.map((x) => {
    const moi = x.uid === me.uid;
    return '<div class="q" style="display:flex;gap:8px;align-items:center;justify-content:space-between">' +
      '<div><b>' + esc(dispName(x.nom || x.mid || '?')) + '</b>' + (moi ? ' <span class="small">(toi)</span>' : '') +
      '<div class="small">' + esc(x.appareil || 'Appareil') + '</div>' +
      '<div class="small">IP ' + esc(x.ip || '?') + ' · ' + ilYa(tsMs(x.vu)) + '</div></div>' +
      (moi ? '' : '<button class="btn ' + (ss.ask === x.uid ? 'red' : 'ghost') + ' sm" data-out="' + esc(x.uid) + '" style="width:auto;white-space:nowrap">' + (ss.ask === x.uid ? 'Sûr ? Appuie encore' : 'Déconnecter') + '</button>') +
      '</div>';
  }).join('');
  h += '<div class="small" style="margin-top:6px">« Déconnecter » ferme l’app sur tous ses appareils. Il pourra se reconnecter avec son mot de passe (change-le ou désactive la personne si besoin).</div>';
  box.innerHTML = h + '<div class="err" id="sessErr">' + esc(ss.err || '') + '</div></div>';
  box.querySelectorAll('[data-out]').forEach((b) => {
    b.onclick = async () => {
      const uid = b.dataset.out;
      if (ss.ask !== uid) { ss.ask = uid; ss.err = ''; return drawSess(); }
      if (ss.busy) return;
      ss.busy = true; b.disabled = true; b.textContent = '…';
      try { await callNotif({ type: 'deconnecter', uid }); ss.ask = null; ss.err = ''; }
      catch (e) { ss.err = 'Ça n’a pas marché : ' + (e.message || e); }
      ss.busy = false; drawSess();
    };
  });
}

// =====================================================================
// Version 22 : petite bulle au milieu de l'écran pour un nouveau message (6,5 s). Toucher = ouvrir la conversation ; toucher ailleurs = elle part.
// =====================================================================
function bulle(nom, txt, onTap) {
  const e = $('bulle'); if (!e) return;
  e.innerHTML = '<span style="font-size:22px">💬</span><div style="min-width:0"><div style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis"><b>' + esc(nom) + ' :</b> ' + esc(String(txt || '').slice(0, 80)) + '</div><small>touche pour répondre</small></div>';
  e.onclick = () => { e.classList.remove('on'); clearTimeout(e._t); if (onTap) onTap(); };
  e.classList.add('on'); e._at = Date.now(); clearTimeout(e._t); e._t = setTimeout(() => e.classList.remove('on'), 6500);
}
document.addEventListener('pointerdown', (ev) => { const e = $('bulle'); if (!e || !e.classList.contains('on') || e.contains(ev.target) || Date.now() - (e._at || 0) < 250) return; e.classList.remove('on'); clearTimeout(e._t); }, true);

// =====================================================================
// Version 23 : « 📦 Recharger » un livreur pendant la soirée (propriétaire, MOUSSE, lost en dispatch).
// Le stock part : de la réserve (propriétaire) ; de lui ou de son dépôt, au choix (MOUSSE) ; de son propre stock (lost).
// Le livreur accepte (son stock monte) ou dit « Pas reçu » (le stock retourne à qui l'a envoyé).
// =====================================================================
const rc = { mid: null, L: 0, XL: 0, src: null, err: '', busy: false };
function rcSources() { return isOwner() ? [RESERVE] : me.role === 'complet' ? [me.mid, DEP(me.mid)] : [me.mid]; }
function rcBlock(s) {
  if (!s) return '';
  if (s.recharge) return '<div class="card"><div class="label">📦 Recharge envoyée à ' + esc(s.nom) + '</div><div class="small">' + qty(s.recharge) + ' de ' + esc(nomDe(s.recharge.de)) + ' — il doit l’accepter sur son téléphone.</div></div>';
  if (rc.mid !== s.mid) return '<button class="btn ghost" id="rcOpen" data-mid="' + s.mid + '" style="margin-bottom:8px">📦 Recharger ' + esc(s.nom) + '</button>';
  const srcs = rcSources(); if (!srcs.includes(rc.src)) rc.src = srcs[0];
  const lbl = (id) => id === RESERVE ? 'De la réserve' : id === me.mid ? 'De moi (' + qty(st(id)) + ')' : 'Du dépôt (' + qty(st(id)) + ')';
  return '<div class="card"><div class="label">📦 Recharger ' + esc(s.nom) + '</div>' +
    (srcs.length > 1 ? '<div class="seg" style="margin-bottom:10px">' + srcs.map((id) => '<button data-rcsrc="' + id + '" class="' + (rc.src === id ? 'on' : '') + '">' + esc(lbl(id)) + '</button>').join('') + '</div>' : '<div class="small" style="margin-bottom:8px">' + esc(lbl(srcs[0])) + '</div>') +
    ['L', 'XL'].map((k) => '<div class="step"><span>' + k + '</span><button data-rc="' + k + '|-1">−</button><div class="v">' + rc[k] + '</div><button data-rc="' + k + '|1">+</button></div>').join('') +
    '<div class="err">' + esc(rc.err) + '</div><div class="two"><button class="btn ghost" id="rcX">Annuler</button><button class="btn ok" id="rcGo">Envoyer la recharge</button></div></div>';
}
function bindRc() {
  if ($('rcOpen')) $('rcOpen').onclick = () => { rc.mid = $('rcOpen').dataset.mid; rc.L = 0; rc.XL = 0; rc.err = ''; rc.src = null; renderQueues(); };
  document.querySelectorAll('[data-rcsrc]').forEach((b) => { b.onclick = () => { rc.src = b.dataset.rcsrc; renderQueues(); }; });
  document.querySelectorAll('[data-rc]').forEach((b) => { b.onclick = () => { const [k, d] = b.dataset.rc.split('|'); rc[k] = Math.max(0, rc[k] + Number(d)); rc.err = ''; renderQueues(); }; });
  if ($('rcX')) $('rcX').onclick = () => { rc.mid = null; renderQueues(); };
  if ($('rcGo')) $('rcGo').onclick = async () => {
    const s = Object.keys(soirees).map((id) => Object.assign({ id }, soirees[id])).find((x) => x.mid === rc.mid && working(x));
    if (!s || rc.busy) return;
    if (!rc.L && !rc.XL) { rc.err = 'Choisis au moins 1 L ou 1 XXL.'; return renderQueues(); }
    const src = rc.src || rcSources()[0];
    if (src !== RESERVE && (rc.L > (st(src).L || 0) || rc.XL > (st(src).XL || 0))) { rc.err = 'Tu n’as que ' + qty(st(src)) + '.'; return renderQueues(); }
    rc.busy = true;
    try {
      const b = writeBatch(db);
      b.update(doc(db, 'soirees', s.id), { recharge: { L: rc.L, XL: rc.XL, de: src, par: me.mid, le: Date.now() } });
      if (src !== RESERVE) b.set(doc(db, 'stocks', src), { L: increment(-rc.L), XL: increment(-rc.XL) }, { merge: true });
      await b.commit();
      notifyMsg(s.mid, '📦 Recharge : ' + qty({ L: rc.L, XL: rc.XL }) + ' — accepte-la dans Gotham');
      rc.mid = null;
    } catch (e) { rc.err = msg(e); }
    rc.busy = false; renderQueues();
  };
}
function rcLivreur(s) {
  const R = s.recharge; if (!R) return '';
  const mine = st(me.mid);
  return '<div class="card alert"><div class="label">📦 Recharge</div><p style="margin:0 0 8px">' + esc(nomDe(R.par === 'proprietaire' ? 'proprietaire' : R.par)) + ' t’envoie <b>' + (R.L || 0) + ' L</b> et <b>' + (R.XL || 0) + ' XXL</b>.</p>' +
    '<p class="small" style="margin-top:0">Compte avant d’accepter. Tu auras ' + ((R.L || 0) + (mine.L || 0)) + ' L · ' + ((R.XL || 0) + (mine.XL || 0)) + ' XXL.</p>' +
    '<div class="err" id="rcErr"></div><div class="two"><button class="btn red" id="rcNo">Pas reçu</button><button class="btn ok" id="rcOk">J’accepte</button></div></div>';
}
function bindRcLivreur(s) {
  const R = s.recharge; if (!R) return;
  const go = async (ok) => {
    document.querySelectorAll('#rcOk,#rcNo').forEach((b) => { b.disabled = true; });
    try {
      const b = writeBatch(db);
      b.update(doc(db, 'soirees', s.id), { recharge: null, rechargeRep: ok ? 'ok' : 'non' });
      if (ok) {
        b.set(doc(db, 'stocks', me.mid), { L: increment(R.L || 0), XL: increment(R.XL || 0), via: s.id }, { merge: true });
        b.set(doc(collection(db, 'mouvements')), { de: R.de, vers: me.mid, L: R.L || 0, XL: R.XL || 0, type: 'recharge', par: me.mid, soiree: s.id, le: serverTimestamp() });
      } else if (R.de !== RESERVE) b.set(doc(db, 'stocks', R.de), { L: increment(R.L || 0), XL: increment(R.XL || 0), via: s.id }, { merge: true });
      await b.commit();
      notifyDispatch(ok ? '📦 ' + me.nom + ' a accepté la recharge (' + qty(R) + ')' : '📦 ' + me.nom + ' : recharge pas reçue (' + qty(R) + ')', R.par !== 'proprietaire' ? R.par : undefined);
    } catch (e) { if ($('rcErr')) $('rcErr').textContent = msg(e); document.querySelectorAll('#rcOk,#rcNo').forEach((b) => { b.disabled = false; }); }
  };
  if ($('rcOk')) $('rcOk').onclick = () => go(true);
  if ($('rcNo')) $('rcNo').onclick = () => go(false);
}

// Toucher le chiffre d'un compteur (− 12 +) permet de l'écrire directement (ex. 150) ; le + et le − restent.
document.addEventListener('click', (ev) => {
  const v = ev.target.closest && ev.target.closest('.step .v'); if (!v || v.querySelector('input')) return;
  const plusBtn = v.nextElementSibling; if (!plusBtn || plusBtn.tagName !== 'BUTTON') return;
  const old = Number(v.textContent) || 0;
  const inp = document.createElement('input'); inp.type = 'number'; inp.inputMode = 'numeric'; inp.value = old; inp.min = '0';
  inp.style.cssText = 'width:70px;margin:0;padding:6px;text-align:center;font-size:18px;font-weight:800';
  v.textContent = ''; v.appendChild(inp); inp.focus(); inp.select();
  let done = false;
  const fin = () => {
    if (done) return; done = true;
    const n = Math.max(0, Math.round(Number(inp.value) || 0)), d = n - old;
    v.textContent = String(old);
    if (!d) return;
    if (plusBtn.dataset.rc) { const k = plusBtn.dataset.rc.split('|')[0]; plusBtn.dataset.rc = k + '|' + d; plusBtn.click(); plusBtn.dataset.rc = k + '|1'; }
    else { const keep = plusBtn.dataset.d; plusBtn.dataset.d = String(d); plusBtn.click(); plusBtn.dataset.d = keep; }
  };
  inp.addEventListener('blur', fin); inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') inp.blur(); });
});

// =====================================================================
// Version 23 : le propriétaire donne du stock à MOUSSE (sur lui ou au dépôt) → MOUSSE accepte ou refuse.
// =====================================================================
const dons = { list: [], busy: false };
function startDons() {
  if (me && !isOwner() && me.role !== 'complet') {
    stops.push(onSnapshot(query(collection(db, 'dons'), where('vers', '==', me.mid), where('statut', '==', 'attente')), (qs) => { dons.list = []; qs.forEach((d) => dons.list.push(Object.assign({ id: d.id }, d.data()))); renderSoiree(); }, () => {}));
    return;
  }
  stops.push(onSnapshot(query(collection(db, 'dons'), where('statut', '==', 'attente')), (qs) => { dons.list = []; qs.forEach((d) => dons.list.push(Object.assign({ id: d.id }, d.data()))); drawDons(); }, () => {}));
}
function drawDons() {
  const box = $('donCard'); if (!box) return;
  const mine = dons.list.filter((d) => isOwner() || d.vers === me.mid || d.vers === DEP(me.mid));
  // v109 : stock envoyé à un livreur pas encore accepté → MOUSSE / Wayne peuvent confirmer pour lui (si son « J'accepte » bloque).
  const sent = dons.list.filter((d) => d.vers !== me.mid && d.vers !== DEP(me.mid) && !isDep(d.vers) && (isOwner() || d.de === me.mid || d.de === DEP(me.mid) || d.par === me.mid));
  let sh = '';
  if (sent.length && (isOwner() || me.role === 'complet')) sh = '<div class="card" style="border-color:#b45309"><div class="label">⏳ Stock envoyé, pas encore accepté</div>' + sent.map((d) => '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:6px 0;border-top:1px solid var(--line)"><span><b>' + esc(nomDe(d.vers)) + '</b> · ' + qty(d) + '</span><button class="btn ok sm" style="width:auto;padding:8px 10px" data-dforce="' + d.id + '">✓ Il l’a reçu</button></div><div class="err" id="dfErr' + d.id + '"></div>').join('') + '<div class="small">Si le livreur n’arrive pas à toucher « J’accepte », confirme ici pour lui.</div></div>';
  const bindForce = () => box.querySelectorAll('[data-dforce]').forEach((b) => { b.onclick = async () => {
    const id = b.dataset.dforce, d = dons.list.find((x) => x.id === id);
    if (!d || dons.busy) return; dons.busy = true; b.disabled = true;
    try {
      const w = writeBatch(db);
      w.update(doc(db, 'dons', id), { statut: 'ok', repLe: serverTimestamp() });
      w.set(doc(db, 'stocks', d.vers), Object.assign({ L: increment(d.L || 0), XL: increment(d.XL || 0) }, dkInc(d, 1)), { merge: true });
      w.set(doc(collection(db, 'mouvements')), { ...dkPick(d), de: d.de || RESERVE, vers: d.vers, L: d.L || 0, XL: d.XL || 0, type: 'don', par: me.mid, note: 'confirmé par ' + me.nom, le: serverTimestamp() });
      await w.commit();
    } catch (e) { if ($('dfErr' + id)) $('dfErr' + id).textContent = msg(e); b.disabled = false; }
    dons.busy = false;
  }; });
  if (!mine.length) { box.innerHTML = sh; bindForce(); if ($('donWait')) $('donWait').innerHTML = ''; return; }
  if (isOwner()) {
    box.innerHTML = sh; bindForce();
    if ($('donWait')) $('donWait').innerHTML = '<div class="small" style="margin:6px 0">⏳ En attente d’être accepté : ' + mine.map((d) => qty(d) + ' → ' + esc(nomDe(d.vers))).join(' · ') + '</div>';
    return;
  }
  box.innerHTML = mine.map((d) => '<div class="card alert"><div class="label">📦 ' + (d.transfert ? OWNER + ' te donne du stock (de ' + esc(nomDe(d.de)) + ')' : 'Le propriétaire te donne du stock') + '</div><p style="margin:0 0 6px"><b>' + qty(d) + '</b>' + (isDep(d.vers) ? ' au dépôt' : ' sur toi') + (d.de && isDep(d.de) ? ' (pris de ton dépôt)' : '') + '</p><p class="small" style="margin-top:0">Compte avant d’accepter.</p>' +
    '<div class="err" id="donErr' + d.id + '"></div><div class="two"><button class="btn red" data-don="' + d.id + '|non">Refuser</button><button class="btn ok" data-don="' + d.id + '|ok">J’accepte</button></div></div>').join('') + sh;
  bindForce();
  box.querySelectorAll('[data-don]').forEach((b) => { b.onclick = async () => {
    const [id, rep] = b.dataset.don.split('|'), d = dons.list.find((x) => x.id === id);
    if (!d || dons.busy) return; dons.busy = true;
    try {
      const w = writeBatch(db);
      w.update(doc(db, 'dons', id), { statut: rep, repLe: serverTimestamp() });
      if (d.transfert) w.update(doc(db, 'transferts', d.transfert), { statut: rep === 'ok' ? 'ok' : 'retour', finLe: serverTimestamp() }); // v72
      if (rep === 'ok') {
        w.set(doc(db, 'stocks', d.vers), Object.assign({ L: increment(d.L || 0), XL: increment(d.XL || 0) }, dkInc(d, 1)), { merge: true });
        w.set(doc(collection(db, 'mouvements')), { de: d.de || RESERVE, vers: d.vers, L: d.L || 0, XL: d.XL || 0, type: 'don', par: me.mid, le: serverTimestamp() });
      } else if (d.de && d.de !== RESERVE) w.set(doc(db, 'stocks', d.de), Object.assign({ L: increment(d.L || 0), XL: increment(d.XL || 0) }, dkInc(d, 1)), { merge: true }); // refusé : retourne au dépôt
      await w.commit();
    } catch (e) { if ($('donErr' + id)) $('donErr' + id).textContent = msg(e); }
    dons.busy = false;
  }; });
}

// v24 : stock donné à un livreur (par le propriétaire ou MOUSSE) → il accepte ou refuse, même hors soirée.
function donsLivreur() {
  if (!me || isOwner() || me.role === 'complet') return '';
  return dons.list.filter((d) => d.vers === me.mid).map((d) => '<div class="card alert"><div class="label">📦 ' + (d.transfert ? (d.par === 'proprietaire' ? OWNER : 'Le dispatch') : d.par === 'proprietaire' ? 'Le propriétaire' : esc(nomDe(d.par))) + ' te donne du stock</div><p style="margin:0 0 6px"><b>' + qty(d) + '</b></p><p class="small" style="margin-top:0">Compte avant d’accepter. Tu auras ' + ((d.L || 0) + (st(me.mid).L || 0)) + ' L · ' + ((d.XL || 0) + (st(me.mid).XL || 0)) + ' XXL.</p>' +
    '<div class="err" id="dlErr' + d.id + '"></div><div class="two"><button class="btn red" data-dl="' + d.id + '|non">Pas reçu</button><button class="btn ok" data-dl="' + d.id + '|ok">J’accepte</button></div></div>').join('');
}
function bindDonsLivreur() {
  document.querySelectorAll('[data-dl]').forEach((b) => { b.onclick = async () => {
    const [id, rep] = b.dataset.dl.split('|'), d = dons.list.find((x) => x.id === id);
    if (!d || dons.busy) return; dons.busy = true;
    try {
      const w = writeBatch(db);
      w.update(doc(db, 'dons', id), { statut: rep, repLe: serverTimestamp() });
      if (d.transfert) w.update(doc(db, 'transferts', d.transfert), { statut: rep === 'ok' ? 'ok' : 'retour', finLe: serverTimestamp() }); // v72
      if (rep === 'ok') {
        w.set(doc(db, 'stocks', me.mid), Object.assign({ L: increment(d.L || 0), XL: increment(d.XL || 0), via: id }, dkInc(d, 1)), { merge: true });
        w.set(doc(collection(db, 'mouvements')), { ...dkPick(d), de: d.de, vers: me.mid, L: d.L || 0, XL: d.XL || 0, type: 'don', par: me.mid, le: serverTimestamp() });
      } else if (d.de !== RESERVE) w.set(doc(db, 'stocks', d.de), Object.assign({ L: increment(d.L || 0), XL: increment(d.XL || 0), via: id }, dkInc(d, 1)), { merge: true });
      await w.commit();
      notifyDispatch(rep === 'ok' ? '📦 ' + me.nom + ' a accepté ' + qty(d) : '📦 ' + me.nom + ' : stock pas reçu (' + qty(d) + ')', d.par !== 'proprietaire' ? d.par : undefined);
    } catch (e) {
      if ($('dlErr' + id)) $('dlErr' + id).textContent = msg(e) + ' — dis-le au dispatch : il peut confirmer pour toi.';
      try { await setDoc(doc(collection(db, 'mouvements')), { type: 'erreur', de: me.mid, vers: me.mid, L: 0, XL: 0, don: id, err: String((e && (e.code || e.message)) || e).slice(0, 300), v: APP_V, par: me.mid, le: serverTimestamp() }); } catch (e2) {} // v109 : trace pour trouver la cause
      try { notifyDispatch('⚠️ ' + me.nom + ' n’arrive pas à accepter ' + qty(d) + ' — confirme pour lui (⏳ Stock envoyé)', d.par !== 'proprietaire' ? d.par : undefined); } catch (e3) {}
    }
    dons.busy = false;
  }; });
}

// =====================================================================
// v27 : Samuel — seulement Uber et pick-up
// =====================================================================
// members.uber / users.uber : ce livreur ne reçoit jamais de commande automatique.
// commandes : type 'uber' | 'pickup', accepte, uberLien, uberEta (ms), pickAdr.
// soirees.pause : il est en pause (le dispatch le voit). reglages/{mid}.pickAdr : son adresse de pick-up habituelle.
// Uber : il commande le Uber seulement quand l'EMT est confirmé. Pick-up : le paiement marche comme chez un livreur.
let regs = {}, myReg = null;
const isUberMid = (mid) => !!(team[mid] && team[mid].uber);
function uberOpt(v) { const [type, mid] = v.split(':'); const s = Object.values(soirees).find((x) => x.mid === mid && working(x)); return { mid, nom: (s && s.nom) || nomDe(mid), kind: 'fin', type, trajet: 0, arr: Date.now(), ok: true }; }
function uberBtns(o) {
  const list = Object.values(soirees).filter((s) => working(s) && isUberMid(s.mid));
  if (!list.length) return '';
  return list.map((s) => {
    const nom = esc(s.nom);
    if (s.pause || sortis[s.mid]) return '<div class="small" style="margin:6px 0">🔴 ' + nom + ' n’est pas disponible (pas d’Uber ni de pick-up).</div>';
    const seeSt = isOwner() || me.role === 'complet', left = stockLeft(s.mid), ok = ((o.L || 0) + (o.XL || 0) > 0) && (!seeSt || (left.L >= (o.L || 0) && left.XL >= (o.XL || 0)));
    const uOk = ok && o.int && o.adr;
    const why = !ok ? 'pas assez de stock (' + left.L + ' L, ' + left.XL + ' XXL)' : !o.int ? 'Uber : seulement si tout est payé en EMT ou en crypto (pas de cash, pas de mélange)' : !o.adr ? 'Uber : écris l’adresse du client' : '';
    return '<div class="two" style="margin:6px 0 2px"><button class="btn ghost sm" data-ub="uber:' + esc(s.mid) + '"' + (uOk ? '' : ' disabled') + '>🚕 Uber avec ' + nom + '</button><button class="btn ghost sm" data-ub="pickup:' + esc(s.mid) + '"' + (ok ? '' : ' disabled') + '>📍 Pick-up chez ' + nom + '</button></div>' +
      (why ? '<div class="small" style="margin-bottom:6px">' + why + '</div>' : '');
  }).join('');
}
// Ce que le dispatch voit d'une commande Uber / pick-up.
function uberInfo(c) {
  const n = esc(c.livreurNom || nomDe(c.livreur));
  if (!c.accepte) return '<div class="fban s-proche">⏳ En attente que ' + n + ' accepte</div>';
  if (c.type === 'pickup') {
    const a = c.pickAdr || '';
    return '<div class="fban s-new">📍 Le client va chez ' + n + (c.statut === 'ici' ? ' · il est arrivé' : '') + '</div>' +
      (a ? '<div class="small" style="margin:4px 0">' + esc(a) + ' <button class="linkbtn" data-copy="' + esc(a) + '">📋 Copier</button></div>' : '<div class="small">' + n + ' n’a pas encore entré son adresse.</div>');
  }
  if (c.bloque) return '<div class="fban s-ici">🔒 ' + n + ' attend ton « ✓ EMT reçu » pour commander le Uber</div>';
  if (!c.uberLien) return '<div class="fban s-proche">🚕 ' + n + ' commande le Uber…</div>';
  const m = Math.round(((c.uberEta || Date.now()) - Date.now()) / 60000);
  return '<div class="fban s-new">🚕 Uber en route · arrivée ~' + hm(c.uberEta) + (m >= 0 ? ' (' + m + ' min)' : '') + '</div>' + (ubL(c) ? '<div class="small" style="margin:4px 0;word-break:break-all"><a href="' + esc(ubL(c)) + '" target="_blank" rel="noopener" style="color:#7fa8ff">' + esc(ubL(c)) + '</a></div>' : '');
}
// ---------- Écran de Samuel ----------
const ub = { adrFor: null, adr: '', defOpen: false, def: '', lien: {}, eta: {}, cash: {}, pay: null, mix: '', ask: null };
const pickDef = () => (myReg && myReg.pickAdr) || '';
function bandOf(c) {
  const dp = c.demandePaie;
  return dp ? '<div class="banner b-no">💳 Paiement envoyé au dispatch — attends qu’il confirme<div class="small" style="color:inherit;margin-top:3px">' + esc(dp.mode === 'cash' ? 'Tout en cash' : dp.mode === 'int' ? 'Tout en EMT' : dp.mode === 'cry' ? 'Tout en crypto' : dp.cash + ' $ cash + le reste en EMT') + '</div></div>'
    : c.bloque ? '<div class="banner b-no">Pas payé — attends le dispatch</div>'
    : c.encaisser > 0 ? '<div class="banner" style="background:var(--card2);border:1px solid var(--line)">💵 À encaisser : <b>' + c.encaisser + ' $</b> cash</div>'
    : '<div class="banner" style="background:#0f2a1a;color:#86efac">✓ Déjà payé — rien à encaisser</div>';
}
const ubL = (c) => (c.uberLien && c.uberLien !== 'sans-lien' ? c.uberLien : ''); // v105
function ubCard(c) {
  const up = c.type === 'pickup';
  let h = '<div class="card now"><div class="small">' + (up ? '📍 Pick-up' : '🚕 Uber') + '</div><div class="client">' + esc(c.client) + '</div>' + testTag(c) + qtyChips(c) + (c.note ? '<div class="note2">📝 ' + esc(c.note) + '</div>' : '');
  if (!c.accepte) {
    return h + '<div class="banner" style="background:#3a2a05;color:#fcd34d">Nouveau ' + (up ? 'pick-up : le client vient chez toi' : 'Uber') + '</div><div class="two"><button class="btn red" data-ua="no:' + c.id + '">Refuser</button><button class="btn ok" data-ua="ok:' + c.id + '">✓ Accepter</button></div></div>';
  }
  if (!up) {
    h += '<div class="label" style="margin-top:10px">Adresse pour Uber</div><div style="font-size:17px;font-weight:700;line-height:1.35">' + esc(c.adresse) + '</div>' +
      '<button class="btn ghost sm" data-ucopy="' + esc(c.adresse) + '" style="margin:8px 0">📋 Copier l’adresse</button>';
    if (c.bloque) h += '<div class="banner b-no">🔒 Attends que le dispatch confirme l’EMT.<br>Ne commande pas le Uber encore.</div>';
    else if (!c.uberLien) h += '<div class="banner" style="background:#0f2a1a;color:#86efac">✓ Payé — tu peux commander le Uber</div>' +
      '<input id="ubLien_' + c.id + '" placeholder="Lien de suivi Uber (facultatif)" value="' + esc(ub.lien[c.id] || '') + '" autocomplete="off">' +
      '<input id="ubEta_' + c.id + '" type="number" inputmode="numeric" placeholder="Arrive dans combien de minutes ? (facultatif)" value="' + esc(ub.eta[c.id] || '') + '">' +
      '<button class="btn ok" data-ug="' + c.id + '">🚕 Uber commandé</button>' +
      '<div class="small" style="text-align:center;margin:8px 0">— ou —</div><button class="btn ghost" data-ud="' + c.id + '" style="color:#86efac">' + (ub.ask === c.id ? 'Appuie encore : livré ✓' : '✓ Déjà livré (sans suivi)') + '</button>'; // v105 : Samuel seul → pas besoin du lien
    else {
      const m = Math.round(((c.uberEta || Date.now()) - Date.now()) / 60000);
      h += '<div style="display:flex;align-items:baseline;gap:8px;flex-wrap:wrap;margin:10px 0 2px"><span class="small">Uber arrive</span><span style="font-size:26px;font-weight:800">' + hm(c.uberEta) + '</span><span class="small">' + (m >= 0 ? 'dans ' + m + ' min' : 'en retard') + '</span></div>' +
        (ubL(c) ? '<div class="small" style="word-break:break-all;margin-bottom:6px"><a href="' + esc(ubL(c)) + '" target="_blank" rel="noopener" style="color:#7fa8ff">' + esc(ubL(c)) + '</a></div>' : '') +
        '<div style="display:flex;gap:6px;margin:8px 0"><button class="btn ghost" style="flex:1;padding:12px 4px;font-size:14px" data-ue="' + c.id + ':-5">−5 min</button><button class="btn ghost" style="flex:1;padding:12px 4px;font-size:14px" data-ue="' + c.id + ':5">+5 min</button><button class="btn ghost" style="flex:1;padding:12px 4px;font-size:14px" data-up="' + c.id + '">⚠️ Problème</button></div>' +
        '<button class="btn ok" data-ud="' + c.id + '" style="padding:18px;font-size:18px">' + (ub.ask === c.id ? 'Appuie encore : livré ✓' : '✓ Livré') + '</button>';
    }
    return h + '<div class="err" id="ubErr_' + c.id + '"></div></div>';
  }
  // Pick-up
  const adr = c.pickAdr || pickDef();
  if (ub.adrFor === c.id) h += '<div class="label" style="margin-top:10px">Adresse pour ce pick-up</div><input id="ubAdr" value="' + esc(ub.adr) + '"><div class="two"><button class="btn ghost sm" data-uaa="x">Annuler</button><button class="btn sm" data-uaa="' + c.id + '">Envoyer au dispatch</button></div>';
  else h += '<div class="label" style="margin-top:10px">Le client vient ici</div><div style="font-size:17px;font-weight:700;line-height:1.35">' + (adr ? esc(adr) : '<span style="color:var(--danger)">Pas d’adresse — appuie sur ✏️</span>') + '</div>' +
    '<div class="two" style="margin:8px 0">' + (adr ? '<button class="btn ghost sm" data-ucopy="' + esc(adr) + '">📋 Copier</button>' : '') + '<button class="btn ghost sm" data-uce="' + c.id + '">✏️ Changer cette fois</button></div>' +
    (c.pickAdr ? '<div class="small">✓ Envoyée au dispatch</div>' : '');
  if (c.statut !== 'ici') return h + '<button class="btn ok" data-uh="' + c.id + '" style="padding:18px;font-size:18px;margin-top:8px">👋 Le client est arrivé</button><div class="err" id="ubErr_' + c.id + '"></div></div>';
  const bloque = c.bloque || !!c.demandePaie;
  h += '<div style="margin:10px 0 2px;font-size:16px">👋 Le client est là depuis ' + minDe(c.iciLe) + ' min</div>' + bandOf(c) +
    '<button class="btn ghost" data-upay="' + c.id + '" style="margin:10px 0 8px">💳 Paiement</button>';
  if (ub.pay === c.id) h += lvPanel(c).replace('<a class="btn ghost sm"', '<a class="hide"');
  if (bloque) h += '<button class="btn" disabled style="padding:18px;font-size:17px">🔒 Remis au client (attends le paiement)</button>';
  else h += (c.encaisser > 0 ? '<div class="small" style="margin:4px 0">Cash reçu (change si différent)</div><input id="ubCash_' + c.id + '" type="number" inputmode="numeric" value="' + esc(ub.cash[c.id] != null ? ub.cash[c.id] : Math.max(0, c.encaisser - detteSur(c))) + '">' : '') +
    '<button class="btn ok" data-ud="' + c.id + '" style="padding:18px;font-size:18px">✓ Remis au client</button>';
  return h + '<div class="err" id="ubErr_' + c.id + '"></div></div>';
}
function uberHtml(s) {
  const mine = st(me.mid);
  // v53 : petit interrupteur Disponible / Pas disponible
  let h = '<div class="card"><div style="display:flex;justify-content:space-between;align-items:center;gap:8px"><div><b style="font-size:17px">' + (s.pause ? '🔴 Pas disponible' : '🟢 Disponible') + '</b>' +
    '<div class="small" style="margin-top:3px">' + (s.pause ? 'Tu ne reçois rien.' : 'Le dispatch peut t’envoyer des Uber et des pick-up.') + '</div></div>' +
    '<button id="ubPause" aria-label="Disponible" style="flex:none;width:56px;height:32px;border-radius:999px;border:0;position:relative;padding:0;background:' + (s.pause ? '#4b5563' : '#22c55e') + '"><span style="position:absolute;top:4px;left:' + (s.pause ? '4px' : '28px') + ';width:24px;height:24px;border-radius:50%;background:#fff"></span></button></div></div>';
  if (!myCmds.length) h += '<div class="card center" style="padding:28px 14px"><div style="font-size:38px">🚕</div><div style="font-size:18px;font-weight:700;margin:8px 0 4px">Pas de commande pour l’instant</div><div class="small">Le dispatch t’enverra un Uber ou un pick-up ici.</div></div>';
  else h += myCmds.slice().sort((a, b) => (a.accepte ? 1 : 0) - (b.accepte ? 1 : 0) || a.ordre - b.ordre).map(ubCard).join('');
  h += venteHtml(s); // v61 : Samuel ajoute ses commandes lui-même
  h += '<details class="card" style="margin-top:4px"' + (ub.defOpen || !pickDef() ? ' open' : '') + '><summary class="small" style="cursor:pointer">Ma soirée ▾ · ' + (mine.L || 0) + ' L · ' + (mine.XL || 0) + ' XXL sur toi · ' + (s.livrees || 0) + ' faite' + ((s.livrees || 0) > 1 ? 's' : '') + '</summary>' +
    '<div class="small" style="margin-top:10px">🚕 Uber depuis : <b style="color:var(--text)">' + esc(s.adresse || '') + '</b></div>' +
    '<div class="label" style="margin-top:10px">📍 Mon adresse de pick-up</div>' +
    (ub.defOpen ? '<input id="ubDef" placeholder="Ex. 4500 rue Saint-Denis, Montréal, QC H2J 2L3" value="' + esc(ub.def) + '"><div class="two"><button class="btn ghost sm" id="ubDefX">Annuler</button><button class="btn sm" id="ubDefGo">Enregistrer</button></div>'
      : '<div>' + (pickDef() ? esc(pickDef()) : '<span class="small">Pas encore entrée</span>') + '</div><button class="linkbtn" id="ubDefOpen">✏️ ' + (pickDef() ? 'Modifier' : 'Entrer mon adresse') + '</button>') +
    '<div class="err" id="ubDefErr"></div></details>';
  if (!myCmds.length) h += finCard(s);
  return h;
}
function bindUber(s) {
  watchChat(null);
  const ubAct = async (id, fn) => { document.querySelectorAll('#soiree button').forEach((b) => { b.disabled = true; }); try { await fn(); } catch (e) { const el = $('ubErr_' + id) || $('ubDefErr'); if (el) el.textContent = msg(e); } document.querySelectorAll('#soiree button').forEach((b) => { b.disabled = false; }); };
  const C = (id) => myCmds.find((x) => x.id === id);
  const upd = (id, d) => writeBatch(db).update(doc(db, 'commandes', id), d).commit();
  const qa = (sel, fn) => document.querySelectorAll('#soiree [' + sel + ']').forEach((el) => { el.onclick = () => fn(el.getAttribute(sel), el); });
  if ($('ubPause')) $('ubPause').onclick = () => ubAct('', async () => { const p = !s.pause; await writeBatch(db).update(doc(db, 'soirees', s.id), { pause: p }).commit(); notifyDispatch(p ? '🔴 ' + me.nom + ' n’est plus disponible' : '🟢 ' + me.nom + ' est disponible'); });
  qa('data-ucopy', (t, el) => { try { navigator.clipboard.writeText(t).catch(() => {}); } catch (e) {} el.textContent = 'Copié ✓'; });
  qa('data-ua', (v) => { const [k, id] = v.split(':'), c = C(id); if (!c) return;
    ubAct(id, async () => {
      if (k === 'ok') { await upd(id, Object.assign({ accepte: true }, c.type === 'pickup' && !c.pickAdr && pickDef() ? { pickAdr: pickDef() } : {})); notifyDispatch('✓ ' + me.nom + ' accepte ' + (c.type === 'uber' ? 'le Uber' : 'le pick-up') + ' de ' + c.client); }
      else { const b = writeBatch(db); b.update(doc(db, 'commandes', id), { statut: 'attente', livreur: null, livreurNom: null, accepte: false, type: null, pickAdr: null, refusPar: me.mid });
        if (c.suivi) b.update(doc(db, 'suivi', c.suivi), { statut: 'attente', eta: null }); await b.commit(); notifyDispatch('✗ ' + me.nom + ' refuse ' + c.client + ' — à réassigner'); }
    }); });
  document.querySelectorAll('#soiree [id^="ubLien_"]').forEach((el) => { el.oninput = () => { ub.lien[el.id.slice(7)] = el.value; }; });
  document.querySelectorAll('#soiree [id^="ubEta_"]').forEach((el) => { el.oninput = () => { ub.eta[el.id.slice(6)] = el.value; }; });
  document.querySelectorAll('#soiree [id^="ubCash_"]').forEach((el) => { el.oninput = () => { ub.cash[el.id.slice(7)] = el.value; }; });
  qa('data-ug', (id) => { const c = C(id); if (!c) return;
    const l = String(ub.lien[id] || '').trim(), m = Math.round(Number(ub.eta[id]) || 0), e = $('ubErr_' + id);
    if (l && !/^https?:\/\/\S+$/i.test(l)) { e.textContent = 'Le lien de suivi doit commencer par https:// (ou laisse vide).'; return; } // v105 : facultatif
    if (m && (m < 1 || m > 180)) { e.textContent = 'Minutes : entre 1 et 180 (ou laisse vide).'; return; } // v105 : facultatif
    ubAct(id, async () => { const eta = Date.now() + (m || 20) * 60000, b = writeBatch(db);
      b.update(doc(db, 'commandes', id), { uberLien: l ? l.slice(0, 500) : 'sans-lien', uberEta: eta, uberLe: Date.now() });
      if (c.suivi) b.update(doc(db, 'suivi', c.suivi), { eta, statut: 'assignee' });
      await b.commit(); delete ub.lien[id]; delete ub.eta[id];
      notifyDispatch('🚕 ' + me.nom + ' a commandé le Uber pour ' + c.client + ' · arrivée ~' + hm(eta)); }); });
  qa('data-ue', (v) => { const [id, d] = v.split(':'), c = C(id); if (!c) return;
    ubAct(id, async () => { const eta = Math.max(Date.now() + 60000, (c.uberEta || Date.now()) + Number(d) * 60000), b = writeBatch(db);
      b.update(doc(db, 'commandes', id), { uberEta: eta }); if (c.suivi) b.update(doc(db, 'suivi', c.suivi), { eta, statut: 'assignee' });
      await b.commit(); notifyDispatch('⏱ Uber de ' + c.client + ' : maintenant ~' + hm(eta)); }); });
  qa('data-up', (id) => { const c = C(id); if (!c) return; ubAct(id, () => sendMsg(me.mid, 'livreur', '⚠️ Problème avec le Uber de ' + c.client)); });
  qa('data-uce', (id) => { const c = C(id); ub.adrFor = id; ub.adr = (c && c.pickAdr) || pickDef(); renderSoiree(); });
  if ($('ubAdr')) $('ubAdr').oninput = (e) => { ub.adr = e.target.value; };
  qa('data-uaa', (id) => { if (id === 'x') { ub.adrFor = null; return renderSoiree(); }
    const a = String(ub.adr || '').trim(); if (a.length < 6) { $('ubErr_' + id).textContent = 'Écris l’adresse.'; return; }
    const c = C(id); ub.adrFor = null;
    ubAct(id, async () => { await upd(id, { pickAdr: a.slice(0, 200) }); notifyDispatch('📍 ' + me.nom + ' : nouvelle adresse de pick-up pour ' + (c ? c.client : '') + ' : ' + a); }); });
  qa('data-uh', (id) => { const c = C(id); if (!c) return;
    ubAct(id, async () => { const b = writeBatch(db); b.update(doc(db, 'commandes', id), { statut: 'ici', iciLe: serverTimestamp() }); if (c.suivi) b.update(doc(db, 'suivi', c.suivi), { statut: 'ici' });
      await b.commit(); notifyDispatch('👋 ' + c.client + ' est arrivé chez ' + me.nom + (c.bloque ? ' · pas payé' : '')); }); });
  // Paiement du pick-up : pareil qu'un livreur
  qa('data-upay', (id) => { ub.pay = ub.pay === id ? null : id; lv.panel = ub.pay ? 'pay' : null; if (!ub.pay) delete dt.door[id]; renderSoiree(); });
  const pc = ub.pay && C(ub.pay);
  if (pc) {
    document.querySelectorAll('#soiree [data-lp]').forEach((b) => { b.onclick = () => {
      const k = b.dataset.lp;
      if (k === 'x') { lv.panel = null; ub.pay = null; delete dt.door[pc.id]; return renderSoiree(); }
      if (k === 'mix') { lv.panel = 'mix'; return renderSoiree(); }
      if (k === 'dette') { lv.panel = 'dette'; dt.door[pc.id] = { resp: 'moi', amt: pc.encaisser || '', note: '' }; return renderSoiree(); }
      lv.panel = null; ub.pay = null; ubAct(pc.id, () => askPaie(pc, { mode: k }));
    }; });
    if ($('lvMix')) $('lvMix').oninput = (e) => { lv.mix = e.target.value; };
    if ($('lvMixGo')) $('lvMixGo').onclick = () => { const x = Math.round(Number(lv.mix) || 0); if (x <= 0) { $('ubErr_' + pc.id).textContent = 'Écris le cash reçu.'; return; } lv.panel = null; ub.pay = null; lv.mix = ''; ubAct(pc.id, () => askPaie(pc, { mode: 'mix', cash: x })); };
    bindDetteDoor(pc);
  }
  qa('data-ud', (id) => { const c = C(id); if (!c) return;
    if (c.type === 'uber' && ub.ask !== id) { ub.ask = id; renderSoiree(); setTimeout(() => { if (ub.ask === id) { ub.ask = null; renderSoiree(); } }, 4000); return; }
    ub.ask = null;
    const ce = $('ubCash_' + id), cash = ce ? Math.max(0, Number(ce.value) || 0) : 0;
    ubAct(id, async () => {
      if (c.statut !== 'ici') await upd(id, { statut: 'ici', iciLe: serverTimestamp() });
      const b = writeBatch(db);
      b.update(doc(db, 'commandes', id), { statut: 'livree', livreeLe: serverTimestamp(), cashRecu: cash, soiree: s.id, ...(paies[me.mid] != null && !c.test ? { paie: paies[me.mid] } : {}) });
      if (!c.test) {
        b.set(doc(db, 'stocks', me.mid), Object.assign({ L: increment(-(c.L || 0)), XL: increment(-(c.XL || 0)), cmd: id }, dkInc(c, -1)), { merge: true });
        b.update(doc(db, 'soirees', s.id), { livrees: increment(1) });
      }
      await b.commit(); delete ub.cash[id];
      closeSuivi(c.suivi, 'livree');
      notifyDispatch('✓ ' + me.nom + ' : ' + c.client + (c.type === 'uber' ? ' livré (Uber)' : ' remis (pick-up)') + (cash ? ' · ' + cash + ' $ cash' : ''));
    }); });
  if ($('ubDefOpen')) $('ubDefOpen').onclick = () => { ub.defOpen = true; ub.def = pickDef(); renderSoiree(); };
  if ($('ubDef')) $('ubDef').oninput = (e) => { ub.def = e.target.value; };
  if ($('ubDefX')) $('ubDefX').onclick = () => { ub.defOpen = false; renderSoiree(); };
  if ($('ubDefGo')) $('ubDefGo').onclick = () => { const a = String(ub.def || '').trim(); if (a.length < 6) { $('ubDefErr').textContent = 'Écris l’adresse complète.'; return; }
    ub.defOpen = false; ubAct('', async () => { await setDoc(doc(db, 'reglages', me.mid), Object.assign({}, myReg && myReg.uberAdr ? { uberAdr: myReg.uberAdr } : {}, { pickAdr: a.slice(0, 200) })); renderSoiree(); }).then(() => { if ($('ubDefErr') && $('ubDefErr').textContent) { ub.defOpen = true; } }); };
}

// =====================================================================
// v28 : Historique en un seul panel — total, un livreur par ligne, livraisons numérotées,
//       et (propriétaire seulement) ✏️ Modifier : Ajuster (L, XL, cash reçu) ou Annuler (test).
// =====================================================================
// Annuler : commande « annulee » (annuleTest), ne compte plus nulle part ; le stock retourne chez le livreur ; son compteur baisse de 1.
// Ajuster : nouvelles quantités / cash reçu ; la différence de stock retourne chez le livreur (ou est enlevée) ; à encaisser suit le prix si c'était du cash.
const hx = { open: null, edit: null, mode: null, L: 0, XL: 0, CASAR: 0, GRE: 0, R1800: 0, cash: 0, busy: false, err: '' };
function histoTotals() { // v43 : en bas, petit, s'ouvre au toucher
  const T = { cash: 0, int: 0, cry: 0, no: 0, coins: {}, n: 0, reste: 0 };
  (hs.rows || []).forEach((c) => { const q = payOf(c); T.cash += q.cash; T.int += q.int; T.cry += q.cry; T.no += q.no || 0; if (q.cry) T.coins[q.coin || '?'] = (T.coins[q.coin || '?'] || 0) + q.cry; });
  (hs.sum || []).forEach((r) => { T.n += r.n; T.reste += r.reste; });
  const line = (k, v, col) => '<div style="display:flex;justify-content:space-between;padding:4px 0;font-size:13px"><span>' + k + '</span><b style="color:' + col + '">' + money(v) + '</b></div>';
  const coins = Object.keys(T.coins), o = !!hs.totOpen;
  let h = '<div class="card" id="hTot" style="padding:10px 14px;cursor:pointer"><div style="display:flex;justify-content:space-between;font-size:14px"><span>📊 Total de la ' + (hs.week ? 'semaine' : 'soirée') + '</span><b>' + money(T.cash + T.int + T.cry) + ' ' + (o ? '▲' : '▼') + '</b></div>';
  if (o) h += '<div style="margin-top:8px;border-top:1px solid var(--line);padding-top:6px">' + line('🔵 Cash', T.cash, PCOL.cash) + line('🟡 EMT', T.int, PCOL.int) + line('🟣 Crypto', T.cry, PCOL.cry) +
    (T.no ? line('<span style="color:#f87171">🔴 Pas encore reçu</span>', T.no, '#f87171') : '') +
    (coins.length ? '<div class="small" style="text-align:right;color:' + PCOL.cry + '">' + coins.map((k) => esc(coinIcon(k) + k) + ' ' + money(T.coins[k])).join(' · ') + '</div>' : '') +
    '<div class="small" style="margin-top:4px">' + T.n + ' livraison' + (T.n > 1 ? 's' : '') + ' · reste ' + money(T.reste) + '</div>' +
    (hs.extra ? '<div class="small" style="margin-top:6px;white-space:pre-line">' + esc(hs.extra.trim()) + '</div>' : '') + '</div>';
  return h + '</div>';
}
function hsTags(c, nom) {
  const t = [];
  if (c.statut === 'ajout') t.push('⏳ attend ' + nom);
  if (c.type === 'uber') t.push('🚕 Uber'); else if (c.type === 'pickup') t.push('📍 pick-up');
  if (c.rabais) t.push('🏷️ rabais ' + c.rabais + ' $ · ' + String(c.rabaisRaison || '') + (c.rabaisPar ? ' (' + c.rabaisPar + ')' : ''));
  if (c.emtRef) { t.push('✓ réf. ' + refsOf(c)); const eb = emtBadge(c); if (eb) t.push(eb); } else if (c.envoyePar) t.push('✓ EMT de ' + String(c.envoyePar).trim().split(/\s+/)[0]);
  if (c.nonRecu) t.push('🔴 pas reçu');
  if (c.paieModLe && !c.chg) t.push('✏️ modifié');
  if (c.qtyAvant) t.push('✏️ quantité');
  if (c.chg) t.push('⏳ changement');
  if (c.ajoutPar) t.push('➕ ajoutée');
  if (c.vente) t.push('🛒 vente');
  if (c.dette) t.push('📒 dette');
  if (c.ajusteLe) t.push('✏️ ajustée');
  return t;
}
function hsRow(c, i, nom, owner) {
  const q = payOf(c), t = new Date(tsMs(c.livreeLe)), who = c.confirmeLe ? (c.confirmeNom ? dispName(c.confirmeNom) : nomDe(c.confirmePar || 'proprietaire')) : '';
  const parts = [[q.cash, 'cash', PCOL.cash], [q.int, 'EMT', PCOL.int], [q.cry, 'crypto' + (q.coin ? ' ' + q.coin : ''), PCOL.cry], [q.no || 0, (q.noKind === 'cry' ? 'crypto' : 'EMT') + ' pas reçu', '#f87171'], [q.dette || 0, 'dette', '#f87171']].filter((x) => x[0] > 0);
  const tot = parts.reduce((a, x) => a + x[0], 0);
  const col = parts.length === 1 ? parts[0][2] : 'var(--text)';
  const word = parts.length === 1 ? '<span style="color:' + parts[0][2] + '">' + esc(parts[0][1]) + '</span>' : parts.map((x) => '<span style="color:' + x[2] + '">' + x[0] + ' ' + esc(x[1]) + '</span>').join(' + ');
  const bar = parts.length ? (parts.length === 1 ? parts[0][2] : 'linear-gradient(' + parts.map((x, k) => x[2] + ' ' + (k * 100 / parts.length) + '% ' + ((k + 1) * 100 / parts.length) + '%').join(',') + ')') : '#4b5563';
  const tags = hsTags(c, nom), when = hs.week ? t.toLocaleDateString('fr-CA', { weekday: 'short', day: 'numeric' }) + ' ' + hm(t.getTime()) : hm(t.getTime());
  const open = hx.det === c.id;
  let h = '<div class="hsRow" data-hdet="' + c.id + '"' + (c.statut === 'ajout' ? ' style="background:rgba(245,179,1,.06)"' : '') + '><div class="hsBarC" style="background:' + bar + '"></div>' +
    '<div style="flex:1;min-width:0"><div><span class="hsNum">' + (i + 1) + '</span> <b>' + esc(c.client) + '</b> <span class="small">' + esc(qtyTxt(c)) + ' · ' + esc(when) + '</span></div>' +
    (tags.length ? '<div class="hsTg">' + tags.map((x) => '<span>' + esc(x) + '</span>').join('') + '</div>' : '') + '</div>' +
    '<div style="text-align:right;white-space:nowrap"><div class="hsAmt" style="color:' + col + '">' + money(tot) + '</div><div class="small">' + word + '</div></div></div>';
  if (c.nonRecu && c.statut === 'livree') h += '<div style="padding:0 14px 8px 28px">' + nrBtn(c) + '</div>';
  if (open) h += '<div class="hsDet">' + payHtml(q) + '<div style="text-align:left">' + addNote(c, nom, who).replace(/text-align:right/g, 'text-align:left') + '</div>' +
    (who && !c.paieModLe ? '<div class="small">✓ confirmé par ' + esc(who) + '</div>' : '') +
    '<div class="small">Cash reçu ' + money(Number(c.cashRecu) || 0) + (c.paie != null ? ' · paie ' + money(c.paie) : '') + '</div>' +
    (c.statut === 'ajout' || c.statut === 'refusee' ? (isDispatcher() ? '<button class="linkbtn" data-adel="' + c.id + '" style="color:#f87171">Retirer</button>' : '') : owner ? '<button class="btn ghost sm" style="width:auto;margin-top:6px" data-he="' + c.id + '">✏️ Modifier</button>' : '') + '</div>';
  return h;
}
function hsCss() {
  if (document.getElementById('hsCss')) return; const st2 = document.createElement('style'); st2.id = 'hsCss'; st2.textContent =
  '.hsBar{display:flex;align-items:center;gap:6px}.hsArr{width:36px;height:36px;border-radius:10px;background:var(--card2);border:1px solid var(--line);color:var(--text);font-weight:900;font-size:18px;padding:0}.hsArr:disabled{opacity:.35}' +
  '.hsDate{flex:1;text-align:center;font-weight:800;font-size:15px;position:relative;cursor:pointer}.hsDate input{position:absolute;inset:0;opacity:0;width:100%;height:100%;cursor:pointer}' +
  '.hsTog{display:flex;background:var(--card2);border:1px solid var(--line);border-radius:999px;padding:2px}.hsTog button{border:0;background:none;color:var(--muted);padding:6px 10px;border-radius:999px;font-size:12px;width:auto;margin:0}.hsTog button.on{background:#f5c518;color:#111;font-weight:800}' +
  '.hsChips{display:flex;gap:6px;overflow-x:auto;margin-top:8px}.hsChips button{flex:none;width:auto;margin:0;border:1px solid var(--line);background:var(--card2);color:var(--text);border-radius:999px;padding:5px 11px;font-size:12.5px}.hsChips button.on{background:#2a303a;border-color:#4b5563;font-weight:800}' +
  '.hsMini{display:flex;gap:10px;flex-wrap:wrap;padding:6px 14px 8px;font-size:12.5px;color:var(--muted);border-top:1px solid var(--line)}' +
  '.hsRow{display:flex;gap:10px;align-items:center;padding:9px 14px;border-top:1px solid var(--line);cursor:pointer;font-size:15px}' +
  '.hsBarC{width:4px;align-self:stretch;border-radius:4px;flex:none}.hsNum{color:var(--muted);font-size:11.5px}.hsAmt{font-weight:900;font-size:16px}' +
  '.hsTg{display:flex;gap:4px;flex-wrap:wrap;margin-top:3px}.hsTg span{font-size:11px;background:var(--card2);border:1px solid var(--line);border-radius:6px;padding:1px 6px;color:var(--text)}' +
  '.hsDet{margin:0 14px 10px 28px;background:var(--card2);border-radius:10px;padding:8px 10px;font-size:13px;line-height:1.6}' +
  '.hsDot{display:inline-block;min-width:18px;height:18px;line-height:18px;border-radius:9px;background:#ef4444;color:#fff;font-size:11px;font-weight:800;text-align:center;padding:0 5px;margin-left:2px}' +
  '.hsPop{margin-top:8px;background:#3a1517;border:1px solid #7f1d1d;color:#fca5a5;border-radius:10px;padding:8px 10px;font-size:13px;font-weight:700;cursor:pointer}' +
  '.hsAnn{padding:8px 14px;border-top:1px solid var(--line);font-size:12.5px;color:var(--muted);cursor:pointer}';
  document.head.appendChild(st2);
}
function histoPeople() {
  const all = hs.all || [], ids = [];
  all.forEach((c) => { const k = c.livreur || '?'; if (!ids.includes(k)) ids.push(k); });
  if (!ids.length) return '<div class="card small">Aucune livraison.</div>';
  const owner = canEditH(); // v38 : Wayne et MOUSSE
  return ids.map((k) => {
    const S = (hs.sum || []).find((r) => r.mid === k) || { n: 0, cash: 0, reste: 0, paieOk: true };
    const mine = all.filter((c) => (c.livreur || '?') === k), nom = esc((mine[0] && mine[0].livreurNom) || nomDe(k)), o = hx.open === k;
    const tot = mine.filter((c) => !c.test && !c.annuleTest && c.statut === 'livree').reduce((a2, c) => { const q = payOf(c); return a2 + q.cash + q.int + q.cry; }, 0);
    let h = '<div class="card" style="padding:0;overflow:hidden;margin-bottom:8px' + (o ? ';border-color:#f5b301' : '') + '"><div data-hp="' + esc(k) + '" style="display:flex;justify-content:space-between;align-items:center;padding:13px 14px;cursor:pointer"><div><b style="font-size:17px">' + nom + '</b>' + alphaTag(k) + ' <span class="small">' + S.n + ' livraison' + (S.n > 1 ? 's' : '') + '</span></div><b>' + money(tot) + ' ' + (o ? '▲' : '▼') + '</b></div>';
    if (!o) return h + '</div>';
    { const P = { cash: 0, int: 0, cry: 0 }; mine.filter((c) => !c.test && !c.annuleTest && c.statut === 'livree').forEach((c) => { const q = payOf(c); P.cash += q.cash; P.int += q.int; P.cry += q.cry; }); // v43
      h += '<div class="hsMini"><span style="color:' + PCOL.cash + '">🔵 ' + money(P.cash) + '</span><span style="color:' + PCOL.int + '">🟡 ' + money(P.int) + '</span><span style="color:' + PCOL.cry + '">🟣 ' + money(P.cry) + '</span>' +
        '<span>· à remettre <b style="color:var(--text)">' + (S.paieOk ? money(S.reste) : '?') + '</b></span>' + (S.tips ? '<span>· pourboires ' + money(S.tips) + '</span>' : '') + (S.dette ? '<span style="color:#f87171">📒 ' + money(S.dette) + '</span>' : '') + '</div>'; }
    // v55 : une livraison = 2 lignes courtes (barre de couleur, client, montant ; en petit l'heure + petits mots). Toucher = détails.
    const F = hs.f || 'tout', isAnn = (c) => c.annuleTest || c.statut === 'refusee';
    const okF = (c) => { if (F === 'tout') return true; const q = payOf(c); if (F === 'cash') return q.cash > 0; if (F === 'emt') return q.int > 0 || q.cry > 0 || (q.no || 0) > 0; return !!(c.paieModLe || c.ajoutPar || c.dette || c.nonRecu || c.qtyAvant || c.chg || c.statut === 'ajout' || c.vente); };
    const anns = mine.filter(isAnn);
    const rq = (F === 'tout' || F === 'cash') ? (hs.rems || []).filter((r) => remWho(r) === k).sort((x, y) => tsMs(x.le) - tsMs(y.le)) : []; let rj = 0; // v75
    mine.forEach((c, i) => {
      if (!isAnn(c)) while (rj < rq.length && tsMs(rq[rj].le) < cmdT(c)) h += v75RemLine(rq[rj++], k);
      if (isAnn(c) && !hs.anOpen) return;
      if (!isAnn(c) && !okF(c)) return;
      if (isAnn(c) && F !== 'tout') return;
      if (!c.test && !isAnn(c) && hx.edit !== c.id) { h += hsRow(c, i, nom, owner); return; }
      const t = new Date(tsMs(c.livreeLe)), cash = Number(c.cashRecu) || 0, enc = Number(c.encaisser) || 0;
      const who = c.confirmeLe ? (c.confirmeNom ? dispName(c.confirmeNom) : nomDe(c.confirmePar || 'proprietaire')) : '';
      const line = '<div style="flex:1;min-width:0"><div style="display:flex;justify-content:space-between;gap:8px;align-items:baseline"><div><b>' + (c.test ? '🧪' : (i + 1) + '.') + '</b> ' + esc(c.client) + ' <span class="small">· ' + esc(qtyTxt(c)) +
        (c.type === 'uber' ? ' · Uber' : c.type === 'pickup' ? ' · pick-up' : '') + (hs.week ? ' · ' + t.toLocaleDateString('fr-CA', { weekday: 'short', day: 'numeric' }) : ' · ' + hm(t.getTime())) + (c.ajusteLe ? ' · ✏️' : '') + (c.annuleTest ? ' · annulée' : '') + '</span></div>' +
        '<b style="white-space:nowrap">' + payHtml(payOf(c)) + '</b></div>' + addNote(c, nom, who) + (c.nonRecu && c.statut === 'livree' ? nrBtn(c) : '') + '</div>';
      if (c.statut === 'ajout' || c.statut === 'refusee') { h += '<div style="padding:10px 14px;border-top:1px solid var(--line);display:flex;gap:8px;align-items:center;' + (c.statut === 'refusee' ? 'opacity:.5' : 'background:rgba(245,179,1,.06)') + '">' + line + (isDispatcher() ? '<button class="linkbtn" data-adel="' + c.id + '" style="color:#f87171">Retirer</button>' : '') + '</div>'; return; }
      if (c.annuleTest) { h += '<div style="padding:10px 14px;border-top:1px solid var(--line);opacity:.45;display:flex;gap:8px;align-items:center">' + line + '<span class="small">↩️</span></div>'; return; }
      if (c.test) { h += '<div style="padding:10px 14px;border-top:1px solid var(--line);opacity:.5;display:flex;gap:8px;align-items:center">' + line + '<span class="small">🧪 test<br>effacée après 15 min</span></div>'; return; }
      if (hx.edit !== c.id) { h += '<div ' + (owner ? 'data-he="' + c.id + '" ' : '') + 'style="padding:10px 14px;border-top:1px solid var(--line);display:flex;gap:8px;align-items:center' + (owner ? ';cursor:pointer' : '') + '">' + line + '</div>'; return; }
      h += '<div style="padding:10px 14px;border-top:1px solid var(--line);background:var(--card2)"><div style="display:flex">' + line + '</div>' +
        '<div class="small" style="margin-top:4px">Cash reçu ' + money(cash) + (cash > enc ? ' (pourboire ' + money(cash - enc) + ')' : '') + (c.paie != null ? ' · paie ' + money(c.paie) : '') + '</div>' +
        '<div class="seg" style="margin:10px 0">' + [['pay', 'Paiement'], ['adj', 'Ajuster les quantités'], ['ann', 'Annuler (test)']].map((x) => '<button data-hm2="' + x[0] + '" class="' + (hx.mode === x[0] ? 'on' : '') + '">' + x[1] + '</button>').join('') + '</div>';
      if (hx.mode === 'pay') h += payEditHtml(c);
      if (hx.mode === 'adj') h += '<div style="display:flex;gap:8px"><div style="flex:1"><div class="small">L</div><input id="hxL" type="number" inputmode="numeric" min="0" value="' + hx.L + '"></div><div style="flex:1"><div class="small">XXL</div><input id="hxXL" type="number" inputmode="numeric" min="0" value="' + hx.XL + '"></div></div>' + '<div style="border:2px solid #facc15;border-radius:10px;padding:6px 8px;margin:6px 0;background:rgba(250,204,21,.05)"><div class="small">🍾 Bouteilles</div><div style="display:flex;gap:6px">' + DK.map((k) => '<div style="flex:1"><div class="small">' + DKN[k] + '</div><input id="hx' + k + '" type="number" inputmode="numeric" min="0" value="' + esc(hx[k] || 0) + '"></div>').join('') + '</div></div>' +
        '<div class="small">Cash reçu ($)</div><input id="hxCash" type="number" inputmode="numeric" min="0" value="' + hx.cash + '">' +
        '<div class="small" style="margin:4px 0 8px">Si une quantité baisse, la différence retourne chez ' + nom + ' ; si elle monte, elle est enlevée de son stock (bouteilles aussi). Le total se recalcule.</div>' +
        '<div class="two"><button class="btn ghost sm" data-hx="1">Fermer</button><button class="btn ok sm" data-hsave="' + c.id + '"' + (hx.busy ? ' disabled' : '') + '>' + (hx.busy ? '…' : 'Enregistrer') + '</button></div>';
      if (hx.mode === 'ann') h += '<div class="banner b-no" style="text-align:left">Annuler la livraison ' + (i + 1) + ' (' + esc(c.client) + ') ?<div class="small" style="color:inherit;margin-top:6px;line-height:1.6">📦 ' + esc(qtyTxt(c)) + ' retourne chez ' + nom +
        '<br>💵 ' + money(cash) + ' cash enlevé' + (c.paie != null ? '<br>💸 paie ' + money(c.paie) + ' enlevée' : '') + '<br>🔢 ne compte plus comme livraison</div></div>' +
        '<div class="two"><button class="btn ghost sm" data-hx="1">Garder</button><button class="btn red sm" data-hann="' + c.id + '"' + (hx.busy ? ' disabled' : '') + '>' + (hx.busy ? '…' : 'Oui, annuler') + '</button></div>';
      if (hx.err) h += '<div class="err">' + esc(hx.err) + '</div>';
      h += '</div>';
    });
    while (rj < rq.length) h += v75RemLine(rq[rj++], k);
    if (anns.length && F === 'tout') h += '<div class="hsAnn" data-hann2="1">⊘ ' + anns.length + ' annulée' + (anns.length > 1 ? 's' : '') + ' ' + (hs.anOpen ? '▴' : '▾') + '</div>';
    if (owner && k !== '?') h += '<div class="small" style="padding:8px 14px;border-top:1px solid var(--line)">Touche une livraison pour voir les détails. · 📦 Stock de ' + nom + ' : ' + esc(qty(st(k))) + '</div>';
    return h + '</div>';
  }).join('');
}
function bindHistoPeople() {
  const box = $('histo'); if (!box) return;
  const C = (id) => (hs.all || []).find((x) => x.id === id);
  box.querySelectorAll('[data-hp]').forEach((el) => { el.onclick = () => { hx.open = hx.open === el.dataset.hp ? null : el.dataset.hp; hx.edit = null; drawHisto(); }; });
  box.querySelectorAll('[data-he]').forEach((el) => { el.onclick = (ev) => { if (ev && ev.stopPropagation) ev.stopPropagation(); if (ev && ev.target.closest && ev.target.closest('[data-nrok],[data-nrc],[data-nrbox]')) return; const c = C(el.dataset.he); if (!c) return; Object.assign(hx, { edit: c.id, mode: 'pay', L: c.L || 0, XL: c.XL || 0, CASAR: c.CASAR || 0, GRE: c.GRE || 0, R1800: c.R1800 || 0, cash: Number(c.cashRecu) || 0, err: '' }); payInit(c); drawHisto(); }; });
  box.querySelectorAll('[data-hm2]').forEach((el) => { el.onclick = () => { hx.mode = el.dataset.hm2; hx.err = ''; drawHisto(); }; });
  box.querySelectorAll('[data-hdet]').forEach((el) => { el.onclick = (ev) => { if (ev && ev.target.closest && ev.target.closest('[data-nrok],[data-nrc],[data-nrbox],[data-nrnom],[data-nrgo],[data-nrx],input,button')) return; hx.det = hx.det === el.dataset.hdet ? null : el.dataset.hdet; drawHisto(); }; });
  box.querySelectorAll('[data-hann2]').forEach((el) => { el.onclick = () => { hs.anOpen = !hs.anOpen; drawHisto(); }; });
  box.querySelectorAll('[data-hx]').forEach((el) => { el.onclick = () => { hx.edit = null; hx.mode = null; drawHisto(); }; });
  [['hxL', 'L'], ['hxXL', 'XL'], ['hxCash', 'cash']].concat(DK.map((k) => ['hx' + k, k])).forEach(([id, k]) => { if ($(id)) $(id).oninput = (e) => { hx[k] = e.target.value; }; });
  const run = async (fn) => { if (hx.busy || !canEditH()) return; hx.busy = true; hx.err = ''; drawHisto();
    try { await fn(); hx.edit = null; hx.mode = null; hx.busy = false; await loadHisto(); } catch (e) { hx.busy = false; hx.err = msg(e); drawHisto(); } };
  bindPayEdit(C, run);
  box.querySelectorAll('[data-hann]').forEach((el) => { el.onclick = () => { const c = C(el.dataset.hann); if (!c) return; run(async () => {
    const bt = writeBatch(db);
    bt.update(doc(db, 'commandes', c.id), { statut: 'annulee', annuleTest: true, annuleLe: serverTimestamp(), annulePar: myMid() });
    if (c.livreur) {
      bt.set(doc(db, 'stocks', c.livreur), Object.assign({ L: increment(c.L || 0), XL: increment(c.XL || 0) }, dkInc(c, 1)), { merge: true });
      bt.set(doc(collection(db, 'mouvements')), { ...dkPick(c), de: 'annulation', vers: c.livreur, L: c.L || 0, XL: c.XL || 0, type: 'annulation', client: c.client || '', cmd: c.id, par: myMid(), le: serverTimestamp() });
    }
    const promo = await v92Promo(bt, c); // v92 : l'« autre chose » devient la livraison
    if (c.soiree && !promo) bt.update(doc(db, 'soirees', c.soiree), { livrees: increment(-1) });
    await bt.commit(); }); }; });
  box.querySelectorAll('[data-hsave]').forEach((el) => { el.onclick = () => { const c = C(el.dataset.hsave); if (!c) return;
    const L = Math.round(Number(hx.L)), XL = Math.round(Number(hx.XL)), cash = Math.round(Number(hx.cash));
    const nk = {}; DK.forEach((k) => { nk[k] = Math.round(Number(hx[k]) || 0); });
    if (DK.some((k) => !(nk[k] >= 0))) { hx.err = 'Les bouteilles ne peuvent pas être négatives.'; return drawHisto(); }
    const nkS = DK.reduce((a, k) => a + nk[k], 0);
    if (!(L >= 0 && XL >= 0 && L + XL + nkS > 0)) { hx.err = 'Mets au moins 1 produit (sinon, annule la livraison).'; return drawHisto(); }
    if (!(cash >= 0)) { hx.err = 'Écris le cash reçu.'; return drawHisto(); }
    if (c.livreur) { const have = st(c.livreur), needL = L - (c.L || 0), needXL = XL - (c.XL || 0);
      if ((needL > 0 && needL > (have.L || 0)) || (needXL > 0 && needXL > (have.XL || 0)) || DK.some((k) => nk[k] - (c[k] || 0) > 0 && nk[k] - (c[k] || 0) > (have[k] || 0))) { hx.err = nomDe(c.livreur) + ' n’a pas assez de stock pour ça (il a ' + qty(have) + '). Donne-lui du stock d’abord.'; return drawHisto(); } }
    run(async () => {
      const dL = (c.L || 0) - L, dXL = (c.XL || 0) - XL, bt = writeBatch(db);
      const dk = {}; DK.forEach((k) => { dk[k] = (c[k] || 0) - nk[k]; }); const dkAny = DK.some((k) => dk[k]);
      const pr = prive[c.id] || null, pL = (pr && pr.prixL) || cfg.prixL, pXL = (pr && pr.prixXL) || cfg.prixXL, dPrix = -(dL * pL + dXL * pXL + DK.reduce((a, k) => a + dk[k] * DKP[k], 0));
      const d = { L, XL, cashRecu: cash, ajusteLe: serverTimestamp(), ajustePar: myMid() };
      DK.forEach((k) => { if (nk[k] || c[k]) d[k] = nk[k]; });
      if ((c.encaisser || 0) > 0 && dPrix) d.encaisser = Math.max(0, (c.encaisser || 0) + dPrix);
      bt.update(doc(db, 'commandes', c.id), d);
      if (dL || dXL || dkAny) {
        if (c.livreur) {
          bt.set(doc(db, 'stocks', c.livreur), Object.assign({ L: increment(dL), XL: increment(dXL) }, dkInc(dk, 1)), { merge: true });
          // Un mouvement par sens : ce qui retourne chez le livreur, ce qui est enlevé de son stock.
          const back = { L: Math.max(0, dL), XL: Math.max(0, dXL) }, out = { L: Math.max(0, -dL), XL: Math.max(0, -dXL) };
          DK.forEach((k) => { back[k] = Math.max(0, dk[k]); out[k] = Math.max(0, -dk[k]); });
          const sm = (o) => o.L + o.XL + DK.reduce((a, k) => a + o[k], 0);
          if (sm(back)) bt.set(doc(collection(db, 'mouvements')), { ...dkPick(back), de: 'ajustement', vers: c.livreur, L: back.L, XL: back.XL, type: 'ajustement', client: c.client || '', cmd: c.id, par: myMid(), le: serverTimestamp() });
          if (sm(out)) bt.set(doc(collection(db, 'mouvements')), { ...dkPick(out), de: c.livreur, vers: 'ajustement', L: out.L, XL: out.XL, type: 'ajustement', client: c.client || '', cmd: c.id, par: myMid(), le: serverTimestamp() });
        }
        try { const sp = await getDoc(doc(db, 'cmdPrive', c.id)); if (sp.exists()) bt.update(doc(db, 'cmdPrive', c.id), { total: (sp.data().total || 0) + dPrix }); } catch (e) {}
      }
      await bt.commit(); });
  }; });
}

// v29 : écrire à un livreur depuis Équipe (propriétaire) — ouvre sa conversation dans En direct.
function openDmWith(mid) {
  setTab('direct'); dm.open = mid; drawDm();
  setTimeout(() => { const el = $('dmCard'); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' }); if ($('dmTxt')) $('dmTxt').focus(); }, 250);
}

// =====================================================================
// v30 : commandes test (le nom du client contient « test »)
// =====================================================================
// La commande marche comme une vraie (étiquette 🧪 TEST), mais à la livraison : pas de stock enlevé, pas de compteur,
// pas de paie, et elle ne compte dans aucun total (résumés, bulle 💰, historique). Elle reste visible en gris dans
// l'historique, puis le propriétaire ou MOUSSE l'efface toute seule 15 minutes après (commande + montants + lien client).
const isTestName = (n) => /^test$/i.test(String(n || '').trim()) || (String(n || '').match(/(^|[^\p{L}\p{N}])test\d*(?![\p{L}])/giu) || []).length >= 2; // v51 : « test » tout seul, ou le mot « test » écrit 2 fois
// v128 : username Snapchat du client (commandes du site). Gardé dans cmdPrive : le livreur ne l’a jamais (prive est vide chez lui).
function snapTag(c) { const sn = c && ((prive[c.id] || (hs.prv && hs.prv[c.id]) || {}).snap); return sn ? '<div style="display:inline-block;margin:4px 4px 4px 0;padding:3px 10px;border-radius:999px;background:#facc15;color:#111;font-size:13px;font-weight:800">👻 ' + esc(sn) + '</div>' : ''; }
function testTag(c) { return (c && c.source === 'site' ? '<div style="display:inline-block;margin:4px 4px 4px 0;padding:3px 10px;border-radius:999px;background:#1e3a8a;color:#bfdbfe;font-size:13px;font-weight:700">🌐 SITE ' + esc(c.siteCmd || '') + '</div>' + snapTag(c) : '') + (c && c.test ? '<div style="display:inline-block;margin:4px 0;padding:3px 10px;border-radius:999px;background:#3a2a05;color:#fcd34d;font-size:13px;font-weight:700">🧪 TEST — ne compte pas</div>' : ''); }
let testSweepOn = false;
async function sweepTests() {
  if (!me || !(isOwner() || me.role === 'complet')) return;
  try {
    const qs = await getDocs(query(collection(db, 'commandes'), where('test', '==', true)));
    const lim = Date.now() - 15 * 60000, b = writeBatch(db); let n = 0;
    qs.forEach((d) => { const c = d.data(); const t = tsMs(c.livreeLe || c.annuleLe);
      if (['livree', 'annulee'].includes(c.statut) && t < lim && n < 150) {
        b.delete(d.ref); b.delete(doc(db, 'cmdPrive', d.id)); if (c.suivi) b.delete(doc(db, 'suivi', c.suivi)); n++; } });
    if (n) await b.commit();
  } catch (e) { console.warn('tests', e); }
}
function startTestSweep() { if (testSweepOn) return; testSweepOn = true; setTimeout(sweepTests, 5000); setInterval(sweepTests, 60000); setTimeout(detteSweep, 7000); setInterval(detteSweep, 60000); }

// v31 : check-in de Samuel (mode Uber) — 2 adresses : d'où partent les Uber + où les clients viennent chercher (pick-up).
// Pré-remplies avec celles de la dernière fois (reglages/{mid} : uberAdr, pickAdr).
function ciUberPre() {
  if (!ci.pre && myReg) { ci.pre = true;
    if (!ci.q && myReg.uberAdr) ci.q = myReg.uberAdr;
    if (ci.pickQ == null) ci.pickQ = myReg.pickAdr || '';
    if (ci.same == null) ci.same = !myReg.pickAdr || !myReg.uberAdr || myReg.pickAdr === myReg.uberAdr;
  }
  if (ci.same == null) ci.same = true;
  return '';
}
function ciPickHtml() {
  return '<p class="small" style="margin:14px 0 4px"><b style="color:var(--text)">2. Où les clients viennent chercher (pick-up) ?</b></p>' +
    '<label class="chk"><input type="checkbox" id="ciSame" ' + (ci.same ? 'checked' : '') + '> Même adresse que les Uber</label>' +
    (ci.same ? '' : '<input id="ciPick" placeholder="Adresse de pick-up avec code postal" autocomplete="off" value="' + esc(ci.pickQ || '') + '">') +
    '<p class="small" style="margin-top:0">Gardée pour la prochaine fois. Tu peux la changer pour un seul pick-up plus tard.</p>';
}

// v32 : la quantité en grosses cases de couleur (L bleu, XL mauve) sur la commande du livreur.
function qtyChips(c) {
  const box = (n, f, bg) => '<div style="flex:1;border-radius:14px;padding:10px 6px;text-align:center;background:' + bg + '"><div style="font-size:30px;font-weight:900;line-height:1">' + n + '</div><div style="font-size:15px;font-weight:700;margin-top:2px">' + f + '</div></div>';
  const h = (c.L ? box(c.L, 'L', '#16324f') : '') + (c.XL ? box(c.XL, 'XL', '#3b2350') : '');
  return h ? '<div style="display:flex;gap:8px;margin:10px 0">' + h + '</div>' : '';
}

// =====================================================================
// v35 : Crypto (comme EMT) + « confirmé par » qui et quand
// =====================================================================
// Crypto : mode « cry » (payé avant, le dispatch confirme). À la confirmation, le dispatch doit choisir la crypto
// (BTC, ETH, USDT, SOL ou Autre écrit) → commandes.crypto. À chaque confirmation EMT / crypto :
// commandes.confirmePar / confirmeNom / confirmeLe, affichés sur la commande et dans l'historique.
const COINS = [['BTC', '₿ BTC'], ['ETH', 'Ξ ETH'], ['USDT', '💲 USDT'], ['SOL', '◎ SOL'], ['autre', 'Autre']];
const cry = { id: null, kind: null, coin: null, autre: '', err: '', ok: null };
const coinOf = (k, a) => (k === 'autre' ? String(a || '').trim().toUpperCase().slice(0, 12) : k || '');
const needCoin = (c) => (c.demandePaie ? ['cry', 'mixc'].includes(c.demandePaie.mode) : (prive[c.id] && ['cry', 'mixc'].includes(prive[c.id].mode)) || ['cry', 'mixc'].includes(c.paieMode));
const payWord = (c) => (needCoin(c) ? 'Crypto' : 'EMT');
function cryBox() {
  return '<div class="msgc" style="margin:8px 0;border:2px solid #8b5cf6"><div style="font-weight:800;margin-bottom:6px">Quelle crypto ? <span class="small">(obligatoire)</span></div><div class="seg">' +
    COINS.map((x) => '<button data-ck="' + x[0] + '" class="' + (cry.coin === x[0] ? 'on' : '') + '">' + x[1] + '</button>').join('') + '</div>' +
    (cry.coin === 'autre' ? '<input id="cryA" placeholder="Laquelle ? (ex. LTC)" value="' + esc(cry.autre) + '">' : '') +
    '<div class="err">' + esc(cry.err) + '</div><div class="two"><button class="btn ghost" data-fa="cryX">Annuler</button><button class="btn ok" data-fa="cryGo">✓ Confirmer</button></div></div>';
}
function confLine(c) {
  if (!c.confirmeLe) return '';
  const qui = c.confirmeNom ? dispName(c.confirmeNom) : nomDe(c.confirmePar || 'proprietaire');
  const t = hm(tsMs(c.confirmeLe));
  if (c.crypto || c.paieMode === 'cry') return '<div style="font-size:13px;margin-top:4px;color:#c4b5fd">🟣 Crypto reçu' + (c.crypto ? ' · <b>' + esc(c.crypto) + '</b>' : '') + ' · confirmé par <b>' + esc(qui) + '</b> à ' + t + '</div>';
  if (c.paieMode === 'cash') return '<div style="font-size:13px;margin-top:4px;color:#86efac">💵 Cash · confirmé par <b>' + esc(qui) + '</b> à ' + t + '</div>';
  return '<div style="font-size:13px;margin-top:4px;color:#fcd34d">📲 EMT reçu · confirmé par <b>' + esc(qui) + '</b> à ' + t + '</div>';
}

// =====================================================================
// v36 : Historique — comment chaque livraison a été payée (montants, couleurs de l'app) + total crypto
// =====================================================================
const PCOL = { cash: '#60a5fa', int: '#fcd34d', cry: '#c4b5fd' };
const coinIcon = (k) => ({ BTC: '₿ ', ETH: 'Ξ ', USDT: '💲 ', SOL: '◎ ' }[k] || '');
function payOf(c) {
  let p = (hs.prv && hs.prv[c.id]) || prive[c.id] || {};
  if (c.chgRep === 'ok' && p.next && p.next.mode === c.paieMode) p = Object.assign({}, p, p.next); // v40
  const mode = c.paieMode || p.mode || ((c.encaisser || 0) > 0 ? 'cash' : 'int');
  const total = p.total || ((c.L || 0) * cfg.prixL + (c.XL || 0) * cfg.prixXL + dkTot(c) + (c.frais || 0));
  const cash = Number(c.cashRecu) || 0;
  const int = mode === 'int' ? total : mode === 'mix3' ? (p.interac || 0) : mode === 'mix' ? (p.interac != null ? p.interac : Math.max(0, total - (c.encaisser || 0))) : 0;
  const cryv = mode === 'cry' ? total : mode === 'mix3' ? (p.cryPart || 0) : mode === 'mixc' ? (p.cryPart != null ? p.cryPart : Math.max(0, total - (c.encaisser || 0))) : 0;
  // v37 : « paie plus tard » (dette) — pas encaissé : on le montre à part, il ne compte pas dans les totaux
  if (c.dette) return { cash, int: 0, cry: 0, coin: '', dette: Math.max(0, (mode === 'cash' ? (c.encaisser || total) : total) - cash) };
  if (c.nonRecu) return { cash, int: 0, cry: 0, coin: c.crypto || p.crypto || '', no: int + cryv, noKind: cryv ? 'cry' : 'int' }; // v41
  return { cash, int, cry: cryv, coin: c.crypto || p.crypto || '', carte: !!(c.carte || p.carte), pad: Math.min(int, Number(p.padPart) || 0) }; // v87 · v103 : pad = partie PAD comprise dans int : carte (Stripe, site) = prépayé, affiché 💳
}
function payHtml(q) {
  const parts = [];
  if (q.cash) parts.push('<span style="color:' + PCOL.cash + '">🔵 ' + money(q.cash) + '</span>');
  if (q.int - (q.pad || 0)) parts.push('<span style="color:' + PCOL.int + '">' + (q.carte ? '💳 ' + money(q.int) + ' carte' : '🟡 ' + money(q.int - (q.pad || 0))) + '</span>');
  if (q.pad) parts.push('<span style="color:#e5e7eb">🧾 ' + money(q.pad) + ' PAD</span>'); // v103
  if (q.cry) parts.push('<span style="color:' + PCOL.cry + '">🟣 ' + money(q.cry) + (q.coin ? ' ' + esc(q.coin) : '') + '</span>');
  if (q.no) parts.push('<span style="color:#f87171">🔴 ' + money(q.no) + ' ' + (q.noKind === 'cry' ? 'crypto' : 'EMT') + ' pas reçu</span>');
  if (q.dette) parts.push('<span style="color:#f87171">📒 ' + money(q.dette) + ' dette</span>');
  return parts.join(' + ') || '<span class="small">0 $</span>';
}

// =====================================================================
// v38 : Historique — Wayne ET MOUSSE peuvent modifier : changer le paiement (Cash / EMT / Crypto / Mélange),
//       ajuster L / XL, annuler (test). Le changement de paiement est noté « paiement modifié par X ».
// =====================================================================
// Mélange = une partie cash + le reste en EMT (mode « mix ») ou en crypto (mode « mixc », cmdPrive.cryPart).
const canEditH = () => isOwner() || (me && me.role === 'complet');
const pe = { mode: 'cash', cash: 0, reste: 'int', coin: null, autre: '', env: '' };
function payTotal(c) { const p = (hs.prv && hs.prv[c.id]) || prive[c.id] || {}; return p.total || ((c.L || 0) * cfg.prixL + (c.XL || 0) * cfg.prixXL + dkTot(c) + (c.frais || 0)); }
// v101 : « Changer le paiement » = la même case en mots-clés que la nouvelle commande (cash, emt, crypto, reçu, les 3 ensemble).
function payInit(c) {
  const q = payOf(c), t = [];
  if (q.cash) t.push(q.cash + ' cash');
  if (c.nonRecu) { if (q.no) t.push(q.no + (q.noKind === 'cry' ? ' crypto' : ' emt')); }
  else { if (q.int) t.push(q.int + ' emt'); if (q.cry) t.push(q.cry + ' crypto'); if (q.int || q.cry) t.push('recu'); }
  pe.txt = t.join(' ') || payTotal(c) + ' cash'; pe.refs = ['']; pe.P = null;
}
function peParse(c) { pe.P = nfParse({ payTxt: pe.txt, base: payTotal(c), exact: true }); return pe.P; }
function peStatus(c) {
  const r = peParse(c); let h = '<div style="margin:6px 0 2px">';
  if (r.cash) h += nfChip('#1e3a5f', '#93c5fd', '💵 ' + r.cash + ' $ cash');
  if (r.emt) h += nfChip('#4a3b12', '#fde68a', '📲 ' + r.emt + ' $ EMT · ' + (r.recu ? '✓ reçu' : '⏳ pas reçu'));
  if (r.cry) h += nfChip('#3b2350', '#c4b5fd', '🟣 ' + r.cry + ' $ crypto · ' + (r.recu ? '✓ reçu' : '⏳ pas reçu'));
  h += '</div>';
  if (r.ok && r.emt && r.recu && !c.emtRef) h += '<div class="small" style="margin-top:4px"><b style="color:var(--text)">N° de réf. de l’EMT</b> (obligatoire)</div>' + pe.refs.map((v, i) => '<div class="crow" style="margin:4px 0"><input data-peref="' + i + '" id="peRef' + i + '" value="' + esc(v || '') + '" placeholder="Ex. CA7K2QM9XP" autocapitalize="characters" autocomplete="off" spellcheck="false" style="font-family:ui-monospace,Menlo,monospace"><button class="btn sm ghost" type="button" data-paste="peRef' + i + '" style="width:auto">📋</button>' + (i ? '<button class="btn sm ghost" type="button" data-perefx="' + i + '" style="width:auto;color:#f87171">✕</button>' : '') + '</div>').join('') + '<button class="btn ghost sm" type="button" id="peRefAdd" style="border-style:dashed;margin-bottom:6px">＋ Un autre n° de réf.</button>';
  if (r.ok && (r.emt || r.cry) && !r.recu) h += '<div class="small" style="color:#fca5a5;line-height:1.5">Sans « reçu » : la livraison va montrer 🔴 pas reçu, et ça ne compte pas dans les totaux tant que quelqu’un ne touche pas « ✓ reçu ».</div>';
  h += r.ok ? '<div class="small" style="margin:4px 0;color:var(--cash);font-weight:700">✓ ' + r.sum + ' $ = total</div>' : '<div class="small" style="margin:4px 0;color:var(--danger);font-weight:700">' + esc(r.err) + '</div>';
  return h;
}
function payEditHtml(c) {
  const tot = payTotal(c);
  return '<div style="font-weight:800;margin-bottom:4px">Changer le paiement · total ' + money(tot) + '</div>' +
    '<input id="peTxt" value="' + esc(pe.txt || '') + '" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="ex. 100 cash 50 emt recu" style="font-size:18px;font-weight:800">' +
    '<div class="small">Mots : cash · emt · crypto · reçu — ex. « 100 cash 30 emt 20 crypto recu »</div><div id="peV">' + peStatus(c) + '</div>' +
    '<div class="two" style="margin-top:8px"><button class="btn ghost sm" data-hx="1">Fermer</button><button class="btn ok sm" data-psave="' + c.id + '"' + (hx.busy ? ' disabled' : '') + '>' + (hx.busy ? '…' : 'Enregistrer') + '</button></div>';
}
function peBind(c) {
  const v = $('peV'); if (!v) return;
  v.querySelectorAll('[data-peref]').forEach((el) => { el.oninput = () => { pe.refs[+el.dataset.peref] = el.value; }; });
  v.querySelectorAll('[data-perefx]').forEach((el) => { el.onclick = () => { pe.refs.splice(+el.dataset.perefx, 1); v.innerHTML = peStatus(c); peBind(c); }; });
  if ($('peRefAdd')) $('peRefAdd').onclick = () => { pe.refs.push(''); v.innerHTML = peStatus(c); peBind(c); };
}
function bindPayEdit(C, run) {
  const box = $('histo'); if (!box) return;
  const c0 = C(hx.edit);
  if ($('peTxt') && c0) { $('peTxt').oninput = (e) => { pe.txt = e.target.value; const v = $('peV'); if (v) { v.innerHTML = peStatus(c0); peBind(c0); } }; peBind(c0); }
  box.querySelectorAll('[data-psave]').forEach((el) => { el.onclick = async () => { const c = C(el.dataset.psave); if (!c) return;
    const tot = payTotal(c), P = peParse(c);
    if (!P.ok) { hx.err = P.err; return drawHisto(); }
    const mode = P.mode, recu = mode === 'cash' || P.recu, coin = (mode === 'cry' || mode === 'mixc' || mode === 'mix3') && recu ? (c.crypto || '') : '';
    let R = [];
    if (recu && P.emt && !c.emtRef) {
      R = (pe.refs || []).map(normRef).filter(Boolean);
      if (!R.length) { hx.err = 'Écris le n° de réf. de l’EMT.'; return drawHisto(); }
      if (new Set(R).size !== R.length) { hx.err = 'Le même n° de réf. est écrit 2 fois.'; return drawHisto(); }
      for (const x of R) { const bad = await refCheck(x); if (bad) { hx.err = bad; return drawHisto(); } }
    }
    const needEnv = R.length > 0, env = R[0] || '';
    const cash = mode === 'cash' ? Math.max(tot, Number(c.cashRecu) || 0) : P.cash;
    const enc = mode === 'cash' ? tot : P.cash;
    const pv = { total: tot, mode, cash: enc, interac: P.emt, cryPart: P.cry, crypto: coin || null };
    // v40 : si le livreur a PLUS de cash à remettre qu'avant, il doit confirmer qu'il l'a reçu.
    const ask = c.livreur && c.livreur !== myMid() && c.statut === 'livree' && (mode !== (c.paieMode || payOld(c)) || cash !== (Number(c.cashRecu) || 0)); // v42 : toujours l'accord du livreur
    run(async () => {
      const b = writeBatch(db), mod = Object.assign({ paieModPar: myMid(), paieModNom: me.nom || OWNER, paieModLe: serverTimestamp() }, needEnv ? { emtRef: env } : {}, ask ? {} : { nonRecu: !recu },
        !ask && recu && c.nonRecu && mode !== 'cash' ? { confirmePar: myMid(), confirmeNom: me.nom || OWNER, confirmeLe: serverTimestamp() } : {}, R.length > 1 ? { emtRefs2: R.slice(1) } : {});
      R.forEach((x) => refSet(b, x, c)); // v63 / v101 : plusieurs n° de réf.
      if (ask) {
        b.update(doc(db, 'commandes', c.id), Object.assign({ chg: { paieMode: mode, cashRecu: cash, encaisser: enc, crypto: coin || null, avant: Number(c.cashRecu) || 0, nonRecu: !recu }, chgRep: null, aValider: true }, mod));
        b.set(doc(db, 'cmdPrive', c.id), { next: pv }, { merge: true });
      } else {
        b.update(doc(db, 'commandes', c.id), Object.assign({ paieMode: mode, cashRecu: cash, encaisser: enc, crypto: coin || null, chg: null, chgRep: null, aValider: false }, mod));
        b.set(doc(db, 'cmdPrive', c.id), Object.assign(pv, { next: null, recu }), { merge: true });
      }
      await b.commit(); if (!ask) detteSweep();
      if (ask) notifyMsg(c.livreur, '💳 ' + (me.nom || OWNER) + ' change le paiement de ' + c.client + ' : ' + payWord2(mode, cash) + '. Ouvre l’app pour dire si tu es d’accord.');
    });
  }; });
}

// =====================================================================
// v39 : le dispatch (Wayne, MOUSSE, lost en dispatch) change le paiement d'une commande en cours
// =====================================================================
// « 💳 Changer le paiement » dans la fiche : Cash / EMT / Crypto / Mélange (+ case « déjà reçu », crypto obligatoire si reçu).
// Le livreur voit tout de suite sa commande changer (bloquée si pas reçu) et reçoit une notification.
const lp = { id: null, mode: 'cash', cash: 0, rest: 'int', coin: null, autre: '', recu: false, err: '' };
function lpTotal(c) { const p = prive[c.id] || {}; return p.total || ((c.L || 0) * cfg.prixL + (c.XL || 0) * cfg.prixXL + dkTot(c) + (c.frais || 0)); }
// =====================================================================
// v103 : ✏️ Modifier une livraison en cours (dispatch) — L/XL + paiement (mêmes mots-clés que la nouvelle commande).
//        S'applique tout de suite ; le livreur reçoit une notification + une carte « Commande changée ». Bloqué si pas assez de stock sur lui.
// =====================================================================
const md = { id: null, L: 0, XL: 0, payTxt: '', refs: [''], padRef: '', err: '', busy: false };
function mdTxtOf(c) { const q = payOf(c), t = []; if (q.cash || (c.encaisser || 0) > 0) t.push((c.encaisser || q.cash) + ' cash'); const e = (q.int || 0) - (q.pad || 0); if (e) t.push(e + ' emt'); if (q.pad) t.push(q.pad + ' pad'); if (q.cry) t.push(q.cry + ' crypto'); if ((e || q.cry) && !c.bloque) t.push('recu'); return t.join(' ') || (c.encaisser || 0) + ' cash'; }
function mdParse(c) { return nfParse({ payTxt: md.payTxt, L: md.L, XL: md.XL, rab: null }); }
function mdStock(c) { if (!c.livreur) return ''; const s0 = st(c.livreur); return (md.L > (s0.L || 0) || md.XL > (s0.XL || 0)) ? '⛔ ' + (c.livreurNom || nomDe(c.livreur)) + ' n’a que ' + (s0.L || 0) + ' L · ' + (s0.XL || 0) + ' XXL sur lui' : ''; }
function mdStatus(c) {
  const r = mdParse(c), sk = mdStock(c); let h = '<div style="margin:6px 0 2px">';
  if (r.cash) h += nfChip('#1e3a5f', '#93c5fd', '💵 ' + r.cash + ' $ cash');
  if (r.emt) h += nfChip('#4a3b12', '#fde68a', '📲 ' + r.emt + ' $ EMT · ' + (r.recu ? '✓ reçu' : '⏳ à recevoir'));
  if (r.pad) h += nfChip('#374151', '#e5e7eb', '🧾 ' + r.pad + ' $ PAD');
  if (r.cry) h += nfChip('#3b2350', '#c4b5fd', '🟣 ' + r.cry + ' $ crypto · ' + (r.recu ? '✓ reçu' : '⏳ à recevoir'));
  h += '</div>';
  const oldR = String(c.emtRef || ''), oldP = String(c.padRef || '');
  if (r.ok && r.emt && r.recu && !oldR) h += '<div class="small"><b style="color:var(--text)">N° de réf. de l’EMT</b></div>' + md.refs.map((v, i) => '<input data-mdref="' + i + '" value="' + esc(v || '') + '" placeholder="Ex. CA7K2QM9XP" autocapitalize="characters" autocomplete="off" spellcheck="false" style="font-family:ui-monospace,Menlo,monospace;margin:3px 0">').join('') + '<button class="btn ghost sm" type="button" data-fa="mdRefAdd" style="border-style:dashed">＋ Un autre n° de réf.</button>';
  if (r.ok && r.pad && !oldP) { const pv = padParse(md.padRef); h += '<div class="small"><b style="color:var(--text)">N° de réf. PAD</b> (ex. DEC101654)</div><input id="mdPad" value="' + esc(md.padRef) + '" placeholder="DEC101654" autocapitalize="characters" autocomplete="off" spellcheck="false" style="font-family:ui-monospace,Menlo,monospace"><div class="small" id="mdPadV" style="color:' + (pv.ok ? 'var(--cash)' : 'var(--danger)') + '">' + (md.padRef ? esc(pv.ok ? '✓ ' + pv.txt : pv.err) : '') + '</div>'; }
  h += r.ok ? '<div class="small" style="color:var(--cash);font-weight:700">✓ ' + r.sum + ' $ = prix ' + qtyTxt({ L: md.L, XL: md.XL }) + (r.frais ? ' · 🚗 +' + r.frais + ' $ de frais pour le livreur' : '') + '</div>' : (r.empty ? '' : '<div class="small" style="color:var(--danger);font-weight:700">' + esc(r.err) + '</div>');
  if (sk) h += '<div class="small" style="color:var(--danger);font-weight:700;margin-top:4px">' + esc(sk) + '</div>';
  else if (c.livreur) h += '<div class="small" style="margin-top:4px">' + esc(c.livreurNom || nomDe(c.livreur)) + ' a ' + (st(c.livreur).L || 0) + ' L · ' + (st(c.livreur).XL || 0) + ' XXL sur lui ✓</div>';
  return h;
}
function mdHtml(c) {
  return '<div class="msgc" style="margin:8px 0;border:2px solid #60a5fa"><div style="font-weight:800">✏️ Modifier · ' + esc(c.client || '') + '</div>' +
    '<div class="step" style="margin:6px 0">L <button data-fa="mdL-">−</button><b style="min-width:22px;text-align:center;display:inline-block">' + md.L + '</b><button data-fa="mdL+">+</button> &nbsp; XXL <button data-fa="mdX-">−</button><b style="min-width:22px;text-align:center;display:inline-block">' + md.XL + '</b><button data-fa="mdX+">+</button></div>' +
    '<div class="small">Comment le client paie ?</div><input id="mdPayTxt" value="' + esc(md.payTxt) + '" autocomplete="off" autocapitalize="off" spellcheck="false" style="font-size:18px;font-weight:800"><div id="mdV">' + mdStatus(c) + '</div>' +
    '<div class="err">' + esc(md.err) + '</div><div class="two"><button class="btn ghost" data-fa="mdX">Annuler</button><button class="btn ok" data-fa="mdGo"' + (md.busy ? ' disabled' : '') + '>Enregistrer</button></div></div>';
}
function mdBind(c) {
  const v = $('mdV'); if (!v || !c) return;
  if ($('mdPayTxt')) $('mdPayTxt').oninput = (e) => { md.payTxt = e.target.value; v.innerHTML = mdStatus(c); mdBind(c); };
  v.querySelectorAll('[data-mdref]').forEach((el) => { el.oninput = () => { md.refs[+el.dataset.mdref] = el.value; }; });
  if ($('mdPad')) $('mdPad').oninput = (e) => { md.padRef = e.target.value; const pv = padParse(md.padRef), o = $('mdPadV'); if (o) { o.textContent = md.padRef ? (pv.ok ? '✓ ' + pv.txt : pv.err) : ''; o.style.color = pv.ok ? 'var(--cash)' : 'var(--danger)'; } };
  v.querySelectorAll('[data-fa="mdRefAdd"]').forEach((el) => { el.onclick = (ev) => { ev.stopPropagation(); md.refs.push(''); v.innerHTML = mdStatus(c); mdBind(c); }; });
}
async function mdAct(c, a) {
  if (a === 'mdOpen') { if (md.id === c.id) { md.id = null; return renderFocus(); } Object.assign(md, { id: c.id, L: c.L || 0, XL: c.XL || 0, payTxt: mdTxtOf(c), refs: [''], padRef: '', err: '', busy: false }); return renderFocus(); }
  if (a === 'mdX') { md.id = null; return renderFocus(); }
  if (a === 'mdRefAdd') { md.refs.push(''); return renderFocus(); }
  if (/^md[LX][+-]$/.test(a)) { const k = a[2] === 'L' ? 'L' : 'XL'; md[k] = Math.max(0, md[k] + (a[3] === '+' ? 1 : -1)); md.err = ''; return renderFocus(); }
  if (a !== 'mdGo' || md.busy) return;
  const P = mdParse(c), sk = mdStock(c);
  if (!(md.L + md.XL > 0)) { md.err = 'Il faut au moins 1 L ou 1 XXL.'; return renderFocus(); }
  if (!P.ok) { md.err = P.err; return renderFocus(); }
  if (sk) { md.err = sk; return renderFocus(); }
  const mode = P.mode, recu = mode === 'cash' || P.recu;
  let R = [], PR = '';
  if (recu && P.emt && !c.emtRef) { R = md.refs.map(normRef).filter(Boolean); if (!R.length) { md.err = 'Écris le n° de réf. de l’EMT.'; return renderFocus(); }
    for (const x of R) { const bad = await refCheck(x); if (bad) { md.err = bad; return renderFocus(); } } }
  if (P.pad && !c.padRef) { const pv = padParse(md.padRef); if (!pv.ok) { md.err = 'N° de réf. PAD : ' + pv.err.replace('❌ ', ''); return renderFocus(); } PR = pv.R; const bad = await refCheck(PR); if (bad) { md.err = bad; return renderFocus(); } }
  const tot = P.sum, enc = mode === 'cash' ? tot : (mode === 'mix' || mode === 'mixc' || mode === 'mix3') ? P.cash : 0;
  const avant = qtyTxt(c) + ' · ' + mdTxtOf(c), apres = qtyTxt({ L: md.L, XL: md.XL }) + ' · ' + String(md.payTxt).trim();
  md.busy = true; renderFocus();
  try {
    const b = writeBatch(db);
    b.update(doc(db, 'commandes', c.id), Object.assign({ L: md.L, XL: md.XL, frais: P.frais, paieMode: mode, encaisser: enc, bloque: !recu, paye: recu && enc === 0, demandePaie: null,
      paieModPar: myMid(), paieModNom: me.nom || OWNER, paieModLe: serverTimestamp(), modDisp: { avant, apres, par: me.nom || OWNER, le: Date.now() } },
      recu && mode !== 'cash' ? { confirmePar: myMid(), confirmeNom: me.nom || OWNER, confirmeLe: serverTimestamp() } : {}, R.length ? { emtRef: R[0] } : {}, R.length > 1 ? { emtRefs2: R.slice(1) } : {}, PR ? { padRef: PR } : {}));
    R.concat(PR ? [PR] : []).forEach((x) => refSet(b, x, c));
    b.set(doc(db, 'cmdPrive', c.id), Object.assign({ total: tot, mode, cash: enc, interac: mode === 'int' ? tot : mode === 'mix' ? tot - enc : mode === 'mix3' ? P.emt + P.pad : 0, cryPart: mode === 'cry' ? tot : mode === 'mixc' ? tot - enc : mode === 'mix3' ? P.cry : 0, recu, padPart: P.pad || 0 }, PR ? { padRef: PR } : {}), { merge: true });
    await b.commit();
    if (c.livreur) notifyMsg(c.livreur, '✏️ Le dispatch a changé ' + (c.client || 'ta commande') + ' : ' + avant + ' → ' + apres);
    md.id = null; md.err = '';
  } catch (e) { md.err = msg(e); }
  md.busy = false; renderFocus();
}
function lpBox(c) {
  const tot = lpTotal(c), seg = (list, cur, attr) => '<div class="seg" style="margin:4px 0">' + list.map((x) => '<button ' + attr + '="' + x[0] + '" class="' + (cur === x[0] ? 'on' : '') + '">' + x[1] + '</button>').join('') + '</div>';
  const needC = lp.mode === 'cry' || (lp.mode === 'mix' && lp.rest === 'cry');
  let h = '<div class="msgc" style="margin:8px 0;border:2px solid #f5b301"><div style="font-weight:800">Changer le paiement · total ' + money(tot) + '</div>' + seg([['cash', '🔵 Cash'], ['int', '🟡 EMT'], ['cry', '🟣 Crypto'], ['mix', 'Mélange']], lp.mode, 'data-lm');
  if (lp.mode === 'mix') h += '<div class="small" style="margin-top:6px">Partie cash ($)</div><input id="lpCash" type="number" inputmode="numeric" value="' + esc(lp.cash) + '"><div class="small">Le reste en :</div>' + seg([['int', '🟡 EMT'], ['cry', '🟣 Crypto']], lp.rest, 'data-lr');
  if (lp.mode !== 'cash') h += '<label class="chk"><input type="checkbox" id="lpRecu" ' + (lp.recu ? 'checked' : '') + '> ' + (needC ? 'Crypto' : 'EMT') + ' déjà reçu <span class="small">(sinon le livreur attend ta confirmation)</span></label>';
  if (!needC && lp.mode !== 'cash' && lp.recu) h += refInput('lpRef', lp.ref); // v63
  if (needC && lp.recu) h += '<div class="small"><b style="color:var(--text)">Quelle crypto ?</b> (obligatoire)</div>' + seg(COINS, lp.coin, 'data-lc') + (lp.coin === 'autre' ? '<input id="lpAutre" placeholder="Laquelle ? (ex. LTC)" value="' + esc(lp.autre) + '">' : '');
  return h + '<div class="err">' + esc(lp.err) + '</div><div class="two"><button class="btn ghost" data-fa="lpX">Fermer</button><button class="btn ok" data-fa="lpGo">Enregistrer</button></div></div>';
}
function bindLp() {
  const v = $('focusView'); if (!v) return;
  try { if (md.id) mdBind(cmds[md.id]); } catch (e) {} // v103
  v.querySelectorAll('[data-lm]').forEach((el) => { el.onclick = () => { lp.mode = el.dataset.lm; lp.err = ''; renderFocus(); }; });
  v.querySelectorAll('[data-lr]').forEach((el) => { el.onclick = () => { lp.rest = el.dataset.lr; renderFocus(); }; });
  v.querySelectorAll('[data-lc]').forEach((el) => { el.onclick = () => { lp.coin = el.dataset.lc; lp.err = ''; renderFocus(); }; });
  if ($('lpCash')) $('lpCash').oninput = (e) => { lp.cash = e.target.value; };
  if ($('lpAutre')) $('lpAutre').oninput = (e) => { lp.autre = e.target.value; };
  if ($('lpRecu')) $('lpRecu').onchange = (e) => { lp.recu = e.target.checked; renderFocus(); };
}
async function lpAct(c, a) {
  if (a === 'chpay') { const p = prive[c.id] || {}, m = p.mode || c.paieMode || 'cash';
    Object.assign(lp, { id: c.id, mode: m === 'mixc' ? 'mix' : m, cash: p.cash || Math.round(lpTotal(c) / 2), rest: m === 'mixc' ? 'cry' : 'int', coin: null, autre: '', recu: false, err: '', ref: '' }); return renderFocus(); }
  if (a === 'lpX') { lp.id = null; return renderFocus(); }
  const tot = lpTotal(c), cashPart = Math.round(Number(lp.cash) || 0);
  const mode = lp.mode === 'mix' ? (lp.rest === 'cry' ? 'mixc' : 'mix') : lp.mode;
  const needC = mode === 'cry' || mode === 'mixc', recu = mode === 'cash' ? true : !!lp.recu;
  const coin = needC && recu ? coinOf(lp.coin, lp.autre) : '';
  if (needC && recu && !coin) { lp.err = 'Choisis la crypto (BTC, ETH…).'; return renderFocus(); }
  const R = recu && emtIn(mode) ? normRef(($('lpRef') && $('lpRef').value) || lp.ref) : '';
  let R2 = []; if (recu && emtIn(mode)) { const bad = await refCheck(R); if (bad) { lp.err = bad; return renderFocus(); } const rx = await rxPrep('lpRef', R); if (rx.bad) { lp.err = rx.bad; return renderFocus(); } R2 = rx.list; } // v127
  if ((mode === 'mix' || mode === 'mixc') && !(cashPart > 0 && cashPart < tot)) { lp.err = 'Écris la partie cash (entre 1 et ' + (tot - 1) + ' $).'; return renderFocus(); }
  const enc = mode === 'cash' ? tot : mode === 'mix' || mode === 'mixc' ? cashPart : 0;
  try {
    const b = writeBatch(db);
    b.update(doc(db, 'commandes', c.id), Object.assign({ paieMode: mode, encaisser: enc, bloque: !recu, paye: recu && enc === 0, demandePaie: null, crypto: coin || null,
      paieModPar: myMid(), paieModNom: me.nom || OWNER, paieModLe: serverTimestamp() }, recu && mode !== 'cash' ? { confirmePar: myMid(), confirmeNom: me.nom || OWNER, confirmeLe: serverTimestamp() } : {}, R ? Object.assign({ emtRef: R }, rxObj(R2)) : {}));
    if (R) { refSet(b, R, c); rxSet(b, R2, c); } delete RX.lpRef;
    b.set(doc(db, 'cmdPrive', c.id), { total: tot, mode, cash: enc, interac: mode === 'int' ? tot : mode === 'mix' ? tot - cashPart : 0, cryPart: mode === 'cry' ? tot : mode === 'mixc' ? tot - cashPart : 0, recu, crypto: coin || null }, { merge: true });
    await b.commit();
    if (c.livreur) notifyMsg(c.livreur, '💳 Paiement changé pour ' + c.client + ' : ' + (mode === 'cash' ? 'encaisse ' + tot + ' $ cash' : enc ? 'encaisse ' + enc + ' $ cash, le reste ' + (recu ? 'est déjà payé' : 'attend le dispatch') : recu ? 'déjà payé, rien à encaisser' : 'pas encore payé, attends le dispatch'));
    lp.id = null;
  } catch (e) { lp.err = msg(e); }
  renderFocus();
}


// =====================================================================
// v40 : « ➕ Ajouter une commande » dans l'Historique (Wayne + tous les dispatchs), à l'heure choisie.
//       Elle se place dans l'ordre (les numéros suivent). Le livreur doit TOUJOURS approuver avant
//       que ça compte (stock, trésorerie, paie). Et : un changement de paiement qui donne PLUS de cash
//       au livreur (EMT → cash…) doit être confirmé par lui.
// =====================================================================
const ad = { open: false, mid: null, client: '', L: 0, XL: 0, CASAR: 0, GRE: 0, R1800: 0, pay: '', mode: 'cash', cash: '', rest: 'int', coin: null, autre: '', heure: '', date: '', err: '', busy: false };
const av = { list: [], busy: false, err: '' };
function addNote(c, nom, who) {
  const r = (t, col) => '<div class="small" style="text-align:right' + (col ? ';color:' + col : '') + '">' + t + '</div>';
  if (c.statut === 'ajout') return r('⏳ en attente de ' + nom + ' · pas encore comptée', '#fcd34d');
  if (c.statut === 'refusee') return r('❌ refusée par ' + nom);
  let h = '';
  if (c.chg) h += r('⏳ changement vers ' + payWord2(c.chg.paieMode, c.chg.cashRecu) + ' · ' + nom + ' doit être d’accord', '#fcd34d');
  if (c.vente) h += r('🛒 vente ajoutée par ' + nom);
  if (c.qtyAvant) h += r('✏️ quantité changée par ' + nom + ' (' + esc(qtyTxt(c.qtyAvant)) + ' → ' + esc(qtyTxt(c)) + ')');
  if (c.padRef) h += r('🧾 PAD réf. <b style="color:var(--text);font-family:ui-monospace,Menlo,monospace">' + esc(c.padRef) + '</b>'); // v103
  if (c.emtRef) h += r('EMT réf. <b style="color:var(--text);font-family:ui-monospace,Menlo,monospace">' + esc(refsOf(c)) + '</b>'); // v63 / v101
  if (c.envoyePar) h += r('envoyé par <b style="color:var(--text)">' + esc(c.envoyePar) + '</b>'); // v47
  if (c.ajoutPar) h += r('➕ ajoutée par ' + esc(dispName(c.ajoutNom || '')) + (c.ajoutRep === 'ok' ? ' · ✓ approuvée par ' + nom : ''));
  if (c.paieModLe && !c.chg) h += r('✏️ paiement modifié par ' + esc(dispName(c.paieModNom || '')) + (c.chgRep === 'ok' ? ' · ✓ accepté par ' + nom : '') +
    (c.confirmeLe && c.paieModLe && tsMs(c.confirmeLe) > tsMs(c.paieModLe) && !c.nonRecu ? ' · ✓ confirmé par ' + esc(dispName(c.confirmeNom || '')) + ' à ' + hm(tsMs(c.confirmeLe)) : ''));
  if (c.chgRep === 'non' && !c.chg) h += r('❌ refusé par ' + nom + ' — paiement pas changé', '#f87171');
  if (!h && who) h = r('confirmé par ' + esc(who));
  return h;
}
function addMids() {
  return Object.keys(team).filter((id) => { const p = team[id]; return p && p.actif && (['livreur', 'limite'].includes(p.role) || p.livre || p.uber); })
    .sort((a, b) => nomDe(a).localeCompare(nomDe(b)));
}
// v132 : paiement en une seule case (mêmes mots que « Créer une commande »), pas de choix de crypto.
function adParse() { return nfParse({ payTxt: ad.pay, base: addTotal(), exact: true }); }
function adStat() {
  const r = adParse(); if (r.empty) return '';
  let h = '<div style="margin:6px 0 2px">';
  if (r.cash) h += nfChip('#1e3a5f', '#93c5fd', '💵 ' + r.cash + ' $ cash');
  if (r.emt) h += nfChip('#4a3b12', '#fde68a', '📲 ' + r.emt + ' $ EMT');
  if (r.cry) h += nfChip('#3b2350', '#c4b5fd', '🟣 ' + r.cry + ' $ crypto');
  h += '</div>';
  if (r.ok && r.pad) return h + '<div class="small" style="margin:4px 0;color:var(--danger);font-weight:700">PAD : pas ici.</div>';
  return h + (r.ok ? '<div class="small" style="margin:4px 0;color:var(--cash);font-weight:700">✓ ' + r.sum + ' $ = total</div>' : '<div class="small" style="margin:4px 0;color:var(--danger);font-weight:700">' + esc(r.err) + '</div>');
}
function addTotal() { return (Number(ad.L) || 0) * cfg.prixL + (Number(ad.XL) || 0) * cfg.prixXL + DK.reduce((a, k) => a + (Math.round(Number(ad[k]) || 0)) * DKP[k], 0); }
function addHtml() {
  if (!isDispatcher()) return '';
  if (!ad.open) return '<button class="btn ghost" id="adOpen" style="margin-bottom:12px">➕ Ajouter une commande</button>';
  const seg = (list, cur, attr) => '<div class="seg" style="margin:4px 0;flex-wrap:wrap">' + list.map((x) => '<button ' + attr + '="' + esc(x[0]) + '" class="' + (cur === x[0] ? 'on' : '') + '">' + esc(x[1]) + '</button>').join('') + '</div>';
  const tot = addTotal();
  let h = '<div class="card" style="border:2px solid #f5b301"><div style="font-weight:800;font-size:17px;margin-bottom:8px">➕ Ajouter une commande</div>' +
    '<div class="small">Livreur</div>' + seg(addMids().map((id) => [id, nomDe(id)]), ad.mid, 'data-amid') +
    '<div class="small" style="margin-top:6px">Client</div><input id="adClient" value="' + esc(ad.client) + '" placeholder="Nom du client" maxlength="60">' +
    '<div style="display:flex;gap:8px"><div style="flex:1"><div class="small">L</div><input id="adL" type="number" inputmode="numeric" min="0" value="' + esc(ad.L) + '"></div><div style="flex:1"><div class="small">XXL</div><input id="adXL" type="number" inputmode="numeric" min="0" value="' + esc(ad.XL) + '"></div></div>' + '<div style="border:2px solid #facc15;border-radius:10px;padding:6px 8px;margin:6px 0;background:rgba(250,204,21,.05)"><div class="small">🍾 Bouteilles</div><div style="display:flex;gap:6px">' + DK.map((k) => '<div style="flex:1"><div class="small">' + DKN[k] + '</div><input id="ad' + k + '" type="number" inputmode="numeric" min="0" value="' + esc(ad[k] || 0) + '"></div>').join('') + '</div></div>' +
    '<div class="small">Paiement · total <b id="adTot" style="color:var(--text)">' + money(tot) + '</b></div>' +
    '<input id="adPay" value="' + esc(ad.pay || '') + '" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="ex. 150 cash · emt · 100 cash 50 emt" style="font-size:18px;font-weight:800">' +
    '<div class="small">Mots : cash · emt · crypto</div><div id="adPayV">' + adStat() + '</div>';
  h += '<div style="display:flex;gap:8px;margin-top:6px"><div style="flex:1"><div class="small">Soirée du</div><input id="adDate" type="date" value="' + esc(ad.date) + '"></div><div style="flex:1"><div class="small"><b style="color:var(--text)">Heure de la livraison</b></div><input id="adHeure" type="time" value="' + esc(ad.heure) + '"></div></div>' +
    '<div class="small" style="line-height:1.5">Elle se place dans l’ordre selon l’heure (après minuit = même soirée). Le livreur doit approuver : ensuite le stock est enlevé, le cash va dans sa trésorerie et sa paie compte.</div>' +
    (ad.err ? '<div class="err">' + esc(ad.err) + '</div>' : '') +
    '<div class="two" style="margin-top:8px"><button class="btn ghost sm" id="adX">Fermer</button><button class="btn ok sm" id="adGo"' + (ad.busy ? ' disabled' : '') + '>' + (ad.busy ? '…' : 'Envoyer au livreur') + '</button></div></div>';
  return h;
}
function bindAdd() {
  const box = $('histo'); if (!box) return;
  const keep = () => { ['adClient', 'client', 'adL', 'L', 'adXL', 'XL', 'adCash', 'cash', 'adAutre', 'autre', 'adDate', 'date', 'adHeure', 'heure', 'adPay', 'pay'].concat(...DK.map((k) => ['ad' + k, k])).reduce((a, k, i, arr) => { if (i % 2 === 0 && $(k)) ad[arr[i + 1]] = $(k).value; return a; }, 0); };
  if ($('adOpen')) $('adOpen').onclick = () => { const [a] = histoRange(); const d = new Date(a.getTime() - a.getTimezoneOffset() * 60000);
    Object.assign(ad, { open: true, mid: ad.mid || hx.open || null, client: '', L: 0, XL: 0, CASAR: 0, GRE: 0, R1800: 0, pay: '', mode: 'cash', cash: '', rest: 'int', coin: null, autre: '', heure: '', date: d.toISOString().slice(0, 10), err: '' }); drawHisto();
    setTimeout(() => { const el = $('adClient'); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' }); }, 50); };
  if (!ad.open) return;
  const re = (k, v) => { keep(); ad[k] = v; ad.err = ''; drawHisto(); };
  box.querySelectorAll('[data-amid]').forEach((el) => { el.onclick = () => re('mid', el.dataset.amid); });
  box.querySelectorAll('[data-amo]').forEach((el) => { el.onclick = () => re('mode', el.dataset.amo); });
  box.querySelectorAll('[data-are]').forEach((el) => { el.onclick = () => re('rest', el.dataset.are); });
  box.querySelectorAll('[data-aco]').forEach((el) => { el.onclick = () => re('coin', el.dataset.aco); });
  const upd = () => { keep(); if ($('adTot')) $('adTot').textContent = money(addTotal()); if ($('adPayV')) $('adPayV').innerHTML = adStat(); };
  ['adL', 'adXL', 'adPay'].concat(DK.map((k) => 'ad' + k)).forEach((id) => { if ($(id)) $(id).oninput = upd; });
  $('adX').onclick = () => { ad.open = false; drawHisto(); };
  $('adGo').onclick = async () => {
    keep();
    const L = Math.round(Number(ad.L) || 0), XL = Math.round(Number(ad.XL) || 0), tot = addTotal(), client = String(ad.client || '').trim();
    const nk = {}; DK.forEach((k) => { nk[k] = Math.round(Number(ad[k]) || 0); }); const nkS = DK.reduce((a, k) => a + nk[k], 0);
    const fail = (t) => { ad.err = t; drawHisto(); };
    if (!ad.mid) return fail('Choisis le livreur.');
    if (!client) return fail('Écris le nom du client.');
    if (DK.some((k) => !(nk[k] >= 0))) return fail('Les bouteilles ne peuvent pas être négatives.');
    if (!(L >= 0 && XL >= 0 && L + XL + nkS > 0)) return fail('Mets au moins 1 produit.');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(ad.date || '') || !/^\d{1,2}:\d{2}$/.test(ad.heure || '')) return fail('Choisis la date et l’heure de la livraison.');
    const P = adParse();
    if (P.empty) return fail('Écris comment le client a payé (ex. 150 cash).');
    if (!P.ok) return fail(P.err);
    if (P.pad) return fail('PAD : pas ici.');
    const mode = P.mode, coin = '', enc = P.cash;
    const [y, m, d] = ad.date.split('-').map(Number), [hh, mm] = ad.heure.split(':').map(Number);
    const when = new Date(y, m - 1, d, hh, mm); if (hh < 6) when.setDate(when.getDate() + 1); // après minuit = même soirée
    if (when.getTime() > Date.now() + 5 * 60000) return fail('L’heure est dans le futur.');
    const near = (hs.all || []).filter((c) => c.livreur === ad.mid && c.soiree).sort((a, b) => Math.abs(tsMs(a.livreeLe) - when) - Math.abs(tsMs(b.livreeLe) - when))[0];
    const sv = Object.keys(soirees).map((id) => Object.assign({ id }, soirees[id])).find((x) => x.mid === ad.mid && working(x));
    const soiree = (near && near.soiree) || (sv && sv.id) || null, test = isTestName(client);
    ad.busy = true; ad.err = ''; drawHisto();
    try {
      const ref = doc(collection(db, 'commandes')), b = writeBatch(db);
      b.set(ref, { client: client.slice(0, 60), adresse: '', L, XL, ...dkPick(nk), frais: 0, encaisser: enc, paieMode: mode, crypto: coin || null, paye: enc === 0, bloque: false,
        livreur: ad.mid, livreurNom: nomDe(ad.mid), statut: 'ajout', livreeLe: when, soiree, cashRecu: 0, aValider: true, ajout: true,
        ajoutPar: myMid(), ajoutNom: me.nom || OWNER, ajoutLe: serverTimestamp(), creeLe: serverTimestamp(), ...(test ? { test: true } : {}) });
      b.set(doc(db, 'cmdPrive', ref.id), { total: tot, mode, cash: enc, interac: P.emt, cryPart: P.cry, recu: true, crypto: coin || null });
      await b.commit();
      notifyMsg(ad.mid, '➕ ' + (me.nom || OWNER) + ' ajoute une livraison : ' + client + ' · ' + qtyTxt(Object.assign({ L, XL }, nk)) + '. Ouvre l’app pour approuver.');
      ad.open = false; ad.busy = false; hx.open = ad.mid; await loadHisto();
    } catch (e) { ad.busy = false; fail(msg(e)); }
  };
}
// Retirer une commande ajoutée qui attend encore (ou refusée)
document.addEventListener('click', async (e) => {
  const el = e.target.closest && e.target.closest('[data-adel]'); if (!el || !isDispatcher()) return;
  const c = (hs.all || []).find((x) => x.id === el.dataset.adel); if (!c || !(c.statut === 'ajout' || c.statut === 'refusee')) return;
  el.disabled = true;
  try { const b = writeBatch(db); b.delete(doc(db, 'commandes', c.id)); b.delete(doc(db, 'cmdPrive', c.id)); await b.commit(); await loadHisto(); } catch (err) { el.disabled = false; hx.err = msg(err); drawHisto(); }
});

// ----- Côté livreur : la fenêtre « Tu l'as livrée ? » / « As-tu reçu le cash ? » -----
function drawVal() {
  let ov = $('valOv');
  const c = av.list[0];
  if (!c) { if (ov) ov.remove(); return; }
  if (!ov) { ov = document.createElement('div'); ov.id = 'valOv'; ov.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.72);display:flex;align-items:center;justify-content:center;padding:16px;z-index:60'; document.body.appendChild(ov); }
  const box = (t, body, q, okT, noT) => '<div style="background:#17171b;border:1px solid #4b5563;border-radius:20px;padding:18px;width:100%;max-width:420px">' +
    '<div style="font-size:18px;font-weight:800;margin-bottom:10px">' + t + '</div>' + body + '<div style="font-weight:800;margin:10px 0 6px">' + q + '</div>' +
    (av.err ? '<div class="err">' + esc(av.err) + '</div>' : '') +
    '<button class="btn ok" id="valOk"' + (av.busy ? ' disabled' : '') + '>' + okT + '</button><button class="btn ghost" id="valNo" style="margin-top:8px;border-color:#ff5a5f;color:#ff5a5f"' + (av.busy ? ' disabled' : '') + '>' + noT + '</button>' +
    (av.list.length > 1 ? '<div class="small" style="margin-top:8px;text-align:center">' + (av.list.length - 1) + ' autre(s) après</div>' : '') + '</div>';
  const t = new Date(tsMs(c.livreeLe)), jour = t.toLocaleDateString('fr-CA', { weekday: 'long', day: 'numeric', month: 'long' });
  const ban = (x) => '<div style="background:#3a2a0e;color:#fcd34d;border-radius:12px;padding:10px 12px;font-size:14px;line-height:1.5;margin-top:10px">' + x + '</div>';
  if (c.statut === 'ajout') {
    const enc = Number(c.encaisser) || 0;
    ov.innerHTML = box('➕ Livraison ajoutée',
      '<div style="font-size:15px;line-height:1.6">' + esc(dispName(c.ajoutNom || '')) + ' ajoute une livraison que tu aurais faite :<br><b>' + esc(c.client) + ' · ' + esc(qtyTxt(c)) + '</b><br>' +
      (enc ? '<span style="color:' + PCOL.cash + '">🔵 ' + money(enc) + ' cash</span>' + (c.paieMode !== 'cash' ? ' <span class="small">(le reste déjà payé)</span>' : '') : '<span style="color:' + PCOL.int + '">déjà payé (rien en cash)</span>') +
      '<br><span class="small">vers ' + hm(t.getTime()) + ', ' + esc(jour) + '</span></div>' +
      ban('Si tu dis oui : ' + esc(qtyTxt(c)) + ' enlevé de ton stock' + (enc ? ' et ' + money(enc) + ' ajouté à ta trésorerie' : '') + '.'),
      'Tu l’as livrée ?', '✓ Oui, je l’ai livrée', '✗ Non');
  } else if (c.chg) {
    const plus = (Number(c.chg.cashRecu) || 0) - (Number(c.cashRecu) || 0);
    ov.innerHTML = box('💳 Changement de paiement',
      '<div style="font-size:15px;line-height:1.6">' + esc(dispName(c.paieModNom || '')) + ' change le paiement de <b>' + esc(c.client) + '</b> (' + esc(qtyTxt(c)) + ', ' + hm(t.getTime()) + ') :<br>' +
      payWord2(c.paieMode || payOld(c), Number(c.cashRecu) || 0) + ' → <b>' + payWord2(c.chg.paieMode, c.chg.cashRecu) + '</b></div>' +
      ban(plus > 0 ? 'Si tu dis oui, ' + money(plus) + ' s’ajoutent à ce que tu dois remettre.' : plus < 0 ? 'Si tu dis oui : ' + money(-plus) + ' de moins à remettre.' : 'Ce que tu dois remettre ne change pas.'),
      plus > 0 ? 'As-tu reçu ' + money(c.chg.cashRecu) + ' cash de ' + esc(c.client) + ' ?' : 'Tu es d’accord ?', plus > 0 ? '✓ Oui, j’ai reçu le cash' : '✓ Oui, d’accord', '✗ Non');
  } else { ov.remove(); return; }
  $('valOk').onclick = () => valAct(c, true);
  $('valNo').onclick = () => valAct(c, false);
}
async function valAct(c, oui) {
  if (av.busy) return; av.busy = true; av.err = ''; drawVal();
  try {
    const b = writeBatch(db), ref = doc(db, 'commandes', c.id);
    if (c.statut === 'ajout') {
      if (oui) {
        b.update(ref, { statut: 'livree', cashRecu: Number(c.encaisser) || 0, aValider: false, ajoutRep: 'ok', ajoutRepLe: serverTimestamp(), ...(paies[me.mid] != null && !c.test ? { paie: paies[me.mid] } : {}) });
        if (!c.test) {
          b.set(doc(db, 'stocks', me.mid), Object.assign({ L: increment(-(c.L || 0)), XL: increment(-(c.XL || 0)), cmd: c.id }, dkInc(c, -1)), { merge: true });
          if (mySoiree && c.soiree === mySoiree.id && mySoiree.statut === 'ouverte') b.update(doc(db, 'soirees', mySoiree.id), { livrees: increment(1) });
        }
      } else b.update(ref, { statut: 'refusee', aValider: false, ajoutRep: 'non', ajoutRepLe: serverTimestamp() });
      await b.commit();
      notifyDispatch((oui ? '✓ ' : '❌ ') + me.nom + (oui ? ' a approuvé' : ' a refusé') + ' la livraison ajoutée : ' + c.client + ' · ' + qtyTxt(c));
    } else if (c.chg) {
      if (oui) b.update(ref, { paieMode: c.chg.paieMode, cashRecu: c.chg.cashRecu, encaisser: c.chg.encaisser, crypto: c.chg.crypto || null, nonRecu: !!c.chg.nonRecu, chg: null, chgRep: 'ok', chgRepLe: serverTimestamp(), aValider: false });
      else b.update(ref, { chg: null, chgRep: 'non', chgRepLe: serverTimestamp(), aValider: false });
      await b.commit();
      notifyDispatch((oui ? '✓ ' : '❌ ') + me.nom + (oui ? ' accepte' : ' refuse') + ' le changement de paiement de ' + c.client + ' (' + payWord2(c.chg.paieMode, c.chg.cashRecu) + ')');
    }
    av.busy = false; av.list = av.list.filter((x) => x.id !== c.id); drawVal();
  } catch (e) { av.busy = false; av.err = msg(e); drawVal(); }
}


// =====================================================================
// v41 : Historique — « ⏳ Pas encore reçu » pour l'EMT / la crypto d'une livraison déjà faite.
//       La livraison montre 🔴 X $ pas reçu (pas compté dans les totaux) ; carte rouge « À confirmer »
//       en haut de l'Historique + 🔴 sur l'onglet ; Wayne, MOUSSE ou lost (dispatch) touchent « ✓ reçu ».
// =====================================================================
const nr = { list: [], prv: {}, pick: null, busy: null, nom: '', err: '' };
document.addEventListener('input', (e) => { if (e.target && e.target.dataset && e.target.dataset.nrnom) nr.nom = e.target.value; if (e.target && e.target.id === 'peEnv') pe.env = e.target.value; if (e.target && e.target.id === 'erTxt') er.txt = e.target.value; if (e.target && e.target.id === 'lpRef') lp.ref = e.target.value; });
function nrAmt(c) { const p = nr.prv[c.id] || (hs.prv && hs.prv[c.id]) || {}; const tot = p.total || ((c.L || 0) * cfg.prixL + (c.XL || 0) * cfg.prixXL + dkTot(c) + (c.frais || 0)); return Math.max(0, tot - (Number(c.encaisser) || 0)); }
function nrKind(c) { const m = c.paieMode || (nr.prv[c.id] || {}).mode; return m === 'cry' || m === 'mixc' ? 'cry' : 'int'; }
// v63 : chaque EMT confirmé porte son numéro de référence (obligatoire, unique). Le nom de l'envoyeur n'est plus demandé.
//       emtRefs/{REF} : { cmd, client, livreur, livreurNom, par, parNom, le } — créé une seule fois (un numéro = une seule commande).
// v122 : nettoie les erreurs vues : « Reference Number » collé devant, dernière lettre doublée (C1A… = 12 caractères, CA… = 8).
const refFix = (R) => {
  R = R.replace(/^(?:REFERENCE|REF|NUMBER|NUMERO|NO|N)+(?=C1A|CA)/, '');
  if (/^C1A/.test(R) && R.length === 13 && R[12] === R[11]) R = R.slice(0, 12);
  else if (/^CA/.test(R) && !/^C1/.test(R) && R.length === 9 && R[8] === R[7]) R = R.slice(0, 8);
  return R;
};
const normRef = (t) => { const R = refFix(String(t || '').toUpperCase().replace(/[^A-Z0-9]/g, '')); return (typeof EM !== 'undefined' && EM.map && !EM.map[R] && emtFind(R)[0]) || R; };
async function refCheck(R) {
  if (R.length < 6 || R.length > 40) return 'Colle le numéro de référence de l’EMT (6 à 40 lettres ou chiffres).';
  // v100 : PAD… = payé au terminal. Réservé à Wayne et MOUSSE ; peut se répéter (pas de contrôle « déjà utilisé »).
  if (isPad(R)) return isOwner() || me.role === 'complet' ? '' : '🧾 « PAD » (terminal) : réservé à MOUSSE et ' + OWNER + '.';
  try { const s = await getDoc(doc(db, 'emtRefs', R)); if (s.exists()) { const d = s.data(), t = tsMs(d.le);
    // v96 : la référence d'une commande annulée (ou qui ne porte plus ce numéro) peut resservir.
    let libre = false; try { const cs = d.cmd ? await getDoc(doc(db, 'commandes', d.cmd)) : null; libre = !!cs && cs.exists() && (cs.data().statut === 'annulee' || (!!cs.data().emtRef && cs.data().emtRef !== R && !(cs.data().emtRefs2 || []).includes(R))); } catch (e) {}
    if (!libre)
    return '⛔ Ce numéro est déjà utilisé : ' + (d.client || '?') + (d.livreurNom ? ' · ' + d.livreurNom : '') + (t ? ' · ' + new Date(t).toLocaleDateString('fr-CA', { weekday: 'short', day: 'numeric', month: 'short' }) + ' ' + hm(t) : '') + (d.parNom ? ' (confirmé par ' + d.parNom + ')' : '') + '. Vérifie : c’est sûrement un autre EMT.'; } } catch (e) {}
  return '';
}
const isPad = (r) => /^PAD/i.test(String(r || ''));

// v127 : « ＋ Une autre référence » partout où on écrit un n° d'EMT (plusieurs EMT pour une même commande).
// Les cases en plus sont gardées dans RX[id] (elles survivent aux rafraîchissements) ; la 1re case reste celle d'avant.
const RX = {};
function rxRow(id, k, v) { return '<div class="crow" data-rxr="' + id + '|' + k + '" style="margin:4px 0"><input id="' + id + 'x' + k + '" data-rxi="' + id + '|' + k + '" value="' + esc(v || '') + '" placeholder="Ex. CA7K2QM9XP" autocapitalize="characters" autocomplete="off" spellcheck="false" style="font-family:ui-monospace,Menlo,monospace;letter-spacing:.03em"><button class="btn sm ghost" type="button" data-paste="' + id + 'x' + k + '" style="width:auto">📋</button><button class="btn sm ghost" type="button" data-rxdel="' + id + '|' + k + '" style="width:auto;color:#f87171">✕</button></div>'; }
function rxRows(id) { return (RX[id] || []).map((v, k) => (v == null ? '' : rxRow(id, k, v))).join('') + '<button class="btn ghost sm" type="button" data-rxadd="' + id + '" style="border-style:dashed;margin-top:4px">＋ Une autre référence</button>'; }
async function rxPrep(id, R) { // les n° en plus : nettoyés, sans doublon, vérifiés un par un
  const list = [...new Set((RX[id] || []).filter((v) => v != null).map((v) => normRef(v || '')).filter((x) => x && x !== R))];
  for (const x of list) { if (isPad(x)) return { bad: 'Une référence en plus ne peut pas être un PAD.', list: [] }; const bad = await refCheck(x); if (bad) return { bad: 'Réf. ' + x + ' : ' + bad.replace(/^⛔\s*/, ''), list: [] }; }
  return { bad: '', list };
}
const rxObj = (list) => (list && list.length ? { emtRefs2: list } : {});
function rxSet(b, list, c) { (list || []).forEach((x) => refSet(b, x, c)); }
document.addEventListener('input', (e) => { const k = e.target && e.target.dataset && e.target.dataset.rxi; if (!k) return; const [id, i] = k.split('|'); (RX[id] = RX[id] || [])[Number(i)] = e.target.value; });
document.addEventListener('click', (e) => {
  const a = e.target.closest && e.target.closest('[data-rxadd],[data-rxdel]'); if (!a) return;
  e.preventDefault(); e.stopPropagation();
  if (a.dataset.rxadd) { const id = a.dataset.rxadd, L = (RX[id] = RX[id] || []); L.push(''); const k = L.length - 1;
    const t = document.createElement('div'); t.innerHTML = rxRow(id, k, ''); a.parentNode.insertBefore(t.firstChild, a); const inp = document.getElementById(id + 'x' + k); if (inp) inp.focus(); return; }
  const [id, i] = a.dataset.rxdel.split('|'); if (RX[id]) RX[id][Number(i)] = null; const row = a.closest('[data-rxr]'); if (row) row.remove();
}, true);
const refsOf = (c) => [c.emtRef].concat(c.emtRefs2 || []).filter(Boolean).join(' + ');
function refSet(b, R, c) { if (isPad(R)) return; b.set(doc(db, 'emtRefs', R), { cmd: c.id, client: String(c.client || 'Client').slice(0, 60), livreur: c.livreur || '', livreurNom: String(c.livreurNom || '').slice(0, 60), par: myMid(), parNom: String(me.nom || OWNER).slice(0, 60), le: serverTimestamp() }); }
function refInput(id, val, extra) { return '<div class="small" style="margin-top:6px"><b style="color:var(--text)">N° de référence de l’EMT</b> (obligatoire)</div><div class="crow" style="margin:4px 0"><input id="' + id + '" ' + (extra || '') + ' value="' + esc(val || '') + '" placeholder="Ex. CA7K2QM9XP" autocapitalize="characters" autocomplete="off" spellcheck="false" style="font-family:ui-monospace,Menlo,monospace;letter-spacing:.03em"><button class="btn sm ghost" type="button" data-paste="' + id + '" style="width:auto;white-space:nowrap">📋 Coller</button></div>' + rxRows(id) + '<div class="small">Dans le courriel de l’EMT : copie le numéro de référence.</div>'; }
document.addEventListener('click', async (e) => {
  const b = e.target.closest && e.target.closest('[data-paste]'); if (!b) return;
  e.preventDefault(); e.stopPropagation();
  const inp = document.getElementById(b.dataset.paste); if (!inp) return;
  try { const t = await navigator.clipboard.readText(); const tok = (String(t).match(/[A-Za-z0-9]{6,40}/g) || []).filter((x) => /\d/.test(x)).sort((x, y) => y.length - x.length)[0]; inp.value = tok ? tok.toUpperCase() : (normRef(t) || t.trim()); inp.dispatchEvent(new Event('input', { bubbles: true })); inp.focus(); }
  catch (err) { inp.focus(); alertBar('Colle le numéro avec un appui long dans la case (Coller).'); }
}, true);
const er = { id: null, kind: '', txt: '', err: '', ok: null };
function refBox() { return '<div class="msgc" style="margin:8px 0;border:2px solid #f5b301">' + refInput('erTxt', er.txt) + (er.err ? '<div class="err">' + esc(er.err) + '</div>' : '') +
  '<div class="two" style="margin-top:6px">' + fBtn('erX', 'Annuler') + fBtn('erGo', '✅ EMT reçu', 'ok') + '</div></div>'; }
const emtIn = (mode) => mode === 'int' || mode === 'mix' || mode === 'mix3';
function nrPrv() { nr.list.forEach((c) => { if (!nr.prv[c.id]) getDoc(doc(db, 'cmdPrive', c.id)).then((d) => { if (d.exists()) { nr.prv[c.id] = d.data(); if (curTab === 'histo') drawHisto(); } }).catch(() => {}); }); }
function nrBadge() { const tb = document.querySelector('#tabs button[data-t="histo"]'); if (tb) tb.textContent = 'Historique' + (nr.list.length && isDispatcher() ? ' 🔴' + nr.list.length : ''); }
function nrBtn(c) {
  if (!isDispatcher()) return '';
  const k = nrKind(c);
  if (nr.pick === c.id && k !== 'cry') return '<div data-nrbox="' + c.id + '" style="margin-top:8px;background:var(--card2);border-radius:12px;padding:10px">' + refInput('nrRef' + c.id, nr.nom, 'data-nrnom="' + c.id + '"') + (nr.err ? '<div class="err">' + esc(nr.err) + '</div>' : '') +
    '<div class="two"><button class="btn ghost sm" data-nrx="1">Annuler</button><button class="btn ok sm" data-nrgo="' + c.id + '">Confirmer</button></div></div>';
  if (nr.pick === c.id) return '<div style="margin-top:6px"><div class="small"><b style="color:var(--text)">Quelle crypto ?</b></div><div class="seg" style="flex-wrap:wrap">' + COINS.filter((x) => x[0] !== 'autre').map((x) => '<button data-nrc="' + c.id + '|' + x[0] + '">' + x[1] + '</button>').join('') + '</div></div>';
  return '<div style="text-align:right;margin-top:6px"><button class="btn ok sm" style="width:auto;padding:8px 12px;margin:0" data-nrok="' + c.id + '"' + (nr.busy === c.id ? ' disabled' : '') + '>' + (nr.busy === c.id ? '…' : '✓ ' + (k === 'cry' ? 'Crypto' : 'EMT') + ' reçu') + '</button></div>';
}
function nrHtml() {
  if (!isDispatcher() || !nr.list.length) return '';
  return '<div class="card" style="background:#3a1517;border-color:#7f1d1d"><div style="color:#fca5a5;font-weight:800;margin-bottom:6px">🔴 À confirmer · ' + nr.list.length + '</div>' +
    nr.list.map((c) => { const t = new Date(tsMs(c.livreeLe)); return '<div style="padding:8px 0;border-top:1px solid #7f1d1d"><div style="display:flex;justify-content:space-between;gap:8px;align-items:center"><div style="font-size:14px">' + esc(c.client) + ' · ' + esc(c.livreurNom || nomDe(c.livreur)) +
      '<div class="small">' + t.toLocaleDateString('fr-CA', { weekday: 'short', day: 'numeric' }) + ' ' + hm(t.getTime()) + '</div><span style="color:#f87171">' + money(nrAmt(c)) + ' ' + (nrKind(c) === 'cry' ? 'crypto' : 'EMT') + ' pas reçu</span></div></div>' + nrBtn(c) + '</div>'; }).join('') + '</div>';
}
async function nrConfirm(id, coin, nom) {
  const c = nr.list.find((x) => x.id === id) || (hs.all || []).find((x) => x.id === id); if (!c || nr.busy) return;
  if (nrKind(c) === 'cry' && !coin) { nr.pick = id; return drawHisto(); }
  let R = '';
  if (nrKind(c) !== 'cry') { // v63 : numéro de référence obligatoire et unique
    if (nr.pick !== id) { nr.pick = id; nr.err = ''; nr.nom = ''; return drawHisto(); }
    R = normRef(nom); const bad = await refCheck(R); if (bad) { nr.err = bad; nr.nom = nom || ''; return drawHisto(); }
  }
  nr.err = ''; nr.nom = '';
  nr.busy = id; nr.pick = null; drawHisto();
  try {
    const b = writeBatch(db);
    b.update(doc(db, 'commandes', id), Object.assign({ nonRecu: false, confirmePar: myMid(), confirmeNom: me.nom || OWNER, confirmeLe: serverTimestamp() }, coin ? { crypto: coin } : {}, R ? { emtRef: R } : {}));
    if (R) refSet(b, R, c);
    b.set(doc(db, 'cmdPrive', id), Object.assign({ recu: true }, coin ? { crypto: coin } : {}), { merge: true });
    await b.commit();
    detteSweep();
    nr.busy = null; if (hs.text != null) await loadHisto(); else drawHisto();
  } catch (e) { nr.busy = null; hx.err = msg(e); drawHisto(); }
}
document.addEventListener('click', (e) => {
  const a = e.target.closest && e.target.closest('[data-nrok]'); if (a) { nrConfirm(a.dataset.nrok); return; }
  const g = e.target.closest && e.target.closest('[data-nrgo]'); if (g) { const box = g.closest('[data-nrbox]'), inp = box && box.querySelector('input'); nrConfirm(g.dataset.nrgo, null, inp ? inp.value : ''); return; }
  if (e.target.closest && e.target.closest('[data-nrx]')) { nr.pick = null; nr.err = ''; nr.nom = ''; drawHisto(); return; }
  const b = e.target.closest && e.target.closest('[data-nrc]'); if (b) { const [id, coin] = b.dataset.nrc.split('|'); nrConfirm(id, coin); }
});


// =====================================================================
// v42 : (A) le livreur change la quantité à la porte (le prix se recalcule ; le dispatch est averti au milieu
//       de l'écran, « OK, compris ») · (B) le livreur ajoute une vente lui-même (passe tout de suite ; EMT /
//       crypto = 🔴 pas encore reçu, à confirmer) · (C) tout changement de paiement dans l'Historique = accord du livreur.
// =====================================================================
const qv = { L: 0, XL: 0, err: '', busy: false };
const vt = { open: false, client: '', L: 0, XL: 0, mode: 'cash', cash: '', recu: '', err: '', busy: false, typ: 'uber', env: '', vu: false, ok: '' };
const dayKey = (d) => { const x = new Date(d); return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0'); };
function payOld(c) { const e = Number(c.encaisser) || 0; return e > 0 ? 'cash' : 'int'; }
function payWord2(mode, cash) {
  const cs = '🔵 ' + money(Number(cash) || 0) + ' cash';
  return mode === 'cash' ? cs : mode === 'int' ? '🟡 EMT' : mode === 'cry' ? '🟣 crypto' : mode === 'mixc' ? cs + ' + 🟣 crypto' : mode === 'mix3' ? (Number(cash) ? cs + ' + ' : '') + '🟡 EMT + 🟣 crypto' : cs + ' + 🟡 EMT';
}
function qtyPanel(c) {
  const d = (qv.L - (c.L || 0)) * cfg.prixL + (qv.XL - (c.XL || 0)) * cfg.prixXL, enc = (Number(c.encaisser) || 0) + d, mine = st(me.mid);
  const step = (k) => '<div style="flex:1;background:var(--card2);border:1px solid var(--line);border-radius:12px;padding:8px;text-align:center"><div class="small">' + k + '</div><div style="font-size:26px;font-weight:900">' + qv[k] + '</div>' +
    '<button class="btn ghost sm" style="width:42px;display:inline-block;margin:4px 2px 0;padding:6px" data-qd="' + k + '|-1">−</button><button class="btn ghost sm" style="width:42px;display:inline-block;margin:4px 2px 0;padding:6px" data-qd="' + k + '|1">+</button></div>';
  return '<div class="msgc" style="margin-bottom:8px;border:2px solid #f5b301"><div style="font-weight:800;margin-bottom:6px">✏️ Le client en veut combien ?</div><div style="display:flex;gap:8px">' + step('L') + step('XL') + '</div>' +
    '<div style="margin-top:8px">' + (d ? (d > 0 ? '+' : '−') + money(Math.abs(d)) + ' · à encaisser : <b>' + money(Math.max(0, enc)) + ' cash</b>' : 'Pas de changement') + '</div>' +
    '<div class="small">Ton stock : ' + esc(qty(mine)) + '</div>' + (qv.err ? '<div class="err">' + esc(qv.err) + '</div>' : '') +
    '<div class="two"><button class="btn ghost sm" data-lp="x">Annuler</button><button class="btn ok sm" id="lvQGo"' + (qv.busy ? ' disabled' : '') + '>' + (qv.busy ? '…' : 'Confirmer') + '</button></div></div>';
}
function bindQty(c) {
  document.querySelectorAll('#soiree [data-qd]').forEach((b) => { b.onclick = () => { const [k, d] = b.dataset.qd.split('|'); qv[k] = Math.max(0, qv[k] + Number(d)); qv.err = ''; renderSoiree(); }; });
  if (!$('lvQGo')) return;
  $('lvQGo').onclick = async () => {
    const L = qv.L, XL = qv.XL, dL = L - (c.L || 0), dXL = XL - (c.XL || 0), d = dL * cfg.prixL + dXL * cfg.prixXL, enc = (Number(c.encaisser) || 0) + d;
    if (!dL && !dXL) { lv.panel = null; return renderSoiree(); }
    if (L + XL <= 0) { qv.err = 'Mets au moins 1 L ou 1 XXL (sinon : ⋯ Autre → Je ne peux pas livrer).'; return renderSoiree(); }
    if (enc < 0) { qv.err = 'Le client a déjà payé plus que ça : écris au dispatch.'; return renderSoiree(); }
    const mine = st(me.mid), needL = myCmds.reduce((a, x) => a + (x.id === c.id ? L : (x.L || 0)), 0), needXL = myCmds.reduce((a, x) => a + (x.id === c.id ? XL : (x.XL || 0)), 0);
    if (!c.test && (needL > (mine.L || 0) || needXL > (mine.XL || 0))) { qv.err = 'Pas assez de stock sur toi (' + qty(mine) + ').'; return renderSoiree(); }
    const pm = c.paieMode || payOld(c), nm = d > 0 && pm === 'int' ? 'mix' : d > 0 && pm === 'cry' ? 'mixc' : pm;
    qv.busy = true; renderSoiree();
    try {
      await writeBatch(db).update(doc(db, 'commandes', c.id), Object.assign({ L, XL, encaisser: enc, qtyDelta: (c.qtyDelta || 0) + d, qtyAvant: c.qtyAvant || { L: c.L || 0, XL: c.XL || 0 }, qtyLe: serverTimestamp() },
        c.paieMode && nm !== c.paieMode ? { paieMode: nm } : {}, enc > 0 && c.paye ? { paye: false } : {})).commit();
      notifyDispatch('✏️ ' + me.nom + ' chez ' + c.client + ' : ' + qtyTxt({ L, XL }) + ' au lieu de ' + qtyTxt(c) + ' · à encaisser ' + money(enc) + ' cash');
      qv.busy = false; lv.panel = null;
    } catch (e) { qv.busy = false; qv.err = msg(e); }
    renderSoiree();
  };
}
// Le dispatch : garder le total privé à jour + message au milieu de l'écran
function qtySync() {
  // v52 : le client a tout payé en cash à la porte → le total privé suit
  Object.values(cmds).forEach((c) => {
    if (!c.porteLe || !(isOwner() || isStaff())) return;
    const ms = tsMs(c.porteLe), p = prive[c.id];
    if (p && p.porteMs !== ms) { setDoc(doc(db, 'cmdPrive', c.id), { mode: 'cash', cash: c.encaisser || 0, interac: 0, total: c.encaisser || 0, recu: true, porteMs: ms }, { merge: true }).catch(() => {}); p.porteMs = ms; }
  });
  Object.values(cmds).forEach((c) => {
    if (!c.qtyLe) return;
    const ms = tsMs(c.qtyLe), p = prive[c.id];
    if (p && p.qtyMs !== ms && (isOwner() || isStaff())) {
      const t0 = p.total0 != null ? p.total0 : (p.total || 0);
      setDoc(doc(db, 'cmdPrive', c.id), { total0: t0, total: t0 + (c.qtyDelta || 0), cash: c.encaisser || 0, mode: c.paieMode || p.mode, qtyMs: ms }, { merge: true }).catch(() => {});
      p.qtyMs = ms;
    }
    if (!c.qtyPorte) popAdd('q' + c.id + ms, ms, '✏️ Quantité changée', '<b>' + esc(nomDe(c.livreur)) + '</b> chez <b>' + esc(c.client) + '</b> :<br>le client prend <b>' + esc(qtyTxt(c)) + '</b> au lieu de ' + esc(qtyTxt(c.qtyAvant || {})) + '.<br>À encaisser : <b style="color:' + PCOL.cash + '">' + money(c.encaisser || 0) + ' cash</b>');
  });
}
function ventePop(c) {
  const ms = tsMs(c.livreeLe);
  const q = payOf(c), pw = c.paieMode === 'cash' ? '<span style="color:' + PCOL.cash + '">🔵 ' + money(c.cashRecu || 0) + ' cash</span>' : payHtml(q);
  popAdd('v' + c.id, ms, '🛒 Vente ajoutée', '<b>' + esc(c.livreurNom || nomDe(c.livreur)) + '</b> a fait une vente :<br><b>' + esc(c.client) + ' · ' + esc(qtyTxt(c)) + '</b> · ' + pw +
    (c.nonRecu ? '<div class="small" style="color:#fca5a5;margin-top:6px">À confirmer dans l’Historique quand c’est reçu.</div>' : ''));
}
const pops = { list: [] };
function popSeen() { try { return JSON.parse(localStorage.getItem('gothamVu') || '[]'); } catch (e) { return []; } }
function popAdd(key, ms, title, body) {
  if (!isDispatcher() || Date.now() - ms > 30 * 60000) return;
  if (popSeen().includes(key) || pops.list.some((x) => x.key === key)) return;
  pops.list.push({ key, title, body }); drawAvis();
}
function drawAvis() {
  let ov = $('avisOv'); const x = pops.list[0];
  if (!x) { if (ov) ov.remove(); return; }
  if (!ov) { ov = document.createElement('div'); ov.id = 'avisOv'; ov.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.6);display:flex;align-items:center;justify-content:center;padding:16px;z-index:59'; document.body.appendChild(ov); }
  ov.innerHTML = '<div style="background:#17171b;border:1px solid #4b5563;border-radius:20px;padding:18px;width:100%;max-width:420px"><div style="font-size:18px;font-weight:800;margin-bottom:10px">' + x.title + '</div><div style="font-size:15px;line-height:1.6">' + x.body + '</div>' +
    '<button class="btn ok" id="avisOk" style="margin-top:12px">OK, compris</button>' + (pops.list.length > 1 ? '<div class="small" style="margin-top:8px;text-align:center">' + (pops.list.length - 1) + ' autre(s) après</div>' : '') + '</div>';
  $('avisOk').onclick = () => { const a = popSeen(); a.push(x.key); try { localStorage.setItem('gothamVu', JSON.stringify(a.slice(-300))); } catch (e) {} pops.list.shift(); drawAvis(); };
}
// (B) Vente faite par le livreur
function venteHtml(s) {
  if (!s || s.statut !== 'ouverte') return '';
  const U = !!me.uber; // v61 : livreur Uber (Samuel) : Uber / pick-up, Cash · EMT · Crypto (pas de mélange), il confirme l'EMT / la crypto lui-même
  if (U && vt.mode === 'mix') vt.mode = 'cash';
  if (!vt.open) return (vt.ok ? '<div class="card" style="background:rgba(47,191,113,.12);border-color:rgba(47,191,113,.45);text-align:center"><b>✓ ' + esc(vt.ok) + '</b></div>' : '') +
    '<button class="btn ghost" id="vtOpen" style="margin-top:4px' + (U ? ';border:2px solid #f5b301' : '') + '">' + (U ? '➕ Ajouter une commande moi-même' : '➕ Ajouter une vente') + '</button>';
  if (U) {
    const tot = (Number(vt.L) || 0) * cfg.prixL + (Number(vt.XL) || 0) * cfg.prixXL, seg = (list, cur, attr) => '<div class="seg" style="margin:4px 0">' + list.map((x) => '<button ' + attr + '="' + x[0] + '" class="' + (cur === x[0] ? 'on' : '') + '">' + x[1] + '</button>').join('') + '</div>';
    const dig = vt.mode === 'int' ? 'l’EMT' : 'la crypto';
    return '<div class="card" style="border:2px solid #f5b301"><div style="font-weight:800;font-size:16px;margin-bottom:8px">➕ Nouvelle commande</div>' +
      '<div class="small">Client</div><input id="vtClient" value="' + esc(vt.client) + '" placeholder="Nom du client" maxlength="60">' +
      '<div style="display:flex;gap:8px"><div style="flex:1"><div class="small">L</div><input id="vtL" type="number" inputmode="numeric" min="0" value="' + esc(vt.L) + '"></div><div style="flex:1"><div class="small">XXL</div><input id="vtXL" type="number" inputmode="numeric" min="0" value="' + esc(vt.XL) + '"></div></div>' +
      '<div class="small">Livraison</div>' + seg([['uber', '🚕 Uber'], ['pickup', '🏠 Pick-up']], vt.typ, 'data-vty') +
      '<div class="small">Le client paie comment ? · total <b id="vtTot" style="color:var(--text)">' + money(tot) + '</b></div>' + seg([['cash', '🔵 Cash'], ['int', '🟡 EMT'], ['cry', '🟣 Crypto']], vt.mode, 'data-vm') +
      (vt.mode === 'cash' ? '<div class="small">Cash reçu (laisse vide = le total)</div><input id="vtRecu" type="number" inputmode="numeric" value="' + esc(vt.recu) + '" placeholder="' + tot + '">' : '') +
      (vt.mode === 'int' ? refInput('vtEnv', vt.env) : '') +
      (vt.mode !== 'cash' ? '<label class="chk" style="background:rgba(47,191,113,.10);border:1px solid rgba(47,191,113,.4);border-radius:12px;padding:10px;margin-top:6px"><input type="checkbox" id="vtVu"' + (vt.vu ? ' checked' : '') + '> <span><b>J’ai vu ' + dig + ' rentrer</b><br><span class="small">Obligatoire. Pas besoin du dispatch.</span></span></label>' : '') +
      (vt.err ? '<div class="err">' + esc(vt.err) + '</div>' : '') +
      '<div class="two" style="margin-top:8px"><button class="btn ghost sm" id="vtX">Fermer</button><button class="btn ok sm" id="vtGo"' + (vt.busy ? ' disabled' : '') + '>' + (vt.busy ? '…' : 'Enregistrer') + '</button></div></div>';
  }
  const tot = (Number(vt.L) || 0) * cfg.prixL + (Number(vt.XL) || 0) * cfg.prixXL, seg = (list, cur, attr) => '<div class="seg" style="margin:4px 0">' + list.map((x) => '<button ' + attr + '="' + x[0] + '" class="' + (cur === x[0] ? 'on' : '') + '">' + x[1] + '</button>').join('') + '</div>';
  return '<div class="card" style="border:2px solid #f5b301"><div style="font-weight:800;font-size:16px;margin-bottom:8px">➕ Ajouter une vente</div>' +
    '<div class="small">Client</div><input id="vtClient" value="' + esc(vt.client) + '" placeholder="Nom du client" maxlength="60">' +
    '<div style="display:flex;gap:8px"><div style="flex:1"><div class="small">L</div><input id="vtL" type="number" inputmode="numeric" min="0" value="' + esc(vt.L) + '"></div><div style="flex:1"><div class="small">XXL</div><input id="vtXL" type="number" inputmode="numeric" min="0" value="' + esc(vt.XL) + '"></div></div>' +
    '<div class="small">Paiement · total <b id="vtTot" style="color:var(--text)">' + money(tot) + '</b></div>' + seg([['cash', '🔵 Cash'], ['int', '🟡 EMT'], ['cry', '🟣 Crypto'], ['mix', 'Mélange']], vt.mode, 'data-vm') +
    (vt.mode === 'cash' ? '<div class="small">Cash reçu (laisse vide = le total)</div><input id="vtRecu" type="number" inputmode="numeric" value="' + esc(vt.recu) + '" placeholder="' + tot + '">'
      : vt.mode === 'mix' ? '<div class="small">Partie cash reçue ($) — le reste en EMT</div><input id="vtCash" type="number" inputmode="numeric" value="' + esc(vt.cash) + '">' : '') +
    (vt.mode !== 'cash' ? '<div class="small" style="color:#fca5a5;line-height:1.5">Le dispatch confirmera ' + (vt.mode === 'cry' ? 'la crypto' : 'l’EMT') + ' (🔴 pas encore reçu en attendant).</div>' : '') +
    (vt.err ? '<div class="err">' + esc(vt.err) + '</div>' : '') +
    '<div class="two" style="margin-top:8px"><button class="btn ghost sm" id="vtX">Fermer</button><button class="btn ok sm" id="vtGo"' + (vt.busy ? ' disabled' : '') + '>' + (vt.busy ? '…' : 'Enregistrer la vente') + '</button></div></div>';
}
function vtKeep() { [['vtClient', 'client'], ['vtL', 'L'], ['vtXL', 'XL'], ['vtCash', 'cash'], ['vtRecu', 'recu'], ['vtEnv', 'env']].forEach(([id, k]) => { if ($(id)) vt[k] = $(id).value; }); if ($('vtVu')) vt.vu = $('vtVu').checked; }
document.addEventListener('click', async (e) => {
  const t = e.target.closest && e.target.closest('#vtOpen,#vtX,#vtGo,[data-vm],[data-vty]'); if (!t || !me) return;
  if (t.id === 'vtOpen') { Object.assign(vt, { open: true, client: '', L: 0, XL: 0, mode: 'cash', cash: '', recu: '', err: '', env: '', vu: false, ok: '', typ: 'uber' }); return renderSoiree(); }
  if (t.id === 'vtX') { vt.open = false; return renderSoiree(); }
  vtKeep();
  if (t.dataset.vm) { vt.mode = t.dataset.vm; vt.vu = false; vt.err = ''; return renderSoiree(); }
  if (t.dataset.vty) { vt.typ = t.dataset.vty; vt.err = ''; return renderSoiree(); }
  // Enregistrer
  const s = mySoiree, L = Math.round(Number(vt.L) || 0), XL = Math.round(Number(vt.XL) || 0), tot = L * cfg.prixL + XL * cfg.prixXL, client = String(vt.client || '').trim();
  const fail = (x) => { vt.err = x; renderSoiree(); };
  if (!s || s.statut !== 'ouverte') return fail('Ta soirée doit être ouverte.');
  if (!client) return fail('Écris le nom du client.');
  if (!(L >= 0 && XL >= 0 && L + XL > 0)) return fail('Mets au moins 1 L ou 1 XXL.');
  const test = isTestName(client), mine = st(me.mid), qL = myCmds.reduce((a, x) => a + (x.L || 0), 0), qXL = myCmds.reduce((a, x) => a + (x.XL || 0), 0);
  if (!test && (L + qL > (mine.L || 0) || XL + qXL > (mine.XL || 0))) return fail('Pas assez de stock sur toi (' + qty(mine) + (qL + qXL ? ', avec ta file' : '') + ').');
  const mode = vt.mode, cashPart = Math.round(Number(vt.cash) || 0);
  if (mode === 'mix' && !(cashPart > 0 && cashPart < tot)) return fail('Écris la partie cash (entre 1 et ' + (tot - 1) + ' $).');
  const U = !!me.uber, env = String(vt.env || '').trim();
  if (U && mode === 'mix') return fail('Pas de mélange : choisis Cash, EMT ou Crypto.');
  const Rv = U && mode === 'int' ? normRef(env) : '';
  let R2 = []; if (Rv) { const bad = await refCheck(Rv); if (bad) return fail(bad); const rx = await rxPrep('vtEnv', Rv); if (rx.bad) return fail(rx.bad); R2 = rx.list; } else if (U && mode === 'int') return fail('Colle le numéro de référence de l’EMT.'); // v127
  if (U && mode !== 'cash' && !vt.vu) return fail('Coche « J’ai vu ' + (mode === 'int' ? 'l’EMT' : 'la crypto') + ' rentrer ».');
  const enc = mode === 'cash' ? tot : mode === 'mix' ? cashPart : 0;
  const recu = mode === 'cash' ? (String(vt.recu).trim() === '' ? tot : Math.max(0, Math.round(Number(vt.recu) || 0))) : enc;
  vt.busy = true; vt.err = ''; renderSoiree();
  try {
    const ref = doc(collection(db, 'commandes')), b = writeBatch(db);
    b.set(ref, Object.assign({ client: client.slice(0, 60), adresse: '', L, XL, frais: 0, encaisser: enc, paieMode: mode, crypto: null, paye: enc === 0, bloque: false,
      livreur: me.mid, livreurNom: me.nom, statut: 'livree', livreeLe: serverTimestamp(), creeLe: serverTimestamp(), cashRecu: recu, soiree: s.id, vente: true, venteJour: dayKey(soirStart()),
      nonRecu: mode !== 'cash' && !U }, U ? Object.assign({ type: vt.typ === 'pickup' ? 'pickup' : 'uber' }, Rv ? Object.assign({ emtRef: Rv }, rxObj(R2)) : {}, mode !== 'cash' ? { recuParLivreur: true } : {}) : {},
      test ? { test: true } : paies[me.mid] != null ? { paie: paies[me.mid] } : {}));
    if (Rv) { const vc = { id: ref.id, client, livreur: me.mid, livreurNom: me.nom }; refSet(b, Rv, vc); rxSet(b, R2, vc); delete RX.vtEnv; }
    if (!test) {
      b.set(doc(db, 'stocks', me.mid), { L: increment(-L), XL: increment(-XL), cmd: ref.id }, { merge: true });
      b.update(doc(db, 'soirees', s.id), { livrees: increment(1) });
    }
    await b.commit();
    notifyDispatch('🛒 ' + me.nom + ' a fait une vente : ' + client + ' · ' + qtyTxt({ L, XL }) + ' · ' + (mode === 'cash' ? recu + ' $ cash' : U ? (mode === 'int' ? tot + ' $ EMT réf. ' + Rv : tot + ' $ crypto') + ' · ✓ confirmé par ' + me.nom : mode === 'mix' ? enc + ' $ cash + EMT (à confirmer)' : mode === 'cry' ? 'crypto (à confirmer)' : 'EMT (à confirmer)'));
    vt.ok = U ? 'Commande de ' + client + ' enregistrée' : ''; if (U) { vt.client = ''; vt.L = 0; vt.XL = 0; vt.recu = ''; vt.env = ''; vt.vu = false; vt.mode = 'cash'; }
    vt.open = false; vt.busy = false; renderSoiree();
  } catch (err) { vt.busy = false; fail(msg(err)); }
});
document.addEventListener('input', (e) => { if (e.target && (e.target.id === 'vtL' || e.target.id === 'vtXL')) { vtKeep(); const el = $('vtTot'); if (el) el.textContent = money((Number(vt.L) || 0) * cfg.prixL + (Number(vt.XL) || 0) * cfg.prixXL); } });


// =====================================================================
// v44 : 💵 Cash — le solde de chacun continue d'un jour à l'autre (à partir de la soirée du 18 nov. 2026).
//       Solde = (cash encaissé − paie − frais − pourboires) − cash donné + cash reçu (remises « reçu ✓ »).
//       Onglet « 💵 Cash » (Wayne + dispatchs) : total pas encore rendu à Wayne, un solde par personne, journal jour par jour.
// =====================================================================
const CASH_START = new Date(2026, 10, 18, 6, 0, 0);
const cs = { busy: false, data: null, sel: null, err: '' };
const soirOf = (ms) => { const d = new Date(ms); if (d.getHours() < 6) d.setDate(d.getDate() - 1); d.setHours(6, 0, 0, 0); return d; };
// v75 : une livraison compte pour le jour où le livreur a commencé sa soirée (même s'il finit après 6 h).
const SOIR_T = {};
const ms0 = (t) => (t ? tsMs(t) : 0); // tsMs(vide) = maintenant ; ici on veut 0
async function soirLoad(list) {
  const ids = [...new Set((list || []).map((c) => c.soiree).filter((id) => id && !(id in SOIR_T)))];
  await Promise.all(ids.map((id) => getDoc(doc(db, 'soirees', id)).then((d) => { const x = d.exists() ? d.data() : null; SOIR_T[id] = x ? (ms0(x.ouverteLe) || ms0(x.creeLe)) : 0; }).catch(() => { SOIR_T[id] = 0; })));
  try { nuitIndex(list); } catch (e) { console.warn('v84', e); } // v84
}
const cmdT = (c) => tsMs(c.livreeLe) || tsMs(c.creeLe);
// Jusqu'au lendemain 14 h au plus (si la soirée est restée ouverte plus longtemps, on revient à l'heure).
// v84 : « nuit de travail » — livraisons d'un même livreur sans pause de 6 h ou plus = même nuit ; la nuit compte pour le jour
// de son début (1re livraison, ou début de la soirée s'il est dans les 6 h avant). Corrige les soirées sur 2 nuits (Jabari 22 nov.).
const NUIT = {}, NUIT_GAP = 6 * 3600000;
const nuitKey = (c) => (c.livreur || '') + '|' + cmdT(c) + '|' + (c.client || '');
function nuitIndex(list) {
  const by = {};
  (list || []).forEach((c) => { if (c && c.statut === 'livree' && c.livreur && cmdT(c)) (by[c.livreur] = by[c.livreur] || []).push(c); });
  Object.values(by).forEach((a) => {
    a.sort((x, y) => cmdT(x) - cmdT(y));
    let prev = 0, day = 0;
    a.forEach((c) => {
      const t = cmdT(c);
      if (!prev || t - prev >= NUIT_GAP) { const s0 = c.soiree && SOIR_T[c.soiree]; day = soirOf(s0 && s0 <= t && t - s0 < NUIT_GAP ? s0 : t).getTime(); }
      NUIT[nuitKey(c)] = day; prev = t;
    });
  });
}
function cmdDay(c) { if (c && c.statut === 'livree') { const n = NUIT[nuitKey(c)]; if (n) return n; } const t = cmdT(c), s0 = c.soiree && SOIR_T[c.soiree]; if (s0 && t >= s0 - 3600000) { const k = soirOf(s0).getTime(); if (t < k + 32 * 3600000) return k; } return soirOf(t).getTime(); }
// Remise (cash donné) : même jour que la dernière livraison de cette personne dans les 10 h avant ; sinon l'heure.
function remDayOf(t, cms) { let b = null; (cms || []).forEach((c) => { const ct = cmdT(c); if (ct <= t && t - ct < 36000000 && (!b || ct > cmdT(b))) b = c; }); return b ? cmdDay(b) : soirOf(t).getTime(); }
const remWho = (r) => (r.rend ? r.vers : r.de);
// v85 : argent qu'un dispatch complet (MOUSSE) remet à Wayne = argent ramassé avant → pas soustrait de sa journée, encadré à part.
const remDispW = (r) => !!r && r.vers === 'proprietaire' && !r.rend && !!(team[r.de] && team[r.de].role === 'complet');
function v75RemLine(r, k, drv) {
  if (!drv && remDispW(r) && r.de === k) return '<div style="margin:6px 14px;padding:10px;border-radius:12px;background:#0f2a1a;border:1px solid #166534"><b style="color:#86efac">💵 Remis à Wayne : ' + money(r.montant || 0) + '</b><div class="small">' + hm(tsMs(r.le)) + (r.statut === 'recue' ? ' ✓' : ' ⏳') + ' · argent ramassé avant — pas compté dans cette journée</div></div>'; // v85
  const give = r.de === k, ok = r.statut === 'recue', m = '<b>' + money(r.montant || 0) + '</b>';
  const qui = drv ? 'dispatch' : esc(give ? (r.versNom || nomDe(r.vers)) : (r.deNom || nomDe(r.de)));
  return '<div class="v75g' + (give ? '' : ' in') + '">' + (give ? '💵 ' : '💜 ') + hm(tsMs(r.le)) + ' · ' + (give ? (drv ? 'donné ' : 'a donné ') + m + (drv ? ' au ' : ' à ') + qui : (drv ? 'reçu ' : 'a reçu ') + m + ' ' + (drv ? 'du dispatch' : 'de ' + qui)) +
    (ok ? ' ✓' : ' <span style="color:#fcd34d">⏳ pas encore confirmé</span>') + '</div>';
}
// v69 : départ du compte par personne (members/{mid}.cashDepuis, ms) + remises à ignorer (cashExclu) — ex. Moo : jeudi 19 nov. réglé entre Wayne et lui.
const cutOf = (m) => ({ t: (m && Number(m.cashDepuis)) || 0, ex: (m && m.cashExclu) || [] });
function v107Bar(P) { const pc = P.base ? Math.max(0, Math.min(100, Math.round(P.rembourse / P.base * 100))) : 0; return '<div style="height:8px;background:#1f2937;border-radius:99px;overflow:hidden;margin:8px 0 4px"><i style="display:block;height:100%;width:' + pc + '%;background:#22c55e"></i></div>'; }
function v107Pret(P, id) { // v107 : carte « prêt » du livreur (pochon + Mon cash)
  const ln = (a, b, c) => '<div style="display:flex;justify-content:space-between;font-size:14px;padding:2px 0"><span>' + a + '</span><b style="color:' + c + '">' + b + '</b></div>';
  return '<div' + (id ? ' id="' + id + '"' : '') + ' style="cursor:pointer;min-width:240px;text-align:left"><div class="small">Tu dois à ' + OWNER + ' en ce moment</div><div style="font-size:28px;font-weight:900;color:#f87171;margin:2px 0 6px">' + money(P.tot) + '</div>' +
    ln('📒 Prêt restant', money(P.reste), '#f87171') + ln('💵 Cash sur toi', money(P.cash), Math.round(P.cash) > 0 ? '#fcd34d' : '#86efac') + v107Bar(P) +
    '<div class="small">' + money(P.rembourse) + ' remboursés sur ' + money(P.base) + ' · ta paye rembourse le prêt</div></div>';
}
async function soldeMoi() {
  let cm0 = null; try { const md = await getDoc(doc(db, 'members', me.mid)); cm0 = md.exists() ? md.data() : null; } catch (e) {}
  const cut = cutOf(cm0);
  const st0 = mySoiree && mySoiree.statut === 'ouverte' ? (ms0(mySoiree.ouverteLe) || ms0(mySoiree.creeLe)) : 0; // v75 : « ce soir » = depuis le début de sa soirée
  const mid = me.mid, d0 = new Date(Math.max(CASH_START.getTime(), cut.t)), t0 = st0 && st0 < soirStart().getTime() ? new Date(st0) : soirStart(), list = [];
  const qs = await getDocs(query(collection(db, 'commandes'), where('livreur', '==', mid), where('statut', '==', 'livree')));
  qs.forEach((x) => { const c = x.data(); if (tsMs(c.livreeLe) >= d0.getTime()) list.push(c); });
  const all = (sumUp(list)[0] || { reste: 0 }).reste, tonight = (sumUp(list.filter((c) => tsMs(c.livreeLe) >= t0.getTime()))[0] || { reste: 0 }).reste;
  let out = 0, outT = 0, inn = 0, innT = 0;
  const rs = await getDocs(query(collection(db, 'remises'), where('de', '==', mid)));
  rs.forEach((x) => { const r = x.data(), t = tsMs(r.le); if (r.statut !== 'recue' || t < d0.getTime() || cut.ex.includes(x.id)) return; out += r.montant || 0; if (t >= t0.getTime()) outT += r.montant || 0; });
  { // v54 : aussi pour le livreur (le dispatch lui rend l'argent qu'il a donné en trop)
    const rv = await getDocs(query(collection(db, 'remises'), where('vers', '==', mid)));
    rv.forEach((x) => { const r = x.data(), t = tsMs(r.le); if (r.statut !== 'recue' || t < d0.getTime() || cut.ex.includes(x.id)) return; inn += r.montant || 0; if (t >= t0.getTime()) innT += r.montant || 0; });
  }
  try { const seen = {}; // dette payée en cash = cash à remettre par celui qui l'a dans les mains (v97)
    for (const f of ['responsable', 'livreur']) { const dq = await getDocs(query(collection(db, 'dettes'), where(f, '==', mid)));
      dq.forEach((x) => { if (seen[x.id]) return; seen[x.id] = 1; const r = x.data(), t = tsMs(r.regleLe); if (!detteCashOn(r) || detteHolder(r) !== mid || t < d0.getTime()) return; inn += r.montant || 0; if (t >= t0.getTime()) innT += r.montant || 0; }); } } catch (e) {}
  try { const bq = await getDocs(query(collection(db, 'bonus'), where('mid', '==', mid), where('statut', '==', 'ok'))); // v73 (v82 : statut filtré) : bonus acceptés = gardés du cash
    bq.forEach((x) => { const b = x.data(), t = tsMs(b.le); if (b.statut !== 'ok' || t < d0.getTime()) return; out += b.montant || 0; if (t >= t0.getTime()) outT += b.montant || 0; }); } catch (e) {}
  try { const dq = await getDocs(query(collection(db, 'depenses'), where('mid', '==', mid))); // v92 : dépenses (en attente ou approuvées)
    dq.forEach((x) => { const b = x.data(), t = tsMs(b.le); if (!['ok', 'attente'].includes(b.statut) || t < d0.getTime()) return; out += v92Val(b); if (t >= t0.getTime()) outT += v92Val(b); }); } catch (e) {}
  const tot = all - out + inn, ceSoir = tonight - outT + innT;
  // v107 : prêt (ex. Samuel 950 $) : sa paye rembourse le prêt ; le cash ramassé reste à remettre au complet.
  const pr = cm0 && cm0.pret && cm0.pret.base > 0 ? cm0.pret : null;
  if (pr) { const dep = Number(pr.depuis) || 0, G = list.filter((c) => tsMs(c.livreeLe) >= dep && !c.test).reduce((a, c) => { const r = sumUp([c])[0]; return a + (r ? r.cash - r.reste : 0); }, 0);
    const B = pr.base + (Number(pr.cashPret) || 0); // v137 : cash « mangé » déplacé dans le prêt (le total dû ne change pas)
    const reste = Math.max(0, B - G), T = tot + pr.base;
    return { tot: T, ceSoir, avant: 0, pret: { base: B, depuis: dep, rembourse: Math.min(B, G), reste, cash: T - reste, tot: T } }; }
  return { tot, ceSoir, avant: tot - ceSoir };
}
async function loadCash() {
  const box = $('cashTab'); if (!box || !(isOwner() || isStaff())) return;
  cs.busy = true; drawCash();
  try {
    const far = new Date(Date.now() + 2 * 86400000);
    const [cm, rems, bons, deps] = await Promise.all([rangeDocs('commandes', 'livreeLe', CASH_START, far), rangeDocs('remises', 'le', CASH_START, far), isOwner() || me.role === 'complet' ? rangeDocs('bonus', 'le', CASH_START, far) : Promise.resolve([]), rangeDocs('depenses', 'le', CASH_START, far)]);
    let dts = []; if (canDette()) { try { const q = await getDocs(collection(db, 'dettes')); q.forEach((x) => dts.push(Object.assign({ id: x.id }, x.data()))); } catch (e) {} }
    const P = {};
    const per = (id, nom) => P[id] || (P[id] = { id, nom: nom || nomDe(id), solde: 0, dette: 0, days: {} });
    await soirLoad(cm); const byP = {}; cm.forEach((c) => { if (c.statut === 'livree' && c.livreur) (byP[c.livreur] = byP[c.livreur] || []).push(c); }); // v75
    const dayK = (p, k) => p.days[k] || (p.days[k] = { k, n: 0, cash: 0, garde: 0, lines: [] });
    const day = (p, ms) => dayK(p, soirOf(ms).getTime());
    const skip = (id, t, rid) => { const k = cutOf(team[id]); return t < k.t || (rid && k.ex.includes(rid)); };
    cm.filter((c) => c.statut === 'livree' && !c.test && c.livreur && !skip(c.livreur, tsMs(c.livreeLe))).forEach((c) => {
      const p = per(c.livreur, c.livreurNom), d = dayK(p, cmdDay(c)), r = sumUp([c])[0]; if (!r) return;
      d.n += c.extraDe ? 0 : 1; d.cash += r.cash; d.garde += r.cash - r.reste; d.paie = (d.paie || 0) + (r.paie || 0); d.frais = (d.frais || 0) + (r.frais || 0); d.tips = (d.tips || 0) + (r.tips || 0); p.solde += r.reste;
    });
    rems.forEach((r) => {
      const t = tsMs(r.le), ok = r.statut === 'recue', att = r.statut === 'attente';
      if (!ok && !att) return;
      if (r.de && r.de !== 'proprietaire' && !skip(r.de, t, r.id)) { const p = per(r.de, r.deNom); dayK(p, remDayOf(t, byP[r.de])).lines.push({ t, txt: '→ ' + (r.versNom || nomDe(r.vers)), m: -(r.montant || 0), ok, att }); if (ok) p.solde -= r.montant || 0; }
      if (r.vers && r.vers !== 'proprietaire' && !skip(r.vers, t, r.id)) { const p = per(r.vers, r.versNom); dayK(p, remDayOf(t, byP[r.vers])).lines.push({ t, txt: 'Reçu de ' + (r.deNom || nomDe(r.de)), m: r.montant || 0, ok, att }); if (ok) p.solde += r.montant || 0; if (att && r.rend) p.rendAtt = (p.rendAtt || 0) + (r.montant || 0); }
    });
    // v73 : bonus (gardé du cash comme la paye) ; en attente = affiché seulement.
    bons.forEach((b) => { if (!b.mid || !['ok', 'attente'].includes(b.statut) || !(b.montant > 0)) return; const t = tsMs(b.le); if (skip(b.mid, t)) return; const p = per(b.mid, b.nom);
      day(p, t).lines.push({ t, txt: '🎁 Bonus · ' + (b.raison || ''), m: -(b.montant || 0), ok: b.statut === 'ok', att: b.statut === 'attente', lab: b.statut === 'ok' ? '✓ accepté · de ' + (b.parNom || '') : '⏳ pas encore accepté · de ' + (b.parNom || '') });
      if (b.statut === 'ok') p.solde -= b.montant || 0; });
    // v92 : dépenses (en attente ou approuvées) = enlevées tout de suite de ce qu'il doit remettre ; refusées = rien.
    deps.forEach((x) => { if (!x.mid || !['ok', 'attente'].includes(x.statut)) return; const t = tsMs(x.le); if (skip(x.mid, t)) return; const p = per(x.mid, x.nom), v = v92Val(x);
      day(p, t).lines.push({ t, txt: '🧾 Dépense · ' + v92Lab(x), m: -v, dep: true, ok: x.statut === 'ok', att: x.statut === 'attente', lab: x.statut === 'ok' ? '✓ approuvée par ' + (x.parNom || '') : '⏳ pas encore approuvée' }); p.solde -= v; });
    // Dettes : ouvertes = notées à part (pas encore de cash) ; réglées en cash = le cash s'ajoute au solde du responsable.
    dts.forEach((x) => {
      const rid = x.responsable; if (!rid || rid === 'dispatch' || rid === 'proprietaire') return;
      if (skip(rid, tsMs(x.statut === 'reglee' ? x.regleLe : x.creeLe))) return;
      if (x.statut === 'ouverte') { const p = per(rid); p.dette += x.montant || 0; day(p, tsMs(x.creeLe)).lines.push({ t: tsMs(x.creeLe), txt: '📒 Dette ouverte · ' + (x.client || ''), m: 0, dm: x.montant || 0, att: true }); }
    });
    dts.forEach((x) => { // v97 : dette payée → la ligne va chez celui qui a le cash (ou le responsable pour l'EMT)
      if ((x.statut !== 'reglee' && x.statut !== 'payee_att') || tsMs(x.regleLe) < CASH_START.getTime()) return;
      const cash = x.regleMode === 'cash', rid = cash ? detteHolder(x) : x.responsable; if (!rid || rid === 'dispatch' || rid === 'proprietaire') return;
      if (skip(rid, tsMs(x.regleLe))) return; const p = per(rid), att = x.statut === 'payee_att';
      day(p, tsMs(x.regleLe)).lines.push({ t: tsMs(x.regleLe), txt: '📒 Dette payée ' + (cash ? 'en cash' : 'par EMT') + ' · ' + (x.client || '') + (att ? ' ⏳' : ''), m: cash ? (x.montant || 0) : 0, dm: cash ? 0 : x.montant || 0, ok: !att, att });
      if (cash) p.solde += x.montant || 0;
    });
    Object.keys(team).forEach((id) => { const pr = team[id] && team[id].pret; if (!pr || !(pr.base > 0)) return; // v107 : prêt (paye → prêt, cash à part)
      const p = per(id), dep = Number(pr.depuis) || 0; let G = 0;
      cm.forEach((c) => { if (c.statut === 'livree' && !c.test && c.livreur === id && tsMs(c.livreeLe) >= dep) { const r = sumUp([c])[0]; if (r) G += r.cash - r.reste; } });
      const B = pr.base + (Number(pr.cashPret) || 0); // v137 : cash « mangé » → prêt
      p.pretB = B; p.pretD = dep; p.pretG = Math.min(B, G); p.pretR = Math.max(0, B - G); p.solde += pr.base; p.pretC = p.solde - p.pretR; });
    cs.data = Object.values(P).filter((p) => !retires.has(p.id)).sort((a, b) => b.solde - a.solde); cs.raw = { cm, rems, dts }; cs.err = '';
    v86Load(cm); // v86 : crypto chez MOUSSE
  } catch (e) { cs.err = msg(e); }
  cs.busy = false; drawCash();
}
function v107Row(p, o) { // v107 : ligne d'un livreur qui rembourse un prêt
  const dt = new Date(p.pretD || Date.now()).toLocaleDateString('fr-CA', { day: 'numeric', month: 'short' });
  const ln = (a, b, c) => '<div style="display:flex;justify-content:space-between;font-size:14px;padding:3px 0"><span>' + a + '</span><b style="color:' + (c || 'inherit') + '">' + b + '</b></div>';
  return '<div class="card" style="padding:0;overflow:hidden;margin-bottom:8px;border-color:' + (o ? '#f5b301' : '#7f1d1d') + '"><div data-cs="' + esc(p.id) + '" style="display:flex;justify-content:space-between;align-items:center;padding:12px 14px 6px;cursor:pointer"><div><b style="font-size:16px">' + esc(p.nom) + '</b> <span class="small">livreur</span> <span style="background:#3b1111;color:#fca5a5;border-radius:6px;padding:1px 6px;font-size:11px;font-weight:800">📒 PRÊT</span>' +
    '<div class="small">te doit en tout · prêt de ' + money(p.pretB) + ' depuis le ' + esc(dt) + (p.dette ? ' · <span style="color:#f87171">📒 ' + money(p.dette) + ' en dettes</span>' : '') + '</div></div><b style="font-size:19px;color:#f87171;white-space:nowrap">' + money(p.solde) + ' ' + (o ? '▲' : '▼') + '</b></div>' +
    '<div data-cs="' + esc(p.id) + '" style="padding:0 14px 10px;cursor:pointer">' + ln('📒 Prêt restant', money(p.pretR), '#f87171') + ln('💵 Cash sur lui', money(p.pretC), Math.round(p.pretC) > 0 ? '#fcd34d' : '#86efac') + '</div>' +
    (o ? '<div style="padding:8px 14px 10px;border-top:1px solid var(--line)">' + ln('Prêt de départ (' + esc(dt) + ')', money(p.pretB)) + ln('Remboursé par sa paye', '−' + money(p.pretG), '#86efac') + ln('<b>Reste à rembourser</b>', money(p.pretR), '#f87171') +
      v107Bar({ base: p.pretB, rembourse: p.pretG }) + '<div class="small">' + money(p.pretG) + ' remboursés sur ' + money(p.pretB) + (p.pretR > 0 ? ' · ~' + Math.ceil(p.pretR / 25) + ' livraisons avant 0 $' : ' · ✓ prêt remboursé') + '</div></div>' : '');
}
function drawCash() {
  const box = $('cashTab'); if (!box) return;
  const L = cs.data || [], tot = L.reduce((a, p) => a + p.solde, 0);
  let h = '<div class="card"><div style="display:flex;justify-content:space-between;align-items:center"><div class="label" style="margin:0">💵 Cash pas encore rendu à ' + OWNER + '</div><button class="linkbtn" id="csReload">↻</button></div>' +
    '<div style="font-size:26px;font-weight:900;margin:6px 0 2px">' + (cs.busy && !cs.data ? '…' : money(tot)) + '</div><div class="small">Le solde de chacun continue d’un jour à l’autre (depuis la soirée du 18 nov.).</div>' + (cs.err ? '<div class="err">' + esc(cs.err) + '</div>' : '') + '</div>';
  h += v82Html(); // v82 : bonus de Lost à valider
  h += v86Html(); // v86 : crypto chez MOUSSE
  // v58 : le fil privé avec chaque dispatch complet (MOUSSE), pour Wayne.
  if (isOwner()) Object.keys(team).filter((id) => team[id].role === 'complet' && team[id].actif !== false).forEach((id) => {
    const p = L.find((x) => x.id === id), att = (rm.toMe || []).some((r) => r.de === id && r.statut === 'attente');
    h += '<div class="card" data-fil="' + esc(id) + '" style="display:flex;justify-content:space-between;align-items:center;cursor:pointer;padding:12px 14px"><span style="font-size:16px"><b>🤝 ' + esc(team[id].nom) + '</b>' + (filUnread(id) || att ? ' <span style="display:inline-block;width:9px;height:9px;border-radius:50%;background:#ef4444;vertical-align:middle"></span>' : '') + '</span><span>' + (p ? 'te doit <b>' + money(p.solde) + '</b>' : '') + ' ›</span></div>';
  });
  if (!L.length && !cs.busy) h += '<div class="card small">Rien pour l’instant.</div>';
  L.forEach((p) => {
    const o = cs.sel === p.id, disp = team[p.id] && ['complet', 'limite'].includes(team[p.id].role);
    h += p.pretB ? v107Row(p, o) : '<div class="card" style="padding:0;overflow:hidden;margin-bottom:8px' + (o ? ';border-color:#f5b301' : '') + '"><div data-cs="' + esc(p.id) + '" style="display:flex;justify-content:space-between;align-items:center;padding:12px 14px;cursor:pointer"><div><b style="font-size:16px">' + esc(p.nom) + '</b> <span class="small">' + (disp ? 'dispatch' : 'livreur') + '</span>' +
      (cutOf(team[p.id]).t ? '<div class="small" style="color:#93c5fd">compté depuis le ' + esc(new Date(cutOf(team[p.id]).t).toLocaleDateString('fr-CA', { weekday: 'short', day: 'numeric', month: 'short' })) + (team[p.id].cashNote ? ' · ' + esc(team[p.id].cashNote) : '') + '</div>' : '') + '<div class="small">' + (Math.round(p.solde) ? (disp ? 'sur lui' : p.solde < 0 ? 'on lui doit' : 'à remettre') : '✓ tout remis') + (p.dette ? ' · <span style="color:#f87171">📒 ' + money(p.dette) + ' en dettes</span>' : '') + '</div></div><b style="font-size:19px;color:' + (Math.round(p.solde) ? '#fcd34d' : '#86efac') + '">' + money(p.solde) + ' ' + (o ? '▲' : '▼') + '</b></div>';
    if (!disp && p.rendAtt && (isStaff() || isOwner())) h += '<div style="padding:8px 14px 12px;border-top:1px solid var(--line);color:#c4b5fd">⏳ <b>' + money(p.rendAtt) + '</b> donné · attend que ' + esc(p.nom) + ' confirme « Reçu ✓ »</div>';
    else if (!disp && Math.round(p.solde) < 0 && (isStaff() || isOwner())) h += '<div style="padding:8px 14px 12px;border-top:1px solid var(--line)"><div style="color:#c4b5fd;font-weight:800;margin-bottom:6px">💜 Tu lui dois ' + money(-p.solde) + '</div>' +
      (cs.rend === p.id ? '<button class="btn sm" style="background:#7c3aed;color:#fff" data-rend="' + esc(p.id) + '">Sûr ? Appuie encore : je lui ai donné ' + money(-p.solde) + '</button>' : '<button class="btn sm" style="background:#7c3aed;color:#fff" data-rend="' + esc(p.id) + '">💵 Je lui ai donné ' + money(-p.solde) + '</button>') + '<div class="small" style="margin-top:4px">Il devra confirmer « Reçu ✓ ».</div></div>';
    { const dest = Object.keys(team).find((x) => team[x].role === 'complet' && team[x].actif); // v139 : le propriétaire transfère le cash de quelqu'un au dispatch (il doit confirmer « Reçu »)
      if (o && isOwner() && dest && dest !== p.id && team[p.id] && Math.round(p.solde) > 0 && !p.pretB) h += '<div style="padding:8px 14px 12px;border-top:1px solid var(--line)">' + (cs.tr === p.id ? '<button class="btn sm" data-tr="' + esc(p.id) + '">Sûr ? Appuie encore : ' + esc(p.nom) + ' donne ' + money(p.solde) + ' à ' + esc(team[dest].nom) + '</button>' : '<button class="btn sm" data-tr="' + esc(p.id) + '">↪️ Transférer son cash (' + money(p.solde) + ') à ' + esc(team[dest].nom) + '</button>') + '<div class="small" style="margin-top:4px">' + esc(team[dest].nom) + ' reçoit la notification et confirme « Reçu ✓ ».</div></div>'; }
    if (o && !disp && (isOwner() || me.role === 'complet')) h += v73BonForm(p); // v73
    if (o) Object.values(p.days).sort((a, b) => b.k - a.k).forEach((d) => {
      h += '<div style="padding:6px 14px;background:var(--card2);border-top:1px solid var(--line);font-size:11px;color:var(--muted);text-transform:uppercase;letter-spacing:.06em">' + esc(new Date(d.k).toLocaleDateString('fr-CA', { weekday: 'short', day: 'numeric', month: 'short' })) + '</div>';
      const row = (txt, m, sub, col) => '<div style="padding:7px 14px;border-top:1px solid var(--line);font-size:13px;display:flex;justify-content:space-between;gap:8px"><span>' + txt + (sub ? '<div class="small">' + sub + '</div>' : '') + '</span><b style="color:' + col + ';white-space:nowrap">' + m + '</b></div>';
      if (d.n) { h += row(d.n + ' livraison' + (d.n > 1 ? 's' : '') + ' · cash encaissé', '+' + money(d.cash), '', '#86efac'); if (d.garde) h += row(p.pretB ? 'Paye → rembourse le prêt' : 'Gardé (paie, frais, pourboires)', '−' + money(d.garde), '', '#fca5a5'); }
      d.lines.sort((a, b) => a.t - b.t).forEach((l) => {
        if (l.dm != null && !l.m) { h += row(esc(l.txt), money(l.dm), (l.ok ? 'réglée · ' : 'pas comptée tant qu’elle n’est pas payée · ') + hm(l.t), '#f87171'); return; }
        h += row(esc(l.txt), (l.m > 0 ? '+' : '−') + money(Math.abs(l.m)), l.lab ? esc(l.lab) + ' · ' + hm(l.t) : l.dm != null ? 'réglée · ' + hm(l.t) : l.ok ? '✓ reçu · ' + hm(l.t) : '⏳ en attente · ' + hm(l.t), l.att ? 'var(--muted)' : l.m > 0 ? '#86efac' : '#fca5a5'); });
    });
    h += '</div>';
  });
  box.innerHTML = h;
  box.querySelectorAll('[data-fil]').forEach((el) => { el.onclick = () => openFil(el.dataset.fil); });
  if (fil.open) drawFil();
  box.querySelectorAll('[data-cs]').forEach((el) => { el.onclick = () => { cs.sel = cs.sel === el.dataset.cs ? null : el.dataset.cs; drawCash(); }; });
  if ($('csReload')) $('csReload').onclick = () => loadCash();
  v73BindBon(box); // v73
  v82Bind(box); // v82
  v86Bind(box); // v86
  box.querySelectorAll('[data-tr]').forEach((el) => { el.onclick = async (e) => { e.stopPropagation(); // v139
    const id = el.dataset.tr, p = (cs.data || []).find((x) => x.id === id), dest = Object.keys(team).find((x) => team[x].role === 'complet' && team[x].actif); if (!p || !dest || !isOwner()) return;
    if (cs.tr !== id) { cs.tr = id; return drawCash(); }
    cs.tr = null; el.disabled = true; const m = Math.round(p.solde);
    try { await setDoc(doc(collection(db, 'remises')), { de: id, deNom: p.nom, vers: dest, versNom: team[dest].nom, montant: m, statut: 'attente', le: serverTimestamp(), par: myMid(), note: 'transfert fait par ' + OWNER });
      notifyDispatch('💵 ' + p.nom + ' te donne ' + money(m) + ' cash', dest); cs.err = ''; } catch (e2) { cs.err = msg(e2); }
    loadCash();
  }; });
  box.querySelectorAll('[data-rend]').forEach((el) => { el.onclick = async () => {
    const id = el.dataset.rend, p = (cs.data || []).find((x) => x.id === id); if (!p) return;
    if (cs.rend !== id) { cs.rend = id; return drawCash(); }
    cs.rend = null; el.disabled = true;
    try { await rendreA(id, p.nom, -p.solde); cs.err = ''; } catch (e) { cs.err = msg(e); }
    loadCash();
  }; });
}


// =====================================================================
// v46 : une dette se ferme toute seule quand le paiement de sa commande est confirmé après coup
//       (« ✓ EMT / crypto reçu », paiement changé dans l'Historique et accepté par le livreur…).
//       Tourne chez Wayne et MOUSSE (ceux qui peuvent régler une dette), chaque minute.
// =====================================================================
// v140 : quantité changée à la porte → le détail du paiement (cmdPrive) suit, même si le dispatch n'avait pas l'écran ouvert.
let v140Last = 0, v140First = true;
async function v140QtySweep() {
  if (!(isOwner() || isStaff()) || Date.now() - v140Last < 5 * 60000) return; v140Last = Date.now();
  const since = new Date(Date.now() - (v140First ? 30 : 3) * 86400000); v140First = false;
  const qs = await getDocs(query(collection(db, 'commandes'), where('qtyLe', '>=', since)));
  for (const x of qs.docs) { const c = x.data(); if (!c.qtyLe || c.test) continue;
    const ms = tsMs(c.qtyLe), ps = await getDoc(doc(db, 'cmdPrive', x.id)); if (!ps.exists()) continue; const p = ps.data();
    if (p.qtyMs === ms || p.porteMs) continue;
    const t0 = p.total0 != null ? p.total0 : (p.total || 0), tN = t0 + (c.qtyDelta || 0);
    const up = { total0: t0, total: tN, qtyMs: ms };
    const md = c.paieMode || p.mode; if (md !== p.mode) up.mode = md;
    if (md === 'cash') up.cash = tN; // le reste du paiement (EMT, crypto…) ne change pas : le cash prend la différence
    else if (md === 'mix' || md === 'mixc' || md === 'mix3') up.cash = Math.max(0, tN - (Number(p.interac) || 0) - (Number(p.cryPart) || 0) - (Number(p.padPart) || 0) - (Number(p.carte) || 0));
    await setDoc(doc(db, 'cmdPrive', x.id), up, { merge: true }).catch(() => {});
  }
}
async function detteSweep() {
  if (!canDette()) return;
  try { await emtDettes(); } catch (e) { console.warn('emtDettes', e); }
  try { await emtSansRef(); } catch (e) { console.warn('emtSansRef', e); }
  try { await v140QtySweep(); } catch (e) { console.warn('qtySweep', e); }
  try {
    const qs = await getDocs(query(collection(db, 'commandes'), where('dette', '!=', null)));
    const list = []; qs.forEach((d) => list.push(d));
    for (const d of list) {
      const c = Object.assign({ id: d.id }, d.data());
      if (!c.dette || c.statut !== 'livree' || c.nonRecu || c.chg || c.bloque) continue;
      const ds = await getDoc(doc(db, 'dettes', c.dette)); if (!ds.exists()) continue;
      const x = ds.data(); if (x.statut !== 'ouverte') { if (x.statut === 'reglee') await writeBatch(db).update(doc(db, 'commandes', c.id), { dette: null }).commit(); continue; }
      const t0 = tsMs(x.decideLe || x.creeLe);
      const conf = [c.confirmeLe, c.chgRep === 'ok' ? c.chgRepLe : null, c.paieModLe && !c.chg ? c.paieModLe : null].filter(Boolean).map(tsMs).filter((t) => t > t0).sort((a, b) => b - a)[0];
      if (!conf) continue;
      const mode = c.paieMode === 'cash' ? 'cash' : c.paieMode === 'cry' || c.paieMode === 'mixc' ? 'cry' : 'int';
      const nom = c.confirmeNom || c.paieModNom || OWNER, par = c.confirmePar || c.paieModPar || myMid();
      const b = writeBatch(db);
      b.update(doc(db, 'dettes', c.dette), { statut: 'reglee', regleMode: mode, reglePar: par, regleParNom: nom, regleLe: new Date(conf), regleAuto: true });
      b.update(doc(db, 'commandes', c.id), { dette: null });
      b.set(doc(db, 'cmdPrive', c.id), { dette: null }, { merge: true });
      await b.commit();
    }
  } catch (e) { console.warn('detteSweep', e); }
}


// v133 : un EMT / crypto « pas reçu » va tout de suite dans les Dettes (dette normale, réglée comme les autres).
//        Une seule fois par livraison (n° de dette « emt-<commande> »). Si « ✓ reçu » est touché dans l'Historique, detteSweep la règle toute seule.
async function emtDettes() {
  const qs = await getDocs(query(collection(db, 'commandes'), where('nonRecu', '==', true)));
  for (const d of qs.docs) {
    const c = Object.assign({ id: d.id }, d.data());
    if (c.statut !== 'livree' || c.test || c.annuleTest || c.dette) continue;
    const did = 'emt-' + c.id;
    if ((await getDoc(doc(db, 'dettes', did))).exists()) continue;
    const deja = await getDocs(query(collection(db, 'dettes'), where('cmd', '==', c.id)));
    if (deja.docs.some((x) => x.data().statut !== 'refusee')) continue;
    const p = (await getDoc(doc(db, 'cmdPrive', c.id))).data() || {};
    let m = Math.round((Number(p.interac) || 0) + (Number(p.cryPart) || 0));
    if (!m && p.next) m = Math.round((Number(p.next.interac) || 0) + (Number(p.next.cryPart) || 0));
    if (!m) m = Math.round((Number(p.total) || 0) - (Number(c.cashRecu) || 0));
    if (!(m > 0)) continue;
    const cry = (c.paieMode === 'cry' || c.paieMode === 'mixc') && !Number(p.interac);
    const b = writeBatch(db);
    b.set(doc(db, 'dettes', did), { client: String(c.client || 'client').slice(0, 60), montant: m, responsable: c.livreur || myMid(), livreur: c.livreur || '', livreurNom: c.livreurNom || nomDe(c.livreur || ''),
      cmd: c.id, note: (cry ? '🟣 Crypto' : '📲 EMT') + ' pas reçu (ajoutée toute seule)', statut: 'ouverte', creePar: myMid(), creeParNom: me.nom || OWNER, creeLe: serverTimestamp() });
    b.update(doc(db, 'commandes', c.id), { dette: did });
    b.set(doc(db, 'cmdPrive', c.id), { dette: did }, { merge: true });
    await b.commit();
  }
}

// v134 : un EMT marqué « reçu » sans n° de référence (et sans dette) → notification à Wayne, une seule fois par livraison.
const REF_DEPUIS = new Date('2026-12-21T06:00:00Z').getTime();
async function emtSansRef() {
  const t0 = new Date(Math.max(REF_DEPUIS, Date.now() - 2 * 86400000));
  const qs = await getDocs(query(collection(db, 'commandes'), where('livreeLe', '>=', t0)));
  for (const d of qs.docs) {
    const c = Object.assign({ id: d.id }, d.data());
    if (c.statut !== 'livree' || c.test || c.annuleTest || c.nonRecu || c.refAlerte || c.dette || !['int', 'mix', 'mix3'].includes(c.paieMode)) continue;
    if (c.emtRef || (c.emtRefs2 || []).length) continue;
    const p = (await getDoc(doc(db, 'cmdPrive', c.id))).data() || {};
    const m = Math.round(Number(p.interac) || 0); if (!(m > 0) || (Number(p.padPart) || 0) >= m) continue;
    const dj = await getDocs(query(collection(db, 'dettes'), where('cmd', '==', c.id)));
    if (dj.docs.some((x) => x.data().statut !== 'refusee')) continue;
    await writeBatch(db).update(doc(db, 'commandes', c.id), { refAlerte: true }).commit();
    notifyMsg('proprietaire', '⚠️ EMT sans n° de réf. : ' + (c.client || 'client') + ' · ' + money(m) + ' · ' + (c.livreurNom || nomDe(c.livreur || '')) + ' — marqué reçu sans preuve.');
  }
}

// =====================================================================
// v47 : mise à jour forcée — toutes les 2 minutes (et quand on revient dans l'app), on regarde la version
//       d'app.js dans index.html. Plus récente → bande bleue, mise à jour après 10 s (ou tout de suite),
//       mais jamais pendant qu'on écrit dans une case.
// =====================================================================
const APP_V = 140;
const maj = { v: 0, t: null, left: 0 };
const typingNow = () => { const a = document.activeElement; return a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA') && String(a.value || '').length > 0; };
async function majCheck() {
  try {
    const t = await fetch('index.html?maj=' + Date.now(), { cache: 'no-store' }).then((r) => r.text());
    const m = t.match(/app\.js\?v=(\d+)/); const v = m ? Number(m[1]) : 0;
    if (v > APP_V && !maj.v) { maj.v = v; maj.left = 10; majTick(); }
  } catch (e) {}
}
function majGo() { try { location.reload(); } catch (e) {} }
function majTick() {
  let b = $('majBan');
  if (!b) { b = document.createElement('div'); b.id = 'majBan'; b.style.cssText = 'position:fixed;left:12px;right:12px;bottom:calc(env(safe-area-inset-bottom, 0px) + 14px);background:#10233f;border:1px solid #2563eb;color:#bfdbfe;border-radius:16px;padding:12px 14px;font-size:14px;line-height:1.5;z-index:70;max-width:520px;margin:0 auto'; document.body.appendChild(b); }
  const w = typingNow();
  b.innerHTML = '🔄 <b>Nouvelle version de Gotham</b><br>' + (w ? 'Elle se fera quand tu auras fini d’écrire.' : 'Mise à jour dans ' + maj.left + ' s…') + '<button class="btn ok sm" id="majNow" style="margin-top:8px">Mettre à jour maintenant</button>';
  $('majNow').onclick = majGo;
  if (!w) maj.left -= 1;
  if (maj.left < 0) return majGo();
  clearTimeout(maj.t); maj.t = setTimeout(majTick, 1000);
}
setTimeout(majCheck, 20000); setInterval(majCheck, 120000);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') majCheck(); });

// =====================================================================
// v58 : fil privé Wayne ↔ MOUSSE (dispatch complet) pour le cash.
//  - fils/{mid} : { ouvert, ouvertLe, fermeLe, vuW, vuM, dernierW, dernierM } (Wayne ouvre/ferme).
//  - filmsg/{id} : { fil: mid, de: 'proprietaire' | mid, txt, le } (messages du fil).
//  - Chaque remise de MOUSSE à Wayne montre d'où vient l'argent : ce qui est entré chez lui
//    (cash des livreurs reçu + ses livraisons + dettes réglées cash), du plus ancien au plus récent.
// =====================================================================
const fil = { docs: {}, open: null, msgs: [], stopMsgs: null, edit: null, txt: '', remTxt: '', err: '', poke: null };
function filMine() { return me && me.role === 'complet' && !isOwner(); }
function startFil() {
  if (!me) return;
  if (isOwner()) stops.push(onSnapshot(collection(db, 'fils'), (qs) => { fil.docs = {}; qs.forEach((d) => { fil.docs[d.id] = d.data(); }); filBtnDraw(); if ($('cashTab') && !$('cashTab').closest('.hide')) drawCash(); if (fil.open) drawFil(); }, () => {}));
  else if (filMine()) stops.push(onSnapshot(doc(db, 'fils', me.mid), (s) => {
    const was = fil.docs[me.mid]; fil.docs = {}; if (s.exists()) fil.docs[me.mid] = s.data();
    const d = fil.docs[me.mid];
    if (d && d.ouvert && (!was || !was.ouvert)) bip();
    if (d && was && (d.dernierW || 0) > (was.dernierW || 0) && fil.open !== me.mid) bip();
    if (fil.open && !(d && d.ouvert)) filClose();
    filBtnDraw(); if (fil.open) drawFil();
  }, () => {}));
  stops.push(() => { filClose(); const b = $('filBtn'); if (b) b.remove(); fil.docs = {}; });
}
function filUnread(mid) {
  const d = fil.docs[mid]; if (!d) return false;
  return isOwner() ? (d.dernierM || 0) > (d.vuW || 0) : (d.dernierW || 0) > (d.vuM || 0);
}
function filBtnDraw() {
  if (!filMine()) return;
  const d = fil.docs[me.mid]; let b = $('filBtn');
  if (!(d && d.ouvert)) { if (b) b.remove(); return; }
  if (!b) { b = document.createElement('button'); b.id = 'filBtn'; b.title = 'Fil avec ' + OWNER; b.style.cssText = 'background:#2b3240;border:1px solid #4a5363;border-radius:12px;font-size:22px;line-height:1;padding:5px 9px;cursor:pointer;vertical-align:middle;position:relative;margin-right:4px';
    const c = $('cashBtn'); if (c && c.parentNode) c.parentNode.insertBefore(b, c); else return; b.onclick = (e) => { e.stopPropagation(); openFil(me.mid); }; }
  b.innerHTML = '🤝' + (filUnread(me.mid) ? '<i style="position:absolute;top:-4px;right:-4px;width:12px;height:12px;border-radius:50%;background:#ef4444;border:2px solid #0b0b0d"></i>' : '');
}
function filPoke() { if (!fil.open) return; clearTimeout(fil.poke); fil.poke = setTimeout(() => loadCash(), 700); }
function openFil(mid) {
  fil.open = mid; fil.edit = null; fil.err = ''; fil.msgs = [];
  if (fil.stopMsgs) fil.stopMsgs();
  fil.stopMsgs = onSnapshot(query(collection(db, 'filmsg'), where('fil', '==', mid)), (qs) => { fil.msgs = []; qs.forEach((d) => fil.msgs.push(Object.assign({ id: d.id }, d.data()))); drawFil(); }, (e) => { fil.err = msg(e); drawFil(); });
  drawFil(); loadCash();
}
function filClose() { if (fil.stopMsgs) { fil.stopMsgs(); fil.stopMsgs = null; } fil.open = null; const o = $('filOv'); if (o) o.remove(); }
function filSeen(mid) {
  const d = fil.docs[mid]; if (!d) return;
  if (isOwner() && (d.dernierM || 0) > (d.vuW || 0)) setDoc(doc(db, 'fils', mid), { vuW: Date.now() }, { merge: true }).catch(() => {});
  if (!isOwner() && d.ouvert && (d.dernierW || 0) > (d.vuM || 0)) writeBatch(db).update(doc(db, 'fils', mid), { vuM: Date.now() }).commit().catch(() => {});
}
// D'où vient l'argent de chaque remise (premier entré, premier sorti).
function filCalc(mid) {
  const R = cs.raw; if (!R) return {};
  const ev = [];
  R.cm.filter((c) => c.statut === 'livree' && !c.test && c.livreur === mid).forEach((c) => { const r = sumUp([c])[0]; if (r && Math.round(r.reste)) ev.push({ t: tsMs(c.livreeLe), m: r.reste, src: 'self' }); });
  R.rems.forEach((r) => { const t = tsMs(r.le);
    if (r.vers === mid && r.statut === 'recue') ev.push({ t, m: r.montant || 0, src: r.de, nom: r.deNom || nomDe(r.de) });
    if (r.de === mid && (r.statut === 'recue' || (r.statut === 'attente' && r.vers === 'proprietaire'))) ev.push({ t, out: r.montant || 0, r });
  });
  (R.dts || []).forEach((x) => { if (detteHolder(x) === mid && detteCashOn(x) && tsMs(x.regleLe) >= CASH_START.getTime()) ev.push({ t: tsMs(x.regleLe), m: x.montant || 0, src: 'dette' }); });
  ev.sort((a, b) => a.t - b.t);
  const q = [], out = {}; let lastW = 0;
  const take = (amt) => { const parts = []; while (amt > 0.5 && q.length) { const c = q[0], u = Math.min(c.m, amt); parts.push(Object.assign({}, c, { m: u })); c.m -= u; amt -= u; if (c.m <= 0.5) q.shift(); } if (amt > 0.5) parts.push({ src: 'avant', m: amt }); return parts; };
  ev.forEach((e) => {
    if (e.out == null) { if (e.m > 0) q.push(Object.assign({}, e)); else take(-e.m); return; }
    const parts = take(e.out);
    if (e.r.vers === 'proprietaire') { out[e.r.id] = { parts, lastW }; lastW = e.t; }
  });
  return out;
}
function filSrcHtml(x) {
  if (!x || !x.parts.length) return '';
  const G = {};
  x.parts.forEach((p) => {
    let k, lab;
    if (p.src === 'avant') { k = 'avant'; lab = '⚪ D’avant le début du suivi'; }
    else if (x.lastW && p.t < x.lastW) { k = 'reste'; lab = '⚪ De son reste d’avant'; }
    else if (p.src === 'self') { k = 'self'; lab = '🟢 Ses propres livraisons'; }
    else if (p.src === 'dette') { k = 'dette'; lab = '📒 Dettes réglées en cash'; }
    else { k = 'r:' + p.src; lab = '🔵 ' + (p.nom || nomDe(p.src)); }
    const g = G[k] || (G[k] = { lab, m: 0, n: 0, t: 0, k }); g.m += p.m; g.n += 1; g.t = Math.max(g.t, p.t || 0);
  });
  return '<div style="margin-top:9px;border-top:1px solid var(--line);padding-top:8px"><div class="label" style="margin-bottom:5px">D’où vient l’argent</div>' +
    Object.values(G).sort((a, b) => b.m - a.m).map((g) => '<div style="display:flex;justify-content:space-between;font-size:13px;padding:3px 0"><span>' + esc(g.lab) + '</span><span><b>' + money(g.m) + '</b> <span class="small">' +
      (g.k === 'self' ? '· ' + g.n + ' liv.' : g.k.startsWith('r:') ? '· remis à ' + hm(g.t) : '') + '</span></span></div>').join('') + '</div>';
}
function drawFil() {
  const mid = fil.open; if (!mid) return;
  let o = $('filOv');
  if (!o) { o = document.createElement('div'); o.id = 'filOv'; o.style.cssText = 'position:fixed;inset:0;z-index:80;background:var(--bg);overflow-y:auto;-webkit-overflow-scrolling:touch'; document.body.appendChild(o); }
  const own = isOwner(), d = fil.docs[mid] || {}, nom = own ? nomDe(mid) : OWNER;
  const L = cs.data || [], P = L.find((p) => p.id === mid), du = P ? P.solde : 0;
  const autres = L.filter((p) => p.id !== mid && Math.round(p.solde));
  const totDehors = L.reduce((a, p) => a + p.solde, 0);
  const R = cs.raw, src = filCalc(mid);
  const rems = R ? R.rems.filter((r) => r.de === mid && r.vers === 'proprietaire') : [];
  const items = rems.map((r) => ({ t: tsMs(r.le), r })).concat(fil.msgs.map((m) => ({ t: tsMs(m.le) || Date.now(), m }))).sort((a, b) => a.t - b.t);
  let h = '<div style="max-width:560px;margin:0 auto;padding:14px 14px 30px">' +
    '<div style="display:flex;align-items:center;gap:8px;margin-bottom:12px"><b style="font-size:18px">🤝 ' + esc(nom) + '</b>' +
    (own ? '<button class="btn sm" id="filTog" style="margin-left:auto;width:auto;padding:7px 12px">' + (d.ouvert ? '🔒 Fermer le fil' : '🔓 Ouvrir pour ' + esc(nom)) + '</button>' : '') +
    '<button class="btn sm" id="filX" style="width:auto;padding:7px 12px;' + (own ? '' : 'margin-left:auto') + '">✕</button></div>' +
    (own && !d.ouvert ? '<div class="small" style="margin:-4px 0 10px">' + esc(nom) + ' ne voit pas ce fil tant que tu ne l’ouvres pas.</div>' : '') +
    '<div class="card" style="text-align:center"><div class="small">' + (own ? esc(nom) + ' te doit en ce moment' : 'Tu dois à ' + OWNER + ' en ce moment') + '</div><div style="font-size:28px;font-weight:900;margin:2px 0">' + (cs.busy && !cs.data ? '…' : money(du)) + '</div>' +
    '<div class="small">Cash ' + (own ? 'qu’il a reçu des livreurs ou encaissé' : 'reçu des livreurs + tes livraisons') + ', moins ce qui ' + (own ? 't’a été remis' : 'a été remis') + '.</div></div>' +
    '<div class="card" style="border:1px dashed #a78bfa"><div style="display:flex;justify-content:space-between" class="label"><span>Encore chez les livreurs</span><span>' + (own ? 'pas encore à ' + esc(nom) : 'à récupérer') + '</span></div>' +
    (autres.length ? autres.map((p) => { const disp = team[p.id] && ['complet', 'limite'].includes(team[p.id].role);
      return '<div style="display:flex;justify-content:space-between;font-size:14px;padding:4px 0"><span>' + esc(p.nom) + '</span><span><b style="color:' + (p.solde < 0 ? '#c4b5fd' : '#fcd34d') + '">' + money(p.solde) + '</b> <span class="small">· ' + (p.solde < 0 ? 'on lui doit' : disp ? 'sur lui' : 'à remettre') + '</span></span></div>'; }).join('') : '<div class="small">Tout le monde a tout remis ✓</div>') +
    '<div style="display:flex;justify-content:space-between;border-top:1px solid var(--line);margin-top:6px;padding-top:7px;font-weight:800"><span>' + (own ? '💵 Tout ton cash dehors' : 'Total chez les livreurs') + '</span><span>' + money(own ? totDehors : totDehors - du) + '</span></div>' +
    (own ? '<div class="small">= ' + esc(nom) + ' ' + money(du) + ' + les autres ' + money(totDehors - du) + '</div>' : '') + '</div>';
  if (!own) h += '<div class="card"><div class="label">Je remets à ' + OWNER + '</div><div style="display:flex;gap:8px;align-items:center"><input id="filAmt" type="number" inputmode="numeric" min="1" placeholder="Montant" value="' + esc(fil.remTxt || (du > 0 ? String(Math.round(du)) : '')) + '" style="flex:1"><span>$</span></div>' +
    '<button class="btn ok" id="filGive" style="margin-top:8px">💵 J’ai remis à ' + OWNER + '</button></div>';
  if (fil.err) h += '<div class="err">' + esc(fil.err) + '</div>';
  let lastDay = '';
  if (!items.length) h += '<div class="card small">Rien encore dans ce fil.</div>';
  items.forEach((it) => {
    const dl = new Date(it.t).toLocaleDateString('fr-CA', { weekday: 'long', day: 'numeric', month: 'short' });
    if (dl !== lastDay) { lastDay = dl; h += '<div class="small" style="text-align:center;text-transform:uppercase;letter-spacing:.08em;margin:14px 0 6px">' + esc(dl) + '</div>'; }
    if (it.m) { const mine = own ? it.m.de === 'proprietaire' : it.m.de === mid;
      h += '<div style="max-width:80%;padding:8px 11px;border-radius:15px;font-size:14px;margin:6px 0;' + (mine ? 'margin-left:auto;background:#2563eb;color:#fff;border-bottom-right-radius:4px' : 'background:var(--card2);border:1px solid var(--line);border-bottom-left-radius:4px') + '">' + esc(it.m.txt) + '<div style="font-size:10px;opacity:.7;margin-top:2px">' + (mine ? 'Toi' : esc(nom)) + ' · ' + (it.m.le ? hm(it.t) : '…') + '</div></div>'; return; }
    const r = it.r, st = r.statut;
    const badge = st === 'recue' ? '<span style="font-size:11px;font-weight:800;padding:3px 8px;border-radius:999px;background:rgba(47,191,113,.18);color:#2fbf71">✓ ' + (own ? 'Reçu par toi' : OWNER + ' a confirmé') + '</span>' :
      st === 'attente' ? '<span style="font-size:11px;font-weight:800;padding:3px 8px;border-radius:999px;background:rgba(245,179,1,.18);color:#f5b301">⏳ ' + (own ? 'À confirmer' : OWNER + ' n’a pas encore confirmé') + '</span>' :
      '<span style="font-size:11px;font-weight:800;padding:3px 8px;border-radius:999px;background:rgba(239,68,68,.18);color:#f87171">✗ Pas reçu</span>';
    h += '<div class="card" style="margin-bottom:8px' + (st === 'refusee' ? ';opacity:.6' : '') + '"><div style="display:flex;justify-content:space-between;align-items:center"><b style="font-size:20px">' + money(r.montant || 0) + '</b>' + badge + '</div>' +
      '<div class="small">' + (st === 'attente' ? esc(nom === OWNER ? 'Tu dis' : nom + ' dit') + ' avoir remis à ' + hm(it.t) : 'Remis à ' + hm(it.t) + (r.recueLe ? ' · confirmé à ' + hm(tsMs(r.recueLe)) : '')) +
      (r.montantDit != null ? ' · <span style="color:#fcd34d">annoncé ' + money(r.montantDit) + '</span>' : '') + '</div>' + (st !== 'refusee' ? filSrcHtml(src[r.id]) : '');
    if (own && st === 'attente') h += fil.edit === r.id ?
      '<div style="display:flex;gap:8px;align-items:center;margin-top:9px"><input id="filFix" type="number" inputmode="numeric" min="1" value="' + Math.round(r.montant || 0) + '" style="flex:1"><span>$</span></div><div class="two" style="margin-top:8px"><button class="btn sm" data-fcan="1">Annuler</button><button class="btn ok sm" data-ffix="' + r.id + '">✅ J’ai reçu ce montant</button></div>' :
      '<div class="two" style="margin-top:9px"><button class="btn ok sm" data-fok="' + r.id + '">✅ Reçu</button><button class="btn sm" data-fed="' + r.id + '">✏️ Montant différent</button></div><button class="linkbtn" data-fno="' + r.id + '" style="margin-top:6px;font-size:12px;color:#f87171">Pas reçu du tout</button>';
    h += '</div>';
  });
  const can = own ? !!d.ouvert : !!d.ouvert;
  h += can ? '<div style="display:flex;gap:6px;margin-top:12px"><input id="filTxt" maxlength="500" placeholder="Écrire à ' + esc(nom) + '…" value="' + esc(fil.txt) + '" style="flex:1"><button class="btn" id="filSend" style="width:auto;padding:0 16px">➤</button></div>' :
    '<div class="small" style="margin-top:12px;text-align:center">Ouvre le fil pour écrire à ' + esc(nom) + '.</div>';
  h += '</div>';
  const focus = document.activeElement && document.activeElement.id; const sel = focus && $(focus) && $(focus).selectionStart;
  o.innerHTML = h;
  if (focus && $(focus)) { try { $(focus).focus(); if (sel != null) $(focus).setSelectionRange(sel, sel); } catch (e) {} }
  filSeen(mid);
  $('filX').onclick = () => filClose();
  if ($('filTog')) $('filTog').onclick = async () => {
    const ouvrir = !d.ouvert;
    try { await setDoc(doc(db, 'fils', mid), ouvrir ? { ouvert: true, ouvertLe: Date.now(), dernierW: Date.now() } : { ouvert: false, fermeLe: Date.now() }, { merge: true });
      if (ouvrir) notifyMsg(mid, '🤝 ' + OWNER + ' a ouvert un fil avec toi'); } catch (e) { fil.err = msg(e); drawFil(); }
  };
  if ($('filTxt')) { $('filTxt').oninput = (e) => { fil.txt = e.target.value; }; $('filTxt').onkeydown = (e) => { if (e.key === 'Enter') $('filSend').click(); }; }
  if ($('filSend')) $('filSend').onclick = async () => {
    const t = (fil.txt || '').trim(); if (!t) return;
    const b = writeBatch(db);
    b.set(doc(collection(db, 'filmsg')), { fil: mid, de: own ? 'proprietaire' : mid, txt: t.slice(0, 500), le: serverTimestamp() });
    if (own) b.set(doc(db, 'fils', mid), { dernierW: Date.now(), vuW: Date.now() }, { merge: true }); else b.update(doc(db, 'fils', mid), { dernierM: Date.now(), vuM: Date.now() });
    try { await b.commit(); fil.txt = ''; fil.err = ''; if (own) notifyMsg(mid, '🤝 ' + OWNER + ' : ' + t.slice(0, 100)); } catch (e) { fil.err = msg(e); }
    drawFil();
  };
  if ($('filAmt')) $('filAmt').oninput = (e) => { fil.remTxt = e.target.value; };
  if ($('filGive')) $('filGive').onclick = async () => {
    const m = Math.round(Number(fil.remTxt || ($('filAmt') && $('filAmt').value) || 0));
    if (!(m > 0)) { fil.err = 'Écris le montant.'; return drawFil(); }
    $('filGive').disabled = true;
    if (!own) { try { // v135 : MOUSSE ne donne pas plus que ce qu'il a sur lui (moins ce qui attend déjà « Reçu »)
      const so = await soldeMoi(), pq = await getDocs(query(collection(db, 'remises'), where('de', '==', mid), where('statut', '==', 'attente')));
      let pend = 0; pq.forEach((d) => { pend += d.data().montant || 0; }); const mx = Math.max(0, Math.round(so.tot - pend));
      if (m > mx) { fil.err = '⛔ Tu as seulement ' + money(mx) + ' sur toi' + (pend ? ' (en plus des ' + money(pend) + ' en attente)' : '') + '. Tu ne peux pas donner plus.'; return drawFil(); }
    } catch (e) { fil.err = msg(e); return drawFil(); } }
    try { const b = writeBatch(db);
      const rref = doc(collection(db, 'remises'));
      b.set(rref, { de: mid, deNom: me.nom || nomDe(mid), vers: 'proprietaire', versNom: OWNER, montant: m, statut: 'attente', le: serverTimestamp() });
      b.update(doc(db, 'fils', mid), { dernierM: Date.now(), vuM: Date.now() });
      await b.commit(); notifyRemise(rref.id); fil.remTxt = ''; fil.err = ''; } catch (e) { fil.err = msg(e); }
    loadCash();
  };
  o.querySelectorAll('[data-fok]').forEach((b) => { b.onclick = () => { updRemise(b.dataset.fok, 'recue'); filPoke(); }; });
  o.querySelectorAll('[data-fno]').forEach((b) => { b.onclick = () => { updRemise(b.dataset.fno, 'refusee'); filPoke(); }; });
  o.querySelectorAll('[data-fed]').forEach((b) => { b.onclick = () => { fil.edit = b.dataset.fed; drawFil(); }; });
  o.querySelectorAll('[data-fcan]').forEach((b) => { b.onclick = () => { fil.edit = null; drawFil(); }; });
  o.querySelectorAll('[data-ffix]').forEach((b) => { b.onclick = async () => {
    const id = b.dataset.ffix, r = rems.find((x) => x.id === id), v = Math.round(Number($('filFix').value || 0));
    if (!r || !(v > 0)) return;
    try { await writeBatch(db).update(doc(db, 'remises', id), v === Math.round(r.montant || 0) ? { statut: 'recue', recueLe: serverTimestamp() } : { statut: 'recue', recueLe: serverTimestamp(), montant: v, montantDit: r.montant || 0 }).commit(); fil.edit = null; fil.err = ''; }
    catch (e) { fil.err = msg(e); }
    loadCash();
  }; });
}


// =====================================================================
// v64 : 📜 Historique d'une personne avec le dispatch (Wayne seulement, depuis Équipe).
//       Stock (mouvements + dons refusés), cash (remises), soirées, commandes (v65 : plus de messages) — en ordre, par jour.
// =====================================================================
const lh = { mid: null, f: 'tout', per: 'tout', ev: null, err: '', open: false };
async function openLh(mid) {
  lh.mid = mid; lh.f = 'tout'; lh.per = 'tout'; lh.ev = null; lh.err = ''; lh.open = true; drawLh();
  const g = async (col, field) => { try { const qs = await getDocs(query(collection(db, col), where(field, '==', mid))); const out = []; qs.forEach((d) => out.push(Object.assign({ id: d.id }, d.data()))); return out; } catch (e) { console.warn('lh', col, e); return []; } };
  const [mvA, mvB, dons, rmA, rmB, soirs, cmdsL] = await Promise.all([g('mouvements', 'de'), g('mouvements', 'vers'), g('dons', 'vers'), g('remises', 'de'), g('remises', 'vers'), g('soirees', 'mid'), g('commandes', 'livreur')]);
  if (lh.mid !== mid) return;
  const ev = [], seen = {}, nm = (x) => esc(nomDe(x || ''));
  mvA.concat(mvB).forEach((m) => { if (seen['m' + m.id]) return; seen['m' + m.id] = 1;
    const plus = m.vers === mid, t = tsMs(m.le);
    if (m.type === 'correction') return ev.push({ t, k: 'stock', ic: '✏️', h: 'Stock corrigé : ' + qty(m.avant || {}) + ' → ' + qty(m.apres || {}), s: 'par ' + nm(m.par) });
    const lab = { load: 'load', recharge: 'recharge', don: 'don', depot: 'dépôt', retour: 'retour', annulation: 'livraison annulée', ajustement: 'ajustement' }[m.type] || m.type || '';
    ev.push({ t, k: 'stock', ic: '📦', h: '<b>' + (plus ? '+ ' : '− ') + qty(m) + '</b> ' + (plus ? 'de ' + nm(m.de) : 'vers ' + nm(m.vers)) + (lab ? ' <span class="small">(' + esc(lab) + (m.client ? ' : ' + esc(m.client) : '') + ')</span>' : ''), s: m.par ? 'par ' + nm(m.par) : '' }); });
  dons.filter((d) => d.statut !== 'ok').forEach((d) => ev.push({ t: tsMs(d.le), k: 'stock', ic: d.statut === 'attente' ? '⏳' : '✗', h: qty(d) + ' de ' + nm(d.de) + ' · ' + (d.statut === 'attente' ? 'pas encore accepté' : 'refusé'), s: 'envoyé par ' + nm(d.par) }));
  rmA.concat(rmB).forEach((r) => { if (seen['r' + r.id]) return; seen['r' + r.id] = 1; const t = tsMs(r.le);
    ev.push({ t, k: 'cash', ic: '💵', h: '<b>' + money(r.montant || 0) + '</b> ' + (r.de === mid ? 'donné à ' + nm(r.vers) : 'reçu de ' + nm(r.de)) + (r.rend ? ' <span class="small">(rendu)</span>' : ''),
      s: r.statut === 'recue' ? '<span style="color:#86efac">✓ confirmé' + (r.recueLe ? ' à ' + hm(tsMs(r.recueLe)) : '') + '</span>' + (r.montantDit != null ? ' · annoncé ' + money(r.montantDit) : '') : r.statut === 'attente' ? '<span style="color:#fcd34d">⏳ pas encore confirmé</span>' : '<span style="color:#f87171">✗ pas reçu</span>' }); });
  soirs.forEach((so) => { const t0 = tsMs(so.ouverteLe || so.demandeLe);
    if (t0) ev.push({ t: t0, k: 'soir', ic: '🟢', h: 'Soirée ouverte' + (so.mode && so.mode !== 'livreur' ? ' (' + esc(so.mode === 'les2' ? 'livreur + dispatch' : so.mode) + ')' : ''), s: esc(so.adresse || '') + (so.autorisePar ? ' · autorisée par ' + nm(so.autorisePar) : '') });
    if (so.finLe) ev.push({ t: tsMs(so.finLe), k: 'soir', ic: '🌙', h: 'Soirée terminée', s: (so.livrees || 0) + ' livraison' + ((so.livrees || 0) > 1 ? 's' : '') });
    if (so.load && so.load.L != null && !so.finLe && so.statut === 'load') ev.push({ t: tsMs(so.autoriseLe) || t0, k: 'stock', ic: '⏳', h: 'Load en attente : ' + qty(so.load), s: 'de ' + nm(so.load.de) }); });
  cmdsL.filter((c) => !c.test && ['livree', 'annulee', 'refusee'].includes(c.statut)).forEach((c) => { const q = payOf(c);
    ev.push({ t: tsMs(c.livreeLe || c.creeLe), k: 'cmd', ic: c.statut === 'livree' ? '🛒' : '⊘', h: esc(c.client || 'Client') + ' · ' + esc(qtyTxt(c)) + (c.statut !== 'livree' ? ' <span class="small">(' + (c.statut === 'annulee' ? 'annulée' : 'refusée') + ')</span>' : ''),
      s: (c.statut === 'livree' ? payWord2(c.paieMode || payOld(c), c.cashRecu) : '') + (c.vente ? ' · ajoutée par lui' : '') + (c.emtRef ? ' · ✓ réf. ' + esc(c.emtRef) : c.envoyePar ? ' · EMT de ' + esc(c.envoyePar) : '') + (c.nonRecu ? ' · <span style="color:#f87171">pas reçu</span>' : '') }); });
  ev.sort((a, b) => b.t - a.t);
  lh.ev = ev; lh.so = soirs; lh.mv = { mvA, mvB }; lh.rm = { rmA, rmB }; drawLh();
}
function lhClose() { lh.open = false; lh.mid = null; const o = $('lhOv'); if (o) o.remove(); }
function drawLh() {
  if (!lh.open) return;
  let o = $('lhOv');
  if (!o) { o = document.createElement('div'); o.id = 'lhOv'; o.style.cssText = 'position:fixed;inset:0;z-index:85;background:var(--bg);overflow-y:auto;-webkit-overflow-scrolling:touch'; document.body.appendChild(o); }
  const mid = lh.mid, nom = nomDe(mid), now = Date.now();
  const lundi = (() => { const d = new Date(soirStart()); const k = (d.getDay() + 6) % 7; d.setDate(d.getDate() - k); return d.getTime(); })();
  const chip = (attr, v, cur, lab) => '<button data-' + attr + '="' + v + '" style="font-size:12px;padding:6px 10px;border-radius:999px;border:1px solid var(--line);background:' + (cur === v ? 'var(--accent);color:#0b0b0d' : 'var(--card2);color:var(--muted)') + ';font-weight:600">' + lab + '</button>';
  let h = '<div style="max-width:560px;margin:0 auto;padding:14px 14px 30px"><div style="display:flex;align-items:center;gap:8px;margin-bottom:12px"><b style="font-size:18px">📜 ' + esc(nom) + ' ↔ dispatch</b><button class="btn sm" id="lhX" style="margin-left:auto;width:auto;padding:7px 12px">✕</button></div>' +
    '<div style="display:flex;gap:5px;flex-wrap:wrap;margin-bottom:6px">' + [['tout', 'Tout'], ['stock', '📦 Stock'], ['cash', '💵 Cash'], ['cmd', '🛒 Commandes']].map((x) => chip('lhf', x[0], lh.f, x[1])).join('') + '</div>' +
    '<div style="display:flex;gap:5px;flex-wrap:wrap;margin-bottom:10px">' + chip('lhp', 'sem', lh.per, 'Cette semaine') + chip('lhp', 'tout', lh.per, 'Depuis le début') + '</div>';
  if (!lh.ev) { o.innerHTML = h + '<div class="card small">Chargement…</div></div>'; $('lhX').onclick = lhClose; return; }
  const open = (lh.so || []).filter((x) => x.statut === 'ouverte' && !x.finLe).map((x) => tsMs(x.ouverteLe || x.demandeLe)).filter((t) => t && now - t > 14 * 3600000);
  if (open.length) h += '<div style="background:#2a1f0b;border:1px solid #92400e;border-radius:14px;padding:10px;font-size:13px;color:#fde68a;margin-bottom:10px">⚠️ Sa soirée est ouverte depuis <b>' + esc(new Date(open[0]).toLocaleDateString('fr-CA', { weekday: 'short', day: 'numeric', month: 'short' })) + ' ' + hm(open[0]) + '</b> (' + Math.round((now - open[0]) / 3600000) + ' h).</div>';
  const inP = (e) => lh.per === 'tout' || e.t >= lundi;
  const evs = lh.ev.filter(inP);
  // résumé
  let recL = 0, recXL = 0, cashOut = 0;
  const seen = {}; (lh.mv.mvA.concat(lh.mv.mvB)).forEach((m) => { if (seen[m.id] || !inP({ t: tsMs(m.le) })) return; seen[m.id] = 1; if (m.vers === mid && m.type !== 'correction') { recL += m.L || 0; recXL += m.XL || 0; } });
  const sr = {}; (lh.rm.rmA.concat(lh.rm.rmB)).forEach((r) => { if (sr[r.id] || !inP({ t: tsMs(r.le) })) return; sr[r.id] = 1; if (r.de === mid && r.statut === 'recue') cashOut += r.montant || 0; });
  const cur = st(mid) || {};
  const box = (lab, v) => '<div style="background:var(--card2);border:1px solid var(--line);border-radius:12px;padding:8px"><div class="small" style="font-size:10px">' + lab + '</div><b>' + v + '</b></div>';
  h += '<div class="card"><div class="label">Résumé</div><div style="display:grid;grid-template-columns:1fr 1fr;gap:6px">' + box('Stock reçu', recL + ' L · ' + recXL + ' XXL') + box('Sur lui maintenant', team[mid] && stocks[mid] ? qty(cur) : '—') +
    box('Cash remis au dispatch', money(cashOut)) + box('Livraisons', evs.filter((e) => e.k === 'cmd' && e.ic === '🛒').length) + '</div></div>';
  const list = evs.filter((e) => lh.f === 'tout' || e.k === lh.f || (lh.f === 'stock' && e.k === 'soir'));
  if (!list.length) h += '<div class="card small">Rien à montrer.</div>';
  let day = '';
  list.forEach((e) => { const d = new Date(e.t).toLocaleDateString('fr-CA', { weekday: 'long', day: 'numeric', month: 'short' });
    if (d !== day) { if (day) h += '</div>'; day = d; h += '<div class="small" style="text-align:center;text-transform:uppercase;letter-spacing:.08em;margin:14px 0 6px">' + esc(d) + '</div><div class="card" style="padding:4px 12px">'; }
    h += '<div style="display:flex;gap:10px;padding:8px 0;border-top:1px solid var(--line);font-size:13.5px"><span style="width:40px;flex:none" class="small">' + (e.t ? hm(e.t) : '') + '</span><span style="width:22px;flex:none;text-align:center">' + e.ic + '</span><span style="flex:1">' + e.h + (e.s ? '<div class="small">' + e.s + '</div>' : '') + '</span></div>'; });
  if (day) h += '</div>';
  h += '<button class="btn ghost" id="lhShare" style="margin-top:10px">📤 Partager / copier</button></div>';
  o.innerHTML = h;
  $('lhX').onclick = lhClose;
  o.querySelectorAll('[data-lhf]').forEach((b) => { b.onclick = () => { lh.f = b.dataset.lhf; drawLh(); }; });
  o.querySelectorAll('[data-lhp]').forEach((b) => { b.onclick = () => { lh.per = b.dataset.lhp; drawLh(); }; });
  $('lhShare').onclick = async () => {
    const txt = '📜 ' + nom + ' ↔ dispatch\n' + list.map((e) => new Date(e.t).toLocaleString('fr-CA', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) + ' ' + e.ic + ' ' + (e.h + (e.s ? ' — ' + e.s : '')).replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")).join('\n');
    try { if (navigator.share) await navigator.share({ text: txt }); else { await navigator.clipboard.writeText(txt); alertBar('Copié ✓'); } } catch (e) {}
  };
}

// ===== v70 : menu ☰ en haut à gauche (maquette « Exemple – Menu ☰ par rôle », approuvée 21 nov.) =====
// Les onglets restent dans la page (cachés) : tout le code existant (badges 🔴, setTab) continue de marcher ; le menu les reflète.
const mn = { open: false };
const MN_IC = { direct: '📡', stock: '📦', soiree: '🌙', histo: '📜', cash: '💵', equipe: '👥', mhist: '📜', mstock: '📦', mcash: '💰' };
function mnTabs() { return [...document.querySelectorAll('#tabs button')].map((b) => { const t = b.textContent || '', m = t.match(/🔴\s*(\d+)/); return { t: b.dataset.t, lab: t.replace(/🔴\s*\d+/, '').replace(/^💵\s*/, '').trim(), n: m ? +m[1] : 0, dis: b.disabled, b }; }); }
function mnScroll(sel) { setTimeout(() => { const el = typeof sel === 'string' ? document.querySelector(sel) : sel; if (el) { if (el.tagName === 'DETAILS') el.open = true; el.scrollIntoView({ behavior: 'smooth', block: 'center' }); } }, 120); }
function mnClick(sel) { setTimeout(() => { const el = $(sel); if (el) el.click(); }, 120); }
function mnItems() {
  if (!me) return [];
  const tabs = mnTabs(), out = [], liv = !(isOwner() || isStaff()) || (me.role === 'limite' && locked());
  const pages = tabs.map((x) => ({ ic: MN_IC[x.t] || '•', lab: x.t === 'soiree' && liv ? 'Ma livraison' : x.lab, n: x.n, on: curTab === x.t, dis: x.dis, go: () => x.b.click() }));
  if (liv || !tabs.length) {
    if (!tabs.length) pages.push({ ic: '🛵', lab: 'Ma livraison', on: true, go: () => window.scrollTo({ top: 0, behavior: 'smooth' }) });
    out.push({ sec: 'Ma soirée' }, ...pages.map((p) => Object.assign(p, { ic: p.lab === 'Ma livraison' ? '🛵' : p.ic })));
    out.push({ ic: '🌙', lab: 'Résumé de ma soirée', go: () => mnScroll('#soiree details') });
    if (!tabs.some((x) => x.t === 'mcash')) out.push({ ic: '💰', lab: 'Mon cash · remettre', go: () => mnClick('cashBtn') });
    if ($('vtOpen')) out.push({ ic: '➕', lab: me.uber ? 'Ajouter une commande moi-même' : 'Ajouter une vente', go: () => { mnClick('vtOpen'); mnScroll('#vtOpen'); } });
    if ($('lmTxt')) out.push({ ic: '💬', lab: 'Messages du dispatch', go: () => mnScroll($('lmTxt').closest('.card')) });
    out.push({ sec: 'Moi' });
    if (appelsOk()) out.push({ ic: '📱', lab: 'Mon numéro', go: () => { TEL.edit = true; TEL.chg = false; TEL.err = ''; telDraw(); } }); // v125
    if ($('ubPause') || document.querySelector('[data-ubdispo]')) out.push({ ic: '🟢', lab: 'Disponible / Pas disponible', go: () => mnScroll($('ubPause') || document.querySelector('[data-ubdispo]')) });
    if (document.querySelector('#soiree .card.notif')) out.push({ ic: '🔔', lab: 'Notifications', go: () => mnScroll('#soiree .card.notif') });
    if ($('finOpen')) out.push({ ic: '🏁', lab: 'Terminer ma soirée', go: () => { mnClick('finOpen'); mnScroll('#finOpen'); } });
  } else {
    const ops = pages.filter((p) => !/Cash|Équipe/.test(p.lab)), cash = pages.find((p) => /Cash/.test(p.lab)), eq = pages.find((p) => /Équipe/.test(p.lab));
    out.push({ sec: 'Opérations' }, ...ops);
    out.push({ sec: 'Argent' });
    if (cash) out.push(Object.assign(cash, { lab: 'Cash' }));
    if (isOwner()) Object.keys(team).filter((id) => team[id].role === 'complet' && team[id].actif !== false).forEach((id) => { let u = 0; try { u = filUnread(id) ? 1 : 0; } catch (e) {} out.push({ ic: '🤝', lab: 'Fil avec ' + (team[id].nom || id), n: u, go: () => openFil(id) }); });
    else if ($('filBtn')) out.push({ ic: '🤝', lab: 'Fil avec ' + OWNER, n: filUnread(me.mid) ? 1 : 0, go: () => openFil(me.mid) });
    out.push({ sec: isOwner() ? 'Gestion' : 'Moi' });
    if (eq) out.push(eq);
    if (isOwner() && siteOn()) out.push({ ic: '🌐', lab: 'Coller une commande (test)', go: () => openSite() }); // v76
    if (document.querySelector('.card.notif')) out.push({ ic: '🔔', lab: 'Notifications', go: () => { const d = mnTabs().find((x) => x.t === 'direct'); if (d) d.b.click(); mnScroll('.card.notif'); } });
  }
  if (canDette() && me.role !== 'limite') { const att = dt.all.filter((x) => x.statut === 'payee_att').length, tot = dt.all.filter((x) => x.statut === 'ouverte' || x.statut === 'payee_att').reduce((a, x) => a + (x.montant || 0), 0);
    out.push({ sec: 'Dettes' }, { ic: '📒', lab: 'Dettes' + (tot ? ' · ' + money(tot) : ''), n: isOwner() ? att : 0, go: () => openDettes() }); } // v97
  if (isOwner() && me.role !== 'limite') out.push({ ic: '📲', lab: 'Vérif. EMT', go: () => openEv() }); // v99 : Wayne seulement
  { const n92 = v92Count(); out.push({ sec: 'Argent · dépenses' }, { ic: '🧾', lab: v92Appr() ? 'Dépenses' + (v92.att.length ? ' à approuver' : '') : 'Dépenses', n: n92, go: () => openDep() }); // v92
    out.push({ ic: '🧮', lab: v92Appr() ? 'Maths' : 'Mes maths', go: () => openMaths() }); }
  if (isOwner() && !(me.role === 'limite')) out.push({ sec: 'Autres équipes' }, { ic: '🍁', lab: 'Ottawa', go: () => { location.href = 'ottawa.html'; } }); // v88 : raccourci, Wayne seulement
  out.push({ ic: '⏻', lab: 'Déconnexion', out: true, go: () => $('logout').click() });
  return out;
}
function mnDraw() {
  let ov = $('mnOv');
  if (!mn.open) { if (ov) ov.remove(); return; }
  if (!ov) { ov = document.createElement('div'); ov.id = 'mnOv'; document.body.appendChild(ov); }
  const role = isOwner() ? 'Propriétaire' : isStaff() ? (me.role === 'limite' ? 'Dispatch (Lost)' : 'Dispatch') : (me.uber ? 'Livreur Uber' : 'Livreur');
  ov.innerHTML = '<div class="mnDim"></div><div class="mnDrw"><div class="mnHd"><div class="mnAv">' + esc((me.nom || '?').slice(0, 1).toUpperCase()) + '</div><div><b>' + esc(me.nom || '') + '</b><div class="small">' + role + '</div></div><button class="mnX" aria-label="Fermer">✕</button></div>' +
    mnItems().map((x, i) => x.sec ? '<div class="mnSec">' + esc(x.sec) + '</div>' : '<button class="mnIt' + (x.on ? ' on' : '') + (x.out ? ' out' : '') + '" data-mn="' + i + '"' + (x.dis ? ' disabled' : '') + '><span>' + x.ic + '</span><span>' + esc(x.lab) + '</span>' + (x.n ? '<i>' + x.n + '</i>' : '') + '</button>').join('') + '</div>';
  const items = mnItems();
  ov.querySelector('.mnDim').onclick = ov.querySelector('.mnX').onclick = () => { mn.open = false; mnDraw(); };
  ov.querySelectorAll('[data-mn]').forEach((b) => { b.onclick = () => { const x = items[+b.dataset.mn]; mn.open = false; mnDraw(); if (x && x.go) x.go(); }; });
}
function mnHead() {
  if (!me) { const b = $('mnBtn'); if (b) b.remove(); return; }
  let b = $('mnBtn');
  if (!b) {
    const hb = document.querySelector('header > b'); if (!hb) return;
    b = document.createElement('button'); b.id = 'mnBtn'; b.setAttribute('aria-label', 'Menu');
    b.onclick = (e) => { e.stopPropagation(); mn.open = true; mnDraw(); };
    hb.parentNode.insertBefore(b, hb);
    const t = document.createElement('span'); t.id = 'mnPg'; hb.appendChild(t);
  }
  const tabs = mnTabs(), cur = tabs.find((x) => x.t === curTab), n = tabs.reduce((a, x) => a + x.n, 0) + (typeof v72Count === 'function' ? v72Count() : 0) + (typeof v92Count === 'function' ? v92Count() : 0);
  const liv = !(isOwner() || isStaff()) || (me.role === 'limite' && locked());
  b.innerHTML = '<i></i><i></i><i></i>' + (n ? '<em>' + n + '</em>' : '');
  const pg = $('mnPg'); if (pg) pg.textContent = cur ? (cur.t === 'soiree' && liv ? 'Ma livraison' : cur.lab) : 'Ma livraison';
}
(function mnStyle() {
  const s = document.createElement('style');
  s.textContent = '#tabs{display:none!important}#logout{display:none!important}#who{display:none}' +
    'header{gap:10px;justify-content:flex-start!important}header>span{margin-left:auto}header>b{display:flex;flex-direction:column;line-height:1.15}#mnPg{font-size:15px;letter-spacing:0;font-weight:800;color:var(--text,#fff)}' +
    '#mnBtn{width:40px;height:40px;border-radius:12px;border:1px solid #4a5363!important;background:#2b3240!important;display:flex;flex-direction:column;justify-content:center;gap:4px;padding:0 10px!important;position:relative;text-decoration:none!important;cursor:pointer;flex:none}' +
    '#mnBtn i{display:block;height:2px;background:#e5e7eb;border-radius:2px}#mnBtn em{position:absolute;top:-6px;right:-6px;min-width:18px;height:18px;border-radius:9px;background:#ef4444;color:#fff;font-size:11px;font-weight:800;font-style:normal;display:flex;align-items:center;justify-content:center;padding:0 4px}' +
    '#mnOv{position:fixed;inset:0;z-index:9000}#mnOv .mnDim{position:absolute;inset:0;background:#000a}' +
    '#mnOv .mnDrw{position:absolute;top:0;bottom:0;left:0;width:min(82vw,320px);background:#0f131b;border-right:1px solid #334155;padding:14px 10px;overflow-y:auto;box-shadow:8px 0 30px #0008}' +
    '#mnOv .mnHd{display:flex;align-items:center;gap:10px;padding:4px 4px 12px;border-bottom:1px solid #2a2f3a;margin-bottom:6px}#mnOv .mnAv{width:38px;height:38px;border-radius:50%;background:#1d4ed8;display:flex;align-items:center;justify-content:center;font-weight:900}' +
    '#mnOv .mnX{margin-left:auto;width:34px;height:34px;border-radius:50%;border:1px solid #4a5363;background:#2b3240;color:#fff;font-size:15px}' +
    '#mnOv .mnSec{font-size:11px;color:#8b93a1;text-transform:uppercase;letter-spacing:.08em;margin:12px 8px 4px}' +
    '#mnOv .mnIt{display:flex;align-items:center;gap:12px;width:100%;padding:12px 10px;border-radius:12px;border:none;background:none;color:#f4f4f5;font-size:16px;font-weight:600;text-align:left;cursor:pointer}' +
    '#mnOv .mnIt.on{background:#1e3a8a}#mnOv .mnIt.out{color:#fca5a5;margin-top:10px}#mnOv .mnIt:disabled{opacity:.35}' +
    '#mnOv .mnIt i{margin-left:auto;font-style:normal;font-size:12px;font-weight:800;border-radius:999px;padding:1px 8px;background:#ef4444;color:#fff}';
  document.head.appendChild(s);
})();
setInterval(() => { try { mnHead(); } catch (e) {} }, 800);

// ===== v72 : livreur — 📜 Mon historique (7 jours), ✏️ demandes de modification, 📦 Mon stock (via le dispatch / Wayne) =====
// Maquettes approuvées 21 nov. : « Exemple – Historique du livreur et demandes de modification », « Exemple – Stock du livreur via le dispatch ».
const v72 = { cmds: [], day: 0, per: 'soir', f: 'tout', sel: null, dem: null, err: '', busy: false, tr: [], dons: [], st: null, give: null,
  demList: [], trList: [], trRet: [], chgNon: [], decide: {}, refus: {}, refTxt: {}, cErr: {} };
const v72Up = (r, d) => { const b = writeBatch(db); b.update(r, d); return b.commit(); };
const v72Who = (pid) => (pid === 'proprietaire' ? OWNER : 'le dispatch');
const v72Hm = (t) => (t ? new Date(t).toLocaleTimeString('fr-CA', { hour: '2-digit', minute: '2-digit' }).replace(' h ', ':') : '');
function v72Count() { return (v72.demList || []).length + (v72.trList || []).length + (typeof v73 !== 'undefined' ? (v73.att || []).length : 0); }
function startV72() {
  if (!me) return;
  const home = $('home');
  ['Mhist', 'Mstock'].forEach((k) => { if (!$('tab' + k)) { const d = document.createElement('div'); d.id = 'tab' + k; d.className = 'tab hide'; home.appendChild(d); } });
  if (!$('v72Card')) { const d = document.createElement('div'); d.id = 'v72Card'; const r = $('donCard'); if (r && r.parentNode) r.parentNode.insertBefore(d, r); }
  const L = (q, set) => stops.push(onSnapshot(q, (qs) => { const a = []; qs.forEach((d) => a.push(Object.assign({ id: d.id }, d.data()))); set(a); }, (e) => console.warn('v72', e)));
  if (!isOwner() && me.role !== 'complet') {
    L(query(collection(db, 'commandes'), where('livreur', '==', me.mid)), (a) => { v72.cmds = a; if (curTab === 'mcash') autoRefresh(); soirLoad(a).then(() => { if (curTab === 'mhist') v72Hist(); }); if (curTab === 'mhist') v72Hist(); });
    { const R = { de: [], vers: [] }, up = () => { v72.rems = R.de.concat(R.vers.filter((r) => r.rend)); if (curTab === 'mhist') v72Hist(); }; // v75 : cash donné, dans Mon historique
      L(query(collection(db, 'remises'), where('de', '==', me.mid)), (a) => { R.de = a; up(); });
      L(query(collection(db, 'remises'), where('vers', '==', me.mid)), (a) => { R.vers = a; up(); }); }
    L(query(collection(db, 'transferts'), where('de', '==', me.mid)), (a) => { v72.tr = a; v72Alerts(); if (curTab === 'mstock') v72Stock(); });
    L(query(collection(db, 'dons'), where('vers', '==', me.mid)), (a) => { v72.dons = a; if (curTab === 'mstock') v72Stock(); });
    stops.push(onSnapshot(doc(db, 'stocks', me.mid), (s) => { v72.st = s.exists() ? s.data() : { L: 0, XL: 0 }; if (curTab === 'mstock') v72Stock(); }, () => {}));
  }
  if (isOwner() || me.role === 'complet') {
    L(query(collection(db, 'commandes'), where('demStatut', '==', 'attente')), (a) => { v72.demList = a.filter((c) => !c.test); v72Cards(); });
    L(query(collection(db, 'transferts'), where('statut', '==', 'attente')), (a) => { v72.trList = a.filter((t) => isOwner() || t.vers === 'dispatch'); v72Cards(); });
    L(query(collection(db, 'transferts'), where('repPar', '==', myMid()), where('statut', '==', 'retour')), (a) => { v72.trRet = a; v72Alerts(); });
    L(query(collection(db, 'commandes'), where('paieModPar', '==', myMid()), where('chgRep', '==', 'non')), (a) => { v72.chgNon = a; v72Alerts(); });
  }
}

// ---------- Alertes au milieu de l'écran (restent jusqu'à OK) ----------
function v72Alerts() {
  const q = [];
  { const s = mySoiree; // v75 : midi puis toutes les 2 h — « Es-tu encore là ? »
    if (s && s.statut === 'ouverte' && ms0(s.demandeEncore) && ms0(s.demandeEncore) > ms0(s.encore)) {
      const jr = new Date(soirOf(ms0(s.ouverteLe) || ms0(s.creeLe) || Date.now())).toLocaleDateString('fr-CA', { weekday: 'long' });
      q.push({ ic: '👋', cls: 'al', t: 'Es-tu encore là ?', x: 'Ta soirée de <b>' + esc(jr) + '</b> est encore ouverte.<br><span class="small">Sans réponse en 30 min, elle se ferme toute seule.</span>',
        b: [['✅ Oui, je travaille encore', 'bg', () => v72Up(doc(db, 'soirees', s.id), { encore: serverTimestamp() }).catch((e) => alertBar(msg(e)))],
            ['🏁 Non, terminer ma soirée', 'bgh', () => writeBatch(db).update(doc(db, 'soirees', s.id), { statut: 'terminee', finLe: serverTimestamp() }).commit().catch((e) => alertBar(msg(e)))]], done: async () => {} });
    } }
  (v75.auto || []).filter((s) => !s.finAutoVu).forEach((s) => q.push({ ic: '⏰', cls: 'al', t: 'Soirée de ' + esc(s.nom || nomDe(s.mid)) + ' fermée toute seule', x: 'Il n’a pas répondu à « Es-tu encore là ? » (' + hm(tsMs(s.demandeEncore)) + ').<br>Fermée à ' + hm(tsMs(s.finLe)) + '. Son stock et son cash restent sur lui.',
    b: [['OK', 'bg', null]], done: () => v72Up(doc(db, 'soirees', s.id), { finAutoVu: true }) }));
  (v72.tr || []).filter((t) => t.statut === 'retour' && !t.vuDe).forEach((t) => q.push({ ic: '↩️', cls: 'al', t: 'Ton stock est revenu : ' + qty(t), x: 'Le transfert n’a pas marché. Refais la demande pour qu’elle soit approuvée.',
    b: [['📦 Refaire la demande', 'bb', () => { v72.give = { vers: t.vers, L: t.L || 0, XL: t.XL || 0 }; setTab('mstock'); }], ['OK', 'bgh', null]], done: () => v72Up(doc(db, 'transferts', t.id), { vuDe: true }) }));
  (v72.trRet || []).filter((t) => !t.vuRep).forEach((t) => q.push({ ic: '❌', cls: 'no', t: (t.destNom || 'Le livreur') + ' a refusé ' + qty(t), x: 'Le stock <b>retourne chez ' + esc(t.deNom || nomDe(t.de)) + '</b>.<br>Refais la transaction si tu veux le donner à quelqu’un d’autre.',
    b: [['OK', 'bg', null]], done: () => v72Up(doc(db, 'transferts', t.id), { vuRep: true }) }));
  (v72.chgNon || []).filter((c) => !c.chgVu).forEach((c) => q.push({ ic: '❌', cls: 'no', t: esc(c.livreurNom || 'Le livreur') + ' a refusé ton changement', x: esc(c.client || '') + ' : la commande reste comme avant.',
    b: [['OK', 'bg', null]], done: () => v72Up(doc(db, 'commandes', c.id), { chgVu: true }) }));
  v82Alerts(q); // v82
  // v103 : commande modifiée par le dispatch → carte chez le livreur (vu gardé sur le téléphone)
  if (!isDispatcher()) (myCmds || []).filter((c) => c.modDisp && c.modDisp.le && Number(localStorage.getItem('modVu_' + c.id) || 0) < c.modDisp.le).forEach((c) => q.push({ ic: '✏️', cls: 'al', t: 'Commande changée · ' + esc(c.client || ''),
    x: 'Avant : <b>' + esc(c.modDisp.avant || '') + '</b><br>Maintenant : <b style="color:#86efac">' + esc(c.modDisp.apres || '') + '</b>' + ((c.encaisser || 0) > 0 ? '<br>💵 À ramasser : <b>' + (c.encaisser || 0) + ' $</b>' : '<br>Rien à ramasser en cash') + '<br><span class="small">par ' + esc(c.modDisp.par || 'le dispatch') + '</span>',
    b: [['OK, vu', 'bg', () => setTimeout(() => { try { v72Alerts(); } catch (e) {} }, 30)]], done: async () => { try { localStorage.setItem('modVu_' + c.id, String(c.modDisp.le)); } catch (e) {} } }));
  let ov = $('v72Al');
  if (!q.length) { if (ov) ov.remove(); return; }
  const a = q[0];
  if (!ov) { ov = document.createElement('div'); ov.id = 'v72Al'; document.body.appendChild(ov); }
  ov.innerHTML = '<div class="v72AlBox ' + a.cls + '"><div style="font-size:40px;text-align:center">' + a.ic + '</div><b style="display:block;text-align:center;font-size:17px">' + a.t + '</b><div style="text-align:center;margin:10px 0 12px;line-height:1.45">' + a.x + '</div>' +
    a.b.map((x, i) => '<button class="btn ' + (x[1] === 'bg' ? 'ok' : x[1] === 'bb' ? '' : 'ghost') + '" data-v72al="' + i + '" style="margin-top:6px">' + x[0] + '</button>').join('') +
    (q.length > 1 ? '<div class="small" style="text-align:center;margin-top:8px">+ ' + (q.length - 1) + ' autre(s)</div>' : '<div class="small" style="text-align:center;margin-top:8px">Appuie pour continuer</div>') + '</div>';
  ov.querySelectorAll('[data-v72al]').forEach((el) => { el.onclick = async () => { el.disabled = true; try { await a.done(); } catch (e) { console.warn(e); } const f = a.b[+el.dataset.v72al][2]; if (f) f(); }; });
}

// ---------- 📜 Mon historique (livreur) ----------
function v72PayHtml(c) {
  const cash = Number(c.cashRecu) || 0, m = c.paieMode || 'cash', out = [];
  if (cash > 0) out.push('<span style="color:#60a5fa">' + money(cash) + '</span>');
  if (m === 'int' || m === 'mix' || m === 'mix3') out.push('<span style="color:#f5b301">' + (cash > 0 ? '+ ' : '') + 'EMT ' + (c.nonRecu ? '⏳' : '✓') + '</span>');
  if (m === 'cry' || m === 'mixc' || m === 'mix3') out.push('<span style="color:#c084fc">' + (cash > 0 ? '+ ' : '') + 'Crypto ' + (c.nonRecu ? '⏳' : '✓') + '</span>');
  if (!out.length) out.push('<span style="color:#60a5fa">0 $</span>');
  return out.join('<br>');
}
function v72Tags(c) {
  const t = [], me0 = me.nom || 'moi', tm = (x) => v72Hm(tsMs(x));
  if (c.demStatut === 'attente') t.push(['wait', '⏳ ta demande · attend MOUSSE ou ' + OWNER]);
  if (c.demStatut === 'ok') t.push(['ok', '✓ demandé par ' + esc((c.dem && c.dem.parNom) || me0) + ' · approuvé par ' + esc(c.demRepNom || '') + ' · ' + tm(c.demRepLe)]);
  if (c.demStatut === 'non') t.push(['no', '✗ demandé par ' + esc((c.dem && c.dem.parNom) || me0) + ' · refusé par ' + esc(c.demRepNom || '') + (c.demNon ? ' · « ' + esc(c.demNon) + ' »' : '')]);
  if (c.chg) t.push(['wait', '⏳ ' + esc(c.paieModNom || 'le dispatch') + ' a modifié · à toi d’accepter']);
  if (!c.chg && c.paieModLe && c.chgRep === 'ok') t.push(['ok', '✓ modifié par ' + esc(c.paieModNom || '') + ' · accepté par ' + esc(me0) + ' · ' + tm(c.chgRepLe)]);
  if (!c.chg && c.paieModLe && c.chgRep === 'non') t.push(['no', '✗ modifié par ' + esc(c.paieModNom || '') + ' · refusé par ' + esc(me0)]);
  if (c.nonRecu) t.push(['wait', '⚠️ à vérifier']);
  return t.map((x) => '<div><span class="v72tag ' + x[0] + '">' + x[1] + '</span></div>').join('');
}
function v72Range() {
  const s0 = soirStart().getTime(), D = 86400000;
  if (v72.per === 'sem') return [s0 - 6 * D, s0 + D];
  const a = s0 - v72.day * D; return [a, a + D];
}
function v72Hist() {
  const box = $('tabMhist'); if (!box || !me) return;
  v72.per = 'soir'; v72.day = Math.max(0, Math.min(1, v72.day)); // v130 : le livreur voit seulement ce soir et hier, sans totaux
  const [a, b] = v72Range(), lim = soirStart().getTime() - 1 * 86400000;
  let list = v72.cmds.filter((c) => c.statut === 'livree' && !c.test).map((c) => Object.assign({ _t: tsMs(c.livreeLe) || tsMs(c.creeLe), _d: cmdDay(c) }, c)).filter((c) => c._d >= Math.max(a, lim) && c._d < b);
  const vMine = v72.cmds.filter((c) => c.statut === 'livree' && !c.test);
  const rq = (F0 => F0 === 'tout' || F0 === 'cash')(v72.f) ? (v72.rems || []).filter((r) => (r.statut === 'recue' || r.statut === 'attente') && remWho(r) === me.mid).filter((r) => { const k = remDayOf(tsMs(r.le), vMine); return k >= Math.max(a, lim) && k < b; }).sort((x, y) => tsMs(y.le) - tsMs(x.le)) : []; let rj = 0; // v75
  const F = v72.f;
  const ok = (c) => F === 'tout' || (F === 'cash' && (Number(c.cashRecu) || 0) > 0) || (F === 'emt' && (c.paieMode || 'cash') !== 'cash') || (F === 'verif' && (c.nonRecu || c.demStatut === 'attente' || c.chg));
  const shown = list.filter(ok).sort((x, y) => y._t - x._t);
  const cash = list.reduce((s, c) => s + (Number(c.cashRecu) || 0), 0), paie = list.reduce((s, c) => s + (Number(c.paie) || 0), 0);
  const dLab = v72.per === 'sem' ? '7 derniers jours' : new Date(a).toLocaleDateString('fr-CA', { weekday: 'short', day: 'numeric', month: 'short' });
  const chip = (k, l) => '<button class="v72chip' + (v72.f === k ? ' on' : '') + '" data-v72f="' + k + '">' + l + '</button>';
  let h = '<div class="card"><div class="seg" style="margin:0 0 8px"><button class="' + (v72.day === 0 ? 'on' : '') + '" data-v72j="0">Ce soir</button><button class="' + (v72.day === 1 ? 'on' : '') + '" data-v72j="1">Hier</button></div>' +
    '<div style="display:flex;gap:5px;flex-wrap:wrap">' + chip('tout', 'Tout') + chip('cash', '💵 Cash') + chip('emt', '🟡 EMT') + '</div></div>' +
    ''; // v130 : plus de cases de totaux (livraisons, cash, paye)
  const remBefore = (t) => { let o = ''; while (rj < rq.length && (t == null || tsMs(rq[rj].le) > t)) o += v75RemLine(rq[rj++], me.mid, true); return o; };
  h += '<div class="card">' + (shown.length || rq.length ? shown.map((c) => remBefore(c._t) + '<div class="v72ln" data-v72c="' + c.id + '"><span class="small" style="width:44px;flex:none">' + v72Hm(c._t) + '</span><div style="flex:1;min-width:0"><b>' + esc(c.client || '') + '</b><div class="small">' + qty(c) + (Number(c.frais) ? ' · +' + money(c.frais) + ' frais' : '') + '</div>' + v72Tags(c) + '</div><div style="text-align:right;font-weight:800">' + v72PayHtml(c) + '</div></div>').join('') + remBefore(null) : '<div class="small">Rien pour cette période.</div>') + '</div>' +
    '<div class="small center" style="margin-bottom:14px">Tu vois ce soir et hier. Pour changer une commande, touche-la : MOUSSE ou ' + OWNER + ' doit approuver.</div>';
  box.innerHTML = h + v72SheetHtml();
  box.querySelectorAll('[data-v72d]').forEach((el) => { el.onclick = () => { v72.day = Math.max(0, Math.min(6, v72.day + Number(el.dataset.v72d))); v72Hist(); }; });
  box.querySelectorAll('[data-v72j]').forEach((el) => { el.onclick = () => { v72.day = Number(el.dataset.v72j); v72Hist(); }; }); // v130
  box.querySelectorAll('[data-v72f]').forEach((el) => { el.onclick = () => { v72.f = el.dataset.v72f; v72Hist(); }; });
  box.querySelectorAll('[data-v72c]').forEach((el) => { el.onclick = () => { v72.sel = el.dataset.v72c; v72.dem = null; v72.err = ''; v72Hist(); }; });
  v72BindSheet(box);
}
function v72SheetHtml() {
  const c = v72.sel && v72.cmds.find((x) => x.id === v72.sel); if (!c) return '';
  let h = '<div class="v72ov"><div class="v72sh">';
  if (!v72.dem) {
    h += '<b style="font-size:17px">' + esc(c.client || '') + '</b><div class="small">' + new Date(tsMs(c.livreeLe)).toLocaleDateString('fr-CA', { weekday: 'short', day: 'numeric', month: 'short' }) + ' · livrée à ' + v72Hm(tsMs(c.livreeLe)) + '</div>' +
      '<div class="card" style="margin:10px 0"><div class="label">Commande</div><b>' + qty(c) + '</b>' + (Number(c.frais) ? ' · +' + money(c.frais) + ' frais' : '') + '<div style="margin-top:6px;font-weight:800">' + v72PayHtml(c) + '</div>' + v72Tags(c) + '</div>';
    if (c.demStatut === 'attente') h += '<button class="btn ghost" data-v72x="annuler">Annuler ma demande</button>';
    else if (!c.chg && !c.vente) h += '<button class="btn" data-v72x="dem">✏️ Demander une modification</button>';
    h += '<div class="err">' + esc(v72.err) + '</div><button class="btn ghost" data-v72x="fermer">Fermer</button>';
  } else {
    const d = v72.dem, seg = (k, l) => '<button class="' + (d.mode === k ? 'on' : '') + '" data-v72m="' + k + '">' + l + '</button>';
    const st = (k) => '<div class="card center" style="margin:0;padding:8px">' + k + '<div style="display:flex;align-items:center;justify-content:center;gap:12px;margin-top:4px"><button class="btn ghost sm" style="width:36px;margin:0" data-v72q="' + k + '|-1">−</button><b style="font-size:24px">' + d[k] + '</b><button class="btn ghost sm" style="width:36px;margin:0" data-v72q="' + k + '|1">+</button></div><div class="small">avant ' + (c[k] || 0) + '</div></div>';
    h += '<b style="font-size:16px">✏️ Demande de modification · ' + esc(c.client || '') + '</b>' +
      '<div class="label" style="margin-top:10px">Quantités</div><div class="two">' + st('L') + st('XL') + '</div>' +
      '<div class="label" style="margin-top:10px">Le client a payé</div><div class="seg">' + seg('cash', '🔵 Cash') + seg('int', '🟡 EMT') + seg('cry', '🟣 Crypto') + seg('mix', 'Cash + EMT') + '</div>' +
      (d.mode === 'cash' || d.mode === 'mix' ? '<div class="small" style="margin-top:6px">💵 Cash reçu ($)</div><input id="v72Cash" type="number" inputmode="numeric" value="' + esc(d.cash) + '">' : '') +
      (d.mode !== 'cash' ? '<div class="small" style="margin-top:4px;color:#fcd34d">' + (d.mode === 'cry' ? '🟣 Crypto' : '🟡 EMT') + ' : le montant est vérifié par le dispatch.</div>' : '') +
      '<div class="small" style="margin-top:8px"><b style="color:var(--text)">Pourquoi ?</b> (obligatoire)</div><textarea id="v72Why" rows="2" maxlength="200" style="width:100%">' + esc(d.why || '') + '</textarea>' +
      '<div class="err">' + esc(v72.err) + '</div><button class="btn ok" data-v72x="envoyer"' + (v72.busy ? ' disabled' : '') + '>' + (v72.busy ? '…' : 'Envoyer à MOUSSE / ' + OWNER) + '</button><button class="btn ghost" data-v72x="retour">Retour</button>' +
      '<div class="small center" style="margin-top:6px">Rien ne change tant que ce n’est pas approuvé.</div>';
  }
  return h + '</div></div>';
}
function v72BindSheet(box) {
  const c = v72.sel && v72.cmds.find((x) => x.id === v72.sel); if (!c) return;
  if ($('v72Cash')) $('v72Cash').oninput = (e) => { v72.dem.cash = e.target.value; };
  if ($('v72Why')) $('v72Why').oninput = (e) => { v72.dem.why = e.target.value; };
  box.querySelectorAll('[data-v72m]').forEach((el) => { el.onclick = () => { v72.dem.mode = el.dataset.v72m; v72.err = ''; v72Hist(); }; });
  box.querySelectorAll('[data-v72q]').forEach((el) => { el.onclick = () => { const [k, d] = el.dataset.v72q.split('|'); v72.dem[k] = Math.max(0, v72.dem[k] + Number(d)); v72Hist(); }; });
  box.querySelectorAll('[data-v72x]').forEach((el) => { el.onclick = async () => {
    const x = el.dataset.v72x;
    if (x === 'fermer') { v72.sel = null; return v72Hist(); }
    if (x === 'retour') { v72.dem = null; v72.err = ''; return v72Hist(); }
    if (x === 'dem') { const m = c.paieMode === 'mixc' ? 'mix' : c.paieMode || 'cash'; v72.dem = { L: c.L || 0, XL: c.XL || 0, mode: m, cash: Number(c.cashRecu) || 0, why: '' }; v72.err = ''; return v72Hist(); }
    if (x === 'annuler') { try { await v72Up(doc(db, 'commandes', c.id), { demStatut: 'annulee' }); v72.sel = null; } catch (e) { v72.err = msg(e); } return v72Hist(); }
    if (x === 'envoyer') {
      const d = v72.dem, tot = totNow(c, d.L, d.XL), cash = Math.round(Number(d.cash) || 0), why = String(d.why || '').trim();
      if (d.L + d.XL <= 0) { v72.err = 'Il faut au moins 1 L ou 1 XXL.'; return v72Hist(); }
      if (!why) { v72.err = 'Écris pourquoi.'; return v72Hist(); }
      if (d.mode === 'cash' && cash < 1) { v72.err = 'Écris le cash reçu.'; return v72Hist(); }
      if (d.mode === 'mix' && !(cash > 0 && cash < tot)) { v72.err = 'Le cash doit être entre 1 et ' + (tot - 1) + ' $.'; return v72Hist(); }
      const same = d.L === (c.L || 0) && d.XL === (c.XL || 0) && d.mode === (c.paieMode === 'mixc' ? 'mix' : c.paieMode || 'cash') && (d.mode === 'int' || d.mode === 'cry' || cash === (Number(c.cashRecu) || 0));
      if (same) { v72.err = 'Rien n’a changé.'; return v72Hist(); }
      v72.busy = true; v72Hist();
      try {
        await v72Up(doc(db, 'commandes', c.id), { dem: { L: d.L, XL: d.XL, paieMode: d.mode, cash: d.mode === 'int' || d.mode === 'cry' ? 0 : cash, raison: why.slice(0, 200), parNom: String(me.nom || '').slice(0, 60) }, demStatut: 'attente', demLe: serverTimestamp() });
        notifyDispatch('✏️ ' + me.nom + ' demande une modification · ' + (c.client || ''));
        v72.sel = null; v72.dem = null;
      } catch (e) { v72.err = msg(e); }
      v72.busy = false; v72Hist();
    }
  }; });
}

// ---------- 📦 Mon stock (livreur) ----------
function v72Stock() {
  const box = $('tabMstock'); if (!box || !me) return;
  const st = v72.st || { L: 0, XL: 0 }, att = v72.tr.find((t) => t.statut === 'attente');
  let h = '<div class="card"><div class="label">Sur toi</div><div class="stock"><div><b>' + (st.L || 0) + '</b>L</div><div><b>' + (st.XL || 0) + '</b>XXL</div></div>' + (dkN(st) ? '<div class="small" style="text-align:center;color:#d8b4fe;margin-top:8px">🍾 ' + esc(dkTxt(st)) + '</div>' : '') + '</div>';
  if (att) h += '<div class="card alert"><b>⏳ ' + qty(att) + (att.vers === 'proprietaire' ? ' à ' + OWNER : ' au dispatch') + '</b><div class="small" style="margin:4px 0 8px">attend que ' + (att.vers === 'proprietaire' ? OWNER : 'le dispatch') + ' accepte · le stock reste à toi d’ici là</div><button class="btn ghost" data-v72s="annuler">Annuler</button></div>';
  else if (!v72.give) h += '<button class="btn" data-v72s="ouvrir" style="margin-bottom:12px">📦 Donner du stock</button>';
  if (v72.give && !att) {
    const g = v72.give, w = (k, l) => '<button class="' + (g.vers === k ? 'on' : '') + '" data-v72v="' + k + '">' + l + '</button>';
    const stp = (k) => '<div class="card center" style="margin:0;padding:8px">' + k + '<div style="display:flex;align-items:center;justify-content:center;gap:12px;margin-top:4px"><button class="btn ghost sm" style="width:36px;margin:0" data-v72g="' + k + '|-1">−</button><b style="font-size:24px">' + g[k] + '</b><button class="btn ghost sm" style="width:36px;margin:0" data-v72g="' + k + '|1">+</button></div><div class="small">sur ' + (st[k] || 0) + '</div></div>';
    h += '<div class="card"><b>📦 Donner du stock</b><div class="small" style="margin-top:8px">À qui ?</div><div class="seg">' + w('dispatch', '🎧 Au dispatch') + w('proprietaire', '👑 À ' + OWNER) + '</div>' +
      '<div class="two" style="margin-top:8px">' + stp('L') + stp('XL') + '</div>' +
      (dkN(st) > 0 ? (g.dkOpen || dkN(g) ? dkBox(DK.map((k) => dkRowS(k, g[k] || 0, 'data-v72dk', st[k] || 0)).join(''), 'v72DkX') : '<button class="btn ghost" type="button" id="v72Dk" style="border:1px dashed #6b21a8;color:#d8b4fe;margin:8px 0 0;padding:9px">🍾 Drink +</button>') : '') + // v110
      '<div class="err">' + esc(v72.err) + '</div>' +
      '<button class="btn ok" data-v72s="envoyer"' + (v72.busy ? ' disabled' : '') + '>' + (v72.busy ? '…' : 'Envoyer') + '</button><button class="btn ghost" data-v72s="fermer">Annuler</button>' +
      '<div class="small center" style="margin-top:6px">Le stock reste à toi tant que ce n’est pas accepté.</div></div>';
  }
  // Mouvements des 2 derniers jours (sans nom des autres livreurs)
  const lim = Date.now() - 2 * 86400000, ev = [];
  v72.tr.forEach((t) => { const tt = tsMs(t.le); if (tt < lim) return; const who = t.vers === 'proprietaire' ? OWNER : 'dispatch';
    const lab = { attente: '⏳ en attente', annule: 'annulé', refuse: '✗ refusé par ' + v72Who(t.repPar), ok: '✓ accepté par ' + v72Who(t.repPar), envoye: '✓ accepté par ' + v72Who(t.repPar), retour: '↩️ revenu (transfert pas complété)' }[t.statut] || t.statut;
    ev.push({ t: tt, h: v72Hm(tt) + ' · donné ' + (t.vers === 'proprietaire' ? 'à ' + OWNER : 'au dispatch'), q: t.statut === 'retour' ? '±0' : (t.statut === 'annule' || t.statut === 'refuse' || t.statut === 'attente' ? '' : '−') + qty(t), s: lab }); });
  v72.dons.forEach((d) => { const tt = tsMs(d.repLe) || tsMs(d.le); if (tt < lim || d.statut !== 'ok') return; ev.push({ t: tt, h: v72Hm(tt) + ' · reçu ' + (d.par === 'proprietaire' ? 'de ' + OWNER : 'du dispatch'), q: '+' + qty(d), s: '' }); });
  ev.sort((a, b) => b.t - a.t);
  h += '<div class="card"><div class="label">Derniers mouvements</div>' + (ev.length ? ev.map((e) => '<div class="v72ln" style="cursor:default"><div style="flex:1">' + esc(e.h) + (e.s ? '<div class="small">' + esc(e.s) + '</div>' : '') + '</div><b>' + esc(e.q) + '</b></div>').join('') : '<div class="small">Rien depuis 2 jours.</div>') + '</div>';
  box.innerHTML = h;
  box.querySelectorAll('[data-v72v]').forEach((el) => { el.onclick = () => { v72.give.vers = el.dataset.v72v; v72Stock(); }; });
  if ($('v72Dk')) $('v72Dk').onclick = () => { v72.give.dkOpen = true; v72Stock(); };
  if ($('v72DkX')) $('v72DkX').onclick = () => { v72.give.dkOpen = false; DK.forEach((k) => { v72.give[k] = 0; }); v72Stock(); };
  box.querySelectorAll('[data-v72dk]').forEach((el) => { el.onclick = () => { const [k, d] = el.dataset.v72dk.split('|'); v72.give[k] = Math.max(0, Math.min(st[k] || 0, (v72.give[k] || 0) + Number(d))); v72Stock(); }; });
  box.querySelectorAll('[data-v72g]').forEach((el) => { el.onclick = () => { const [k, d] = el.dataset.v72g.split('|'); v72.give[k] = Math.max(0, Math.min(st[k] || 0, v72.give[k] + Number(d))); v72Stock(); }; });
  box.querySelectorAll('[data-v72s]').forEach((el) => { el.onclick = async () => {
    const x = el.dataset.v72s; v72.err = '';
    if (x === 'ouvrir') { v72.give = { vers: 'dispatch', L: 0, XL: 0 }; return v72Stock(); }
    if (x === 'fermer') { v72.give = null; return v72Stock(); }
    if (x === 'annuler' && att) { try { await v72Up(doc(db, 'transferts', att.id), { statut: 'annule', annuleLe: serverTimestamp() }); } catch (e) { v72.err = msg(e); } return v72Stock(); }
    if (x === 'envoyer') {
      const g = v72.give; if (g.L + g.XL + dkN(g) <= 0) { v72.err = 'Choisis au moins 1 L, 1 XXL ou 1 drink.'; return v72Stock(); }
      if (g.L > (st.L || 0) || g.XL > (st.XL || 0) || DK.some((k) => (g[k] || 0) > (st[k] || 0))) { v72.err = 'Tu n’as pas autant de stock.'; return v72Stock(); }
      v72.busy = true; v72Stock();
      try {
        await setDoc(doc(collection(db, 'transferts')), Object.assign({ de: me.mid, deNom: String(me.nom || '').slice(0, 60), vers: g.vers, L: g.L, XL: g.XL, statut: 'attente', le: serverTimestamp() }, dkPick(g)));
        if (g.vers === 'dispatch') notifyDispatch('📦 ' + me.nom + ' veut donner ' + qty(g) + ' au dispatch');
        v72.give = null;
      } catch (e) { v72.err = msg(e); }
      v72.busy = false; v72Stock();
    }
  }; });
}

// ---------- Cartes pour MOUSSE / Wayne (En direct) ----------
function v72Dest(t) {
  const out = [];
  if (isOwner()) { out.push([RESERVE, '🏠 Réserve (' + OWNER + ')']); Object.keys(team).filter((id) => team[id].role === 'complet' && team[id].actif !== false).forEach((id) => out.push([id, '🎧 ' + team[id].nom])); }
  else out.push([me.mid, '📦 Dans mon stock (' + (me.nom || '') + ')']);
  Object.keys(team).filter((id) => id !== t.de && ['livreur', 'limite'].includes(team[id].role) && team[id].actif !== false && id !== 'alpha')
    .sort((a, b) => String(team[a].nom).localeCompare(String(team[b].nom), 'fr')).forEach((id) => out.push([id, '🛵 ' + team[id].nom, stocks[id] ? qty(stocks[id]) : '']));
  return out;
}
function v72Cards() {
  const box = $('v72Card'); if (!box) return;
  let h = '';
  v72.trList.forEach((t) => {
    const ds = v72Dest(t), cur = v72.decide[t.id] || ds[0][0], lab = (ds.find((x) => x[0] === cur) || ds[0])[1].replace(/^\S+\s/, '');
    h += '<div class="card alert"><b>📦 ' + esc(t.deNom || nomDe(t.de)) + ' veut te donner ' + qty(t) + '</b><div class="small">' + v72Hm(tsMs(t.le)) + (t.vers === 'proprietaire' ? ' · donné à ' + OWNER : ' · donné au dispatch') + '</div>' +
      '<div class="small" style="margin-top:8px"><b style="color:var(--text)">Où va le stock ?</b></div>' +
      ds.map((x) => '<button class="v72opt' + (x[0] === cur ? ' on' : '') + '" data-v72dest="' + t.id + '|' + x[0] + '"><span>' + esc(x[1]) + '</span>' + (x[2] ? '<span class="small">' + esc(x[2]) + '</span>' : '') + '</button>').join('') +
      '<div class="err">' + esc(v72.cErr[t.id] || '') + '</div><div class="two"><button class="btn red" data-v72tr="' + t.id + '|non">❌ Refuser</button><button class="btn ok" data-v72tr="' + t.id + '|ok">✅ Accepter → ' + esc(lab) + '</button></div></div>';
  });
  v72.demList.forEach((c) => {
    const d = c.dem || {}, tot0 = totNow(c, c.L || 0, c.XL || 0), tot1 = totNow(c, d.L || 0, d.XL || 0), dig0 = Math.max(0, tot0 - (Number(c.encaisser) || 0)), cash1 = d.paieMode === 'int' || d.paieMode === 'cry' ? 0 : d.paieMode === 'cash' ? Math.max(tot1, Number(d.cash) || 0) : Number(d.cash) || 0, dig1 = d.paieMode === 'cash' ? 0 : Math.max(0, tot1 - (d.paieMode === 'mix' ? cash1 : 0));
    const w = (m, cash, dig) => (cash ? '<div style="color:#60a5fa">' + money(cash) + ' cash</div>' : '') + (dig ? '<div style="color:' + (m === 'cry' || m === 'mixc' ? '#c084fc' : '#f5b301') + '">' + money(dig) + ' ' + (m === 'cry' || m === 'mixc' ? 'crypto' : 'EMT') + '</div>' : '');
    const needRef = (d.paieMode === 'int' || d.paieMode === 'mix') && dig1 > 0 && !(c.emtRef && dig1 <= dig0 && (c.paieMode === 'int' || c.paieMode === 'mix'));
    h += '<div class="card alert"><b>✏️ ' + esc(c.livreurNom || '') + ' demande une modification</b><div class="small">' + esc(c.client || '') + ' · ' + new Date(tsMs(c.livreeLe)).toLocaleDateString('fr-CA', { weekday: 'short', day: 'numeric', month: 'short' }) + ' ' + v72Hm(tsMs(c.livreeLe)) + '</div>' +
      '<div class="two" style="margin:8px 0"><div class="card" style="margin:0;padding:8px"><div class="label">Avant</div><b>' + qty(c) + '</b>' + w(c.paieMode || 'cash', Number(c.cashRecu) || 0, dig0) + '</div><div class="card" style="margin:0;padding:8px;border-color:#166534"><div class="label" style="color:#86efac">Après</div><b>' + qty(d) + '</b>' + w(d.paieMode, cash1, dig1) + '</div></div>' +
      '<div class="small">💬 « ' + esc(d.raison || '') + ' »</div>' + (needRef ? refInput('v72Ref' + c.id, v72.refTxt[c.id] || '', 'data-v72ref="' + c.id + '"') : '') +
      (v72.refus[c.id] != null ? '<div class="small" style="margin-top:6px"><b style="color:var(--text)">Raison du refus</b></div><input data-v72why="' + c.id + '" value="' + esc(v72.refus[c.id]) + '" maxlength="200">' : '') +
      '<div class="err">' + esc(v72.cErr[c.id] || '') + '</div><div class="two"><button class="btn red" data-v72dm="' + c.id + '|non">❌ Refuser</button><button class="btn ok" data-v72dm="' + c.id + '|ok">✅ Approuver</button></div></div>';
  });
  box.innerHTML = h;
  box.querySelectorAll('[data-v72dest]').forEach((el) => { el.onclick = () => { const [id, dst] = el.dataset.v72dest.split('|'); v72.decide[id] = dst; v72Cards(); }; });
  box.querySelectorAll('[data-v72ref]').forEach((el) => { el.oninput = () => { v72.refTxt[el.dataset.v72ref] = el.value; }; });
  box.querySelectorAll('[data-v72why]').forEach((el) => { el.oninput = () => { v72.refus[el.dataset.v72why] = el.value; }; });
  box.querySelectorAll('[data-v72tr]').forEach((el) => { el.onclick = async () => { const [id, rep] = el.dataset.v72tr.split('|'), t = v72.trList.find((x) => x.id === id); if (!t) return; el.disabled = true; v72.cErr[id] = '';
    try { if (rep === 'ok') await v72TrOk(t, v72.decide[id] || v72Dest(t)[0][0]); else { await v72Up(doc(db, 'transferts', id), { statut: 'refuse', repPar: myMid(), repNom: me.nom || OWNER, repLe: serverTimestamp() }); notifyMsg(t.de, '📦 ' + (isOwner() ? OWNER : 'Le dispatch') + ' a refusé ton stock (' + qty(t) + '). Il reste à toi.'); } }
    catch (e) { v72.cErr[id] = msg(e); v72Cards(); } }; });
  box.querySelectorAll('[data-v72dm]').forEach((el) => { el.onclick = async () => { const [id, rep] = el.dataset.v72dm.split('|'), c = v72.demList.find((x) => x.id === id); if (!c) return; v72.cErr[id] = '';
    if (rep === 'non') {
      if (v72.refus[id] == null) { v72.refus[id] = ''; return v72Cards(); }
      const why = String(v72.refus[id] || '').trim(); if (!why) { v72.cErr[id] = 'Écris la raison du refus.'; return v72Cards(); }
      el.disabled = true;
      try { await v72Up(doc(db, 'commandes', id), { demStatut: 'non', demNon: why.slice(0, 200), demRepPar: myMid(), demRepNom: me.nom || OWNER, demRepLe: serverTimestamp() }); notifyMsg(c.livreur, '✗ Ta demande pour ' + (c.client || '') + ' est refusée : ' + why); delete v72.refus[id]; }
      catch (e) { v72.cErr[id] = msg(e); v72Cards(); }
      return;
    }
    el.disabled = true;
    try { await v72DemOk(c); } catch (e) { v72.cErr[id] = msg(e); v72Cards(); }
  }; });
}
async function v72TrOk(t, dest) {
  const b = writeBatch(db), self = dest === RESERVE || dest === me.mid, n = Object.assign({ L: t.L || 0, XL: t.XL || 0 }, dkPick(t));
  b.set(doc(db, 'stocks', t.de), Object.assign({ L: increment(-n.L), XL: increment(-n.XL) }, dkInc(n, -1)), { merge: true });
  const base = { dest, destNom: dest === RESERVE ? 'Réserve' : nomDe(dest), repPar: myMid(), repNom: me.nom || OWNER, repLe: serverTimestamp() };
  if (self) {
    if (dest !== RESERVE) b.set(doc(db, 'stocks', dest), Object.assign({ L: increment(n.L), XL: increment(n.XL) }, dkInc(n, 1)), { merge: true });
    b.set(doc(collection(db, 'mouvements')), Object.assign({ de: t.de, vers: dest, L: n.L, XL: n.XL, type: 'transfert', par: myMid(), le: serverTimestamp() }, dkPick(n)));
    b.update(doc(db, 'transferts', t.id), Object.assign({ statut: 'ok' }, base));
  } else {
    const dref = doc(collection(db, 'dons'));
    b.set(dref, Object.assign({ de: t.de, vers: dest, L: n.L, XL: n.XL, par: myMid(), statut: 'attente', le: serverTimestamp(), transfert: t.id }, dkPick(n)));
    b.update(doc(db, 'transferts', t.id), Object.assign({ statut: 'envoye', don: dref.id }, base));
  }
  await b.commit();
  notifyMsg(t.de, '📦 ' + (isOwner() ? OWNER : 'Le dispatch') + ' a accepté ton stock (' + qty(t) + ').');
  if (!self) notifyMsg(dest, '📦 ' + (isOwner() ? OWNER : 'Le dispatch') + ' te donne ' + qty(t) + '. Ouvre l’app pour accepter.');
}
async function v72DemOk(c) {
  const d = c.dem || {}, mode = d.paieMode === 'mix' ? 'mix' : d.paieMode, tot = totNow(c, d.L || 0, d.XL || 0);
  const enc = mode === 'cash' ? tot : mode === 'mix' ? Number(d.cash) || 0 : 0, cash = mode === 'cash' ? Math.max(tot, Number(d.cash) || 0) : enc, dig = Math.max(0, tot - enc);
  const dig0 = Math.max(0, totNow(c, c.L || 0, c.XL || 0) - (Number(c.encaisser) || 0));
  const needRef = (mode === 'int' || mode === 'mix') && dig > 0 && !(c.emtRef && dig <= dig0 && (c.paieMode === 'int' || c.paieMode === 'mix'));
  let R = '';
  let R2 = []; if (needRef) { R = normRef(($('v72Ref' + c.id) && $('v72Ref' + c.id).value) || v72.refTxt[c.id] || ''); const bad = await refCheck(R); if (bad) throw new Error(bad); const rx = await rxPrep('v72Ref' + c.id, R); if (rx.bad) throw new Error(rx.bad); R2 = rx.list; } // v127
  const b = writeBatch(db), dL = (d.L || 0) - (c.L || 0), dXL = (d.XL || 0) - (c.XL || 0);
  b.update(doc(db, 'commandes', c.id), Object.assign({ L: d.L || 0, XL: d.XL || 0, paieMode: mode, encaisser: enc, cashRecu: cash, nonRecu: false, crypto: mode === 'cry' ? c.crypto || null : null,
    demStatut: 'ok', demRepPar: myMid(), demRepNom: me.nom || OWNER, demRepLe: serverTimestamp(),
    demAvant: { L: c.L || 0, XL: c.XL || 0, paieMode: c.paieMode || 'cash', cashRecu: Number(c.cashRecu) || 0, encaisser: Number(c.encaisser) || 0 } },
    R ? Object.assign({ emtRef: R, confirmePar: myMid(), confirmeNom: me.nom || OWNER, confirmeLe: serverTimestamp() }, rxObj(R2)) : {}));
  b.set(doc(db, 'cmdPrive', c.id), { total: tot, mode, cash: enc, interac: mode === 'int' || mode === 'mix' ? dig : 0, cryPart: mode === 'cry' ? dig : 0, recu: true, next: null }, { merge: true });
  if (dL || dXL) {
    b.set(doc(db, 'stocks', c.livreur), { L: increment(-dL), XL: increment(-dXL) }, { merge: true });
    b.set(doc(collection(db, 'mouvements')), { de: c.livreur, vers: 'client', L: dL, XL: dXL, type: 'modif', cmd: c.id, par: myMid(), le: serverTimestamp() });
  }
  if (R) { refSet(b, R, c); rxSet(b, R2, c); delete RX['v72Ref' + c.id]; }
  await b.commit();
  delete v72.refTxt[c.id];
  notifyMsg(c.livreur, '✓ Ta demande pour ' + (c.client || '') + ' est approuvée par ' + (me.nom || OWNER) + '.');
}
(function v72Style() {
  const s = document.createElement('style');
  s.textContent = '.v72ln{display:flex;gap:8px;align-items:flex-start;padding:9px 2px;border-top:1px solid var(--line,#2a2f3a);cursor:pointer}.v72ln:first-child{border-top:none}' +
    '.v72tag{display:inline-block;font-size:11px;font-weight:700;border-radius:999px;padding:1px 8px;margin-top:4px}.v72tag.wait{background:#2e2408;color:#fcd34d;border:1px solid #a16207}.v72tag.ok{background:#052e16;color:#86efac;border:1px solid #166534}.v72tag.no{background:#3b0d0d;color:#fca5a5;border:1px solid #7f1d1d}' +
    '.v72chip{font-size:12px;border:1px solid #2a2f3a;border-radius:999px;padding:4px 10px;background:none;color:inherit}.v72chip.on{background:#1e293b}' +
    '.v72ov{position:fixed;inset:0;background:#000b;z-index:8000;display:flex;align-items:flex-end}.v72sh{background:#121722;border-top:1px solid #334155;border-radius:18px 18px 0 0;padding:16px;width:100%;max-height:92vh;overflow:auto}' +
    '.v72opt{display:flex;justify-content:space-between;align-items:center;width:100%;border:1px solid #2a2f3a;border-radius:10px;padding:10px;margin-top:6px;background:none;color:inherit;font-size:15px;text-align:left}.v72opt.on{border-color:#3b82f6;background:#0f1d3a}' +
    '#v72Al{position:fixed;inset:0;z-index:9600;background:#000c;display:flex;align-items:center;justify-content:center;padding:18px}.v72AlBox{background:#141821;border:1px solid #334155;border-radius:18px;padding:18px;width:100%;max-width:380px}.v72AlBox.no{border-color:#7f1d1d;background:#1c0f12}.v72AlBox.al{border-color:#a16207;background:#1c1606}';
  document.head.appendChild(s);
})();

// =====================================================================
// v123 : ajustements obligatoires. Wayne corrige une soirée ; la personne DOIT répondre avant de continuer (fenêtre bloquante).
// ajustements/{id} : { mid, nom, type: 'approbation' | 'info', titre, sous, texte, lignes: [{ g, d, v }], montant, mDetail, bonus (id du bonus lié),
//   statut: 'attente' | 'repondu', reponse: 'ok' | 'pascompris' | 'refus' | 'lu', repTexte, repLe, par, parNom, le }
// Approbation acceptée → le bonus lié passe à « ok » (gardé du cash comme la paye) ; refusée → « refuse » ; pas compris → reste en attente.
// Pas pendant qu'il est chez un client (commande « ici ») : la fenêtre attend la fin de la livraison.
// =====================================================================
const AJ = { list: [], busy: false, mode: null, txt: '', err: '' };
// ===== v125 : appels anonymes par le 438 (Twilio) =====
// Le livreur confirme son numéro une fois par soirée (pré-rempli) ; ☰ › 📱 Mon numéro pour le changer.
// 📞 Appeler apparaît seulement quand il est arrivé (« ici »). Le serveur appelle le livreur, puis le client :
// chacun voit seulement le 438. Le numéro du client reste dans cmdPrive (jamais chez le livreur).
const TEL = { tel: '', soir: null, ok: false, edit: false, chg: false, val: '', err: '', busy: false, ap: null };
let telSub = null;
function appelsOk() { const a = cfg.appels; return !!(a && a.actif === true && me && delivers() && (!Array.isArray(a.mids) || a.mids.includes(myMid()))); }
function normTel(s) { const d = String(s || '').replace(/\D/g, ''); return d.length === 10 ? '+1' + d : d.length === 11 && d[0] === '1' ? '+' + d : ''; }
function telAff(t) { const d = String(t || '').replace(/\D/g, '').slice(-10); return d.length === 10 ? d.slice(0, 3) + ' ' + d.slice(3, 6) + '-' + d.slice(6) : ''; }
function startV125() {
  if (!me || isOwner() || !delivers() || telSub) return;
  telSub = onSnapshot(doc(db, 'telLivreurs', myMid()), (s) => { const d = s.exists() ? s.data() : {}; TEL.tel = d.tel || ''; TEL.soir = d.soir || null; TEL.ok = true; telDraw(); }, () => {});
  stops.push(() => { if (telSub) telSub(); telSub = null; });
  setInterval(telDraw, 5000);
}
function telAsk() { return TEL.edit || (appelsOk() && TEL.ok && !!mySoiree && TEL.soir !== mySoiree.id && !myCmds.some((c) => c.statut === 'ici')); }
function telDraw() {
  let ov = $('telOv');
  if (!telAsk() || $('ajOv')) { if (ov) ov.remove(); return; }
  const chg = TEL.chg || !TEL.tel, key = [TEL.tel, TEL.edit, TEL.busy, TEL.err, chg].join('|');
  if (ov && ov.dataset.k === key) return;
  if (!ov) { ov = document.createElement('div'); ov.id = 'telOv'; ov.style.cssText = 'position:fixed;inset:0;z-index:9400;background:rgba(0,0,0,.78);display:flex;align-items:center;justify-content:center;padding:14px'; document.body.appendChild(ov); }
  ov.dataset.k = key;
  let h = '<div style="background:#16161b;border:2px solid #22c55e;border-radius:18px;padding:16px;width:100%;max-width:420px">' +
    '<div style="font-size:19px;font-weight:900">📱 ' + (TEL.edit ? 'Mon numéro' : 'Ton numéro ce soir') + '</div>' +
    '<div style="font-size:13px;color:#a1a1aa;margin:4px 0 12px">Les clients t’appellent par le 438. Ils ne voient jamais ce numéro.</div>';
  if (!chg) h += '<div style="background:#0f0f12;border:1px solid #3f3f46;border-radius:10px;padding:12px;font-size:20px;font-weight:800;text-align:center">' + esc(telAff(TEL.tel)) + '</div>' +
    '<button class="btn lvBig" data-tl="oui" style="margin-top:10px"' + (TEL.busy ? ' disabled' : '') + '>' + (TEL.busy ? '…' : '✅ Oui, c’est lui') + '</button>' +
    '<button class="btn lvBig lvGrey" data-tl="chg" style="margin-top:8px">✏️ J’ai un autre numéro</button>';
  else h += '<input id="telIn" type="tel" inputmode="tel" placeholder="514 555-1234" value="' + esc(TEL.val) + '" style="font-size:20px;text-align:center">' +
    '<div class="err" style="min-height:18px">' + esc(TEL.err) + '</div>' +
    '<button class="btn lvBig" data-tl="save"' + (TEL.busy ? ' disabled' : '') + '>' + (TEL.busy ? '…' : '💾 Enregistrer') + '</button>' +
    (TEL.tel ? '<button class="btn lvBig lvGrey" data-tl="ann" style="margin-top:8px">↩️ Garder le ' + esc(telAff(TEL.tel)) + '</button>' : '');
  if (TEL.edit) h += '<button class="linkbtn" data-tl="x" style="display:block;margin:10px auto 0">Fermer</button>';
  ov.innerHTML = h + '</div>';
  const inp = $('telIn'); if (inp) inp.oninput = (e) => { TEL.val = e.target.value; };
  ov.querySelectorAll('[data-tl]').forEach((b) => { b.onclick = () => telAct(b.dataset.tl); });
}
async function telAct(k) {
  if (k === 'chg') { TEL.chg = true; TEL.val = ''; TEL.err = ''; return telDraw(); }
  if (k === 'ann') { TEL.chg = false; TEL.err = ''; return telDraw(); }
  if (k === 'x') { TEL.edit = false; TEL.chg = false; TEL.err = ''; return telDraw(); }
  const tel = k === 'oui' ? TEL.tel : normTel(TEL.val);
  if (!tel) { TEL.err = 'Écris un numéro à 10 chiffres.'; return telDraw(); }
  TEL.busy = true; TEL.err = ''; telDraw();
  try { await setDoc(doc(db, 'telLivreurs', myMid()), { tel, soir: mySoiree ? mySoiree.id : null, le: serverTimestamp() }); TEL.chg = false; TEL.edit = false; }
  catch (e) { TEL.err = msg(e); }
  TEL.busy = false; telDraw();
}
function apBtn(c) { // 📞 seulement une fois arrivé chez le client
  if (!appelsOk() || c.statut !== 'ici' || !TEL.tel) return '';
  return '<button class="btn lvBig" data-ap="go" style="margin-top:8px;background:#166534;color:#fff;border:1px solid #22c55e">📞 Appeler le client</button>' +
    '<div class="small" style="text-align:center;margin-top:4px">Le client voit seulement le 438. Jamais ton numéro.</div>';
}
async function apGo(c) {
  if (TEL.ap && TEL.ap.etat === 'envoi') return;
  TEL.ap = { etat: 'envoi' }; apDraw();
  try {
    const t = await auth.currentUser.getIdToken();
    const r = await fetch(NOTIFIER, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + t }, body: JSON.stringify({ type: 'appel', cid: c.id }) });
    const j = await r.json().catch(() => ({}));
    TEL.ap = j.ok ? { etat: 'ok' } : { etat: 'err', txt: j.raison || ('Erreur ' + r.status) };
  } catch (e) { TEL.ap = { etat: 'err', txt: 'Pas de connexion. Réessaie.' }; }
  apDraw();
  if (TEL.ap.etat === 'ok') setTimeout(() => { if (TEL.ap && TEL.ap.etat === 'ok') { TEL.ap = null; apDraw(); } }, 40000);
}
function apDraw() {
  let ov = $('apOv'); const a = TEL.ap;
  if (!a) { if (ov) ov.remove(); return; }
  if (!ov) { ov = document.createElement('div'); ov.id = 'apOv'; ov.style.cssText = 'position:fixed;inset:0;z-index:9300;background:rgba(0,0,0,.72);display:flex;align-items:center;justify-content:center;padding:14px'; document.body.appendChild(ov); }
  const s = (n, t, on) => '<div style="display:flex;gap:8px;align-items:center;font-size:14px;background:#0f0f12;border-radius:10px;padding:10px;margin-top:8px;opacity:' + (on ? 1 : 0.45) + '"><b style="color:#86efac">' + n + '.</b> ' + t + '</div>';
  ov.innerHTML = '<div style="background:#16161b;border:2px solid ' + (a.etat === 'err' ? '#ef4444' : '#22c55e') + ';border-radius:18px;padding:16px;width:100%;max-width:420px;text-align:center">' +
    '<div style="font-size:38px">📞</div><div style="font-size:20px;font-weight:900;margin:4px 0">' + (a.etat === 'envoi' ? 'Un instant…' : a.etat === 'ok' ? 'On t’appelle' : 'Appel impossible') + '</div>' +
    (a.etat === 'err' ? '<div style="color:#fca5a5;margin:8px 0">' + esc(a.txt) + '</div>' : '<div style="text-align:left">' + s(1, 'Ton téléphone sonne (le 438). Réponds.', true) + s(2, 'On appelle le client pour toi.', false) + s(3, 'Vous parlez. Personne ne voit le numéro de l’autre.', false) + '</div>') +
    '<button class="btn lvBig lvGrey" data-apx="1" style="margin-top:12px">Fermer</button></div>';
  ov.querySelector('[data-apx]').onclick = () => { TEL.ap = null; apDraw(); };
}
function startV123() {
  if (!me || isOwner()) return;
  stops.push(onSnapshot(query(collection(db, 'ajustements'), where('mid', '==', me.mid), where('statut', '==', 'attente')), (qs) => {
    AJ.list = []; qs.forEach((d) => AJ.list.push(Object.assign({ id: d.id }, d.data()))); AJ.list.sort((a, b) => tsMs(a.le) - tsMs(b.le));
    AJ.mode = null; AJ.txt = ''; AJ.err = ''; ajDraw();
  }, (e) => console.warn('v123', e)));
  setInterval(ajDraw, 4000);
}
function ajDraw() {
  let ov = $('ajOv'); const a = AJ.list[0];
  const chez = myCmds.some((c) => c.statut === 'ici');
  if (!a || chez) { if (ov) ov.remove(); return; }
  const key = a.id + '|' + AJ.mode + '|' + AJ.busy + '|' + AJ.err;
  if (ov && ov.dataset.k === key) return;
  if (!ov) { ov = document.createElement('div'); ov.id = 'ajOv'; ov.style.cssText = 'position:fixed;inset:0;z-index:9500;background:rgba(0,0,0,.78);display:flex;align-items:center;justify-content:center;padding:14px'; document.body.appendChild(ov); }
  ov.dataset.k = key;
  const info = a.type === 'info', col = info ? '#3b82f6' : '#f59e0b';
  const lignes = (a.lignes || []).map((l) => '<div style="display:flex;justify-content:space-between;gap:8px"><span style="white-space:nowrap">' + esc(l.g || '') + '</span><b style="color:' + (l.v ? '#86efac' : '#d4d4d8') + ';text-align:right">' + esc(l.d || '') + '</b></div>').join('');
  let h = '<div style="background:#16161b;border:2px solid ' + col + ';border-radius:18px;padding:16px;width:100%;max-width:420px;max-height:92vh;overflow:auto">' +
    '<div style="text-align:center;font-size:36px">' + (info ? 'ℹ️' : '📋') + '</div>' +
    '<div style="text-align:center;font-size:19px;font-weight:900;margin:4px 0 2px">' + esc(a.titre || 'Correction') + '</div>' +
    '<div style="text-align:center;font-size:13px;color:#a1a1aa;margin-bottom:12px">' + esc(a.sous || '') + ' · de ' + esc(a.parNom || OWNER) + '</div>' +
    '<div style="font-size:15px;line-height:1.5;white-space:pre-line">' + esc(a.texte || '') + '</div>' +
    (lignes ? '<div style="background:#1f1f25;border-radius:10px;padding:8px 10px;margin:10px 0;font-size:14px;line-height:1.8">' + lignes + '</div>' : '') +
    (a.montant ? '<div style="background:#0f2a1a;border:1px solid #166534;border-radius:12px;padding:10px;text-align:center;margin:10px 0"><div style="font-size:13px;color:#86efac">Pour toi, à garder du cash</div><div style="font-size:28px;font-weight:900;color:#86efac">+' + money(a.montant) + '</div>' + (a.mDetail ? '<div style="font-size:13px;color:#86efac">' + esc(a.mDetail) + '</div>' : '') + '</div>' : '') +
    (a.note ? '<div style="font-size:14px;line-height:1.5;color:#bfdbfe;background:#111827;border:1px solid #1e3a5f;border-radius:10px;padding:8px 10px;margin:10px 0;white-space:pre-line">' + esc(a.note) + '</div>' : '');
  if (info) h += '<button class="btn lvBig ok" data-aj="lu" style="margin-top:12px"' + (AJ.busy ? ' disabled' : '') + '>' + (AJ.busy ? '…' : '✓ J’ai lu') + '</button>';
  else if (!AJ.mode) h += '<div style="text-align:center;font-size:16px;font-weight:800;margin:14px 0 8px">Tu as compris ?</div>' +
    '<button class="btn lvBig" data-aj="ok" style="margin-bottom:8px"' + (AJ.busy ? ' disabled' : '') + '>' + (AJ.busy ? '…' : '✅ J’ai compris, j’accepte') + '</button>' +
    '<button class="btn lvBig lvGrey" data-aj="m|pascompris" style="margin-bottom:8px">❓ Je comprends pas, expliquez-moi</button>' +
    (a.boutons === 2 ? '' : '<button class="linkbtn" data-aj="m|refus" style="display:block;margin:6px auto;color:#fca5a5">Je ne suis pas d’accord</button>');
  else h += '<div style="font-size:15px;font-weight:800;margin:14px 0 6px">' + (AJ.mode === 'refus' ? 'Pourquoi tu n’es pas d’accord ? (obligatoire)' : 'Qu’est-ce que tu ne comprends pas ? (facultatif)') + '</div>' +
    '<textarea id="ajTxt" maxlength="300" rows="3" style="width:100%;box-sizing:border-box;border-radius:10px;background:#0b0b0d;color:#f4f4f5;border:1px solid #3f3f46;padding:8px;font-size:15px">' + esc(AJ.txt) + '</textarea>' +
    '<button class="btn lvBig ok" data-aj="' + AJ.mode + '" style="margin-top:8px"' + (AJ.busy ? ' disabled' : '') + '>' + (AJ.busy ? '…' : 'Envoyer à ' + esc(a.parNom || OWNER)) + '</button>' +
    '<button class="linkbtn" data-aj="m|" style="display:block;margin:8px auto">↩️ Retour</button>';
  h += '<div class="err" style="text-align:center">' + esc(AJ.err) + '</div></div>';
  ov.innerHTML = h;
  const t = $('ajTxt'); if (t) t.oninput = (e) => { AJ.txt = e.target.value; };
  ov.querySelectorAll('[data-aj]').forEach((el) => { el.onclick = () => ajRep(a, el.dataset.aj); });
}
async function ajRep(a, v) {
  if (v.startsWith('m|')) { AJ.mode = v.slice(2) || null; AJ.err = ''; return ajDraw(); }
  if (AJ.busy) return;
  const txt = String(($('ajTxt') && $('ajTxt').value) || AJ.txt || '').trim().slice(0, 300);
  if (v === 'refus' && !txt) { AJ.err = 'Écris pourquoi.'; return ajDraw(); }
  AJ.busy = true; AJ.err = ''; ajDraw();
  try {
    const b = writeBatch(db);
    b.update(doc(db, 'ajustements', a.id), Object.assign({ statut: 'repondu', reponse: v, repLe: serverTimestamp() }, txt ? { repTexte: txt } : {}));
    if (a.bonus && (v === 'ok' || v === 'refus')) b.update(doc(db, 'bonus', a.bonus), { statut: v === 'ok' ? 'ok' : 'refuse', repLe: serverTimestamp() });
    await b.commit();
    try { const tk = await auth.currentUser.getIdToken(); fetch(NOTIFIER, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tk }, body: JSON.stringify({ type: 'ajust', id: a.id }) }).catch(() => {}); } catch (e) {}
    AJ.list = AJ.list.filter((x) => x.id !== a.id); AJ.mode = null; AJ.txt = '';
  } catch (e) { AJ.err = msg(e); }
  AJ.busy = false; ajDraw();
}
// ===== v73 : 💰 Mon cash (livreur) — un jour par carte (7 jours), détail à toucher (frais / bonus / donné au dispatch) ; 🎁 bonus donnés par Wayne ou MOUSSE =====
// Maquettes approuvées 21 nov. : « Mon cash : paye, frais et bonus », détail du jour « totaux d'abord, le détail en touchant ».
const v73 = { att: [], ref: [], data: null, busy: false, sel: null, open: null, bon: null, bErr: '' };
function startV73() {
  if (!me) return;
  if (!$('tabMcash')) { const d = document.createElement('div'); d.id = 'tabMcash'; d.className = 'tab hide'; $('home').appendChild(d); }
  if (!$('v73Bon')) { const d = document.createElement('div'); d.id = 'v73Bon'; const t = $('tabSoiree'); if (t) t.insertBefore(d, t.firstChild); }
  const L = (q, set) => stops.push(onSnapshot(q, (qs) => { const a = []; qs.forEach((d) => a.push(Object.assign({ id: d.id }, d.data()))); set(a); }, (e) => console.warn('v73', e)));
  if (!isOwner() && me.role !== 'complet') L(query(collection(db, 'bonus'), where('mid', '==', me.mid), where('statut', '==', 'attente')), (a) => { v73.att = a; v73DrawAtt(); v72Alerts(); });
  if (isOwner() || me.role === 'complet') L(query(collection(db, 'bonus'), where('par', '==', myMid()), where('statut', '==', 'refuse')), (a) => { v73.ref = a; v73Alerts(); });
}
function v73DrawAtt() {
  const box = $('v73Bon'); if (!box) return;
  box.innerHTML = v73.att.filter((b) => b.type !== 'auto' && b.type !== 'ajust').map((b) => '<div class="card" style="border-color:#a16207;background:#1c1606;text-align:center"><div style="font-size:34px">🎁</div><b style="font-size:18px;color:#fbbf24">Bonus de ' + money(b.montant || 0) + '</b>' +
    '<div class="small" style="margin:4px 0 10px">de ' + esc(b.parNom || OWNER) + ' · « ' + esc(b.raison || '') + ' »<br>Tu le gardes du cash, comme ta paye.</div>' +
    '<button class="btn ok" data-v73b="' + b.id + '|ok">✅ Merci, j’accepte</button><button class="linkbtn" style="margin-top:8px" data-v73b="' + b.id + '|refuse">Refuser</button></div>').join('');
  box.querySelectorAll('[data-v73b]').forEach((el) => { el.onclick = async () => { const [id, rep] = el.dataset.v73b.split('|'); el.disabled = true;
    try { await v72Up(doc(db, 'bonus', id), { statut: rep, repLe: serverTimestamp() }); const b = v73.att.find((x) => x.id === id); if (b && rep === 'refuse') notifyMsg(b.par, '🎁 ' + me.nom + ' a refusé le bonus de ' + money(b.montant || 0) + '.'); } catch (e) { el.disabled = false; alert(msg(e)); } }; });
}
function v73Alerts() {
  // S'ajoute aux alertes v72 (même fenêtre au milieu de l'écran) : bonus refusé → celui qui l'a donné.
  const q = (v73.ref || []).filter((b) => !b.vuPar);
  if (!q.length || $('v72Al')) return;
  const b = q[0], ov = document.createElement('div'); ov.id = 'v72Al'; document.body.appendChild(ov);
  ov.innerHTML = '<div class="v72AlBox no"><div style="font-size:40px;text-align:center">❌</div><b style="display:block;text-align:center;font-size:17px">' + esc(b.nom || '') + ' a refusé le bonus de ' + money(b.montant || 0) + '</b><div style="text-align:center;margin:10px 0 12px">« ' + esc(b.raison || '') + ' » · rien n’est gardé du cash.</div><button class="btn ok" id="v73AlOk">OK</button></div>';
  $('v73AlOk').onclick = async () => { $('v73AlOk').disabled = true; try { await v72Up(doc(db, 'bonus', b.id), { vuPar: true }); } catch (e) {} ov.remove(); setTimeout(() => { v72Alerts(); v73Alerts(); }, 50); };
}
// ---------- Donner un bonus (💵 Cash, Wayne / MOUSSE) ----------
function v73BonForm(p) {
  if (v73.bon !== p.id) return '<div style="padding:8px 14px 12px;border-top:1px solid var(--line)"><button class="btn sm" style="background:#a16207;color:#fff" data-v73open="' + esc(p.id) + '">🎁 Donner un bonus</button></div>';
  const f = v73.bonF || { m: 20, autre: '', why: '' }, chip = (v) => '<button class="btn sm" style="width:auto;margin:0 4px 4px 0;' + (f.m === v ? 'background:#a16207;color:#fff' : '') + '" data-v73m="' + v + '">' + v + ' $</button>';
  return '<div style="padding:10px 14px 12px;border-top:1px solid var(--line);background:#1c1606"><b style="color:#fbbf24">🎁 Donner un bonus à ' + esc(p.nom) + '</b>' +
    '<div class="small" style="margin-top:6px">Montant</div><div>' + chip(10) + chip(20) + chip(50) + '<button class="btn sm" style="width:auto;margin:0 4px 4px 0;' + (f.m === 'autre' ? 'background:#a16207;color:#fff' : '') + '" data-v73m="autre">Autre</button></div>' +
    (f.m === 'autre' ? '<input id="v73Autre" type="number" inputmode="numeric" placeholder="Montant ($)" value="' + esc(f.autre) + '">' : '') +
    '<div class="small" style="margin-top:6px">Pourquoi ? (obligatoire)</div><input id="v73Why" maxlength="120" placeholder="Ex. soirée chargée" value="' + esc(f.why) + '">' +
    '<div class="small" style="margin:6px 0">Il le garde du cash. Il doit l’accepter.</div><div class="err">' + esc(v73.bErr) + '</div>' +
    '<div class="two"><button class="btn ghost sm" data-v73x="1">Annuler</button><button class="btn sm" style="background:#f5b301;color:#1c1606" data-v73go="' + esc(p.id) + '">🎁 Donner ' + (f.m === 'autre' ? (Number(f.autre) ? money(Number(f.autre)) : '') : money(f.m)) + '</button></div></div>';
}
function v73BindBon(box) {
  box.querySelectorAll('[data-v73open]').forEach((el) => { el.onclick = () => { v73.bon = el.dataset.v73open; v73.bonF = { m: 20, autre: '', why: '' }; v73.bErr = ''; drawCash(); }; });
  box.querySelectorAll('[data-v73m]').forEach((el) => { el.onclick = () => { v73.bonF.m = el.dataset.v73m === 'autre' ? 'autre' : Number(el.dataset.v73m); drawCash(); }; });
  if ($('v73Autre')) $('v73Autre').oninput = (e) => { v73.bonF.autre = e.target.value; };
  if ($('v73Why')) $('v73Why').oninput = (e) => { v73.bonF.why = e.target.value; };
  box.querySelectorAll('[data-v73x]').forEach((el) => { el.onclick = () => { v73.bon = null; drawCash(); }; });
  box.querySelectorAll('[data-v73go]').forEach((el) => { el.onclick = async () => {
    const id = el.dataset.v73go, f = v73.bonF, m = Math.round(f.m === 'autre' ? Number(f.autre) || 0 : f.m), why = String(f.why || '').trim();
    if (!(m > 0 && m <= 1000)) { v73.bErr = 'Montant entre 1 et 1 000 $.'; return drawCash(); }
    if (!why) { v73.bErr = 'Écris pourquoi.'; return drawCash(); }
    el.disabled = true;
    try {
      await setDoc(doc(collection(db, 'bonus')), { mid: id, nom: String(nomDe(id) || '').slice(0, 60), montant: m, raison: why.slice(0, 120), type: 'manuel', par: myMid(), parNom: String(me.nom || OWNER).slice(0, 60), statut: 'attente', le: serverTimestamp() });
      notifyMsg(id, '🎁 ' + (me.nom || OWNER) + ' te donne un bonus de ' + money(m) + ' : ' + why + '. Ouvre l’app pour l’accepter.');
      v73.bon = null; v73.bErr = ''; loadCash();
    } catch (e) { v73.bErr = msg(e); drawCash(); }
  }; });
}
// ---------- 💰 Mon cash (livreur) ----------
async function v73Load() {
  const box = $('tabMcash'); if (!box || !me) return;
  if (!v73.data) box.innerHTML = '<div class="card small">💰 Calcul…</div>';
  v73.data = await v73Calc();
  v73Draw();
}
// v104 : calcul des journées (Mon cash + pochon 💰), gardé 30 s.
let v73C = null;
async function v73Calc(maxAge) {
  if (maxAge && v73C && Date.now() - v73C.t < maxAge) return v73C.d;
  let out;
  try {
    const mid = me.mid, get = async (q) => { const a = []; (await getDocs(q)).forEach((d) => a.push(Object.assign({ id: d.id }, d.data()))); return a; };
    const [cm, de, vers, bon, sm] = await Promise.all([get(query(collection(db, 'commandes'), where('livreur', '==', mid))), get(query(collection(db, 'remises'), where('de', '==', mid))),
      get(query(collection(db, 'remises'), where('vers', '==', mid))), get(query(collection(db, 'bonus'), where('mid', '==', mid), where('statut', '==', 'ok'))), soldeMoi().catch(() => null)]);
    const dps = await get(query(collection(db, 'depenses'), where('mid', '==', mid))).catch(() => []); // v92
    const lim = soirStart().getTime() - 6 * 86400000, D = {};
    await soirLoad(cm); const liv = cm.filter((c) => c.statut === 'livree' && !c.test); // v75 : jour de la soirée
    const dayK = (k) => D[k] || (D[k] = { k, list: [], remis: [], recu: [], bon: [], dep: [] }), day = (ms) => dayK(soirOf(ms).getTime());
    liv.filter((c) => cmdDay(c) >= lim).forEach((c) => dayK(cmdDay(c)).list.push(c));
    de.filter((r) => r.statut === 'recue' && remDayOf(tsMs(r.le), liv) >= lim).forEach((r) => dayK(remDayOf(tsMs(r.le), liv)).remis.push(r));
    vers.filter((r) => r.statut === 'recue' && remDayOf(tsMs(r.le), liv) >= lim).forEach((r) => dayK(remDayOf(tsMs(r.le), liv)).recu.push(r));
    bon.filter((b) => b.statut === 'ok' && tsMs(b.le) >= lim).forEach((b) => day(tsMs(b.le)).bon.push(b));
    dps.filter((b) => ['ok', 'attente'].includes(b.statut) && tsMs(b.le) >= lim).forEach((b) => day(tsMs(b.le)).dep.push(b));
    Object.values(D).forEach((d) => {
      const r = sumUp(d.list)[0] || { n: 0, cash: 0, frais: 0, tips: 0, paie: 0, reste: 0 };
      d.n = d.list.length; d.cash = r.cash; d.paie = r.paie || 0; d.frais = r.frais || 0; d.tips = r.tips || 0;
      d.remisT = d.remis.reduce((a, x) => a + (x.montant || 0), 0); d.recuT = d.recu.reduce((a, x) => a + (x.montant || 0), 0); d.bonT = d.bon.reduce((a, x) => a + (x.montant || 0), 0);
      d.depT = d.dep.reduce((a, x) => a + v92Val(x), 0); d.reste = (r.reste || 0) - d.remisT + d.recuT - d.bonT - d.depT;
    });
    out = { days: Object.values(D).sort((a, b) => b.k - a.k), now: sm ? sm.tot : null, pret: sm ? sm.pret || null : null };
  } catch (e) { out = { err: msg(e), days: [] }; }
  v73C = { t: Date.now(), d: out };
  return out;
}
function v73Draw() {
  const box = $('tabMcash'); if (!box || !v73.data) return;
  const dt = (k) => new Date(k).toLocaleDateString('fr-CA', { weekday: 'short', day: 'numeric', month: 'short' });
  const R = (lab, v, col, key) => '<div class="v73r' + (key ? ' k' : '') + (v73.open === key && key ? ' o' : '') + '"' + (key ? ' data-v73o="' + key + '"' : '') + '><span style="color:' + (col || 'inherit') + '">' + lab + '</span><span><b style="color:' + (col || 'inherit') + ';white-space:nowrap">' + v + '</b>' + (key ? ' <span class="small">' + (v73.open === key ? '▾' : '›') + '</span>' : '') + '</span></div>';
  const d = v73.sel != null && v73.data.days.find((x) => x.k === v73.sel);
  let h = '';
  if (d) {
    h += '<button class="btn ghost sm" style="width:auto;margin-bottom:8px" data-v73back="1">‹ Retour</button><div class="card"><b style="font-size:17px">' + esc(dt(d.k)) + '</b><div style="display:flex;justify-content:space-between;margin-top:6px"><span>💵 Cash ramassé<div class="small">' + d.n + ' livraison' + (d.n > 1 ? 's' : '') + '</div></span><b style="color:#60a5fa;font-size:18px">' + money(d.cash) + '</b></div></div><div class="card" style="padding:4px 12px">';
    h += R('Ta paye (' + d.n + ' livraison' + (d.n > 1 ? 's' : '') + ')', money(d.paie));
    if (d.tips) h += R('💵 Pourboires', money(d.tips));
    h += R('🚗 Frais de livraison', money(d.frais), '#5eead4', d.frais ? 'frais' : null);
    if (v73.open === 'frais') h += '<div class="v73s">' + d.list.filter((c) => Number(c.frais)).map((c) => '<div class="v73l"><span>' + hm(tsMs(c.livreeLe)) + ' · ' + esc(c.client || '') + '</span><b>+' + money(c.frais) + '</b></div>').join('') + '</div>';
    h += R('🎁 Bonus', d.bonT ? money(d.bonT) : '—', '#fbbf24', d.bonT ? 'bonus' : null);
    if (v73.open === 'bonus') h += '<div class="v73s">' + d.bon.map((b) => '<div class="v73l"><span>' + esc(b.raison || '') + ' · ' + (b.type === 'auto' ? 'validé par ' : 'de ') + esc(b.parNom || '') + (b.raisonChg && !b.chgRefuse ? ' · « ' + esc(b.raisonChg) + ' »' : '') + '</span><b>+' + money(b.montant || 0) + '</b></div>').join('') + '</div>';
    if (d.depT) { h += R('🧾 Dépenses', v92M(d.depT), '#fca5a5', 'dep'); if (v73.open === 'dep') h += '<div class="v73s">' + d.dep.map((x) => '<div class="v73l"><span>' + hm(tsMs(x.le)) + ' · ' + esc(v92Lab(x)) + (x.statut === 'attente' ? ' ⏳' : ' ✓') + '</span><b>' + v92M(v92Val(x)) + '</b></div>').join('') + '</div>'; } // v92
    h += R('📤 Donné au dispatch', money(d.remisT), '#93c5fd', d.remisT ? 'disp' : null);
    if (v73.open === 'disp') h += '<div class="v73s">' + d.remis.sort((a, b) => tsMs(a.le) - tsMs(b.le)).map((r) => '<div class="v73l"><span>' + hm(tsMs(r.le)) + '</span><b>' + money(r.montant || 0) + '</b></div>').join('') + '</div>';
    if (d.recuT) { h += R('💜 Reçu du dispatch', '+' + money(d.recuT), '#c4b5fd', 'recu'); if (v73.open === 'recu') h += '<div class="v73s">' + d.recu.map((r) => '<div class="v73l"><span>' + hm(tsMs(r.le)) + '</span><b>+' + money(r.montant || 0) + '</b></div>').join('') + '</div>'; }
    h += '<div class="v73r" style="font-weight:800"><span>Reste</span><span style="color:' + (Math.round(d.reste) === 0 ? '#86efac' : d.reste < 0 ? '#c4b5fd' : '#fcd34d') + '">' + (Math.round(d.reste) === 0 ? '0 $ ✓' : d.reste < 0 ? '−' + money(-d.reste) + ' · on te doit' : money(d.reste)) + '</span></div></div>' +
      '<div class="small center">Touche une ligne pour voir le détail</div>';
  } else {
    const now = v73.data.now;
    if (v73.data.pret) h += '<div class="card" style="border-color:#7f1d1d">' + v107Pret(v73.data.pret) + '</div><button class="btn" data-v73give="1" style="margin-bottom:12px">💵 Donner du cash au dispatch</button>'; else
    h += '<div class="card center" style="background:linear-gradient(135deg,#0f2a1a,#0d1f15);border-color:#166534"><div class="label" style="color:#86efac">À remettre maintenant</div><div style="font-size:30px;font-weight:900;color:' + (now == null ? 'inherit' : Math.round(now) <= 0 ? '#86efac' : '#fcd34d') + '">' + (now == null ? '…' : now < 0 ? '−' + money(-now) : money(now)) + '</div>' +
      '<div class="small" style="color:#86efac">' + (now == null ? '' : Math.round(now) === 0 ? '✓ tout remis' : now < 0 ? 'le dispatch te doit ' + money(-now) : '') + '</div></div>' +
      '<button class="btn" data-v73give="1" style="margin-bottom:12px">💵 Donner du cash au dispatch</button>';
    if (v73.data.err) h += '<div class="err">' + esc(v73.data.err) + '</div>';
    const s0k = soirStart().getTime(), vis = v73.data.days.filter((x) => x.k >= s0k || Math.round(x.reste) !== 0); // v130 : un jour remis (reste 0) disparaît, sauf ce soir
    if (!vis.length) h += '<div class="card small">Rien ce soir.</div>';
    vis.forEach((x) => {
      const ln = (lab, v, col) => '<div style="display:flex;justify-content:space-between;padding:2px 0"><span style="color:' + (col || 'inherit') + '">' + lab + '</span><b style="color:' + (col || 'inherit') + ';white-space:nowrap">' + v + '</b></div>';
      h += '<div class="card" data-v73d="' + x.k + '" style="cursor:pointer' + (x.bonT ? ';border-color:#a16207' : '') + '"><div style="display:flex;justify-content:space-between;align-items:baseline"><b style="font-size:15px">' + esc(dt(x.k)) + '</b><span class="small">' + x.n + ' livraison' + (x.n > 1 ? 's' : '') + ' ›</span></div>' +
        ln('💵 Cash ramassé', money(x.cash), '#60a5fa') + ln((v73.data.pret ? '− Ta paye → ton prêt' : '− Ta paye') + (x.tips ? ' + pourboires' : ''), money(x.paie + x.tips)) + ln('− 🚗 Frais de livraison', x.frais ? money(x.frais) : '—', '#5eead4') + ln('− 🎁 Bonus', x.bonT ? money(x.bonT) : '—', '#fbbf24') + (x.depT ? ln('− 🧾 Dépenses', v92M(x.depT), '#fca5a5') : '') +
        ln('− Donné au dispatch', money(x.remisT)) + (x.recuT ? ln('+ Reçu du dispatch', money(x.recuT), '#c4b5fd') : '') + 
        '<div style="display:' + (v73.data.pret ? 'none' : 'flex') + ';justify-content:space-between;border-top:1px solid var(--line);margin-top:4px;padding-top:6px;font-weight:800"><span>Reste</span><span style="color:' + (Math.round(x.reste) === 0 ? '#86efac' : x.reste < 0 ? '#c4b5fd' : '#fcd34d') + '">' + (Math.round(x.reste) === 0 ? '0 $ ✓' : x.reste < 0 ? '−' + money(-x.reste) + ' · on te devait' : money(x.reste)) + '</span></div></div>';
    });
    h += '<div class="small center" style="margin-bottom:14px">Ce soir, et les jours pas encore remis. Touche un jour pour le détail.</div>';
  }
  box.innerHTML = h;
  box.querySelectorAll('[data-v73d]').forEach((el) => { el.onclick = () => { v73.sel = Number(el.dataset.v73d); v73.open = null; v73Draw(); window.scrollTo(0, 0); }; });
  box.querySelectorAll('[data-v73o]').forEach((el) => { el.onclick = () => { v73.open = v73.open === el.dataset.v73o ? null : el.dataset.v73o; v73Draw(); }; });
  box.querySelectorAll('[data-v73back]').forEach((el) => { el.onclick = () => { v73.sel = null; v73Draw(); }; });
  box.querySelectorAll('[data-v73give]').forEach((el) => { el.onclick = (e) => { e.stopPropagation(); const b = $('cashBtn'); if (b) b.click(); }; });
}
(function v73Style() {
  const s = document.createElement('style');
  s.textContent = '.v73r{display:flex;justify-content:space-between;align-items:center;padding:11px 2px;border-top:1px solid var(--line,#2a2f3a)}.v73r:first-child{border-top:none}.v73r.k{cursor:pointer}.v73r.o{background:#18202c;border-radius:10px;padding-left:6px;padding-right:6px}' +
    '.v73s{background:#0f131b;border:1px solid var(--line,#2a2f3a);border-radius:10px;padding:6px 10px;margin:0 0 6px}.v73l{display:flex;justify-content:space-between;padding:4px 0;font-size:13px;color:var(--muted,#8b93a1)}.v73l b{color:var(--text,#fff)}';
  document.head.appendChild(s);
})();

// =====================================================================
// v75 : soirée fermée toute seule (robot) → alerte à Wayne et MOUSSE ; ligne « cash donné » dans les historiques
// =====================================================================
const v75 = { auto: [] };
function startV75() {
  if (!me || !(isOwner() || me.role === 'complet')) return;
  stops.push(onSnapshot(query(collection(db, 'soirees'), where('finAuto', '==', true)), (qs) => {
    const a = [], lim = Date.now() - 3 * 86400000; qs.forEach((d) => { const x = d.data(); if (!hidDoc(x) && tsMs(x.finLe) > lim) a.push(Object.assign({ id: d.id }, x)); });
    v75.auto = a; v72Alerts();
  }, (e) => console.warn('v75', e)));
}
(() => {
  const s = document.createElement('style');
  s.textContent = '.v75g{margin:2px 14px 2px 40px;padding:3px 9px;border-left:2px dashed #22c55e;font-size:12px;color:#86efac;background:rgba(34,197,94,.07);border-radius:0 8px 8px 0}.v75g.in{border-left-color:#a78bfa;color:#c4b5fd;background:rgba(167,139,250,.07)}.v75g b{color:inherit}';
  document.head.appendChild(s);
})();

// =====================================================================
// v76 : test du site mongomongo.ca (interrupteur config/app.testSite) — Wayne colle un bloc #MONGO … #FIN
// =====================================================================
const siteOn = () => !!(cfg && cfg.testSite && cfg.testSite.actif === true);
const siteMids = () => (siteOn() && Array.isArray(cfg.testSite.livreursMid) ? cfg.testSite.livreursMid : []);
const SITE = { txt: '', p: null, err: '', busy: false, hit: null, sugs: [], ok: '' };
function siteCmdId(v) { return String(v || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 60); }
function parseMongo(t) {
  t = String(t || '').replace(/\r/g, '');
  const a = t.indexOf('#MONGO'), b = t.indexOf('#FIN', a + 1);
  if (a < 0 || b < 0) return { err: 'Le bloc doit commencer par #MONGO et finir par #FIN.' };
  const f = {};
  t.slice(a + 6, b).split('\n').forEach((ln) => { const m = ln.match(/^\s*([A-Za-z]+)\s*:\s*(.*)$/); if (m) f[m[1].toUpperCase()] = m[2].trim(); });
  const need = ['CMD', 'CLIENT', 'ADR', 'L', 'XL', 'TOTAL', 'PAIE'].filter((k) => !(k in f) || f[k] === '');
  if (need.length) return { err: 'Il manque : ' + need.join(', ') + '. Rien n’a été créé.' };
  const n = (x) => (/^\d+$/.test(x) ? Number(x) : NaN);
  const L = n(f.L), XL = n(f.XL), tot = Number(String(f.TOTAL).replace(/[$\s]/g, '').replace(',', '.'));
  if (isNaN(L) || isNaN(XL) || L + XL < 1 || L > 50 || XL > 50) return { err: 'L et XXL doivent être des nombres entiers (au moins 1 en tout).' };
  if (!(tot > 0) || tot > 100000 || Math.round(tot) !== tot) return { err: 'TOTAL doit être un montant entier en $.' };
  const cmd = siteCmdId(f.CMD); if (!cmd) return { err: 'CMD invalide.' };
  const pm = String(f.PAIE).trim(), up = pm.toUpperCase();
  let mode, ref = '';
  if (/^INTERAC-OK\b/.test(up)) { mode = 'int'; ref = normRef(pm.slice(10)); if (pm.slice(10).trim() && !ref) return { err: 'Le numéro après INTERAC-OK n’est pas valide (6 à 40 lettres/chiffres).' }; }
  else if (/^ETH-OK\b/.test(up)) mode = 'cry';
  else if (/^COMPTANT\b/.test(up)) mode = 'cash';
  else if (/^CARTE-OK\b/.test(up)) { mode = 'int'; ref = ''; f.CARTE = 1; } // v87 : carte (Stripe) = prépayé
  else return { err: 'PAIE doit commencer par INTERAC-OK, ETH-OK, COMPTANT ou CARTE-OK.' };
  return { cmd, cmdTxt: f.CMD.trim(), client: f.CLIENT.slice(0, 80), tel: (f.TEL || '').slice(0, 40), adr: f.ADR.slice(0, 200), L, XL, tot, mode, ref, note: (f.NOTE || '').slice(0, 300), carte: !!f.CARTE };
}
function openSite() {
  if (!(isOwner() && siteOn())) return;
  let ov = $('siteOv'); if (!ov) { ov = document.createElement('div'); ov.id = 'siteOv'; ov.className = 'v72ov'; document.body.appendChild(ov); }
  drawSite();
}
// v77 : les 8 derniers avis envoyés au site (pour voir si mongomongo.ca répond).
function siteEnvHtml() {
  if (!SITE.envSub) SITE.envSub = onSnapshot(query(collection(db, 'siteEnvois'), orderBy('le', 'desc'), limit(8)), (qs) => { SITE.env = []; qs.forEach((d) => SITE.env.push(d.data())); if ($('siteEnv')) $('siteEnv').outerHTML = siteEnvHtml(); }, () => {});
  const a = SITE.env || [];
  return '<div id="siteEnv" style="margin-top:10px"><div class="label">Avis envoyés au site</div>' + (a.length ? a.map((e) => '<div class="small" style="padding:3px 0;border-bottom:1px solid #2b3545">' + (e.ok ? '✅' : '⚠️') + ' ' + hm(tsMs(e.le)) + ' · <b>' + esc(e.cmd || '') + '</b> · ' + esc(e.statut || '') + (e.ok ? '' : ' · ' + esc(e.err || ('HTTP ' + e.code)) + ' (' + (e.essais || 1) + ' essais)') + '</div>').join('') : '<div class="small">Aucun pour l’instant.</div>') + '</div>';
}
function closeSite() { SCH.list = null; SCH.open = null; if (SITE.envSub) { SITE.envSub(); SITE.envSub = null; } const ov = $('siteOv'); if (ov) ov.remove(); Object.assign(SITE, { txt: '', p: null, err: '', busy: false, hit: null, sugs: [], ok: '' }); }
function drawSite() {
  const ov = $('siteOv'); if (!ov) return;
  if (!siteOn()) return closeSite();
  const p = SITE.p, R = (k, v) => '<div style="display:flex;justify-content:space-between;gap:10px;padding:5px 0;border-bottom:1px solid #2b3545"><span class="small">' + k + '</span><span style="text-align:right">' + v + '</span></div>';
  let h = '<div class="v72sh"><div style="display:flex;justify-content:space-between;align-items:center"><b style="font-size:18px">🌐 Commande du site</b><button class="linkbtn" id="siteX">Fermer</button></div>' +
    '<div class="small" style="margin:4px 0 8px">Colle le bloc reçu de mongomongo.ca (#MONGO … #FIN). Test : livreur Alpha seulement.</div>' +
    '<textarea id="siteTxt" rows="9" style="width:100%;box-sizing:border-box;font:13px/1.4 ui-monospace,Menlo,monospace;background:#0b1220;color:#e5e7eb;border:1px solid #374151;border-radius:10px;padding:8px">' + esc(SITE.txt) + '</textarea>' +
    '<button class="btn big" id="siteRead" style="margin-top:8px">👁 Lire le bloc</button>';
  if (SITE.err) h += '<div style="background:#3f1d1d;border:1px solid #7f1d1d;color:#fecaca;border-radius:10px;padding:9px;margin-top:8px">⛔ ' + esc(String(SITE.err).replace(/^⛔\s*/, '')) + '</div>';
  if (SITE.ok) h += '<div style="background:#14321f;border:1px solid #166534;color:#bbf7d0;border-radius:10px;padding:9px;margin-top:8px">✅ ' + SITE.ok + '</div>';
  h += siteEnvHtml() + siteChatsHtml();
  if (p) {
    const pay = p.mode === 'cash' ? '💵 Cash à encaisser : <b>' + money(p.tot) + '</b>' : '<span style="color:#86efac;font-weight:700">✓ déjà payé (' + (p.mode === 'cry' ? 'ETH' : 'EMT') + ')</span>' + (p.ref ? '<br><span class="small">réf. ' + esc(p.ref) + '</span>' : '');
    const adr = SITE.hit ? esc(SITE.hit.l1 + ', ' + SITE.hit.l2) + ' <span style="color:#86efac">✓</span>' : '<span style="color:#fbbf24">⚠️ adresse pas trouvée sur la carte — choisis ci-dessous</span>';
    h += '<div style="background:#1f2937;border-radius:12px;padding:10px;margin-top:10px">' + R('Commande site', '<b>' + esc(p.cmd) + '</b>') + R('Client', esc(p.client) + (p.tel ? ' · ' + esc(p.tel) : '')) + R('Adresse', adr) +
      R('Quantité', '<b>' + esc([p.L ? p.L + ' L' : '', p.XL ? p.XL + ' XXL' : ''].filter(Boolean).join(' + ')) + '</b>') + R('Total (prix du site)', '<b>' + money(p.tot) + '</b>') + R('Paiement', pay) + (p.note ? R('Note', esc(p.note)) : '') + R('Livreur', '🧪 ' + esc(siteMids().map((m) => nomDe(m)).join(', ') || '—') + ' seulement') + '</div>';
    if (!SITE.hit && SITE.sugs.length) h += '<div class="label" style="margin-top:8px">Choisis l’adresse</div>' + SITE.sugs.slice(0, 4).map((x, i) => '<button class="btn ghost sm" style="display:block;width:100%;margin-top:4px;text-align:left" data-ssug="' + i + '">' + esc(x.l1) + '<br><span class="small">' + esc(x.l2) + '</span></button>').join('');
    h += '<button class="btn ok big" id="siteGo" style="margin-top:10px"' + (SITE.hit && !SITE.busy ? '' : ' disabled') + '>' + (SITE.busy ? '…' : '✅ Créer la commande') + '</button>';
  }
  ov.innerHTML = h + '</div>';
  $('siteX').onclick = closeSite;
  $('siteTxt').oninput = (e) => { SITE.txt = e.target.value; };
  $('siteRead').onclick = siteRead;
  ov.querySelectorAll('[data-ssug]').forEach((el) => { el.onclick = () => { SITE.hit = SITE.sugs[+el.dataset.ssug]; drawSite(); }; });
  if ($('siteGo')) $('siteGo').onclick = siteCreate;
}
async function siteRead() {
  SITE.txt = $('siteTxt') ? $('siteTxt').value : SITE.txt;
  Object.assign(SITE, { p: null, err: '', ok: '', hit: null, sugs: [] });
  const p = parseMongo(SITE.txt);
  if (p.err) { SITE.err = p.err; return drawSite(); }
  try {
    const d = await getDoc(doc(db, 'siteCmds', p.cmd));
    if (d.exists()) { SITE.err = 'La commande ' + p.cmd + ' existe déjà (créée à ' + hm(tsMs(d.data().le)) + '). Rien n’a été créé.'; return drawSite(); }
    if (p.ref) { const used = await refCheck(p.ref); if (used) { SITE.err = used; return drawSite(); } }
  } catch (e) { SITE.err = msg(e); return drawSite(); }
  SITE.p = p; drawSite();
  const cp = (p.adr.match(/[a-z]\d[a-z]\s?\d[a-z]\d/i) || [''])[0].toUpperCase().replace(/\s/g, '');
  const q = p.adr.replace(/[a-z]\d[a-z]\s?\d[a-z]\d/i, '').replace(/,\s*$/, '').trim() || p.adr;
  try {
    const sugs = await photon(q); if (SITE.p !== p) return;
    SITE.sugs = sugs;
    SITE.hit = sugs.find((x) => cp && (x.l2 || '').toUpperCase().replace(/\s/g, '').indexOf(cp.slice(0, 3)) >= 0) || (sugs.length === 1 ? sugs[0] : null);
  } catch (e) {}
  drawSite();
}
async function siteCreate() {
  const p = SITE.p; if (!p || !SITE.hit || SITE.busy) return;
  if (!(isOwner() && siteOn())) return closeSite();
  SITE.busy = true; SITE.err = ''; drawSite();
  try {
    if ((await getDoc(doc(db, 'siteCmds', p.cmd))).exists()) throw new Error('La commande ' + p.cmd + ' existe déjà. Rien n’a été créé.');
    if (p.ref) { const used = await refCheck(p.ref); if (used) throw new Error(used); }
    const ref = doc(collection(db, 'commandes')), code = newCode(), cash = p.mode === 'cash';
    const data = { test: false, source: 'site', siteCmd: p.cmd, siteTot: p.tot, suivi: code, client: p.client || 'Client', tel: '', adresse: SITE.hit.l1 + ', ' + SITE.hit.l2, L: p.L, XL: p.XL, frais: 0, note: p.note,
      encaisser: cash ? p.tot : 0, paye: !cash, bloque: false, statut: 'attente', livreur: null, retard: 0, creeLe: serverTimestamp(), creePar: myMid(), paieMode: p.mode };
    if (!cash) Object.assign(data, { confirmePar: myMid(), confirmeNom: me.nom || OWNER, confirmeLe: serverTimestamp() }, p.mode === 'cry' ? { crypto: 'ETH' } : {}, p.carte ? { carte: true } : {}, p.ref ? { emtRef: p.ref } : {});
    if (SITE.hit.lat != null) { data.lat = SITE.hit.lat; data.lon = SITE.hit.lon; }
    const b = writeBatch(db);
    b.set(ref, data);
    b.set(doc(db, 'siteCmds', p.cmd), { cid: ref.id, suivi: code, le: serverTimestamp() });
    b.set(doc(db, 'suivi', code), { actif: true, statut: 'attente', eta: null, luid: null, prenom: prenom(data.client), source: 'site', le: serverTimestamp() });
    b.set(doc(db, 'cmdPrive', ref.id), { actif: true, total: p.tot, mode: p.mode, cash: cash ? p.tot : 0, interac: cash ? 0 : p.tot, recu: true, prixL: cfg.prixL, prixXL: cfg.prixXL, source: 'site', tel: p.tel || '', telN: normTel(p.tel), le: serverTimestamp(), ...(p.carte ? { carte: true } : {}) });
    if (p.ref) refSet(b, p.ref, Object.assign({ id: ref.id }, data));
    await b.commit();
    const cmd = p.cmd; Object.assign(SITE, { txt: '', p: null, hit: null, sugs: [], busy: false, ok: 'Commande ' + esc(cmd) + ' créée. Elle est dans En direct, à assigner à Alpha.' }); drawSite();
  } catch (e) { SITE.busy = false; SITE.err = msg(e); drawSite(); }
}

// =====================================================================
// v77 (étape 3) : commande du site qui change (assignée, en route, ±5 min, ici, livrée) → on avertit le notifier.
// C'est le notifier (serveur) qui relit la commande, décide quoi envoyer à mongomongo.ca et signe l'envoi.
// =====================================================================
const SW = { o: {}, m: {} };
const siteSig = (c) => [c.statut, c.livreur || '', c.enRouteLe ? 1 : 0, c.retard || 0].join('|');
function siteWatch(k, list) {
  if (!siteOn()) { SW[k] = {}; return; }
  const prev = SW[k], now = {};
  (list || []).forEach((c) => { if (c.source !== 'site') return; now[c.id] = siteSig(c); if (prev[c.id] !== now[c.id]) notifySite(c.id); });
  Object.keys(prev).forEach((id) => { if (!(id in now)) notifySite(id); }); // sortie de la liste = livrée (ou annulée)
  SW[k] = now;
}
// v112 : disponibilité des livreurs → mongomongo.ca. Les téléphones du dispatch (Wayne, MOUSSE, lost en dispatch) réveillent
//        le serveur chaque minute, et tout de suite (après 4 s) quand les livreurs en service, leurs files ou leur stock changent.
//        Le serveur recalcule tout lui-même et n'envoie qu'au plus une fois par 5 s.
let dispoFp = '', dispoT = null, dispoLe = 0;
function dispoPing(force) {
  if (!me || !(isOwner() || isStaff()) || !auth.currentUser) return;
  dispoLe = Date.now();
  auth.currentUser.getIdToken().then((t) => fetch(NOTIFIER, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + t }, body: JSON.stringify({ type: 'dispo', force: !!force }) })).catch(() => {});
}
function dispoWatch() {
  if (!me || !(isOwner() || isStaff())) return;
  let fp = '';
  try { fp = JSON.stringify(Object.values(soirees).filter((x) => working(x)).map((x) => [x.mid, st(x.mid).L || 0, st(x.mid).XL || 0, queueOf(x.mid).length]).sort()) + '|' + Object.values(cmds).filter((c) => c.statut === 'attente').length; } catch (e) { return; }
  if (fp === dispoFp) return;
  dispoFp = fp; clearTimeout(dispoT); dispoT = setTimeout(() => dispoPing(true), 4000);
}
setInterval(() => { if (document.visibilityState === 'visible' && Date.now() - dispoLe > 55000) dispoPing(false); }, 15000);
const siteT = {};
function notifySite(cid) {
  clearTimeout(siteT[cid]);
  siteT[cid] = setTimeout(async () => { // petit délai : l'heure d'arrivée du suivi est écrite juste après
    try { const t = await auth.currentUser.getIdToken(); fetch(NOTIFIER, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + t }, body: JSON.stringify({ type: 'site', cid }) }).catch(() => {}); } catch (e) {}
  }, 2500);
}

// =====================================================================
// v78 : « Le client veut autre chose ? » après le paiement (toutes les commandes).
// Extra = vente Gotham normale (prix de Gotham). Cash → enregistré tout de suite. EMT / crypto → extras/{id} :
// bloc au milieu de l'écran de Wayne + du dispatch en service (✅ Reçu avec n° de référence / ❌ Pas reçu) ;
// pas reçu → le livreur redemande quand le client dit « envoyé ». Accepté → la vente s'enregistre (commandes/x{id}).
// =====================================================================
const XT = { open: false, cid: null, L: 0, XL: 0, mode: 'cash', busy: false, err: '', ok: '', list: [], disp: [], refTxt: '', dErr: '', dBusy: false };
const xtTot = (L, XL) => L * cfg.prixL + XL * cfg.prixXL;
function xtLeft(c) { const mine = st(me.mid), qL = myCmds.reduce((a, x) => a + (x.L || 0), 0), qXL = myCmds.reduce((a, x) => a + (x.XL || 0), 0); return { L: Math.max(0, (mine.L || 0) - qL), XL: Math.max(0, (mine.XL || 0) - qXL) }; }
function xtHtml(c) {
  const live = XT.list.find((x) => x.cid === c.id && ['attente', 'non', 'ok'].includes(x.statut));
  const done = XT.ok && XT.cid === c.id ? '<div class="lvPay lvDone" style="margin-top:8px">✅ ' + esc(XT.ok) + '</div>' : '';
  const ask = (t) => '<div class="lvQ" style="margin-top:10px">' + t + '</div><button class="btn lvBig" data-xt="oui" style="margin-bottom:4px">➕ Oui, ajouter</button><div class="small" style="text-align:center;margin-bottom:10px">Même livraison : pas de 2e livraison</div><button class="btn lvBig ok" id="mcDone">✓ Non, livraison terminée</button>';
  const big = (bg, bd, fg, ic, t, sm) => '<div style="background:' + bg + ';border:2px solid ' + bd + ';border-radius:14px;padding:14px;text-align:center;margin-top:8px"><div style="font-size:36px;line-height:1">' + ic + '</div><div style="font-size:20px;font-weight:900;color:' + fg + '">' + t + '</div>' + (sm ? '<div style="font-size:14px;font-weight:700;color:' + fg + ';margin-top:4px">' + sm + '</div>' : '') + '</div>';
  const back = '<button class="btn lvBig lvGrey" data-xt="retour" style="margin-top:10px">↩️ Retour (changer le paiement)</button>';
  if (live) {
    const q = qtyTxt(live).replace(' · ', ' + '), m = money(live.montant || 0) + ' ' + (live.mode === 'cry' ? 'crypto' : 'EMT');
    const hd = '<div class="lvQ" style="margin-top:8px">Ajout : ' + esc(q) + ' · ' + m + '</div>';
    if (live.statut === 'attente') return done + hd + big('#3a2a0e', '#f59e0b', '#fcd34d', '⏳', 'Attends le dispatch', 'NE DONNE RIEN ENCORE') + '<div class="small" style="text-align:center;margin-top:6px">Le client envoie son ' + (live.mode === 'cry' ? 'crypto' : 'EMT') + '. Le dispatch confirme dès qu’il le reçoit.' + (live.essai > 1 ? ' · ' + live.essai + 'e demande' : '') + '</div>' + back;
    if (live.statut === 'non') return done + hd + big('#3a1517', '#dc2626', '#fca5a5', '❌', 'Pas reçu', 'Ne donne pas') + '<div class="small" style="text-align:center;margin-top:6px">Quand le client dit « envoyé » :</div><button class="btn lvBig" data-xt="redemander" style="margin-top:6px">🔁 Redemander au dispatch</button>' + back;
    return done + big('#0f2a1a', '#16a34a', '#86efac', '✅', (live.mode === 'cry' ? 'Crypto' : 'EMT') + ' reçu', 'Tu peux donner ' + esc(q));
  }
  if (XT.open && XT.cid === c.id) {
    // v121 : quantité → gros « À RAMASSER » → paiement obligatoire → cash : case « j'ai ramassé » obligatoire ; EMT / crypto : demande au dispatch.
    const left = xtLeft(c), tot = xtTot(XT.L, XT.XL), n = XT.L + XT.XL;
    const ctr = (k) => '<div class="lvCtr"><button data-xt="q|' + k + '|-1">−</button><div><span>' + XT[k] + '</span> ' + k + '</div><button data-xt="q|' + k + '|1"' + (XT[k] >= left[k] ? ' style="opacity:.3"' : '') + '>+</button></div>';
    const seg = '<div style="display:flex;gap:6px;margin:8px 0">' + [['cash', '💵 Cash'], ['int', '📲 EMT'], ['cry', '🪙 Crypto']].map((x) => '<button data-xt="m|' + x[0] + '" class="btn lvBig' + (XT.mode === x[0] ? '' : ' lvGrey') + '" style="flex:1;padding:14px 2px;font-size:16px' + (XT.mode === x[0] ? ';outline:3px solid #f4f4f5' : '') + '">' + x[1] + '</button>').join('') + '</div>';
    const ram = XT.mode === 'cash' && n ? '<label style="display:flex;align-items:center;gap:10px;padding:12px;margin:0 0 8px;border:2px solid ' + (XT.ram ? '#16a34a' : '#dc2626') + ';border-radius:12px;font-size:17px;font-weight:800;cursor:pointer"><input type="checkbox" data-xtram="1" style="width:24px;height:24px"' + (XT.ram ? ' checked' : '') + '> Oui, j’ai ramassé ' + money(tot) + '</label>' : '';
    const can = n && !XT.busy && (XT.mode === 'int' || XT.mode === 'cry' || (XT.mode === 'cash' && XT.ram));
    const lbl = XT.busy ? '…' : !n ? 'Choisis la quantité' : !XT.mode ? 'Choisis le paiement' : XT.mode === 'cash' ? (XT.ram ? '✅ Ajouter' : 'Coche « j’ai ramassé »') : '📨 Envoyer au dispatch';
    return '<div class="lvQ" style="margin-top:8px">Il ajoute :</div>' + ctr('L') + ctr('XL') +
      '<div class="small" style="text-align:center">Sur toi (sans cette commande) : ' + left.L + ' L · ' + left.XL + ' XXL</div>' +
      (n ? '<div style="background:#3a1517;border:2px solid #dc2626;border-radius:14px;padding:10px;text-align:center;margin-top:8px"><div style="font-size:13px;font-weight:800;color:#fca5a5">À RAMASSER</div><div style="font-size:40px;font-weight:900;color:#fecaca;line-height:1.1">' + money(tot) + '</div></div>' : '') +
      (n ? '<div class="small" style="text-align:center;margin-top:8px">Il paie comment ?</div>' + seg : '') + ram +
      '<div class="err" style="text-align:center">' + esc(XT.err) + '</div>' +
      '<button class="btn lvBig ' + (can ? 'ok' : 'lvGrey') + '" data-xt="go"' + (can ? '' : ' disabled') + '>' + lbl + '</button>' +
      '<button class="btn lvBig lvGrey" data-xt="fermer" style="margin-top:8px">↩️ Retour</button>';
  }
  return done + ask(XT.ok && XT.cid === c.id ? 'Le client veut encore autre chose ?' : 'Le client veut autre chose ?');
}
// Écrit la vente de l'extra (comme « Ajouter une vente »). id fixe pour un extra EMT/crypto accepté (x + id) : jamais 2 fois.
async function xtVente(o) {
  const s = mySoiree; if (!s || s.statut !== 'ouverte') throw new Error('Ta soirée doit être ouverte.');
  const tot = xtTot(o.L, o.XL), cash = o.mode === 'cash';
  const ref = o.xid ? doc(db, 'commandes', 'x' + o.xid) : doc(collection(db, 'commandes')), b = writeBatch(db);
  b.set(ref, Object.assign({ client: String(o.client || 'Client').slice(0, 60), adresse: '', L: o.L, XL: o.XL, frais: 0, encaisser: cash ? tot : 0, paieMode: o.mode, crypto: null, paye: !cash, bloque: false,
    livreur: me.mid, livreurNom: me.nom, statut: 'livree', livreeLe: serverTimestamp(), creeLe: serverTimestamp(), cashRecu: cash ? tot : 0, soiree: s.id, vente: true, venteJour: dayKey(soirStart()), nonRecu: false },
    o.xid ? { extra: o.xid } : {}, o.emtRef ? { emtRef: o.emtRef } : {}, o.emtRefs2 && o.emtRefs2.length ? { emtRefs2: o.emtRefs2 } : {}, { extraDe: o.cid, paie: 0 })); // même livraison : pas de paye en plus
  b.set(doc(db, 'stocks', me.mid), { L: increment(-o.L), XL: increment(-o.XL), cmd: ref.id }, { merge: true });
  if (o.xid) b.update(doc(db, 'extras', o.xid), { statut: 'fait', venteId: ref.id });
  await b.commit();
  notifyDispatch('🛒 ' + me.nom + ' · extra ' + (o.client || '') + ' : ' + qtyTxt(o) + ' · ' + (cash ? tot + ' $ cash' : tot + ' $ ' + (o.mode === 'cry' ? 'crypto' : 'EMT') + ' ✓'));
}
document.addEventListener('change', (e) => { if (e.target && e.target.dataset && e.target.dataset.xtram) { XT.ram = e.target.checked; renderSoiree(); } }); // v121
document.addEventListener('click', async (e) => {
  const t = e.target.closest && e.target.closest('[data-xt]'); if (!t || !me) return;
  const c = myCmds[0]; if (!c) return;
  const a = t.dataset.xt.split('|'), rr = () => renderSoiree();
  if (a[0] === 'oui') { Object.assign(XT, { open: true, cid: c.id, L: 0, XL: 0, mode: '', ram: false, err: '', busy: false }); return rr(); }
  if (a[0] === 'fermer') { XT.open = false; return rr(); }
  if (a[0] === 'q') { const left = xtLeft(c), k = a[1]; XT[k] = Math.max(0, Math.min(left[k], XT[k] + Number(a[2]))); XT.err = ''; XT.ram = false; return rr(); }
  if (a[0] === 'm') { XT.mode = a[1]; XT.err = ''; XT.ram = false; return rr(); }
  const live = XT.list.find((x) => x.cid === c.id && ['attente', 'non'].includes(x.statut));
  if (a[0] === 'annuler' && live) { try { await deleteDoc(doc(db, 'extras', live.id)); } catch (err) { alertBar(msg(err)); } return; }
  if (a[0] === 'retour' && live) { // v121 : on retire la demande et on revient à l'écran de l'ajout (même quantité) pour changer le paiement
    try { await deleteDoc(doc(db, 'extras', live.id)); Object.assign(XT, { open: true, cid: c.id, L: live.L || 0, XL: live.XL || 0, mode: '', ram: false, err: '', busy: false }); } catch (err) { alertBar(msg(err)); } return rr(); }
  if (a[0] === 'redemander' && live) { try { await v72Up(doc(db, 'extras', live.id), { statut: 'attente', essai: (live.essai || 1) + 1, le: serverTimestamp() }); notifyDispatch('🔁 ' + me.nom + ' redemande : extra ' + (live.mode === 'cry' ? 'crypto' : 'EMT') + ' ' + money(live.montant || 0) + ' (' + live.client + ')'); } catch (err) { alertBar(msg(err)); } return; }
  if (a[0] !== 'go' || XT.busy) return;
  if (!XT.mode || (XT.mode === 'cash' && !XT.ram)) return; // v121 : paiement choisi + « j'ai ramassé » obligatoires
  const L = XT.L, XL = XT.XL, left = xtLeft(c);
  if (!(L + XL > 0)) { XT.err = 'Mets au moins 1 L ou 1 XXL.'; return rr(); }
  if (L > left.L || XL > left.XL) { XT.err = 'Pas assez de stock sur toi.'; return rr(); }
  XT.busy = true; rr();
  try {
    if (XT.mode === 'cash') { await xtVente({ L, XL, mode: 'cash', client: c.client, cid: c.id }); Object.assign(XT, { open: false, ok: 'Extra enregistré : ' + qtyTxt({ L, XL }) + ' · ' + money(xtTot(L, XL)) + ' cash' }); }
    else {
      await setDoc(doc(collection(db, 'extras')), { mid: me.mid, nom: me.nom || me.mid, cid: c.id, client: String(c.client || 'Client').slice(0, 60), L, XL, mode: XT.mode, montant: xtTot(L, XL), statut: 'attente', essai: 1, le: serverTimestamp() });
      notifyDispatch('🟡 ' + me.nom + ' : extra ' + (XT.mode === 'cry' ? 'crypto' : 'EMT') + ' ' + money(xtTot(L, XL)) + ' (' + c.client + ') — reçu ?');
      XT.open = false;
    }
  } catch (err) { XT.err = msg(err); }
  XT.busy = false; rr();
});
// Le livreur : suit ses extras ; accepté → enregistre la vente tout de suite.
const XT_DONE = {};
function xtMine(a) {
  XT.list = a;
  a.filter((x) => x.statut === 'ok' && !XT_DONE[x.id]).forEach((x) => {
    XT_DONE[x.id] = 1;
    xtVente({ L: x.L || 0, XL: x.XL || 0, mode: x.mode, client: x.client, xid: x.id, emtRef: x.emtRef || '', cid: x.cid })
      .then(() => { Object.assign(XT, { cid: x.cid, ok: 'Extra ' + qtyTxt(x) + ' · ' + money(x.montant || 0) + ' ' + (x.mode === 'cry' ? 'crypto' : 'EMT') + ' reçu — tu peux le donner' }); renderSoiree(); })
      .catch((err) => { delete XT_DONE[x.id]; alertBar(msg(err)); });
  });
  renderSoiree();
}
// Wayne + dispatch en service : bloc au milieu de l'écran.
function xtDraw() {
  let ov = $('xtOv'); const x = XT.disp[0];
  if (!x) { if (ov) ov.remove(); return; }
  if (!ov) { ov = document.createElement('div'); ov.id = 'xtOv'; ov.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.65);display:flex;align-items:center;justify-content:center;padding:16px;z-index:8100'; document.body.appendChild(ov); }
  if (ov.dataset.k !== x.id + '|' + x.essai) { XT.refTxt = ''; XT.dErr = ''; }
  ov.dataset.k = x.id + '|' + x.essai;
  const emt = x.mode !== 'cry';
  ov.innerHTML = '<div style="background:#1f2937;border:2px solid #f59e0b;border-radius:18px;padding:18px;width:100%;max-width:420px;text-align:center"><div style="font-size:34px">' + (emt ? '🟡' : '🟣') + '</div>' +
    '<div style="font-size:19px;font-weight:800;margin:4px 0">' + esc(x.nom || nomDe(x.mid)) + ' · extra ' + (emt ? 'EMT' : 'crypto') + ' ' + money(x.montant || 0) + '</div>' +
    '<div class="small" style="font-size:14px">' + esc(x.client || '') + ' · ' + esc(qtyTxt(x)) + (x.essai > 1 ? ' · <b>' + x.essai + 'e demande</b>' : '') + '</div>' +
    (emt ? refInput('xtRef', XT.refTxt) : '') + '<div class="err">' + esc(XT.dErr) + '</div>' +
    '<button class="btn ok big" id="xtOk" style="margin-top:8px"' + (XT.dBusy ? ' disabled' : '') + '>✅ Reçu</button><button class="btn red" id="xtNo" style="margin-top:8px"' + (XT.dBusy ? ' disabled' : '') + '>❌ Pas reçu</button>' +
    (XT.disp.length > 1 ? '<div class="small" style="margin-top:8px">+ ' + (XT.disp.length - 1) + ' autre(s)</div>' : '') + '</div>';
  if ($('xtRef')) $('xtRef').oninput = (e) => { XT.refTxt = e.target.value; };
  const rep = async (ok) => {
    XT.dErr = ''; XT.dBusy = true; xtDraw();
    try {
      const up = { statut: ok ? 'ok' : 'non', repPar: myMid(), repNom: me.nom || OWNER, repLe: serverTimestamp() }, b = writeBatch(db);
      if (ok && emt) {
        const R = normRef($('xtRef') ? $('xtRef').value : XT.refTxt); const bad = await refCheck(R); if (bad) throw new Error(bad);
        const rx = await rxPrep('xtRef', R); if (rx.bad) throw new Error(rx.bad); // v127
        up.emtRef = R; if (rx.list.length) up.emtRefs2 = rx.list; const xc = { id: 'x' + x.id, client: x.client, livreur: x.mid, livreurNom: x.nom }; refSet(b, R, xc); rxSet(b, rx.list, xc); delete RX.xtRef;
      }
      b.update(doc(db, 'extras', x.id), up); await b.commit();
    } catch (e) { XT.dErr = /permission/i.test(String(e && e.message)) ? 'Quelqu’un a déjà répondu.' : String(e && e.message || e).replace(/^⛔\s*/, ''); }
    XT.dBusy = false; xtDraw();
  };
  $('xtOk').onclick = () => rep(true); $('xtNo').onclick = () => rep(false);
}
function startV78() {
  if (!me) return;
  if (isOwner() || isStaff()) stops.push(onSnapshot(query(collection(db, 'extras'), where('statut', '==', 'attente')), (qs) => {
    const a = []; qs.forEach((d) => { const x = Object.assign({ id: d.id }, d.data()); if (!hidDoc(x)) a.push(x); });
    a.sort((p, q) => tsMs(p.le) - tsMs(q.le)); XT.disp = (isOwner() || isStaff()) ? a : []; xtDraw();
  }, (e) => console.warn('v78', e)));
  if (!isOwner()) stops.push(onSnapshot(query(collection(db, 'extras'), where('mid', '==', me.mid)), (qs) => {
    const a = []; qs.forEach((d) => a.push(Object.assign({ id: d.id }, d.data()))); xtMine(a);
  }, (e) => console.warn('v78m', e)));
}

// v79 : pendant un extra, on n'affiche plus « Tu peux donner … » de la commande d'avant (ça portait à confusion).
function xtBusy(c) { return !!((XT.open && XT.cid === c.id) || (XT.ok && XT.cid === c.id) || XT.list.some((x) => x.cid === c.id && ['attente', 'non', 'ok'].includes(x.statut))); }

// =====================================================================
// v80 (étape 4) : commandes du site — chat client ↔ livreur (photos nettes), « 📦 Laissé à la porte » (photo obligatoire, déjà payé),
// suivi fermé à la livraison (règles), chats gardés 7 jours (photo de porte 30 jours) pour Wayne seulement.
// =====================================================================
const SC = { open: false, seen: {}, busy: false, err: '' };
function siteChatBlock(c, dp) {
  if (!c.suivi || c.type || (c.source === 'site' && !siteOn())) return ''; // v113 : chat aussi pour les commandes de Gotham
  const nCl = chatFor === c.suivi ? chatMsgs.filter((m) => m.de === 'client').length : 0, unread = SC.open ? 0 : Math.max(0, nCl - (SC.seen[c.id] || 0));
  let h = '<button class="btn lvBig lvGrey" data-sc="tog" style="margin-top:8px">💬 Client' + (unread ? ' <span style="background:#ef4444;color:#fff;border-radius:999px;padding:0 7px;font-size:13px">' + unread + '</span>' : '') + (SC.open ? ' ▴' : '') + '</button>';
  h += apBtn(c); // v125
  if (SC.open) h += chatHtml(c);
  if (c.source === 'site' && c.statut === 'ici' && !dp && !c.bloque && dueOf(c) === 0) h += '<label class="btn lvBig" style="margin-top:8px;display:block;text-align:center;background:#2563eb;color:#fff">' + (SC.busy ? '…' : '📦 Laissé à la porte (client absent)') + '<input type="file" id="scPorte" accept="image/*" capture="environment" class="hide"></label><div class="small" style="text-align:center">Photo obligatoire · seulement quand c’est déjà payé</div>' + (SC.err ? '<div class="err" style="text-align:center">' + esc(SC.err) + '</div>' : '');
  return h;
}
function siteChatBind(c, s) {
  if (!c.suivi || c.type) return;
  document.querySelectorAll('#soiree [data-ap]').forEach((b) => { b.onclick = () => apGo(c); }); // v125
  document.querySelectorAll('#soiree [data-sc]').forEach((b) => { b.onclick = () => { SC.open = !SC.open; SC.vu0 = SC.open ? (SC.seen[c.id] || 0) : null; SC.atBot = true; SC.lastN = 0; if (chatFor === c.suivi) SC.seen[c.id] = chatMsgs.filter((m) => m.de === 'client').length; renderSoiree(); }; });
  if (SC.open) {
    bindChat(); vocBind(() => { try { renderSoiree(); } catch (e) {} });
    const ti = $('chatTxt'); if (ti) { ti.value = SC.draft || ''; ti.oninput = (e) => { SC.draft = e.target.value; }; }
    if ($('chatSend')) { const f0 = $('chatSend').onclick; $('chatSend').onclick = () => { if (PHONE_RE.test(($('chatTxt') || {}).value || '')) { if ($('chatErr')) $('chatErr').textContent = '⛔ Pas de numéro de téléphone dans le chat.'; return; } SC.draft = ''; if ($('chatErr')) $('chatErr').textContent = ''; f0(); }; }
    SC.seen[c.id] = chatMsgs.filter((m) => m.de === 'client').length;
  }
  if ($('scPorte')) $('scPorte').onchange = async (e) => {
    const f = e.target.files[0]; e.target.value = ''; if (!f || SC.busy) return;
    SC.busy = true; SC.err = ''; renderSoiree();
    try {
      const img = await shrinkImg(f, true), b = writeBatch(db);
      b.set(doc(collection(db, 'suivi', c.suivi, 'msgs')), { de: 'livreur', txt: '📦 Ta commande est devant ta porte', img, porte: true, le: serverTimestamp() });
      b.update(doc(db, 'suivi', c.suivi), { statut: 'laisse', actif: false, laisseLe: serverTimestamp(), fermeLe: serverTimestamp() });
      b.update(doc(db, 'commandes', c.id), { statut: 'livree', livreeLe: serverTimestamp(), cashRecu: 0, soiree: s.id, ...(paies[me.mid] != null && !c.test ? { paie: paies[me.mid] } : {}) });
      if (!c.test) {
        b.set(doc(db, 'stocks', me.mid), Object.assign({ L: increment(-(c.L || 0)), XL: increment(-(c.XL || 0)), cmd: c.id }, dkInc(c, -1)), { merge: true });
        b.update(doc(db, 'soirees', s.id), Object.assign({ livrees: increment(1) }, c.lat != null ? { dernier: { lat: c.lat, lon: c.lon, adresse: c.adresse || '', le: Date.now() } } : {}));
      }
      const nx = myCmds[1]; if (nx) b.update(doc(db, 'commandes', nx.id), { depart: Date.now() - (MARGE1 - MARGE) * 60000 });
      await b.commit();
      try { localStorage.removeItem(LV_KEY); } catch (x) {}
      notifyDispatch('📦 ' + me.nom + ' a laissé la commande de ' + c.client + ' à la porte (photo envoyée)');
      SC.open = false;
    } catch (x) { SC.err = msg(x); }
    SC.busy = false; renderSoiree();
  };
}
// Wayne : « Chats du site » (7 jours) dans le panel 🌐.
const SCH = { list: null, open: null, msgs: [], busy: false };
async function siteChatsLoad() {
  SCH.busy = true;
  try {
    const qs = await getDocs(query(collection(db, 'commandes'), where('source', '==', 'site')));
    const ds = []; qs.forEach((d) => ds.push(d));
    const a = []; for (const d of ds) { const c = d.data(); if (c.statut !== 'livree' || Date.now() - tsMs(c.livreeLe) > 30 * 86400000) continue;
      let su = null; try { const x = await getDoc(doc(db, 'suivi', c.suivi)); su = x.exists() ? x.data() : null; } catch (e) {}
      a.push(Object.assign({ id: d.id, su }, c)); }
    a.sort((x, y) => tsMs(y.livreeLe) - tsMs(x.livreeLe)); SCH.list = a;
  } catch (e) { SCH.list = []; }
  SCH.busy = false; if ($('siteOv')) drawSite();
}
function siteChatsHtml() {
  if (SCH.list == null) { if (!SCH.busy) siteChatsLoad(); return '<div class="label" style="margin-top:12px">Chats du site</div><div class="small">Chargement…</div>'; }
  const d7 = (t) => new Date(t + 7 * 86400000).toLocaleDateString('fr-CA', { day: 'numeric', month: 'short' });
  let h = '<div class="label" style="margin-top:12px">Chats du site (7 jours · photo de porte 30 jours)</div><div class="small">Visibles seulement par toi.</div>';
  if (!SCH.list.length) return h + '<div class="small">Aucune commande du site livrée.</div>';
  SCH.list.forEach((c) => {
    const t = tsMs(c.livreeLe), su = c.su || {};
    h += '<div style="padding:7px 0;border-bottom:1px solid #2b3545"><b>' + esc(c.siteCmd || '') + '</b> · ' + esc(c.client || '') + ' · livrée ' + hm(t) + (c.su && c.su.laisseLe ? ' · 📦 à la porte' : '') +
      '<br><span class="small">' + (su.photoVue ? 'photo vue par le client à ' + hm(tsMs(su.photoVue)) + ' · ' : c.su && c.su.laisseLe ? 'photo pas encore vue · ' : '') + 'messages effacés le ' + d7(t) + '</span> <button class="btn ghost sm" data-sch="' + c.id + '" style="width:auto;float:right">💬 Voir</button></div>';
    if (SCH.open === c.id) h += '<div style="background:#1f2937;border-radius:10px;padding:8px;margin:6px 0">' + (SCH.msgs.length ? SCH.msgs.map((m) => '<div style="margin:4px 0;' + (m.de === 'client' ? '' : 'text-align:right') + '"><span style="display:inline-block;background:' + (m.de === 'client' ? '#374151' : '#1d4ed8') + ';border-radius:10px;padding:5px 9px;max-width:85%;text-align:left">' + esc(m.txt || '') + (m.img ? '<img src="' + esc(m.img) + '" style="display:block;max-width:100%;border-radius:8px;margin-top:4px">' : '') + '</span><div class="small">' + (m.de === 'client' ? 'Client' : 'Livreur') + ' · ' + hm(tsMs(m.le)) + '</div></div>').join('') : '<div class="small">Aucun message.</div>') + '</div>';
  });
  return h;
}
document.addEventListener('click', async (e) => {
  const t = e.target.closest && e.target.closest('[data-sch]'); if (!t) return;
  const id = t.dataset.sch, c = (SCH.list || []).find((x) => x.id === id); if (!c) return;
  if (SCH.open === id) { SCH.open = null; return drawSite(); }
  SCH.open = id; SCH.msgs = [];
  try { const qs = await getDocs(query(collection(db, 'suivi', c.suivi, 'msgs'), orderBy('le', 'asc'))); qs.forEach((d) => SCH.msgs.push(d.data())); } catch (x) {}
  drawSite();
});

// =====================================================================
// v82 : 🎁 bonus automatiques de Lost (il a recruté FMJ). Le robot les calcule chaque soir :
//   +50 $ si FMJ fait 5 livraisons ou plus · +100 $ si la soirée Dispatch de Lost est ouverte · +75 $ si les deux le même soir.
//   1) « à valider » par Wayne ou MOUSSE (✅ / ✏️ changer / ❌ annuler, raison obligatoire) → 2) Lost approuve.
//   S'il refuse un changement, le montant d'avant reste et celui qui a validé reçoit une alerte jusqu'à OK.
//   Gardé du cash comme la paye (recette), jamais de la paye de FMJ. FMJ ne voit rien.
//   Maquette approuvée 22 nov. : « b2.png ».
// =====================================================================
const v82 = { av: [], chg: [], ed: null, err: '', busy: false };
const v82Jour = (k) => { try { return new Date(k + 'T12:00:00').toLocaleDateString('fr-CA', { weekday: 'long', day: 'numeric', month: 'short' }); } catch (e) { return k; } };
const v82Val = () => isOwner() || (me && me.role === 'complet');
function startV82() {
  if (!me) return;
  const L = (q, set) => stops.push(onSnapshot(q, (qs) => { const a = []; qs.forEach((d) => a.push(Object.assign({ id: d.id }, d.data()))); set(a); }, (e) => console.warn('v82', e)));
  if (v82Val()) {
    L(query(collection(db, 'bonus'), where('statut', '==', 'avalider')), (a) => { v82.av = a; if ($('cashTab')) drawCash(); });
    L(query(collection(db, 'bonus'), where('par', '==', myMid()), where('chgRefuse', '==', true)), (a) => { v82.chg = a; v72Alerts(); });
  }
}
function v82Groups(list) {
  const G = {}; list.forEach((b) => { (G[b.soir || '?'] = G[b.soir || '?'] || []).push(b); });
  return Object.keys(G).sort().map((k) => ({ k, list: G[k].sort((a, b) => (a.ordre || 0) - (b.ordre || 0)) }));
}
// ---------- ① Wayne / MOUSSE : à valider (en haut de 💵 Cash) ----------
function v82Html() {
  if (!v82Val() || !v82.av.length) return '';
  let h = '';
  v82Groups(v82.av).forEach((g) => {
    const tot = g.list.reduce((a, b) => a + (b.montant || 0), 0), nom = (g.list[0] && g.list[0].nom) || 'Lost';
    h += '<div class="card" style="border-color:#a16207;background:#1c1606"><b style="color:#fbbf24;font-size:16px">🎁 Bonus de ' + esc(nom) + ' · ' + esc(v82Jour(g.k)) + '</b><div class="small" style="margin:2px 0 6px">Calculé tout seul. À valider avant que ' + esc(nom) + ' le voie.</div>';
    g.list.forEach((b) => {
      h += '<div style="border-top:1px solid #3a2f12;padding:8px 0"><div style="display:flex;justify-content:space-between;gap:8px"><span>' + esc(b.raison || '') + (b.nFmj ? '<div class="small">(FMJ en a fait ' + b.nFmj + ')</div>' : '') + '</span><b style="color:#86efac;white-space:nowrap">+' + money(b.montant || 0) + '</b></div>';
      const e = v82.ed && v82.ed.id === b.id ? v82.ed : null;
      if (e) {
        h += '<div style="margin-top:6px">' + (e.mode === 'chg' ? '<div class="small">Nouveau montant</div><input id="v82M" type="number" inputmode="numeric" value="' + esc(e.m) + '">' : '<div class="small" style="color:#fca5a5">Annuler ce bonus (0 $)</div>') +
          '<div class="small" style="margin-top:6px">Raison (obligatoire)</div><input id="v82W" maxlength="120" placeholder="Ex. en retard avec le téléphone du dispatch" value="' + esc(e.why) + '">' +
          '<div class="err">' + esc(v82.err) + '</div><div class="two"><button class="btn ghost sm" data-v82x="1">Retour</button><button class="btn ok sm" data-v82s="' + esc(b.id) + '">Valider et envoyer à ' + esc(nom) + '</button></div></div>';
      } else {
        h += '<div style="text-align:right;margin-top:6px"><button class="btn sm" style="width:auto;margin-left:4px" data-v82ok="' + esc(b.id) + '">✅</button><button class="btn sm" style="width:auto;margin-left:4px" data-v82e="' + esc(b.id) + '|chg">✏️</button><button class="btn sm" style="width:auto;margin-left:4px" data-v82e="' + esc(b.id) + '|non">❌</button></div>';
      }
      h += '</div>';
    });
    if (!v82.ed) h += '<button class="btn ok" style="margin-top:6px" data-v82all="' + esc(g.k) + '">✅ Tout valider (' + money(tot) + ')</button>';
    h += '<div class="small" style="margin-top:6px">FMJ ne voit jamais ces bonus.</div></div>';
  });
  return h;
}
async function v82Send(list, extra) {
  const b = writeBatch(db), par = myMid(), parNom = String(me.nom || OWNER).slice(0, 60);
  list.forEach((x) => b.update(doc(db, 'bonus', x.id), Object.assign({ statut: 'attente', par, parNom, valideLe: serverTimestamp() }, extra ? extra(x) : {})));
  await b.commit();
  const mid = list[0] && list[0].mid; if (mid) notifyMsg(mid, '🎁 Tes bonus sont prêts. Ouvre l’app pour les approuver.');
}
function v82Bind(box) {
  if (!v82Val()) return;
  const go = async (el, fn) => { if (v82.busy) return; v82.busy = true; el.disabled = true; try { await fn(); v82.ed = null; v82.err = ''; } catch (e) { v82.err = msg(e); } v82.busy = false; drawCash(); };
  box.querySelectorAll('[data-v82ok]').forEach((el) => { el.onclick = () => { const b = v82.av.find((x) => x.id === el.dataset.v82ok); if (b) go(el, () => v82Send([b])); }; });
  box.querySelectorAll('[data-v82all]').forEach((el) => { el.onclick = () => { const l = v82.av.filter((x) => x.soir === el.dataset.v82all); if (l.length) go(el, () => v82Send(l)); }; });
  box.querySelectorAll('[data-v82e]').forEach((el) => { el.onclick = () => { const [id, mode] = el.dataset.v82e.split('|'), b = v82.av.find((x) => x.id === id); if (!b) return; v82.ed = { id, mode, m: String(b.montant || 0), why: '' }; v82.err = ''; drawCash(); }; });
  box.querySelectorAll('[data-v82x]').forEach((el) => { el.onclick = () => { v82.ed = null; v82.err = ''; drawCash(); }; });
  if ($('v82M')) $('v82M').oninput = (e) => { v82.ed.m = e.target.value; };
  if ($('v82W')) $('v82W').oninput = (e) => { v82.ed.why = e.target.value; };
  box.querySelectorAll('[data-v82s]').forEach((el) => { el.onclick = () => {
    const e = v82.ed, b = e && v82.av.find((x) => x.id === e.id); if (!b) return;
    const m = e.mode === 'non' ? 0 : Math.round(Number(e.m)), why = String(e.why || '').trim();
    if (e.mode === 'chg' && !(m >= 0 && m <= 1000 && String(e.m).trim() !== '')) { v82.err = 'Montant entre 0 et 1 000 $.'; return drawCash(); }
    if (!why) { v82.err = 'Écris la raison.'; return drawCash(); }
    if (m === (b.montant || 0)) return go(el, () => v82Send([b]));
    go(el, () => v82Send([b], () => ({ orig: b.montant || 0, montant: m, raisonChg: why.slice(0, 120) })));
  }; });
}
// ---------- ③ Lost approuve · ④ alerte si refus (fenêtre au milieu de l'écran, avec les alertes v72) ----------
function v82Alerts(q) {
  if (!me) return;
  if (!v82Val()) {
    const att = (v73.att || []).filter((b) => b.type === 'auto');
    v82Groups(att).forEach((g) => {
      const tot = g.list.reduce((a, b) => a + (b.montant || 0), 0), chg = g.list.filter((b) => b.orig != null);
      const lines = g.list.map((b) => esc(b.raison || '') + ' : ' + (b.orig != null ? '<s>' + money(b.orig) + '</s> → ' : '') + '<b>' + money(b.montant || 0) + '</b>' +
        (b.orig != null ? '<br><span class="small">« ' + esc(b.raisonChg || '') + ' » — ' + esc(b.parNom || '') + '</span>' : '')).join('<br>');
      const ok = async () => { const w = writeBatch(db); g.list.forEach((b) => w.update(doc(db, 'bonus', b.id), { statut: 'ok', repLe: serverTimestamp() })); await w.commit(); };
      const non = async () => { const w = writeBatch(db); g.list.forEach((b) => w.update(doc(db, 'bonus', b.id), b.orig != null ? { statut: 'ok', montant: b.orig, chgRefuse: true, repLe: serverTimestamp() } : { statut: 'ok', repLe: serverTimestamp() })); await w.commit();
        [...new Set(chg.map((b) => b.par))].forEach((p) => notifyMsg(p, '❌ ' + (me.nom || 'Lost') + ' a refusé le changement de son bonus. Le montant d’avant reste.')); };
      const b = [['✅ J’approuve', 'bg', null]]; if (chg.length) b.push(['❌ Je refuse', 'bgh', null]);
      q.push({ ic: '🎁', cls: 'al', t: 'Tes bonus de ' + esc(v82Jour(g.k)), x: '<div style="text-align:left">' + lines + '<br><b>Total ' + money(tot) + '</b> gardé de ton cash</div>' + (chg.length ? '<div class="small" style="margin-top:6px">Si tu refuses, le montant d’avant reste.</div>' : ''),
        b: b.map((x, i) => [x[0], x[1], async () => { try { await (i === 0 ? ok() : non()); } catch (e) { alertBar(msg(e)); } }]), done: async () => {} });
    });
  } else {
    (v82.chg || []).filter((b) => !b.vuPar).forEach((b) => q.push({ ic: '❌', cls: 'no', t: esc(b.nom || 'Lost') + ' a refusé le changement', x: esc(b.raison || '') + ' (' + esc(v82Jour(b.soir)) + ') : le bonus reste <b>' + money(b.montant || 0) + '</b>.<br><span class="small">« ' + esc(b.raisonChg || '') + ' »</span>',
      b: [['OK', 'bg', null]], done: () => v72Up(doc(db, 'bonus', b.id), { vuPar: true }) }));
  }
}

// =====================================================================
// v86 : 🟣 crypto — c'est MOUSSE qui la reçoit (toute crypto confirmée, peu importe le livreur ou qui confirme).
// MOUSSE : « Crypto reçue, pas encore envoyée à Wayne : X $ » + d'où elle vient + « J'ai envoyé de la crypto à Wayne » (montant $).
// Wayne : ✅ Reçu / ✏️ Montant différent / ❌ Pas reçu ; tout s'accumule (reçu, remis, encore chez lui, jour par jour).
// En dollars (prix des commandes). Collection cryptoEnvois {de, deNom, montant, statut attente/recue/non, montantDit, le, repLe}.
// Départ du compte : config/app.cryptoDepuis (ms) sinon CASH_START. Maquettes approuvées 22 nov. : cr6.png, cr7.png.
// =====================================================================
const v86 = { rec: [], env: [], open: false, day: null, m: '', err: '', busy: false, diff: null, ok: false };
const v86On = () => isOwner() || (me && me.role === 'complet');
const v86Who = () => Object.keys(team).find((id) => team[id].actif !== false && team[id].role === 'complet') || 'mousse';
const v86Dep = () => Number(cfg.cryptoDepuis) || CASH_START.getTime();
const v86Mt = (e) => (e.montantDit != null ? Number(e.montantDit) : Number(e.montant)) || 0;
function startV86() {
  if (!me || !v86On()) return;
  stops.push(onSnapshot(collection(db, 'cryptoEnvois'), (qs) => { const a = []; qs.forEach((d) => a.push(Object.assign({ id: d.id }, d.data()))); v86.env = a.sort((x, y) => tsMs(x.le) - tsMs(y.le)); if ($('cashTab')) drawCash(); }, (e) => console.warn('v86', e)));
}
async function v86Load(cm) {
  if (!v86On()) return;
  try {
    const t0 = v86Dep(), liv = (cm || []).filter((c) => c.statut === 'livree' && !c.test && !c.annuleTest && !c.dette && !c.nonRecu && tsMs(c.livreeLe) >= t0);
    const pv = {}; const qs = await getDocs(query(collection(db, 'cmdPrive'), where('mode', 'in', ['cry', 'mixc', 'mix3'])));
    qs.forEach((d) => { pv[d.id] = d.data(); });
    const save = hs.prv, rec = [];
    liv.forEach((c) => { if (!pv[c.id] && !['cry', 'mixc'].includes(c.paieMode)) return; hs.prv = { [c.id]: pv[c.id] || {} }; const q = payOf(c); if (q.cry > 0) rec.push({ id: c.id, t: tsMs(c.livreeLe), d: cmdDay(c), m: q.cry, client: c.client, liv: c.livreurNom || nomDe(c.livreur), coin: q.coin }); });
    (dt.paid || []).forEach((x) => { if (x.regleMode === 'cry' && tsMs(x.regleLe) >= t0) rec.push({ id: 'd' + x.id, t: tsMs(x.regleLe), d: soirOf(tsMs(x.regleLe)).getTime(), m: x.montant || 0, client: (x.client || '') + ' (dette)', liv: x.livreurNom || nomDe(x.livreur), coin: '' }); }); // v102
    hs.prv = save; v86.rec = rec.sort((a, b) => a.t - b.t);
  } catch (e) { console.warn('v86', e); }
  if ($('cashTab')) drawCash();
}
function v86Sum() {
  const recu = v86.rec.reduce((a, r) => a + r.m, 0), env = v86.env.filter((e) => tsMs(e.le) >= v86Dep() || e.statut === 'attente');
  const remis = env.filter((e) => e.statut === 'recue').reduce((a, e) => a + v86Mt(e), 0), att = env.filter((e) => e.statut === 'attente').reduce((a, e) => a + (Number(e.montant) || 0), 0);
  return { recu, remis, att, chez: recu - remis, aEnv: recu - remis - att, env };
}
const v86D = (ms) => new Date(ms).toLocaleDateString('fr-CA', { weekday: 'short', day: 'numeric' });
function v86Html() {
  if (!v86On()) return '';
  const S = v86Sum(), P = '#a78bfa', box = 'border-color:#6d28d9;background:#1a1033';
  let h = '';
  if (me.role === 'complet') {
    h += '<div class="card" style="' + box + ';text-align:center"><div class="small">🟣 Crypto reçue, pas encore envoyée à Wayne</div><div style="font-size:34px;font-weight:800;color:' + P + '">' + money(S.aEnv) + '</div>' +
      '<button class="linkbtn" data-v86="open">' + (v86.open ? 'Cacher ▴' : 'D’où elle vient ▾') + '</button></div>';
    if (v86.open) h += '<div class="card"><b>D’où elle vient</b>' + (v86.rec.slice(-30).reverse().map((r) => '<div style="display:flex;justify-content:space-between;padding:8px 0;border-top:1px solid var(--line)"><span>' + esc(r.client || '') + ' · ' + esc(r.liv || '') + ' <span class="small">' + v86D(r.t) + ' ' + hm(r.t) + '</span></span><b style="color:' + P + '">' + money(r.m) + '</b></div>').join('') || '<div class="small">Rien encore.</div>') + '</div>';
    S.env.filter((e) => e.statut !== 'recue' || Date.now() - tsMs(e.repLe) < 86400000).slice(-3).forEach((e) => {
      h += '<div class="card small" style="' + (e.statut === 'non' ? 'border-color:#7f1d1d' : '') + '">' + (e.statut === 'attente' ? '⏳ ' + money(e.montant) + ' envoyé ' + v86D(tsMs(e.le)) + ' ' + hm(tsMs(e.le)) + ' · attend que Wayne confirme'
        : e.statut === 'non' ? '❌ Wayne dit qu’il n’a pas reçu les ' + money(e.montant) + ' (' + v86D(tsMs(e.le)) + ')' : '✅ Wayne a reçu ' + money(v86Mt(e)) + (e.montantDit != null && Number(e.montantDit) !== Number(e.montant) ? ' (tu avais écrit ' + money(e.montant) + ')' : '')) + '</div>';
    });
    if (S.aEnv > 0 || v86.m) h += '<div class="card"><b>🟣 J’ai envoyé de la crypto à Wayne</b><div class="small" style="margin-top:8px">Montant ($)</div><input id="v86M" type="number" inputmode="numeric" placeholder="' + Math.max(0, S.aEnv) + '" value="' + esc(v86.m) + '">' +
      '<div class="err">' + esc(v86.err) + '</div><button class="btn ok" id="v86Go"' + (v86.busy ? ' disabled' : '') + '>' + (v86.busy ? '…' : 'Envoyé') + '</button></div>';
    return h;
  }
  // Wayne
  S.env.filter((e) => e.statut === 'attente').forEach((e) => {
    const d = v86.diff && v86.diff.id === e.id;
    h += '<div class="card" style="border:2px solid #6d28d9;background:#1a1033;text-align:center"><b style="font-size:16px">🟣 ' + esc(e.deNom || 'MOUSSE') + ' t’a envoyé ' + money(e.montant) + ' en crypto</b><div class="small">' + v86D(tsMs(e.le)) + ' ' + hm(tsMs(e.le)) + '</div>' +
      (d ? '<div class="small" style="margin-top:8px">Montant reçu ($)</div><input id="v86D" type="number" inputmode="numeric" value="' + esc(v86.diff.m) + '"><div class="err">' + esc(v86.err) + '</div><div class="two"><button class="btn ghost sm" data-v86="dx">Retour</button><button class="btn ok sm" data-v86ok2="' + e.id + '">Confirmer</button></div>'
        : '<button class="btn ok" style="margin-top:8px" data-v86ok="' + e.id + '">✅ Reçu</button><div class="two" style="margin-top:6px"><button class="btn ghost sm" data-v86df="' + e.id + '">✏️ Montant différent</button><button class="btn ghost sm" data-v86no="' + e.id + '">❌ Pas reçu</button></div>') + '</div>';
  });
  // v104 : juste le montant encore chez lui ; détail caché (d'où il vient + dernier envoi)
  h += '<div class="card"><div style="display:flex;justify-content:space-between;align-items:center;cursor:pointer" data-v86="open"><div><b>🟣 Crypto chez ' + esc(nomDe(v86Who())) + '</b><div class="small">pas encore envoyée à toi</div></div><b style="font-size:28px;color:' + P + '">' + money(S.chez) + ' ' + (v86.open ? '▴' : '›') + '</b></div>';
  if (v86.open) {
    const list = []; let acc = 0;
    v86.rec.slice().sort((x, y) => y.t - x.t).forEach((r) => { if (acc < S.chez) { list.push(r); acc += r.m; } });
    const last = S.env.filter((e) => e.statut === 'recue').sort((x, y) => tsMs(y.le) - tsMs(x.le))[0];
    h += '<div style="border-top:1px solid var(--line);margin-top:10px;padding-top:6px"><div class="small">D’où viennent les ' + money(S.chez) + ' :</div>' +
      (list.map((r) => '<div style="display:flex;justify-content:space-between;padding:6px 0;font-size:14px"><span>' + esc(r.client || '') + (r.liv ? ' · ' + esc(r.liv) : '') + ' <span class="small">' + v86D(r.t) + ' ' + hm(r.t) + '</span></span><b style="color:' + P + '">+' + money(r.m) + '</b></div>').join('') || '<div class="small" style="padding:6px 0">Rien chez lui.</div>') +
      (last ? '<div style="display:flex;justify-content:space-between;padding:6px 0;border-top:1px solid var(--line);font-size:14px"><span class="small">Dernier envoi à toi · ' + v86D(tsMs(last.le)) + ' ' + hm(tsMs(last.le)) + '</span><b style="color:#4ade80">−' + money(v86Mt(last)) + ' ✓</b></div>' : '') + '</div>';
  }
  return h + '</div>';
}
function v86Bind(box) {
  if (!v86On()) return;
  const up = async (id, data) => { v86.busy = true; try { await writeBatch(db).update(doc(db, 'cryptoEnvois', id), Object.assign({ repLe: serverTimestamp() }, data)).commit(); v86.diff = null; v86.err = ''; } catch (e) { v86.err = msg(e); } v86.busy = false; drawCash(); };
  box.querySelectorAll('[data-v86="open"]').forEach((el) => { el.onclick = () => { v86.open = !v86.open; drawCash(); }; });
  box.querySelectorAll('[data-v86d]').forEach((el) => { el.onclick = () => { const d = Number(el.dataset.v86d); v86.day = v86.day === d ? null : d; drawCash(); }; });
  box.querySelectorAll('[data-v86ok]').forEach((el) => { el.onclick = () => { el.disabled = true; up(el.dataset.v86ok, { statut: 'recue' }); }; });
  box.querySelectorAll('[data-v86no]').forEach((el) => { el.onclick = () => { el.disabled = true; up(el.dataset.v86no, { statut: 'non' }); }; });
  box.querySelectorAll('[data-v86df]').forEach((el) => { el.onclick = () => { const e = v86.env.find((x) => x.id === el.dataset.v86df); v86.diff = { id: el.dataset.v86df, m: String((e && e.montant) || '') }; v86.err = ''; drawCash(); }; });
  box.querySelectorAll('[data-v86="dx"]').forEach((el) => { el.onclick = () => { v86.diff = null; drawCash(); }; });
  if ($('v86D')) $('v86D').oninput = (e) => { v86.diff.m = e.target.value; };
  box.querySelectorAll('[data-v86ok2]').forEach((el) => { el.onclick = () => { const n = Math.round(Number(v86.diff && v86.diff.m)); if (!(n >= 0 && n <= 100000)) { v86.err = 'Montant entre 0 et 100 000 $.'; return drawCash(); } up(el.dataset.v86ok2, { statut: 'recue', montantDit: n }); }; });
  if ($('v86M')) $('v86M').oninput = (e) => { v86.m = e.target.value; };
  if ($('v86Go')) $('v86Go').onclick = async () => {
    const n = Math.round(Number(v86.m)); if (!(n > 0 && n <= 100000)) { v86.err = 'Écris le montant envoyé (en $).'; return drawCash(); }
    v86.busy = true; v86.err = ''; drawCash();
    try { await setDoc(doc(collection(db, 'cryptoEnvois')), { de: me.mid, deNom: String(me.nom || '').slice(0, 60), montant: n, statut: 'attente', le: serverTimestamp() }); v86.m = '';
      notifyMsg('proprietaire', '🟣 ' + (me.nom || 'MOUSSE') + ' t’a envoyé ' + n + ' $ en crypto. Ouvre Gotham › Cash pour confirmer.'); } catch (e) { v86.err = msg(e); }
    v86.busy = false; drawCash();
  };
}

// ===== v92 (27 nov.) : 🧾 Dépenses (tout le monde ; approuvées par Wayne ou MOUSSE, celles de MOUSSE par Wayne seulement)
// + 🧮 Maths (Wayne et MOUSSE) : toute l'addition du cash, jour par jour, par personne.
// + un « autre chose » (extra) devient la livraison quand sa commande principale est annulée.
const v92 = { mine: [], att: [], open: null, form: null, photos: {}, err: '', busy: false, edit: null, who: null, days: 4 };
const v92Val = (d) => (d.statut === 'refuse' ? 0 : Number(d.montantDit != null ? d.montantDit : d.montant) || 0);
const v92M = (n) => (Math.round(n * 100) % 100 ? (Math.round(n * 100) / 100).toFixed(2).replace('.', ',') + ' $' : money(n));
const v92Lab = (d) => (d.raison === 'ballon' ? '🎈 Ballon' : '✏️ ' + (d.texte || 'Autre'));
const v92Appr = () => !!me && (isOwner() || me.role === 'complet');
const v92Unseen = () => v92.mine.filter((d) => !d.vuMoi && (d.statut === 'refuse' || (d.statut === 'ok' && d.montantDit != null && d.montantDit !== d.montant)));
function v92Count() { try { return (v92Appr() ? v92.att.length : 0) + v92Unseen().length; } catch (e) { return 0; } }
function startV92() {
  if (!me) return;
  const L = (q, f) => stops.push(onSnapshot(q, (qs) => { const a = []; qs.forEach((d) => a.push(Object.assign({ id: d.id }, d.data()))); f(a); if (v92.open === 'dep') v92Draw(); }, (e) => console.warn('v92', e)));
  if (!isOwner()) L(query(collection(db, 'depenses'), where('mid', '==', me.mid)), (a) => { v92.mine = a.sort((x, y) => tsMs(y.le) - tsMs(x.le)); });
  if (v92Appr()) L(query(collection(db, 'depenses'), where('statut', '==', 'attente')), (a) => { v92.att = a.filter((d) => isOwner() || (d.mid !== me.mid && d.role !== 'complet')).sort((x, y) => tsMs(x.le) - tsMs(y.le)); });
}
function v92Shrink(file) { return new Promise((ok, ko) => { const img = new Image(), u = URL.createObjectURL(file); img.onload = () => { let w = img.width, h = img.height; const k = Math.min(1, 1400 / Math.max(w, h)); w = Math.round(w * k); h = Math.round(h * k); const c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d').drawImage(img, 0, 0, w, h); let q = 0.8, d = c.toDataURL('image/jpeg', q); while (d.length > 800000 && q > 0.3) { q -= 0.1; d = c.toDataURL('image/jpeg', q); } URL.revokeObjectURL(u); d.length > 800000 ? ko(new Error('Photo trop lourde.')) : ok(d); }; img.onerror = () => ko(new Error('Photo illisible.')); img.src = u; }); }
async function v92Photo(id) { if (v92.photos[id] !== undefined) return; v92.photos[id] = null; try { const x = await getDoc(doc(db, 'depPhotos', id)); v92.photos[id] = x.exists() ? x.data().photo : ''; } catch (e) { v92.photos[id] = ''; } if (v92.open === 'dep') v92Draw(); }
function v92Big(src) { if (!src) return; const o = document.createElement('div'); o.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.92);z-index:9500;display:flex;align-items:center;justify-content:center;padding:10px'; o.innerHTML = '<img src="' + src + '" style="max-width:100%;max-height:100%;border-radius:8px">'; o.onclick = () => o.remove(); document.body.appendChild(o); }
function v92Ov() {
  let o = $('v92Ov');
  if (!o) { o = document.createElement('div'); o.id = 'v92Ov'; o.style.cssText = 'position:fixed;inset:0;z-index:80;background:var(--bg);overflow-y:auto;-webkit-overflow-scrolling:touch'; document.body.appendChild(o); }
  return o;
}
function v92Close() { v92.open = null; v92.form = null; v92.edit = null; v92.who = null; v92.err = ''; const o = $('v92Ov'); if (o) o.remove(); }
const v92Head = (t) => '<div style="display:flex;align-items:center;gap:12px;padding:calc(env(safe-area-inset-top, 0px) + 22px) 14px 10px;position:sticky;top:0;background:var(--bg);z-index:2;border-bottom:1px solid var(--line)"><button class="btn ghost" style="width:auto;padding:12px 18px;font-size:16px" data-v92x="1">‹ Retour</button><b style="font-size:18px">' + t + '</b></div>';
function openDep() { v92.open = 'dep'; v92.err = ''; v92Draw(); }
function v92Draw() {
  if (v92.open !== 'dep') return;
  const o = v92Ov(); let h = v92Head('🧾 Dépenses') + '<div style="padding:6px 14px 40px">';
  if (v92Appr()) {
    h += '<div class="label">À approuver' + (v92.att.length ? ' (' + v92.att.length + ')' : '') + '</div>';
    if (!v92.att.length) h += '<div class="card small">Rien à approuver ✓</div>';
    v92.att.forEach((d) => {
      const ph = v92.photos[d.id], e = v92.edit && v92.edit.id === d.id ? v92.edit : null; if (ph === undefined) v92Photo(d.id);
      h += '<div class="card" style="border:2px solid #f5b301"><b style="color:#fcd34d;font-size:17px">🧾 ' + esc(d.nom || nomDe(d.mid)) + ' · ' + v92M(d.montant) + '</b><div class="small">' + esc(new Date(tsMs(d.le)).toLocaleDateString('fr-CA', { weekday: 'short', day: 'numeric', month: 'short' })) + ' · ' + hm(tsMs(d.le)) + '</div>' +
        '<div style="display:flex;justify-content:space-between;padding:8px 0;border-bottom:1px solid var(--line)"><span>Raison</span><b>' + esc(v92Lab(d)) + '</b></div>' +
        (ph ? '<img src="' + ph + '" data-v92big="' + d.id + '" style="width:100%;max-height:300px;object-fit:contain;background:#000;border-radius:12px;margin-top:8px;cursor:zoom-in"><div class="small center">touche la photo pour l’agrandir</div>' : '<div class="small center" style="padding:24px">' + (ph === '' ? 'Photo introuvable' : 'Chargement de la photo…') + '</div>');
      if (e && e.t === 'diff') h += '<div class="small" style="margin-top:8px">Montant approuvé ($)</div><input id="v92M" type="text" inputmode="decimal" value="' + esc(e.m) + '"><div class="err">' + esc(v92.err) + '</div><div class="two"><button class="btn ghost" data-v92ex="1">Retour</button><button class="btn" style="background:var(--cash);color:#04150b" data-v92ok2="' + d.id + '">Approuver</button></div>';
      else if (e && e.t === 'non') h += '<div class="small" style="margin-top:8px">Pourquoi ? (facultatif)</div><input id="v92R" value="' + esc(e.r) + '"><div class="two"><button class="btn ghost" data-v92ex="1">Retour</button><button class="btn" style="background:var(--danger);color:#fff" data-v92no2="' + d.id + '">❌ Refuser</button></div>';
      else h += '<button class="btn" style="margin-top:10px;background:var(--cash);color:#04150b" data-v92ok="' + d.id + '">✅ J’approuve</button><div class="two" style="margin-top:6px"><button class="btn ghost" data-v92df="' + d.id + '">✏️ Montant différent</button><button class="btn ghost" data-v92no="' + d.id + '">❌ Refuser</button></div>';
      h += '</div>';
    });
  }
  if (!isOwner()) {
    v92Unseen().forEach((d) => {
      h += d.statut === 'refuse'
        ? '<div class="card" style="background:#2a0f0f;border-color:#7f1d1d"><b style="color:var(--danger)">❌ Ta dépense de ' + v92M(d.montant) + ' a été refusée</b><div class="small">' + (d.parNom ? 'par ' + esc(d.parNom) + ' · ' : '') + (d.raisonRefus ? '« ' + esc(d.raisonRefus) + ' » · ' : '') + v92M(d.montant) + ' remis dans ce que tu dois remettre</div><button class="btn ghost" style="margin-top:8px" data-v92vu="' + d.id + '">OK, vu</button></div>'
        : '<div class="card" style="border-color:#a16207"><b style="color:#fcd34d">✏️ Ta dépense est approuvée à ' + v92M(d.montantDit) + ' (au lieu de ' + v92M(d.montant) + ')</b><div class="small">' + (d.parNom ? 'par ' + esc(d.parNom) : '') + '</div><button class="btn ghost" style="margin-top:8px" data-v92vu="' + d.id + '">OK, vu</button></div>';
    });
    const f = v92.form;
    h += '<div class="label" style="margin-top:14px">Mes dépenses</div><div class="card">';
    if (f) {
      h += '<b style="font-size:17px">🧾 Nouvelle dépense</b><div class="small" style="margin-top:10px">1. Montant ($)</div><input id="v92fM" type="text" inputmode="decimal" value="' + esc(f.m) + '" style="font-size:20px">' +
        '<div class="small" style="margin-top:10px">2. C’est pour quoi ?</div><div class="seg" id="v92fR"><button data-r="ballon" class="' + (f.r === 'ballon' ? 'on' : '') + '">🎈 Ballon</button><button data-r="autre" class="' + (f.r === 'autre' ? 'on' : '') + '">✏️ Autre raison</button></div>' +
        (f.r === 'autre' ? '<input id="v92fT" maxlength="120" placeholder="Écris la raison" value="' + esc(f.t) + '" style="margin-top:8px">' : '') +
        '<div class="small" style="margin-top:10px">3. Photo de la facture (obligatoire)</div>' +
        (f.photo ? '<img src="' + f.photo + '" style="width:100%;max-height:240px;object-fit:contain;background:#000;border-radius:12px;margin-top:6px"><div class="small" style="color:var(--cash)">✓ Photo prise · <label for="v92fF" style="text-decoration:underline">reprendre</label></div>'
          : '<label for="v92fF" style="display:block;border:2px dashed var(--line);border-radius:14px;padding:24px;text-align:center;color:var(--muted);margin-top:6px">📷 Prendre la photo</label>') +
        '<input id="v92fF" type="file" accept="image/*" capture="environment" style="display:none"><div class="err">' + esc(v92.err) + '</div>' +
        '<div class="two" style="margin-top:10px"><button class="btn ghost" data-v92fx="1">Retour</button><button class="btn" style="background:var(--cash);color:#04150b" data-v92go="1"' + (v92.busy ? ' disabled' : '') + '>' + (v92.busy ? 'Envoi…' : 'Envoyer') + '</button></div>';
    } else {
      const lim = Date.now() - 30 * 86400000, L = v92.mine.filter((d) => tsMs(d.le) >= lim);
      if (!L.length) h += '<div class="small">Aucune dépense depuis 30 jours.</div>';
      L.forEach((d) => {
        const st = d.statut === 'attente' ? '<b style="color:#fcd34d">' + v92M(d.montant) + ' ⏳</b>' : d.statut === 'ok' ? '<b style="color:#86efac">' + v92M(v92Val(d)) + ' ✓</b>' : '<b style="color:var(--danger)"><s>' + v92M(d.montant) + '</s> ❌</b>';
        h += '<div style="display:flex;justify-content:space-between;gap:8px;padding:9px 0;border-bottom:1px solid var(--line)"><span>' + esc(v92Lab(d)) + ' <span class="small">· ' + esc(new Date(tsMs(d.le)).toLocaleDateString('fr-CA', { weekday: 'short', day: 'numeric' })) + ' ' + hm(tsMs(d.le)) + '</span></span>' + st + '</div>';
      });
      if (L.some((d) => d.statut === 'attente')) h += '<div class="small" style="margin-top:6px">⏳ = en attente d’approbation · c’est déjà enlevé de ce que tu dois remettre · tu peux continuer à travailler</div>';
      h += '<button class="btn" style="margin-top:12px;background:#f5b301;color:#1a1200" data-v92new="1">🧾 Nouvelle dépense</button>';
    }
    h += '</div>';
  }
  o.innerHTML = h + '</div>';
  v92Bind(o);
}
function v92Bind(o) {
  const Q = (s, f) => o.querySelectorAll(s).forEach((b) => { b.onclick = (e) => f(b, e); });
  Q('[data-v92x]', () => v92Close());
  Q('[data-v92big]', (b) => v92Big(v92.photos[b.dataset.v92big]));
  const D = (id) => v92.att.find((x) => x.id === id);
  const rep = async (id, o2, txt) => { if (v92.busy) return; v92.busy = true; v92.err = '';
    try { await writeBatch(db).update(doc(db, 'depenses', id), Object.assign({ par: myMid(), parNom: String(me.nom || OWNER).slice(0, 60), repLe: serverTimestamp() }, o2)).commit(); const d = D(id); if (d && txt) notifyMsg(d.mid, txt); v92.edit = null; }
    catch (e) { v92.err = msg(e); } v92.busy = false; v92Draw(); };
  Q('[data-v92ok]', (b) => { const d = D(b.dataset.v92ok); rep(d.id, { statut: 'ok' }, '🧾 Ta dépense de ' + v92M(d.montant) + ' est approuvée ✓'); });
  Q('[data-v92df]', (b) => { const d = D(b.dataset.v92df); v92.edit = { id: d.id, t: 'diff', m: String(d.montant).replace('.', ',') }; v92.err = ''; v92Draw(); });
  Q('[data-v92no]', (b) => { v92.edit = { id: b.dataset.v92no, t: 'non', r: '' }; v92.err = ''; v92Draw(); });
  Q('[data-v92ex]', () => { v92.edit = null; v92.err = ''; v92Draw(); });
  if ($('v92M')) $('v92M').oninput = (e) => { v92.edit.m = e.target.value; };
  if ($('v92R')) $('v92R').oninput = (e) => { v92.edit.r = e.target.value; };
  Q('[data-v92ok2]', (b) => { const d = D(b.dataset.v92ok2), m = Math.round(Number(String(v92.edit.m).replace(',', '.')) * 100) / 100;
    if (!(m >= 0 && m <= 5000)) { v92.err = 'Montant invalide.'; return v92Draw(); }
    rep(d.id, { statut: 'ok', montantDit: m }, '🧾 Ta dépense de ' + v92M(d.montant) + ' est approuvée à ' + v92M(m)); });
  Q('[data-v92no2]', (b) => { const d = D(b.dataset.v92no2), r = String(v92.edit.r || '').trim().slice(0, 200), o2 = { statut: 'refuse' }; if (r) o2.raisonRefus = r;
    rep(d.id, o2, '❌ Ta dépense de ' + v92M(d.montant) + ' est refusée' + (r ? ' : ' + r : '')); });
  Q('[data-v92vu]', (b) => { writeBatch(db).update(doc(db, 'depenses', b.dataset.v92vu), { vuMoi: true }).commit().catch((e) => { v92.err = msg(e); v92Draw(); }); });
  Q('[data-v92new]', () => { v92.form = { m: '', r: 'ballon', t: '', photo: null }; v92.err = ''; v92Draw(); });
  Q('[data-v92fx]', () => { v92.form = null; v92.err = ''; v92Draw(); });
  if ($('v92fM')) $('v92fM').oninput = (e) => { v92.form.m = e.target.value; };
  if ($('v92fT')) $('v92fT').oninput = (e) => { v92.form.t = e.target.value; };
  o.querySelectorAll('#v92fR [data-r]').forEach((b) => { b.onclick = () => { v92.form.r = b.dataset.r; v92Draw(); }; });
  if ($('v92fF')) $('v92fF').onchange = async (e) => { const fl = e.target.files && e.target.files[0]; if (!fl) return; try { v92.form.photo = await v92Shrink(fl); v92.err = ''; } catch (x) { v92.err = x.message; } v92Draw(); };
  Q('[data-v92go]', async () => {
    const f = v92.form, m = Math.round(Number(String(f.m).replace(',', '.')) * 100) / 100, t = String(f.t || '').trim().slice(0, 120);
    if (!(m > 0 && m <= 5000)) { v92.err = 'Écris le montant.'; return v92Draw(); }
    if (f.r === 'autre' && !t) { v92.err = 'Écris la raison.'; return v92Draw(); }
    if (!f.photo) { v92.err = 'Prends la photo de la facture.'; return v92Draw(); }
    v92.busy = true; v92Draw();
    try {
      const ref = doc(collection(db, 'depenses')), b = writeBatch(db);
      b.set(doc(db, 'depPhotos', ref.id), { mid: me.mid, photo: f.photo, le: serverTimestamp() });
      const d = { mid: me.mid, nom: String(me.nom || me.mid).slice(0, 60), role: me.role, montant: m, raison: f.r, statut: 'attente', le: serverTimestamp() }; if (f.r === 'autre') d.texte = t;
      b.set(ref, d); await b.commit();
      try { const tk = await auth.currentUser.getIdToken(); fetch(NOTIFIER, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tk }, body: JSON.stringify({ type: 'depense', id: ref.id }) }).catch(() => {}); } catch (e) {}
      v92.form = null; v92.err = ''; if (navigator.vibrate) navigator.vibrate(60);
    } catch (e) { v92.err = msg(e); }
    v92.busy = false; v92Draw();
  });
}
// ---------- 🧮 Maths : Wayne et MOUSSE voient tout le monde ; les autres voient seulement leurs maths à eux ----------
const V92N = [[2, '2 jours'], [5, '5 jours'], [7, '1 semaine']];
async function openMaths() {
  v92.open = 'maths'; v92.days = 7;
  if (v92Appr()) { v92.who = null; v92Maths(); await loadCash(); }
  else { v92.who = 'moi'; v92Maths(); await v73Load(); }
  v92Maths();
}
// Jours dans un même format : { k, n, cash, paie, frais, tips, garde, items: [{ t, lab, m, kind: 'pay' | 'base' | 'info' }] }
// v94 : 'pay' = argent remis (payé) ou reçu (m < 0 = argent qu'il a remis) → appliqué aux journées dans l'ordre (la plus vieille d'abord) ;
// 'base' = bonus, dépenses, dettes réglées → restent sur la journée (journée sans travail → sa prochaine journée de travail).
function v92DaysCash(p) {
  return Object.values(p.days).map((d) => ({ k: d.k, n: d.n || 0, cash: d.cash || 0, paie: d.paie || 0, frais: d.frais || 0, tips: d.tips || 0, garde: d.garde,
    items: (d.lines || []).filter((l) => l.m || l.dm).map((l) => {
      const cnt = !!(l.ok || l.dep), giv = /^→ /.test(l.txt), rec = /^Reçu de /.test(l.txt);
      return { t: l.t, m: l.m || 0, dm: l.dm || 0, kind: !cnt || !l.m ? 'info' : giv || rec ? 'pay' : 'base', st: l.att ? ' ⏳' : ' ✓',
        lab: giv ? 'remise à ' + l.txt.slice(2) : rec ? '💜 ' + l.txt : l.txt };
    }) }));
}
function v92DaysMine() {
  return ((v73.data && v73.data.days) || []).map((d) => ({ k: d.k, n: d.n || 0, cash: d.cash || 0, paie: d.paie || 0, frais: d.frais || 0, tips: d.tips || 0,
    items: [].concat(
      (d.remis || []).map((r) => ({ t: tsMs(r.le), lab: 'remise au dispatch', m: -(r.montant || 0), kind: 'pay', st: ' ✓' })),
      (d.recu || []).map((r) => ({ t: tsMs(r.le), lab: '💜 Reçu du dispatch', m: r.montant || 0, kind: 'pay', st: ' ✓' })),
      (d.bon || []).map((b) => ({ t: tsMs(b.le), lab: '🎁 Bonus · ' + (b.raison || ''), m: -(b.montant || 0), kind: 'base', st: ' ✓' })),
      (d.dep || []).map((x) => ({ t: tsMs(x.le), lab: '🧾 Dépense · ' + v92Lab(x), m: -v92Val(x), kind: 'base', st: x.statut === 'attente' ? ' ⏳' : ' ✓' }))) }));
}
const v92Jour = (ms) => new Date(ms).toLocaleDateString('fr-CA', { weekday: 'short', day: 'numeric', month: 'short' });
// Option B (27 nov.) : chaque journée est à part ; les remises paient les journées dans l'ordre.
function v92Plan(all, total) {
  const W = all.filter((d) => d.n || d.cash).sort((a, b) => a.k - b.k).map((d) => Object.assign({}, d, { base: [], paid: [] }));
  const pays = [], info = [];
  all.forEach((d) => d.items.forEach((x) => {
    if (x.kind === 'pay') { pays.push(x); return; }
    let w = W.find((y) => y.k === d.k);
    if (!w) { w = W.find((y) => y.k > d.k) || W.slice().reverse().find((y) => y.k < d.k); if (w) x = Object.assign({}, x, { moved: d.k }); }
    if (!w) return;
    (x.kind === 'info' ? info : w.base).push(x); if (x.kind === 'info') x.w = w;
  }));
  W.forEach((w) => { w.garde2 = w.garde != null ? w.garde : w.paie + w.frais + w.tips; w.du = w.cash - w.garde2 + w.base.reduce((a, x) => a + x.m, 0); w.owe = w.du; });
  // Ce qui reste d'avant la période (ou d'avant les 7 jours de Mon cash) = une « journée » plus vieille, payée en premier.
  const sumDu = W.reduce((a, w) => a + w.du, 0), sumPay = pays.reduce((a, x) => a + x.m, 0), old = { k: -1, owe: total != null ? total - sumDu - sumPay : 0, paid: [] };
  const Q = [old].concat(W);
  pays.slice().sort((a, b) => a.t - b.t).forEach((x) => {
    if (x.m > 0) { const w = W.slice().reverse().find((y) => y.k <= soirOf(x.t).getTime()) || W[W.length - 1] || old; w.owe += x.m; w.paid.push({ x, v: -x.m, rec: true }); return; }
    let r = -x.m;
    for (const w of Q) { if (r <= 0.004) break; if (w.owe <= 0.004) continue; const v = Math.min(w.owe, r); w.owe -= v; r -= v; w.paid.push({ x, v, av: x.t < w.k }); }
    if (r > 0.004) { const w = W[W.length - 1] || old; w.owe -= r; w.paid.push({ x, v: r, trop: true }); }
  });
  return { W, old, info };
}
function v92Maths() {
  if (v92.open !== 'maths') return;
  const o = v92Ov(), L = (cs.data || []).filter((p) => p.id !== 'proprietaire');
  const col = (v) => (Math.round(v) === 0 ? '#86efac' : v > 0 ? '#fcd34d' : '#c4b5fd');
  const amt = (v) => (Math.round(v) === 0 ? '0 $ ✓' : v < 0 ? '−' + money(-v) : money(v));
  let h;
  if (!v92.who) {
    h = v92Head('🧮 Maths') + '<div style="padding:6px 14px 40px"><div class="small" style="margin-bottom:10px">Touche un nom pour voir chaque journée.</div>';
    if (!cs.data) h += '<div class="card small">Calcul…</div>';
    L.forEach((p) => { h += '<div class="card" data-v92who="' + esc(p.id) + '" style="display:flex;justify-content:space-between;align-items:center;cursor:pointer"><div><b style="font-size:18px">' + esc(p.nom || nomDe(p.id)) + '</b><div class="small">à remettre</div></div><div><b style="font-size:19px;color:' + col(p.solde) + '">' + amt(p.solde) + '</b> <span class="small">›</span></div></div>'; });
    h += '</div>';
  } else {
    const mine = v92.who === 'moi', p = mine ? null : L.find((x) => x.id === v92.who);
    if (!mine && !p) { v92.who = null; return v92Maths(); }
    const total = mine ? (v73.data ? v73.data.now : null) : p.solde, all = mine ? v92DaysMine() : v92DaysCash(p);
    const N = v92.days, today = soirStart().getTime();
    h = v92Head('🧮 ' + (mine ? 'Mes maths' : esc(p.nom || nomDe(p.id)))) + '<div style="padding:6px 14px 40px"><div class="seg" style="margin-bottom:12px">' + V92N.map(([n, t]) => '<button data-v92n="' + n + '" class="' + (n === N ? 'on' : '') + '">' + t + '</button>').join('') + '</div>';
    const R = (lab, v, c, sub) => '<div style="display:flex;justify-content:space-between;gap:8px;padding:' + (sub ? '3px 0 3px 18px;font-size:14px;color:#cbd5e1' : '7px 0') + '"><span>' + lab + '</span><b style="color:' + c + ';white-space:nowrap">' + v + '</b></div>';
    const head = (k, right, c) => '<div style="display:flex;justify-content:space-between;background:var(--card2);padding:10px 14px;font-weight:800;font-size:13px;letter-spacing:1px;color:#cbd5e1"><span>' + esc(v92Jour(k).toUpperCase()) + '</span><span style="color:' + c + '">' + right + '</span></div>';
    if (mine && !v73.data) h += '<div class="card small">Calcul…</div>';
    else {
      const P = v92Plan(all, total), byDay = {}; P.W.forEach((w) => { byDay[new Date(w.k).toDateString()] = w; });
      for (let i = 0; i < N; i++) {
        const k = new Date(today); k.setDate(k.getDate() - i); const w = byDay[k.toDateString()];
        if (!w) { h += '<div class="card" style="padding:0;overflow:hidden;opacity:.75">' + head(k.getTime(), '0 $', '#86efac') + '<div style="padding:12px 14px" class="small">😴 Pas travaillé · 0 $</div></div>'; continue; }
        const reste = w.owe;
        h += '<div class="card" style="padding:0;overflow:hidden">' + head(w.k, 'reste ' + amt(reste), col(reste)) + '<div style="padding:6px 14px 10px">';
        h += R('💵 Cash ramassé <span class="small">(' + w.n + ' livraison' + (w.n > 1 ? 's' : '') + ')</span>', '+' + money(w.cash), '#86efac');
        if (w.garde2) { h += R('− ' + (mine ? 'Ce que tu gardes' : 'Ce qu’il garde'), '−' + money(w.garde2), '#fca5a5');
          if (w.paie) h += R('• Paye (' + w.n + ' livraison' + (w.n > 1 ? 's' : '') + ')', money(w.paie), '#fcd34d', 1);
          if (w.frais) h += R('• 🚗 Frais de livraison', money(w.frais), '#5eead4', 1);
          if (w.tips) h += R('• 💵 Pourboires', money(w.tips), '#c4b5fd', 1); }
        w.base.slice().sort((a, b) => a.t - b.t).forEach((x) => { h += R((x.m > 0 ? '+ ' : '− ') + esc(x.lab) + ' <span class="small">· ' + (x.moved ? 'du ' + esc(v92Jour(x.moved)) + ', reporté' : hm(x.t)) + x.st + '</span>', (x.m > 0 ? '+' : '−') + v92M(Math.abs(x.m)), x.m > 0 ? '#86efac' : '#93c5fd'); });
        w.paid.forEach((q) => { h += q.rec
          ? R('+ ' + esc(q.x.lab) + ' <span class="small">· ' + esc(v92Jour(q.x.t)) + ' ' + hm(q.x.t) + '</span>', '+' + v92M(-q.v), '#86efac')
          : R('− 📤 ' + (q.trop ? 'Remis en trop' : q.av ? 'Payé d’avance' : 'Payé') + ' <span class="small">· ' + esc(q.x.lab) + ' · ' + esc(v92Jour(q.x.t)) + ' ' + hm(q.x.t) + '</span>', '−' + v92M(q.v), '#93c5fd'); });
        P.info.filter((x) => x.w === w).forEach((x) => { h += R(esc(x.lab) + ' <span class="small">· ' + hm(x.t) + ' ⏳ pas compté</span>', x.m ? v92M(Math.abs(x.m)) : money(x.dm), '#71717a'); });
        h += '<div style="display:flex;justify-content:space-between;border-top:2px dashed #3f3f46;margin-top:6px;padding-top:8px;font-weight:900;font-size:17px"><span>= Reste du jour</span><span style="color:' + col(reste) + '">' + (reste < -0.004 ? '−' + v92M(-reste) + ' (en trop)' : Math.round(reste) === 0 ? '0 $ ✓' : v92M(reste)) + '</span></div></div></div>';
      }
      h += '<div class="small" style="text-align:center;margin-top:6px">Chaque journée est à part. Le total à remettre est dans ' + (mine ? '💰 Mon cash' : '💵 Cash') + '.</div>';
    }
    h += '</div>';
  }
  o.innerHTML = h;
  o.querySelectorAll('[data-v92x]').forEach((b) => { b.onclick = () => { if (v92.who && v92.who !== 'moi') { v92.who = null; v92Maths(); } else v92Close(); }; });
  o.querySelectorAll('[data-v92who]').forEach((b) => { b.onclick = () => { v92.who = b.dataset.v92who; o.scrollTop = 0; v92Maths(); }; });
  o.querySelectorAll('[data-v92n]').forEach((b) => { b.onclick = () => { v92.days = Number(b.dataset.v92n); v92Maths(); }; });
}
// ---------- Extra → livraison quand la commande principale est annulée ----------
async function v92Promo(b, c) {
  const ex = []; try { const qs = await getDocs(query(collection(db, 'commandes'), where('extraDe', '==', c.id))); qs.forEach((d) => { const x = d.data(); if (x.statut === 'livree') ex.push(Object.assign({ id: d.id }, x)); }); } catch (e) { console.warn('v92Promo', e); }
  if (!ex.length) return false;
  ex.sort((a, b2) => tsMs(a.livreeLe) - tsMs(b2.livreeLe));
  const p = ex[0], pay = c.paie != null ? c.paie : (paies[c.livreur] != null ? paies[c.livreur] : 0);
  b.update(doc(db, 'commandes', p.id), { extraDe: deleteField(), extraDeAvant: c.id, paie: pay });
  ex.slice(1).forEach((x) => b.update(doc(db, 'commandes', x.id), { extraDe: p.id }));
  return true;
}

// v129 : « XL » s'affiche « XXL » partout (Wayne n'a plus que des XXL, 240 $). Les données gardent le nom XL (stock, historique, site).
// Les textes fixes ont été changés directement ; ce filet attrape les étiquettes faites avec une variable (boutons − / +, pastilles…).
const XXL_RE = /(^|[^A-Za-z0-9_])XL(?![A-Za-z0-9_])/g;
function xxlNode(n) { const p = n.parentNode && n.parentNode.nodeName; if (p === 'SCRIPT' || p === 'STYLE' || p === 'TEXTAREA') return; const v = n.nodeValue; if (v && v.indexOf('XL') >= 0) { const w = v.replace(XXL_RE, '$1XXL'); if (w !== v) n.nodeValue = w; } }
function xxlFix(root) { if (!root) return; if (root.nodeType === 3) return xxlNode(root); if (root.nodeType !== 1) return; const t = document.createTreeWalker(root, NodeFilter.SHOW_TEXT); let n; while ((n = t.nextNode())) xxlNode(n); }
try { xxlFix(document.body); new MutationObserver((ms) => ms.forEach((m) => { if (m.type === 'characterData') xxlNode(m.target); else m.addedNodes.forEach(xxlFix); })).observe(document.body, { childList: true, subtree: true, characterData: true }); } catch (e) {}
