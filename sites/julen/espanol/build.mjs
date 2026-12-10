// ¡Vamos! : l'appli d'entraînement à l'espagnol, publiée à une adresse non listée du portfolio
// (julen.sometgarcia.fr/<CHEMIN>/). Aucun lien n'y mène depuis le site, elle n'est pas dans
// le sitemap, et ses pages demandent aux moteurs de recherche de ne pas l'indexer.
// Appelé par sites/julen/build.mjs.
import { readFileSync, writeFileSync, mkdirSync, cpSync } from "node:fs";
import { join } from "node:path";
import { empreinte, empreinteFichier } from "../../../commun/outils.mjs";

const ROOT = new URL(".", import.meta.url).pathname;
const lire = (f) => JSON.parse(readFileSync(join(ROOT, "content", f), "utf8"));

// Réglages (content/reglages.json) : les valeurs absentes ou invalides retombent sur ces défauts
const DEFAUTS = {
  adresse: "vamos",
  nom: "¡Vamos!",
  accroche: "Un peu d'espagnol chaque jour, c'est ce qui marche le mieux.",
  information: "Tes réponses (justes ou fausses) et tes scores sont envoyés à ton professeur avec ton prénom, pour qu'il voie ce que tu as compris et ce qu'on doit revoir ensemble. Rien d'autre n'est envoyé.",
  rubriques: { vocabulaire: true, verbes: true, grammaire: true, lecture: true },
  seances: { revision: 20, test: 20, conjugaison: 15, familles: 15, formes: 15 },
  repetition: { intervalles: [0, 1, 2, 4, 8, 16, 32], seuilAcquis: 3 },
  bareme: { excellent: 16, bien: 10 },
};
const entier = (v, defaut, min, max) => (Number.isInteger(v) && v >= min && v <= max ? v : defaut);
const texte = (v, defaut) => (typeof v === "string" && v.trim() ? v.trim() : defaut);

export function lireReglages() {
  let r = {};
  try { r = lire("reglages.json"); } catch (e) { console.warn(`  ! reglages.json illisible (${e.message}) : valeurs par défaut`); }
  const d = DEFAUTS;
  const adresse = typeof r.adresse === "string" && /^[a-z0-9-]{2,40}$/.test(r.adresse) ? r.adresse : d.adresse;
  if (adresse !== r.adresse) console.warn(`  ! reglages.json : adresse invalide, « ${d.adresse} » utilisée`);
  const iv = r.repetition?.intervalles;
  const intervalles = Array.isArray(iv) && iv.length >= 2 && iv[0] === 0 && iv.every((n, i) => Number.isInteger(n) && n >= 0 && n <= 365 && (i === 0 || n >= iv[i - 1])) ? iv : d.repetition.intervalles;
  const excellent = entier(r.bareme?.excellent, d.bareme.excellent, 1, 20);
  return {
    adresse,
    nom: texte(r.nom, d.nom),
    accroche: texte(r.accroche, d.accroche),
    information: texte(r.information, d.information),
    rubriques: Object.fromEntries(Object.entries(d.rubriques).map(([k, v]) => [k, typeof r.rubriques?.[k] === "boolean" ? r.rubriques[k] : v])),
    seances: Object.fromEntries(Object.entries(d.seances).map(([k, v]) => [k, entier(r.seances?.[k], v, 1, 200)])),
    repetition: { intervalles, seuilAcquis: entier(r.repetition?.seuilAcquis, d.repetition.seuilAcquis, 1, intervalles.length - 1) },
    bareme: { excellent, bien: entier(r.bareme?.bien, d.bareme.bien, 0, excellent) },
  };
}

export const CHEMIN = lireReglages().adresse;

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
    reglages: lireReglages(),
  });
  writeFileSync(join(cible, "data.json"), donnees);

  // Empreintes dans les adresses : une nouvelle version n'est jamais masquée par le cache
  const R = lireReglages();
  const nomHtml = R.nom.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
  let page = readFileSync(join(ROOT, "app/index.html"), "utf8")
    .replace("<title>¡Vamos! · Espagnol</title>", `<title>${nomHtml}</title>`)
    .replace('content="¡Vamos!">', `content="${nomHtml}">`)
    .replace('id="titre">¡Vamos!</h1>', `id="titre">${nomHtml}</h1>`);
  for (const [rubrique, actif] of Object.entries(R.rubriques)) {
    if (!actif) page = page.replace(new RegExp(`\\s*<a href="#/${rubrique}" data-onglet[^\\n]*</a>`), "");
  }
  page = page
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

  // le manifeste porte le nom choisi
  const manifeste = JSON.parse(readFileSync(join(ROOT, "app/manifest.webmanifest"), "utf8"));
  manifeste.short_name = R.nom;
  manifeste.name = R.nom;
  writeFileSync(join(cible, "manifest.webmanifest"), JSON.stringify(manifeste, null, 2));

  const { vocabulaire, exercices } = JSON.parse(donnees);
  return {
    chemin: `/${CHEMIN}/`,
    mots: vocabulaire.themes.reduce((n, t) => n + t.mots.length, 0),
    exercices: exercices.series.reduce((n, s) => n + s.items.length, 0),
  };
}
