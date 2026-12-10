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
    case 'epreuve':
        page_epreuve((string) ($_GET['nom'] ?? ''));
        break;
    case 'export':
        export_eleve((string) ($_GET['nom'] ?? ''));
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
        . '<title>' . h($titre) . ' · Admin</title><link rel="stylesheet" href="admin.css?v=3"><script src="admin.js?v=2" defer></script></head><body>';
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
function periodes(): array
{
    return ['7' => '7 jours', '30' => '30 jours', '90' => '90 jours', 'tout' => 'Tout'];
}

function rubriques_connues(): array
{
    return ['mots', 'verbes', 'grammaire', 'lecture', 'dictee', 'revision'];
}

// Filtres de la fiche (période, rubrique) : clause WHERE, paramètres, valeurs retenues
function filtre_eleve(string $nom): array
{
    $periode = (string) ($_GET['periode'] ?? 'tout');
    if (!isset(periodes()[$periode])) {
        $periode = 'tout';
    }
    $rubrique = (string) ($_GET['rubrique'] ?? '');
    if (!in_array($rubrique, rubriques_connues(), true)) {
        $rubrique = '';
    }
    $sql = 'WHERE eleve = ?';
    $params = [$nom];
    if ($periode !== 'tout') {
        $sql .= ' AND recu >= ?';
        $params[] = time() - (int) $periode * 86400;
    }
    if ($rubrique !== '') {
        $sql .= ' AND rubrique = ?';
        $params[] = $rubrique;
    }
    return [$sql, $params, $periode, $rubrique];
}

// Rangée de choix (liens) : chaque lien garde les autres paramètres de la page
function puces(string $etiquette, string $cle, array $choix, string $actuel, array $params): string
{
    $html = '<span class="puces"><b>' . h($etiquette) . '</b>';
    foreach ($choix as $valeur => $texte) {
        $p = $params;
        unset($p[$cle]);
        if ((string) $valeur !== '') {
            $p[$cle] = (string) $valeur;
        }
        $html .= '<a href="' . h(url($p)) . '"' . ((string) $valeur === $actuel ? ' aria-current="true"' : '') . '>' . h($texte) . '</a>';
    }
    return $html . '</span>';
}

function duree_fr(int $secondes): string
{
    if ($secondes < 60) {
        return $secondes > 0 ? '< 1 min' : '—';
    }
    $min = intdiv($secondes, 60);
    return $min >= 60 ? intdiv($min, 60) . ' h ' . str_pad((string) ($min % 60), 2, '0', STR_PAD_LEFT) : $min . ' min';
}

// Petites barres : les derniers scores d'un exercice (en %), du plus ancien au plus récent
function mini_barres(array $pourcents): string
{
    $html = '<span class="mini" role="img" aria-label="Évolution des scores">';
    foreach (array_slice($pourcents, -10) as $p) {
        $html .= '<span class="colonne" title="' . (int) $p . ' %"><span data-hauteur="' . (int) $p . '"></span></span>';
    }
    return $html . '</span>';
}

