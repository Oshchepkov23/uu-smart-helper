/* Виконується на document_start: вмикає темну тему до першої відмальовки (без «білого спалаху»). */
(() => {
  const root = document.documentElement;
  try {
    if (localStorage.getItem('uu_dark_hint') !== '0') root.classList.add('uu-dark-mode');
  } catch (_) { /* localStorage може бути заблоковано */ }

  browser.storage.local.get(['darkMode', 'cleanMode']).then(({ darkMode, cleanMode }) => {
    root.classList.toggle('uu-dark-mode', darkMode !== false);
    root.classList.toggle('uu-clean-mode', cleanMode !== false);
    try { localStorage.setItem('uu_dark_hint', darkMode !== false ? '1' : '0'); } catch (_) {}
  });
})();
