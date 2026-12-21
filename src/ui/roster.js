export const roster = {
  player: { name: 'Player', no: '10', skill: 'Sharky Shot', portrait: new URL('../assets/hiu-air.jpg', import.meta.url).href },
  opponent: { name: 'Merah', no: '04', skill: 'Fire Tornado', portrait: new URL('../assets/tornado.jpg', import.meta.url).href },
  ujang: { name: 'Ujang', no: '07', skill: 'Anaconda', portrait: new URL('../assets/ujang.jpg', import.meta.url).href },
};

export function rivalOf(id) {
  return id === 'opponent' ? 'player' : 'opponent';
}

export function choosePlayer(selected = 'player') {
  const keys = Object.keys(roster);
  const screen = document.createElement('dialog');
  screen.className = 'roster';
  screen.setAttribute('aria-labelledby', 'pick-title');
  screen.innerHTML = `
    <div class="pick-content">
      <header><div class="pick-brand"><svg viewBox="0 0 48 40" fill="none" stroke="currentColor" stroke-width="3">
        <path d="M0 12h12M3 20h5m-2 8h6"/><circle cx="28" cy="20" r="17"/>
        <path d="m28 13 7 5-3 8h-8l-3-8Z" fill="currentColor"/><path d="M28 13V3m7 15 9-3m-12 11 6 8m-14-8-6 8m3-16-9-3"/>
      </svg>BOLA<span>ILMU</span></div><b>1 VS 1</b></header>
      <h1 id="pick-title">Pilih <em>Karakter</em></h1>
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
      <button type="button" class="kickoff">Mulai main <svg viewBox="0 0 30 20"><path d="M2 1h6l8 9-8 9H2l8-9ZM14 1h6l8 9-8 9h-6l8-9Z"/></svg></button></footer>
    </div>`;
  document.body.append(screen);
  const buttons = screen.querySelectorAll('[data-actor]');
  const start = screen.querySelector('.kickoff');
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
      const index = (keys.indexOf(selected) + dir + keys.length) % keys.length;
      select(keys[index]);
      buttons[index].focus();
    } else if (e.key === 'Enter' && document.activeElement !== start) {
      e.preventDefault();
      if (document.activeElement.dataset.actor) select(document.activeElement.dataset.actor);
      start.click();
    }
  };
  select(selected);
  screen.showModal();
  start.focus({ preventScroll: true });
  return new Promise(resolve => {
    start.onclick = () => {
      screen.close();
      screen.remove();
      resolve(selected);
    };
  });
}
