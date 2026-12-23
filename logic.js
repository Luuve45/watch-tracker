// Règles pures (sans écran ni réseau), testées par test/logic.test.mjs.

export const DEBUT = '2000-01-01';
export const aujourdhui = () => new Date().toLocaleDateString('sv-SE'); // AAAA-MM-JJ, heure locale

// Film : date de sortie. Série : diffusée depuis 2000, même si elle a commencé avant (One Piece, 1999).
export const depuis2000 = (debut, fin) => !!debut && (debut >= DEBUT.slice(0, debut.length) || (fin !== undefined && (!fin || fin >= DEBUT)));

// Une série = { fini, eps: [{ s, e, nom, date }] }, épisodes dans l'ordre de diffusion.
export function totalDiffuse(d, jour = aujourdhui()) {
  if (d.fini) return d.eps.length;
  return d.eps.findLastIndex(x => x.date && x.date <= jour) + 1;
}

// La progression est UNE position : tout ce qui précède est vu. n = nombre d'épisodes vus.
// sa et nu (vraie saison, numéro dans la saison) ne servent qu'à l'affichage : voir rangerParSaison.
const affichage = ep => (ep.sa ? { sa: ep.sa, nu: ep.nu } : {});
export const cocher = (d, i) => ({ s: d.eps[i].s, e: d.eps[i].e, n: i + 1, ...affichage(d.eps[i]) });

// Décocher l'épisode i ramène juste avant lui.
export const decocher = (d, i) => (i > 0 ? cocher(d, i - 1) : null);

// Si le catalogue ajoute ou retire des épisodes, on retrouve la position par saison et numéro.
export function recaler(d, vu) {
  if (!vu) return null;
  const i = d.eps.findLastIndex(x => x.s < vu.s || (x.s === vu.s && x.e <= vu.e));
  return i < 0 ? vu : { s: vu.s, e: vu.e, n: i + 1, ...affichage(d.eps[i]) };
}

// TVmaze range certaines longues séries par année (One Piece). Les vraies saisons viennent d'une autre source,
// reportées par date de diffusion. Au moindre doute, on garde les années.
export function rangerParSaison(eps, autres) {
  const ref = autres.filter(x => x.season > 0 && x.season < 1900 && x.released);
  if (!eps.some(x => parAnnee(x.s)) || ref.length < eps.length * 0.8) return eps;
  const debuts = new Map();
  for (const x of ref) {
    const j = x.released.slice(0, 10);
    if (!(debuts.get(x.season) <= j)) debuts.set(x.season, j);
  }
  const saisons = [...debuts].sort((a, b) => a[0] - b[0]);
  if (saisons.some((x, i) => i && x[1] <= saisons[i - 1][1])) return eps;
  let k = 0;
  let nu = 0;
  return eps.map(ep => {
    // un jour de marge : les deux sources n'ont pas le même fuseau horaire
    const jour = ep.date && new Date(Date.parse(ep.date) + 86400000).toISOString().slice(0, 10);
    while (jour && k + 1 < saisons.length && saisons[k + 1][1] <= jour) { k++; nu = 0; }
    return { ...ep, sa: saisons[k][0], nu: ++nu };
  });
}

export function statut(item) {
  if (item.type === 'movie') return item.vu ? 'fini' : 'avoir';
  if (!item.vu) return 'avoir';
  return item.vu.n >= item.total ? 'fini' : 'encours';
}

// Certaines séries très longues (One Piece) sont rangées par année et non par saison.
export const parAnnee = s => s > 1900;
export const saisonDe = ep => ep.sa ?? ep.s;
export const nomSaison = s => (parAnnee(s) ? `Année ${s}` : `Saison ${s}`);

export function position(vu) {
  if (!vu) return 'Pas commencé';
  if (vu.sa) return `Vu jusqu’à S${vu.sa} É${vu.nu} (épisode ${vu.n})`;
  return parAnnee(vu.s) ? `Vu jusqu’à l’épisode ${vu.n}` : `Vu jusqu’à S${vu.s} É${vu.e}`;
}

export const simplifier = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

// « closer » doit trouver « The Closer » : l'article du début ne compte pas.
export const sansArticle = s => s.replace(/^(the|a|an|le|la|les|l|un|une) (?=.)/, '');

// 0 : titre exact, 1 : commence pareil, 2 : le reste.
export function rang(q, x) {
  const s = sansArticle(simplifier(q));
  const noms = [x.titre, x.original || ''].map(t => sansArticle(simplifier(t)));
  return noms.includes(s) ? 0 : noms.some(n => n.startsWith(s)) ? 1 : 2;
}
export const trier = (q, liste) => liste.map(x => [rang(q, x), x]).sort((a, b) => a[0] - b[0]).map(x => x[1]);

export function contientTout(q, x) {
  const mots = `${simplifier(x.titre)} ${simplifier(x.original || '')}`.split(' ');
  return simplifier(q).split(' ').every(m => mots.some(n => n.startsWith(m)));
}

const AFFICHE = /^https:\/\/(static\.tvmaze\.com|images\.metahub\.space)\/[\w./-]+$/;
const ID = { tv: /^\d+$/, movie: /^tt\d+$/ };
export const idValide = (type, id) => !!ID[type] && ID[type].test(id);

const entier = (x, min = 0) => Number.isInteger(x) && x >= min;

// Sauvegarde collée par l'utilisateur : on ne garde que ce qui a la bonne forme.
export function lireSauvegarde(texte) {
  const brut = JSON.parse(texte);
  if (!brut || typeof brut.items !== 'object' || !brut.items) throw new Error('format');
  const items = {};
  for (const x of Object.values(brut.items)) {
    if (!x || !idValide(x.type, x.id) || typeof x.titre !== 'string') continue;
    const tv = x.type === 'tv';
    const v = x.vu;
    items[`${x.type}/${x.id}`] = {
      id: x.id,
      type: x.type,
      cat: ['films', 'series', 'animes'].includes(x.cat) ? x.cat : (tv ? 'series' : 'films'),
      titre: x.titre.slice(0, 300),
      annee: String(x.annee || '').slice(0, 4),
      poster: AFFICHE.test(x.poster) ? x.poster : null,
      total: entier(x.total) ? x.total : 0,
      vu: tv ? (v && entier(v.s, 1) && entier(v.e) && entier(v.n) ? { s: v.s, e: v.e, n: v.n } : null) : v === true,
      ajout: entier(x.ajout) ? x.ajout : 0,
      maj: 0,
    };
  }
  if (!Object.keys(items).length) throw new Error('vide');
  return items;
}
