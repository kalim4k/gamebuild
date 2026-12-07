/* Les notifications push de la page de vente (/rejoindre).

   Le visiteur appuie sur « Recevoir les annonces » : son navigateur crée un
   abonnement (une adresse chez Google, Mozilla, Microsoft ou Apple, et deux
   clés). La page l'envoie ici et on le range dans Neon (push_abonnes).
   Kalim envoie ensuite une notification à tous depuis /notifier.

   Les clés VAPID sont dans Neon (table reglages), créées une fois par
   scripts/init-notifications.mjs. La clé privée ne va jamais dans le dépôt.

   Public :
     GET  /api/notifications                           { cle } : la clé publique
     POST { action: "abonner", abonnement, page }      range l'abonnement
     POST { action: "desabonner", endpoint }           le retire
     POST { action: "clic", id }                       compte un appui sur une notification
   Admin (ADMIN_MOT_DE_PASSE dans l'en-tête x-mdp, comme /api/stats) :
     GET  /api/notifications?resume=1                  { abonnes, jour, semaine, envois }
     POST { action: "envoyer", titre, texte, lien }    à tous les abonnés
     POST { action: "tester", titre, texte, lien, abonnement }  à ce seul téléphone

   Variables : DATABASE_URL, ADMIN_MOT_DE_PASSE. */

import { neon } from "@neondatabase/serverless";
import { timingSafeEqual } from "node:crypto";
import { sendNotification } from "web-push";

const sql = process.env.DATABASE_URL ? neon(process.env.DATABASE_URL) : null;
const SITE = "https://gamebuild-delta.vercel.app";
const PAR_LOT = 50;

