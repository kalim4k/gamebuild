/* POST /api/paiement : le paiement d'une des 3 formules de la page /offres.

   Même fonctionnement que la page de la Bible éthiopienne : le visiteur
   donne son prénom, son nom, son e-mail et son numéro sur la page, cette
   fonction crée le paiement sur Chariow (API, avec CHARIOW_API_KEY) et
   renvoie le lien de la page de paiement, déjà remplie. Après le paiement,
   Chariow le ramène sur la page des accès de sa formule (acces-offres.html).

   Corps : { formule: "formations"|"bonus"|"groupe", prenom, nom, email, pays, tel,
             utm_source?, utm_campaign?, fbclid? }
   Réponses : { etape: "paiement", url } ; { etape: "deja", message } ;
   422 { erreur } (infos à corriger) ; 503 ou 502 : la page envoie alors au
   lien de paiement direct de Chariow. Les produits se règlent dans OFFRES
   (_membres.mjs) : tant qu'un produit n'y est pas, sa formule répond 503. */

import { OFFRES } from "./_membres.mjs";

const BASE = "https://api.chariow.com/v1";
const SITE = "https://gamebuild-delta.vercel.app";
/* La page des accès de chaque formule (rewrites de vercel.json). */
const RETOUR = { formations: "/acces-3f7hwc", bonus: "/acces-7mj3xx", groupe: "/acces-2ovyvt" };
const PAYS = ["TG", "BJ", "CI", "SN", "BF", "ML", "NE", "CM", "GA", "CG", "CD", "CF", "TD", "MG", "GN", "FR", "BE", "CA", "US",
  "NG", "GH", "KE", "UG", "TZ", "ZM", "RW", "ZA", "SL", "GB"];

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") { res.status(405).json({ erreur: "POST seulement" }); return; }
  let b = req.body;
  if (typeof b === "string") { try { b = JSON.parse(b || "{}"); } catch { b = {}; } }
  b = b || {};

  const formule = String(b.formule || "");
  const offre = Object.prototype.hasOwnProperty.call(OFFRES, formule) ? OFFRES[formule] : null;
  if (!offre) { res.status(422).json({ erreur: "Choisis une formule." }); return; }
  const cle = process.env.CHARIOW_API_KEY;
  if (!cle || !offre.produit) { res.status(503).json({ erreur: "Paiement indisponible" }); return; }

  const prenom = String(b.prenom || "").trim().slice(0, 50), nom = String(b.nom || "").trim().slice(0, 50);
  const email = String(b.email || "").trim().toLowerCase().slice(0, 255), tel = String(b.tel || "").replace(/\D/g, "");
  const pays = String(b.pays || "").toUpperCase();
  if (!prenom || !nom || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || tel.length < 8 || !PAYS.includes(pays)) {
    res.status(422).json({ erreur: "Vérifie ton prénom, ton nom, ton e-mail et ton numéro." });
    return;
  }

  const corps = {
    product_id: offre.produit, email, first_name: prenom, last_name: nom,
    phone: { number: tel, country_code: pays },
    redirect_url: SITE + RETOUR[formule] + "?vente={sale_id}"
  };
  const ip = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim();
  if (ip) corps.customer_ip = ip;
  const meta = {};
  for (const k of ["utm_source", "utm_campaign", "fbclid"]) if (b[k]) meta[k] = String(b[k]).slice(0, 255);
  if (Object.keys(meta).length) corps.custom_metadata = meta;

  try {
    const r = await fetch(BASE + "/checkout", {
      method: "POST",
      headers: { Authorization: "Bearer " + cle, Accept: "application/json", "Content-Type": "application/json" },
      body: JSON.stringify(corps)
    });
    const j = await r.json().catch(() => ({}));
    const d = j && j.data;
    if ((r.status === 200 || r.status === 201) && d) {
      if (d.step === "payment" && d.payment && d.payment.checkout_url) { res.status(200).json({ etape: "paiement", url: d.payment.checkout_url }); return; }
      if (d.step === "already_purchased") { res.status(200).json({ etape: "deja", message: "Tu as déjà cette formule : retrouve tes accès dans l'e-mail reçu lors de ton achat." }); return; }
      if (d.step === "completed") { res.status(200).json({ etape: "termine", url: SITE + RETOUR[formule] }); return; }
    }
    const premiere = j && j.errors && Object.values(j.errors)[0];
    const msg = (premiere && premiere[0]) || (j && j.message) || "Paiement indisponible";
    console.error("paiement", r.status, JSON.stringify(j).slice(0, 300));
    res.status(r.status >= 400 && r.status < 500 ? 422 : 502).json({ erreur: msg });
  } catch (e) {
    console.error("paiement", e);
    res.status(502).json({ erreur: "Paiement indisponible" });
  }
}
