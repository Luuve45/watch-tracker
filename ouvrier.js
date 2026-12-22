// Cherche dans l'index à l'écart de l'écran, pour que l'appli ne se fige pas pendant la frappe.
import { construire } from './index-titres.js';

const index = fetch('titres.json').then(r => { if (!r.ok) throw new Error('index'); return r.json(); }).then(construire);
onmessage = async ({ data: { n, q, cle } }) => {
  try {
    const i = await index;
    postMessage({ n, r: cle ? i.trouver(cle) : i.chercher(q) });
  } catch { postMessage({ n, r: cle ? null : [] }); }
};
