<?php
// Panneau d'administration de julen.sometgarcia.fr : résultats de l'élève sur ¡Vamos!,
// journal de sécurité, modification du contenu du portfolio. Seul point d'entrée servi.
declare(strict_types=1);

require __DIR__ . '/_noyau.php';
require __DIR__ . '/_github.php';

entetes();
try {
    base();
} catch (Throwable $e) {
    http_response_code(503);
    exit('Base de données indisponible.');
}
demarrer_session();

$page = (string) ($_GET['p'] ?? 'tableau');
$action = $_SERVER['REQUEST_METHOD'] === 'POST' ? (string) ($_POST['action'] ?? '') : '';

// ---------------------------------------------------------------------------
// Connexion : tant qu'on n'est pas connecté, seule la page de connexion existe
// ---------------------------------------------------------------------------
if (!est_connecte()) {
    $erreur = null;
    if ($action === 'connexion') {
        if (!verifier_csrf()) {
            $erreur = 'La page a expiré : recommence.';
        } else {
            $erreur = tenter_connexion(
                substr((string) ($_POST['utilisateur'] ?? ''), 0, 100),
                substr((string) ($_POST['mot_de_passe'] ?? ''), 0, 1000),
                preg_replace('/\D/', '', (string) ($_POST['code'] ?? '')) ?? ''
            );
            if ($erreur === null) {
                rediriger(['p' => 'tableau']);
            }
        }
    }
    page_connexion($erreur);
    exit;
}

// ---------------------------------------------------------------------------
// Actions (POST, toujours avec le jeton CSRF)
// ---------------------------------------------------------------------------
if ($action !== '') {
    if (!verifier_csrf()) {
        rediriger(['p' => $page], 'La page a expiré : recommence.');
    }
    if ($action === 'deconnexion') {
        journaliser_serveur('deconnexion');
        deconnecter();
        header('Location: ?', true, 303);
        exit;
    }
    if ($action === 'supprimer_eleve') {
        $nom = (string) ($_POST['eleve'] ?? '');
        base()->prepare('DELETE FROM evenements WHERE eleve = ?')->execute([$nom]);
        journaliser_serveur('suppression-eleve', $nom);
        rediriger(['p' => 'tableau'], "Les résultats de $nom ont été supprimés.");
    }
    if ($action === 'enregistrer' && github_disponible()) {
        $chemin = (string) ($_POST['chemin'] ?? '');
        $texte = str_replace("\r\n", "\n", (string) ($_POST['texte'] ?? ''));
        $texte = rtrim($texte) . "\n";
        $sha = ($_POST['sha'] ?? '') !== '' ? (string) $_POST['sha'] : null;
        $message = trim((string) ($_POST['message'] ?? ''));
        if (!chemin_modifiable($chemin)) {
            rediriger(['p' => 'portfolio'], 'Ce fichier ne peut pas être modifié ici.');
        }
        $probleme = verifier_contenu($chemin, $texte);
        if ($probleme !== null) {
            $_SESSION['brouillon'] = ['chemin' => $chemin, 'texte' => $texte, 'sha' => $sha, 'message' => $message];
            rediriger(['p' => 'fichier', 'chemin' => $chemin], $probleme);
        }
        try {
            $lien = ecrire_fichier($chemin, $texte, $sha, ($message !== '' ? $message : 'Contenu : ' . basename($chemin)) . ' (panneau admin)');
            journaliser_serveur('portfolio-modifie', $chemin);
            rediriger(['p' => 'portfolio'], 'Enregistré. Le site sera à jour dans 2 à 3 minutes, après le déploiement.' . ($lien ? " ($lien)" : ''));
        } catch (RuntimeException $e) {
            $_SESSION['brouillon'] = ['chemin' => $chemin, 'texte' => $texte, 'sha' => $sha, 'message' => $message];
            rediriger(['p' => 'fichier', 'chemin' => $chemin], $e->getMessage());
        }
    }
    if ($action === 'nouveau_projet' && github_disponible()) {
        $slug = strtolower(trim((string) ($_POST['slug'] ?? '')));
        $type = (string) ($_POST['type'] ?? '');
        if (!preg_match('/^[a-z0-9]+(-[a-z0-9]+)*$/', $slug) || !in_array($type, ['data', 'web', 'logiciel'], true)) {
            rediriger(['p' => 'portfolio'], 'Slug (minuscules, chiffres, tirets) ou type invalide.');
        }
        try {
            $numeros = array_map(static fn($f) => (int) basename($f), array_filter(fichiers_contenu(), static fn($f) => str_starts_with($f, 'sites/julen/content/projets/')));
            $chemin = sprintf('sites/julen/content/projets/%02d-%s.json', ($numeros ? max($numeros) : 0) + 1, $slug);
        } catch (RuntimeException $e) {
            rediriger(['p' => 'portfolio'], $e->getMessage());
        }
        $modele = ['slug' => $slug, 'type' => $type, 'titre' => '[À REMPLACER] Titre du projet', 'resume' => '[À REMPLACER] Une ou deux phrases.',
            'date' => date('Y-m'), 'vedette' => false, 'stack' => [], 'role' => '[À REMPLACER]', 'liens' => (object) [], 'image' => ''];
        $modele += $type === 'data'
            ? ['question' => '', 'donnees' => '', 'methode' => '', 'resultats' => [], 'conclusion' => '']
            : ['contexte' => '', 'contributions' => [], 'difficulte' => ''];
        $_SESSION['brouillon'] = ['chemin' => $chemin, 'texte' => json_encode($modele, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES) . "\n", 'sha' => null, 'message' => "Nouveau projet : $slug"];
        rediriger(['p' => 'fichier', 'chemin' => $chemin, 'nouveau' => 1]);
    }
    rediriger(['p' => $page]);
}

