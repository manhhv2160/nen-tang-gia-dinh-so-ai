import { ApiClient } from '../services/ApiClient.js';
import { AuthService } from '../services/AuthService.js';

const api = new ApiClient();
const authService = new AuthService();

function setStat(id, value) {
  const el = document.getElementById(id);
  if (el) el.textContent = value ?? 0;
}

async function loadDashboard() {
  try {
    const userStats = await authService.getUserStats();
    setStat('stat-users', userStats?.total_users ?? 0);
  } catch {
    setStat('stat-users', '—');
  }

  const [membersRes, postsRes, eventsRes, heritageRes] = await Promise.allSettled([
    api.get('/members'),
    api.get('/community/posts'),
    api.get('/events'),
    api.get('/heritage')
  ]);

  if (membersRes.status === 'fulfilled' && Array.isArray(membersRes.value)) {
    const members = membersRes.value;
    setStat('stat-members', members.length);
    const maxGen = members.reduce((max, m) => Math.max(max, Number(m.generation || 1)), 0);
    setStat('stat-generations', maxGen);

    const total = members.length || 1;
    const male = members.filter((m) => m.gender === 'MALE').length;
    const female = members.filter((m) => m.gender === 'FEMALE').length;
    const other = members.length - male - female;

    const pMale = Math.round((male / total) * 100);
    const pFemale = Math.round((female / total) * 100);
    const pOther = members.length ? Math.max(0, 100 - pMale - pFemale) : 0;

    setStat('gender-male-pct', `${pMale}%`);
    setStat('gender-female-pct', `${pFemale}%`);
    setStat('gender-other-pct', `${pOther}%`);
    const barM = document.getElementById('bar-male');
    const barF = document.getElementById('bar-female');
    const barO = document.getElementById('bar-other');
    if (barM) barM.style.width = `${pMale}%`;
    if (barF) barF.style.width = `${pFemale}%`;
    if (barO) barO.style.width = `${pOther}%`;
  }

  if (postsRes.status === 'fulfilled' && Array.isArray(postsRes.value)) {
    setStat('stat-posts', postsRes.value.length);
  }

  if (eventsRes.status === 'fulfilled' && Array.isArray(eventsRes.value)) {
    setStat('stat-events', eventsRes.value.length);
    const listEl = document.getElementById('upcoming-events-list');
    if (listEl && eventsRes.value.length) {
      listEl.replaceChildren();
      for (const ev of eventsRes.value.slice(0, 4)) {
        const li = document.createElement('li');
        const dateStr = ev.event_date ? new Date(ev.event_date).toLocaleDateString('vi-VN') : '';
        li.innerHTML = `${ev.title || ev.event_name || 'Sự kiện'} <span class="muted">· ${dateStr}</span>`;
        listEl.append(li);
      }
    }
  }

  if (heritageRes.status === 'fulfilled' && Array.isArray(heritageRes.value)) {
    setStat('stat-heritage', heritageRes.value.length);
  }
}

loadDashboard();