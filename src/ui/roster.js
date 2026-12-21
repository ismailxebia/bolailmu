import { positions, teams } from '../game/squads.js';

export const roster = {
  player: { name: 'Player', no: '10', skill: 'Sharky Shot', portrait: new URL('../assets/hiu-air.jpg', import.meta.url).href },
  opponent: { name: 'Merah', no: '04', skill: 'Fire Tornado', portrait: new URL('../assets/tornado.jpg', import.meta.url).href },
  ujang: { name: 'Ujang', no: '07', skill: 'Anaconda', portrait: new URL('../assets/ujang.jpg', import.meta.url).href },
};

export function rivalOf(id) {
  return id === 'opponent' ? 'player' : 'opponent';
}

export function choosePlayer(selected = 'player', lastTeam = 'yellow') {
  let team = lastTeam || 'yellow';
  let full = lastTeam !== null;
  const keys = Object.keys(roster);
  const screen = document.createElement('dialog');
  screen.className = 'roster';
  screen.setAttribute('aria-labelledby', 'pick-title');
  screen.innerHTML = `
    <div class="pick-content">
      <header><div class="pick-brand"><svg viewBox="0 0 48 40" fill="none" stroke="currentColor" stroke-width="3">
        <path d="M0 12h12M3 20h5m-2 8h6"/><circle cx="28" cy="20" r="17"/>
        <path d="m28 13 7 5-3 8h-8l-3-8Z" fill="currentColor"/><path d="M28 13V3m7 15 9-3m-12 11 6 8m-14-8-6 8m3-16-9-3"/>
      </svg>BOLA<span>ILMU</span></div>
      <nav aria-label="Mode tim">
      <button type="button" class="change-format"></button>
      <button type="button" class="practice" aria-label="Latihan operan dua lawan satu">
        <svg viewBox="0 0 32 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.5">
          <circle cx="5" cy="18" r="3.5"/><circle cx="27" cy="6" r="3.5"/>
          <path d="m11 15 9-5m-7-2 8 1-2 7"/>
        </svg>Latihan operan
      </button>
      <button type="button" class="pairs" aria-label="Main 2 vs 2 dengan kiper">
        <svg viewBox="0 0 32 24" aria-hidden="true" fill="currentColor">
          <circle cx="11" cy="6" r="5"/><circle cx="23" cy="7" r="4"/>
          <path d="M1 23v-2a10 8 0 0 1 20 0v2ZM23 23v-2a12 10 0 0 0-4-8q12-1 12 8v2Z"/>
        </svg>Main 2 vs 2
      </button></nav></header>
      <h1 id="pick-title">Pilih <em>Karakter</em></h1>
      <div class="team-pick" role="group" aria-label="Tim 5 vs 5">
        ${Object.entries(teams).map(([id, kit]) => `<button type="button" data-team="${id}">
          <span class="player-art"><img src="${roster[kit.captain].portrait}" alt="" draggable="false"></span>
          <span class="pick-check" aria-hidden="true">✓</span>
          <span class="pick-copy"><strong>Tim ${kit.name}</strong><span>${roster[kit.captain].name} · ${roster[kit.captain].skill}</span></span>
        </button>`).join('')}
        <div class="formation" aria-live="polite"></div>
      </div>
      <div class="lineup" role="group" aria-label="Karakter">${keys.map(id => {
        const p = roster[id];
        return `<button type="button" data-actor="${id}">
          <span class="player-art"><img src="${p.portrait}" alt="" draggable="false"></span>
          <span class="pick-number">${p.no}</span>
          <span class="pick-check" aria-hidden="true">✓</span>
          <span class="pick-copy"><strong>${p.name}</strong><span>${p.skill}</span></span>
        </button>`;
      }).join('')}</div>
      <footer><div class="pair" aria-live="polite"></div>
      <button type="button" class="kickoff">Mulai 1 vs 1 <svg viewBox="0 0 30 20"><path d="M2 1h6l8 9-8 9H2l8-9ZM14 1h6l8 9-8 9h-6l8-9Z"/></svg></button></footer>
    </div>`;
  document.body.append(screen);
  const buttons = screen.querySelectorAll('[data-actor]');
  const start = screen.querySelector('.kickoff');
  const practice = screen.querySelector('.practice');
  const pairs = screen.querySelector('.pairs');
  const change = screen.querySelector('.change-format');
  const teamsUI = screen.querySelector('.team-pick');
  const teamButtons = screen.querySelectorAll('[data-team]');
  const lineup = screen.querySelector('.lineup');
  function selectTeam(id) {
    team = id;
    for (const b of teamButtons) b.setAttribute('aria-pressed', String(b.dataset.team === team));
    screen.querySelector('.formation').innerHTML = positions.map(({code, name}, i) =>
      `<span><b>${teams[team].numbers[i]}</b><strong>${code}</strong><small>${name}</small></span>`).join('');
    screen.querySelector('.pair').innerHTML = `<span><small>Kamu</small>${teams[id].name}</span>
      <i>VS</i><span><small>CPU</small>${teams[id === 'red' ? 'yellow' : 'red'].name}</span>`;
  }
  function format() {
    screen.classList.toggle('full', full);
    teamsUI.hidden = !full;
    lineup.hidden = full;
    change.textContent = full ? 'Duel 1 vs 1' : 'Tim 5 vs 5';
    screen.querySelector('h1').innerHTML = full ? 'Pilih <em>Tim</em>' : 'Pilih <em>Karakter</em>';
    start.firstChild.nodeValue = full ? 'Mulai 5 vs 5 ' : 'Mulai 1 vs 1 ';
    if (full) selectTeam(team);
    else select(selected);
  }
  change.onclick = () => { full = !full; format(); };
  for (const b of teamButtons) b.onclick = () => selectTeam(b.dataset.team);
  function select(id) {
    selected = id;
    for (const b of buttons) b.setAttribute('aria-pressed', String(b.dataset.actor === id));
    screen.querySelector('.pair').innerHTML = `<span><small>Kamu</small>${roster[id].name}</span>
      <i>VS</i><span><small>CPU</small>${roster[rivalOf(id)].name}</span>`;
  }
  for (const button of buttons) button.onclick = () => select(button.dataset.actor);
  screen.addEventListener('cancel', e => e.preventDefault());
  screen.onkeydown = e => {
    const dir = ({ ArrowRight: 1, ArrowLeft: -1, ArrowDown: 1, ArrowUp: -1 })[e.key];
    if (dir) {
      e.preventDefault();
      if (full) {
        const ids = Object.keys(teams);
        selectTeam(ids[(ids.indexOf(team) + dir + ids.length) % ids.length]);
        screen.querySelector('[data-team=' + team + ']').focus();
        return;
      }
      const index = (keys.indexOf(selected) + dir + keys.length) % keys.length;
      select(keys[index]);
      buttons[index].focus();
    } else if (e.key === 'Enter' && document.activeElement !== start && !document.activeElement.closest('.roster nav')) {
      e.preventDefault();
      if (document.activeElement.dataset.team) selectTeam(document.activeElement.dataset.team);
      if (document.activeElement.dataset.actor) select(document.activeElement.dataset.actor);
      start.click();
    }
  };
  format();
  screen.showModal();
  start.focus({ preventScroll: true });
  return new Promise(resolve => {
    const play = (mode) => {
      screen.close();
      screen.remove();
      resolve(mode);
    };
    start.onclick = () => play(full ? team : selected);
    practice.onclick = () => play('passing');
    pairs.onclick = () => play('pairs');
  });
}
