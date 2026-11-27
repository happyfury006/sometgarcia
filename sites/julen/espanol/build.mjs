// ¡Vamos! : l'appli d'entraînement à l'espagnol, publiée à une adresse non listée du portfolio
// (julen.sometgarcia.fr/<CHEMIN>/). Aucun lien n'y mène depuis le site, elle n'est pas dans
// le sitemap, et ses pages demandent aux moteurs de recherche de ne pas l'indexer.
// Appelé par sites/julen/build.mjs.
import { readFileSync, writeFileSync, mkdirSync, cpSync } from "node:fs";
import { join } from "node:path";
import { empreinte, empreinteFichier } from "../../../commun/outils.mjs";

export const CHEMIN = "vamos-7k2q";

const ROOT = new URL(".", import.meta.url).pathname;
const lire = (f) => JSON.parse(readFileSync(join(ROOT, "content", f), "utf8"));

export default function construireEspanol(DIST) {
  const cible = join(DIST, CHEMIN);
  mkdirSync(cible, { recursive: true });
  cpSync(join(ROOT, "app"), cible, { recursive: true });
  // la base partagée avec le panneau d'administration (servie nulle part : voir .htaccess)
  cpSync(join(ROOT, "../../../commun/donnees.php"), join(cible, "_donnees.php"));

  // Toutes les données dans un seul fichier, chargé au démarrage
  const donnees = JSON.stringify({
    vocabulaire: lire("vocabulaire.json"),
    verbes: lire("verbes.json"),
    exercices: lire("exercices.json"),
    textes: lire("textes.json"),
  });
  writeFileSync(join(cible, "data.json"), donnees);

  // Empreintes dans les adresses : une nouvelle version n'est jamais masquée par le cache
  const page = readFileSync(join(ROOT, "app/index.html"), "utf8")
    .replace('href="style.css"', `href="style.css?v=${empreinteFichier(join(ROOT, "app/style.css"))}"`)
    .replace('src="app.js"', `src="app.js?v=${empreinteFichier(join(ROOT, "app/app.js"))}"`)
    .replace("</title>", `</title>\n<meta name="donnees" content="data.json?v=${empreinte(donnees)}">`);
  writeFileSync(join(cible, "index.html"), page);

  // Pas d'indexation, même si l'adresse fuitait ; le manifeste avec le bon type
  writeFileSync(join(cible, ".htaccess"), `# Appli d'entraînement à l'espagnol : adresse non listée, à ne pas indexer
<IfModule mod_headers.c>
  Header always set X-Robots-Tag "noindex, nofollow"
</IfModule>
# Seul enregistrer.php s'exécute : la bibliothèque _donnees.php n'est pas accessible
<FilesMatch "^_">
  Require all denied
</FilesMatch>
AddType application/manifest+json .webmanifest
AddType application/json .json
<IfModule mod_expires.c>
  ExpiresByType application/json "access plus 0 seconds"
</IfModule>
`);

  const { vocabulaire, exercices } = JSON.parse(donnees);
  return {
    chemin: `/${CHEMIN}/`,
    mots: vocabulaire.themes.reduce((n, t) => n + t.mots.length, 0),
    exercices: exercices.series.reduce((n, s) => n + s.items.length, 0),
  };
}
