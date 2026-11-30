# Audit du jeu existant — « Dernier Survivant » (version 4, fichier unique)

Date de l'audit : 30/11/2026
Périmètre : `index.html` (≈ 830 Ko), composé de :
- ≈ 290 lignes HTML/CSS (menus, panneaux),
- 3 556 lignes de JavaScript de jeu (173 fonctions, tout dans la portée globale),
- Three.js r149 copié tel quel dans la page (≈ 600 Ko).

Méthode :
1. Lecture intégrale du code.
2. Tests automatisés Playwright (Chromium headless) : démarrage, menus, partie solo, armes, évolutions, réanimation, coop locale, manette simulée, téléphone portrait et paysage.
3. Mesures sur le code source (comptage des allocations par image, des `innerHTML`, des emojis, etc.).

Ce qui fonctionne et sera conservé :
- **Contenu de jeu** :
  - 5 lieux (Prairie, Forêt, Ville, Désert, Cimetière) avec cycle jour/nuit ;
  - 6 survivants ;
  - 7 armes (pistolet, fusil à pompe, lance-flammes, lance-roquettes, scies, onde, Tesla) et leurs 7 évolutions ;
  - 7 bonus passifs et 4 compétences actives ;
  - 6 types de zombies de tailles variables, Mastodonte (boss), élites radioactifs.
- **Progression** : missions, bonus quotidien, niveau de compte, pièces et gemmes, boutique permanente, réanimation.
- **Modes et entrées** : coop locale à 2, manettes, réglages.

---

## 1. Problèmes CRITIQUES (bloquent les objectifs demandés)

| # | Problème | Conséquence | Correction prévue |
|---|----------|-------------|-------------------|
| C1 | **Architecture monolithique** : un seul fichier, 173 fonctions globales, état global (`G`, `state`, `save`…), logique de jeu mélangée au rendu, au son et au DOM. | Aucun test unitaire possible. Impossible de faire tourner la simulation sur un serveur. Chaque modification risque d'en casser une autre. | Découpage en modules ES : `shared/` (simulation pure, sans DOM), `client/` (rendu, interface, son, réseau), `server/` (Node.js). |
| C2 | **Multijoueur en ligne inexistant** : le panneau « En ligne » est un bouton désactivé « Bientôt ». | Bouton factice, interdit par le cahier des charges. | Serveur WebSocket qui fait autorité, salons, matchmaking, reconnexion. |
| C3 | **Simulation liée au nombre d'images par seconde** : `update(dt)` utilise le temps de l'image, limité à 0,05 s. | Sous 20 FPS, le jeu ralentit réellement. Le résultat dépend de la machine, ce qui est incompatible avec le réseau et la compétition. | Pas de temps fixe (30 Hz) avec accumulateur ; rendu interpolé. |
| C4 | **Progression stockée uniquement dans `localStorage`, modifiable par n'importe qui** (console du navigateur). | Aucune valeur pour un classement ou une compétition. | Résultats compétitifs calculés et enregistrés par le serveur. Le solo garde une sauvegarde locale, clairement séparée. |
| C5 | **Performances CPU** : 42 appels `.filter()` qui recréent des tableaux, dont ≈ 20 à chaque image. `nearest()` parcourt tous les zombies pour chaque arme et chaque joueur. Le lance-roquettes trie tous les ennemis à chaque tir. Les ≈ 3 000 matrices de zombies sont recalculées sur le CPU à chaque image. | Saccades (ramasse-miettes) et goulot CPU sur les PC modestes avec 300+ zombies. | Suppression « swap-remove » sans allocation, grille spatiale partout, animation des zombies dans le shader. |
| C6 | **Polices chargées depuis Google Fonts** (requête vers un tiers). | Police différente sans internet. Requête tierce sans consentement (RGPD). | Polices auto-hébergées (paquets `@fontsource`). |

## 2. Problèmes IMPORTANTS (aspect amateur ou expérience dégradée)

