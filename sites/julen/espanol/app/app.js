// ¡Vamos! — appli d'entraînement à l'espagnol (vocabulaire, verbes, grammaire, lecture, dictée).
// Aucune dépendance. Les données viennent de data.json (généré au build à partir des cours),
// la progression est gardée dans le navigateur (localStorage), sur le téléphone de l'élève.
(() => {
  "use strict";

  const $app = document.getElementById("app");
  const $titre = document.getElementById("titre");
  const $retour = document.querySelector(".retour");
  const $aide = document.querySelector(".aide-bouton");
  let D = null;           // données (data.json)
  let regleCourante = ""; // texte affiché par le bouton « ? »

  // =====================================================================
  // Outils
  // =====================================================================
  const esc = (s = "") => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const melanger = (t) => {
    const a = [...t];
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  };
  const slug = (s) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const sansAccents = (s) => s.normalize("NFD").replace(/[̀-ͯ]/g, "");
  const aujourdhui = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
  const jourNum = (iso) => { const [a, m, j] = iso.split("-").map(Number); return Date.UTC(a, m - 1, j) / 86400000; };
  const plusJours = (iso, n) => { const d = new Date((jourNum(iso) + n) * 86400000); return d.toISOString().slice(0, 10); };
  const pluriel = (n, mot, motPluriel = mot + "s") => `${n} ${n > 1 ? motPluriel : mot}`;

  // ---------- comparaison des réponses ----------
  // Minuscules, espaces et ponctuation ignorés ; les accents comptent (trabajo ≠ trabajó).
  const normaliser = (s) => s.toLowerCase()
    .replace(/[’`]/g, "'")
    .replace(/[¿?¡!.,;:«»"()…–—]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const ARTICLES = /^(el|la|los|las|un|una|unos|unas|le|les|l'|une|des|du)\s*/;

  // Toutes les formes acceptées pour une réponse du cours : « la femme, l'épouse »,
  // « el primo / la prima », « grand(e) », « soltero/a », « tomber (caigo) »…
  function variantes(reponse) {
    const res = new Set();
    const ajouter = (v) => { const n = normaliser(v); if (n) res.add(n); };
    for (const partie of reponse.split(/\s+\/\s+|,\s+|\s*\|\s*/)) {
      const sansParentheses = partie.replace(/\s*\([^)]*\)/g, "");
      ajouter(sansParentheses);
      // « grand(e) » → grand, grande ; « (le) » collé → les deux
      if (/\w\(\w+\)/.test(partie)) ajouter(partie.replace(/(\w)\((\w+)\)/g, "$1$2"));
      // « soltero/a », « trabajador/a », « travailleur/euse » → les deux genres
      const genre = sansParentheses.match(/^(.*?)([\p{L}]+)\/([\p{L}]+)(.*)$/u);
      if (genre) {
        const [, avant, mot, fin, apres] = genre;
        ajouter(avant + mot + apres);
        if (fin.length === 1) { ajouter(avant + mot.slice(0, -1) + fin + apres); ajouter(avant + mot + fin + apres); }
        else { ajouter(avant + mot.slice(0, -(fin.length - 1)) + fin + apres); ajouter(avant + mot + fin + apres); }
      }
    }
    ajouter(reponse);
    return [...res];
  }

  // Résultat : "juste", "article" (juste, sans l'article), "accent" (presque) ou "faux"
  function verifier(saisie, reponses) {
    const s = normaliser(saisie);
    if (!s) return { verdict: "faux" };
    const attendues = reponses.flatMap(variantes);
    if (attendues.includes(s)) return { verdict: "juste" };
    const sansArt = (x) => x.replace(ARTICLES, "");
    if (attendues.some((a) => sansArt(a) === sansArt(s) && sansArt(a) !== a)) return { verdict: "article" };
    const proche = attendues.find((a) => sansAccents(a) === sansAccents(s) || sansAccents(sansArt(a)) === sansAccents(sansArt(s)));
    if (proche) return { verdict: "accent", forme: proche };
    return { verdict: "faux" };
  }

  // =====================================================================
  // Progression (localStorage)
  // =====================================================================
  const CLE = "vamos-v1";
  const etat = (() => {
    try { return { cartes: {}, series: {}, jours: [], scores: {}, total: 0, reglages: {}, ...JSON.parse(localStorage.getItem(CLE) || "{}") }; }
    catch { return { cartes: {}, series: {}, jours: [], scores: {}, total: 0, reglages: {} }; }
  })();
  const sauver = () => { try { localStorage.setItem(CLE, JSON.stringify(etat)); } catch { /* stockage plein ou privé */ } };
  const reglage = (nom, defaut) => (nom in etat.reglages ? etat.reglages[nom] : defaut);
  const regler = (nom, valeur) => { etat.reglages[nom] = valeur; sauver(); };

  // Répétition espacée (boîtes de Leitner) : une bonne réponse fait monter la carte d'une
  // boîte et l'éloigne dans le temps ; une erreur la ramène à revoir aujourd'hui.
  // Valeurs par défaut ; content/reglages.json les remplace au chargement (voir appliquerReglages)
  let INTERVALLES = [0, 1, 2, 4, 8, 16, 32];
  let ACQUIS = 3;
  let CFG = { nom: "¡Vamos!", accroche: "", information: "", rubriques: {}, seances: { revision: 20, test: 20, conjugaison: 15, familles: 15, formes: 15 }, bareme: { excellent: 16, bien: 10 } };
  function appliquerReglages(r) {
    if (!r) return;
    CFG = { ...CFG, ...r, seances: { ...CFG.seances, ...r.seances }, bareme: { ...CFG.bareme, ...r.bareme } };
    if (r.repetition?.intervalles) INTERVALLES = r.repetition.intervalles;
    if (r.repetition?.seuilAcquis) ACQUIS = r.repetition.seuilAcquis;
  }
  const rubriqueActive = (nom) => CFG.rubriques[nom] !== false;
  function noter(id, juste) {
    if (!id) return;
    const jour = aujourdhui();
    const c = etat.cartes[id] || { b: 0 };
    c.b = juste ? Math.min(c.b + 1, INTERVALLES.length - 1) : 1;
    c.d = plusJours(jour, juste ? INTERVALLES[c.b] : 0);
    etat.cartes[id] = c;
    if (juste) etat.total++;
    marquerJour();
  }
  function marquerJour() {
    const jour = aujourdhui();
    if (!etat.jours.includes(jour)) { etat.jours.push(jour); etat.jours = etat.jours.slice(-400); }
    sauver();
  }
  const aRevoir = () => {
    const jour = jourNum(aujourdhui());
    return Object.entries(etat.cartes).filter(([id, c]) => c.d && jourNum(c.d) <= jour && INDEX.has(id))
      .sort((a, b) => jourNum(a[1].d) - jourNum(b[1].d) || a[1].b - b[1].b).map(([id]) => id);
  };
  const serie = () => {
    let n = 0;
    const jours = new Set(etat.jours);
    let j = aujourdhui();
    if (!jours.has(j)) j = plusJours(j, -1);
    while (jours.has(j)) { n++; j = plusJours(j, -1); }
    return n;
  };
  const acquis = (ids) => ids.filter((id) => (etat.cartes[id]?.b || 0) >= ACQUIS).length;

  // =====================================================================
  // Envoi des résultats au professeur
  // =====================================================================
  // Chaque réponse et chaque fin d'exercice est mise en file d'attente dans le navigateur,
  // puis envoyée par petits lots à enregistrer.php. Sans réseau, rien n'est perdu : la file
  // repart à la prochaine connexion. Rien n'est envoyé tant que l'élève n'a pas donné son prénom.
  const CLE_FILE = "vamos-envoi";
  let fileEnvoi = (() => { try { return JSON.parse(localStorage.getItem(CLE_FILE) || "[]"); } catch { return []; } })();
  let minuteurEnvoi = null, envoiEnCours = false;
  const coupe = (x, n = 200) => (x == null ? "" : String(x).slice(0, n));
  function journaliser(ev) {
    if (!etat.eleve) return;
    fileEnvoi.push({ ...ev, t: Date.now() });
    if (fileEnvoi.length > 2000) fileEnvoi = fileEnvoi.slice(-2000);
    try { localStorage.setItem(CLE_FILE, JSON.stringify(fileEnvoi)); } catch { /* plein */ }
    clearTimeout(minuteurEnvoi);
    minuteurEnvoi = setTimeout(envoyer, ev.k === "f" ? 500 : 8000);
  }
  async function envoyer() {
    if (envoiEnCours || !fileEnvoi.length || !etat.eleve || navigator.onLine === false) return;
    envoiEnCours = true;
    const lot = fileEnvoi.slice(0, 100);
    try {
      const r = await fetch("enregistrer.php", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ eleve: etat.eleve, appareil: etat.appareil, evenements: lot }),
        keepalive: true,
        credentials: "omit",
      });
      // 200 : enregistré ; 400 : lot refusé (on ne le renvoie pas en boucle) ; le reste : on réessaiera
      if (r.ok || r.status === 400) {
        fileEnvoi = fileEnvoi.slice(lot.length);
        try { localStorage.setItem(CLE_FILE, JSON.stringify(fileEnvoi)); } catch { /* plein */ }
        if (fileEnvoi.length) { clearTimeout(minuteurEnvoi); minuteurEnvoi = setTimeout(envoyer, 1500); }
      }
    } catch { /* hors ligne : on réessaiera */ } finally { envoiEnCours = false; }
  }
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") envoyer(); });
  window.addEventListener("online", () => envoyer());

  // =====================================================================
  // Voix (synthèse vocale du téléphone, en espagnol)
  // =====================================================================
  const voix = { ok: "speechSynthesis" in window, choisie: null };
  function choisirVoix() {
    if (!voix.ok) return;
    const toutes = speechSynthesis.getVoices();
    voix.choisie = toutes.find((v) => v.lang === "es-ES") || toutes.find((v) => v.lang?.startsWith("es")) || null;
  }
  if (voix.ok) { choisirVoix(); speechSynthesis.addEventListener?.("voiceschanged", choisirVoix); }
  function parler(texte, lent = false) {
    if (!voix.ok || !texte) return;
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(texte.replace(/\s*\/\s*/g, ", ").replace(/[«»]/g, ""));
    u.lang = "es-ES";
    if (voix.choisie) u.voice = voix.choisie;
    u.rate = lent ? 0.6 : 0.9;
    speechSynthesis.speak(u);
  }
  // lecture automatique (questions et corrections) : réglable sur l'accueil ; les boutons 🔊 marchent toujours
  const parlerAuto = (texte) => { if (reglage("auto", true)) parler(texte); };
  const boutonEcouter = (texte, lent = false, etiquette = "Écouter") => voix.ok
    ? `<button class="ecouter" type="button" data-parler="${esc(texte)}"${lent ? ' data-lent="1"' : ""} aria-label="${esc(etiquette)}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9zM16 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11"/></svg></button>`
    : "";

  // =====================================================================
  // Données : paquets de cartes (thèmes de vocabulaire et listes de verbes)
  // =====================================================================
  const PAQUETS = new Map();  // id → { id, titre, sous, cartes: [{ id, es, fr }] }
  const INDEX = new Map();    // id d'une carte → fabrique d'une question (pour la révision)
  const TEMPS = { Presente: "Présent", Indefinido: "Passé simple", Imperfecto: "Imparfait", Perfecto: "Passé composé", Futuro: "Futur", Condicional: "Conditionnel", Subjuntivo: "Subjonctif présent", Imperativo: "Impératif" };
  const PERSONNES = ["yo", "tú", "él / ella / usted", "nosotros", "vosotros", "ellos / ellas / ustedes"];
  const FAMILLES = {};        // nom de famille → { titre, exemple, verbes: Set }
  const FORMES = {};          // jeux « formes irrégulières »

  function preparer() {
    for (const t of D.vocabulaire.themes) {
      const id = `t-${t.id}`;
      PAQUETS.set(id, { id, titre: t.titre, type: "theme", cartes: t.mots.map((m) => ({ id: `m:${id}:${m.es}`, ...m })) });
    }
    for (const l of D.verbes.listes) {
      if (/irrégularités/i.test(l.section)) continue; // participes, gérondifs, impératifs : voir FORMES
      const id = `v-${slug(l.titre)}`;
      PAQUETS.set(id, { id, titre: l.titre, type: "verbes", cartes: l.verbes.map((v) => ({ id: `m:${id}:${v.es}`, es: v.es, fr: v.fr })) });
    }
    for (const p of PAQUETS.values()) for (const c of p.cartes) INDEX.set(c.id, () => questionCarte(c, Math.random() < 0.5 ? "es-fr" : "fr-es", p));

    // familles d'irréguliers (pour le quiz « À quelle famille ? »)
    const exemples = {
      "e → ie": "querer → quiero, quieres… (sauf queremos, queréis)",
      "o → ue": "poder → puedo, puedes… (sauf podemos, podéis)",
      "e → i": "pedir → pido, pides… (sauf pedimos, pedís)",
      "-zco": "conocer → conozco, conoces…",
      "-go": "hacer → hago, haces…",
      "-uir": "construir → construyo, construyes…",
    };
    for (const l of D.verbes.listes) {
      const nom = l.groupe || (/ZCO/.test(l.titre) ? "-zco" : /-GO/.test(l.titre) ? "-go" : /UIR/.test(l.titre) ? "-uir" : null);
      if (!nom || !exemples[nom]) continue;
      FAMILLES[nom] = { exemple: exemples[nom], verbes: new Set(l.verbes.map((v) => v.es.replace(/\s*\(.*\)/, ""))) };
    }

    // conjugaisons
    for (const t of D.verbes.tableaux) {
      for (const [temps, formes] of Object.entries(t.temps)) {
        formes.forEach((f, p) => { if (f) INDEX.set(`c:${t.inf}:${temps}:${p}`, () => questionConjugaison(t, temps, p)); });
      }
    }

    // formes irrégulières
    const parSection = (mot) => D.verbes.listes.find((l) => new RegExp(mot, "i").test(l.titre))?.verbes || [];
    FORMES.participes = { titre: "Participes passés irréguliers", consigne: "Le participe passé de…", items: parSection("Participes").map((v) => ({ cle: v.es, question: v.es, reponse: v.fr })) };
    FORMES.gerondifs = { titre: "Gérondifs irréguliers", consigne: "Le gérondif de…", items: parSection("Gérondifs").map((v) => ({ cle: v.es, question: v.es, reponse: v.fr })) };
    FORMES.imperatifs = { titre: "Impératifs irréguliers (tú)", consigne: "L'impératif (tú) de…", items: parSection("Impératifs").map((v) => ({ cle: v.es, question: v.es, reponse: v.fr })) };
    FORMES.preterito = {
      titre: "Passés simples irréguliers",
      consigne: "Le passé simple de…",
      items: D.verbes.preteritosFuertes.flatMap((v) => ["yo", "él", "ellos"].slice(0, v.formes.length).map((p, i) => ({ cle: `${v.verbe}:${p}`, question: `${v.verbe} · ${p}`, reponse: v.formes[i] }))),
    };
    FORMES.futuro = {
      titre: "Futurs et conditionnels irréguliers",
      consigne: "Conjugue à la personne yo",
      items: D.verbes.futurosIrregulares.flatMap((v) => [
        { cle: `${v.verbe}:fut`, question: `${v.verbe} · futur`, reponse: v.formes[0] },
        { cle: `${v.verbe}:cond`, question: `${v.verbe} · conditionnel`, reponse: v.formes[1] },
      ]),
    };
    for (const [nom, f] of Object.entries(FORMES)) {
      for (const it of f.items) { it.id = `f:${nom}:${it.cle}`; INDEX.set(it.id, () => questionForme(nom, it)); }
    }
  }

  // ---------- fabriques de questions ----------
  function questionCarte(c, sens, paquet) {
    const esFr = sens === "es-fr";
    return {
      type: "saisie",
      id: c.id,
      etiquette: esFr ? "Traduis en français" : "Traduis en espagnol",
      question: esFr ? c.es : c.fr,
      parler: esFr ? c.es : null,
      reponses: [esFr ? c.fr : c.es],
      montrer: esFr ? c.fr : c.es,
      parlerReponse: esFr ? null : c.es,
      langue: esFr ? "fr" : "es",
      langueQuestion: esFr ? "es" : "fr",
      source: paquet?.titre,
    };
  }
  function questionChoixCarte(c, sens, paquet) {
    const esFr = sens === "es-fr";
    const bonne = esFr ? c.fr : c.es;
    const autres = melanger(paquet.cartes.filter((x) => x !== c).map((x) => (esFr ? x.fr : x.es)).filter((x) => x !== bonne)).slice(0, 3);
    return {
      type: "choix",
      id: c.id,
      etiquette: esFr ? "Que veut dire…" : "Comment dit-on…",
      question: esFr ? c.es : c.fr,
      parler: esFr ? c.es : null,
      options: melanger([bonne, ...autres]),
      reponse: bonne,
      langueQuestion: esFr ? "es" : "fr",
      parlerReponse: esFr ? null : c.es,
    };
  }
  function questionConjugaison(t, temps, p) {
    return {
      type: "saisie",
      id: `c:${t.inf}:${temps}:${p}`,
      etiquette: TEMPS[temps] || temps,
      question: t.inf,
      sous: PERSONNES[p],
      indice: t.fr,
      langueQuestion: "es",
      reponses: [t.temps[temps][p]],
      montrer: t.temps[temps][p],
      parlerReponse: t.temps[temps][p],
      langue: "es",
    };
  }
  function questionForme(nom, it) {
    return { type: "saisie", id: it.id, etiquette: FORMES[nom].consigne, question: it.question, reponses: [it.reponse], montrer: it.reponse, parlerReponse: it.reponse, langue: "es" };
  }

  // =====================================================================
  // Routeur
  // =====================================================================
  const routes = [];
  const route = (motif, vue) => routes.push({ re: new RegExp(`^${motif.replace(/:\w+/g, "([^/]+)")}$`), vue });
  let nettoyage = null;
  let clavierActif = null;

  function naviguer() {
    const chemin = (location.hash.slice(1) || "/").replace(/\/+$/, "") || "/";
    if (typeof nettoyage === "function") nettoyage();
    nettoyage = null;
    if (clavierActif) { document.removeEventListener("keydown", clavierActif); clavierActif = null; }
    if (voix.ok) speechSynthesis.cancel();
    regleCourante = "";
    for (const r of routes) {
      const m = chemin.match(r.re);
      if (m) {
        const onglet = chemin.split("/")[1] || "accueil";
        const ongletNav = { mots: "vocabulaire", dictee: "lecture", revision: "accueil" }[onglet] || onglet;
        document.querySelectorAll(".onglets a").forEach((a) => { if (a.dataset.onglet === ongletNav) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current"); });
        $retour.hidden = chemin === "/";
        $retour.dataset.parent = parentDe(chemin);
        document.body.classList.remove("en-exercice");
        $aide.hidden = true;
        window.scrollTo(0, 0);
        r.vue(...m.slice(1).map(decodeURIComponent));
        return;
      }
    }
    location.hash = "#/";
  }
  // Page « parente » du bouton retour
  function parentDe(chemin) {
    const p = chemin.split("/").filter(Boolean);
    if (p[0] === "mots") return p.length > 2 ? `/mots/${p[1]}` : PAQUETS.get(p[1])?.type === "verbes" ? "/verbes" : "/vocabulaire";
    if (p[0] === "dictee") return p.length > 2 ? `/dictee/${p[1]}` : "/lecture";
    if (p[0] === "verbes" && (p[1] === "formes" || p[1] === "tableau")) return p[1] === "tableau" ? "/verbes/tableaux" : "/verbes";
    return "/" + p.slice(0, -1).join("/");
  }
  function afficher(titre, html) {
    $titre.textContent = titre;
    document.title = titre === CFG.nom ? CFG.nom : `${titre} · ${CFG.nom}`;
    $app.innerHTML = html;
    appliquerLargeurs($app);
  }
  // Les largeurs des jauges passent par le JavaScript : la politique de sécurité du site interdit les styles en ligne
  const appliquerLargeurs = (racine) => racine.querySelectorAll("[data-largeur]").forEach((el) => { el.style.width = `${el.dataset.largeur}%`; });
  const modeExercice = (regle) => {
    document.body.classList.add("en-exercice");
    if (regle) { regleCourante = regle; $aide.hidden = false; }
  };
  const jauge = (fait, total) => `<div class="jauge"><span data-largeur="${total ? Math.round((100 * fait) / total) : 0}"></span></div>`;

  // =====================================================================
  // Vues : accueil
  // =====================================================================
  route("/", () => {
    const heure = new Date().getHours();
    const salut = heure < 13 ? "¡Buenos días!" : heure < 20 ? "¡Buenas tardes!" : "¡Buenas noches!";
    const dues = aRevoir();
    const motsIds = [...PAQUETS.values()].flatMap((p) => p.cartes.map((c) => c.id));
    // le thème à continuer : celui qui est commencé mais pas fini, sinon le premier
    const paquets = [...PAQUETS.values()].filter((p) => p.type === "theme");
    const enCours = paquets.find((p) => { const a = acquis(p.cartes.map((c) => c.id)); return a > 0 && a < p.cartes.length; })
      || paquets.find((p) => acquis(p.cartes.map((c) => c.id)) < p.cartes.length) || paquets[0];
    afficher(CFG.nom, `
      <section class="salut">
        <h2>${salut.replace("¡", "¡<em>").replace("!", "</em>!")}</h2>
        <p>${esc(CFG.accroche)}</p>
      </section>
      <div class="chiffres">
        <div class="chiffre"><strong>${serie()}</strong><span>${serie() > 1 ? "jours d'affilée" : "jour d'affilée"}</span></div>
        <div class="chiffre"><strong>${acquis(motsIds)}</strong><span>${acquis(motsIds) > 1 ? "mots acquis" : "mot acquis"}</span></div>
        <div class="chiffre"><strong>${etat.total}</strong><span>${etat.total > 1 ? "réussites" : "réussite"}</span></div>
      </div>
      ${dues.length
        ? `<a class="revision" href="#/revision"><strong>Révision du jour</strong><span>${pluriel(Math.min(dues.length, CFG.seances.revision), "question")} sur les mots et les verbes à revoir aujourd'hui${dues.length > CFG.seances.revision ? ` (encore ${dues.length - CFG.seances.revision} ensuite)` : ""}.</span></a>`
        : `<a class="revision calme" href="#/mots/${enCours.id}"><strong>Rien à réviser pour l'instant</strong><span>Continue avec « ${esc(enCours.titre)} ».</span></a>`}
      <h2 class="section-titre">Je m'entraîne</h2>
      <div class="liste">
        ${rubriqueActive("vocabulaire") ? tuile("#/vocabulaire", "📚", "", "Le vocabulaire", `${paquets.length} fiches de mots, en cartes, quiz et jeux`) : ""}
        ${rubriqueActive("verbes") ? tuile("#/verbes", "🔁", "jaune", "Les verbes", "Conjugaisons, irréguliers, tableaux") : ""}
        ${rubriqueActive("grammaire") ? tuile("#/grammaire", "✏️", "vert", "La grammaire", "Les exercices des séances, avec la règle") : ""}
        ${rubriqueActive("lecture") ? tuile("#/lecture", "🎧", "bleu", "Lire et écouter", "Textes, questions et dictées") : ""}
      </div>
      <h2 class="section-titre">Réglages</h2>
      ${voix.ok ? `<div class="puces"><button class="puce" type="button" data-auto aria-pressed="${reglage("auto", true)}">🔊 Lire les mots automatiquement</button></div>` : ""}
      <div class="puces espace"><button class="puce" type="button" data-action="prenom">✏️ Changer de prénom (${esc(etat.eleve || "")})</button></div>
      <p class="note">Ta progression est gardée sur ce téléphone. Tes réponses et tes scores sont aussi envoyés à ton professeur, pour qu'il voie ce qu'on doit revoir en cours.</p>`);
    $app.querySelector('[data-action="prenom"]')?.addEventListener("click", () => accueillir(true));
    $app.querySelector("[data-auto]")?.addEventListener("click", (e) => { regler("auto", !reglage("auto", true)); e.currentTarget.setAttribute("aria-pressed", reglage("auto", true)); });
  });
  const tuile = (href, icone, couleur, titre, sous, extra = "") => `
    <a class="tuile" href="${href}">
      <span class="tuile-icone ${couleur}" aria-hidden="true">${icone}</span>
      <span class="tuile-texte"><span class="tuile-titre">${esc(titre)}</span>${sous ? `<span class="tuile-sous">${esc(sous)}</span>` : ""}${extra}</span>
      <svg class="tuile-fleche" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg>
    </a>`;

  // =====================================================================
  // Vues : vocabulaire
  // =====================================================================
  route("/vocabulaire", () => {
    const ligne = (p) => {
      const ids = p.cartes.map((c) => c.id);
      const a = acquis(ids);
      return tuile(`#/mots/${p.id}`, a === ids.length ? "✅" : "", a === ids.length ? "vert" : "", p.titre, `${a} / ${ids.length} mots acquis`, jauge(a, ids.length));
    };
    const themes = [...PAQUETS.values()].filter((p) => p.type === "theme");
    afficher("Le vocabulaire", `
      <p class="intro-texte">Les fiches de vocabulaire du cours. Un mot est « acquis » quand tu l'as trouvé plusieurs fois de suite, à quelques jours d'écart.</p>
      <div class="liste">${themes.map(ligne).join("")}</div>`);
    // numéros des fiches dans les pastilles vides
    $app.querySelectorAll(".tuile-icone").forEach((el, i) => { if (!el.textContent.trim()) el.textContent = String(i + 1); });
  });

  const MODES = {
    cartes: { icone: "🃏", titre: "Cartes", sous: "Retourne la carte : tu le savais ?" },
    apprendre: { icone: "🎯", titre: "Apprendre", sous: "Quiz puis écriture, jusqu'à tout savoir" },
    ecrire: { icone: "⌨️", titre: "Écrire", sous: "Tape la traduction" },
    associer: { icone: "🧩", titre: "Associer", sous: "Relie les paires, le plus vite possible" },
    test: { icone: "📝", titre: "Test sur 20", sous: "Comme l'évaluation en cours" },
  };

  route("/mots/:id", (id) => {
    const p = PAQUETS.get(id);
    if (!p) return void (location.hash = "#/vocabulaire");
    const ids = p.cartes.map((c) => c.id);
    const sens = reglage("sens", "es-fr");
    const record = etat.scores[`associer:${id}`];
    const test = etat.scores[`test:${id}`];
    afficher(p.titre, `
      <div class="bascule" role="group" aria-label="Sens">
        <button type="button" data-sens="es-fr" aria-pressed="${sens === "es-fr"}">Espagnol → Français</button>
        <button type="button" data-sens="fr-es" aria-pressed="${sens === "fr-es"}">Français → Espagnol</button>
      </div>
      <div class="modes">
        ${Object.entries(MODES).map(([m, d]) => `
          <a class="mode" href="#/mots/${id}/${m}">
            <span class="mode-icone" aria-hidden="true">${d.icone}</span>
            <strong>${d.titre}</strong>
            <span>${m === "associer" && record ? `Record : ${record} s` : m === "test" && test != null ? `Meilleure note : ${test} / 20` : d.sous}</span>
          </a>`).join("")}
      </div>
      <h2 class="section-titre">${pluriel(p.cartes.length, "mot")} · ${acquis(ids)} acquis</h2>
      <div class="a-revoir"><ul>
        ${p.cartes.map((c) => `<li><span>${esc(c.es)} ${boutonEcouter(c.es)}</span><span>${esc(c.fr)}${(etat.cartes[c.id]?.b || 0) >= ACQUIS ? " ✓" : ""}</span></li>`).join("")}
      </ul></div>`);
    $app.querySelectorAll("[data-sens]").forEach((b) => b.addEventListener("click", () => { regler("sens", b.dataset.sens); naviguer(); }));
  });

  route("/mots/:id/:mode", (id, mode) => {
    const p = PAQUETS.get(id);
    if (!p || !MODES[mode]) return void (location.hash = `#/mots/${id}`);
    const sens = reglage("sens", "es-fr");
    modeExercice();
    $titre.textContent = `${MODES[mode].titre} · ${p.titre}`;
    ({ cartes: jeuCartes, apprendre: jeuApprendre, ecrire: jeuEcrire, associer: jeuAssocier, test: jeuTest })[mode](p, sens);
  });

  // ---------- Cartes ----------
  function jeuCartes(p, sens, liste = melanger(p.cartes)) {
    let i = 0;
    const ratees = [];
    const esFr = sens === "es-fr";
    const montrer = () => {
      if (i >= liste.length) return finCartes();
      const c = liste[i];
      const recto = esFr ? c.es : c.fr, verso = esFr ? c.fr : c.es;
      $app.innerHTML = `
        ${barre(i, liste.length)}
        <div class="carte-scene">
          <button class="carte" type="button" aria-label="Retourner la carte">
            <span class="carte-face"><span class="carte-langue">${esFr ? "Español" : "Français"}</span><span class="carte-mot">${esc(recto)}</span><span class="carte-indice">Touche pour retourner</span></span>
            <span class="carte-face dos"><span class="carte-langue">${esFr ? "Français" : "Español"}</span><span class="carte-mot">${esc(verso)}</span></span>
          </button>
        </div>
        <div class="boutons deux">
          <button class="bouton secondaire" type="button" data-carte="0">À revoir</button>
          <button class="bouton vert" type="button" data-carte="1">Je savais</button>
        </div>
        <div class="boutons">${voix.ok ? `<button class="bouton secondaire" type="button" data-parler="${esc(c.es)}">🔊 Écouter en espagnol</button>` : ""}</div>`;
      appliquerLargeurs($app);
      const carte = $app.querySelector(".carte");
      carte.addEventListener("click", () => { carte.classList.toggle("retournee"); if (carte.classList.contains("retournee") && !esFr) parler(c.es); });
      if (esFr) parlerAuto(c.es);
      // glisser vers la droite = je savais, vers la gauche = à revoir
      let x0 = null;
      carte.addEventListener("touchstart", (e) => { x0 = e.touches[0].clientX; }, { passive: true });
      carte.addEventListener("touchend", (e) => {
        if (x0 == null) return;
        const dx = e.changedTouches[0].clientX - x0;
        x0 = null;
        if (Math.abs(dx) > 70) repondre(dx > 0);
      });
      $app.querySelectorAll("[data-carte]").forEach((b) => b.addEventListener("click", () => repondre(b.dataset.carte === "1")));
    };
    const repondre = (savais) => {
      const c = liste[i];
      noter(c.id, savais);
      journaliser({ k: "r", m: "mots", c: coupe($titre.textContent), id: c.id, q: coupe(esFr ? c.es : c.fr), s: savais ? "je savais" : "à revoir", j: savais ? 1 : 0 });
      if (!savais) ratees.push(c);
      const carte = $app.querySelector(".carte");
      carte.classList.add(savais ? "glisse-droite" : "glisse-gauche");
      i++;
      setTimeout(montrer, 220);
    };
    const finCartes = () => {
      const n = liste.length - ratees.length;
      journaliser({ k: "f", m: "mots", c: coupe($titre.textContent), n, total: liste.length });
      $app.innerHTML = resultat(ratees.length ? "💪" : "🎉", ratees.length ? "Bien joué !" : "Parfait !", `${n} / ${liste.length}`,
        ratees.length ? `${pluriel(ratees.length, "carte")} à revoir.` : "Tu connaissais toutes les cartes.",
        ratees.map((c) => [c.es, c.fr]),
        `${ratees.length ? `<button class="bouton" type="button" data-action="rejouer-ratees">Revoir les ${pluriel(ratees.length, "carte")}</button>` : ""}
         <a class="bouton secondaire" href="#/mots/${p.id}/apprendre">Passer au mode Apprendre</a>
         <a class="bouton secondaire" href="#/mots/${p.id}">Retour à la liste</a>`);
      $app.querySelector('[data-action="rejouer-ratees"]')?.addEventListener("click", () => jeuCartes(p, sens, melanger(ratees)));
    };
    montrer();
  }

  // ---------- Apprendre (comme Quizlet) ----------
  // Chaque mot passe deux étapes : le trouver dans un quiz, puis l'écrire. Une erreur le
  // renvoie au quiz. On travaille par groupes de 7 mots, jusqu'à ce que tout soit su.
  function jeuApprendre(p, sens) {
    const reserve = melanger(p.cartes);
    const groupe = [];
    const niveaux = new Map();
    const total = p.cartes.length * 2;
    let file = [];
    const remplir = () => {
      while (groupe.length < 7 && reserve.length) { const c = reserve.shift(); groupe.push(c); niveaux.set(c, 0); }
      file = melanger(groupe.filter((c) => niveaux.get(c) < 2));
    };
    remplir();
    const source = {
      suivant() {
        if (!file.length) {
          for (const c of [...groupe]) if (niveaux.get(c) >= 2) groupe.splice(groupe.indexOf(c), 1);
          remplir();
          if (!file.length) return null;
        }
        const c = file.shift();
        const q = niveaux.get(c) === 0 ? questionChoixCarte(c, sens, p) : questionCarte(c, sens, p);
        q.carte = c;
        return q;
      },
      resultat(q, juste) {
        niveaux.set(q.carte, juste ? niveaux.get(q.carte) + 1 : 0);
        if (!juste) file.push(q.carte);
      },
      progression: () => [[...niveaux.values()].reduce((s, n) => s + n, 0), total],
    };
    lancer(source, {
      cible: `Apprendre · ${p.titre}`,
      fin: (bilan) => resultat("🎉", "Tout est su !", `${p.cartes.length} mots`, bilan.erreurs.length ? `${pluriel(bilan.erreurs.length, "erreur")} en chemin : ce sont les mots à surveiller.` : "Sans aucune erreur, bravo !",
        bilan.erreurs.map((q) => [q.question, q.montrer || q.reponse]),
        `<a class="bouton" href="#/mots/${p.id}/test">Faire le test sur 20</a><a class="bouton secondaire" href="#/mots/${p.id}">Retour à la liste</a>`),
    });
  }

  // ---------- Écrire ----------
  function jeuEcrire(p, sens, liste = melanger(p.cartes)) {
    lancer(depuisListe(liste.map((c) => questionCarte(c, sens, p))), {
      cible: `Écrire · ${p.titre}`,
      fin: (bilan) => {
        const html = resultat(bilan.erreurs.length ? "💪" : "🎉", bilan.erreurs.length ? "Continue !" : "Parfait !", `${bilan.justes} / ${bilan.total}`,
          bilan.erreurs.length ? "Les mots ratés reviendront dans ta révision." : "Aucune erreur.",
          bilan.erreurs.map((q) => [q.question, q.montrer]),
          `${bilan.erreurs.length ? '<button class="bouton" type="button" data-action="refaire">Refaire les erreurs</button>' : ""}<a class="bouton secondaire" href="#/mots/${p.id}">Retour à la liste</a>`);
        return { html, apres: () => $app.querySelector('[data-action="refaire"]')?.addEventListener("click", () => jeuEcrire(p, sens, bilan.erreurs.map((q) => p.cartes.find((c) => c.id === q.id)))) };
      },
    });
  }

  // ---------- Test sur 20 ----------
  function jeuTest(p) {
    const tirage = melanger(p.cartes).slice(0, CFG.seances.test);
    const questions = tirage.map((c, i) => (i % 2 ? questionCarte(c, i % 4 === 1 ? "fr-es" : "es-fr", p) : questionChoixCarte(c, i % 4 === 0 ? "fr-es" : "es-fr", p)));
    lancer(depuisListe(questions), {
      cible: `Test · ${p.titre}`,
      sansAide: true,
      fin: (bilan) => {
        const note = Math.round((20 * bilan.justes) / bilan.total);
        const cle = `test:${p.id}`;
        const ancien = etat.scores[cle];
        if (ancien == null || note > ancien) { etat.scores[cle] = note; sauver(); }
        return resultat(note >= CFG.bareme.excellent ? "🏆" : note >= CFG.bareme.bien ? "👍" : "💪", note >= CFG.bareme.excellent ? "Excellent !" : note >= CFG.bareme.bien ? "C'est bien !" : "Il faut encore réviser", `${note} / 20`,
          ancien != null && note > ancien ? `Nouveau record (avant : ${ancien} / 20).` : "",
          bilan.erreurs.map((q) => [q.question, q.montrer || q.reponse]),
          `<a class="bouton" href="#/mots/${p.id}/apprendre">Apprendre les mots ratés</a><a class="bouton secondaire" href="#/mots/${p.id}">Retour à la liste</a>`);
      },
    });
  }

  // ---------- Associer ----------
  function jeuAssocier(p) {
    const paires = melanger(p.cartes).slice(0, 6);
    const tuiles = melanger(paires.flatMap((c, i) => [{ i, texte: c.es, es: true }, { i, texte: c.fr }]));
    const debut = performance.now();
    let choisie = null, trouvees = 0, erreurs = 0;
    $app.innerHTML = `
      <p class="chrono" aria-live="off">0,0 s</p>
      <div class="association">${tuiles.map((t, k) => `<button class="tuile-asso" type="button" data-k="${k}" aria-pressed="false" lang="${t.es ? "es" : "fr"}">${esc(t.texte)}</button>`).join("")}</div>
      <p class="note">Touche un mot espagnol et sa traduction.</p>`;
    const $chrono = $app.querySelector(".chrono");
    const minuteur = setInterval(() => { $chrono.textContent = `${((performance.now() - debut) / 1000).toFixed(1).replace(".", ",")} s`; }, 100);
    nettoyage = () => clearInterval(minuteur);
    $app.querySelectorAll(".tuile-asso").forEach((b) => b.addEventListener("click", () => {
      const t = tuiles[b.dataset.k];
      if (t.es) parlerAuto(t.texte);
      if (!choisie) { choisie = b; b.setAttribute("aria-pressed", "true"); return; }
      if (choisie === b) { b.setAttribute("aria-pressed", "false"); choisie = null; return; }
      const a = tuiles[choisie.dataset.k];
      choisie.setAttribute("aria-pressed", "false");
      if (a.i === t.i && a.es !== t.es) {
        choisie.classList.add("trouvee"); b.classList.add("trouvee");
        noter(paires[t.i].id, true);
        if (++trouvees === paires.length) {
          clearInterval(minuteur);
          const temps = Math.round((performance.now() - debut) / 100) / 10;
          journaliser({ k: "f", m: "mots", c: coupe(`Associer · ${p.titre}`), n: paires.length - Math.min(erreurs, paires.length), total: paires.length, x: temps });
          const cle = `associer:${p.id}`;
          const record = etat.scores[cle];
          if (!record || temps < record) { etat.scores[cle] = temps; sauver(); }
          setTimeout(() => {
            $app.innerHTML = resultat("⚡", record && temps < record ? "Nouveau record !" : "Bravo !", `${String(temps).replace(".", ",")} s`,
              `${erreurs ? pluriel(erreurs, "erreur") : "Aucune erreur"}${record ? ` · record : ${String(Math.min(record, temps)).replace(".", ",")} s` : ""}`, [],
              `<button class="bouton" type="button" data-action="rejouer">Rejouer</button><a class="bouton secondaire" href="#/mots/${p.id}">Retour à la liste</a>`);
            $app.querySelector('[data-action="rejouer"]').addEventListener("click", () => jeuAssocier(p));
          }, 350);
        }
      } else {
        erreurs++;
        for (const el of [choisie, b]) { el.classList.remove("rate"); void el.offsetWidth; el.classList.add("rate"); }
      }
      choisie = null;
    }));
  }

  // =====================================================================
  // Moteur de questions commun (saisie, choix, ordre, erreur, syllabe)
  // =====================================================================
  const depuisListe = (liste) => {
    let i = 0;
    return { suivant: () => liste[i++] || null, resultat() {}, progression: () => [Math.min(i - 1, liste.length), liste.length] };
  };
  const barre = (fait, total) => `<div class="progression">${jauge(fait, total)}<small>${fait} / ${total}</small></div>`;
  const ACCENTS = ["á", "é", "í", "ó", "ú", "ñ", "ü", "¿", "¡"];

  // Lance une suite de questions. options.fin(bilan) renvoie le HTML de fin (ou { html, apres }).
  function lancer(source, options = {}) {
    const bilan = { justes: 0, total: 0, erreurs: [] };
    // ce qui est envoyé au professeur : la rubrique (mots, verbes…) et le titre de l'exercice
    const rubrique = options.module || location.hash.split("/")[1] || "accueil";
    const cible = options.cible || $titre.textContent;
    // identifiant de cette épreuve : relie ses réponses entre elles dans le panneau du professeur
    const epreuve = [...crypto.getRandomValues(new Uint8Array(6))].map((o) => o.toString(16).padStart(2, "0")).join("");
    // ce qui était attendu, pour que le professeur voie l'écart avec ce qui a été écrit
    const attendu = (x) => coupe(x.montrer ?? x.reponse ?? (x.reponses && x.reponses.join(" ou ")) ?? x.correction ?? (x.morceaux && x.morceaux.join(" ")) ?? (x.syllabes && x.syllabes.join("")) ?? "");
    let q = null, repondu = false;

    const suivante = () => {
      q = source.suivant();
      repondu = false;
      if (!q) {
        journaliser({ k: "f", m: rubrique, c: coupe(cible), e: epreuve, n: bilan.justes, total: bilan.total });
        const fin = options.fin(bilan);
        $app.innerHTML = typeof fin === "string" ? fin : fin.html;
        appliquerLargeurs($app);
        if (fin.apres) fin.apres();
        window.scrollTo(0, 0);
        return;
      }
      const [fait, total] = source.progression();
      $app.innerHTML = barre(fait, total) + rendu(q);
      appliquerLargeurs($app);
      brancher();
      if (q.parler && q.type !== "syllabe") parlerAuto(q.parler);
    };

    const enonce = (q) => {
      const texte = q.phrase
        ? `<div class="question-texte phrase" lang="es">${q.question.split("___").map(esc).join('<span class="trou" aria-label="à compléter">…</span>')}</div>`
        : `<div class="question-texte" lang="${q.langueQuestion || "es"}">${esc(q.question)}${q.parler ? boutonEcouter(q.parler) : ""}</div>`;
      return `<div class="question">
        <span class="question-etiquette">${esc(q.etiquette || "")}</span>
        ${q.masquerTexte ? "" : texte}
        ${q.sous ? `<div class="question-indice"><strong>${esc(q.sous)}</strong></div>` : ""}
        ${q.indice ? `<div class="question-indice">${esc(q.indice)}</div>` : ""}
      </div>`;
    };

    const rendu = (q) => {
      if (q.type === "choix") {
        const grille = q.options.every((o) => o.length < 14) && q.options.length % 2 === 0;
        return enonce(q) + `<div class="choix${grille ? " grille" : ""}">${q.options.map((o, k) => `<button class="option" type="button" data-k="${k}">${esc(o)}</button>`).join("")}</div><div class="zone-retour"></div>`;
      }
      if (q.type === "saisie") {
        return enonce(q) + `
          <form class="saisie" autocomplete="off">
            <input type="text" lang="${q.langue}" autocapitalize="off" autocorrect="off" spellcheck="false" enterkeyhint="done" aria-label="Ta réponse" placeholder="${q.langue === "es" ? "En espagnol…" : "En français…"}">
            ${q.langue === "es" ? `<div class="accents">${ACCENTS.map((a) => `<button type="button" data-accent="${a}">${a}</button>`).join("")}</div>` : ""}
            <div class="boutons"><button class="bouton" type="submit">Vérifier</button><button class="lien-bouton" type="button" data-action="passer">Je ne sais pas</button></div>
          </form><div class="zone-retour"></div>`;
      }
      if (q.type === "ordre") {
        return enonce(q) + `<div class="ordre-zone" aria-label="Ta phrase"></div><div class="morceaux">${q.melange.map((m, k) => `<button class="morceau" type="button" data-k="${k}" lang="es">${esc(m)}</button>`).join("")}</div>
          <div class="boutons"><button class="bouton" type="button" data-action="verifier-ordre" disabled>Vérifier</button></div><div class="zone-retour"></div>`;
      }
      if (q.type === "erreur") {
        return enonce(q) + `<div class="mots-touches" lang="es">${q.mots.map((m, k) => `<button class="mot-touche" type="button" data-k="${k}">${esc(m)}</button>`).join("")}</div><div class="zone-retour"></div>`;
      }
      if (q.type === "syllabe") {
        return enonce(q) + `<div class="syllabes" lang="es">${q.syllabes.map((s, k) => `<button class="mot-touche" type="button" data-k="${k}">${esc(s)}</button>`).join("")}</div>
          <div class="boutons">${voix.ok ? `<button class="bouton secondaire" type="button" data-parler="${esc(q.syllabes.join(""))}">🔊 Écouter le mot</button>` : ""}</div><div class="zone-retour"></div>`;
      }
      return "";
    };

    // Affiche la correction, puis le bouton « Continuer »
    const corriger = (juste, details = {}) => {
      repondu = true;
      bilan.total++;
      if (juste) bilan.justes++; else bilan.erreurs.push(q);
      noter(q.id, juste);
      source.resultat(q, juste);
      journaliser({
        k: "r", m: rubrique, c: coupe(cible), e: epreuve, a: attendu(q), id: coupe(q.cle || q.id, 120),
        q: coupe(`${(q.question || "").replace("___", "…")}${q.sous ? ` · ${q.sous}` : ""}${q.indice && q.phrase ? ` ${q.indice}` : ""}${q.etiquette && q.type === "saisie" && !q.phrase ? ` (${q.etiquette})` : ""}`),
        s: coupe(q.saisie, 120), j: juste ? 1 : 0,
      });
      const zone = $app.querySelector(".zone-retour");
      const classe = details.classe || (juste ? "juste" : "faux");
      const titres = { juste: ["Bravo !", "¡Muy bien!", "Exact !", "¡Perfecto!", "Bien vu !"], faux: ["Pas tout à fait…", "Raté, mais ça viendra.", "Presque, on y retourne."] };
      const titre = details.titre || melanger(titres[juste ? "juste" : "faux"])[0];
      zone.innerHTML = `
        <div class="retour-reponse ${classe}" role="status">
          <strong>${esc(titre)}</strong>
          ${details.attendu ? `<span class="attendu">${details.attendu}</span>` : ""}
          ${details.pourquoi ? `<span class="pourquoi">${esc(details.pourquoi)}</span>` : ""}
        </div>
        <div class="boutons">
          <button class="bouton${juste ? " vert" : ""}" type="button" data-action="continuer">Continuer</button>
          ${details.annuler ? '<button class="lien-bouton" type="button" data-action="annuler">J\'avais juste, compter ma réponse</button>' : ""}
        </div>`;
      if (q.parlerReponse) parlerAuto(q.parlerReponse);
      const continuer = zone.querySelector('[data-action="continuer"]');
      continuer.addEventListener("click", suivante);
      continuer.focus({ preventScroll: true });
      zone.querySelector('[data-action="annuler"]')?.addEventListener("click", () => {
        // l'élève estime sa réponse juste (synonyme, faute de frappe) : on la compte
        bilan.justes++;
        bilan.erreurs.pop();
        journaliser({ k: "a", m: rubrique, c: coupe(cible), e: epreuve, id: coupe(q.cle || q.id, 120) });
        noter(q.id, true);
        source.resultat(q, true);
        suivante();
      });
      zone.scrollIntoView({ behavior: "smooth", block: "nearest" });
    };

    const brancher = () => {
      if (q.type === "choix") {
        $app.querySelectorAll(".option").forEach((b) => b.addEventListener("click", () => {
          if (repondu) return;
          const choisi = q.options[b.dataset.k];
          q.saisie = choisi;
          const bonnes = q.accepte || [q.reponse];
          const juste = bonnes.includes(choisi);
          $app.querySelectorAll(".option").forEach((o) => {
            o.disabled = true;
            if (bonnes.includes(q.options[o.dataset.k])) o.classList.add("juste");
          });
          if (!juste) b.classList.add("faux");
          corriger(juste, { attendu: juste ? "" : `Réponse : ${esc(bonnes.join(" ou "))}`, pourquoi: q.pourquoi });
        }));
      }
      if (q.type === "saisie") {
        const form = $app.querySelector("form");
        const input = form.querySelector("input");
        setTimeout(() => input.focus({ preventScroll: true }), 50);
        form.querySelectorAll("[data-accent]").forEach((b) => b.addEventListener("click", () => {
          const debut = input.selectionStart ?? input.value.length, fin = input.selectionEnd ?? input.value.length;
          input.value = input.value.slice(0, debut) + b.dataset.accent + input.value.slice(fin);
          input.focus();
          input.setSelectionRange(debut + 1, debut + 1);
        }));
        const valider = (saisie) => {
          if (repondu) return;
          q.saisie = saisie == null ? "(je ne sais pas)" : saisie;
          input.readOnly = true;
          form.querySelector(".boutons").hidden = true;
          form.querySelector(".accents")?.setAttribute("hidden", "");
          const r = saisie == null ? { verdict: "faux" } : verifier(saisie, q.reponses);
          const attendu = `Réponse : <span lang="${q.langue}">${esc(q.montrer || q.reponses[0])}</span>`;
          if (r.verdict === "juste") { input.classList.add("juste"); corriger(true, { pourquoi: q.pourquoi }); }
          else if (r.verdict === "article") { input.classList.add("juste"); corriger(true, { titre: "Juste ! Pense à l'article", attendu, pourquoi: q.pourquoi }); }
          else if (r.verdict === "accent") { input.classList.add("faux"); corriger(false, { classe: "presque", titre: "Presque ! Attention aux accents", attendu, pourquoi: q.pourquoi, annuler: true }); }
          else { input.classList.add("faux"); corriger(false, { attendu, pourquoi: q.pourquoi, annuler: saisie != null && saisie.trim() !== "" }); }
        };
        form.addEventListener("submit", (e) => { e.preventDefault(); if (input.value.trim()) valider(input.value); });
        form.querySelector('[data-action="passer"]').addEventListener("click", () => valider(null));
      }
      if (q.type === "ordre") {
        const zone = $app.querySelector(".ordre-zone"), reserve = $app.querySelector(".morceaux");
        const verif = $app.querySelector('[data-action="verifier-ordre"]');
        $app.querySelectorAll(".morceau").forEach((b) => b.addEventListener("click", () => {
          if (repondu) return;
          (b.parentElement === reserve ? zone : reserve).appendChild(b);
          verif.disabled = reserve.children.length > 0;
        }));
        verif.addEventListener("click", () => {
          if (repondu) return;
          const phrase = [...zone.children].map((b) => b.textContent).join(" ");
          q.saisie = phrase;
          const juste = normaliser(phrase) === normaliser(q.morceaux.join(" "));
          zone.classList.add(juste ? "juste" : "faux");
          verif.hidden = true;
          corriger(juste, { attendu: juste ? "" : `<span lang="es">${esc(q.morceaux.join(" "))}</span>` });
        });
      }
      if (q.type === "erreur") {
        $app.querySelectorAll(".mot-touche").forEach((b) => b.addEventListener("click", () => {
          if (repondu) return;
          const mot = normaliser(q.mots[b.dataset.k]);
          q.saisie = q.mots[b.dataset.k];
          const juste = q.faux.map(normaliser).includes(mot);
          $app.querySelectorAll(".mot-touche").forEach((m) => { m.disabled = true; if (q.faux.map(normaliser).includes(normaliser(q.mots[m.dataset.k]))) m.classList.add("faux"); });
            corriger(juste, { titre: juste ? "Bien trouvé !" : "Ce n'était pas ce mot-là.", attendu: `Correction : <span lang="es">${esc(q.correction)}</span>`, pourquoi: q.pourquoi });
        }));
      }
      if (q.type === "syllabe") {
        $app.querySelectorAll(".syllabes .mot-touche").forEach((b) => b.addEventListener("click", () => {
          if (repondu) return;
          const juste = Number(b.dataset.k) === q.tonique;
          q.saisie = q.syllabes[b.dataset.k];
          $app.querySelectorAll(".syllabes .mot-touche").forEach((m) => { m.disabled = true; if (Number(m.dataset.k) === q.tonique) m.classList.add("juste"); });
          if (!juste) b.classList.add("faux");
          corriger(juste, { attendu: `<span lang="es">${q.syllabes.map((s, k) => (k === q.tonique ? `<strong>${esc(s.toUpperCase())}</strong>` : esc(s))).join("-")}</span>` });
          parlerAuto(q.syllabes.join(""));
        }));
      }
    };

    // Entrée = continuer après la correction (pratique avec un clavier). Un seul moteur à la fois.
    if (clavierActif) document.removeEventListener("keydown", clavierActif);
    clavierActif = (e) => {
      if (e.key === "Enter" && repondu && document.activeElement?.tagName !== "BUTTON") { e.preventDefault(); suivante(); }
    };
    document.addEventListener("keydown", clavierActif);
    suivante();
  }

  // Écran de fin commun
  function resultat(emoji, titre, score, texte, lignes, boutons) {
    return `<div class="resultat">
      <div class="resultat-emoji" aria-hidden="true">${emoji}</div>
      <h2>${esc(titre)}</h2>
      <div class="resultat-score">${esc(score)}</div>
      ${texte ? `<p>${esc(texte)}</p>` : ""}
      ${lignes.length ? `<div class="a-revoir"><h3>À revoir</h3><ul>${lignes.map(([a, b]) => `<li><span>${esc(a)}</span><span>${esc(b)}</span></li>`).join("")}</ul></div>` : ""}
      <div class="boutons">${boutons}</div>
    </div>`;
  }

  // =====================================================================
  // Vues : révision du jour
  // =====================================================================
  route("/revision", () => {
    const ids = aRevoir().slice(0, CFG.seances.revision);
    if (!ids.length) {
      afficher("Révision", resultat("😌", "Rien à réviser", "", "Les mots que tu apprends reviendront ici au bon moment : le lendemain, puis quelques jours plus tard…", [], '<a class="bouton" href="#/vocabulaire">Apprendre des mots</a>'));
      return;
    }
    afficher("Révision du jour", "");
    modeExercice();
    lancer(depuisListe(ids.map((id) => INDEX.get(id)())), {
      fin: (bilan) => resultat(bilan.erreurs.length ? "💪" : "🌟", "Révision terminée", `${bilan.justes} / ${bilan.total}`,
        aRevoir().length ? `Il reste ${pluriel(aRevoir().length, "question")} pour aujourd'hui.` : "Tout est révisé pour aujourd'hui. ¡Hasta mañana!",
        bilan.erreurs.map((q) => [q.question + (q.sous ? ` (${q.sous})` : ""), q.montrer || q.reponse]),
        `${aRevoir().length ? '<a class="bouton" href="#/revision" data-action="encore">Continuer la révision</a>' : ""}<a class="bouton secondaire" href="#/">Accueil</a>`),
    });
  });

  // =====================================================================
  // Vues : verbes
  // =====================================================================
  route("/verbes", () => {
    const listes = [...PAQUETS.values()].filter((p) => p.type === "verbes");
    afficher("Les verbes", `
      <div class="liste">
        ${tuile("#/verbes/conjugaison", "🔁", "", "Conjuguer", "Choisis les verbes et les temps, puis tape la bonne forme")}
        ${tuile("#/verbes/tableaux", "📋", "jaune", "Les tableaux de conjugaison", `${D.verbes.tableaux.length} verbes, tous les temps`)}
        ${tuile("#/verbes/familles", "👢", "vert", "Les familles d'irréguliers", "Verbes « botte », -zco, -go, -uir")}
      </div>
      <h2 class="section-titre">Les formes irrégulières</h2>
      <div class="liste">
        ${Object.entries(FORMES).map(([nom, f]) => {
          const ids = f.items.map((it) => it.id);
          return tuile(`#/verbes/formes/${nom}`, "", "bleu", f.titre, `${acquis(ids)} / ${ids.length} acquises`, jauge(acquis(ids), ids.length));
        }).join("")}
      </div>
      <h2 class="section-titre">Le sens des verbes</h2>
      <div class="liste">
        ${listes.map((p) => { const ids = p.cartes.map((c) => c.id); return tuile(`#/mots/${p.id}`, "", "", p.titre, `${acquis(ids)} / ${ids.length} verbes acquis`, jauge(acquis(ids), ids.length)); }).join("")}
      </div>`);
    $app.querySelectorAll(".tuile-icone").forEach((el) => { if (!el.textContent.trim()) el.textContent = el.classList.contains("bleu") ? "⚡" : "📗"; });
  });

  // ---------- Conjuguer ----------
  const GROUPES_VERBES = {
    "Les 3 modèles réguliers": ["hablar", "comer", "vivir"],
    "Les 6 indispensables": ["ser", "estar", "tener", "ir", "hacer", "poder"],
  };
  route("/verbes/conjugaison", () => {
    const tous = D.verbes.tableaux.map((t) => t.inf);
    const choisis = new Set(reglage("conjVerbes", GROUPES_VERBES["Les 6 indispensables"]));
    const temps = new Set(reglage("conjTemps", ["Presente"]));
    let vosotros = reglage("conjVosotros", true);
    const dispo = Object.keys(TEMPS);
    afficher("Conjuguer", `
      <h2 class="section-titre">Les verbes</h2>
      <div class="puces" id="groupes">${Object.keys(GROUPES_VERBES).map((g) => `<button class="puce" type="button" data-groupe="${esc(g)}">${esc(g)}</button>`).join("")}<button class="puce" type="button" data-groupe="*">Tous</button></div>
      <div class="puces espace" id="verbes">${tous.map((v) => `<button class="puce" type="button" data-verbe="${v}" aria-pressed="${choisis.has(v)}">${v}</button>`).join("")}</div>
      <h2 class="section-titre">Les temps</h2>
      <div class="puces">${dispo.map((t) => `<button class="puce" type="button" data-temps="${t}" aria-pressed="${temps.has(t)}">${TEMPS[t]}</button>`).join("")}</div>
      <h2 class="section-titre">Les personnes</h2>
      <div class="puces"><button class="puce" type="button" data-vosotros aria-pressed="${vosotros}">Avec vosotros</button></div>
      <div class="boutons"><button class="bouton" type="button" data-action="go">C'est parti (${CFG.seances.conjugaison} questions)</button></div>
      <p class="note" id="nb"></p>`);
    const compter = () => {
      let n = 0;
      for (const t of D.verbes.tableaux) if (choisis.has(t.inf)) for (const tp of temps) (t.temps[tp] || []).forEach((f, p) => { if (f && (vosotros || p !== 4)) n++; });
      $app.querySelector("#nb").textContent = n ? `${n} formes possibles avec ces choix.` : "Ce temps n'existe pas dans les tableaux de ces verbes : choisis-en d'autres.";
      $app.querySelector('[data-action="go"]').disabled = !n;
      return n;
    };
    const maj = () => {
      $app.querySelectorAll("[data-verbe]").forEach((b) => b.setAttribute("aria-pressed", choisis.has(b.dataset.verbe)));
      $app.querySelectorAll("[data-temps]").forEach((b) => b.setAttribute("aria-pressed", temps.has(b.dataset.temps)));
      regler("conjVerbes", [...choisis]); regler("conjTemps", [...temps]);
      compter();
    };
    $app.querySelectorAll("[data-groupe]").forEach((b) => b.addEventListener("click", () => {
      choisis.clear();
      (b.dataset.groupe === "*" ? tous : GROUPES_VERBES[b.dataset.groupe]).forEach((v) => choisis.add(v));
      maj();
    }));
    $app.querySelectorAll("[data-verbe]").forEach((b) => b.addEventListener("click", () => { choisis.has(b.dataset.verbe) ? choisis.delete(b.dataset.verbe) : choisis.add(b.dataset.verbe); maj(); }));
    $app.querySelectorAll("[data-temps]").forEach((b) => b.addEventListener("click", () => { temps.has(b.dataset.temps) ? temps.delete(b.dataset.temps) : temps.add(b.dataset.temps); maj(); }));
    $app.querySelector("[data-vosotros]").addEventListener("click", (e) => { vosotros = !vosotros; regler("conjVosotros", vosotros); e.currentTarget.setAttribute("aria-pressed", vosotros); compter(); });
    $app.querySelector('[data-action="go"]').addEventListener("click", () => { location.hash = "#/verbes/conjugaison/jeu"; });
    compter();
  });

  route("/verbes/conjugaison/jeu", () => {
    const choisis = new Set(reglage("conjVerbes", GROUPES_VERBES["Les 6 indispensables"]));
    const temps = reglage("conjTemps", ["Presente"]);
    const vosotros = reglage("conjVosotros", true);
    const toutes = [];
    for (const t of D.verbes.tableaux) {
      if (!choisis.has(t.inf)) continue;
      for (const tp of temps) (t.temps[tp] || []).forEach((f, p) => { if (f && (vosotros || p !== 4)) toutes.push(questionConjugaison(t, tp, p)); });
    }
    if (!toutes.length) return void (location.hash = "#/verbes/conjugaison");
    // les formes jamais vues ou ratées d'abord
    const poids = (q) => (etat.cartes[q.id]?.b || 0) + Math.random() * 2;
    const tirage = melanger(toutes).sort((a, b) => poids(a) - poids(b)).slice(0, CFG.seances.conjugaison);
    afficher("Conjuguer", "");
    modeExercice("Les terminaisons régulières\nPrésent -AR : o, as, a, amos, áis, an · -ER : o, es, e, emos, éis, en · -IR : o, es, e, imos, ís, en\nPassé simple -AR : é, aste, ó, amos, asteis, aron · -ER/-IR : í, iste, ió, imos, isteis, ieron\nImparfait -AR : aba, abas… · -ER/-IR : ía, ías…\nFutur (infinitif +) : é, ás, á, emos, éis, án\nConditionnel (infinitif +) : ía, ías, ía, íamos, íais, ían");
    lancer(depuisListe(tirage), {
      fin: (bilan) => resultat(bilan.erreurs.length ? "💪" : "🎉", bilan.erreurs.length ? "Continue !" : "Parfait !", `${bilan.justes} / ${bilan.total}`, "",
        bilan.erreurs.map((q) => [`${q.question} · ${q.etiquette} · ${q.sous}`, q.montrer]),
        '<a class="bouton" href="#/verbes/conjugaison/jeu" data-action="encore">Encore ' + CFG.seances.conjugaison + ' questions</a><a class="bouton secondaire" href="#/verbes/conjugaison">Changer les verbes ou les temps</a>'),
    });
  });

  // ---------- Tableaux ----------
  route("/verbes/tableaux", () => {
    afficher("Les tableaux", `
      <p class="intro-texte">Touche un verbe pour voir toute sa conjugaison et l'écouter.</p>
      <div class="puces">${D.verbes.tableaux.map((t) => `<a class="puce" href="#/verbes/tableau/${encodeURIComponent(t.inf)}">${t.inf}</a>`).join("")}</div>`);
  });
  route("/verbes/tableau/:inf", (inf) => {
    const t = D.verbes.tableaux.find((x) => x.inf === inf);
    if (!t) return void (location.hash = "#/verbes/tableaux");
    afficher(t.inf, `
      <p class="intro-texte"><strong>${esc(t.inf)}</strong> : ${esc(t.fr)} ${boutonEcouter(t.inf)}</p>
      <div class="infos-verbe">
        <div><small>Gérondif</small><strong lang="es">${esc(t.gerondif)}</strong></div>
        <div><small>Participe</small><strong lang="es">${esc(t.participe)}</strong></div>
        <div><small>Impératif (tú)</small><strong lang="es">${esc(t.imperatif || "—")}</strong></div>
      </div>
      ${Object.entries(t.temps).map(([tp, formes]) => `
        <div class="conj-bloc">
          <table class="conj" lang="es">
            <caption>${esc(TEMPS[tp] || tp)} ${boutonEcouter(formes.filter(Boolean).join(", "), true, `Écouter le ${TEMPS[tp] || tp}`)}</caption>
            ${formes.map((f, p) => `<tr><th>${esc(PERSONNES[p])}</th><td>${esc(f || "—")}</td></tr>`).join("")}
          </table>
        </div>`).join("")}
      <div class="boutons"><button class="bouton" type="button" data-action="entrainer">M'entraîner sur ce verbe</button></div>`);
    $app.querySelector('[data-action="entrainer"]').addEventListener("click", () => {
      regler("conjVerbes", [t.inf]);
      regler("conjTemps", Object.keys(t.temps).filter((tp) => tp !== "Perfecto"));
      location.hash = "#/verbes/conjugaison/jeu";
    });
  });

  // ---------- Familles d'irréguliers ----------
  route("/verbes/familles", () => {
    const noms = Object.keys(FAMILLES);
    const verbes = new Map();
    for (const [nom, f] of Object.entries(FAMILLES)) for (const v of f.verbes) { if (!verbes.has(v)) verbes.set(v, []); verbes.get(v).push(nom); }
    const traduction = (v) => D.verbes.listes.flatMap((l) => l.verbes).find((x) => x.es.replace(/\s*\(.*\)/, "") === v)?.fr.replace(/\s*\(.*\)/, "") || "";
    const questions = melanger([...verbes.entries()]).slice(0, CFG.seances.familles).map(([v, familles]) => ({
      type: "choix",
      id: null,
      cle: `fam:${v}`,
      etiquette: "À quelle famille appartient…",
      question: v,
      parler: v,
      indice: traduction(v),
      options: noms,
      reponse: familles[0],
      accepte: familles,
      pourquoi: familles.map((f) => `${f} : ${FAMILLES[f].exemple}`).join(" · "),
    }));
    afficher("Les familles", "");
    modeExercice("Verbes « botte » : la voyelle change, sauf à nosotros et vosotros.\ne → ie : quiero · o → ue : puedo · e → i : pido\n-zco : conozco (verbes en -ecer, -ocer, -ucir)\n-go : hago, pongo, salgo, tengo…\n-uir : construyo (on ajoute un y)");
    lancerFamilles(questions);
  });
  function lancerFamilles(questions) {
    // un verbe peut appartenir à deux familles (tener : e → ie et -go) : les deux sont justes (q.accepte)
    lancer(depuisListe(questions), {
      fin: (bilan) => resultat(bilan.erreurs.length ? "💪" : "🎉", "Fini !", `${bilan.justes} / ${bilan.total}`, "",
        bilan.erreurs.map((q) => [q.question, q.accepte.join(" ou ")]),
        '<a class="bouton" href="#/verbes/familles" data-action="encore">Encore ' + CFG.seances.familles + ' verbes</a><a class="bouton secondaire" href="#/verbes">Retour aux verbes</a>'),
    });
  }

  // ---------- Formes irrégulières ----------
  route("/verbes/formes/:nom", (nom) => {
    const f = FORMES[nom];
    if (!f) return void (location.hash = "#/verbes");
    const poids = (it) => (etat.cartes[it.id]?.b || 0) + Math.random() * 2;
    const tirage = [...f.items].sort((a, b) => poids(a) - poids(b)).slice(0, CFG.seances.formes);
    afficher(f.titre, "");
    modeExercice();
    lancer(depuisListe(tirage.map((it) => questionForme(nom, it))), {
      fin: (bilan) => resultat(bilan.erreurs.length ? "💪" : "🎉", bilan.erreurs.length ? "Continue !" : "Parfait !", `${bilan.justes} / ${bilan.total}`, "",
        bilan.erreurs.map((q) => [q.question, q.montrer]),
        `<a class="bouton" href="#/verbes/formes/${nom}" data-action="encore">Encore</a><a class="bouton secondaire" href="#/verbes">Retour aux verbes</a>`),
    });
  });

  // =====================================================================
  // Vues : grammaire (exercices des séances)
  // =====================================================================
  route("/grammaire", () => {
    const notions = [];
    for (const s of D.exercices.series) {
      let n = notions.find((x) => x.nom === s.notion);
      if (!n) notions.push((n = { nom: s.notion, series: [] }));
      n.series.push(s);
    }
    afficher("La grammaire", `
      <p class="intro-texte">Les exercices des séances, avec leur correction. Le bouton <strong>?</strong> rappelle la règle pendant l'exercice.</p>
      ${notions.map((n) => `
        <h2 class="section-titre">${esc(n.nom)}</h2>
        <div class="liste">${n.series.map((s) => {
          const meilleur = etat.series[s.id];
          return tuile(`#/grammaire/${s.id}`, meilleur === 100 ? "✅" : `S${s.seance}`, meilleur === 100 ? "vert" : "jaune", s.titre,
            `${pluriel(s.items.length, "question")}${meilleur != null ? ` · meilleur score ${meilleur} %` : ""}`);
        }).join("")}</div>`).join("")}`);
  });

  route("/grammaire/:id", (id) => {
    const s = D.exercices.series.find((x) => x.id === id);
    if (!s) return void (location.hash = "#/grammaire");
    afficher(s.titre, "");
    modeExercice(s.regle);
    const questions = melanger(s.items.map((it, k) => questionGrammaire(s, it, k)));
    lancer(depuisListe(questions), {
      fin: (bilan) => {
        const pct = Math.round((100 * bilan.justes) / bilan.total);
        if (etat.series[s.id] == null || pct > etat.series[s.id]) { etat.series[s.id] = pct; sauver(); }
        return resultat(pct === 100 ? "🎉" : pct >= 70 ? "👍" : "💪", pct === 100 ? "Parfait !" : pct >= 70 ? "C'est bien !" : "On s'accroche !", `${bilan.justes} / ${bilan.total}`, "",
          bilan.erreurs.map((q) => [q.question.replace("___", "…"), q.montrer || q.reponse || q.correction || (q.morceaux || []).join(" ")]),
          `<a class="bouton" href="#/grammaire/${s.id}" data-action="encore">Recommencer</a><a class="bouton secondaire" href="#/grammaire">Autres exercices</a>`);
      },
    });
  });

  function questionGrammaire(s, it, k) {
    const base = { id: null, cle: `g:${s.id}:${k}`, etiquette: s.consigne };
    if (s.type === "trou") {
      const reponses = [it.reponse, ...(it.accepte || [])];
      return { ...base, type: "saisie", phrase: true, question: it.texte, indice: it.indice ? `(${it.indice})` : "", reponses, montrer: it.reponse, langue: "es", parlerReponse: it.texte.replace("___", it.reponse) };
    }
    if (s.type === "choix") {
      const phrase = it.texte.includes("___");
      // « Jota ou g dur » : on entend le mot avant de répondre ; ailleurs, on entend la phrase juste après
      return { ...base, type: "choix", phrase, question: it.texte, options: it.options, reponse: it.reponse, pourquoi: it.pourquoi,
        langueQuestion: "es",
        parler: s.id === "jota" ? it.texte : null,
        parlerReponse: phrase ? it.texte.replace("___", it.reponse) : null };
    }
    if (s.type === "ordre") {
      let melange;
      do { melange = melanger(it.morceaux); } while (it.morceaux.length > 1 && melange.join(" ") === it.morceaux.join(" "));
      return { ...base, type: "ordre", question: it.morceaux.join(" "), masquerTexte: true, morceaux: it.morceaux, melange, parlerReponse: it.morceaux.join(" ") };
    }
    if (s.type === "erreur") {
      return { ...base, type: "erreur", question: it.phrase, masquerTexte: true, mots: it.phrase.split(/\s+/), faux: it.faux, correction: it.correction, pourquoi: it.pourquoi, parlerReponse: it.correction };
    }
    if (s.type === "syllabe") {
      return { ...base, type: "syllabe", question: it.syllabes.join(""), syllabes: it.syllabes, tonique: it.tonique };
    }
    throw new Error(`Type d'exercice inconnu : ${s.type} (${k})`);
  }

  // =====================================================================
  // Vues : lecture et dictée
  // =====================================================================
  route("/lecture", () => {
    afficher("Lire et écouter", `
      <p class="intro-texte">Les textes des séances : lis-les, écoute-les, puis réponds aux questions.</p>
      <div class="liste">${D.textes.textes.map((t) => {
        const s = etat.scores[`texte:${t.id}`];
        return tuile(`#/lecture/${t.id}`, s === t.questions.length ? "✅" : "📖", s === t.questions.length ? "vert" : "bleu", t.titre, `Séance ${t.seance} · ${t.niveau}${s != null ? ` · ${s} / ${t.questions.length}` : ""}`);
      }).join("")}</div>
      <h2 class="section-titre">Dictées</h2>
      <p class="intro-texte">Le téléphone te dicte le texte, morceau par morceau. Tu écris, et la correction te montre chaque accent oublié.</p>
      <div class="liste">${D.textes.dictees.map((d) => {
        const s = etat.scores[`dictee:${d.id}`];
        return tuile(`#/dictee/${d.id}`, "🎧", "", d.titre, s != null ? `Meilleur score : ${s} %` : `${pluriel(d.groupes.length, "morceau", "morceaux")}`);
      }).join("")}</div>
      ${voix.ok ? "" : '<p class="note">La lecture à voix haute n\'est pas disponible sur ce navigateur.</p>'}`);
  });

  route("/lecture/:id", (id) => {
    const t = D.textes.textes.find((x) => x.id === id);
    if (!t) return void (location.hash = "#/lecture");
    afficher(t.titre, `
      <article class="texte-lecture" lang="es">
        ${t.texte.map((p) => `<div class="paragraphe"><p>${esc(p)}</p>${boutonEcouter(p, false, "Écouter ce paragraphe")}</div>`).join("")}
      </article>
      ${t.aide ? `<details class="aide-lecture"><summary>Aide : les mots difficiles</summary><p>${esc(t.aide)}</p></details>` : ""}
      <div class="boutons">
        ${voix.ok ? '<button class="bouton secondaire" type="button" data-action="tout-lire">🔊 Écouter tout le texte</button>' : ""}
        <a class="bouton" href="#/lecture/${t.id}/questions">Répondre aux questions (${t.questions.length})</a>
      </div>`);
    $app.querySelector('[data-action="tout-lire"]')?.addEventListener("click", () => parler(t.texte.join(" ")));
  });

  route("/lecture/:id/questions", (id) => {
    const t = D.textes.textes.find((x) => x.id === id);
    if (!t) return void (location.hash = "#/lecture");
    afficher(t.titre, "");
    modeExercice(`Relis le texte si besoin : « ${t.titre} ».\n\n${t.texte.join("\n\n")}`);
    $aide.textContent = "📖";
    nettoyage = () => { $aide.textContent = "?"; };
    const questions = t.questions.map((q, k) => ({
      cle: `l:${t.id}:${k}`,
      type: "choix", id: null, etiquette: "Vrai ou faux ?", phrase: false, question: q.affirmation, langueQuestion: "fr",
      options: ["Vrai", "Faux"], reponse: q.vrai ? "Vrai" : "Faux", pourquoi: `« ${q.justification} »`,
    }));
    lancer(depuisListe(questions), {
      fin: (bilan) => {
        const cle = `texte:${t.id}`;
        if (etat.scores[cle] == null || bilan.justes > etat.scores[cle]) { etat.scores[cle] = bilan.justes; sauver(); }
        return resultat(bilan.erreurs.length ? "👍" : "🎉", bilan.erreurs.length ? "Bonne lecture !" : "Tout compris !", `${bilan.justes} / ${bilan.total}`, "", [],
          '<a class="bouton secondaire" href="#/lecture">Autres textes</a>');
      },
    });
  });
  // les questions « Vrai ou faux » ne parlent pas : ce sont des phrases en français
  // (le moteur ne lit que les questions marquées « parler »)

  route("/dictee/:id", (id) => {
    const d = D.textes.dictees.find((x) => x.id === id);
    if (!d) return void (location.hash = "#/lecture");
    afficher(d.titre, `
      <p class="intro-texte">C'est une dictée préparée : lis le texte et ses pièges, écoute-le, puis lance la dictée.</p>
      <article class="texte-lecture" lang="es"><p>${esc(d.groupes.join(" "))}</p></article>
      <details class="aide-lecture" open><summary>Les pièges à repérer</summary><p>${esc(d.pieges)}</p></details>
      <div class="boutons">
        ${voix.ok ? '<button class="bouton secondaire" type="button" data-action="ecouter">🔊 Écouter le texte</button>' : ""}
        <a class="bouton" href="#/dictee/${d.id}/jeu">${voix.ok ? "Commencer la dictée" : "Commencer (sans le son)"}</a>
      </div>`);
    $app.querySelector('[data-action="ecouter"]')?.addEventListener("click", () => parler(d.groupes.join(" ")));
  });

  route("/dictee/:id/jeu", (id) => {
    const d = D.textes.dictees.find((x) => x.id === id);
    if (!d) return void (location.hash = "#/lecture");
    afficher(d.titre, "");
    modeExercice(`Les pièges : ${d.pieges}`);
    const total = { mots: 0, ok: 0, accent: 0, faux: 0, oubli: 0 };
    let i = 0;
    const montrer = () => {
      if (i >= d.groupes.length) return fin();
      const g = d.groupes[i];
      $app.innerHTML = `
        ${barre(i, d.groupes.length)}
        <div class="question">
          <span class="question-etiquette">Écoute et écris</span>
          ${voix.ok ? `<div class="boutons deux"><button class="bouton secondaire" type="button" data-parler="${esc(g)}">🔊 Réécouter</button><button class="bouton secondaire" type="button" data-parler="${esc(g)}" data-lent="1">🐢 Lentement</button></div>`
                    : `<div class="question-texte phrase">${esc(g)}</div><p class="question-indice">(Sans le son : recopie le morceau de mémoire après l'avoir lu.)</p>`}
        </div>
        <form class="saisie" autocomplete="off">
          <input type="text" lang="es" autocapitalize="sentences" autocorrect="off" spellcheck="false" enterkeyhint="done" aria-label="Ce que tu entends">
          <div class="accents">${ACCENTS.map((a) => `<button type="button" data-accent="${a}">${a}</button>`).join("")}</div>
          <div class="boutons"><button class="bouton" type="submit">Vérifier</button></div>
        </form>
        <div class="zone-retour"></div>`;
      appliquerLargeurs($app);
      const form = $app.querySelector("form"), input = form.querySelector("input");
      if (voix.ok) setTimeout(() => parler(g), 250);
      setTimeout(() => input.focus({ preventScroll: true }), 60);
      form.querySelectorAll("[data-accent]").forEach((b) => b.addEventListener("click", () => {
        const p = input.selectionStart ?? input.value.length;
        input.value = input.value.slice(0, p) + b.dataset.accent + input.value.slice(input.selectionEnd ?? p);
        input.focus(); input.setSelectionRange(p + 1, p + 1);
      }));
      form.addEventListener("submit", (e) => {
        e.preventDefault();
        const r = comparerDictee(g, input.value);
        journaliser({ k: "d", m: "dictee", c: coupe(d.titre), id: `d:${d.id}:${i}`, q: coupe(g), s: coupe(input.value), n: r.ok, total: r.mots });
        for (const k of ["mots", "ok", "accent", "faux", "oubli"]) total[k] += r[k];
        form.hidden = true;
        $app.querySelector(".zone-retour").innerHTML = `
          <div class="dictee-diff" lang="es">${r.html}</div>
          <div class="legende"><span class="d-ok">juste</span><span class="d-accent">accent</span><span class="d-faux">orthographe</span><span class="d-oubli">oublié</span></div>
          <div class="boutons"><button class="bouton${r.ok === r.mots ? " vert" : ""}" type="button" data-action="continuer">${r.ok === r.mots ? "¡Perfecto! Continuer" : "Continuer"}</button></div>`;
        const c = $app.querySelector('[data-action="continuer"]');
        c.addEventListener("click", () => { i++; montrer(); });
        c.focus({ preventScroll: true });
      });
    };
    const fin = () => {
      const pct = Math.round((100 * total.ok) / total.mots);
      journaliser({ k: "f", m: "dictee", c: coupe(d.titre), n: total.ok, total: total.mots });
      const cle = `dictee:${d.id}`;
      if (etat.scores[cle] == null || pct > etat.scores[cle]) { etat.scores[cle] = pct; sauver(); }
      marquerJour();
      $app.innerHTML = resultat(pct >= 90 ? "🏆" : pct >= 60 ? "👍" : "💪", "Dictée terminée", `${pct} %`, `${total.ok} mots justes sur ${total.mots}.`,
        [["Accents oubliés ou en trop", total.accent], ["Mots mal écrits", total.faux], ["Mots oubliés", total.oubli]].filter(([, n]) => n),
        `<a class="bouton" href="#/dictee/${d.id}">Revoir le texte</a><a class="bouton secondaire" href="#/lecture">Retour</a>`);
    };
    montrer();
  });

  // Compare mot à mot ce qui a été écrit avec le texte : alignement (plus longue sous-suite
  // commune sans les accents), puis chaque mot est juste, à corriger (accent ou orthographe) ou oublié.
  function comparerDictee(attendu, saisi) {
    const mots = (s) => s.split(/\s+/).filter((m) => normaliser(m));
    const A = mots(attendu), S = mots(saisi);
    const cle = (m) => sansAccents(normaliser(m));
    const n = A.length, m = S.length;
    const L = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = cle(A[i]) === cle(S[j]) ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
    const r = { mots: n, ok: 0, accent: 0, faux: 0, oubli: 0, html: "" };
    const morceaux = [];
    let i = 0, j = 0, enAttente = [];
    const viderAttente = () => {
      // mots écrits qui ne correspondent à rien : on les associe aux mots manquants voisins
      enAttente.forEach(({ a, s }) => {
        if (s != null) { r.faux++; morceaux.push(`<span class="d-faux"><span class="d-saisi">${esc(s)}</span>${esc(a)}</span>`); }
        else { r.oubli++; morceaux.push(`<span class="d-oubli">${esc(a)}</span>`); }
      });
      enAttente = [];
    };
    const sansPaire = [];
    while (i < n || j < m) {
      if (i < n && j < m && cle(A[i]) === cle(S[j])) {
        for (let k = 0; k < enAttente.length && sansPaire.length; k++) if (enAttente[k].s == null) enAttente[k].s = sansPaire.shift();
        sansPaire.length = 0;
        viderAttente();
        if (normaliser(A[i]) === normaliser(S[j])) { r.ok++; morceaux.push(`<span class="d-ok">${esc(A[i])}</span>`); }
        else { r.accent++; morceaux.push(`<span class="d-accent" title="tu as écrit : ${esc(S[j])}">${esc(A[i])}</span>`); }
        i++; j++;
      } else if (j < m && (i >= n || L[i][j + 1] >= L[i + 1][j])) { sansPaire.push(S[j]); j++; }
      else { enAttente.push({ a: A[i], s: null }); i++; }
    }
    for (let k = 0; k < enAttente.length && sansPaire.length; k++) if (enAttente[k].s == null) enAttente[k].s = sansPaire.shift();
    viderAttente();
    r.html = morceaux.join(" ");
    return r;
  }

  // =====================================================================
  // Événements globaux
  // =====================================================================
  document.addEventListener("click", (e) => {
    const p = e.target.closest("[data-parler]");
    if (p) { e.preventDefault(); e.stopPropagation(); parler(p.dataset.parler, p.dataset.lent === "1"); return; }
    // « Encore » pointe vers l'adresse courante : on relance la vue à la main
    if (e.target.closest('[data-action="encore"]')) { e.preventDefault(); naviguer(); return; }
    if (e.target.closest('[data-action="retour"]')) { location.hash = `#${$retour.dataset.parent || "/"}`; return; }
    if (e.target.closest('[data-action="regle"]')) {
      document.getElementById("feuille-titre").textContent = $aide.textContent === "📖" ? "Le texte" : "Rappel de la règle";
      document.getElementById("feuille-texte").textContent = regleCourante;
      document.getElementById("feuille").hidden = false;
      return;
    }
    if (e.target.closest('[data-action="fermer-feuille"]')) document.getElementById("feuille").hidden = true;
  }, true);
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") document.getElementById("feuille").hidden = true; });
  window.addEventListener("hashchange", naviguer);

  // =====================================================================
  // Démarrage
  // =====================================================================
  // adresse des données avec leur empreinte (data.json?v=…), écrite au build
  const donnees = document.querySelector('meta[name="donnees"]')?.content || "data.json";
  // Premier lancement : l'élève donne son prénom et apprend que ses résultats sont partagés
  function accueillir(changement = false) {
    document.body.classList.add("en-exercice");
    $retour.hidden = !changement;
    $retour.dataset.parent = "/";
    $aide.hidden = true;
    $titre.textContent = "¡Bienvenida!";
    $app.innerHTML = `
      <section class="salut">
        <h2>${changement ? "Ton prénom" : "¡<em>Hola</em>!"}</h2>
        <p>${changement ? "Le prénom qui accompagne tes résultats." : "Bienvenue dans ${esc(CFG.nom)}, pour t'entraîner à l'espagnol entre les cours."}</p>
      </section>
      <form class="saisie" autocomplete="off">
        <label class="question-etiquette" for="prenom">Comment t'appelles-tu ?</label>
        <input id="prenom" type="text" maxlength="40" autocapitalize="words" autocomplete="given-name" required value="${esc(etat.eleve || "")}" placeholder="Ton prénom">
        <div class="retour-reponse presque"><strong>À savoir</strong><span class="pourquoi">${esc(CFG.information)}</span></div>
        <div class="boutons"><button class="bouton" type="submit">${changement ? "Enregistrer" : esc(CFG.nom)}</button></div>
      </form>`;
    const form = $app.querySelector("form");
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const prenom = form.querySelector("input").value.trim().replace(/\s+/g, " ").slice(0, 40);
      if (!prenom) return;
      etat.eleve = prenom;
      if (!etat.appareil) {
        const octets = crypto.getRandomValues(new Uint8Array(16));
        etat.appareil = [...octets].map((o) => o.toString(16).padStart(2, "0")).join("");
      }
      sauver();
      envoyer();
      if (location.hash === "#/" || !location.hash) naviguer(); else location.hash = "#/";
    });
  }

  fetch(donnees)
    .then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); })
    .then((json) => { D = json; appliquerReglages(json.reglages); preparer(); if (etat.eleve) { naviguer(); envoyer(); } else accueillir(); })
    .catch(() => { $app.innerHTML = '<p class="vide">Impossible de charger les exercices. Vérifie ta connexion, puis recharge la page.</p>'; });
})();
