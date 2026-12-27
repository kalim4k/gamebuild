/* Les places des 3 formules de /offres, lues sur Chariow.

   Le nombre de places de chaque formule, c'est la « Limite de ventes » du
   produit sur Chariow (boutique IA TOOL, produits dans OFFRES de
   _membres.mjs). Chariow donne quantity.total (les places), quantity.sold
   et quantity.remaining (les places restantes, prises telles quelles ; à
   défaut, total − ventes). Quand il n'en reste plus, Chariow bloque l'achat ;
   la page affiche « Complet ». Le prix vient aussi de Chariow : quand le
   prix y change (l'accompagnement passe à 6 000 F après ses 10 places),
   la page suit toute seule.

   Sans clé, ou si Chariow ne répond pas : 503, et la page n'affiche
   aucun nombre. Jamais un chiffre inventé. Vercel garde la réponse
   30 secondes. */

import { OFFRES } from "./_membres.mjs";

async function lis(id, cle) {
  const rep = await fetch("https://api.chariow.com/v1/products/" + id, {
    headers: { Authorization: "Bearer " + cle, Accept: "application/json" },
    signal: AbortSignal.timeout(5000)
  });
  if (!rep.ok) throw new Error("Chariow a répondu " + rep.status + " pour " + id);
  const { data } = await rep.json();
  const prix = data && data.pricing && data.pricing.current_price && data.pricing.current_price.value;
  const q = data && data.quantity ? data.quantity : null;
  const quantite = q && Number.isFinite(q.total) ? q.total : q && Number.isFinite(q.value) ? q.value : null;
  /* Avec une quantité, Chariow donne les ventes exactes dans quantity.sold. */
  const vendus = q && q.sold && Number.isFinite(q.sold.value) ? q.sold.value
    : data && data.sales_count && Number.isFinite(data.sales_count.value) ? data.sales_count.value : null;
  if (!Number.isFinite(prix)) throw new Error("prix illisible pour " + id);
  const reste = q && q.remaining && Number.isFinite(q.remaining.value) ? q.remaining.value : null;
  const restantes = reste != null ? Math.max(0, reste) : quantite != null && vendus != null ? Math.max(0, quantite - vendus) : null;
  return { prix, places: quantite, restantes };
}

export default async function handler(req, res) {
  if (req.method !== "GET") { res.status(405).json({ erreur: "GET seulement" }); return; }
  const cle = process.env.CHARIOW_API_KEY;
  const indisponible = () => {
    res.setHeader("Cache-Control", "no-store");
    res.status(503).json({ erreur: "Places indisponibles." });
  };
  if (!cle) { indisponible(); return; }
  try {
    const noms = Object.keys(OFFRES);
    const lus = await Promise.all(noms.map((f) => lis(OFFRES[f].produit, cle)));
    const corps = {};
    noms.forEach((f, i) => { corps[f] = lus[i]; });
    res.setHeader("Cache-Control", "public, s-maxage=30, stale-while-revalidate=60");
    res.status(200).json(corps);
  } catch (e) {
    console.error("offres-places:", e && e.message);
    indisponible();
  }
}
