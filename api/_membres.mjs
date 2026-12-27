/* Le nombre de membres du groupe, lu sur Chariow, et les places des bonus.
   Partagé par /api/places (la page /rejoindre) et /api/bonus (la page après
   achat). Le « _ » devant le nom : Vercel n'en fait pas une adresse.

   La clé CHARIOW_API_KEY n'a besoin que du droit products.read. */

export const PRODUIT = "prd_iiq2laak";
export const VENTES_AU_LANCEMENT = 171;  /* les ventes de l'ancien pack, avant le groupe */

/* L'ouverture en cours, à partir de OUVERTURE_DEPART membres, jusqu'à
   OUVERTURE_FIN. Le nombre de places vient de la QUANTITÉ du produit sur
   Chariow (stock total, ventes comprises) : places = quantité − ventes au
   moment de l'ouverture. Changer la quantité sur Chariow change le nombre de
   places (en une minute au plus). Seules les ventes réussies font baisser
   les places restantes : on n'utilise pas le « restant » de Chariow, qui
   bouge aussi avec les paiements en cours. OUVERTURE_PLACES ne sert que si
   Chariow n'a pas de quantité (illimitée). Quand il ne reste plus de place
   ou que la date passe : si OUVERTURE_APRES est un prix, le groupe reste
   ouvert et passe à ce prix (palier) ; s'il est null, /rejoindre et le
   diagnostic se ferment.
   Réouverture du 22/11/2026 : 3 500 F, à partir de 188 membres, jusqu'au
   mardi 24/11 à 23 h 59, heure de Lomé (UTC). 50 places vendues le 23/11 ;
   50 de plus le même jour, puis 4 500 F (palier), le groupe reste ouvert.
   OUVERTURE_PRIX : le prix de l'ouverture ; tant que Chariow affiche un autre
   prix, aucun compteur ne s'affiche (c'est le cas une fois passé au palier).
   OUVERTURE_PLACES à null : pas d'ouverture limitée (ni compteur ni fermeture). */
export const OUVERTURE_PLACES = null;   /* finie le 24/11 ; c'était 100 */
export const OUVERTURE_DEPART = 188;
export const OUVERTURE_FIN = "2026-11-24T23:59:00Z";
export const OUVERTURE_PRIX = 3500;
export const OUVERTURE_APRES = 4500;

/* Les bonus vont aux membres qui arrivent après BONUS_DEPART.
   BONUS_SUIT_OUVERTURE : chaque place de l'ouverture a ses bonus (leur nombre
   suit la quantité Chariow) ; sinon, seulement les BONUS_PLACES premiers.
   1re vague : 30 places à partir de 157 (15/11/2026). 2e vague : les places à
   3 500 F de la réouverture (22 et 23/11/2026), soit les 100 premiers après
   188 ; pas de bonus au palier de 4 500 F. BONUS_DEBUT : le début de la vague
   en cours, pour ne compter que ses séries de visuels. */
export const BONUS_SUIT_OUVERTURE = false;
export const BONUS_PLACES = 100;
export const BONUS_DEPART = 188;
export const BONUS_DEBUT = "2026-11-22T00:00:00Z";

/* La date limite est-elle passée ? (sans Chariow : sert aussi au diagnostic de l'IA) */
export function ouvertureTerminee(maintenant = Date.now()) {
  return OUVERTURE_PLACES != null && !!OUVERTURE_FIN && maintenant >= Date.parse(OUVERTURE_FIN);
}

/* Le groupe se ferme-t-il à la fin de l'ouverture ? Non s'il passe à un palier de prix. */
export const FERME_A_LA_FIN = OUVERTURE_APRES == null;

/* { places, prises, restantes, fin, terminee, apres } de l'ouverture en cours, ou null sans limite.
   quantite : la quantité totale du produit sur Chariow (null si illimitée).
   apres : le prix qui suit l'ouverture (null : le groupe ferme). */
export function ouvertureDe(membres, quantite = null) {
  if (OUVERTURE_PLACES == null) return null;
  const prises = Math.max(0, membres - OUVERTURE_DEPART);
  const places = Number.isFinite(quantite) ? Math.max(0, quantite - VENTES_AU_LANCEMENT - OUVERTURE_DEPART) : OUVERTURE_PLACES;
  return { places, prises: Math.min(prises, places), restantes: Math.max(0, places - prises), fin: OUVERTURE_FIN || null,
    terminee: ouvertureTerminee(), apres: OUVERTURE_APRES };
}

/* { prix, membres, quantite } ou null si Chariow ne répond pas.
   quantite : la quantité totale du produit (ventes comprises), ou null si illimitée. */
