# Architecture technique

```
dernier-survivant/
├── shared/                    Code commun client + serveur (ES modules, AUCUN accès DOM/Three.js)
│   ├── data.js                Données : survivants, armes, évolutions, zombies, lieux, compétences
│   ├── rng.js                 Générateur pseudo-aléatoire à graine (mulberry32)
│   ├── world.js               Simulation : class World { step(dt), players, enemies, ... } → événements
│   ├── weapons.js             Tirs, projectiles, dégâts
│   ├── obstacles.js           Obstacles solides déterministes par lieu (collisions)
│   ├── upgrades.js            Tirages de cartes d'amélioration, application
│   ├── protocol.js            Messages réseau + encodage binaire des instantanés
│   └── rating.js              MMR multi-joueurs (Elo par paires)
├── client/                    Vite → client/dist (site + jeu)
│   ├── index.html             Site : accueil
│   ├── play.html              Le jeu
│   ├── leaderboard.html       Classement
│   └── src/
│       ├── game/              Boucle, état local, solo/coop locale, intégration réseau
│       ├── render/            Three.js : scène, modèles, zombies (animés dans le shader), effets, décors
│       ├── ui/                Menus HTML, HUD (canvas), icônes SVG, notifications
│       ├── audio/             Sons synthétisés + musique générative
│       ├── net/               Client WebSocket, interpolation, prédiction, reconnexion
│       └── site/              Scripts des pages du site
├── server/
│   └── src/
│       ├── index.js           HTTP (fichiers statiques + API REST) + WebSocket (/ws)
│       ├── rooms.js           Salons, cycle de vie des parties (simulation World à 30 Hz)
│       ├── matchmaking.js     File d'attente classée par MMR, élargissement progressif
│       ├── auth.js            Comptes (scrypt), jetons de session
│       ├── store/             Stockage : fichier JSON (défaut) ou PostgreSQL (DATABASE_URL)
│       └── security.js        Limitation de débit, validation, en-têtes
├── tests/                     node:test (simulation, protocole, serveur) + Playwright (e2e)
├── Dockerfile, render.yaml, .env.example
└── README.md
```

## Principes

- **Une seule simulation** (`shared/world.js`) :
  - en solo et en coop locale, le navigateur l'exécute ;
  - en ligne, seul le serveur l'exécute, et le client affiche ce que le serveur envoie.
- **Pas de temps fixe** : 30 pas de simulation par seconde, quelle que soit la vitesse d'affichage.
- **Simulation reproductible** : générateur aléatoire à graine, aucun appel à `Math.random()` dans `shared/`.
- **Événements** : la simulation ne joue aucun son et ne touche pas à l'écran. Elle produit des événements (`hit`, `kill`, `fire`, `levelup`…) que le client transforme en effets, sons et textes.

## Réseau

- **Transport** : WebSocket (`ws`).
  - Messages de contrôle : JSON.
  - Instantanés : binaires (ArrayBuffer).
- **Client → serveur** (20 Hz) : `{ t: 'in', seq, mx, my, ax, ay, ab }`. Le vecteur est borné et validé, les compétences sont vérifiées par le serveur (temps de recharge).
- **Serveur → client** :
  - instantanés à 15 Hz ;
  - zombies quantifiés (`Int16` pour x/y, `Uint8` pour type, taille et PV %).
- **Côté client** :
  - les autres entités sont interpolées avec 100 ms de retard ;
  - le joueur local est prédit puis corrigé en douceur.
- **Reconnexion** : le jeton de reprise est conservé 60 s par le serveur. Pendant ce délai, le personnage reste en jeu (immobile et invulnérable 5 s).

## Sécurité

- Pseudos validés (`[A-Za-z0-9 _-]`, 3 à 16 caractères) et toujours affichés avec `textContent`.
- Mots de passe hachés avec `scrypt` + sel. Jetons aléatoires de 32 octets, dont seul le hachage est stocké.
- Limites :
  - taille des messages : 4 Ko ;
  - débit : 60 messages/s par connexion ;
  - connexions : 8 par adresse IP ;
  - API : limitation de débit.
- En-têtes HTTP : CSP stricte, `X-Content-Type-Options`, etc. Origines WebSocket vérifiées (`ALLOWED_ORIGINS`).
- Aucun secret dans le dépôt : `.env.example` uniquement.
