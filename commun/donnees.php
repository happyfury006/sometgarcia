<?php
// Base SQLite partagée par ¡Vamos! (enregistrer.php) et le panneau d'administration.
// Elle vit dans _prive/ à la racine du site julen : un dossier interdit au web (.htaccess
// « Require all denied ») et exclu du miroir de déploiement, donc jamais effacé par un déploiement.
// Copié au déploiement sous le nom _donnees.php (les fichiers en « _ » ne sont pas servis).
declare(strict_types=1);

function dossier_prive(): string
{
    $d = dirname(__DIR__) . '/_prive';
    if (!is_dir($d)) {
        mkdir($d, 0700, true);
    }
    if (!is_file("$d/.htaccess")) {
        file_put_contents("$d/.htaccess", "Require all denied\nOptions -Indexes\n");
    }
    if (!is_file("$d/index.html")) {
        file_put_contents("$d/index.html", '');
    }
    return $d;
}

function base(): PDO
{
    static $pdo = null;
    if ($pdo instanceof PDO) {
        return $pdo;
    }
    $pdo = new PDO('sqlite:' . dossier_prive() . '/donnees.sqlite', null, null, [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
    ]);
    $pdo->exec('PRAGMA busy_timeout = 4000');
    $pdo->exec(<<<'SQL'
CREATE TABLE IF NOT EXISTS evenements (
  id INTEGER PRIMARY KEY,
  recu INTEGER NOT NULL,          -- heure de réception (serveur)
  eleve TEXT NOT NULL,            -- prénom saisi dans l'appli
  appareil TEXT NOT NULL,         -- identifiant aléatoire du téléphone
  k TEXT NOT NULL,                -- r : réponse, a : « j'avais juste », f : fin d'exercice, d : morceau de dictée
  rubrique TEXT, cible TEXT, cle TEXT, question TEXT, saisie TEXT,
  juste INTEGER, n INTEGER, total INTEGER, x REAL, t_client INTEGER
);
CREATE INDEX IF NOT EXISTS ev_eleve ON evenements(eleve, recu);
CREATE INDEX IF NOT EXISTS ev_cle ON evenements(eleve, cle);
CREATE TABLE IF NOT EXISTS limites (cle TEXT NOT NULL, moment INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS lim ON limites(cle, moment);
CREATE TABLE IF NOT EXISTS journal (id INTEGER PRIMARY KEY, moment INTEGER NOT NULL, type TEXT NOT NULL, ip TEXT, detail TEXT);
CREATE TABLE IF NOT EXISTS reglages (cle TEXT PRIMARY KEY, valeur TEXT);
SQL);
    // Colonnes ajoutées après coup (bases déjà existantes) : seance = identifiant d'une épreuve, attendu = bonne réponse
    $colonnes = array_column($pdo->query('PRAGMA table_info(evenements)')->fetchAll(), 'name');
    foreach (['seance', 'attendu'] as $colonne) {
        if (!in_array($colonne, $colonnes, true)) {
            try {
                $pdo->exec("ALTER TABLE evenements ADD COLUMN $colonne TEXT");
            } catch (PDOException $e) {
                // deux requêtes ont migré en même temps : la colonne existe déjà
            }
        }
    }
    $pdo->exec('CREATE INDEX IF NOT EXISTS ev_seance ON evenements(seance)');
    return $pdo;
}

// Limitation de débit : combien de fois $cle s'est produite pendant les $fenetre dernières secondes
function compter(string $cle, int $fenetre): int
{
    $q = base()->prepare('SELECT COUNT(*) FROM limites WHERE cle = ? AND moment > ?');
    $q->execute([$cle, time() - $fenetre]);
    return (int) $q->fetchColumn();
}

function noter_action(string $cle): void
{
    base()->prepare('INSERT INTO limites (cle, moment) VALUES (?, ?)')->execute([$cle, time()]);
    if (random_int(1, 50) === 1) {
        base()->prepare('DELETE FROM limites WHERE moment < ?')->execute([time() - 86400]);
    }
}

function ip_client(): string
{
    return substr((string) ($_SERVER['REMOTE_ADDR'] ?? ''), 0, 64);
}

function journaliser_serveur(string $type, string $detail = ''): void
{
    base()->prepare('INSERT INTO journal (moment, type, ip, detail) VALUES (?, ?, ?, ?)')
        ->execute([time(), $type, ip_client(), mb_substr($detail, 0, 300)]);
    if (random_int(1, 50) === 1) {
        base()->prepare('DELETE FROM journal WHERE moment < ?')->execute([time() - 180 * 86400]);
    }
}
