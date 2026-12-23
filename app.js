import * as L from './logic.js';
import * as C from './catalogue.js';

const $ = id => document.getElementById(id);
const CATS = { tout: 'Tout', films: 'Films', series: 'Séries', animes: 'Animés' };
const JOUR = 86400000;

// Tout texte venu du réseau passe par textContent (append), jamais par innerHTML.
function h(tag, props = {}, ...enfants) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k.includes('-') || k === 'role') el.setAttribute(k, v); else el[k] = v;
  }
  el.append(...enfants.filter(x => x != null));
  return el;
}

/* ---------- Données de l'appareil ---------- */

let items = {};
try { items = JSON.parse(localStorage.getItem('wt-liste')) || {}; } catch { /* liste illisible : on repart de vide */ }

function enregistrer() {
  try { localStorage.setItem('wt-liste', JSON.stringify(items)); } catch { toast('Enregistrement impossible : mémoire de l’appareil pleine.'); }
}

// Modifie un élément et propose toujours d'annuler.
function modifier(cle, valeur, message) {
  const avant = items[cle];
  const poser = v => { if (v) items[cle] = v; else delete items[cle]; enregistrer(); redessiner(); };
  poser(valeur);
  toast(message, () => poser(avant));
}

let minuterie;
function toast(message, annuler) {
  const [texte, bouton] = $('toast').children;
  texte.textContent = message;
  bouton.hidden = !annuler;
  bouton.onclick = () => { $('toast').hidden = true; annuler(); };
  $('toast').hidden = false;
  clearTimeout(minuterie);
  minuterie = setTimeout(() => { $('toast').hidden = true; }, annuler ? 7000 : 4000);
}

function creer(d, ancien) {
  const tv = d.type === 'tv';
  return {
    id: d.id, type: d.type, cat: d.cat, titre: d.titre, annee: d.annee, poster: d.poster,
    total: tv ? L.totalDiffuse(d) : 1,
    vu: tv ? L.recaler(d, ancien?.vu) : !!ancien?.vu,
    ajout: ancien?.ajout || Date.now(), maj: Date.now(),
  };
}

/* ---------- Morceaux d'écran ---------- */

function affiche(x) {
  const sans = () => h('div', { className: 'affiche' }, x.titre);
  if (!x.poster) return sans();
  const img = h('img', { className: 'affiche', src: x.poster, alt: '', loading: 'lazy' });
  img.onerror = () => img.replaceWith(sans());
  return img;
}

function filtres(zone, actif, choisir) {
  zone.replaceChildren(...Object.entries(CATS).map(([c, nom]) =>
    h('button', { type: 'button', 'aria-pressed': c === actif, onclick: () => choisir(c) }, nom)));
}

// Case avec action qui passe par le réseau : bloquée pendant l'action, remise en place si elle échoue.
function caseACocher(coche, etiquette, action) {
  const c = h('input', { type: 'checkbox', checked: coche, 'aria-label': etiquette });
  c.onchange = async () => {
    c.disabled = true;
    try { await action(c.checked); } catch (e) { c.checked = !c.checked; toast(e.message); }
    c.disabled = false;
  };
  return c;
}

async function basculerListe(type, id, ajouter) {
  const cle = `${type}/${id}`;
  if (ajouter) {
    const d = await C.details(type, id);
    modifier(cle, creer(d, items[cle]), `Ajouté à « À voir » : ${d.titre}`);
  } else if (items[cle]) {
    modifier(cle, null, `Retiré de ta liste : ${items[cle].titre}`);
  }
}

/* ---------- Ma liste ---------- */

let filtreListe = 'tout';
let archiveOuverte = false;

const parStatut = s => Object.values(items).filter(x => L.statut(x) === s && (filtreListe === 'tout' || x.cat === filtreListe)).sort((a, b) => b.ajout - a.ajout);
const vide = texte => h('div', { className: 'vide' }, texte, h('br'), h('a', { className: 'bouton principal', href: '#recherche' }, 'Chercher un titre'));

