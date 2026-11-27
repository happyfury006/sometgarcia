<?php
// Modifier le portfolio : le contenu vit dans le dépôt GitHub, et chaque déploiement remplace le
// site sur OVH. Une modification faite sur le serveur serait donc effacée : on passe par l'API
// GitHub, qui crée un commit sur main, et le déploiement automatique publie le site (2 à 3 min).
// Le jeton (fine-grained, limité au dépôt du site : Contents en écriture, Actions en lecture)
// est dans _config.php, écrit au déploiement à partir des secrets GitHub.
declare(strict_types=1);

// Seuls les fichiers de contenu JSON sont modifiables, jamais le code
const FICHIERS_MODIFIABLES = '#^sites/julen/(content|espanol/content)/[A-Za-z0-9_./-]+\.json$#';
const FICHIERS_GENERES = ['sites/julen/espanol/content/vocabulaire.json', 'sites/julen/espanol/content/verbes.json'];

function github_disponible(): bool
{
    return GITHUB_JETON !== '' && GITHUB_DEPOT !== '' && function_exists('curl_init');
}

/** @return array{0:int,1:mixed} code HTTP et réponse décodée */
function github(string $methode, string $chemin, ?array $corps = null): array
{
    $ch = curl_init('https://api.github.com' . $chemin);
    curl_setopt_array($ch, [
        CURLOPT_CUSTOMREQUEST => $methode,
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_TIMEOUT => 20,
        CURLOPT_PROTOCOLS => CURLPROTO_HTTPS,
        CURLOPT_HTTPHEADER => array_filter([
            'Accept: application/vnd.github+json',
            'Authorization: Bearer ' . GITHUB_JETON,
            'X-GitHub-Api-Version: 2022-11-28',
            'User-Agent: sometgarcia-admin',
            $corps !== null ? 'Content-Type: application/json' : null,
        ]),
        CURLOPT_POSTFIELDS => $corps !== null ? json_encode($corps) : null,
    ]);
    $reponse = curl_exec($ch);
    $code = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
    curl_close($ch);
    return [$code, is_string($reponse) ? json_decode($reponse, true) : null];
}

function chemin_modifiable(string $chemin): bool
{
    return (bool) preg_match(FICHIERS_MODIFIABLES, $chemin) && !str_contains($chemin, '..');
}

/** @return string[] les fichiers de contenu du dépôt, triés */
function fichiers_contenu(): array
{
    [$code, $r] = github('GET', '/repos/' . GITHUB_DEPOT . '/git/trees/' . rawurlencode(GITHUB_BRANCHE) . '?recursive=1');
    if ($code !== 200 || !isset($r['tree'])) {
        throw new RuntimeException("GitHub a répondu $code à la liste des fichiers.");
    }
    $liste = [];
    foreach ($r['tree'] as $n) {
        if (($n['type'] ?? '') === 'blob' && chemin_modifiable($n['path'])) {
            $liste[] = $n['path'];
        }
    }
    sort($liste);
    return $liste;
}

/** @return array{texte:string,sha:string} */
function lire_fichier(string $chemin): array
{
    [$code, $r] = github('GET', '/repos/' . GITHUB_DEPOT . '/contents/' . str_replace('%2F', '/', rawurlencode($chemin)) . '?ref=' . rawurlencode(GITHUB_BRANCHE));
    if ($code !== 200 || !isset($r['content'], $r['sha'])) {
        throw new RuntimeException("GitHub a répondu $code à la lecture du fichier.");
    }
    return ['texte' => (string) base64_decode(str_replace("\n", '', $r['content'])), 'sha' => $r['sha']];
}

// Crée un commit qui remplace (ou crée, sans $sha) le fichier. Renvoie l'adresse du commit.
function ecrire_fichier(string $chemin, string $texte, ?string $sha, string $message): string
{
    $corps = ['message' => $message, 'content' => base64_encode($texte), 'branch' => GITHUB_BRANCHE];
    if ($sha !== null) {
        $corps['sha'] = $sha;   // GitHub refuse si le fichier a changé entre-temps : pas d'écrasement silencieux
    }
    [$code, $r] = github('PUT', '/repos/' . GITHUB_DEPOT . '/contents/' . str_replace('%2F', '/', rawurlencode($chemin)), $corps);
    if ($code === 409) {
        throw new RuntimeException('Le fichier a été modifié entre-temps : recharge la page et refais ta modification.');
    }
    if ($code !== 200 && $code !== 201) {
        throw new RuntimeException("GitHub a refusé l'enregistrement (code $code)" . (isset($r['message']) ? ' : ' . $r['message'] : '') . '.');
    }
    return (string) ($r['commit']['html_url'] ?? '');
}

// Vérifie que le texte est un JSON valable et cohérent avec le type de fichier. Renvoie l'erreur, ou null.
function verifier_contenu(string $chemin, string $texte): ?string
{
    try {
        $d = json_decode($texte, true, 64, JSON_THROW_ON_ERROR);
    } catch (JsonException $e) {
        return 'Le JSON est invalide : ' . $e->getMessage() . '.';
    }
    if (!is_array($d)) {
        return 'Le fichier doit contenir un objet JSON { … }.';
    }
    if (preg_match('#^sites/julen/content/projets/[^/]+\.json$#', $chemin)) {
        foreach (['slug', 'type', 'titre', 'resume', 'date'] as $champ) {
            if (empty($d[$champ]) || !is_string($d[$champ])) {
                return "Il manque le champ « $champ » (texte).";
            }
        }
        if (!in_array($d['type'], ['data', 'web', 'logiciel'], true)) {
            return 'Le type doit être "data", "web" ou "logiciel".';
        }
        if (!preg_match('/^[a-z0-9-]+$/', $d['slug'])) {
            return 'Le slug ne peut contenir que des minuscules, des chiffres et des tirets.';
        }
        if (!preg_match('/^\d{4}-\d{2}$/', $d['date'])) {
            return 'La date doit avoir la forme "AAAA-MM".';
        }
    }
    return null;
}

/** @return array<int,array<string,mixed>> les derniers déploiements */
function derniers_deploiements(): array
{
    [$code, $r] = github('GET', '/repos/' . GITHUB_DEPOT . '/actions/runs?per_page=6&branch=' . rawurlencode(GITHUB_BRANCHE));
    return $code === 200 ? ($r['workflow_runs'] ?? []) : [];
}
