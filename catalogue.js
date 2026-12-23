// Catalogues gratuits et sans clé : TVmaze (séries, animés), Cinemeta (films), et l'index embarqué titres.json.
import { distance } from './index-titres.js';
import { contientTout, depuis2000, parAnnee, rang, rangerParSaison, simplifier, trier } from './logic.js';

const TV = 'https://api.tvmaze.com/';
const FILMS = 'https://v3-cinemeta.strem.io/';

async function lire(url, ms = 12000) {
  let r;
  try { r = await fetch(url, { signal: AbortSignal.timeout(ms) }); }
  catch { throw new Error('Pas de réponse du catalogue. Vérifie internet et réessaie.'); }
  if (r.status === 429) throw new Error('Trop de demandes d’un coup. Réessaie dans quelques secondes.');
  if (!r.ok) throw new Error('Le catalogue ne répond pas correctement. Réessaie plus tard.');
  return r.json();
}

export const serie = x => ({
  type: 'tv', id: String(x.id), titre: x.name, original: x.name, annee: (x.premiered || '').slice(0, 4),
  cat: x.genres.includes('Anime') || (x.type === 'Animation' && x.language === 'Japanese') ? 'animes' : 'series',
  poster: x.image?.medium || null, imdb: x.externals?.imdb || null,
  debut: x.premiered, fin: x.ended,
});

export const film = x => ({
  type: 'movie', id: x.id, titre: x.name, original: x.name, annee: String(x.releaseInfo || '').slice(0, 4),
  cat: 'films', poster: `https://images.metahub.space/poster/small/${x.id}/img`, imdb: x.id,
});

export const garder = x => depuis2000(x.type === 'tv' ? x.debut : x.annee, x.type === 'tv' ? x.fin : undefined);

/* Index embarqué, interrogé dans ouvrier.js */
let ouvrier;
let numero = 0;
const attentes = new Map();
function demander(message) {
  if (!ouvrier) {
    ouvrier = new Worker('ouvrier.js', { type: 'module' });
    ouvrier.onmessage = ({ data: { n, r } }) => { attentes.get(n)(r); attentes.delete(n); };
    // Index illisible : la recherche en ligne continue de fonctionner seule.
    ouvrier.onerror = () => { for (const ok of attentes.values()) ok(null); attentes.clear(); ouvrier = null; };
  }
  return new Promise(ok => { attentes.set(++numero, ok); ouvrier.postMessage({ n: numero, ...message }); });
}
export const prechauffer = () => { demander({ q: '' }); };
const embarque = (type, id) => demander({ cle: `${type}/${id}` });

// Titre français et catégorie viennent de l'index quand il connaît le titre.
async function completer(x) {
  const c = await embarque(x.type, x.id);
  return c ? { ...x, titre: c.titre, original: c.original, cat: c.cat, annee: c.annee || x.annee } : x;
}

// Le titre commence comme la recherche, à une ou deux fautes près.
function proche(q, x) {
  const s = simplifier(q).replaceAll(' ', '');
  return [x.titre, x.original].some(t => distance(s, simplifier(t).replaceAll(' ', '').slice(0, s.length), 2) <= 2);
}

// L'index répond d'abord (fautes tolérées, hors ligne), puis les catalogues en ligne ajoutent ce qui lui manque.
export async function chercher(q, afficher) {
  const e = encodeURIComponent(q);
  const reseau = Promise.allSettled([
    lire(`${TV}search/shows?q=${e}`), lire(`${FILMS}catalog/movie/top/search=${e}.json`),
  ]);
  const locaux = await demander({ q }) || [];
  if (locaux.length) afficher(locaux);
  const [tv, films] = await reseau;
  if (!locaux.length && tv.status === 'rejected' && films.status === 'rejected') throw tv.reason;
  const vus = new Set(locaux.map(x => `${x.type}/${x.id}`));
  const enLigne = [
    ...(tv.value || []).map(x => serie(x.show)),
    ...(films.value?.metas || []).filter(x => /^tt\d+$/.test(x.id)).map(film),
  ].filter(x => garder(x) && !vus.has(`${x.type}/${x.id}`));
  const exact = locaux.some(x => rang(q, x) === 0);
  const ajouts = (await Promise.all(enLigne.map(completer))).filter(x => !exact || contientTout(q, x));
  // Titre sûr dans l'index : les ajouts vont à la fin. Sinon (titre japonais, surnom...) on alterne les deux sources.
  const sur = locaux.length && proche(q, locaux[0]);
  const melange = sur ? [...locaux, ...ajouts] : Array.from({ length: Math.max(locaux.length, ajouts.length) }, (_, i) => [locaux[i], ajouts[i]]).flat().filter(Boolean);
  return {
    trouves: trier(q, melange),
    partiel: tv.status === 'rejected' || films.status === 'rejected',
  };
}

let liste;
export const populaires = () => (liste ??= lire('populaires.json').catch(e => { liste = null; throw e; }));

async function charger(type, id) {
  if (type === 'tv') {
    const x = await lire(`${TV}shows/${id}?embed=episodes`);
    let eps = x._embedded.episodes.map(e => ({ s: e.season, e: e.number, nom: e.name, date: e.airdate || null })).filter(e => e.e != null);
    const imdb = x.externals?.imdb;
    if (/^tt\d+$/.test(imdb) && eps.some(e => parAnnee(e.s))) {
      const r = await lire(`${FILMS}meta/series/${imdb}.json`).catch(() => null);
      eps = rangerParSaison(eps, r?.meta?.videos || []);
    }
    return completer({ ...serie(x), fini: x.status === 'Ended', eps });
  }
  const [rep, connu] = await Promise.allSettled([lire(`${FILMS}meta/movie/${id}.json`), embarque(type, id)]);
  const meta = rep.value?.meta;
  if (meta?.id) return completer({ ...film(meta), duree: meta.runtime || '' });
  if (connu.value) return connu.value; // film connu de l'index mais pas de Cinemeta, ou hors ligne
  throw rep.reason || new Error('Ce film n’est pas dans le catalogue.');
}

const memo = new Map();
export function details(type, id) {
  const cle = `${type}/${id}`;
  if (!memo.has(cle)) {
    const p = charger(type, id);
    memo.set(cle, p);
    p.catch(() => memo.delete(cle));
    setTimeout(() => memo.delete(cle), 3600000); // au-delà d'une heure, on redemande les nouveaux épisodes
  }
  return memo.get(cle);
}
