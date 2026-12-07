/* Prépare la base pour les bonus (page après achat, api/bonus.mjs) :
   crée les trois tables, puis range le guide PDF (bonus 1) dans la base.

   Le guide est un produit payant : il ne va jamais dans le dépôt, qui est
   public. Il vit dans FORMATIONS/BONUS/ (exclu de git) et n'est servi que
   par /api/bonus, après vérification de l'achat.

   Usage, depuis la racine du projet, avec DATABASE_URL dans .env.local :
     node scripts/init-bonus.mjs                        tables seulement
     node scripts/init-bonus.mjs chemin/du.pdf          tables + guide
     node scripts/init-bonus.mjs chemin/du.pdf fetes    tables + un autre fichier (guide, fetes, ebook,
                                                        facebook, depannage, ou jeu pour le .html)
     node scripts/init-bonus.mjs --code-jouable CODE    le code de réduction Jouable du lancement */

import { readFileSync, existsSync } from "node:fs";
import { neon } from "@neondatabase/serverless";

if (!process.env.DATABASE_URL && existsSync(".env.local")) {
  for (const ligne of readFileSync(".env.local", "utf8").split(/\r?\n/)) {
    const m = ligne.match(/^([A-Z_]+)=(.*)$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].trim().replace(/^"|"$/g, "");
  }
}
if (!process.env.DATABASE_URL) { console.error("DATABASE_URL manque."); process.exit(1); }
const sql = neon(process.env.DATABASE_URL);

await sql`CREATE TABLE IF NOT EXISTS bonus_acces (
  vente_id  text PRIMARY KEY,
  rang      int,
  test      boolean NOT NULL DEFAULT false,
  jeu       jsonb,
  refaits   int NOT NULL DEFAULT 0,
  cree_le   timestamptz NOT NULL DEFAULT now(),
  vu_le     timestamptz NOT NULL DEFAULT now()
)`;
await sql`CREATE TABLE IF NOT EXISTS bonus_images (
  id        text PRIMARY KEY,
  vente_id  text NOT NULL,
  sorte     text NOT NULL,
  version   int NOT NULL DEFAULT 1,
  tache     text,
  etat      text NOT NULL DEFAULT 'attente',
  octets    bytea,
  type      text,
  cree_le   timestamptz NOT NULL DEFAULT now(),
  maj_le    timestamptz NOT NULL DEFAULT now()
)`;
/* Lancement de décembre 2026 : le palier de bonus de la place (vide pour novembre). */
await sql`ALTER TABLE bonus_acces ADD COLUMN IF NOT EXISTS palier smallint`;
/* Petits réglages : le départ du comptage du lancement, le code Jouable. */
await sql`CREATE TABLE IF NOT EXISTS reglages (
  cle     text PRIMARY KEY,
  valeur  text NOT NULL,
  maj_le  timestamptz NOT NULL DEFAULT now()
)`;
await sql`CREATE INDEX IF NOT EXISTS bonus_images_vente ON bonus_images (vente_id, sorte, version)`;
await sql`CREATE TABLE IF NOT EXISTS bonus_fichiers (
  nom     text PRIMARY KEY,
  octets  bytea NOT NULL,
  type    text NOT NULL,
  maj_le  timestamptz NOT NULL DEFAULT now()
)`;
console.log("Tables prêtes.");

if (process.argv[2] === "--code-jouable") {
  const code = (process.argv[3] || "").trim();
  if (!/^[\w-]{3,40}$/.test(code)) { console.error("Code invalide."); process.exit(1); }
  await sql`INSERT INTO reglages (cle, valeur) VALUES ('code-jouable', ${code})
            ON CONFLICT (cle) DO UPDATE SET valeur = EXCLUDED.valeur, maj_le = now()`;
  console.log("Code Jouable rangé :", code);
} else if (process.argv[2]) {
  const pdf = process.argv[2];
  const nom = process.argv[3] || "guide";
  if (!["guide", "fetes", "ebook", "facebook", "depannage", "jeu"].includes(nom)) { console.error("Nom inconnu :", nom); process.exit(1); }
  const octets = readFileSync(pdf);
  const type = /\.html?$/i.test(pdf) ? "text/html; charset=utf-8" : "application/pdf";
  await sql`INSERT INTO bonus_fichiers (nom, octets, type) VALUES (${nom}, ${octets}, ${type})
            ON CONFLICT (nom) DO UPDATE SET octets = EXCLUDED.octets, type = EXCLUDED.type, maj_le = now()`;
  const [r] = await sql`SELECT octet_length(octets) AS n FROM bonus_fichiers WHERE nom = ${nom}`;
  console.log("Fichier rangé :", nom, type, r.n, "octets.");
}
