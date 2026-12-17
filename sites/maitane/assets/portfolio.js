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
  // scènes : couverture, sommaire, projets, fin (dans l'ordre de la page)
  const scenes = [...document.querySelectorAll(".hero, .sommaire, .chap, .fin")].map((sec) => ({
    sec, el: sec.classList.contains("chap") ? sec.querySelector(".stage") : sec.querySelector(":scope > .scene"), top: 0, h: 0,
  }));
  const hero = document.querySelector(".hero");
  const heroImg = hero.querySelector("img");
  const barre = document.querySelector(".barre");
  const etat = document.querySelector(".etat");
  const points = document.querySelector(".points");
  const etatNum = etat.querySelector(".etat-num");
  const etatTitre = etat.querySelector(".etat-titre");
  const etatPas = etat.querySelector(".etat-pas");

  let pin = false, vh = innerHeight, ys = scrollY, haut = 1, tourne = false, derniere = "", arrets = [], anime = false;

  // ---------- mesures ----------
  function mesure() {
    vh = innerHeight;
    const veut = !reduit.matches && innerWidth >= 820 && innerHeight >= 600 && innerWidth / innerHeight >= 1.05;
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
    scenes.forEach((sc) => { const r = sc.sec.getBoundingClientRect(); sc.top = r.top + scrollY; sc.h = r.height; });
    haut = document.documentElement.scrollHeight - vh;
    calculeArrets();
    construitPanos();
    ys = scrollY;
    rendre();
  }
  function reinitialise() {
    scenes.forEach((sc) => { sc.el.removeAttribute("style"); sc.sec.style.removeProperty("--w"); });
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
    const t = p * (L - 1);
    // avancement d'entrée de chaque planche (0 = cachée, 1 = en place)
    const u = c.couches.map((_, i) => (i === 0 ? 1 : clamp(t - (i - 1))));   // l'adoucissement vient du défilement par pas

    // arrivée du chapitre : le titre s'écrit, le collage se redresse
    c.el.style.setProperty("--e", clamp((vh - (c.top - ys)) / (vh * 0.85)).toFixed(4));

    c.couches.forEach((co, i) => {
      const sortie = u[i + 1] || 0;
      if (i === 0) {
        const o = clamp(1 - sortie * 1.6);
        if (c.texteIntro) c.texteIntro.style.transform = `translateY(${-sortie * 9}vh)`;
        co.style.opacity = 1; co.style.filter = sortie ? `brightness(${1 - sortie * 0.25})` : "";
        if (c.texteIntro) c.texteIntro.style.opacity = o;
        return;
      }
      const img = co.querySelector("img");
      co.style.clipPath = ""; co.style.opacity = "";
      if (co.classList.contains("couche-pano")) {
        // la planche des modèles devient un panorama 3D : fondu, la courbe se déploie
        co.style.opacity = u[i]; co.dataset.u = u[i];
        co.style.visibility = u[i] > 0.002 ? "visible" : "hidden"; co.style.zIndex = i;
        return;
      }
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


  // Une scène arrive pendant le dernier écran de défilement de la précédente : elle la recouvre sur place (cercle ou rideau).
  function rendreScenes() {
    scenes.forEach((sc, i) => {
      const w = i === 0 ? 1 : clamp((ys - (sc.top - vh)) / vh);
      const suivante = scenes[i + 1];
      const wSuiv = suivante ? clamp((ys - (suivante.top - vh)) / vh) : 0;
      const visible = w > 0.001 && wSuiv < 0.999;
      sc.el.style.visibility = visible ? "visible" : "hidden";
      sc.el.style.zIndex = i + 1;
      sc.sec.style.setProperty("--w", w.toFixed(4));
      if (!visible || i === 0) return;
      if (w >= 0.999) sc.el.style.clipPath = "none";
      else if (i % 2 === 1) sc.el.style.clipPath = `circle(${w * 76}% at 50% 50%)`;                 // iris
      else sc.el.style.clipPath = `inset(0 0 0 ${(1 - w) * 100}%)`;                                    // rideau venu de la droite
    });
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
    rendreScenes();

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
    if (anime) ys = scrollY; else ys += (scrollY - ys) * 0.12;
    if (Math.abs(scrollY - ys) < 0.4) ys = scrollY;
    rendre();
    if (ys !== scrollY) requestAnimationFrame(boucle); else tourne = false;
  }
  function demande() { if (!tourne) { tourne = true; requestAnimationFrame(boucle); } }
  addEventListener("scroll", demande, { passive: true });
  addEventListener("resize", () => { clearTimeout(mesure.id); mesure.id = setTimeout(mesure, 120); });
  reduit.addEventListener?.("change", mesure);


  // ---------- défilement par pas : l'écran est toujours centré sur une planche ----------
  // Un geste (molette, glissement, flèche) mène à la planche suivante ou précédente, avec une animation ; on ne s'arrête jamais entre deux.
  const haute = (id) => { const el = document.getElementById(id); return el ? el.getBoundingClientRect().top + scrollY : 0; };
  const arretsDe = {};   // identifiant de section -> position du premier arrêt
  function calculeArrets() {
    arrets = []; Object.keys(arretsDe).forEach((k) => delete arretsDe[k]);
    if (!pin) return;
    const max = Math.max(0, haut);
    const ajoute = (y, id) => { y = Math.round(Math.min(max, Math.max(0, y))); arrets.push(y); if (id && !(id in arretsDe)) arretsDe[id] = y; };
    ajoute(0, "debut");
    ajoute(haute("sommaire"), "sommaire");
    chaps.forEach((c) => { const n = c.couches.length; for (let j = 0; j < n; j++) ajoute(c.top + (n > 1 ? (j / (n - 1)) * (c.h - vh) : 0), j === 0 ? c.slug : null); });
    ajoute(haute("merci"), "merci");
    arrets = [...new Set(arrets)].sort((a, b) => a - b);
  }
  const douceur = (k) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);
  function va(cible, duree) {
    const depart = scrollY, dist = cible - depart;
    if (Math.abs(dist) < 1) return;
    const d = duree || clamp(900 + (Math.abs(dist) / vh) * 200, 1000, 2000);
    const t0 = performance.now();
    anime = true;
    const image = (now) => {
      const k = clamp((now - t0) / d);
      const y = k >= 1 ? cible : depart + dist * douceur(k);
      scrollTo({ top: y, behavior: "instant" });
      ys = y; rendre();
      if (k < 1) requestAnimationFrame(image); else { anime = false; derniereAction = performance.now(); }
    };
    requestAnimationFrame(image);
  }
  let derniereAction = 0, dernierGeste = 0, derniereAmpleur = 0;
  function pas(sens) {
    if (!arrets.length) return;
    const y = scrollY;
    const cible = sens > 0 ? arrets.find((a) => a > y + 3) : [...arrets].reverse().find((a) => a < y - 3);
    if (cible !== undefined) va(cible);
  }
  addEventListener("wheel", (e) => {
    if (!pin || e.ctrlKey) return;
    if (e.target.closest && e.target.closest(".feuille.ouverte")) return;
    e.preventDefault();
    const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY, a = Math.abs(dy), now = performance.now();
    // pendant l'animation, et pour la traîne d'un pavé tactile, les événements suivants sont ignorés
    const nouveauGeste = !anime && (now - dernierGeste > 180 || a > derniereAmpleur + 6);
    dernierGeste = now; derniereAmpleur = a;
    if (nouveauGeste && a >= 4) pas(dy > 0 ? 1 : -1);
  }, { passive: false });
  addEventListener("keydown", (e) => {
    if (!pin || e.altKey || e.ctrlKey || e.metaKey) return;
    const interactif = e.target.closest && e.target.closest("button, a, input, textarea, select");
    let sens = 0;
    if (e.key === "ArrowDown" || e.key === "PageDown") sens = 1;
    else if (e.key === "ArrowUp" || e.key === "PageUp") sens = -1;
    else if (e.key === " " && !interactif) sens = e.shiftKey ? -1 : 1;
    else if (e.key === "Home") { e.preventDefault(); if (!anime) va(arrets[0]); return; }
    else if (e.key === "End") { e.preventDefault(); if (!anime) va(arrets[arrets.length - 1]); return; }
    if (!sens) return;
    e.preventDefault();
    if (!anime) pas(sens);
  });
  let toucheY = null;
  addEventListener("touchstart", (e) => { toucheY = e.touches.length === 1 ? e.touches[0].clientY : null; }, { passive: true });
  addEventListener("touchmove", (e) => { if (pin && !(e.target.closest && e.target.closest(".feuille.ouverte"))) e.preventDefault(); }, { passive: false });
  addEventListener("touchend", (e) => {
    if (!pin || toucheY === null || (e.target.closest && e.target.closest(".feuille.ouverte"))) return;
    const dy = toucheY - e.changedTouches[0].clientY; toucheY = null;
    if (Math.abs(dy) > 45 && !anime) pas(dy > 0 ? 1 : -1);
  }, { passive: true });
  // liens internes (sommaire, points, en-tête) : même animation
  document.addEventListener("click", (e) => {
    const a = e.target.closest && e.target.closest('a[href^="#"]');
    if (!pin || !a) return;
    const id = a.getAttribute("href").slice(1);
    if (!(id in arretsDe)) return;
    e.preventDefault();
    if (!anime) va(arretsDe[id]);
  });
  // si la position a été changée autrement (barre de défilement, recherche dans la page) : on se cale sur la planche la plus proche
  let calage = 0;
  addEventListener("scroll", () => {
    if (!pin) return;
    clearTimeout(calage);
    calage = setTimeout(() => {
      if (anime || !arrets.length) return;
      const y = scrollY, proche = arrets.reduce((m, a) => (Math.abs(a - y) < Math.abs(m - y) ? a : m), arrets[0]);
      if (Math.abs(proche - y) > 2) va(proche, 700);
    }, 220);
  }, { passive: true });


  // ---------- 3D : panorama des modèles et inclinaison du collage ----------
  const souris = { x: 0, y: 0 }, lisseS = { x: 0, y: 0 };
  addEventListener("pointermove", (e) => { souris.x = (e.clientX / innerWidth) * 2 - 1; souris.y = (e.clientY / innerHeight) * 2 - 1; }, { passive: true });
  const panos = [...document.querySelectorAll(".couche-pano")].map((co) => ({ co, cyl: co.querySelector(".pano"), img: co.querySelector("img"), largeur: 0 }));
  const ARC = 1.75;   // ouverture du panorama en radians (environ 100°)
  const TRANCHES = 44;
  function construitPanos() {
    if (!pin) return;
    const W = Math.round(Math.min(innerWidth, vh * 16 / 9) * 0.96), H = Math.round((W * 9) / 16);
    panos.forEach((p) => {
      if (p.largeur === W) return;
      p.largeur = W;
      const src = p.img.currentSrc || p.img.src, sw = W / TRANCHES, R = W / ARC;
      p.cyl.textContent = "";
      p.R = R;
      for (let i = 0; i < TRANCHES; i++) {
        const t = document.createElement("div");
        t.className = "pano-tranche";
        const a = ((i + 0.5 - TRANCHES / 2) * ARC) / TRANCHES;
        t.style.cssText = `width:${sw + 1}px;height:${H}px;margin:${-H / 2}px 0 0 ${-sw / 2}px;background-image:url("${src}");background-size:${W}px ${H}px;background-position:${-i * sw}px 0;transform:rotateY(${a}rad) translateZ(${R}px)`;
        p.cyl.appendChild(t);
      }
    });
  }
  let t3d = 0;
  function scene3d(now) {
    requestAnimationFrame(scene3d);
    if (!pin) return;
    lisseS.x += (souris.x - lisseS.x) * 0.06; lisseS.y += (souris.y - lisseS.y) * 0.06;
    chaps.forEach((c) => {
      if (!(ys > c.top - vh && ys < c.top + c.h + vh * 0.1) || !c.visuelIntro) return;
      c.visuelIntro.style.setProperty("--ty", `${(lisseS.x * 9).toFixed(2)}deg`);
      c.visuelIntro.style.setProperty("--tx", `${(-lisseS.y * 7).toFixed(2)}deg`);
    });
    panos.forEach((p) => {
      const u = parseFloat(p.co.dataset.u || 0);
      if (u <= 0.002 || !p.R) return;
      const derive = Math.sin(now / 2600) * 0.025;
      const base = (1 - u) * -0.95;   // à l'arrivée le panorama tourne et se place de face
      p.cyl.style.transform = `translateZ(${-p.R * (1 + (1 - u) * 0.15)}px) rotateX(${(-lisseS.y * 5.5).toFixed(2)}deg) rotateY(${(base + lisseS.x * 0.3 + derive).toFixed(4)}rad)`;
    });
  }
  requestAnimationFrame(scene3d);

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
