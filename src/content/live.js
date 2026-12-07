/* Автооновлення: сторінки перегляду порталу самі підтягують зміни (оцінки, статус ДЗ, нові завдання).
 * Працює лише там, де нічого не вводять: тести, редагування і форми ніколи не перезавантажуються. */
(() => {
  const UUH = window.UUH;
  const CHECK_MS = 60 * 1000;
  const AWAY_MS = 3 * 60 * 1000;
  const SCROLL_KEY = 'uu_live_scroll';

  // Сторінки, які безпечно оновлювати
  const SAFE = [
    /^\/$/, /^\/index\.php$/, /^\/my(\/index\.php)?$/, /^\/my\/courses\.php$/,
    /^\/course\/view\.php$/, /^\/mod\/assign\/view\.php$/, /^\/mod\/quiz\/view\.php$/,
    /^\/grade\/report\/[a-z]+\/index\.php$/, /^\/calendar\/view\.php$/,
    /^\/mod\/forum\/view\.php$/, /^\/mod\/forum\/discuss\.php$/, /^\/mod\/resource\/view\.php$/
  ];
  // Дії, на яких щось редагують
  const UNSAFE_ACTIONS = /^(editsubmission|submit|grading|grader|edit|editsettings|savesubmission|removesubmission)$/;

  const DURATION = /\d+\s*(днів|дні|день|дн\.?|год(ин[аи]?)?\.?|хв(илин[аи]?)?\.?|сек(унд[аи]?)?\.?|days?|hours?|mins?|minutes?|secs?|seconds?)/gi;

  function isSafePage() {
    const path = UUH.path();
    if (!SAFE.some((re) => re.test(path))) return false;
    const action = new URLSearchParams(location.search).get('action');
    return !(action && UNSAFE_ACTIONS.test(action));
  }

  /* «Відбиток» змісту сторінки: текст центральної області без часу «залишилось…» і службових даних */
  function fingerprint(html) {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    if (doc.querySelector('form#login input[name="password"]')) return null; // сесія закінчилась
    const main = doc.querySelector('#region-main') || doc.querySelector('[role="main"]');
    if (!main) return null;
    main.querySelectorAll('script, style, noscript, input[type="hidden"], .uu-tts, .uu-pinned-widget, .uu-cat-search').forEach((n) => n.remove());
    return main.textContent.replace(DURATION, '').replace(/\s+/g, ' ').trim();
  }

  async function fetchFingerprint() {
    const res = await fetch(location.href, { credentials: 'same-origin', cache: 'no-store' });
    if (!res.ok || res.url.includes('/login/')) return null;
    return fingerprint(await res.text());
  }

  /* Чи можна зараз перезавантажити, нічого не зіпсувавши */
  let dirty = false;
  function canReload() {
    if (dirty) return false;
    const a = document.activeElement;
    if (a && (a.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))) return false;
    if (document.querySelector('.modal.show, .moodle-dialogue-base:not(.moodle-dialogue-hidden) .moodle-dialogue, .filepicker:not([style*="none"])')) return false;
    if (window.speechSynthesis?.speaking) return false;
    if (window.getSelection && String(window.getSelection()).length > 0) return false;
    return true;
  }

  function reloadKeepingScroll() {
    try { sessionStorage.setItem(SCROLL_KEY, JSON.stringify({ path: location.href, y: window.scrollY, t: Date.now() })); } catch (_) {}
    location.reload();
  }

  function restoreScroll() {
    try {
      const s = JSON.parse(sessionStorage.getItem(SCROLL_KEY) || 'null');
      sessionStorage.removeItem(SCROLL_KEY);
      if (s && s.path === location.href && Date.now() - s.t < 30000) {
        window.scrollTo(0, s.y);
        setTimeout(() => window.scrollTo(0, s.y), 400);
        UUH.toast('Сторінку оновлено: на порталі є зміни', 'ok', 3500);
      }
    } catch (_) {}
  }

  UUH.initLive = async () => {
    restoreScroll();
    if (!isSafePage()) return;

    // Будь-яке введення на сторінці — і ми її більше не чіпаємо
    document.addEventListener('input', (e) => { if (e.isTrusted) dirty = true; }, true);
    document.addEventListener('change', (e) => { if (e.isTrusted && e.target.closest?.('form')) dirty = true; }, true);

    let baseline = null;
    let pendingChange = false;
    let hiddenAt = 0;

    const enabled = async () => (await browser.storage.local.get('autoRefresh')).autoRefresh !== false;

    const check = async () => {
      if (document.visibilityState !== 'visible' || !(await enabled())) return;
      try {
        const fp = await fetchFingerprint();
        if (fp === null) return;
        if (baseline === null) { baseline = fp; return; }
        if (fp !== baseline) pendingChange = true;
        if (pendingChange && canReload()) reloadKeepingScroll();
      } catch (_) { /* немає мережі — наступного разу */ }
    };

    setTimeout(check, 5000); // базовий знімок сторінки
    setInterval(check, CHECK_MS);

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') { hiddenAt = Date.now(); return; }
      if (hiddenAt && Date.now() - hiddenAt > AWAY_MS) check();
    });
  };

  UUH._live = { fingerprint, isSafePage };
})();
