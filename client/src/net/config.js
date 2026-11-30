// Adresse du serveur multijoueur.
// - même domaine que la page par défaut (le serveur Node sert le site) ;
// - VITE_SERVER_URL au moment du build si le site est hébergé ailleurs (ex. GitHub Pages + serveur sur Render).
export const SERVER = ((import.meta.env && import.meta.env.VITE_SERVER_URL) || '').replace(/\/$/, '');
// Site statique sans serveur (GitHub Pages sans VITE_SERVER_URL) : le multijoueur est indisponible, le solo fonctionne.
export const STATIC_ONLY = !SERVER && typeof location !== 'undefined' && /\.github\.io$/i.test(location.hostname);
