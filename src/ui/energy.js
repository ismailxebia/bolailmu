// The same indicator doubles as the touch target. Only update DOM on changes.
export function createEnergyMeter(button, hero = 'player', skill = 'Hiu Air') {
  const name = button.querySelector('#energy-name');
  if (name) name.textContent = skill;
  const svg = button.querySelector('svg');
  if (svg) {
    const original = svg.dataset.original ??= svg.innerHTML;
    svg.innerHTML = hero === 'player' ? original : hero === 'ujang'
      ? '<circle cx="20" cy="20" r="20" fill="#065537"/><path fill="none" stroke="#c1fe55" stroke-width="5" stroke-linecap="round" d="M10 32Q32 29 18 23T18 12L25 12"/><path fill="#ffe257" d="M17 11L26 5L34 12L27 17Z"/><path d="M25 10L30 11L26 13Z"/>'
      : '<circle cx="20" cy="20" r="20" fill="#902126"/><path fill="#ff9236" d="M20 35Q3 31 10 12L15 18Q22 14 18 3Q29 8 27 20L32 15Q37 32 20 35"/><path fill="#ffe890" d="M20 34Q10 32 22 19Q21 24 25 26Q28 33 20 34"/>';
  }
  button.dataset.hero = hero;
  const fill = button.querySelector('#energy-fill');
  const label = button.querySelector('#energy-level');
  let lastStatus;
  return (shot, enabled = true, captain = true) => {
    const hidden = !shot.showMeter;
    if (button.hidden !== hidden) button.hidden = hidden;
    if (hidden) {
      lastStatus = undefined;
      if (!button.disabled) button.disabled = true;
      return;
    }
    const { energy } = shot;
    const ready = enabled && shot.ready;
    const pct = Math.floor(energy * 100);
    const touch = document.body.classList.contains('touch');
    let status = pct + '%';
    let title = 'Giring bola untuk mengisi energi ' + skill;
    if (!captain) {
      status = 'ST · ' + pct + '%';
      title = 'Oper ke kapten (ST) untuk memakai ' + skill;
    } else if (ready) {
      status = touch ? 'Ketuk' : 'Siap';
      title = touch ? 'Ketuk untuk menendang dengan ' + skill : skill + ' (Q)';
    } else if (pct === 100 && shot.cd > 0) {
      status = Math.ceil(shot.cd) + ' dtk';
      title = skill + ' masih dalam pemulihan';
    } else if (pct === 100 && hero === 'ujang' && !shot.inRange) {
      status = 'Ke tengah';
      title = 'Lewati garis tengah untuk memakai Anaconda';
    } else if (pct === 100 && hero === 'opponent' && !shot.inRange && shot.distanceToGoal <= shot.radius) {
      status = 'Mundur';
      title = 'Beri ruang untuk melompat';
    } else if (pct === 100 && !shot.inRange) {
      const remaining = Math.ceil(shot.distanceToGoal - shot.radius);
      status = remaining > 0 ? remaining + ' m lagi' : 'Di luar';
      title = 'Dekati gawang lawan hingga jarak ' + shot.radius + ' m';
    } else if (pct === 100 && !shot.canReachBall) {
      status = 'Dekati bola';
      title = 'Dekati bola untuk menendang';
    } else if (pct === 100) {
      title = 'Energi ' + skill + ' penuh';
    }
    if (status === lastStatus) return;
    lastStatus = status;
    fill.style.transform = 'scaleX(' + energy + ')';
    button.style.setProperty('--energy', pct + '%');
    button.disabled = !ready;
    label.textContent = status;
    button.title = title;
    button.setAttribute('aria-label', ready ? title : skill + ', ' + status + '. ' + title);
  };
}