export async function lisProduit() {
  const cle = process.env.CHARIOW_API_KEY;
  if (!cle) return null;
  const rep = await fetch("https://api.chariow.com/v1/products/" + PRODUIT, {
    headers: { Authorization: "Bearer " + cle, Accept: "application/json" },
    signal: AbortSignal.timeout(5000)
  });
  if (!rep.ok) { console.error("membres: Chariow a répondu", rep.status); return null; }
  const { data } = await rep.json();
  const prix = data && data.pricing && data.pricing.current_price && data.pricing.current_price.value;
  /* sales_count disparaît si le compteur est masqué sur la boutique. */
  const vendus = data && data.sales_count ? data.sales_count.value : data && data.quantity ? data.quantity.sold.value : null;
  if (!Number.isFinite(prix) || !Number.isFinite(vendus)) return null;
  const q = data && data.quantity ? data.quantity.value : null;
  return { prix, membres: Math.max(0, vendus - VENTES_AU_LANCEMENT), quantite: Number.isFinite(q) ? q : null };
}

/* ══════════════ Le dernier lancement de 2026 ══════════════
   Les portes ferment le samedi 12/12 à 23 h 59, rouvrent le mercredi 16/12
   à 13 h et le lancement finit le dimanche 20/12 à 23 h 59 (heure de Lomé,
   UTC). Pendant le lancement, le groupe est à LANCEMENT.prix ; ensuite, il
   passe à LANCEMENT.apres. Le prix ne change pas tout seul sur Chariow :
   c'est à faire à la main à la fin, et la page attend le nouveau prix.
   Mêmes dates dans rejoindre.html (LANCEMENT) et diagnostic.html.

   Les bonus diminuent par paliers de places (PALIERS) : les 50 premiers ont
   tous les bonus, les 50 suivants en ont moins, etc. Chaque palier garde
   une partie des bonus du précédent. Le rang d'un membre = les membres
   comptés par Chariow moins ceux du moment de l'ouverture (le « départ »).
   Le départ est relevé dans la base (table reglages) au premier passage
   après l'ouverture, puis ne bouge plus ; LANCEMENT_DEPART le force à la
   main si besoin. */
export const LANCEMENT = {
  id: "2026-12",
  fermeture: "2026-12-12T23:59:00Z",
  ouverture: "2026-12-16T13:00:00Z",
  fin: "2026-12-20T23:59:00Z",
  prix: 4500,
  apres: 6000
};
export const LANCEMENT_DEPART = null;
/* a : la dernière place du palier. Les bonus, dans l'ordre de la page après achat.
   Plus d'e-book « Attirer des joueurs » (tous les membres l'ont déjà), ni de
   Jouable à 2 000 F (une promotion de 24 h que Kalim lance quand il veut,
   pour tous), ni de relecture en vocal (07/12/2026). Trois cadeaux en plus
   le même jour : le jeu de Noël prêt à publier (jeu), l'e-book « Attirer des
   joueurs avec Facebook » (facebook) et le guide « Mon jeu ne marche pas »
   (depannage). */
export const PALIERS = [
  { a: 50,  bonus: ["guide", "jeu", "fetes", "facebook", "depannage", "visuels"] },
  { a: 100, bonus: ["guide", "facebook", "fetes", "depannage"] },
  { a: 150, bonus: ["fetes", "depannage"] }
];
/* Les bonus restent ouverts 3 h après la fin : pour qui a payé à 23 h 58
   et ouvre la page après achat un peu plus tard. */
export const RETARD_BONUS = 3 * 3600e3;

export function phaseLancement(t = Date.now()) {
  if (t < Date.parse(LANCEMENT.fermeture)) return "avant";
  if (t < Date.parse(LANCEMENT.ouverture)) return "ferme";
  if (t < Date.parse(LANCEMENT.fin)) return "ouvert";
  return "fini";
}

/* L'indice du palier de la place n (1 = la première), ou -1 après le dernier. */
export function palierDe(n) { return PALIERS.findIndex((p) => n <= p.a); }

/* Le nombre de places qui reçoivent ce bonus (les paliers s'emboîtent). */
export function placesAvec(bonus) {
  let n = 0;
  for (const p of PALIERS) if (p.bonus.includes(bonus)) n = p.a;
  return n;
}

let depart = LANCEMENT_DEPART;
/* Les membres au moment de l'ouverture : relevés une fois, au premier
   passage après l'ouverture. null avant l'ouverture ou sans base. */
