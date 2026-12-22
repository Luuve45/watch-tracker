// Catalogues gratuits et sans clé : TVmaze (séries, animés), Cinemeta (films), Wikidata (titres français).
import { depuis2000, simplifier, trier } from './logic.js';

const TV = 'https://api.tvmaze.com/';
const FILMS = 'https://v3-cinemeta.strem.io/';
const WIKI = 'https://query.wikidata.org/sparql';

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

/* Titres français. Séries et animés : fichier embarqué. Films : Wikidata, en confort seulement (sinon titre original). */
let embarque;
const francais = () => (embarque ??= lire('francais.json').then(f => ({
  series: f.series,
  animes: new Set(f.animes),
  index: Object.entries(f.series).map(([id, titre]) => ({ id, titre, cle: simplifier(titre) })),
})).catch(() => { embarque = null; return { series: {}, animes: new Set(), index: [] }; }));

const connus = new Map();
export async function franciser(liste) {
  const f = await francais();
  const manque = [...new Set(liste.filter(x => x.type === 'movie').map(x => x.id))].filter(i => /^tt\d+$/.test(i) && !connus.has(i));
  if (manque.length) {
    const q = `SELECT ?i ?l WHERE { VALUES ?i { ${manque.map(i => `"${i}"`).join(' ')} } ?f wdt:P345 ?i; rdfs:label ?l. FILTER(LANG(?l) = "fr") }`;
    try {
      const r = await lire(`${WIKI}?format=json&query=${encodeURIComponent(q)}`, 5000);
      for (const i of manque) connus.set(i, null);
      for (const b of r.results.bindings) connus.set(b.i.value, b.l.value);
    } catch { /* titres originaux */ }
  }
  for (const x of liste) {
    x.titre = (x.type === 'tv' ? f.series[x.id] : connus.get(x.id)) || x.titre;
    if (x.type === 'movie' && f.animes.has(x.id)) x.cat = 'animes';
  }
  return liste;
}

// TVmaze ignore beaucoup de titres français (« Esprits criminels ») : on les retrouve dans le fichier embarqué.
async function seriesParTitreFrancais(q) {
  const s = simplifier(q);
  if (s.length < 2) return [];
  return trier(q, (await francais()).index.filter(x => x.cle.includes(s))).map(x => x.id);
}

export async function chercher(q) {
  const e = encodeURIComponent(q);
  const [tv, fr, films] = await Promise.allSettled([
    lire(`${TV}search/shows?q=${e}`), seriesParTitreFrancais(q), lire(`${FILMS}catalog/movie/top/search=${e}.json`),
  ]);
  if (tv.status === 'rejected' && films.status === 'rejected') throw tv.reason;
  const series = (tv.value || []).map(x => serie(x.show));
  const enPlus = (fr.value || []).filter(id => !series.some(s => s.id === id)).slice(0, 5);
  for (const r of await Promise.allSettled(enPlus.map(id => lire(`${TV}shows/${id}`)))) if (r.value) series.push(serie(r.value));
  const cine = (films.value?.metas || []).filter(x => /^tt\d+$/.test(x.id)).map(film);
  const melange = [];
  for (let i = 0; i < Math.max(series.length, cine.length); i++) melange.push(...[series[i], cine[i]].filter(Boolean));
  return {
    trouves: trier(q, await franciser(melange.filter(garder))),
    partiel: tv.status === 'rejected' || films.status === 'rejected',
  };
}

let liste;
export const populaires = () => (liste ??= lire('populaires.json').catch(e => { liste = null; throw e; }));

async function charger(type, id) {
  if (type === 'tv') {
    const x = await lire(`${TV}shows/${id}?embed=episodes`);
    const eps = x._embedded.episodes.map(e => ({ s: e.season, e: e.number, nom: e.name, date: e.airdate || null })).filter(e => e.e != null);
    return (await franciser([{ ...serie(x), fini: x.status === 'Ended', eps }]))[0];
  }
  const { meta } = await lire(`${FILMS}meta/movie/${id}.json`);
  if (!meta?.id) throw new Error('Ce film n’est pas dans le catalogue.');
  return (await franciser([{ ...film(meta), duree: meta.runtime || '' }]))[0];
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
