#!/usr/bin/env bash
# Publie le panneau d'administration dans dist/julen/<ADMIN_CHEMIN>/, après node build.mjs.
# Tout vient des secrets GitHub (le dépôt est public : ni l'adresse du panneau ni les
# identifiants ne doivent y apparaître) :
#   ADMIN_CHEMIN        adresse du panneau (au moins 20 caractères aléatoires)
#   ADMIN_UTILISATEUR   identifiant
#   ADMIN_EMPREINTE     empreinte du mot de passe (pbkdf2-sha256$…)
#   ADMIN_TOTP          clé du code à 6 chiffres (base32)
#   ADMIN_GITHUB_JETON  facultatif : jeton fine-grained pour modifier le portfolio
# Les trois premières valeurs se génèrent avec : node scripts/admin-identifiants.mjs
# Sans ADMIN_CHEMIN, le panneau n'est pas publié.
set -euo pipefail

if [ -z "${ADMIN_CHEMIN:-}" ]; then
  echo "Panneau admin : ADMIN_CHEMIN absent, panneau non publié"
  exit 0
fi
[[ "$ADMIN_CHEMIN" =~ ^[A-Za-z0-9_-]{20,80}$ ]] || { echo "ADMIN_CHEMIN : 20 à 80 caractères parmi A-Z a-z 0-9 _ -" >&2; exit 1; }
[ -n "${ADMIN_UTILISATEUR:-}" ] || { echo "ADMIN_UTILISATEUR manquant" >&2; exit 1; }
[[ "${ADMIN_EMPREINTE:-}" =~ ^pbkdf2-sha256\$[0-9]{6,7}\$[A-Za-z0-9+/=]+\$[A-Za-z0-9+/=]+$ ]] || { echo "ADMIN_EMPREINTE invalide (node scripts/admin-identifiants.mjs)" >&2; exit 1; }
[[ "${ADMIN_TOTP:-}" =~ ^[A-Z2-7]{26,}$ ]] || { echo "ADMIN_TOTP invalide (node scripts/admin-identifiants.mjs)" >&2; exit 1; }
case "$ADMIN_CHEMIN" in vamos-*|projets|assets|images|associatif|jeux|demos|en|es|_prive) echo "ADMIN_CHEMIN est déjà utilisé par le site" >&2; exit 1 ;; esac

CIBLE="dist/julen/$ADMIN_CHEMIN"
rm -rf "$CIBLE"
mkdir -p "$CIBLE"
cp -R sites/julen/admin/. "$CIBLE/"
cp commun/donnees.php "$CIBLE/_donnees.php"

# Chaîne PHP entre apostrophes : on échappe les \ et les '
php_chaine() { printf "'%s'" "$(printf '%s' "$1" | sed "s/\\\\/\\\\\\\\/g; s/'/\\\\'/g")"; }
cat > "$CIBLE/_config.php" <<PHP
<?php
// Écrit par le déploiement à partir des secrets GitHub ADMIN_* : jamais dans le dépôt.
// Le mot de passe n'y est pas : seulement son empreinte.
define('ADMIN_UTILISATEUR', $(php_chaine "$ADMIN_UTILISATEUR"));
define('ADMIN_EMPREINTE', $(php_chaine "$ADMIN_EMPREINTE"));
define('ADMIN_TOTP', $(php_chaine "$ADMIN_TOTP"));
define('GITHUB_JETON', $(php_chaine "${ADMIN_GITHUB_JETON:-}"));
define('GITHUB_DEPOT', $(php_chaine "${GITHUB_REPOSITORY:-happyfury006/sometgarcia}"));
define('GITHUB_BRANCHE', 'main');
PHP
chmod -R u=rwX,go=rX "$CIBLE"
chmod 600 "$CIBLE/_config.php" 2>/dev/null || true
echo "✓ panneau admin publié (adresse secrète)"
