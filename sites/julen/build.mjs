// Portfolio de Julen (julen.sometgarcia.fr) : lit content/, écrit dans le dossier reçu.
// Appelé par le build.mjs de la racine du dépôt.
import { readFileSync, writeFileSync, readdirSync, mkdirSync, cpSync, existsSync } from "node:fs";
import { join } from "node:path";
import { empreinteFichier } from "../../commun/outils.mjs";
import construireEspanol from "./espanol/build.mjs";

const ROOT = new URL(".", import.meta.url).pathname;
const lire = (f) => JSON.parse(readFileSync(join(ROOT, f), "utf8"));

// ---------- langues ----------
// Le français est la langue de base : content/site.json et content/projets/*.json.
// Les autres langues (content/i18n/<langue>/) ne contiennent que les textes traduits,
// fusionnés par-dessus le français : slug, type, date, stack, liens et images sont communs.
// Le français est servi à la racine du site, les autres sous /<langue>/.
const LANGUES = ["fr", "en", "es"];

// Fusion : les objets se fusionnent, les listes d'objets (domaines, compétences, résultats...)
// se fusionnent élément par élément, les autres valeurs (textes, listes de textes) sont remplacées
function fusion(base, sur) {
  if (sur === undefined) return base;
  if (Array.isArray(base) && Array.isArray(sur) && base.every((b) => b && typeof b === "object")) {
    return sur.map((s, i) => (base[i] ? fusion(base[i], s) : s));
  }
  if (base && sur && typeof base === "object" && typeof sur === "object" && !Array.isArray(base) && !Array.isArray(sur)) {
    return Object.fromEntries([...new Set([...Object.keys(base), ...Object.keys(sur)])].map((k) => [k, fusion(base[k], sur[k])]));
  }
  return sur;
}

const fichiersProjets = readdirSync(join(ROOT, "content/projets")).filter((f) => f.endsWith(".json"));
const avertissementsLangues = [];

function contenuDeLangue(lang) {
  const ui = lire(`content/i18n/${lang}/ui.json`);
  let site = lire("content/site.json");
  const projets = fichiersProjets.map((f) => {
    const base = lire(`content/projets/${f}`);
    if (lang === "fr") return base;
    const fichier = `content/i18n/${lang}/projets/${f}`;
    if (!existsSync(join(ROOT, fichier))) {
      avertissementsLangues.push(`traduction manquante (${lang}) : ${f}`);
      return base;
    }
    return fusion(base, lire(fichier));
  }).sort((a, b) => b.date.localeCompare(a.date));
  if (lang !== "fr") site = fusion(site, lire(`content/i18n/${lang}/site.json`));
  for (const p of projets) {
    if (!p.slug || !(p.type in TYPES)) throw new Error(`Projet invalide (slug ou type manquant) : ${p.titre}`);
  }
  return { ui, site, projets };
}

// Catégories de projets : préfixe du code de mission (DAT-04...) ; le libellé est dans ui.types
const TYPES = {
  data: { code: "DAT" },
  web: { code: "WEB" },
  logiciel: { code: "LOG" },
};

// Langue en cours de génération (voir activer) : les fonctions ci-dessous lisent ces variables
let lang, ui, site, projets;
function activer(l) {
  lang = l;
  ({ ui, site, projets } = contenuDeLangue(l));
}
// Adresse d'une page du site dans une langue donnée : "/projets/" → "/en/projets/"
const adresse = (chemin, l = lang) => (l === "fr" ? chemin : `/${l}${chemin}`);
// Texte de l'interface avec {valeurs} : t("types.data"), t("missionsType", { type: "Web" })
const t = (cle, vars = {}) => {
  const v = cle.split(".").reduce((o, k) => o?.[k], ui);
  if (typeof v !== "string") throw new Error(`Texte d'interface manquant (${lang}) : ${cle}`);
  return v.replace(/\{(\w+)\}/g, (_, k) => vars[k]);
};

// ---------- utilitaires ----------
const esc = (s = "") =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const dateLue = (ym) => { const [y, m] = ym.split("-"); return `${ui.mois[+m - 1]} ${y}`; };
const code = (p, i) => `${TYPES[p.type].code}-${String(projets.length - i).padStart(2, "0")}`;
const pastille = (p) => `<span class="pastille pastille-${p.type}">${t(`types.${p.type}`)}</span>`;
const ext = (url, label) =>
  url ? `<a class="btn btn-ghost" href="${esc(url)}" target="_blank" rel="noopener">${label} <span aria-hidden="true">↗</span></a>` : "";

