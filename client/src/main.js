// Point d'entrée du jeu (play.html)
import '@fontsource/lilita-one/400.css';
import '@fontsource/inter/400.css';
import '@fontsource/inter/600.css';
import '@fontsource/inter/700.css';
import '@fontsource/inter/800.css';
import './ui/styles.css';
import { App } from './game/app.js';

const app = new App();
window.__app = app; // accès pour les tests automatisés
app.boot();
