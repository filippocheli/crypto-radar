// ---------- Navigation to the tabs added after the first four tokens ----------
(function () {
  // Navigation to the new tabs: show the chosen view and hide the others (only hidden and classes change).
  const MINE = ['xrp', 'link', 'xlm', 'aave', 'avax', 'hype', 'near', 'sui', 'dot', 'ada', 'algo'];
  document.addEventListener('click', (e) => {
    const b = e.target.closest && e.target.closest('[data-go]');
    if (!b) return;
    const go = b.dataset.go, mine = MINE.includes(go);
    if (mine) document.querySelectorAll('.cr-view').forEach((v) => { v.hidden = v.id !== go; });
    else MINE.forEach((id) => { const v = document.getElementById(id); if (v) v.hidden = true; });
    if (mine) {
      document.querySelectorAll('.cl-tab[data-go]').forEach((t) => { const on = t.dataset.go === go; t.classList.toggle('is-on', on); t.setAttribute('aria-selected', on ? 'true' : 'false'); });
      const top = document.getElementById('barra'); if (top && top.scrollIntoView) top.scrollIntoView({ block: 'start' });
    }
  });
})();
