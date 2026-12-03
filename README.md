# Dernier Survivant

Jeu de survie zombie en 3D, jouable directement dans le navigateur.

- **Solo**, avec un seul survivant jouable, riggé et animé.
- **Coop en ligne** jusqu'à 4 joueurs.
- **Mode classé « Dernier Survivant »** de 2 à 8 joueurs, avec MMR, rangs, historique et classement mondial.

Ton survivant tire tout seul : tu te déplaces, tu ramasses les cristaux, tu choisis tes améliorations, tu fais évoluer tes armes, et tu tiens le plus longtemps possible.

![Une horde dans la prairie](client/public/img/shot-play.jpg)

## Sommaire
- [Fonctionnalités](#fonctionnalités)
- [Démarrage rapide](#démarrage-rapide)
- [Architecture](#architecture)
- [Configuration](#configuration-variables-denvironnement)
- [Déploiement](#déploiement)
- [Tests](#tests)
- [Sécurité](#sécurité)
- [Licences](#licences)

## Fonctionnalités

| Domaine | Contenu |
|---|---|
| **Jeu** | 5 lieux (prairie, forêt, ville, désert, cimetière) avec cycle jour/nuit, 1 survivant, 7 armes et leurs 7 évolutions, 7 bonus passifs, 4 compétences (roulade, Méga-Bombe, rage, tornade), 6 types de zombies de tailles variables, élites, Mastodontes, « nuit sanglante » après 7 minutes |
| **Défense de base** | Protéger un drapeau contre des vagues de zombies : couper du bois, construire barricades, murs renforcés, pieux et tourelles, réparer ; les zombies cassent ce qui leur barre la route ; tir manuel à la souris |
| **Accueil** | Profil (niveau, XP), nouveautés, pièces et gemmes, réglages ; boutique et statistiques à gauche, amis et club à droite ; passe de combat, carte, mode (survie, défense, en ligne) et Jouer en bas |
| **Progression solo** | Missions, bonus quotidien, niveau de compte, pièces et gemmes, boutique de bonus permanents, seconde chance, statistiques cumulées et records |
| **Passe de combat** | Une saison par mois, 30 paliers de pièces et de gemmes gagnés en jouant (temps, zombies, Mastodontes, vagues, missions) ; récompenses oubliées versées à la fin de la saison ; local, sans achat |
| **En ligne** | Serveur qui fait autorité, salons privés avec code, salons publics, partie rapide, matchmaking classé par MMR, arrivée en cours de partie (coop), reconnexion automatique |
| **Amis et clubs** | Demandes d'ami en direct, présence (en ligne, dans un salon, en partie), rejoindre le salon d'un ami, inviter amis et membres du club dans son salon ; clubs de 30 membres (création, recherche, exclusion par le chef, passation au plus ancien membre). Demande un compte et le serveur en ligne : sur le site statique, ces boutons affichent « Bientôt disponible » |
| **Compétitif** | Arène partagée ; les victimes remplissent une jauge de malédiction qui envoie une meute vers le rival en tête ; dernier debout gagnant ; MMR façon Elo multi-joueurs ; 6 rangs ; historique ; classement public |
| **Graphismes** | Direction artistique peinte « fin d'été » : herbe en brins individuels qui ondule au vent et s'écarte au passage, fleurs sauvages en massifs, rochers et arbres stylisés en plusieurs variantes, sol peint (chemins, dunes, litière), particules d'ambiance par lieu ; zombies animés par shader (un seul appel GPU pour toute la horde), 5 profils de qualité dont un mode automatique |
| **Interface** | Icônes vectorielles (Lucide + icônes maison), aucun emoji, touches modifiables, visée souris ou automatique, manettes, échelle d'interface |
| **Téléphone** | Jeu en paysage : joystick à gauche, stick de tir à droite (glisser = viser, toucher = tir auto), super et capacités autour du pouce, construction au doigt ; écran bloqué à l'horizontale et installable en plein écran (Android) |
| **Site** | Page d'accueil, présentation, captures réelles, classement, accès direct au jeu et au multijoueur |

## Démarrage rapide

Prérequis : **Node.js 20 ou plus récent**.

```bash
git clone https://github.com/Nhexx-z/dernier-survivant.git
cd dernier-survivant
npm install
npm run build      # construit le site et le jeu dans client/dist
npm start          # lance le serveur sur http://localhost:8080
```

Ouvre ensuite http://localhost:8080 : le site, le jeu (`/play.html`), le classement et le multijoueur sont servis par le même serveur.

**Développement** (rechargement automatique du client et du serveur) :

```bash
npm run dev        # client Vite sur http://localhost:5173, serveur sur :8080
```

## Architecture

```
shared/   simulation du jeu commune au navigateur et au serveur (aucun accès au DOM)
client/   site + jeu (Vite, Three.js) : rendu, interface, son, réseau
server/   Node.js : fichiers statiques, API REST (comptes, classement, amis, clubs), WebSocket (/ws)
tests/    tests unitaires, d'intégration serveur et de bout en bout (Playwright)
tools/    génération des modèles (Blender) et de l'atlas de feuillage
docs/     audit, architecture, direction artistique
```

- **Simulation unique** (`shared/world.js`) à pas fixe de 30 Hz, avec un générateur aléatoire à graine. En solo, le navigateur l'exécute. En ligne, seul le serveur l'exécute, et les clients ne font qu'afficher : un client modifié ne peut pas tricher sur les dégâts, les cooldowns ou les résultats.
- **Réseau** :
  - instantanés binaires à 15 Hz, environ 11 octets par zombie, limités à ce que chaque joueur voit ;
  - interpolation des autres entités ;
  - prédiction et correction de son propre déplacement ;
  - reconnexion avec jeton de reprise.
- **Graphismes** : personnages, zombies, armes et décors sont modélisés, texturés, riggés et animés par des scripts Blender (`tools/assets/`), exportés en glTF. Les zombies sont rendus par instanciation avec animation squelettique sur le GPU (une texture de poses). Aucune texture photo : le sol, l'herbe, les fleurs, les rochers et le feuillage sont peints par des shaders à partir d'une palette par lieu (`client/src/render/style.js`) ; un champ calculé sur le GPU (densité d'herbe, chemins, empreintes des décors, herbe écrasée par les personnages) relie le tout (`nature.js`). Le relief est peint par les normales : le sol reste plat pour le gameplay. Ciel physique, ombres, occlusion ambiante (GTAO), ombres de nuages.
- Détails : [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). Audit initial : [docs/AUDIT.md](docs/AUDIT.md). Direction artistique : [docs/ART_DIRECTION.md](docs/ART_DIRECTION.md).

## Configuration (variables d'environnement)

Copie `.env.example` en `.env`, ou définis les variables chez ton hébergeur.

| Variable | Défaut | Rôle |
|---|---|---|
| `PORT` | `8080` | Port HTTP / WebSocket |
| `DATABASE_URL` | *(vide)* | PostgreSQL pour les comptes et le classement. **Recommandé en production.** Sans elle, les données vont dans un fichier JSON (`DATA_DIR`). |
| `DATA_DIR` | `./data` | Dossier du fichier de données quand `DATABASE_URL` est vide |
| `ALLOWED_ORIGINS` | *(vide)* | Origines autorisées pour le WebSocket, séparées par des virgules. Vide = même domaine que le serveur. |
| `MAX_CONN_PER_IP` | `8` | Connexions WebSocket simultanées par adresse IP |
| `TRUST_PROXY` | `true` | Lire l'adresse IP réelle dans `X-Forwarded-For` (derrière Render, Fly, Nginx…) |
| `VITE_SERVER_URL` | *(vide)* | Au moment du build uniquement : adresse du serveur si le site est hébergé ailleurs que le serveur |

## Déploiement

Le serveur Node sert **à la fois** le site, le jeu, l'API et le WebSocket : un seul service suffit.

### Render (recommandé, gratuit pour commencer)
1. Crée un compte sur [render.com](https://render.com) et connecte ton GitHub.
2. **New → Blueprint**, puis choisis ce dépôt. Le fichier [`render.yaml`](render.yaml) configure tout : build, démarrage, vérification de santé.
3. Pour conserver les comptes et le classement, crée une base PostgreSQL gratuite (par exemple sur [Neon](https://neon.tech)) et renseigne `DATABASE_URL` dans les variables du service.

> Sur l'offre gratuite de Render, le service se met en veille après 15 minutes sans visite. La première connexion suivante prend environ 30 à 60 secondes. Sans `DATABASE_URL`, les comptes sont perdus à chaque redémarrage.

### Docker (n'importe quel hébergeur : Fly.io, Railway, VPS…)

```bash
docker build -t dernier-survivant .
docker run -p 8080:8080 -e DATABASE_URL=postgres://... dernier-survivant
```

### GitHub Pages (site statique) + serveur séparé
Le workflow [`.github/workflows/pages.yml`](.github/workflows/pages.yml) publie le site et le jeu sur `https://<utilisateur>.github.io/dernier-survivant/` à chaque mise à jour.

1. Active Pages une seule fois : **Settings → Pages → Source : GitHub Actions**.
2. Sur GitHub Pages seul, le solo fonctionne. Le multijoueur affiche « bientôt disponible », car Pages n'héberge pas de serveur.
3. Pour activer le multijoueur depuis Pages :
   - déploie le serveur (Render, Docker…) avec `ALLOWED_ORIGINS=https://<utilisateur>.github.io` ;
   - ajoute l'adresse du serveur dans **Settings → Secrets and variables → Actions → Variables → `SERVER_URL`** ;
   - relance le workflow.

## Tests

```bash
npm test                         # simulation, passe de combat, serveur multijoueur, amis et clubs (32 tests) : ~1 min
TEST_DATABASE_URL=postgres://… npm test   # rejoue aussi les tests amis et clubs sur PostgreSQL (base vidée !)
npm run build && npm start &     # puis, avec Playwright installé :
node tests/e2e/smoke.mjs         # parcours complet en solo dans un vrai navigateur
node tests/e2e/online.mjs        # deux navigateurs qui jouent ensemble en ligne
node tests/e2e/mobile.mjs        # téléphone : deux doigts, capacités, construction, invite de rotation
node tests/e2e/base.mjs          # mode Défense de base (construction, tir manuel, bois, vague)
node tests/e2e/social.mjs        # deux navigateurs : comptes, ami, club, invitation dans un salon
```

## Régénérer les modèles et textures

Il faut le module Python `bpy` (Blender 4.2, Python 3.11), `numpy`, `pillow` et `scikit-image` :

```bash
python3.11 -m venv .blender && .blender/bin/pip install bpy==4.2.0 pillow scikit-image
.blender/bin/python tools/assets/foliage_tex.py   # atlas de feuillage peint → client/public/tex
.blender/bin/python tools/assets/hero.py          # personnage jouable (source/hero.glb riggé et animé)
.blender/bin/python tools/assets/zombies.py
.blender/bin/python tools/assets/weapons.py
.blender/bin/python tools/assets/props.py        # décors (avec la nature stylisée de nature.py)
npm run models:optimize                           # compression meshopt des modèles
```

## Sécurité

**Mots de passe et sessions**
- Mots de passe hachés avec scrypt et un sel unique.
- Jetons de session aléatoires de 32 octets, dont seul le hachage est stocké.
- Comparaison en temps constant ; aucun indice sur l'existence d'un pseudo.

**Validation et protection contre les abus**
- Pseudos validés côté serveur et toujours échappés à l'affichage.
- Messages WebSocket limités à 4 Ko et à 60 par seconde.
- Limite de connexions par IP et vérification de l'origine.
- Limitation de débit sur l'API d'authentification et sur celle des amis et clubs.
- Noms et descriptions de club validés côté serveur (caractères invisibles retirés), toujours échappés à l'affichage.
- Invitations limitées aux amis et aux membres du même club.

**En-têtes HTTP**
- CSP stricte, `nosniff`, `X-Frame-Options`, `Referrer-Policy`.

**Données publiques**
- En partie, les joueurs sont désignés par un numéro de place, jamais par leur identifiant de compte (celui-ci n'apparaît que dans le classement et les listes d'amis et de club).
- Aucun secret n'est présent dans le dépôt : la configuration passe par les variables d'environnement.

## Licences
- Code du jeu : MIT (voir [LICENSE](LICENSE)).
- Dépendances : Three.js (MIT), Lucide (ISC), Lilita One et Inter (SIL OFL 1.1), ws (MIT), pg (MIT). Voir [LICENSES.md](LICENSES.md).