function dessinerListe() {
  filtres($('filtres-liste'), filtreListe, c => { filtreListe = c; dessinerListe(); });
  const attente = parStatut('avoir').length;
  const encours = parStatut('encours');
  const finis = parStatut('fini');
  const archive = h('details', { className: 'archive', open: archiveOuverte },
    h('summary', {}, 'Vu', h('small', {}, `${finis.length} titre${finis.length > 1 ? 's' : ''}`)), ...finis.map(ligne));
  archive.ontoggle = () => { archiveOuverte = archive.open; };
  $('contenu-liste').replaceChildren(
    ...(attente ? [h('a', { className: 'bouton renvoi', href: '#avoir' }, 'À voir', h('small', {}, `${attente} titre${attente > 1 ? 's' : ''}`))] : []),
    ...(encours.length ? [h('h2', {}, 'En cours', h('small', {}, encours.length)), ...encours.map(ligne)]
      : [attente || finis.length ? h('p', { className: 'vide' }, 'Rien en cours pour l’instant.') : vide('Rien ici pour l’instant.')]),
    ...(finis.length ? [archive] : []));
}

function dessinerAVoir() {
  filtres($('filtres-avoir'), filtreListe, c => { filtreListe = c; dessinerAVoir(); });
  const g = parStatut('avoir');
  $('contenu-avoir').replaceChildren(...(g.length ? g.map(ligneAVoir) : [vide('Rien à voir pour l’instant.')]));
}

function ligneAVoir(x) {
  const lien = `#fiche/${x.type}/${x.id}`;
  const film = x.type === 'movie';
  const vu = caseACocher(false, `${x.titre} : vu`, async () => {
    if (film) return modifier(`movie/${x.id}`, { ...x, vu: true }, `Vu : ${x.titre}`);
    const d = await C.details('tv', x.id);
    const neuf = creer(d, x);
    if (!neuf.total) throw new Error('Aucun épisode diffusé pour l’instant.');
    modifier(`tv/${x.id}`, { ...neuf, vu: L.cocher(d, neuf.total - 1) }, `Vu en entier : ${x.titre}`);
  });
  return h('div', { className: 'ligne' },
    h('a', { href: lien, tabIndex: -1, 'aria-hidden': true }, affiche(x)),
    h('div', {}, h('a', { href: lien, className: 'titre' }, x.titre),
      h('p', { className: 'note' }, [x.annee, film ? 'film' : `${x.total} épisodes`].filter(Boolean).join(', '))),
    h('label', { className: 'valider' }, 'Vu', vu));
}

function ligne(x) {
  const lien = `#fiche/${x.type}/${x.id}`;
  const film = x.type === 'movie';
  const info = film ? [x.annee, x.vu ? 'Vu' : 'Pas encore vu'].filter(Boolean).join(', ') : L.position(x.vu);
  let action = null;
  if (film) {
    action = caseACocher(x.vu, `${x.titre} : film vu`, async v => modifier(`movie/${x.id}`, { ...x, vu: v }, v ? 'Film vu' : 'Film marqué non vu'));
  } else if (L.statut(x) !== 'fini') {
    action = h('button', { className: 'bouton', 'aria-label': `${x.titre} : épisode suivant vu` }, '+1 vu');
    action.onclick = async () => {
      action.disabled = true;
      try { await episodeSuivant(x); } catch (e) { toast(e.message); }
      action.disabled = false;
    };
  }
  return h('div', { className: 'ligne' },
    h('a', { href: lien, tabIndex: -1, 'aria-hidden': true }, affiche(x)),
    h('div', {},
      h('a', { href: lien, className: 'titre' }, x.titre),
      h('p', { className: 'note' }, info),
      film ? null : h('p', { className: 'note' }, `${Math.min(x.vu?.n || 0, x.total)} sur ${x.total} épisodes`),
      film ? null : h('progress', { max: x.total || 1, value: x.vu?.n || 0, 'aria-label': 'Progression' })),
    action);
}