// ---------------------------------------------------------------------------
// Pages
// ---------------------------------------------------------------------------
switch ($page) {
    case 'eleve':
        page_eleve((string) ($_GET['nom'] ?? ''));
        break;
    case 'journal':
        page_journal();
        break;
    case 'portfolio':
        page_portfolio();
        break;
    case 'fichier':
        page_fichier((string) ($_GET['chemin'] ?? ''), isset($_GET['nouveau']));
        break;
    default:
        page_tableau();
}
exit;

// ===========================================================================
// Gabarit
// ===========================================================================
function debut(string $titre, string $onglet = ''): void
{
    $message = $_SESSION['message'] ?? null;
    unset($_SESSION['message']);
    $nav = static fn(string $p, string $libelle) => '<a href="' . h(url(['p' => $p])) . '"' . ($onglet === $p ? ' aria-current="page"' : '') . '>' . $libelle . '</a>';
    echo '<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">'
        . '<meta name="robots" content="noindex, nofollow"><meta name="referrer" content="no-referrer">'
        . '<title>' . h($titre) . ' · Admin</title><link rel="stylesheet" href="admin.css?v=2"><script src="admin.js?v=2" defer></script></head><body>';
    if ($onglet !== '') {
        echo '<header class="barre"><strong class="marque">◈ Admin</strong><nav>'
            . $nav('tableau', 'Élèves') . $nav('portfolio', 'Portfolio') . $nav('journal', 'Journal')
            . '</nav><form method="post" class="deco">' . champ_csrf() . '<input type="hidden" name="action" value="deconnexion"><button type="submit">Se déconnecter</button></form></header>';
    }
    echo '<main>';
    if ($message) {
        echo '<p class="message">' . h($message) . '</p>';
    }
}

function fin(): void
{
    echo '</main></body></html>';
}

function barre(int $n, int $total, string $classe = ''): string
{
    $pct = $total ? (int) round(100 * $n / $total) : 0;
    return '<span class="jauge ' . $classe . '"><span data-largeur="' . $pct . '"></span></span>';
}