// ---------- gabarit commun ----------
function page({ titre, description, chemin, contenu, corpsClasse = "" }) {
  const full = titre ? `${titre} — ${site.nom}` : `${site.nom} — ${site.titre}`;
  const nav = (href, label) =>
    `<a href="${adresse(href)}"${chemin === href ? ' aria-current="page"' : ""}>${label}</a>`;
  // Même page dans les autres langues : balises hreflang pour les moteurs de recherche, sélecteur dans l'en-tête
  const alternates = LANGUES.map((l) => `<link rel="alternate" hreflang="${l}" href="${site.url}${adresse(chemin, l)}">`).join("\n")
    + `\n<link rel="alternate" hreflang="x-default" href="${site.url}${chemin}">`;
  const selecteur = LANGUES.map((l) => l === lang
    ? `<span aria-current="true" lang="${l}" title="${esc(ui.langue)}">${l.toUpperCase()}</span>`
    : `<a href="${adresse(chemin, l)}" lang="${l}" hreflang="${l}" title="${esc(lire(`content/i18n/${l}/ui.json`).langue)}">${l.toUpperCase()}</a>`).join("");
  return `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(full)}</title>
<meta name="description" content="${esc(description || site.accroche)}">
<link rel="canonical" href="${site.url}${adresse(chemin)}">
${alternates}
<meta property="og:title" content="${esc(full)}">
<meta property="og:description" content="${esc(description || site.accroche)}">
<meta property="og:type" content="website">
<meta property="og:locale" content="${ui.locale}">
<meta property="og:url" content="${site.url}${adresse(chemin)}">
<meta name="theme-color" content="#05070d">
<link rel="icon" href="/assets/favicon.svg" type="image/svg+xml">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Chakra+Petch:wght@500;600;700&family=IBM+Plex+Mono:wght@400;500&family=IBM+Plex+Sans:wght@400;500;600&display=swap" rel="stylesheet">
<link rel="stylesheet" href="/assets/style.css?v=${empreinteFichier(join(ROOT, "assets/style.css"))}">
</head>
<body class="${corpsClasse}">
<canvas id="etoiles" aria-hidden="true"></canvas>
<a class="sauter" href="#contenu">${esc(t("sauter"))}</a>
<header class="barre">
  <a class="marque" href="${adresse("/")}"><span class="marque-sigle" aria-hidden="true">◈</span> ${esc(site.nom)}</a>
  <nav aria-label="${esc(t("navPrincipale"))}">
    ${nav("/", t("nav.accueil"))}
    ${nav("/projets/", t("nav.missions"))}
    <a href="/associatif/${lang === "fr" ? "" : `${lang}/`}">${t("nav.associatif")}</a>
    <a href="${adresse("/")}#contact">${t("nav.contact")}</a>
  </nav>
  <div class="langues-choix" role="group" aria-label="${esc(ui.langue)}">${selecteur}</div>
</header>
<main id="contenu">
${contenu}
</main>
<footer class="pied">
  <span class="mono">${esc(site.indicatif)} · ${esc(t("pied"))}</span>
  <span>© ${new Date().getFullYear()} ${esc(site.nom)} · <a href="https://sometgarcia.fr">sometgarcia.fr</a></span>
</footer>
<script src="/assets/main.js?v=${empreinteFichier(join(ROOT, "assets/main.js"))}" defer></script>
</body>
</html>`;
}

// ---------- composants ----------
function carte(p, i) {
  const resultat = p.type === "data" && p.resultats?.[0]
    ? `<p class="carte-chiffre"><strong>${esc(p.resultats[0].valeur)}</strong> ${esc(p.resultats[0].libelle)}</p>` : "";
  return `<article class="carte carte-${p.type}">
  <a class="carte-lien" href="${adresse(`/projets/${p.slug}/`)}">
    <div class="carte-tete mono">
      ${pastille(p)}
      <span>${code(p, i)}</span>
    </div>
    <h3>${esc(p.titre)}${p.exemple ? ` <span class="exemple">${esc(t("exemple"))}</span>` : ""}</h3>
    <p>${esc(p.resume)}</p>
    ${resultat}
    <ul class="etiquettes" aria-label="${esc(t("technologies"))}">${p.stack.map((s) => `<li>${esc(s)}</li>`).join("")}</ul>
    <span class="carte-date mono">${dateLue(p.date)}</span>
  </a>
</article>`;
}

