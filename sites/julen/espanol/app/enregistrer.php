<?php
// ¡Vamos! : reçoit les résultats de l'élève (réponses, fins d'exercice, dictées) et les
// range dans la base privée, consultable dans le panneau d'administration.
// Point d'entrée public : tout est vérifié, borné et limité en débit.
declare(strict_types=1);
require __DIR__ . '/_donnees.php';

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
header('X-Robots-Tag: noindex, nofollow');

function repondre(int $code, array $corps): void
{
    http_response_code($code);
    echo json_encode($corps);
    exit;
}

if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') {
    repondre(405, ['erreur' => 'POST attendu']);
}
// Seule l'appli elle-même (même site) peut envoyer des résultats
$origine = (string) ($_SERVER['HTTP_ORIGIN'] ?? '');
if ($origine !== '' && parse_url($origine, PHP_URL_HOST) !== parse_url('//' . ($_SERVER['HTTP_HOST'] ?? ''), PHP_URL_HOST)) {
    repondre(403, ['erreur' => 'origine refusée']);
}
if (stripos((string) ($_SERVER['CONTENT_TYPE'] ?? ''), 'application/json') !== 0) {
    repondre(415, ['erreur' => 'JSON attendu']);
}
$brut = file_get_contents('php://input', false, null, 0, 65537);
if ($brut === false || strlen($brut) > 65536) {
    repondre(413, ['erreur' => 'trop gros']);
}

try {
    $pdo = base();
    $ip = ip_client();
    // 120 envois par appareil réseau en 10 minutes, 3 000 en tout par heure : largement assez pour un élève
    if (compter("api:$ip", 600) >= 120 || compter('api', 3600) >= 3000) {
        journaliser_serveur('api-limite', $ip);
        repondre(429, ['erreur' => 'trop de requêtes']);
    }
    noter_action("api:$ip");
    noter_action('api');
} catch (Throwable $e) {
    repondre(503, ['erreur' => 'indisponible']);
}

$d = json_decode($brut, true, 6);
if (!is_array($d)) {
    repondre(400, ['erreur' => 'JSON invalide']);
}
$eleve = trim((string) preg_replace('/\s+/u', ' ', (string) ($d['eleve'] ?? '')));
if ($eleve === '' || mb_strlen($eleve) > 40 || !preg_match("/^[\\p{L}\\p{M}' .-]+$/u", $eleve)) {
    repondre(400, ['erreur' => 'prénom invalide']);
}
$appareil = (string) ($d['appareil'] ?? '');
if (!preg_match('/^[a-f0-9]{32}$/', $appareil)) {
    repondre(400, ['erreur' => 'appareil invalide']);
}
$evenements = $d['evenements'] ?? null;
if (!is_array($evenements) || count($evenements) === 0 || count($evenements) > 100) {
    repondre(400, ['erreur' => 'événements invalides']);
}

$texte = static fn($v, int $n): ?string => is_scalar($v) ? mb_substr(trim((string) $v), 0, $n) : null;
$entier = static fn($v, int $max): ?int => is_numeric($v) ? max(0, min($max, (int) $v)) : null;
$rubriques = ['mots', 'verbes', 'grammaire', 'lecture', 'dictee', 'revision', 'accueil'];

$ajout = $pdo->prepare('INSERT INTO evenements (recu, eleve, appareil, k, rubrique, cible, cle, question, saisie, juste, n, total, x, t_client, seance, attendu)
                        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
$recus = 0;
$pdo->beginTransaction();
foreach ($evenements as $ev) {
    if (!is_array($ev) || !in_array($ev['k'] ?? '', ['r', 'a', 'f', 'd'], true)) {
        continue;
    }
    $rubrique = in_array($ev['m'] ?? '', $rubriques, true) ? $ev['m'] : null;
    $x = isset($ev['x']) && is_numeric($ev['x']) ? max(0.0, min(100000.0, (float) $ev['x'])) : null;
    $ajout->execute([
        time(), $eleve, $appareil, $ev['k'], $rubrique,
        $texte($ev['c'] ?? null, 200), $texte($ev['id'] ?? null, 120), $texte($ev['q'] ?? null, 300), $texte($ev['s'] ?? null, 200),
        isset($ev['j']) ? ($ev['j'] ? 1 : 0) : null,
        $entier($ev['n'] ?? null, 100000), $entier($ev['total'] ?? null, 100000), $x,
        $entier($ev['t'] ?? null, PHP_INT_MAX),
        isset($ev['e']) && is_string($ev['e']) && preg_match('/^[a-f0-9]{8,16}$/', $ev['e']) ? $ev['e'] : null,
        $texte($ev['a'] ?? null, 200),
    ]);
    $recus++;
}
$pdo->commit();
repondre(200, ['ok' => $recus]);