| # | Problème | Correction prévue |
|---|----------|-------------------|
| I1 | **242 emojis (96 différents)** servent d'icônes : armes, HUD, menus, notifications, bannières, drapeaux. Leur rendu change selon le système ; sous Windows, les drapeaux s'affichent en lettres « FR ». | Jeu d'icônes SVG cohérent (Lucide, licence ISC) + icônes maison dessinées sur la même grille. Les drapeaux deviennent des SVG. |
| I2 | **Personnages faits de primitives** (capsules, sphères, boîtes) : ni mains, ni pieds, ni visage. Animation réduite à un balancement sinusoïdal des jambes. Les zombies disparaissent en fumée sans animation de mort. | Modèles composés plus détaillés (mains, pieds, mâchoire, vêtements déchirés, cheveux) ; zombies animés dans le shader (démarche boiteuse, bras tendus) ; mort avec chute ; réaction aux coups ; course, repos et mort pour le joueur. |
| I3 | **Décor plat** : un plan texturé, des accessoires primitifs, pas d'herbe, pas de ciel (horizon = couleur du brouillard). | Herbe instanciée animée par le vent, dôme de ciel dégradé, accessoires plus riches, post-traitement (lueur, étalonnage). |
| I4 | **Montée de niveau bloquante** : la partie se met en pause. | Incompatible avec le jeu en ligne. En ligne, choix non bloquant (touches 1/2/3 pendant l'action) ; la pause reste en solo. |
| I5 | **Visée 100 % automatique**, aucune utilisation de la souris sur PC. | Mode « visée souris » optionnel pour l'arme principale ; auto-visée conservée par défaut. |
| I6 | **Aucune collision avec le décor** : on traverse arbres, voitures et tombes. Les zombies se chevauchent. | Collisions cercle contre obstacle pour joueurs et zombies ; meilleure séparation des zombies. |
| I7 | **Son minimal** : bips synthétisés, aucune musique, un seul volume. | Volumes séparés (général, effets, musique), musique d'ambiance générée, sons plus riches, atténuation selon la distance. |
| I8 | **Interface de jeu à taille fixe en pixels** : trop petite sur écrans 1440p/4K, trop grande sur petits écrans. | Échelle d'interface automatique et réglable. |
| I9 | **Pas d'écran de chargement** : la page reste figée pendant le chargement de Three.js et la compilation des shaders (première image saccadée). | Écran de chargement avec progression ; préchauffage des shaders. |
| I10 | **Équilibrage non vérifié** : PV des zombies en croissance quadratique après 10 min, zombies téléportés quand ils sont loin, Méga-Bombe trop puissante en fin de partie. | Courbes revues et testées par simulation automatique (parties jouées par un robot). |
| I11 | **Sécurité** : 20 `innerHTML` construits avec des données de sauvegarde (modifiables). Faille XSS limitée au joueur lui-même aujourd'hui, mais **critique dès que des pseudos d'autres joueurs s'affichent**. | Échappement systématique, `textContent`, validation stricte côté serveur. |
| I12 | **Perte du contexte WebGL non gérée** : écran noir définitif. | Gestion de `webglcontextlost` / `restored`. |
| I13 | **Pas de réglages graphiques détaillés** : seulement Auto / Haute / Basse, sans échelle de résolution, compteur FPS, plein écran PC ni limite d'images. | Menu graphique complet. |
| I14 | **Contrôles non personnalisables**. | Réaffectation des touches (clavier), sauvegardée. |

## 3. Problèmes SECONDAIRES

| # | Problème | Correction prévue |
|---|----------|-------------------|
| S1 | Manette : navigation partielle dans les menus (impossible dans les paramètres). | Navigation au focus pour tous les menus. |
| S2 | Coop locale : XP et améliorations partagées entre J1 et J2. | Progression par joueur. |
| S3 | Bonus quotidien basé sur l'horloge locale (contournable). | Sans enjeu en solo ; serveur pour les comptes. |
| S4 | Code dupliqué (trois fonctions d'explosion presque identiques), nombreux nombres magiques. | Factorisation, constantes nommées. |
| S5 | Aucun test automatisé dans le projet (scripts de test hors dépôt), pas d'intégration continue. | Tests unitaires (`node:test`), tests d'intégration du serveur, tests Playwright, GitHub Actions. |
| S6 | Clé de sauvegarde héritée d'un ancien nom (`neon-nova-save-v1`). | Migration vers une clé versionnée, avec reprise automatique des anciennes sauvegardes. |
| S7 | Textes d'aide figés (raccourcis écrits en dur). | Textes générés depuis la configuration des touches. |
| S8 | Mesure des FPS impossible dans l'environnement de test (rendu logiciel ≈ 3 FPS) : les performances réelles n'ont jamais été mesurées sur matériel réel. | Banc de mesure intégré (`?bench`) et affichage des FPS. |

## 4. Ce qui donne un aspect « prototype »

- Emojis à la place d'icônes (I1).
- Personnages en formes simples et animations minimales (I2).
- Sol plat sans végétation ni ciel (I3).
- Bouton « En ligne : bientôt » (C2).
- Absence d'écran de chargement (I9).
- Pas de musique (I7).
- Notifications et bannières très grosses : l'interface en fait trop par moments (texte qui rebondit, couleurs saturées partout).

## 5. Plan de correction (ordre de travail)

1. **Architecture** (C1, C3, C5, C6, S5) — fondation de tout le reste.
2. **Rendu et modèles** (I2, I3, I9, I12, I13).
3. **Gameplay** (I4, I5, I6, I10).
4. **Interface** (I1, I8, I11, I14, S1, S7).
5. **Multijoueur en ligne** (C2) avec serveur qui fait autorité.
6. **Compétitif** (C4) : comptes, MMR, classement, historique.
7. **Site web**, **optimisation PC**, **tests**, **mobile**, **publication**.
