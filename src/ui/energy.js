// The same indicator doubles as the touch target. Only update DOM on changes.
export function createEnergyMeter(button) {
  const fill = button.querySelector('#energy-fill');
  const label = button.querySelector('#energy-level');
  let lastStatus;
  return (shot) => {
    const hidden = !shot.showMeter;
    if (button.hidden !== hidden) button.hidden = hidden;
    if (hidden) {
      lastStatus = undefined;
      if (!button.disabled) button.disabled = true;
      return;
    }
    const { energy, ready } = shot;
    const pct = Math.floor(energy * 100);
    const touch = document.body.classList.contains('touch');
    let status = pct + '%';
    let title = 'Giring bola untuk mengisi energi Hiu Air';
    if (ready) {
      status = touch ? 'Ketuk' : 'Siap';
      title = touch ? 'Ketuk untuk menendang dengan Hiu Air' : 'Tendangan Hiu Air (Q)';
    } else if (pct === 100 && !shot.inRange) {
      const remaining = Math.ceil(shot.distanceToGoal - shot.radius);
      status = remaining > 0 ? remaining + ' m lagi' : 'Di luar';
      title = 'Dekati gawang lawan hingga jarak ' + shot.radius + ' m';
    } else if (pct === 100 && !shot.canReachBall) {
      status = 'Dekati bola';
      title = 'Dekati bola untuk menendang';
    } else if (pct === 100) {
      title = 'Energi Hiu Air penuh';
    }
    if (status === lastStatus) return;
    lastStatus = status;
    fill.style.transform = 'scaleX(' + energy + ')';
    button.style.setProperty('--energy', pct + '%');
    button.disabled = !ready;
    label.textContent = status;
    button.title = title;
    button.setAttribute('aria-label', ready ? title : 'Hiu Air, ' + status + '. ' + title);
  };
}
