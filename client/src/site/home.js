import { hydrateIcons, getJSON, esc, rankBadge, flag, STATIC_ONLY } from './common.js';

hydrateIcons();
const srv = document.getElementById('srv');
getJSON('/api/leaderboard').then(d => {
  srv.className = 'status ok';
  srv.lastChild.textContent = `Serveur en ligne · ${d.online} joueur${d.online > 1 ? 's' : ''} connecté${d.online > 1 ? 's' : ''}`;
  const top = d.players.slice(0, 5);
  document.getElementById('lbmini').innerHTML = top.length
    ? `<table class="lbmini">${top.map((p, i) => `<tr><td>${i + 1}</td><td><span class="pname-c">${flag(p.flag || 'fr')} ${esc(p.name)}</span></td><td>${rankBadge(p.mmr)}</td><td>${Math.round(p.mmr)} pts</td><td>${p.wins} victoire${p.wins > 1 ? 's' : ''}</td></tr>`).join('')}</table>`
    : '<div class="empty">Personne n\'est encore classé. Sois le premier !</div>';
}).catch(() => {
  srv.className = 'status bad';
  srv.lastChild.textContent = STATIC_ONLY ? 'Solo et coop locale disponibles · multijoueur en ligne bientôt' : 'Serveur multijoueur injoignable · le solo fonctionne';
  document.getElementById('lbmini').innerHTML = STATIC_ONLY ? '<div class="empty">Le classement apparaîtra dès que le serveur multijoueur sera en ligne.</div>' : '<div class="empty">Classement indisponible pour le moment.</div>';
});