async function episodeSuivant(x) {
  const d = await C.details('tv', x.id);
  const neuf = creer(d, x);
  const i = neuf.vu?.n || 0;
  if (i >= neuf.total) return toast('Tu es à jour : pas d’autre épisode diffusé.');
  const vu = L.cocher(d, i);
  modifier(`tv/${x.id}`, { ...neuf, vu }, L.position(vu));
}

// Une fois par jour, récupère les nouveaux épisodes des séries suivies.
async function rafraichir() {
  let change = false;
  for (const [cle, x] of Object.entries(items)) {
    if (x.type !== 'tv' || Date.now() - x.maj < JOUR) continue;
    try {
      const d = await C.details('tv', x.id);
      if (items[cle]) { items[cle] = creer(d, items[cle]); change = true; }
    } catch { break; } // hors ligne : on réessaiera à la prochaine ouverture
  }
  if (change) { enregistrer(); redessiner(); }
}

/* ---------- Recherche ---------- */

const PAGE = 60;
const PAGE_RECHERCHE = 18; // recherche : les meilleurs d'abord, le reste derrière « Voir plus »
const debut = () => (R.q ? PAGE_RECHERCHE : PAGE);
const R = { q: '', cat: 'tout', trouves: [], montres: PAGE, jeton: 0, pret: false };

async function lancerRecherche() {
  const jeton = ++R.jeton;
  const etat = $('etat-recherche');
  R.q = $('q').value.trim();
  R.pret = true;
  R.montres = debut();
  etat.textContent = 'Chargement…';
  let message = '';
  let trouves = [];
  try {
    if (R.q) {
      const r = await C.chercher(R.q, locaux => {
        if (jeton !== R.jeton) return;
        Object.assign(R, { trouves: locaux, message: '' });
        dessinerResultats();
      });
      trouves = r.trouves;
      if (r.partiel) message = 'Une partie du catalogue ne répond pas : la liste peut être incomplète.';
    } else {
      trouves = await C.populaires();
      message = 'Titres connus. Cherche un titre pour accéder à tout le catalogue.';
    }
  } catch (e) { message = e.message; R.pret = false; }
  if (jeton !== R.jeton) return; // une recherche plus récente a pris la main
  Object.assign(R, { trouves, message });
  dessinerResultats();
}

function dessinerResultats() {
  filtres($('filtres-recherche'), R.cat, c => { R.cat = c; R.montres = debut(); dessinerResultats(); });
  if (R.message === undefined) return; // premier chargement en cours
  const liste = R.trouves.filter(x => R.cat === 'tout' || x.cat === R.cat);
  $('etat-recherche').textContent = R.message || (liste.length ? '' : R.trouves.length
    ? 'Rien dans cette catégorie. Regarde dans « Tout ».'
    : 'Aucun titre trouvé depuis 2000. Essaie le titre original.');
  $('resultats').replaceChildren(...liste.slice(0, R.montres).map(x => h('div', { className: 'tuile' },
    h('a', { href: `#fiche/${x.type}/${x.id}` },
      affiche(x),
      h('div', { className: 'titre' }, x.titre),
      x.original && L.simplifier(x.original) !== L.simplifier(x.titre) ? h('p', { className: 'note original' }, x.original) : null,
      h('p', { className: 'note' }, `${x.annee}, ${x.type === 'movie' ? 'film' : 'série'}`)),
    h('label', {}, caseACocher(!!items[`${x.type}/${x.id}`], `${x.titre} : dans ma liste`, v => basculerListe(x.type, x.id, v))))));
  $('plus').hidden = liste.length <= R.montres;
}

/* ---------- Fiche ---------- */

const F = { d: null, ouvertes: new Set(), jeton: 0 };

