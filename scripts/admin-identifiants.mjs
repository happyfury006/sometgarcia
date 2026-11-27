// Génère les secrets du panneau d'administration, à copier dans GitHub
// (Settings → Secrets and variables → Actions). À lancer sur ton ordinateur :
//   node scripts/admin-identifiants.mjs
// Le mot de passe est tapé sans s'afficher, et seule son empreinte sort du script :
// il n'est écrit nulle part, ni ici, ni dans GitHub, ni sur le serveur.
import { pbkdf2Sync, randomBytes } from "node:crypto";
import { createInterface } from "node:readline";

const ITERATIONS = 600000;

// Une seule interface pour toutes les questions ; pendant le mot de passe, rien ne s'affiche
const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: process.stdin.isTTY });
let muet = false;
const ecrire = rl._writeToOutput?.bind(rl);
rl._writeToOutput = (s) => { if (!muet || s.startsWith("\n") || s.startsWith("\r\n")) ecrire?.(s); };
const lignes = rl[Symbol.asyncIterator]();
async function demander(question, cache = false) {
  process.stdout.write(question);
  muet = cache;
  const { value = "" } = await lignes.next();
  muet = false;
  if (cache) process.stdout.write("\n");
  return value;
}

const base32 = (octets) => {
  const a = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "", s = "";
  for (const o of octets) bits += o.toString(2).padStart(8, "0");
  for (let i = 0; i + 5 <= bits.length; i += 5) s += a[parseInt(bits.slice(i, i + 5), 2)];
  return s;
};

const utilisateur = (await demander("Identifiant : ")).trim();
if (!utilisateur) { console.error("Identifiant vide."); process.exit(1); }
const mdp = await demander("Mot de passe (16 caractères minimum, il ne s'affiche pas) : ", true);
if (mdp.length < 16) { console.error("Trop court : 16 caractères minimum (une phrase de passe, c'est très bien)."); process.exit(1); }
const confirmation = await demander("Encore une fois : ", true);
if (confirmation !== mdp) { console.error("Les deux mots de passe sont différents."); process.exit(1); }
rl.close();

const sel = randomBytes(16);
const empreinte = `pbkdf2-sha256$${ITERATIONS}$${sel.toString("base64")}$${pbkdf2Sync(mdp, sel, ITERATIONS, 32, "sha256").toString("base64")}`;
const totp = base32(randomBytes(20));
const chemin = `gestion-${randomBytes(15).toString("base64url").replace(/[^A-Za-z0-9]/g, "").slice(0, 20)}`;

console.log(`
Secrets à créer dans GitHub (Settings → Secrets and variables → Actions → New repository secret) :

  ADMIN_CHEMIN       ${chemin}
  ADMIN_UTILISATEUR  ${utilisateur}
  ADMIN_EMPREINTE    ${empreinte}
  ADMIN_TOTP         ${totp}

Code à 6 chiffres : dans Google Authenticator, Microsoft Authenticator, 2FAS ou ton
gestionnaire de mots de passe, ajoute un compte « avec une clé de configuration » :
  Nom : sometgarcia admin      Clé : ${totp}      Type : basé sur l'heure
ou ouvre ce lien sur le téléphone qui a l'appli :
  otpauth://totp/sometgarcia:${encodeURIComponent(utilisateur)}?secret=${totp}&issuer=sometgarcia&digits=6&period=30

Après le prochain déploiement, le panneau sera à : https://julen.sometgarcia.fr/${chemin}/
Garde cette adresse et la clé du code à 6 chiffres pour toi, et efface ce terminal.
`);
