/* Prépare la base pour les notifications push (api/notifications.mjs) :
   crée les trois tables, puis les clés VAPID si elles n'existent pas encore.

   Les clés VAPID prouvent aux services de push (Google, Mozilla, Microsoft,
   Apple) que les notifications viennent bien de ce site. La clé privée vit
   seulement dans Neon (table reglages) : jamais dans le dépôt, qui est
   public, et ce script ne l'affiche pas. Ne pas la changer ensuite : tous
   les abonnements existants seraient perdus.

   Usage, depuis la racine du projet, avec DATABASE_URL dans .env.local :
     node scripts/init-notifications.mjs */

import { readFileSync, existsSync } from "node:fs";
import { neon } from "@neondatabase/serverless";
import { generateVAPIDKeys } from "web-push";

if (!process.env.DATABASE_URL && existsSync(".env.local")) {
  for (const ligne of readFileSync(".env.local", "utf8").split(/\r?\n/)) {
    const m = ligne.match(/^([A-Z_]+)=(.*)$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim().replace(/^"|"$/g, "");
  }
}
if (!process.env.DATABASE_URL) { console.error("DATABASE_URL manque."); process.exit(1); }
const sql = neon(process.env.DATABASE_URL);

await sql`CREATE TABLE IF NOT EXISTS reglages (
  cle     text PRIMARY KEY,
  valeur  text NOT NULL,
  maj_le  timestamptz NOT NULL DEFAULT now()
)`;
await sql`CREATE TABLE IF NOT EXISTS push_abonnes (
  endpoint  text PRIMARY KEY,
  p256dh    text NOT NULL,
  auth      text NOT NULL,
  page      text,
  echecs    int NOT NULL DEFAULT 0,
  cree_le   timestamptz NOT NULL DEFAULT now(),
  vu_le     timestamptz NOT NULL DEFAULT now()
)`;
await sql`CREATE TABLE IF NOT EXISTS push_envois (
  id             serial PRIMARY KEY,
  titre          text NOT NULL,
  texte          text NOT NULL,
  lien           text NOT NULL,
  test           boolean NOT NULL DEFAULT false,
  destinataires  int NOT NULL DEFAULT 0,
  recus          int NOT NULL DEFAULT 0,
  echecs         int NOT NULL DEFAULT 0,
  retires        int NOT NULL DEFAULT 0,
  clics          int NOT NULL DEFAULT 0,
  envoye_le      timestamptz NOT NULL DEFAULT now()
)`;

const deja = await sql`SELECT valeur FROM reglages WHERE cle = 'vapid_publique'`;
if (deja.length) {
  console.log("Tables prêtes. Les clés existent déjà, rien n'est changé.");
} else {
  const { publicKey, privateKey } = generateVAPIDKeys();
  await sql`INSERT INTO reglages (cle, valeur) VALUES ('vapid_privee', ${privateKey}), ('vapid_publique', ${publicKey})`;
  console.log("Tables prêtes. Clés créées. Clé publique : " + publicKey);
}
