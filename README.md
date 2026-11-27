# sometgarcia.fr

Les sites du domaine `sometgarcia.fr`, générés en HTML statique. Aucune dépendance : il suffit de Node 20+.

| Site | Adresse | Dossier |
|---|---|---|
| Accueil familial | https://sometgarcia.fr | `sites/racine/` |
| Portfolio de Julen | https://julen.sometgarcia.fr | `sites/julen/` |
| Site de Maitane | https://maitane.sometgarcia.fr | `sites/maitane/` |

```bash
npm run build   # génère dist/racine/, dist/julen/ et dist/maitane/
npm run dev     # génère puis sert chaque site sur son port :
                #   racine  http://localhost:4321
                #   julen   http://localhost:4322
                #   maitane http://localhost:4323
```

Chaque site a la même structure : `build.mjs` (le générateur), `content/` (les textes en JSON), `assets/` (CSS et JS) et `public/` (images, PDF, robots.txt, copiés tels quels). Le dossier `commun/` contient les utilitaires partagés et le `.htaccess` copié dans chaque site (HTTPS, en-têtes de sécurité, page 404).

## Portfolio de Julen

| Fichier | Ce qu'il contient |
|---|---|
| `content/site.json` | Nom, accroche, statut de recherche de stage, présentation, compétences, contacts |
| `content/projets/*.json` | Un fichier par projet |
| `public/cv.pdf` | Le CV (bouton « Télécharger le CV ») |
| `public/images/` | Captures et graphiques des projets, référencés par `"image": "/images/xxx.png"` |

Tout ce qui contient `[À REMPLACER]` est à réécrire : le build le signale.