function section(titre, corps, etiquette) {
  return `<section class="bloc">
  <h2><span class="mono bloc-etiquette">${etiquette}</span>${esc(titre)}</h2>
  ${corps}
</section>`;
}

// Domaine de compétence de l'accueil : ce que je sais faire, et les projets qui le montrent
function domaine(d) {
  const lies = d.projets.map((slug) => {
    const p = projets.find((x) => x.slug === slug);
    if (!p) throw new Error(`Domaine ${d.titre} : projet introuvable ${slug}`);
    return `<li><a href="${adresse(`/projets/${p.slug}/`)}">${esc(p.titre)}</a></li>`;
  }).join("");
  return `<article class="domaine domaine-${d.type}">
    <p class="mono domaine-sous">${esc(d.sous)}</p>
    <h3>${esc(d.titre)}</h3>
    <p>${esc(d.texte)}</p>
    <ul class="domaine-points">${d.points.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>
    <p class="mono domaine-preuves">${esc(t("domaines.projets"))}</p>
    <ul class="domaine-projets">${lies}</ul>
    <a class="lien-fleche" href="${adresse("/projets/")}?type=${d.type}">${esc(t("domaines.lien", { type: t(`types.${d.type}`) }))} →</a>
  </article>`;
}

// ---------- pages ----------
function accueil() {
  const vedettes = projets.filter((p) => p.vedette);
  const contenu = `
<section class="intro">
  <div class="intro-texte">
    <p class="mono intro-statut"><span class="voyant" aria-hidden="true"></span>${esc(site.statut)}</p>
    <h1>${esc(site.nom)}</h1>
    <p class="intro-titre">${esc(site.titre)}</p>
    <p class="intro-accroche">${esc(site.accroche)}</p>
    <div class="actions">
      <a class="btn" href="${adresse("/projets/")}">${esc(t("accueil.voirMissions"))}</a>
    </div>
  </div>
  <div class="hud" aria-hidden="true">
    <div class="hud-anneau"></div><div class="hud-anneau hud-anneau-2"></div><div class="hud-planete"></div>
    <span class="mono hud-coord">45.77° N · 3.08° E</span>
  </div>
</section>

<section class="bloc" aria-labelledby="t-domaines">
  <h2 id="t-domaines"><span class="mono bloc-etiquette">01 / ${esc(t("accueil.domaines.etiquette"))}</span>${esc(t("accueil.domaines.titre"))}</h2>
  <div class="domaines">${site.domaines.map(domaine).join("")}</div>
</section>

<section class="bloc" aria-labelledby="t-missions">
  <div class="bloc-entete">
    <h2 id="t-missions"><span class="mono bloc-etiquette">02 / ${esc(t("accueil.missions.etiquette"))}</span>${esc(t("accueil.missions.titre"))}</h2>
    <a class="lien-fleche" href="${adresse("/projets/")}">${esc(t("accueil.missions.toutes"))} →</a>
  </div>
  <div class="grille">${vedettes.map((p) => carte(p, projets.indexOf(p))).join("")}</div>
</section>

<section class="bloc deux-colonnes" aria-labelledby="t-profil">
  <div>
    <h2 id="t-profil"><span class="mono bloc-etiquette">03 / ${esc(t("accueil.profil.etiquette"))}</span>${esc(t("accueil.profil.titre"))}</h2>
    ${site.presentation.map((x) => `<p>${esc(x)}</p>`).join("")}
    <p class="mono langues">${esc(t("accueil.profil.langues"))} · ${site.langues.map(esc).join(" · ")}</p>
  </div>
  <dl class="competences">
    ${site.competences.map((g) => `<div><dt class="mono">${esc(g.groupe)}</dt><dd>${g.items.map((s) => `<span>${esc(s)}</span>`).join("")}</dd></div>`).join("")}
  </dl>
</section>

<section class="bloc contact" id="contact" aria-labelledby="t-contact">
  <h2 id="t-contact"><span class="mono bloc-etiquette">04 / ${esc(t("accueil.contact.etiquette"))}</span>${esc(t("accueil.contact.titre"))}</h2>
  <p>${esc(t("accueil.contact.texte"))}</p>
  <div class="actions">
    <a class="btn" href="mailto:${esc(site.contact.email)}">${esc(site.contact.email)}</a>
    ${ext(site.contact.github, "GitHub")}
    ${ext(site.contact.linkedin, "LinkedIn")}
  </div>
</section>`;
  return page({ chemin: "/", contenu, corpsClasse: "page-accueil" });
}