async function ouvrirFiche(type, id) {
  const jeton = ++F.jeton;
  F.d = null;
  const retour = h('a', { className: 'retour', href: '#recherche', onclick: e => { if (history.length > 1) { e.preventDefault(); history.back(); } } }, 'Retour');
  $('fiche').replaceChildren(retour, h('p', { className: 'note' }, 'Chargement…'));
  try {
    const d = await C.details(type, id);
    if (jeton !== F.jeton) return;
    F.d = d;
    // Ouvre d'office la saison du prochain épisode à voir.
    if (type === 'tv' && d.eps.length) {
      const n = L.recaler(d, items[`tv/${id}`]?.vu)?.n || 0;
      F.ouvertes = new Set([L.saisonDe(d.eps[Math.min(n, d.eps.length - 1)])]);
    }
    dessinerFiche();
  } catch (e) {
    if (jeton === F.jeton) $('fiche').replaceChildren(retour, h('p', { className: 'note' }, e.message));
  }
}

function dessinerFiche() {
  const { d } = F;
  if (!d) return;
  const cle = `${d.type}/${d.id}`;
  const x = items[cle];
  const tv = d.type === 'tv';
  const total = tv ? L.totalDiffuse(d) : 0;
  const vu = tv ? L.recaler(d, x?.vu) : null;
  const corps = tv
    ? [h('p', { className: 'note' }, d.eps.length ? 'Cocher un épisode coche aussi tous les précédents.' : 'Aucun épisode connu pour l’instant.'),
      ...[...new Set(d.eps.map(L.saisonDe))].map(s => blocSaison(s, vu?.n || 0, total))]
    : [h('label', { className: 'case' },
      caseACocher(!!x?.vu, 'Film vu', async v => modifier(cle, { ...creer(d, x), vu: v }, v ? 'Film vu' : 'Film marqué non vu')),
      h('span', {}, 'Film vu'))];
  const infos = [CATS[d.cat], d.annee, tv ? `${total} épisodes diffusés` : d.duree];
  $('fiche').replaceChildren(
    $('fiche').querySelector('.retour'),
    h('div', { className: 'tete' }, affiche(d), h('div', {},
      h('h1', {}, d.titre),
      d.original && d.original !== d.titre ? h('p', { className: 'note' }, d.original) : null,
      h('p', { className: 'note' }, infos.filter(Boolean).join(', ')),
      tv ? h('p', { className: 'note' }, L.position(vu)) : null,
      h('label', { className: 'case' }, caseACocher(!!x, 'Dans ma liste', v => basculerListe(d.type, d.id, v)), h('span', {}, 'Dans ma liste')))),
    ...corps);
}

function poserVu(vu) {
  const cle = `tv/${F.d.id}`;
  modifier(cle, { ...creer(F.d, items[cle]), vu }, L.position(vu));
}

function blocSaison(s, nVus, total) {
  const { d } = F;
  const rangs = d.eps.flatMap((e, i) => (L.saisonDe(e) === s ? [i] : []));
  const [premier, dernier] = [rangs[0], rangs.at(-1)];
  const ouverte = F.ouvertes.has(s);
  const vus = Math.max(0, Math.min(nVus, dernier + 1) - premier);
  const nom = L.nomSaison(s);
  const bouton = h('button', { type: 'button', 'aria-expanded': ouverte }, nom, h('small', {}, `${vus} sur ${rangs.length} vus`));
  bouton.onclick = () => { if (ouverte) F.ouvertes.delete(s); else F.ouvertes.add(s); dessinerFiche(); };
  const toute = caseACocher(nVus > dernier, `${nom} entière vue`, async v => poserVu(v ? L.cocher(d, Math.min(dernier, total - 1)) : L.decocher(d, premier)));
  toute.disabled = premier >= total;
  return h('div', { className: 'saison' }, h('header', {}, toute, bouton),
    ouverte ? h('div', { className: 'episodes' }, ...rangs.map(i => {
      const e = d.eps[i];
      const sorti = i < total;
      const num = e.nu ?? (L.parAnnee(s) ? i + 1 : e.e);
      const c = caseACocher(i < nVus, `${nom}, épisode ${num} vu`, async v => poserVu(v ? L.cocher(d, i) : L.decocher(d, i)));
      c.disabled = !sorti;
      return h('label', { className: sorti ? 'case' : 'case avenir' }, c,
        h('span', {}, `${num}. ${e.nom || 'Épisode ' + num}`,
          e.date || e.nu ? h('small', {}, (e.nu ? `Épisode ${i + 1}${e.date ? ', ' : ''}` : '') + (!e.date ? '' : (sorti ? '' : 'À venir, ') + new Date(e.date + 'T12:00').toLocaleDateString('fr-FR'))) : null));
    })) : null);
}

