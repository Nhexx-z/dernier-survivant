# Direction artistique

## Intention
« **Apocalypse cartoon chaleureuse** » : un monde envahi de zombies, rendu avec des formes douces, des couleurs franches et une lumière dorée. On veut l'humour d'un dessin animé, pas l'horreur réaliste. Les références d'ambiance sont les jeux indépendants stylisés en 3D légère : silhouettes lisibles, contours nets, matériaux mats, lumière douce.

## Règles
1. **Lisibilité d'abord**. Vu de haut, on reconnaît :
   - le survivant (couleurs saturées, contour clair) ;
   - les zombies (peau verte désaturée, yeux brillants) ;
   - les dangers (acide vert fluo, Mastodonte au regard rouge) ;
   - les récompenses (cristaux bleu/vert/violet qui brillent, pièces dorées).
2. **Formes** : volumes arrondis aux proportions « chibi » légères (tête ≈ 1/4 de la hauteur). Mains, pieds, mâchoire, vêtements et cheveux modélisés. Aucune forme laissée brute.
3. **Matériaux** : surfaces mates (rugosité 0,7 à 0,9). Métal seulement pour les armes et les pièces. Peu de textures : la couleur et l'éclairage portent le style.
4. **Lumière** :
   - soleil chaud et ombres douces, ciel en dégradé ;
   - la nuit, lune bleutée, lampe torche et sources chaudes (lampadaires, citrouilles) ;
   - légère lueur (bloom) uniquement sur le feu, les explosions, les cristaux et les tirs.
5. **Mouvement** : tout bouge un peu. Herbe et feuillage au vent, respiration au repos, démarche boiteuse des zombies, chute à leur mort, recul des armes, cristaux qui flottent.
6. **Effets** : particules stylisées (flammes qui passent du jaune au rouge puis à la fumée, éclats de goo vert, étincelles). Pas de flash plein écran agressif.

## Palette
| Rôle | Couleur |
|------|---------|
| Contour / texte foncé | `#1f2233` |
| Crème (panneaux) | `#fff6e3` |
| Action (vert) | `#6fd34a` |
| Accent (jaune) | `#ffcb3d` |
| Danger (rouge) | `#ff4f5e` |
| Info (bleu) | `#4aa8ff` |
| Rare (violet) | `#a979ff` |
| Peau zombie | `#93c25a` → `#6e9e3e` |

## Typographie
- **Titres et chiffres** : *Lilita One* (identité du jeu), auto-hébergée.
- **Texte courant** : *Inter*, auto-hébergée. Lisible en petite taille et sur écrans haute densité.

## Iconographie
- **Lucide** (ISC) : icônes vectorielles au trait de 2 px sur une grille 24×24.
- **Icônes propres au jeu**, dessinées dans le même style : pistolet, fusil à pompe, lance-flammes, roquette, scie, onde, éclair, zombie, crâne de boss, cristal, pièce, gemme.
- **Aucun emoji** dans l'interface.

## Interface
- **Panneaux** : fond crème, contour foncé de 3 px, ombre portée pleine (style « carte à jouer »), coins arrondis à 18 px.
- **Boutons** : 3 niveaux. Primaire vert, secondaire crème, discret transparent. Animations courtes (120 à 180 ms) : enfoncement au clic, légère montée au survol.
- **HUD** : compact, sur les bords de l'écran, échelle automatique selon la résolution. Les informations critiques (PV, compétences) se lisent sans quitter l'action des yeux.
- **Notifications** : petites cartes qui glissent en haut à droite et disparaissent seules. Les annonces au centre sont réservées aux événements majeurs (boss, horde, évolution).
