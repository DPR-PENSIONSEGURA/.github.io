'use strict';

document.addEventListener('DOMContentLoaded', () => {
  const panel = document.getElementById('botsWhatsApp');
  if (!panel) return;
  const cards = [...panel.querySelectorAll('.nv-bot-card')];
  const details = panel.querySelector('details');
  const position = panel.querySelector('[data-bot-position]');
  const play = panel.querySelector('[data-bot-play]');
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  let current = 0;
  let paused = motion.matches;
  let timer;

  function schedule() {
    clearTimeout(timer);
    if (paused || document.hidden || details.open || panel.matches(':hover, :focus-within')) return;
    timer = setTimeout(() => show(current + 1), 7000);
  }
  function show(index) {
    current = (index + cards.length) % cards.length;
    cards.forEach((card, i) => { card.hidden = i !== current; });
    details.hidden = !cards[current].hasAttribute('data-billing-bot');
    if (details.hidden) details.open = false;
    position.textContent = (current + 1) + ' de ' + cards.length;
    play.textContent = paused ? '▶' : 'Ⅱ';
    play.setAttribute('aria-label', paused ? 'Reanudar rotación' : 'Pausar rotación');
    schedule();
  }
  for (const button of panel.querySelectorAll('[data-step]')) {
    button.addEventListener('click', () => show(current + Number(button.dataset.step)));
  }
  play.addEventListener('click', () => { paused = !paused; show(current); });
  motion.addEventListener('change', () => { paused = motion.matches; show(current); });
  document.addEventListener('visibilitychange', schedule);
  details.addEventListener('toggle', schedule);
  panel.addEventListener('mouseenter', () => clearTimeout(timer));
  panel.addEventListener('mouseleave', schedule);
  panel.addEventListener('focusin', () => clearTimeout(timer));
  panel.addEventListener('focusout', () => queueMicrotask(schedule));
  show(0);
});
