<?php
// Panneau d'administration : sécurité (connexion, sessions, CSRF, 2FA) et outils communs.
//
// Les identifiants ne sont jamais dans le dépôt ni dans une page : _config.php est écrit au
// déploiement à partir des secrets GitHub et ne contient que
//   - l'identifiant,
//   - l'EMPREINTE du mot de passe (PBKDF2-SHA256, 600 000 itérations, sel aléatoire),
//   - la clé du code à 6 chiffres (TOTP, RFC 6238).
// Le mot de passe lui-même n'est stocké nulle part. Les fichiers en « _ » ne sont pas servis
// par Apache (.htaccess) : seul index.php s'exécute.
declare(strict_types=1);

require __DIR__ . '/_donnees.php';
require __DIR__ . '/_config.php';

const DUREE_INACTIVITE = 30 * 60;    // déconnexion après 30 min sans activité
const DUREE_MAX = 8 * 3600;          // et au plus tard 8 h après la connexion
const ECHECS_PAR_IP = 5;             // 5 échecs depuis une même adresse en 15 min : blocage
const ECHECS_TOTAL = 20;             // 20 échecs en tout en 15 min : blocage pour tout le monde
const FENETRE_ECHECS = 15 * 60;

// ---------------------------------------------------------------------------
// En-têtes et session
// ---------------------------------------------------------------------------
function entetes(): void
{
    header('X-Robots-Tag: noindex, nofollow, noarchive');
    header('Referrer-Policy: no-referrer');
    header('X-Frame-Options: DENY');
    header('X-Content-Type-Options: nosniff');
    header('Cache-Control: no-store, max-age=0');
    header('Cross-Origin-Opener-Policy: same-origin');
    header('Cross-Origin-Resource-Policy: same-origin');
}

