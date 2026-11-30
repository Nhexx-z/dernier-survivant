import { hydrateIcons, getJSON, esc, rankBadge, flag, icon, STATIC_ONLY } from './common.js';
import { RANKS } from '../../../shared/rating.js';

hydrateIcons();
document.getElementById('ranks').innerHTML = RANKS.map((r, i) => `<span class="rank" style="background:${r.color}">${icon('shield')} ${r.name}${i ? ' · ' + r.min : ''}</span>`).join('');
getJSON('/api/leaderboard').then(d => {
  document.getElementById('kpis').innerHTML =
    `<span class="kpi">${icon('users')} <b>${d.stats.users}</b> comptes</span><span class="kpi">${icon('swords')} <b>${d.stats.matches}</b> parties classées</span><span class="kpi">${icon('wifi')} <b>${d.online}</b> en ligne</span>`;
  const el = document.getElementById('lb');
  if (!d.players.length) { el.innerHTML = '<div class="empty">Personne n\'est encore classé. Lance une partie classée pour apparaître ici !</div>'; return; }
  el.innerHTML = `<table class="lbtable"><thead><tr><th>#</th><th>Joueur</th><th>Rang</th><th>MMR</th><th class="hide-m">Victoires</th><th class="hide-m">Parties</th><th class="hide-m">Taux</th><th class="hide-m">Zombies</th></tr></thead><tbody>
    ${d.players.map((p, i) => `<tr class="${i < 3 ? 'top' + (i + 1) : ''}"><td>${i + 1}</td><td><span class="pname-c">${flag(p.flag || 'fr')} ${esc(p.name)}</span></td><td>${rankBadge(p.mmr)}</td><td>${Math.round(p.mmr)}</td>
      <td class="hide-m">${p.wins}</td><td class="hide-m">${p.matches}</td><td class="hide-m">${Math.round(p.wins / Math.max(1, p.matches) * 100)} %</td><td class="hide-m">${p.kills}</td></tr>`).join('')}</tbody></table>`;
}).catch(() => { document.getElementById('lb').innerHTML = STATIC_ONLY ? '<div class="empty">Le classement sera disponible dès que le serveur multijoueur sera en ligne. En attendant, entraîne-toi en solo !</div>' : '<div class="empty">Le serveur est injoignable pour le moment. Réessaie dans quelques instants.</div>'; });
