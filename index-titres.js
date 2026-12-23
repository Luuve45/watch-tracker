// Recherche dans l'index embarqué : titres français et anglais, fautes de frappe tolérées.
import { contientTout, rang, sansArticle, simplifier } from './logic.js';

// Distance de frappe : lettre ajoutée, oubliée, changée ou deux lettres inversées. Renvoie max + 1 si trop loin.
export function distance(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let avant2 = [];
  let avant = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const ligne = [i];
    let mini = i;
    for (let j = 1; j <= b.length; j++) {
      let c = Math.min(avant[j] + 1, ligne[j - 1] + 1, avant[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) c = Math.min(c, avant2[j - 2] + 1);
      ligne.push(c);
      if (c < mini) mini = c;
    }
    if (mini > max) return max + 1;
    avant2 = avant;
    avant = ligne;
  }
  return avant[b.length];
}

const tolerance = n => (n < 4 ? 0 : n < 8 ? 1 : 2);
const IMG = 'https://static.tvmaze.com/uploads/images/medium_portrait/';

function film([n, titre, autre, annee, , anime]) {
  const id = 'tt' + n;
  return { type: 'movie', id, titre, original: autre || titre, annee: String(annee), cat: anime ? 'animes' : 'films', poster: `https://images.metahub.space/poster/small/${id}/img` };
}
function serie([n, titre, autres, annee, , anime, img]) {
  return { type: 'tv', id: String(n), titre, original: autres.split('|')[0] || titre, annee: String(annee), cat: anime ? 'animes' : 'series', poster: img ? IMG + img : null };
}

export function construire({ films, series }) {
  const fiches = [...films.map(f => ({ f, faire: film })), ...series.map(f => ({ f, faire: serie }))];
  const cles = []; // un titre simplifié par langue
  const de = []; // numéro de la fiche de chaque titre
  const mots = new Map(); // mot -> titres qui le contiennent
  fiches.forEach(({ f }, n) => {
    for (const t of new Set([f[1], ...f[2].split('|')].map(simplifier))) {
      if (!t) continue;
      const k = cles.push(t) - 1;
      de.push(n);
      for (const m of new Set(t.split(' '))) { const l = mots.get(m); if (l) l.push(k); else mots.set(m, [k]); }
    }
  });
  const parId = new Map(fiches.map((x, n) => [x.faire === film ? 'movie/tt' + x.f[0] : 'tv/' + x.f[0], n]));

  function chercher(q, max = 60) {
    const s = simplifier(q);
    if (s.length < 2) return [];
    const court = sansArticle(s);
    const demande = [...new Set(s.split(' '))];
    const manquePermis = demande.length >= 3 ? 1 : 0;
    const points = new Map(); // titre -> [mots trouvés, coût]
    demande.forEach((m, rang) => {
      const tol = tolerance(m.length);
      const cout = new Map();
      for (const [mot, titres] of mots) {
        let c;
        if (mot === m) c = 0;
        else if (m.length >= 3 && mot.startsWith(m)) c = 0.4;
        else if (tol) { const d = distance(m, mot, tol); if (d > tol) continue; c = d; } else continue;
        for (const k of titres) if (!(cout.get(k) <= c)) cout.set(k, c);
      }
      for (const [k, c] of cout) {
        const p = points.get(k);
        if (p) { p[0]++; p[1] += c; } else if (rang <= manquePermis) points.set(k, [1, c]);
      }
    });
    const notes = new Map(); // fiche -> meilleure note (petite = bonne)
    const noter = (k, note) => {
      const n = de[k];
      const v = note - fiches[n].f[4] * 0.2; // à égalité, le plus connu d'abord
      if (!(notes.get(n) <= v)) notes.set(n, v);
    };
    for (const [k, [trouves, cout]] of points) {
      const manque = demande.length - trouves;
      if (manque > manquePermis) continue;
      const t = cles[k];
      const enTrop = Math.max(0, t.split(' ').length - demande.length);
      const nu = sansArticle(t);
      noter(k, t === s ? -3 : nu === court ? -2.7 : cout + manque * 2 + Math.min(enTrop, 6) * 0.15 - (nu.startsWith(court) ? 1 : 0));
    }
    // Mots collés ou mal coupés : « breakingbad », « spider man ».
    const colle = s.replaceAll(' ', '');
    if (colle.length >= 5) {
      const tol = tolerance(colle.length);
      const loin = Math.min(...[...notes.values()].slice(0, 5000), 9) > -1; // rien de vraiment proche jusqu'ici
      cles.forEach((t, k) => {
        if (!loin && t.length > colle.length + 6) return;
        const c = t.replaceAll(' ', '');
        if (c === colle) noter(k, t === s ? -3 : -1);
        else if (loin) { const d = distance(colle, c, tol); if (d <= tol) noter(k, d * 0.4 - 0.5); }
      });
    }
    const tous = [...notes].sort((a, b) => a[1] - b[1]).slice(0, max * 5).map(([n]) => fiches[n].faire(fiches[n].f));
    // Le titre tapé existe tel quel : inutile de proposer des titres qui lui ressemblent à une faute près.
    return (tous.some(x => rang(q, x) === 0) ? tous.filter(x => rang(q, x) === 0 || contientTout(q, x)) : tous).slice(0, max);
  }
  const trouver = cle => { const x = fiches[parId.get(cle)]; return x ? x.faire(x.f) : null; };
  return { chercher, trouver };
}