Champs communs d'un projet : `slug` (l'URL), `type` (`"data"`, `"web"` ou `"logiciel"`), `titre`, `resume`, `date` (`"AAAA-MM"`), `vedette` (affiché sur l'accueil), `stack`, `role`, `liens` (`jouer`, `depot`, `demo`, `notebook`, tous facultatifs ; `jouer` mène à une page du site, par exemple `/jeux/quantik/`), `image`.

- **`data`** : `question`, `donnees`, `methode`, `resultats` (liste de `{ "valeur", "libelle" }`, le premier s'affiche sur la carte), `conclusion`.
- **`web`** et **`logiciel`** : `contexte`, `contributions` (liste), `difficulte`.

Les catégories (libellé, préfixe du code de mission, filtre de la page Missions) sont définies dans la table `TYPES` de `sites/julen/build.mjs`.

### Langues du portfolio

Le portfolio existe en français (à la racine), en anglais (`/en/`) et en espagnol (`/es/`). Le français reste la langue de base : `content/site.json` et `content/projets/*.json`.

| Fichier | Ce qu'il contient |
|---|---|
| `content/i18n/<langue>/ui.json` | Textes de l'interface (menus, titres de sections, boutons) |
| `content/i18n/<langue>/site.json` | Seulement les textes traduits de `site.json` (titre, accroche, présentation, domaines, groupes de compétences, langues) |
| `content/i18n/<langue>/projets/<même nom que le fichier français>.json` | Seulement les textes traduits du projet (titre, résumé, rôle, contexte, contributions...) |

Les champs communs (slug, type, date, stack, liens, images) ne sont écrits qu'une fois, dans les fichiers français. Un projet sans traduction s'affiche en français et le build le signale. Pour ajouter une langue : un dossier `content/i18n/<langue>/` et la langue dans `LANGUES` de `sites/julen/build.mjs`. Les pages `/jeux/` et `/demos/` sont publiées à part et restent en français. Le site associatif (dépôt `happyfury006/site`) a ses propres traductions : `/associatif/`, `/associatif/en/` et `/associatif/es/`, et le menu du portfolio mène à celle de la langue en cours.

## ¡Vamos! : l'appli d'espagnol (adresse non listée)

Une appli pour téléphone, pour qu'une élève s'entraîne à l'espagnol entre les cours. Elle est publiée avec le portfolio à **https://julen.sometgarcia.fr/vamos-7k2q/**. Aucun lien n'y mène depuis le site, elle n'est pas dans le sitemap, et elle demande aux moteurs de recherche de ne pas l'indexer (balise `robots` et en-tête `X-Robots-Tag`). Pour changer l'adresse : `CHEMIN` dans `sites/julen/espanol/build.mjs`.

- **Vocabulaire** : les 18 fiches du cours, en cartes à retourner, mode « Apprendre » (quiz puis écriture, comme Quizlet), écriture, jeu d'association chronométré et test sur 20.
- **Verbes** : conjugaison au choix (verbes et temps), les 32 tableaux complets, les familles d'irréguliers, les formes irrégulières (participes, gérondifs, impératifs, passés simples, futurs) et le sens des listes de verbes.
- **Grammaire** : les exercices des séances avec leur correction, et la règle à portée de main (bouton « ? »).
- **Lire et écouter** : les textes des séances avec leurs questions Vrai / Faux, et les dictées lues par le téléphone, corrigées mot à mot.
- Révision espacée (un mot réussi revient le lendemain, puis quelques jours plus tard…), voix espagnole du téléphone, touches á é í ó ú ñ. La progression reste dans le navigateur de l'élève.

| Fichier | Ce qu'il contient |
|---|---|
| `sites/julen/espanol/app/` | L'appli (HTML, CSS, JavaScript sans dépendance, icônes) |
| `sites/julen/espanol/content/vocabulaire.json`, `verbes.json` | **Générés** à partir des cours LaTeX : ne pas les modifier à la main |
| `sites/julen/espanol/content/exercices.json` | Les exercices de grammaire, écrits à partir des séances et de leurs corrigés |
| `sites/julen/espanol/content/textes.json` | Les textes de lecture (avec questions) et les dictées |

Quand `vocabulaire.tex` ou `les verbes.tex` changent, on régénère les données :

```bash
node scripts/extraire-espagnol.mjs "/mnt/c/Users/julen/dev/cours/cours espagnol"
```

Une nouvelle séance s'ajoute à la main dans `exercices.json` (une série = un exercice : `trou`, `choix`, `ordre`, `erreur` ou `syllabe`) ou dans `textes.json`.

## Site de Maitane

Le site est en anglais. Son design reprend celui de l'ancien WordPress (thème Ona Fashion) : fond noir, Cormorant Garamond pour les titres, Nunito Sans pour le texte, accent taupe `#a88b70`.

| Fichier | Ce qu'il contient |
|---|---|
| `content/site.json` | Nom, métier, accroche, texte et photo « About », contacts (téléphone, email, Instagram, LinkedIn) |
| `content/collections/<slug>.json` | Une collection par fichier, triées de la plus récente à la plus ancienne |
| `public/images/` | Logo, portrait et photos des collections (PNG, WebP ou JPEG) |
| `public/admin/` | L'admin (Sveltia CMS) : `config.yml` décrit les champs modifiables |

Chaque collection a sa page `/collections/<slug>/` : titre, année, couverture, puis ses **blocs** dans l'ordre.

```json
{
  "slug": "racines-eternelles",
  "titre": "Racines Éternelles",
  "annee": 2024,
  "couverture": "/images/racines-eternelles.webp",
  "blocs": [
    { "type": "texte", "titre": "The idea", "texte": "Premier paragraphe.\n\nDeuxième paragraphe." },
    { "type": "image", "src": "/images/photo.webp", "legende": "Look 1", "format": "large" },
    { "type": "duo", "images": ["/images/a.webp", "/images/b.webp"], "legende": "Looks 2 et 3" },
    { "type": "galerie", "images": ["/images/c.webp", "/images/d.webp", "/images/e.webp"] },
    { "type": "citation", "texte": "Une phrase marquante.", "auteur": "Maitane" }
  ]
}
```

`format` d'une image : `large` (toute la largeur) ou `moyen` (centrée). Dans les textes, une ligne vide sépare deux paragraphes.

### Apparence : polices et couleurs

`content/apparence.json` fixe les polices (titres, texte, signature), les couleurs (fond, fond secondaire, titres, texte, texte discret, accent), la taille et le style du grand titre de l'accueil, et la taille générale du texte. Ce fichier se modifie depuis l'admin : *Pages du site* → *Apparence (polices et couleurs)*.

Le build en tire `assets/theme.css`, chargé après `assets/style.css` (la politique de sécurité du site interdit les styles écrits dans la page), et l'adresse Google Fonts des polices choisies. Le panneau de Maitane sur `sometgarcia.fr` suit aussi sa police de signature, sa police de texte et sa couleur d'accent.

Les polices proposées sont listées dans `commun/polices.json`, avec les graisses demandées à Google Fonts. Pour en ajouter une : vérifier qu'elle existe dans ces graisses sur Google Fonts, l'ajouter à `commun/polices.json` et à la liste correspondante dans `public/admin/config.yml`. Le build refuse une police absente de `commun/polices.json`.

### L'admin : maitane.sometgarcia.fr/admin

Maitane modifie son site sans toucher au code : elle ajoute des collections, empile des blocs, les réordonne par glisser-déposer et envoie ses photos (converties automatiquement en WebP). **Publier** crée un commit sur `main`, ce qui redéploie le site en 1 à 2 minutes. Tout est historisé dans git : une erreur se corrige en revenant au commit précédent.

Pour lui donner accès :

1. Elle crée un compte sur https://github.com.
2. Tu l'ajoutes au dépôt : *Settings* → *Collaborators* → *Add people* (rôle Write).
3. Elle crée un jeton : https://github.com/settings/tokens/new → « Generate new token (classic) », coche **repo**, choisis une expiration, puis copie le jeton.
4. Sur `/admin`, elle clique sur **Se connecter avec un jeton d'accès** et colle le jeton. Il reste mémorisé dans son navigateur.

L'admin ne fonctionne pas dans Safari avant la version 18.2 (Sveltia utilise `Uint8Array.fromBase64`) : sur un Mac sous macOS 12, utiliser Chrome ou Firefox.

Le bouton « Se connecter avec GitHub » demande en plus un petit service d'authentification ([Sveltia CMS Authenticator](https://github.com/sveltia/sveltia-cms-auth), gratuit sur Cloudflare Workers) et l'option `base_url` dans `config.yml`.

Pour tester l'admin sans rien publier : dans Chrome ou Edge, ouvre `http://localhost:4323/admin/` (après `npm run dev`), clique sur **Travailler avec un dépôt local** et choisis ce dossier. Les modifications sont écrites directement dans les fichiers, sans commit.

## Déploiement automatique vers OVH

À chaque `git push` sur `main`, GitHub génère les sites et envoie chacun par SFTP dans son dossier OVH (`.github/workflows/deploy.yml`).

Secrets à créer dans le dépôt GitHub → *Settings* → *Secrets and variables* → *Actions* :

| Secret | Valeur | Où la trouver dans l'espace client OVH |
|---|---|---|
| `OVH_HOTE` | Serveur SFTP, ex. `ftp.clusterXXX.hosting.ovh.net` | Hébergement → *FTP-SSH* |
| `OVH_UTILISATEUR` | Identifiant FTP | Hébergement → *FTP-SSH* |
| `OVH_MOT_DE_PASSE` | Mot de passe FTP | Hébergement → *FTP-SSH* (à redéfinir si perdu) |
| `OVH_DOSSIER_RACINE` | Dossier de `sometgarcia.fr` | Hébergement → *Multisite* → colonne *Dossier racine* |
| `OVH_DOSSIER_JULEN` | Dossier de `julen.sometgarcia.fr` | idem |
| `OVH_DOSSIER_MAITANE` | Dossier de `maitane.sometgarcia.fr` | idem |

Un site dont le secret `OVH_DOSSIER_*` est absent n'est pas déployé : on peut les activer un par un.

> ⚠️ Le déploiement **supprime** sur le serveur tout ce qui n'est pas dans `dist/<site>/`, à l'intérieur du dossier du site. `scripts/verifier-dossiers.sh` refuse la racine de l'hébergement et un dossier qui en contient un autre (par exemple `www` pour l'accueil et `www/julen` pour le portfolio). **Avant d'activer `OVH_DOSSIER_MAITANE`, sauvegarde le WordPress actuel** (fichiers et base de données) : il sera effacé.