function listeProjets() {
  const contenu = `
<section class="bloc entete-page">
  <p class="mono bloc-etiquette">${esc(t("liste.etiquette"))}</p>
  <h1>${esc(t("liste.titre"))}</h1>
  <p class="entete-sous">${esc(t("liste.sous"))}</p>
  <div class="filtres" role="group" aria-label="${esc(t("liste.filtrer"))}">
    <button class="filtre" data-filtre="tout" aria-pressed="true">${esc(t("liste.tout"))} <span class="mono">${projets.length}</span></button>
    ${Object.keys(TYPES).map((type) => `<button class="filtre" data-filtre="${type}" aria-pressed="false">${esc(t(`types.${type}`))} <span class="mono">${projets.filter((p) => p.type === type).length}</span></button>`).join("\n    ")}
  </div>
</section>
<section class="bloc"><div class="grille" id="grille-projets">${projets.map(carte).join("")}</div></section>`;
  return page({ titre: t("liste.titre"), description: t("liste.description", { nom: site.nom }), chemin: "/projets/", contenu });
}

// Graphiques supplémentaires : liste de { "src", "legende" }, affichés avec leur légende
const graphiques = (p) => (p.graphiques || [])
  .map((g) => `<figure class="visuel visuel-legende"><img src="${esc(g.src)}" alt="${esc(g.legende)}" loading="lazy"><figcaption>${esc(g.legende)}</figcaption></figure>`)
  .join("");

function ficheData(p) {
  const lettre = (n) => "ABCDE"[n];
  const blocs = [
    [t("fiche.question"), `<p class="question">${esc(p.question)}</p>`],
    [t("fiche.donnees"), `<p>${esc(p.donnees)}</p>`],
    [t("fiche.methode"), `<p>${esc(p.methode)}</p>`],
    ...(p.graphiques?.length ? [[t("fiche.graphiques"), graphiques(p)]] : []),
    [t("fiche.conclusion"), `<p>${esc(p.conclusion)}</p>`],
  ];
  return `
  ${p.resultats?.length ? `<div class="chiffres">${p.resultats.map((r) => `<div class="chiffre"><strong>${esc(r.valeur)}</strong><span>${esc(r.libelle)}</span></div>`).join("")}</div>` : ""}
  ${p.image ? `<figure class="visuel"><img src="${esc(p.image)}" alt="${esc(t("fiche.altResultat", { titre: p.titre }))}" loading="lazy"></figure>` : ""}
  ${blocs.map(([titre, corps], i) => section(titre, corps, lettre(i))).join("\n  ")}`;
}

// Projets web et logiciel : contexte, contributions, difficulté
function ficheWeb(p) {
  return `
  ${p.image ? `<figure class="visuel"><img src="${esc(p.image)}" alt="${esc(t("fiche.altCapture", { titre: p.titre }))}" loading="lazy"></figure>` : ""}
  ${section(t("fiche.contexte"), `<p>${esc(p.contexte)}</p>`, "A")}
  ${section(t("fiche.contributions"), `<ul class="liste">${(p.contributions || []).map((c) => `<li>${esc(c)}</li>`).join("")}</ul>`, "B")}
  ${section(t("fiche.difficulte"), `<p>${esc(p.difficulte)}</p>`, "C")}
  ${p.graphiques?.length ? section(t("fiche.images"), graphiques(p), "D") : ""}`;
}