function en_https(): bool
{
    return (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off')
        || (($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https')
        || (($_SERVER['SERVER_PORT'] ?? '') === '443');
}

function demarrer_session(): void
{
    $dossier = dossier_prive() . '/sessions';
    if (!is_dir($dossier)) {
        mkdir($dossier, 0700, true);
    }
    ini_set('session.save_path', $dossier);       // pas dans le /tmp partagé de l'hébergement
    ini_set('session.use_strict_mode', '1');      // refuse les identifiants de session inventés
    ini_set('session.use_only_cookies', '1');
    ini_set('session.use_trans_sid', '0');
    ini_set('session.gc_maxlifetime', (string) DUREE_MAX);
    if (PHP_VERSION_ID < 80400) {
        ini_set('session.sid_length', '64');
        ini_set('session.sid_bits_per_character', '6');
    }
    $https = en_https();
    // __Host- : cookie uniquement en HTTPS, sur ce seul domaine, impossible à écraser par un sous-domaine
    session_name($https ? '__Host-adm' : 'adm');
    session_set_cookie_params([
        'lifetime' => 0,
        'path' => '/',
        'secure' => $https,
        'httponly' => true,       // illisible par JavaScript
        'samesite' => 'Strict',   // jamais envoyé depuis un autre site
    ]);
    session_start();
}

function empreinte_navigateur(): string
{
    return hash('sha256', (string) ($_SERVER['HTTP_USER_AGENT'] ?? ''));
}

function est_connecte(): bool
{
    $a = $_SESSION['admin'] ?? null;
    if (!is_array($a)) {
        return false;
    }
    $maintenant = time();
    if ($maintenant - $a['activite'] > DUREE_INACTIVITE || $maintenant - $a['debut'] > DUREE_MAX
        || !hash_equals($a['navigateur'], empreinte_navigateur())) {
        deconnecter();
        return false;
    }
    $_SESSION['admin']['activite'] = $maintenant;
    return true;
}

function deconnecter(): void
{
    $_SESSION = [];
    if (session_status() === PHP_SESSION_ACTIVE) {
        $p = session_get_cookie_params();
        setcookie(session_name(), '', ['expires' => time() - 3600, 'path' => $p['path'], 'secure' => $p['secure'], 'httponly' => true, 'samesite' => 'Strict']);
        session_destroy();
    }
}

// ---------------------------------------------------------------------------
// Protection CSRF : chaque formulaire porte un jeton propre à la session
// ---------------------------------------------------------------------------
function jeton_csrf(): string
{
    if (empty($_SESSION['csrf'])) {
        $_SESSION['csrf'] = bin2hex(random_bytes(32));
    }
    return $_SESSION['csrf'];
}

function champ_csrf(): string
{
    return '<input type="hidden" name="csrf" value="' . h(jeton_csrf()) . '">';
}

function verifier_csrf(): bool
{
    return is_string($_POST['csrf'] ?? null) && !empty($_SESSION['csrf']) && hash_equals($_SESSION['csrf'], $_POST['csrf']);
}

// ---------------------------------------------------------------------------
// Mot de passe (PBKDF2) et code à 6 chiffres (TOTP)
// ---------------------------------------------------------------------------
function verifier_mot_de_passe(string $mot_de_passe): bool
{
    $p = explode('$', ADMIN_EMPREINTE);
    if (count($p) !== 4 || $p[0] !== 'pbkdf2-sha256' || (int) $p[1] < 100000) {
        return false;
    }
    $attendu = base64_decode($p[3], true);
    $sel = base64_decode($p[2], true);
    if ($attendu === false || $sel === false) {
        return false;
    }
    return hash_equals($attendu, hash_pbkdf2('sha256', $mot_de_passe, $sel, (int) $p[1], strlen($attendu), true));
}

function base32_decoder(string $s): string
{
    $alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
    $s = strtoupper(preg_replace('/[\s=]/', '', $s) ?? '');
    $bits = '';
    foreach (str_split($s) as $c) {
        $v = strpos($alphabet, $c);
        if ($v === false) {
            return '';
        }
        $bits .= str_pad(decbin($v), 5, '0', STR_PAD_LEFT);
    }
    $octets = '';
    foreach (str_split($bits, 8) as $o) {
        if (strlen($o) === 8) {
            $octets .= chr(bindec($o));
        }
    }
    return $octets;
}

function code_totp(string $cle, int $pas): string
{
    $h = hash_hmac('sha1', pack('N2', $pas >> 32, $pas & 0xFFFFFFFF), $cle, true);
    $o = ord($h[19]) & 0x0F;
    $n = ((ord($h[$o]) & 0x7F) << 24) | (ord($h[$o + 1]) << 16) | (ord($h[$o + 2]) << 8) | ord($h[$o + 3]);
    return str_pad((string) ($n % 1000000), 6, '0', STR_PAD_LEFT);
}

// Renvoie le pas de temps du code s'il est valable (±30 s de tolérance) et jamais utilisé, sinon null
function verifier_totp(string $code): ?int
{
    $cle = base32_decoder(ADMIN_TOTP);
    if (strlen($cle) < 10 || !preg_match('/^\d{6}$/', $code)) {
        return null;
    }
    $pas = intdiv(time(), 30);
    $dernier = (int) (reglage('totp_dernier_pas') ?? 0);
    $trouve = null;
    foreach ([-1, 0, 1] as $decalage) {
        if (hash_equals(code_totp($cle, $pas + $decalage), $code) && $pas + $decalage > $dernier) {
            $trouve = $pas + $decalage;
        }
    }
    return $trouve;
}

function reglage(string $cle): ?string
{
    $q = base()->prepare('SELECT valeur FROM reglages WHERE cle = ?');
    $q->execute([$cle]);
    $v = $q->fetchColumn();
    return $v === false ? null : (string) $v;
}

function regler(string $cle, string $valeur): void
{
    base()->prepare('INSERT INTO reglages (cle, valeur) VALUES (?, ?) ON CONFLICT(cle) DO UPDATE SET valeur = excluded.valeur')->execute([$cle, $valeur]);
}

// Tentative de connexion. Renvoie null si c'est bon, sinon le message à afficher.
// Les trois vérifications sont toujours faites, et le message ne dit jamais laquelle a échoué.
function tenter_connexion(string $utilisateur, string $mot_de_passe, string $code): ?string
{
    $ip = ip_client();
    if (compter("echec:$ip", FENETRE_ECHECS) >= ECHECS_PAR_IP || compter('echec', FENETRE_ECHECS) >= ECHECS_TOTAL) {
        journaliser_serveur('connexion-bloquee', 'trop d\'échecs récents');
        return 'Trop de tentatives. Réessaie dans un quart d\'heure.';
    }
    $ok_utilisateur = hash_equals(ADMIN_UTILISATEUR, $utilisateur);
    $ok_mot_de_passe = verifier_mot_de_passe($mot_de_passe);
    $pas = verifier_totp($code);
    if ($ok_utilisateur && $ok_mot_de_passe && $pas !== null) {
        regler('totp_dernier_pas', (string) $pas);   // un code ne sert qu'une fois
        session_regenerate_id(true);
        $_SESSION = ['admin' => ['debut' => time(), 'activite' => time(), 'navigateur' => empreinte_navigateur()]];
        journaliser_serveur('connexion', mb_substr((string) ($_SERVER['HTTP_USER_AGENT'] ?? ''), 0, 160));
        return null;
    }
    noter_action("echec:$ip");
    noter_action('echec');
    journaliser_serveur('connexion-echec', $ok_utilisateur && $ok_mot_de_passe ? 'code à 6 chiffres faux' : 'identifiants faux');
    usleep(random_int(400000, 900000));   // ralentit les essais en rafale
    return 'Identifiant, mot de passe ou code incorrect.';
}

// ---------------------------------------------------------------------------
// Petits outils d'affichage
// ---------------------------------------------------------------------------
function h(?string $s): string
{
    return htmlspecialchars((string) $s, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
}

function date_fr(?int $t, bool $heure = true): string
{
    if (!$t) {
        return '—';
    }
    $d = new DateTime('@' . $t);
    $d->setTimezone(new DateTimeZone('Europe/Paris'));
    return $d->format($heure ? 'd/m/Y H:i' : 'd/m/Y');
}

function il_y_a(?int $t): string
{
    if (!$t) {
        return 'jamais';
    }
    $s = time() - $t;
    if ($s < 90) return 'à l\'instant';
    if ($s < 3600) return 'il y a ' . intdiv($s, 60) . ' min';
    if ($s < 86400) return 'il y a ' . intdiv($s, 3600) . ' h';
    $j = intdiv($s, 86400);
    return $j === 1 ? 'hier' : "il y a $j jours";
}

function pourcent(int $n, int $total): string
{
    return $total ? (string) round(100 * $n / $total) . ' %' : '—';
}

function url(array $params): string
{
    return '?' . http_build_query($params);
}

function rediriger(array $params, ?string $message = null): void
{
    if ($message !== null) {
        $_SESSION['message'] = $message;
    }
    header('Location: ' . url($params), true, 303);
    exit;
}
