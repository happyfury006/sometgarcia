// Extrait le vocabulaire et les verbes des cours d'espagnol (fichiers LaTeX) vers les
// données de l'appli d'entraînement : sites/julen/espanol/content/{vocabulaire,verbes}.json.
// Usage : node scripts/extraire-espagnol.mjs "<dossier cours espagnol>"
// À relancer quand vocabulaire.tex ou les verbes.tex changent. Les exercices de grammaire
// et les textes (content/exercices.json, content/textes.json) sont écrits à la main.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const SOURCE = process.argv[2];
if (!SOURCE) {
  console.error('Usage : node scripts/extraire-espagnol.mjs "<dossier cours espagnol>"');
  process.exit(1);
}
const CIBLE = new URL("../sites/julen/espanol/content/", import.meta.url).pathname;
const lire = (f) => readFileSync(join(SOURCE, f), "utf8");

// ---------- nettoyage du LaTeX ----------
const nettoyer = (s) => s
  .replace(/\$\\rightarrow\$/g, "→")
  .replace(/\\dots\{\}/g, "…").replace(/\\dots/g, "…")
  .replace(/\\(?:term|textit|textbf|emph|mbox)\{([^{}]*)\}/g, "$1")
  .replace(/\\textsuperscript\{([^{}]*)\}/g, "$1")
  .replace(/\\,/g, " ").replace(/~/g, " ")
  .replace(/---/g, "—").replace(/--/g, "–")
  .replace(/[{}]/g, "")
  .replace(/\s+/g, " ")
  .trim();

// Lit les arguments {…}{…} qui suivent une position, en respectant les accolades imbriquées
function argumentsApres(s, i, n) {
  const args = [];
  while (args.length < n) {
    while (s[i] === " " || s[i] === "\n") i++;
    if (s[i] !== "{") break;
    let profondeur = 0, debut = i + 1;
    for (; i < s.length; i++) {
      if (s[i] === "{") profondeur++;
      else if (s[i] === "}" && --profondeur === 0) break;
    }
    args.push(s.slice(debut, i));
    i++;
  }
  return { args, fin: i };
}
function toutes(s, commande, n) {
  const resultats = [];
  let i = 0;
  while ((i = s.indexOf(commande + "{", i)) !== -1) {
    const { args, fin } = argumentsApres(s, i + commande.length, n);
    resultats.push({ args, position: i });
    i = fin;
  }
  return resultats;
}
const sansCommentaires = (s) => s.split("\n").map((l) => l.replace(/(^|[^\\])%.*$/, "$1")).join("\n");

// ---------- vocabulaire ----------
const vocab = sansCommentaires(lire("vocabulaire.tex"));
const titres = Object.fromEntries(toutes(vocab, "\\fiche", 2).map(({ args: [titre, macro] }) => [macro.trim(), nettoyer(titre)]));
const themes = [];
for (const { args: [nom], position } of toutes(vocab, "\\newcommand", 1)) {
  if (!nom.startsWith("\\theme")) continue;
  const { args: [corps] } = argumentsApres(vocab, position + "\\newcommand".length + nom.length + 2, 1);
  const mots = toutes(corps, "\\mot", 2).map(({ args: [es, fr] }) => ({ es: nettoyer(es), fr: nettoyer(fr) }));
  if (!titres[nom]) throw new Error(`Thème sans fiche : ${nom}`);
  themes.push({ id: nom.replace("\\theme", "").toLowerCase(), titre: titres[nom], mots });
}
// ordre des fiches dans le document
const ordre = Object.keys(titres);
themes.sort((a, b) => ordre.indexOf(`\\theme${a.id[0].toUpperCase()}${a.id.slice(1)}`) - ordre.indexOf(`\\theme${b.id[0].toUpperCase()}${b.id.slice(1)}`));