function libelle_rubrique(?string $r): string
{
    return ['mots' => 'Vocabulaire', 'verbes' => 'Verbes', 'grammaire' => 'Grammaire', 'lecture' => 'Lecture', 'dictee' => 'Dictée', 'revision' => 'Révision'][$r ?? ''] ?? ($r ?: '—');
}

// ===========================================================================
// Connexion
// ===========================================================================
function page_connexion(?string $erreur): void
{
    debut('Connexion');
    echo '<form method="post" class="connexion" autocomplete="on">'
        . '<h1>Connexion</h1>'
        . ($erreur ? '<p class="erreur" role="alert">' . h($erreur) . '</p>' : '')
        . champ_csrf() . '<input type="hidden" name="action" value="connexion">'
        . '<label>Identifiant<input name="utilisateur" autocomplete="username" required autocapitalize="off" spellcheck="false"></label>'
        . '<label>Mot de passe<input name="mot_de_passe" type="password" autocomplete="current-password" required></label>'
        . '<label>Code à 6 chiffres<input name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9 ]{6,7}" maxlength="7" required></label>'
        . '<button type="submit">Se connecter</button></form>';
    fin();
}

// ===========================================================================
// Tableau de bord : les élèves
// ===========================================================================
function page_tableau(): void
{
    debut('Élèves', 'tableau');
    $eleves = base()->query(
        "SELECT eleve, MIN(recu) premier, MAX(recu) dernier, COUNT(DISTINCT appareil) appareils,
                SUM(k = 'r') reponses, SUM(CASE WHEN k = 'r' THEN juste ELSE 0 END) justes,
                COUNT(DISTINCT date(recu, 'unixepoch', 'localtime')) jours
         FROM evenements GROUP BY eleve ORDER BY dernier DESC"
    )->fetchAll();
    echo '<h1>Les élèves sur ¡Vamos!</h1>';
    if (!$eleves) {
        echo '<p class="vide">Aucun résultat pour l\'instant. Ils apparaîtront ici dès que l\'élève aura donné son prénom dans l\'appli et répondu à quelques questions.</p>';
    } else {
        echo '<div class="cartes">';
        foreach ($eleves as $e) {
            echo '<a class="carte" href="' . h(url(['p' => 'eleve', 'nom' => $e['eleve']])) . '">'
                . '<strong class="carte-titre">' . h($e['eleve']) . '</strong>'
                . '<span class="carte-sous">Dernière activité ' . h(il_y_a((int) $e['dernier'])) . ' · ' . (int) $e['jours'] . ' jour(s) d\'entraînement</span>'
                . '<span class="chiffres"><span><b>' . (int) $e['reponses'] . '</b> réponses</span><span><b>' . h(pourcent((int) $e['justes'], (int) $e['reponses'])) . '</b> de réussite</span></span>'
                . barre((int) $e['justes'], (int) $e['reponses']) . '</a>';
        }
        echo '</div>';
    }
    $fins = base()->query("SELECT recu, eleve, rubrique, cible, n, total, x FROM evenements WHERE k = 'f' ORDER BY recu DESC LIMIT 25")->fetchAll();
    if ($fins) {
        echo '<h2>Derniers exercices terminés</h2><div class="tableau"><table><thead><tr><th>Quand</th><th>Élève</th><th>Exercice</th><th>Score</th></tr></thead><tbody>';
        foreach ($fins as $f) {
            echo '<tr><td>' . h(date_fr((int) $f['recu'])) . '</td><td>' . h($f['eleve']) . '</td><td><small>' . h(libelle_rubrique($f['rubrique'])) . '</small> ' . h($f['cible'])
                . '</td><td class="nombre">' . (int) $f['n'] . ' / ' . (int) $f['total'] . ($f['x'] !== null ? ' · ' . h(str_replace('.', ',', (string) $f['x'])) . ' s' : '') . '</td></tr>';
        }
        echo '</tbody></table></div>';
    }
    fin();
}