/* ---------- Sauvegarde ---------- */

$('copier').onclick = async () => {
  const texte = JSON.stringify({ items });
  try { await navigator.clipboard.writeText(texte); toast('Sauvegarde copiée. Colle-la dans tes notes.'); }
  catch { $('sauvegarde').value = texte; $('sauvegarde').select(); toast('Copie le texte sélectionné.'); }
};

$('form-import').onsubmit = e => {
  e.preventDefault();
  let lus;
  try { lus = L.lireSauvegarde($('sauvegarde').value); } catch { return toast('Ce texte n’est pas une sauvegarde valide.'); }
  const avant = items;
  const poser = v => { items = v; enregistrer(); redessiner(); };
  poser({ ...items, ...lus });
  $('sauvegarde').value = '';
  toast(`${Object.keys(lus).length} titres restaurés`, () => poser(avant));
  rafraichir();
};

/* ---------- Navigation ---------- */

const defilement = {};
let ecran = '';

function redessiner() {
  if (ecran === 'liste') dessinerListe();
  if (ecran === 'avoir') dessinerAVoir();
  if (ecran === 'recherche') dessinerResultats();
  if (ecran === 'fiche') dessinerFiche();
}

function naviguer() {
  if (ecran) defilement[ecran] = scrollY;
  const [nom, type, id] = location.hash.slice(1).split('/');
  const fiche = nom === 'fiche' && L.idValide(type, id);
  ecran = fiche ? 'fiche' : ['avoir', 'recherche', 'reglages'].includes(nom) ? nom : 'liste';
  for (const s of document.querySelectorAll('main > section')) s.hidden = s.id !== ecran;
  for (const a of document.querySelectorAll('nav a, .rouage')) {
    if (a.hash === '#' + ecran) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  }
  if (fiche) ouvrirFiche(type, id);
  if (ecran === 'recherche') C.prechauffer();
  if (ecran === 'recherche' && !R.pret) lancerRecherche();
  redessiner();
  scrollTo(0, fiche ? 0 : defilement[ecran] || 0);
}

// Bouton retour d'Android (voir MainActivity.java) : false = fermer l'appli.
window.retour = () => {
  if (ecran === 'liste') return false;
  if (ecran === 'fiche') history.back(); else location.hash = '#liste';
  return true;
};

let attente;
$('q').oninput = () => { clearTimeout(attente); attente = setTimeout(lancerRecherche, 600); };
$('form-recherche').onsubmit = e => { e.preventDefault(); clearTimeout(attente); $('q').blur(); lancerRecherche(); };
$('plus').onclick = () => { R.montres += PAGE; dessinerResultats(); };
addEventListener('hashchange', naviguer);
naviguer();
rafraichir();
$('installer').hidden = !!window.Capacitor || matchMedia('(display-mode: standalone)').matches;
navigator.storage?.persist?.();
if ('serviceWorker' in navigator && !window.Capacitor) navigator.serviceWorker.register('sw.js');
