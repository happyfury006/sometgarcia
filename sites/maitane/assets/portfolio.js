// Portfolio immersif : épinglage des projets, transitions entre planches, inertie du défilement.
// Le défilement reste celui du navigateur ; seules les positions des planches sont lissées (inertie).
(() => {
  const html = document.documentElement;
  html.classList.add("js");
  const reduit = matchMedia("(prefers-reduced-motion: reduce)");
  const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
  const lisse = (t) => t * t * (3 - 2 * t);

  const chaps = [...document.querySelectorAll(".chap")].map((el) => {
    const couches = [...el.querySelectorAll(".couche")];
    return {
      el, couches, top: 0, h: 0, num: el.dataset.num, titre: el.dataset.titre,
      slug: el.id, texteIntro: el.querySelector(".intro-texte"), visuelIntro: el.querySelector(".intro-visuel"),
      lien: document.querySelector(`.points a[data-slug="${el.id}"]`),
    };
  });
  const hero = document.querySelector(".hero");
  const heroImg = hero.querySelector("img");
  const barre = document.querySelector(".barre");
  const etat = document.querySelector(".etat");
  const points = document.querySelector(".points");
  const etatNum = etat.querySelector(".etat-num");
  const etatTitre = etat.querySelector(".etat-titre");
  const etatPas = etat.querySelector(".etat-pas");

  let pin = false, vh = innerHeight, ys = scrollY, haut = 1, tourne = false, derniere = "";

  // ---------- mesures ----------
  function mesure() {
    vh = innerHeight;
    const veut = !reduit.matches && innerWidth >= 820 && innerWidth / innerHeight >= 1.05;
    if (veut !== pin) { pin = veut; html.classList.toggle("pin", pin); if (!pin) reinitialise(); }
    chaps.forEach((c) => {
      const r = c.el.getBoundingClientRect(); c.top = r.top + scrollY; c.h = r.height;
      // position du collage dans la page de titre (indépendante des transformations) : point de départ de l'agrandissement
      const v = c.visuelIntro && c.visuelIntro.querySelector("img");
      c.collage = null;
      if (v && pin) {
        let l = 0, t = 0, n = v;
        while (n && n !== c.couches[0]) { l += n.offsetLeft; t += n.offsetTop; n = n.offsetParent; }
        c.collage = { l, t, w: v.offsetWidth, h: v.offsetHeight };
      }
    });
    haut = document.documentElement.scrollHeight - vh;
    ys = scrollY;
    rendre();
  }
  function reinitialise() {
    chaps.forEach((c) => {
      c.el.style.removeProperty("--e");
      c.couches.forEach((co) => { co.removeAttribute("style"); co.querySelectorAll("img").forEach((i) => i.removeAttribute("style")); });
      [c.texteIntro, c.visuelIntro].forEach((x) => x && x.removeAttribute("style"));
      fermeFeuille(c);
    });
    etat.classList.remove("visible");
    points.classList.remove("visible");
  }

  // ---------- transitions : une par planche, qui tournent ----------
  const ENTREES = [
    (co, img, u) => { co.style.clipPath = `inset(${(1 - u) * 100}% 0 0 0)`; return `translateY(${(1 - u) * -7}%)`; },        // rideau qui monte
    (co, img, u) => { co.style.clipPath = `inset(0 0 0 ${(1 - u) * 100}%)`; return `translateX(${(1 - u) * 7}%)`; },         // rideau qui vient de la droite
    (co, img, u) => { co.style.clipPath = `circle(${u * 76}% at 50% 50%)`; return `scale(${1 + (1 - u) * 0.22})`; },           // iris qui s'ouvre
    (co, img, u) => { co.style.opacity = u; return `scale(${1 + (1 - u) * 0.12})`; },                                          // fondu avec zoom arrière
  ];

  function rendreChapitre(c) {
    const L = c.couches.length;
    const p = clamp((ys - c.top) / (c.h - vh));
    const t = Math.min(L - 1, p * (L - 1 + 0.45));
    // avancement d'entrée de chaque planche (0 = cachée, 1 = en place)
    const u = c.couches.map((_, i) => (i === 0 ? 1 : lisse(clamp((t - (i - 1) - 0.18) / 0.64))));

    // arrivée du chapitre : le titre s'écrit, le collage se redresse
    c.el.style.setProperty("--e", clamp((vh - (c.top - ys)) / (vh * 0.85)).toFixed(4));

    c.couches.forEach((co, i) => {
      const sortie = u[i + 1] || 0;
      if (i === 0) {
        const o = clamp(1 - sortie * 1.6);
        if (c.texteIntro) c.texteIntro.style.transform = `translateY(${-sortie * 9}vh)`;
        if (c.visuelIntro) c.visuelIntro.style.transform = "";
        co.style.opacity = 1; co.style.filter = sortie ? `brightness(${1 - sortie * 0.25})` : "";
        if (c.texteIntro) c.texteIntro.style.opacity = o;
        return;
      }
      const img = co.querySelector("img");
      co.style.clipPath = ""; co.style.opacity = "";
      let entree;
      if (i === 1 && c.collage) {
        // la première planche naît du collage : le cadre s'agrandit jusqu'à remplir l'écran
        const k = c.collage, W = co.offsetWidth, H = co.offsetHeight, e = lisse(u[i]);
        co.style.clipPath = `inset(${k.t * (1 - e)}px ${(W - k.l - k.w) * (1 - e)}px ${(H - k.t - k.h) * (1 - e)}px ${k.l * (1 - e)}px)`;
        entree = `scale(${1.18 - e * 0.18})`;
      } else entree = ENTREES[(i - 1) % ENTREES.length](co, img, u[i]);
      img.style.transform = `${entree} scale(${1 + sortie * 0.06})`;
      co.style.visibility = u[i] > 0.002 ? "visible" : "hidden";
      co.style.zIndex = i;
    });
    return { t, p, L };
  }

  function rendre() {
    // barre de lecture
    barre.style.transform = `scaleX(${haut > 0 ? clamp(ys / haut) : 0})`;
    // couverture : zoom lent et glissement
    if (ys < vh * 1.2) {
      const k = clamp(ys / vh);
      heroImg.style.animation = "none"; heroImg.style.opacity = 1;
      heroImg.style.transform = pin || !reduit.matches ? `translateY(${ys * 0.28}px) scale(${1 + k * 0.1})` : "";
    }
    if (!pin) return;

    let actif = null, infos = null;
    chaps.forEach((c) => {
      const proche = ys > c.top - vh * 1.1 && ys < c.top + c.h + vh * 0.1;
      if (!proche) return;
      const r = rendreChapitre(c);
      if (ys >= c.top - vh * 0.4 && ys < c.top + c.h - vh * 0.6) { actif = c; infos = r; }
    });

    // indicateurs
    chaps.forEach((c) => c.lien && c.lien.classList.toggle("actif", c === actif));
    if (actif) {
      const pas = Math.round(infos.t) + 1;
      const texte = `${actif.num} — ${actif.titre} · ${pas}/${infos.L}`;
      if (texte !== derniere) { derniere = texte; etatNum.textContent = actif.num; etatTitre.textContent = `— ${actif.titre}`; etatPas.textContent = `· ${pas}/${infos.L}`; }
    }
    etat.classList.toggle("visible", !!actif);
    points.classList.toggle("visible", ys > vh * 0.6);
  }

  function boucle() {
    ys += (scrollY - ys) * 0.12;
    if (Math.abs(scrollY - ys) < 0.4) ys = scrollY;
    rendre();
    if (ys !== scrollY) requestAnimationFrame(boucle); else tourne = false;
  }
  function demande() { if (!tourne) { tourne = true; requestAnimationFrame(boucle); } }
  addEventListener("scroll", demande, { passive: true });
  addEventListener("resize", () => { clearTimeout(mesure.id); mesure.id = setTimeout(mesure, 120); });
  reduit.addEventListener?.("change", mesure);

  // ---------- textes « À propos » / « Concept » ----------
  function fermeFeuille(c) {
    const f = c.el.querySelector(".feuille"), b = c.el.querySelector(".lire");
    if (!f) return;
    f.classList.remove("ouverte"); b && b.setAttribute("aria-expanded", "false");
  }
  chaps.forEach((c) => {
    const f = c.el.querySelector(".feuille"), b = c.el.querySelector(".lire");
    if (!f || !b) return;
    b.addEventListener("click", () => {
      const ouvre = !f.classList.contains("ouverte");
      f.classList.toggle("ouverte", ouvre); b.setAttribute("aria-expanded", String(ouvre));
      if (ouvre) f.querySelector(".feuille-fermer").focus({ preventScroll: true });
    });
    f.querySelector(".feuille-fermer").addEventListener("click", () => { fermeFeuille(c); b.focus({ preventScroll: true }); });
  });
  addEventListener("keydown", (e) => { if (e.key === "Escape") chaps.forEach(fermeFeuille); });

  // ---------- apparitions (sommaire, fin, et planches en mode lecture) ----------
  if ("IntersectionObserver" in window) {
    const obs = new IntersectionObserver((es) => es.forEach((en) => { if (en.isIntersecting) { en.target.classList.add("vu"); obs.unobserve(en.target); } }), { threshold: 0.12 });
    document.querySelectorAll(".apparait").forEach((el) => obs.observe(el));
    // en mode lecture, chaque planche apparaît en glissant
    document.querySelectorAll(".couche").forEach((co) => { co.classList.add("apparait"); obs.observe(co); });
    // en mode épinglé, les planches sont pilotées par le défilement : on retire l'apparition
    const nettoie = () => document.querySelectorAll(".couche").forEach((co) => co.classList.toggle("apparait", !pin));
    new MutationObserver(nettoie).observe(html, { attributes: true, attributeFilter: ["class"] });
  }

  // ---------- aperçu qui suit la souris dans le sommaire ----------
  const apercu = document.querySelector(".apercu");
  const liens = document.querySelectorAll(".sommaire a");
  if (apercu && matchMedia("(hover: hover)").matches) {
    let ax = 0, ay = 0, bx = 0, by = 0, actifLien = false, rafId = 0;
    const suit = () => {
      ax += (bx - ax) * 0.16; ay += (by - ay) * 0.16;
      apercu.style.transform = `translate3d(${ax + 28}px, ${ay - apercu.offsetHeight / 2}px, 0) rotate(${(bx - ax) * 0.03}deg)`;
      rafId = actifLien || Math.abs(bx - ax) > 0.5 ? requestAnimationFrame(suit) : 0;
    };
    liens.forEach((a) => {
      a.addEventListener("pointerenter", (e) => {
        apercu.src = a.dataset.cover; apercu.classList.add("visible"); actifLien = true;
        if (!rafId) { ax = bx = e.clientX; ay = by = e.clientY; rafId = requestAnimationFrame(suit); }
      });
      a.addEventListener("pointermove", (e) => { bx = e.clientX; by = e.clientY; });
      a.addEventListener("pointerleave", () => { apercu.classList.remove("visible"); actifLien = false; });
    });
  }

  mesure();
  addEventListener("load", mesure);   // les images chargées peuvent décaler les hauteurs
})();
