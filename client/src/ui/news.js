// Nouveautés du jeu (la plus récente en premier). Ajouter une entrée à chaque mise à jour publiée.
export const NEWS = [
  { id: '2026-12-03-menu', date: '2026-12-03', icon: 'house', title: 'Nouvel accueil', items: [
    'Choix du mode à côté de Jouer.',
    'Passe de combat : 30 paliers chaque mois.',
    'Stats, nouveautés, amis et clubs.',
  ] },
  { id: '2026-12-03-hero', date: '2026-12-03', icon: 'user', title: 'Nouveau survivant', items: [
    'Personnage animé, armes bien en main.',
    'Commandes tactiles repensées.',
  ] },
  { id: '2026-12-01-base', date: '2026-12-01', icon: 'castle', title: 'Défense de base', items: [
    'Protège le drapeau : bois, barricades, tourelles.',
  ] },
  { id: '2026-11-30-online', date: '2026-11-30', icon: 'globe', title: 'Multijoueur', items: [
    'Coop, affrontement et classé.',
    'Mode sombre.',
  ] },
];
export const unreadNews = seen => { const i = NEWS.findIndex(n => n.id === seen); return i < 0 ? NEWS.length : i; };