export async function departLancement(sql, membres, t = Date.now()) {
  if (depart != null) return depart;
  if (!sql || t < Date.parse(LANCEMENT.ouverture)) return null;
  const cle = "lancement-" + LANCEMENT.id + "-depart";
  if (Number.isFinite(membres)) {
    await sql`INSERT INTO reglages (cle, valeur) VALUES (${cle}, ${String(membres)}) ON CONFLICT (cle) DO NOTHING`;
  }
  const [r] = await sql`SELECT valeur FROM reglages WHERE cle = ${cle}`;
  const n = r ? parseInt(r.valeur, 10) : NaN;
  if (Number.isFinite(n)) depart = n;
  return depart;
}

/* Ce que /api/places dit du lancement. p : ce que renvoie lisProduit (ou null).
   prises : les places prises depuis l'ouverture ; palier : celui de la
   prochaine place (-1 : plus de bonus). */
export async function lancementDe(p, sql, t = Date.now()) {
  const phase = phaseLancement(t);
  const l = {
    phase, fermeture: LANCEMENT.fermeture, ouverture: LANCEMENT.ouverture, fin: LANCEMENT.fin,
    prix: LANCEMENT.prix, apres: LANCEMENT.apres,
    paliers: PALIERS.map((x, i) => ({ de: i ? PALIERS[i - 1].a + 1 : 1, a: x.a, bonus: x.bonus })),
    prises: null, palier: null
  };
  if ((phase === "ouvert" || phase === "fini") && p) {
    const d = await departLancement(sql, p.membres, t).catch((e) => { console.error("lancement: départ", e && e.message); return null; });
    if (d != null) { l.prises = Math.max(0, p.membres - d); l.palier = palierDe(l.prises + 1); }
  }
  return l;
}

/* Les places des bonus. p : ce que renvoie lisProduit (membres et quantité).
   prises peut dépasser places : c'est ce qui ferme les bonus. */
export function bonusDe(p) {
  const prises = Math.max(0, p.membres - BONUS_DEPART);
  const o = BONUS_SUIT_OUVERTURE ? ouvertureDe(p.membres, p.quantite) : null;
  const places = o ? o.places : BONUS_PLACES;
  return { places, prises, restantes: Math.max(0, places - prises) };
}

/* ══════════════ Les 3 formules de la page /offres ══════════════
   La pub de vente directe (fin décembre 2026) : le visiteur choisit sa
   formule, sans passer par la chaîne.
   - formations (2 000 F) : la plateforme des membres (vidéos et assistant IA) ;
   - bonus (3 500 F)      : en plus, tous les bonus (BONUS_OFFRES) ;
   - groupe (4 500 F)     : en plus, le groupe d'accompagnement.
   produit : l'identifiant Chariow (prd_...) du produit de la boutique
   IA TOOL (créés le 27/12), le même que dans offres.html. Après le paiement,
   Chariow redirige vers la page de la formule (acces-offres.html, ses
   3 adresses sont dans vercel.json).
   Les accès aux bonus des formules ont le palier PALIER_OFFRES dans
   bonus_acces. Leurs séries de visuels ne dépassent pas les ventes des
   formules bonus et groupe (+ la marge de api/bonus.mjs) : il faut donc
   une quantité sur Chariow, ou le compteur de ventes visible (c'est le
   cas : « Nombre de ventes public » est sur Arrondi). */
export const OFFRES = {
  formations: { produit: "prd_xcq5xr87", prix: 2000 },
  bonus:      { produit: "prd_18h3fxgq", prix: 3500 },
  groupe:     { produit: "prd_ad8neby1", prix: 4500 }
};
export const PALIER_OFFRES = 90;
export const BONUS_OFFRES = ["visuels", "guide", "jeu", "facebook", "ebook", "depannage", "fetes"];

let cacheOffres = { t: 0, n: null };
/* Les ventes des formules qui ont les bonus (bonus et groupe), gardées 30 s.
   null si Chariow ne répond pas ou si les produits ne sont pas encore remplis. */
export async function ventesOffresBonus() {
  if (cacheOffres.n != null && Date.now() - cacheOffres.t < 30e3) return cacheOffres.n;
  const cle = process.env.CHARIOW_API_KEY;
  const ids = [OFFRES.bonus.produit, OFFRES.groupe.produit].filter(Boolean);
  if (!cle || !ids.length) return null;
  let n = 0;
  for (const id of ids) {
    const rep = await fetch("https://api.chariow.com/v1/products/" + id, {
      headers: { Authorization: "Bearer " + cle, Accept: "application/json" },
      signal: AbortSignal.timeout(5000)
    });
    if (!rep.ok) { console.error("offres: Chariow a répondu", rep.status, id); return null; }
    const { data } = await rep.json();
    const v = data && data.sales_count ? data.sales_count.value : data && data.quantity ? data.quantity.sold.value : null;
    if (!Number.isFinite(v)) return null;
    n += v;
  }
  cacheOffres = { t: Date.now(), n };
  return n;
}