// ===========================================================================
// Fiche d'un élève
// ===========================================================================
function page_eleve(string $nom): void
{
    $db = base();
    $q = static function (string $sql, array $p) use ($db): array {
        $s = $db->prepare($sql);
        $s->execute($p);
        return $s->fetchAll();
    };
    $resume = $q("SELECT MIN(recu) premier, MAX(recu) dernier, SUM(k = 'r') reponses, SUM(CASE WHEN k = 'r' THEN juste ELSE 0 END) justes,
                         COUNT(DISTINCT date(recu, 'unixepoch', 'localtime')) jours, COUNT(DISTINCT appareil) appareils
                  FROM evenements WHERE eleve = ?", [$nom])[0] ?? null;
    if (!$resume || !$resume['premier']) {
        rediriger(['p' => 'tableau'], 'Élève introuvable.');
    }
    debut($nom, 'tableau');
    echo '<p class="fil"><a href="' . h(url(['p' => 'tableau'])) . '">← Élèves</a></p><h1>' . h($nom) . '</h1>';
    echo '<div class="chiffres grands">'
        . '<span><b>' . (int) $resume['jours'] . '</b> jours d\'entraînement</span>'
        . '<span><b>' . (int) $resume['reponses'] . '</b> réponses</span>'
        . '<span><b>' . h(pourcent((int) $resume['justes'], (int) $resume['reponses'])) . '</b> de réussite</span>'
        . '<span><b>' . h(il_y_a((int) $resume['dernier'])) . '</b> dernière activité</span></div>'
        . '<p class="note">Depuis le ' . h(date_fr((int) $resume['premier'], false)) . ' · ' . (int) $resume['appareils'] . ' appareil(s).</p>';

    // Activité des 30 derniers jours
    $jours = $q("SELECT date(recu, 'unixepoch', 'localtime') jour, COUNT(*) n, SUM(juste) j FROM evenements
                 WHERE eleve = ? AND k = 'r' AND recu > ? GROUP BY jour", [$nom, time() - 30 * 86400]);
    $parJour = array_column($jours, null, 'jour');
    $max = max(1, ...array_map(static fn($r) => (int) $r['n'], $jours ?: [['n' => 1]]));
    echo '<h2>Les 30 derniers jours</h2><div class="histogramme" role="img" aria-label="Nombre de réponses par jour">';
    for ($i = 29; $i >= 0; $i--) {
        $jour = date('Y-m-d', time() - $i * 86400);
        $n = (int) ($parJour[$jour]['n'] ?? 0);
        echo '<span class="colonne" title="' . h(date('d/m', strtotime($jour)) . " : $n réponse(s)") . '"><span data-hauteur="' . (int) round(100 * $n / $max) . '"></span></span>';
    }
    echo '</div>';

    // Par rubrique
    $rubriques = $q("SELECT rubrique, COUNT(*) n, SUM(juste) j FROM evenements WHERE eleve = ? AND k = 'r' GROUP BY rubrique ORDER BY n DESC", [$nom]);
    echo '<h2>Par rubrique</h2><div class="tableau"><table><thead><tr><th>Rubrique</th><th>Réponses</th><th>Réussite</th><th></th></tr></thead><tbody>';
    foreach ($rubriques as $r) {
        echo '<tr><td>' . h(libelle_rubrique($r['rubrique'])) . '</td><td class="nombre">' . (int) $r['n'] . '</td><td class="nombre">' . h(pourcent((int) $r['j'], (int) $r['n'])) . '</td><td class="large">' . barre((int) $r['j'], (int) $r['n']) . '</td></tr>';
    }
    echo '</tbody></table></div>';

    // Points faibles : les questions les plus ratées, avec la dernière réponse fausse
    $faibles = $q("SELECT cle, MAX(question) question, rubrique, COUNT(*) essais, SUM(juste) justes, MAX(recu) dernier,
                          MAX(CASE WHEN juste = 0 THEN printf('%012d', recu) || saisie END) derniere_erreur
                   FROM evenements WHERE eleve = ? AND k = 'r' AND cle <> ''
                   GROUP BY cle HAVING essais > justes ORDER BY (essais - justes) DESC, dernier DESC LIMIT 40", [$nom]);
    echo '<h2>Ce qu\'il faut revoir</h2>';
    if (!$faibles) {
        echo '<p class="vide">Aucune erreur pour l\'instant.</p>';
    } else {
        echo '<div class="tableau"><table><thead><tr><th>Question</th><th>Erreurs</th><th>Dernière réponse fausse</th></tr></thead><tbody>';
        foreach ($faibles as $f) {
            $erreurs = (int) $f['essais'] - (int) $f['justes'];
            echo '<tr><td><small>' . h(libelle_rubrique($f['rubrique'])) . '</small> ' . h($f['question']) . '</td><td class="nombre">' . $erreurs . ' / ' . (int) $f['essais']
                . '</td><td class="saisie">' . h(substr((string) $f['derniere_erreur'], 12)) . '</td></tr>';
        }
        echo '</tbody></table></div>';
    }

    // Exercices terminés
    $fins = $q("SELECT recu, rubrique, cible, n, total, x FROM evenements WHERE eleve = ? AND k = 'f' ORDER BY recu DESC LIMIT 60", [$nom]);
    echo '<h2>Exercices terminés</h2>';
    if (!$fins) {
        echo '<p class="vide">Aucun exercice terminé.</p>';
    } else {
        echo '<div class="tableau"><table><thead><tr><th>Quand</th><th>Exercice</th><th>Score</th><th></th></tr></thead><tbody>';
        foreach ($fins as $f) {
            echo '<tr><td>' . h(date_fr((int) $f['recu'])) . '</td><td><small>' . h(libelle_rubrique($f['rubrique'])) . '</small> ' . h($f['cible']) . '</td><td class="nombre">'
                . (int) $f['n'] . ' / ' . (int) $f['total'] . ($f['x'] !== null ? ' · ' . h(str_replace('.', ',', (string) $f['x'])) . ' s' : '') . '</td><td class="large">' . barre((int) $f['n'], (int) $f['total']) . '</td></tr>';
        }
        echo '</tbody></table></div>';
    }

    // Dictées
    $dictees = $q("SELECT recu, cible, question, saisie, n, total FROM evenements WHERE eleve = ? AND k = 'd' ORDER BY recu DESC LIMIT 60", [$nom]);
    if ($dictees) {
        echo '<h2>Dictées : ce qu\'elle a écrit</h2><div class="tableau"><table><thead><tr><th>Quand</th><th>Texte dicté</th><th>Écrit</th><th>Mots justes</th></tr></thead><tbody>';
        foreach ($dictees as $d) {
            echo '<tr' . ((int) $d['n'] < (int) $d['total'] ? ' class="a-revoir"' : '') . '><td>' . h(date_fr((int) $d['recu'])) . '<br><small>' . h($d['cible']) . '</small></td><td>' . h($d['question']) . '</td><td class="saisie">'
                . h($d['saisie']) . '</td><td class="nombre">' . (int) $d['n'] . ' / ' . (int) $d['total'] . '</td></tr>';
        }
        echo '</tbody></table></div>';
    }

    // Dernières réponses
    $reponses = $q("SELECT recu, rubrique, question, saisie, juste FROM evenements WHERE eleve = ? AND k = 'r' ORDER BY id DESC LIMIT 80", [$nom]);
    echo '<h2>Dernières réponses</h2><div class="tableau"><table><thead><tr><th>Quand</th><th>Question</th><th>Réponse</th><th></th></tr></thead><tbody>';
    foreach ($reponses as $r) {
        echo '<tr><td>' . h(date_fr((int) $r['recu'])) . '</td><td><small>' . h(libelle_rubrique($r['rubrique'])) . '</small> ' . h($r['question']) . '</td><td class="saisie">' . h($r['saisie'])
            . '</td><td>' . ((int) $r['juste'] ? '<span class="ok">✓</span>' : '<span class="ko">✗</span>') . '</td></tr>';
    }
    echo '</tbody></table></div>';

    echo '<h2>Données</h2><form method="post" class="danger" data-confirmer="Supprimer définitivement tous les résultats de ' . h($nom) . ' ?">'
        . champ_csrf() . '<input type="hidden" name="action" value="supprimer_eleve"><input type="hidden" name="eleve" value="' . h($nom) . '">'
        . '<button type="submit">Supprimer tous les résultats de ' . h($nom) . '</button></form>';
    fin();
}

// ===========================================================================
// Journal : connexions, blocages, modifications
// ===========================================================================
function page_journal(): void
{
    debut('Journal', 'journal');
    $semaine = base()->prepare("SELECT type, COUNT(*) n FROM journal WHERE moment > ? GROUP BY type ORDER BY n DESC");
    $semaine->execute([time() - 7 * 86400]);
    $lignes = base()->query('SELECT moment, type, ip, detail FROM journal ORDER BY id DESC LIMIT 300')->fetchAll();
    $libelles = ['connexion' => 'Connexion réussie', 'connexion-echec' => 'Échec de connexion', 'connexion-bloquee' => 'Connexion bloquée', 'deconnexion' => 'Déconnexion',
        'portfolio-modifie' => 'Portfolio modifié', 'suppression-eleve' => 'Résultats supprimés', 'api-limite' => '¡Vamos! : envois limités'];
    echo '<h1>Journal</h1><p class="note">Les connexions au panneau, les tentatives refusées et les modifications. Gardé 6 mois. Les journaux de visite du site (Apache) sont dans l\'espace client OVH, rubrique Statistiques et logs.</p>';
    echo '<div class="chiffres">';
    foreach ($semaine->fetchAll() as $s) {
        echo '<span><b>' . (int) $s['n'] . '</b> ' . h($libelles[$s['type']] ?? $s['type']) . ' (7 j)</span>';
    }
    echo '</div><div class="tableau"><table><thead><tr><th>Quand</th><th>Événement</th><th>Adresse IP</th><th>Détail</th></tr></thead><tbody>';
    foreach ($lignes as $l) {
        $alerte = in_array($l['type'], ['connexion-echec', 'connexion-bloquee', 'api-limite'], true);
        echo '<tr' . ($alerte ? ' class="a-revoir"' : '') . '><td>' . h(date_fr((int) $l['moment'])) . '</td><td>' . h($libelles[$l['type']] ?? $l['type']) . '</td><td class="saisie">' . h($l['ip']) . '</td><td><small>' . h($l['detail']) . '</small></td></tr>';
    }
    echo '</tbody></table></div>';
    fin();
}

// ===========================================================================
// Portfolio : fichiers de contenu, via l'API GitHub
// ===========================================================================
function page_portfolio(): void
{
    debut('Portfolio', 'portfolio');
    echo '<h1>Le contenu du portfolio</h1>';
    if (!github_disponible()) {
        echo '<p class="vide">La modification du portfolio n\'est pas activée : il manque le secret ADMIN_GITHUB_JETON (voir le README).</p>';
        fin();
        return;
    }
    $runs = derniers_deploiements();
    if ($runs) {
        echo '<h2>Derniers déploiements</h2><div class="tableau"><table><tbody>';
        foreach ($runs as $r) {
            $etat = $r['status'] !== 'completed' ? '<span class="encours">en cours…</span>' : ($r['conclusion'] === 'success' ? '<span class="ok">✓ en ligne</span>' : '<span class="ko">✗ ' . h($r['conclusion']) . '</span>');
            echo '<tr><td>' . h(date_fr(strtotime((string) $r['created_at']) ?: null)) . '</td><td>' . h(mb_substr((string) ($r['head_commit']['message'] ?? ''), 0, 90)) . '</td><td>' . $etat . '</td></tr>';
        }
        echo '</tbody></table></div>';
    }
    try {
        $fichiers = fichiers_contenu();
    } catch (RuntimeException $e) {
        echo '<p class="erreur">' . h($e->getMessage()) . ' Vérifie le jeton GitHub.</p>';
        fin();
        return;
    }
    $groupes = [];
    foreach ($fichiers as $f) {
        $dossier = dirname(substr($f, strlen('sites/julen/')));
        $groupes[$dossier][] = $f;
    }
    $titres = ['content' => 'Le site (français)', 'content/projets' => 'Les projets (français)', 'content/i18n/fr' => 'Textes de l\'interface (français)',
        'content/i18n/en' => 'Le site (anglais)', 'content/i18n/en/projets' => 'Les projets (anglais)', 'content/i18n/es' => 'Le site (espagnol)',
        'content/i18n/es/projets' => 'Les projets (espagnol)', 'espanol/content' => '¡Vamos! (exercices et textes)'];
    echo '<p class="note">Chaque enregistrement crée un commit sur GitHub, puis le site se redéploie tout seul. Pense à faire <code>git pull</code> avant de modifier ces fichiers sur ton ordinateur.</p>';
    echo '<form method="post" class="ligne">' . champ_csrf() . '<input type="hidden" name="action" value="nouveau_projet">'
        . '<label>Nouveau projet<input name="slug" placeholder="mon-projet" pattern="[a-z0-9]+(-[a-z0-9]+)*" required></label>'
        . '<label>Type<select name="type"><option value="web">Web</option><option value="data">Data</option><option value="logiciel">Logiciel</option></select></label>'
        . '<button type="submit">Créer</button></form>';
    foreach ($groupes as $dossier => $liste) {
        echo '<h2>' . h($titres[$dossier] ?? $dossier) . '</h2><ul class="fichiers">';
        foreach ($liste as $f) {
            echo '<li><a href="' . h(url(['p' => 'fichier', 'chemin' => $f])) . '">' . h(basename($f)) . '</a>'
                . (in_array($f, FICHIERS_GENERES, true) ? ' <small>(généré depuis les cours LaTeX)</small>' : '') . '</li>';
        }
        echo '</ul>';
    }
    fin();
}

function page_fichier(string $chemin, bool $nouveau): void
{
    if (!github_disponible() || !chemin_modifiable($chemin)) {
        rediriger(['p' => 'portfolio'], 'Ce fichier ne peut pas être modifié ici.');
    }
    $brouillon = $_SESSION['brouillon'] ?? null;
    unset($_SESSION['brouillon']);
    if (is_array($brouillon) && $brouillon['chemin'] === $chemin) {
        $texte = $brouillon['texte'];
        $sha = $brouillon['sha'];
        $message = $brouillon['message'];
    } elseif ($nouveau) {
        rediriger(['p' => 'portfolio']);
    } else {
        try {
            ['texte' => $texte, 'sha' => $sha] = lire_fichier($chemin);
        } catch (RuntimeException $e) {
            rediriger(['p' => 'portfolio'], $e->getMessage());
        }
        $message = '';
    }
    debut(basename($chemin), 'portfolio');
    echo '<p class="fil"><a href="' . h(url(['p' => 'portfolio'])) . '">← Portfolio</a></p><h1>' . h(basename($chemin)) . '</h1><p class="note"><code>' . h($chemin) . '</code></p>';
    if (in_array($chemin, FICHIERS_GENERES, true)) {
        echo '<p class="erreur">Ce fichier est généré à partir des cours LaTeX par scripts/extraire-espagnol.mjs : une modification ici sera écrasée à la prochaine extraction.</p>';
    }
    echo '<form method="post" class="editeur">' . champ_csrf()
        . '<input type="hidden" name="action" value="enregistrer"><input type="hidden" name="chemin" value="' . h($chemin) . '"><input type="hidden" name="sha" value="' . h((string) $sha) . '">'
        . '<textarea name="texte" spellcheck="false" data-json required>' . h($texte) . '</textarea>'
        . '<p class="etat-json" aria-live="polite"></p>'
        . '<label>Description de la modification (facultatif)<input name="message" maxlength="120" value="' . h($message) . '" placeholder="Ex. : statut de recherche de stage mis à jour"></label>'
        . '<button type="submit">' . ($sha ? 'Enregistrer et publier' : 'Créer et publier') . '</button></form>';
    fin();
}