function fiche(p, i) {
  const suivant = projets[(i + 1) % projets.length];
  const contenu = `
<article class="fiche">
  <header class="bloc entete-page">
    <a class="lien-fleche retour" href="${adresse("/projets/")}">← ${esc(t("fiche.retour"))}</a>
    <p class="mono bloc-etiquette">${pastille(p)} ${code(p, i)} · ${dateLue(p.date)}</p>
    <h1>${esc(p.titre)}</h1>
    ${p.exemple ? `<p class="avertissement">${esc(t("fiche.exemple"))}</p>` : ""}
    <p class="entete-sous">${esc(p.resume)}</p>
    <dl class="meta">
      <div><dt class="mono">${esc(t("fiche.role"))}</dt><dd>${esc(p.role)}</dd></div>
      <div><dt class="mono">Stack</dt><dd><ul class="etiquettes">${p.stack.map((s) => `<li>${esc(s)}</li>`).join("")}</ul></dd></div>
    </dl>
    <div class="actions">
      ${p.liens?.jouer ? `<a class="btn" href="${esc(p.liens.jouer)}">${esc(t("fiche.jouer"))} <span aria-hidden="true">▶</span></a>` : ""}
      ${ext(p.liens?.demo, t("fiche.demo"))}
      ${ext(p.liens?.depot, t("fiche.depot"))}
      ${ext(p.liens?.notebook, "Notebook")}
    </div>
  </header>
  ${p.type === "data" ? ficheData(p) : ficheWeb(p)}
  <nav class="bloc suite" aria-label="${esc(t("fiche.suivante"))}">
    <span class="mono">${esc(t("fiche.suivante"))}</span>
    <a href="${adresse(`/projets/${suivant.slug}/`)}">${esc(suivant.titre)} →</a>
  </nav>
</article>`;
  return page({ titre: p.titre, description: p.resume, chemin: `/projets/${p.slug}/`, contenu });
}

function introuvable() {
  const contenu = `
<section class="bloc entete-page perdu">
  <p class="mono bloc-etiquette">${esc(t("introuvable.etiquette"))}</p>
  <h1>${esc(t("introuvable.titre"))}</h1>
  <p class="entete-sous">${esc(t("introuvable.sous"))}</p>
  <div class="actions"><a class="btn" href="${adresse("/")}">${esc(t("introuvable.accueil"))}</a><a class="btn btn-ghost" href="${adresse("/projets/")}">${esc(t("accueil.voirMissions"))}</a></div>
</section>`;
  return page({ titre: t("introuvable.page"), chemin: "/404.html", contenu });
}

// ---------- écriture ----------
export default function construire(DIST) {
  const ecrire = (rel, html) => {
    const f = join(DIST, rel);
    mkdirSync(join(f, ".."), { recursive: true });
    writeFileSync(f, html);
  };

  const avertissements = [];
  let pages = 0;
  const urls = [];
  for (const l of LANGUES) {
    activer(l);
    const dossier = l === "fr" ? "" : `${l}/`;
    ecrire(`${dossier}index.html`, accueil());
    ecrire(`${dossier}projets/index.html`, listeProjets());
    projets.forEach((p, i) => ecrire(`${dossier}projets/${p.slug}/index.html`, fiche(p, i)));
    // La page 404 du serveur est unique (ErrorDocument) : celle du français sert de référence
    // et les autres langues ont la leur, accessible directement
    ecrire(`${dossier}404.html`, introuvable());
    pages += projets.length + 3;
    urls.push(adresse("/"), adresse("/projets/"), ...projets.map((p) => adresse(`/projets/${p.slug}/`)));

    const restants = projets.filter((p) => p.exemple).length;
    if (restants) avertissements.push(`${restants} projet(s) d'exemple encore présent(s) dans content/projets/`);
    for (const o of [site, ...projets].filter((o) => JSON.stringify(o).includes("[À "))) {
      avertissements.push(`texte à remplacer dans : ${o.titre}`);
    }
  }
  avertissements.push(...avertissementsLangues);
  cpSync(join(ROOT, "assets"), join(DIST, "assets"), { recursive: true });
  cpSync(join(ROOT, "public"), DIST, { recursive: true });
  // Appli d'entraînement à l'espagnol, à une adresse non listée (voir espanol/build.mjs)
  const espanol = construireEspanol(DIST);
  console.log(`  → appli d'espagnol : ${espanol.chemin} (${espanol.mots} mots, ${espanol.exercices} questions de grammaire)`);

  // sitemap
  writeFileSync(join(DIST, "sitemap.xml"),
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map((u) => `  <url><loc>${site.url}${u}</loc></url>`).join("\n")}\n</urlset>\n`);

  return { pages, avertissements: [...new Set(avertissements)] };
}
