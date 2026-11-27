// Panneau d'administration : jauges, confirmation des suppressions, vérification du JSON.
// (Aucun script en ligne : la politique de sécurité n'autorise que ce fichier.)
document.querySelectorAll("[data-largeur]").forEach((el) => { el.style.width = `${el.dataset.largeur}%`; });
document.querySelectorAll("[data-hauteur]").forEach((el) => { el.style.height = `${Math.max(Number(el.dataset.hauteur), 2)}%`; });

document.querySelectorAll("form[data-confirmer]").forEach((f) => f.addEventListener("submit", (e) => {
  if (!confirm(f.dataset.confirmer)) e.preventDefault();
}));

// Éditeur : le JSON est vérifié pendant la frappe, et l'enregistrement bloqué s'il est invalide
document.querySelectorAll("textarea[data-json]").forEach((zone) => {
  const etat = zone.form.querySelector(".etat-json");
  const bouton = zone.form.querySelector("button[type=submit]");
  const verifier = () => {
    try {
      JSON.parse(zone.value);
      etat.textContent = "JSON valide.";
      etat.className = "etat-json ok";
      bouton.disabled = false;
    } catch (e) {
      etat.textContent = `JSON invalide : ${e.message}`;
      etat.className = "etat-json ko";
      bouton.disabled = true;
    }
  };
  zone.addEventListener("input", verifier);
  // Tab insère deux espaces au lieu de quitter la zone
  zone.addEventListener("keydown", (e) => {
    if (e.key !== "Tab" || e.shiftKey) return;
    e.preventDefault();
    const { selectionStart: d, selectionEnd: f } = zone;
    zone.value = zone.value.slice(0, d) + "  " + zone.value.slice(f);
    zone.selectionStart = zone.selectionEnd = d + 2;
  });
  verifier();
});
