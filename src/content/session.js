/* Модуль 1 (доповнення). Keep-Alive зсередини відкритої вкладки порталу.
 * Запит іде з того ж сайту, тож Moodle гарантовано отримує cookie MoodleSession —
 * це надійніше за фоновий запит, який деякі браузери шлють без cookie. */
(() => {
  const UUH = window.UUH;
  const PERIOD_MS = 8 * 60 * 1000;
  const CHECK_MS = 60 * 1000;
  const STAMP = 'uu_last_session_touch';

  const findSesskey = () =>
    document.querySelector('input[name="sesskey"]')?.value ||
    document.querySelector('a[href*="sesskey="]')?.href.match(/sesskey=([A-Za-z0-9]+)/)?.[1] ||
    null;

  const isLoggedIn = () =>
    !!document.querySelector('a[href*="/login/logout.php"], .usermenu .userbutton, #usermenu, [data-userid]') && !!findSesskey();

  async function touch() {
    const sesskey = findSesskey();
    let ok = false;
    if (sesskey) {
      try {
        const res = await fetch(`/lib/ajax/service.php?sesskey=${encodeURIComponent(sesskey)}&info=core_session_touch`, {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify([{ index: 0, methodname: 'core_session_touch', args: {} }])
        });
        const [result] = await res.json();
        ok = !!result && !result.error;
      } catch (_) { /* старий Moodle без цього методу або мережа */ }
    }
    if (!ok) {
      // Будь-яка сторінка з require_login() теж продовжує сесію
      try { await fetch('/my/', { method: 'GET', credentials: 'same-origin', cache: 'no-store' }); } catch (_) {}
    }
  }

  UUH.initSessionKeeper = () => {
    if (!isLoggedIn()) return;
    const tick = async () => {
      const { keepAlive } = await browser.storage.local.get('keepAlive');
      if (keepAlive === false) return;
      // кілька відкритих вкладок — пінгує лише одна
      let last = 0;
      try { last = Number(localStorage.getItem(STAMP)) || 0; } catch (_) {}
      if (Date.now() - last < PERIOD_MS - 30 * 1000) return;
      try { localStorage.setItem(STAMP, String(Date.now())); } catch (_) {}
      await touch();
    };
    setTimeout(tick, 5000); // перший пінг невдовзі після відкриття сторінки
    setInterval(tick, CHECK_MS);
  };

  UUH.isLoggedIn = isLoggedIn;
  UUH._session = { findSesskey };
})();