// ---------- verbes ----------
const verbes = sansCommentaires(lire("les verbes.tex"));
const MACROS = {
  imperAR: (r) => ["aba", "abas", "aba", "ábamos", "abais", "aban"].map((t) => r + t),
  imperER: (r) => ["ía", "ías", "ía", "íamos", "íais", "ían"].map((t) => r + t),
  fut: (r) => ["é", "ás", "á", "emos", "éis", "án"].map((t) => r + t),
  subjA: (r) => ["a", "as", "a", "amos", "áis", "an"].map((t) => r + t),
  perf: (p) => ["he", "has", "ha", "hemos", "habéis", "han"].map((h) => `${h} ${p}`),
};
const formes = (s) => {
  const m = s.trim().match(/^\\(\w+)\{([^}]*)\}$/);
  if (m) {
    if (!MACROS[m[1]]) throw new Error(`Macro de conjugaison inconnue : ${m[1]}`);
    return MACROS[m[1]](m[2]);
  }
  const f = s.split("&").map((x) => nettoyer(x));
  if (f.length !== 6) throw new Error(`Conjugaison incomplète : ${s}`);
  return f.map((x) => (x === "—" ? null : x));
};
const tableaux = [];
const reVerbe = /\\begin\{verbe\}/g;
let m;
while ((m = reVerbe.exec(verbes))) {
  const { args, fin } = argumentsApres(verbes, m.index + m[0].length, 5);
  const corps = verbes.slice(fin, verbes.indexOf("\\end{verbe}", fin));
  const [inf, fr, gerondif, participe, imperatif] = args.map(nettoyer);
  const temps = {};
  for (const { args: [nom, f] } of toutes(corps, "\\temps", 2)) temps[nettoyer(nom)] = formes(f);
  tableaux.push({ inf: inf.toLowerCase(), fr, gerondif, participe, imperatif: imperatif === "—" ? null : imperatif, temps });
}

// Listes de \vb{…}{…}, rangées par sous-section (et par colonne colorée pour les verbes « botte »)
const listes = [];
let courante = null;
const reListe = /\\(sub)?section\{([^}]*)\}|\\color\{rouge\}\\textbf\{([^}]*)\}|\\vb\{/g;
let section = "";
while ((m = reListe.exec(verbes))) {
  if (m[2] !== undefined) {
    if (!m[1]) section = nettoyer(m[2]);
    courante = { titre: nettoyer(m[2]), section, verbes: [] };
    listes.push(courante);
  } else if (m[3] !== undefined) {
    courante = { titre: `${courante.titre.split(" (")[0]} (${nettoyer(m[3])})`, section, verbes: [], groupe: nettoyer(m[3]) };
    listes.push(courante);
  } else {
    const { args: [es, fr], fin } = argumentsApres(verbes, m.index + 3, 2);
    reListe.lastIndex = fin;
    const nom = nettoyer(es);
    courante.verbes.push({ es: nom.replace(/\*$/, ""), fr: nettoyer(fr), ...(nom.endsWith("*") ? { note: true } : {}) });
  }
}

// Tableaux à deux colonnes (passé simple irrégulier, futur irrégulier) : verbe & radical & formes
function tableauDouble(titreSection) {
  const debut = verbes.indexOf(titreSection);
  const corps = verbes.slice(debut, verbes.indexOf("\\end{tabularx}", debut));
  const paires = [];
  for (const ligne of corps.split("\\\\")) {
    if (/rowcolor|multicolumn/.test(ligne)) continue;
    const cases = ligne.replace(/\\hline/g, "").split("&").map(nettoyer);
    if (cases.length !== 6) continue;
    for (const [verbe, radical, f] of [cases.slice(0, 3), cases.slice(3)]) {
      if (verbe && f) paires.push({ verbe, radical: radical === "—" ? null : radical, formes: f.split("/").map((x) => x.trim()) });
    }
  }
  return paires;
}

const sortie = {
  tableaux,
  listes: listes.filter((l) => l.verbes.length),
  preteritosFuertes: tableauDouble("Passé simple : les radicaux irréguliers"),
  futurosIrregulares: tableauDouble("Futur et conditionnel : les radicaux irréguliers"),
};

writeFileSync(join(CIBLE, "vocabulaire.json"), JSON.stringify({ themes }, null, 1) + "\n");
writeFileSync(join(CIBLE, "verbes.json"), JSON.stringify(sortie, null, 1) + "\n");
console.log(`✓ ${themes.length} thèmes, ${themes.reduce((n, t) => n + t.mots.length, 0)} mots`);
console.log(`✓ ${tableaux.length} tableaux de conjugaison, ${sortie.listes.length} listes de verbes (${sortie.listes.reduce((n, l) => n + l.verbes.length, 0)} verbes)`);
console.log(`✓ ${sortie.preteritosFuertes.length} passés simples irréguliers, ${sortie.futurosIrregulares.length} futurs irréguliers`);