function memeMotDePasse(donne, attendu) {
  if (!attendu) return false;
  const a = Buffer.from(String(donne || ""));
  const b = Buffer.from(attendu);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

/* On n'envoie qu'aux services de push connus : un abonnement inventé ne
   peut pas faire appeler une autre adresse par le serveur. */
const SERVICES = [
  /^fcm\.googleapis\.com$/,
  /^android\.googleapis\.com$/,
  /(^|\.)push\.services\.mozilla\.com$/,
  /\.notify\.windows\.com$/,
  /(^|\.)push\.apple\.com$/
];
function abonnementValide(a) {
  if (!a || typeof a.endpoint !== "string" || a.endpoint.length > 1000) return false;
  if (!a.keys || typeof a.keys.p256dh !== "string" || typeof a.keys.auth !== "string") return false;
  if (a.keys.p256dh.length > 200 || a.keys.auth.length > 100) return false;
  try {
    const u = new URL(a.endpoint);
    return u.protocol === "https:" && SERVICES.some(r => r.test(u.hostname));
  } catch (e) { return false; }
}

let vapid = null;
async function cles() {
  if (vapid) return vapid;
  const lignes = await sql`SELECT cle, valeur FROM reglages WHERE cle IN ('vapid_publique', 'vapid_privee')`;
  const m = Object.fromEntries(lignes.map(l => [l.cle, l.valeur]));
  if (!m.vapid_publique || !m.vapid_privee) throw new Error("Les clés des notifications manquent : lancer scripts/init-notifications.mjs.");
  vapid = { publicKey: m.vapid_publique, privateKey: m.vapid_privee };
  return vapid;
}

function texte(v, max) {
  return String(v || "").replace(/\r/g, "").trim().slice(0, max);
}
/* Le lien ouvert à l'appui : une page du site, ou une adresse https. */
function lien(v) {
  const l = String(v || "").trim();
  if (!l) return SITE + "/rejoindre";
  try {
    const u = new URL(l, SITE);
    return u.protocol === "https:" ? u.href : null;
  } catch (e) { return null; }
}

function pousse(a, message, k) {
  return sendNotification(
    { endpoint: a.endpoint, keys: { p256dh: a.p256dh, auth: a.auth } },
    JSON.stringify(message),
    {
      vapidDetails: { subject: SITE, publicKey: k.publicKey, privateKey: k.privateKey },
      TTL: 24 * 3600,      // un téléphone éteint la reçoit s'il se rallume dans les 24 h
      urgency: "high",     // arrive tout de suite, même en économie d'énergie
      timeout: 10000
    }
  );
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (!sql) { res.status(500).json({ erreur: "DATABASE_URL n'est pas configurée sur Vercel." }); return; }

  try {
    if (req.method === "GET") {
      if (req.query.resume) {
        if (!memeMotDePasse(req.headers["x-mdp"], process.env.ADMIN_MOT_DE_PASSE)) {
          res.status(401).json({ erreur: "Mot de passe incorrect." }); return;
        }
        const [compte] = await sql`
          SELECT count(*)::int AS abonnes,
                 count(*) FILTER (WHERE cree_le > now() - interval '1 day')::int  AS jour,
                 count(*) FILTER (WHERE cree_le > now() - interval '7 days')::int AS semaine
          FROM push_abonnes`;
        const envois = await sql`
          SELECT id, titre, texte, lien, test, destinataires, recus, echecs, retires, clics, envoye_le
          FROM push_envois ORDER BY id DESC LIMIT 20`;
        res.status(200).json({ ...compte, envois });
        return;
      }
      const k = await cles();
      res.setHeader("Cache-Control", "public, max-age=3600, s-maxage=86400");
      res.status(200).json({ cle: k.publicKey });
      return;
    }

    if (req.method !== "POST") { res.status(405).json({ erreur: "Méthode non permise." }); return; }

    let corps = req.body;
    if (typeof corps === "string") { try { corps = JSON.parse(corps); } catch (e) { corps = {}; } }
    corps = corps || {};
    const action = corps.action;

    if (action === "abonner") {
      const a = corps.abonnement;
      if (!abonnementValide(a)) { res.status(400).json({ erreur: "Abonnement invalide." }); return; }
      const page = texte(corps.page, 40) || null;
      await sql`
        INSERT INTO push_abonnes (endpoint, p256dh, auth, page)
        VALUES (${a.endpoint}, ${a.keys.p256dh}, ${a.keys.auth}, ${page})
        ON CONFLICT (endpoint) DO UPDATE
          SET p256dh = excluded.p256dh, auth = excluded.auth, echecs = 0, vu_le = now()`;
      res.status(200).json({ ok: true });
      return;
    }

    if (action === "desabonner") {
      if (typeof corps.endpoint === "string" && corps.endpoint.length <= 1000) {
        await sql`DELETE FROM push_abonnes WHERE endpoint = ${corps.endpoint}`;
      }
      res.status(200).json({ ok: true });
      return;
    }

    if (action === "clic") {
      const id = parseInt(corps.id, 10);
      if (id > 0) await sql`UPDATE push_envois SET clics = clics + 1 WHERE id = ${id}`;
      res.status(200).json({ ok: true });
      return;
    }

    if (action !== "envoyer" && action !== "tester") { res.status(400).json({ erreur: "Action inconnue." }); return; }

    /* ---------- L'envoi : réservé à Kalim ---------- */
    if (!memeMotDePasse(req.headers["x-mdp"], process.env.ADMIN_MOT_DE_PASSE)) {
      res.status(401).json({ erreur: "Mot de passe incorrect." }); return;
    }
    const titre = texte(corps.titre, 80);
    const message = texte(corps.texte, 240);
    const adresse = lien(corps.lien);
    if (!titre || !message) { res.status(400).json({ erreur: "Il faut un titre et un texte." }); return; }
    if (!adresse) { res.status(400).json({ erreur: "Le lien doit commencer par https://." }); return; }

    const k = await cles();
    const test = action === "tester";
    let cibles;
    if (test) {
      const a = corps.abonnement;
      if (!abonnementValide(a)) { res.status(400).json({ erreur: "Ce téléphone n'est pas abonné." }); return; }
      cibles = [{ endpoint: a.endpoint, p256dh: a.keys.p256dh, auth: a.keys.auth }];
    } else {
      cibles = await sql`SELECT endpoint, p256dh, auth FROM push_abonnes`;
      if (!cibles.length) { res.status(400).json({ erreur: "Personne n'est encore abonné." }); return; }
    }

    const [envoi] = await sql`
      INSERT INTO push_envois (titre, texte, lien, test, destinataires)
      VALUES (${titre}, ${message}, ${adresse}, ${test}, ${cibles.length})
      RETURNING id`;
    const charge = { id: envoi.id, titre, texte: message, lien: adresse };

    const recus = [], partis = [], rates = [];
    let erreurTest = "";
    for (let i = 0; i < cibles.length; i += PAR_LOT) {
      await Promise.all(cibles.slice(i, i + PAR_LOT).map(async a => {
        try {
          await pousse(a, charge, k);
          recus.push(a.endpoint);
        } catch (e) {
          // 404 et 410 : la personne s'est désabonnée ou a effacé ses données.
          if (e.statusCode === 404 || e.statusCode === 410) partis.push(a.endpoint);
          else rates.push(a.endpoint);
          if (test) erreurTest = (e.statusCode ? "Code " + e.statusCode + ". " : "") + (e.body || e.message || "");
        }
      }));
    }

    if (!test) {
      if (partis.length) await sql`DELETE FROM push_abonnes WHERE endpoint = ANY(${partis})`;
      if (rates.length) {
        await sql`UPDATE push_abonnes SET echecs = echecs + 1 WHERE endpoint = ANY(${rates})`;
        await sql`DELETE FROM push_abonnes WHERE echecs >= 5`;
      }
      if (recus.length) await sql`UPDATE push_abonnes SET echecs = 0 WHERE echecs > 0 AND endpoint = ANY(${recus})`;
    }
    await sql`
      UPDATE push_envois
      SET recus = ${recus.length}, echecs = ${rates.length}, retires = ${partis.length}
      WHERE id = ${envoi.id}`;

    res.status(200).json({
      id: envoi.id,
      destinataires: cibles.length,
      recus: recus.length,
      echecs: rates.length,
      retires: partis.length,
      erreur: erreurTest.slice(0, 300) || undefined
    });
  } catch (e) {
    console.error("notifications :", e);
    res.status(500).json({ erreur: "Erreur du serveur. Réessaie dans un instant." });
  }
}