function tendance(array $pourcents): string
{
    if (count($pourcents) < 4) {
        return '';
    }
    $n = min(3, intdiv(count($pourcents), 2));
    $recent = array_sum(array_slice($pourcents, -$n)) / $n;
    $avant = array_sum(array_slice($pourcents, -2 * $n, $n)) / $n;
    if ($recent - $avant >= 5) {
        return ' <span class="ok" title="en progrès">▲</span>';
    }
    if ($avant - $recent >= 5) {
        return ' <span class="ko" title="en baisse">▼</span>';
    }
    return ' <span title="stable">＝</span>';
}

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
    [$w, $pw, $periode, $rubrique] = filtre_eleve($nom);
    $base = ['p' => 'eleve', 'nom' => $nom];
    $filtres = $base + ($periode !== 'tout' ? ['periode' => $periode] : []) + ($rubrique !== '' ? ['rubrique' => $rubrique] : []);

    debut($nom, 'tableau');
    echo '<p class="fil"><a href="' . h(url(['p' => 'tableau'])) . '">← Élèves</a></p><h1>' . h($nom) . '</h1>';

    // Filtres et export
    $rubChoix = ['' => 'Toutes'];
    foreach (rubriques_connues() as $r) {
        $rubChoix[$r] = libelle_rubrique($r);
    }
    echo '<div class="filtres">' . puces('Période', 'periode', periodes(), $periode, $filtres) . puces('Rubrique', 'rubrique', $rubChoix, $rubrique, $filtres)
        . '<a class="export" href="' . h(url(['p' => 'export'] + array_diff_key($filtres, ['p' => 1]) + ['nom' => $nom])) . '">Exporter en CSV</a></div>';

    // Chiffres de la sélection
    $sel = $q("SELECT SUM(k = 'r') reponses, SUM(CASE WHEN k = 'r' THEN juste ELSE 0 END) justes, SUM(k = 'f') fins,
                      COUNT(DISTINCT date(recu, 'unixepoch', 'localtime')) jours FROM evenements $w", $pw)[0];
    // Temps actif : les écarts de moins de 5 minutes entre deux actions comptent comme du temps de travail
    $s = $db->prepare("SELECT recu FROM evenements $w ORDER BY recu");
    $s->execute($pw);
    $actif = 0;
    $actifJour = [];
    $prec = null;
    while (($t = $s->fetchColumn()) !== false) {
        $t = (int) $t;
        if ($prec !== null && $t - $prec <= 300) {
            $jour = date('Y-m-d', $t);
            $actifJour[$jour] = ($actifJour[$jour] ?? 0) + ($t - $prec);
            $actif += $t - $prec;
        }
        $prec = $t;
    }
    echo '<div class="chiffres grands">'
        . '<span><b>' . (int) $sel['jours'] . '</b> jours d\'entraînement</span>'
        . '<span><b>' . h(duree_fr($actif)) . '</b> de travail actif</span>'
        . '<span><b>' . (int) $sel['reponses'] . '</b> réponses</span>'
        . '<span><b>' . h(pourcent((int) $sel['justes'], (int) $sel['reponses'])) . '</b> de réussite</span>'
        . '<span><b>' . (int) $sel['fins'] . '</b> exercices terminés</span>'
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
    $rubriques = $q("SELECT rubrique, COUNT(*) n, SUM(juste) j FROM evenements $w AND k = 'r' GROUP BY rubrique ORDER BY n DESC", $pw);
    echo '<h2>Par rubrique</h2>';
    if (!$rubriques) {
        echo '<p class="vide">Aucune réponse pour cette sélection.</p>';
    } else {
        echo '<div class="tableau"><table><thead><tr><th>Rubrique</th><th>Réponses</th><th>Réussite</th><th></th></tr></thead><tbody>';
        foreach ($rubriques as $r) {
            $lien = $r['rubrique'] ? '<a href="' . h(url(['rubrique' => $r['rubrique']] + $filtres)) . '">' . h(libelle_rubrique($r['rubrique'])) . '</a>' : h(libelle_rubrique($r['rubrique']));
            echo '<tr><td>' . $lien . '</td><td class="nombre">' . (int) $r['n'] . '</td><td class="nombre">' . h(pourcent((int) $r['j'], (int) $r['n'])) . '</td><td class="large">' . barre((int) $r['j'], (int) $r['n']) . '</td></tr>';
        }
        echo '</tbody></table></div>';
    }

    // Exercices terminés, regroupés : les tests d'un côté, tout le reste de l'autre
    $fins = $q("SELECT recu, rubrique, cible, n, total, x FROM evenements $w AND k = 'f' AND total > 0 ORDER BY recu LIMIT 5000", $pw);
    $groupes = [];
    foreach ($fins as $f) {
        $cle = $f['rubrique'] . '|' . $f['cible'];
        $g = &$groupes[$cle];
        $g['rubrique'] = $f['rubrique'];
        $g['cible'] = $f['cible'];
        $g['scores'][] = 100 * (int) $f['n'] / (int) $f['total'];
        $g['notes'][] = (int) round(20 * (int) $f['n'] / (int) $f['total']);
        $g['dernier'] = (int) $f['recu'];
        if ($f['x'] !== null) {
            $g['temps'] = isset($g['temps']) ? min($g['temps'], (float) $f['x']) : (float) $f['x'];
        }
        unset($g);
    }
    uasort($groupes, static fn($a, $b) => $b['dernier'] <=> $a['dernier']);
    $tests = array_filter($groupes, static fn($g) => strncmp((string) $g['cible'], 'Test · ', strlen('Test · ')) === 0);
    $autres = array_diff_key($groupes, $tests);

    echo '<h2>Les tests sur 20</h2>';
    if (!$tests) {
        echo '<p class="vide">Aucun test passé pour cette sélection.</p>';
    } else {
        echo '<div class="tableau"><table><thead><tr><th>Fiche</th><th>Passages</th><th>Dernière note</th><th>Meilleure</th><th>Moyenne</th><th>Évolution</th><th>Dernier passage</th></tr></thead><tbody>';
        foreach ($tests as $g) {
            $notes = $g['notes'];
            echo '<tr><td>' . h(substr((string) $g['cible'], strlen('Test · '))) . '</td><td class="nombre">' . count($notes) . '</td><td class="nombre"><b>' . end($notes) . '</b> / 20' . tendance($g['scores']) . '</td>'
                . '<td class="nombre">' . max($notes) . ' / 20</td><td class="nombre">' . h(str_replace('.', ',', (string) round(array_sum($notes) / count($notes), 1))) . ' / 20</td>'
                . '<td>' . mini_barres($g['scores']) . '</td><td class="nombre">' . h(date_fr($g['dernier'])) . '</td></tr>';
        }
        echo '</tbody></table></div>';
    }

    echo '<h2>Les autres exercices</h2>';
    if (!$autres) {
        echo '<p class="vide">Aucun exercice terminé pour cette sélection.</p>';
    } else {
        echo '<div class="tableau"><table><thead><tr><th>Exercice</th><th>Passages</th><th>Dernier score</th><th>Meilleur</th><th>Moyenne</th><th>Évolution</th><th>Meilleur temps</th><th>Dernier passage</th></tr></thead><tbody>';
        foreach ($autres as $g) {
            $sc = $g['scores'];
            echo '<tr><td><small>' . h(libelle_rubrique($g['rubrique'])) . '</small> ' . h($g['cible']) . '</td><td class="nombre">' . count($sc) . '</td>'
                . '<td class="nombre"><b>' . (int) round(end($sc)) . ' %</b>' . tendance($sc) . '</td><td class="nombre">' . (int) round(max($sc)) . ' %</td><td class="nombre">' . (int) round(array_sum($sc) / count($sc)) . ' %</td>'
                . '<td>' . mini_barres($sc) . '</td><td class="nombre">' . (isset($g['temps']) ? h(str_replace('.', ',', (string) $g['temps'])) . ' s' : '—') . '</td><td class="nombre">' . h(date_fr($g['dernier'])) . '</td></tr>';
        }
        echo '</tbody></table></div>';
    }

    // Toutes les épreuves passées, avec le détail de chacune (questions, ce qu'elle a écrit, ce qui était attendu)
    $terminees = $q("SELECT id, recu, rubrique, cible, n, total, seance FROM evenements $w AND k = 'f' AND total > 0 ORDER BY recu DESC LIMIT 100", $pw);
    $interrompues = $q("SELECT seance, MAX(recu) recu, rubrique, cible, COUNT(*) total, SUM(juste) n FROM evenements $w AND k = 'r' AND seance IS NOT NULL
                        AND seance NOT IN (SELECT seance FROM evenements WHERE eleve = ? AND k = 'f' AND seance IS NOT NULL) GROUP BY seance ORDER BY recu DESC LIMIT 50", array_merge($pw, [$nom]));
    $durees = array_column($q('SELECT seance, MAX(recu) - MIN(recu) d FROM evenements WHERE eleve = ? AND seance IS NOT NULL GROUP BY seance', [$nom]), 'd', 'seance');
    $epreuves = [];
    foreach ($terminees as $f) {
        $epreuves[] = $f + ['etat' => 'finie'];
    }
    foreach ($interrompues as $f) {
        $epreuves[] = $f + ['etat' => 'interrompue', 'id' => 0];
    }
    usort($epreuves, static fn($a, $b) => (int) $b['recu'] <=> (int) $a['recu']);
    echo '<h2>Toutes les épreuves</h2>';
    if (!$epreuves) {
        echo '<p class="vide">Aucune épreuve pour cette sélection.</p>';
    } else {
        echo '<div class="tableau"><table><thead><tr><th>Quand</th><th>Épreuve</th><th>Score</th><th>Durée</th><th></th><th></th></tr></thead><tbody>';
        foreach (array_slice($epreuves, 0, 120) as $e) {
            $fine = $e['etat'] === 'finie';
            $lien = url($e['id'] ? ['p' => 'epreuve', 'nom' => $nom, 'id' => (string) $e['id']] : ['p' => 'epreuve', 'nom' => $nom, 'seance' => (string) $e['seance']]);
            echo '<tr><td>' . h(date_fr((int) $e['recu'])) . '</td><td><small>' . h(libelle_rubrique($e['rubrique'])) . '</small> ' . h($e['cible']) . ($fine ? '' : ' <small class="ko">(interrompue)</small>') . '</td>'
                . '<td class="nombre">' . (int) $e['n'] . ' / ' . (int) $e['total'] . ($fine ? '' : ' réponses') . '</td>'
                . '<td class="nombre">' . h(isset($durees[$e['seance'] ?? '']) ? duree_fr((int) $durees[$e['seance']]) : '—') . '</td>'
                . '<td class="large">' . barre((int) $e['n'], (int) $e['total']) . '</td><td><a href="' . h($lien) . '">Voir le détail</a></td></tr>';
        }
        echo '</tbody></table></div>';
    }

    // Jour par jour
    $parJours = $q("SELECT date(recu, 'unixepoch', 'localtime') jour, SUM(k = 'r') n, SUM(CASE WHEN k = 'r' THEN juste ELSE 0 END) j, SUM(k = 'f') fins
                    FROM evenements $w GROUP BY jour ORDER BY jour DESC LIMIT 60", $pw);
    if ($parJours) {
        echo '<h2>Jour par jour</h2><div class="tableau"><table><thead><tr><th>Jour</th><th>Réponses</th><th>Réussite</th><th>Exercices terminés</th><th>Travail actif</th><th></th></tr></thead><tbody>';
        foreach ($parJours as $j) {
            echo '<tr><td>' . h(date('d/m/Y', strtotime($j['jour']))) . '</td><td class="nombre">' . (int) $j['n'] . '</td><td class="nombre">' . h(pourcent((int) $j['j'], (int) $j['n'])) . '</td>'
                . '<td class="nombre">' . (int) $j['fins'] . '</td><td class="nombre">' . h(duree_fr($actifJour[$j['jour']] ?? 0)) . '</td><td class="large">' . barre((int) $j['j'], (int) $j['n']) . '</td></tr>';
        }
        echo '</tbody></table></div>';
    }

    // Points faibles : les questions les plus ratées, avec la dernière réponse fausse
    $faibles = $q("SELECT cle, MAX(question) question, rubrique, COUNT(*) essais, SUM(juste) justes, MAX(recu) dernier,
                          MAX(CASE WHEN juste = 0 THEN printf('%012d', recu) || saisie END) derniere_erreur
                   FROM evenements $w AND k = 'r' AND cle <> ''
                   GROUP BY cle HAVING essais > justes ORDER BY (essais - justes) DESC, dernier DESC LIMIT 40", $pw);
    echo '<h2>Ce qu\'il faut revoir</h2>';
    if (!$faibles) {
        echo '<p class="vide">Aucune erreur pour cette sélection.</p>';
    } else {
        echo '<div class="tableau"><table><thead><tr><th>Question</th><th>Erreurs</th><th>Dernière réponse fausse</th></tr></thead><tbody>';
        foreach ($faibles as $f) {
            $erreurs = (int) $f['essais'] - (int) $f['justes'];
            echo '<tr><td><small>' . h(libelle_rubrique($f['rubrique'])) . '</small> ' . h($f['question']) . '</td><td class="nombre">' . $erreurs . ' / ' . (int) $f['essais']
                . '</td><td class="saisie">' . h(substr((string) $f['derniere_erreur'], 12)) . '</td></tr>';
        }
        echo '</tbody></table></div>';
    }

    // Dictées
    $dictees = $q("SELECT recu, cible, question, saisie, n, total FROM evenements $w AND k = 'd' ORDER BY recu DESC LIMIT 60", $pw);
    if ($dictees) {
        echo '<h2>Dictées : ce qu\'elle a écrit</h2><div class="tableau"><table><thead><tr><th>Quand</th><th>Texte dicté</th><th>Écrit</th><th>Mots justes</th></tr></thead><tbody>';
        foreach ($dictees as $d) {
            echo '<tr' . ((int) $d['n'] < (int) $d['total'] ? ' class="a-revoir"' : '') . '><td>' . h(date_fr((int) $d['recu'])) . '<br><small>' . h($d['cible']) . '</small></td><td>' . h($d['question']) . '</td><td class="saisie">'
                . h($d['saisie']) . '</td><td class="nombre">' . (int) $d['n'] . ' / ' . (int) $d['total'] . '</td></tr>';
        }
        echo '</tbody></table></div>';
    }

    // Dernières réponses (toutes, ou seulement les erreurs ; 80, 300 ou 1000)
    $seulementErreurs = ($_GET['erreurs'] ?? '') === '1';
    $nb = (int) ($_GET['nb'] ?? 80);
    if (!in_array($nb, [80, 300, 1000], true)) {
        $nb = 80;
    }
    $reponses = $q("SELECT recu, rubrique, question, saisie, juste FROM evenements $w AND k = 'r'" . ($seulementErreurs ? ' AND juste = 0' : '') . " ORDER BY id DESC LIMIT $nb", $pw);
    echo '<h2>Dernières réponses</h2><div class="filtres">'
        . puces('Afficher', 'erreurs', ['' => 'Toutes', '1' => 'Erreurs seulement'], $seulementErreurs ? '1' : '', $filtres + ($nb !== 80 ? ['nb' => (string) $nb] : []))
        . puces('Nombre', 'nb', ['80' => '80', '300' => '300', '1000' => '1000'], (string) $nb, $filtres + ($seulementErreurs ? ['erreurs' => '1'] : [])) . '</div>';
    echo '<div class="tableau"><table><thead><tr><th>Quand</th><th>Question</th><th>Réponse</th><th></th></tr></thead><tbody>';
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

// Détail d'une épreuve : chaque question, ce qu'elle a écrit, ce qui était attendu
function page_epreuve(string $nom): void
{
    $db = base();
    $q = static function (string $sql, array $p) use ($db): array {
        $s = $db->prepare($sql);
        $s->execute($p);
        return $s->fetchAll();
    };
    $retour = ['p' => 'eleve', 'nom' => $nom];
    $seance = (string) ($_GET['seance'] ?? '');
    $fin = null;
    $id = (int) ($_GET['id'] ?? 0);
    if ($id) {
        $fin = $q("SELECT * FROM evenements WHERE id = ? AND eleve = ? AND k = 'f'", [$id, $nom])[0] ?? null;
        if (!$fin) {
            rediriger($retour, 'Épreuve introuvable.');
        }
        $seance = (string) ($fin['seance'] ?? '');
    }
    if ($seance !== '' && !preg_match('/^[a-f0-9]{8,16}$/', $seance)) {
        rediriger($retour, 'Épreuve introuvable.');
    }
    $reconstituee = false;
    if ($seance !== '') {
        $evs = $q('SELECT * FROM evenements WHERE eleve = ? AND seance = ? ORDER BY id', [$nom, $seance]);
    } elseif ($fin) {
        // épreuve d'avant l'identifiant : les réponses de même exercice, entre la fin précédente et celle-ci
        $reconstituee = true;
        $prec = (int) ($q("SELECT MAX(id) m FROM evenements WHERE eleve = ? AND appareil = ? AND k = 'f' AND id < ?", [$nom, $fin['appareil'], $fin['id']])[0]['m'] ?? 0);
        $evs = $q("SELECT * FROM evenements WHERE eleve = ? AND appareil = ? AND id > ? AND id <= ? AND rubrique IS ? AND cible IS ? AND k IN ('r', 'a', 'f') ORDER BY id",
            [$nom, $fin['appareil'], $prec, $fin['id'], $fin['rubrique'], $fin['cible']]);
    } else {
        $evs = [];
    }
    if (!$evs) {
        rediriger($retour, 'Épreuve introuvable.');
    }
    // « J'avais juste » : l'élève a fait compter une réponse que l'appli avait refusée
    $corrigees = [];
    foreach ($evs as $e) {
        if ($e['k'] === 'a') {
            $corrigees[(string) $e['cle']] = true;
        }
    }
    $reponses = array_values(array_filter($evs, static fn($e) => $e['k'] === 'r'));
    $justes = 0;
    foreach ($reponses as $r) {
        $justes += (int) $r['juste'] || isset($corrigees[(string) $r['cle']]) ? 1 : 0;
    }
    $premier = $evs[0];
    $dernier = end($evs);
    $terminee = $dernier['k'] === 'f';
    debut('Épreuve · ' . $nom, 'tableau');
    echo '<p class="fil"><a href="' . h(url($retour)) . '">← ' . h($nom) . '</a></p><h1>' . h((string) $premier['cible']) . '</h1>';
    echo '<div class="chiffres grands"><span><b>' . h(date_fr((int) $premier['recu'])) . '</b> début</span>'
        . '<span><b>' . $justes . ' / ' . count($reponses) . '</b> réponses justes</span>'
        . '<span><b>' . h(pourcent($justes, count($reponses))) . '</b> de réussite</span>'
        . '<span><b>' . h($seance !== '' ? duree_fr((int) $dernier['recu'] - (int) $premier['recu']) : '—') . '</b> de durée</span></div>';
    if (!$terminee) {
        echo '<p class="note">Épreuve interrompue : elle n\'a pas été terminée.</p>';
    }
    if ($reconstituee) {
        echo '<p class="note">Épreuve passée avant l\'identifiant d\'épreuve : le détail est reconstitué d\'après l\'ordre des réponses et peut être incomplet.</p>';
    }
    if (!$reponses) {
        echo '<p class="vide">Le détail des questions n\'a pas été conservé pour cette épreuve.</p>';
        fin();
        return;
    }
    echo '<h2>Question par question</h2><div class="tableau"><table><thead><tr><th>#</th><th>Question</th><th>Ce qu\'elle a écrit</th><th>Attendu</th><th></th></tr></thead><tbody>';
    foreach ($reponses as $i => $r) {
        $juste = (int) $r['juste'] === 1;
        $corrigee = !$juste && isset($corrigees[(string) $r['cle']]);
        echo '<tr' . ($juste || $corrigee ? '' : ' class="a-revoir"') . '><td class="nombre">' . ($i + 1) . '</td><td>' . h($r['question']) . '</td><td class="saisie">' . h($r['saisie'])
            . '</td><td class="saisie">' . h($r['attendu'] ?? '') . '</td><td>'
            . ($juste ? '<span class="ok">✓</span>' : ($corrigee ? '<span class="ok" title="Elle a fait compter cette réponse">✓*</span>' : '<span class="ko">✗</span>')) . '</td></tr>';
    }
    echo '</tbody></table></div>';
    if (array_filter($corrigees)) {
        echo '<p class="note">✓* : l\'appli avait refusé la réponse, mais l\'élève a indiqué « j\'avais juste » (synonyme, faute de frappe).</p>';
    }
    fin();
}

// Export CSV des résultats d'un élève (avec les filtres de la fiche) : s'ouvre dans Excel
function export_eleve(string $nom): void
{
    [$w, $pw] = filtre_eleve($nom);
    $s = base()->prepare("SELECT recu, k, rubrique, cible, question, saisie, attendu, juste, n, total, x FROM evenements $w ORDER BY recu");
    $s->execute($pw);
    journaliser_serveur('export-eleve', $nom);
    $fichier = trim((string) preg_replace('/[^A-Za-z0-9]+/', '-', $nom), '-') ?: 'eleve';
    header('Content-Type: text/csv; charset=utf-8');
    header('Content-Disposition: attachment; filename="resultats-' . $fichier . '-' . date('Y-m-d') . '.csv"');
    header('Cache-Control: no-store');
    $sortie = fopen('php://output', 'w');
    fwrite($sortie, "\xEF\xBB\xBF");
    // une cellule qui commence par = + - @ serait lue comme une formule par le tableur
    $sure = static fn($v) => is_string($v) && $v !== '' && strpos("=+-@\t\r", $v[0]) !== false ? "'" . $v : $v;
    fputcsv($sortie, ['Date', 'Type', 'Rubrique', 'Exercice', 'Question', 'Réponse', 'Attendu', 'Juste', 'Score', 'Total', 'Secondes'], ';', '"', '\\');
    $types = ['r' => 'réponse', 'a' => 'j\'avais juste', 'f' => 'fin d\'exercice', 'd' => 'dictée'];
    while ($r = $s->fetch()) {
        fputcsv($sortie, array_map($sure, [
            date_fr((int) $r['recu']), $types[$r['k']] ?? $r['k'], libelle_rubrique($r['rubrique']), (string) $r['cible'], (string) $r['question'], (string) $r['saisie'], (string) $r['attendu'],
            $r['juste'] === null ? '' : ((int) $r['juste'] ? 'oui' : 'non'), $r['n'] ?? '', $r['total'] ?? '', $r['x'] === null ? '' : str_replace('.', ',', (string) $r['x']),
        ]), ';', '"', '\\');
    }
    fclose($sortie);
    exit;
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
