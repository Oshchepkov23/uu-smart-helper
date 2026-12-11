/*
 * Перевірка оновлень: порівнює свою версію з версією в репозиторії GitHub.
 * Нова версія = вищий номер "version" у src/manifest.json на гілці main.
 * Опис змін береться з повідомлення коміту, яким змінено версію.
 * Використовується фоновим скриптом розширення і userscript-версією (iPad).
 */
(() => {
  const REPO = 'Oshchepkov23/uu-smart-helper';
  const RAW = `https://raw.githubusercontent.com/${REPO}/main/`;
  const EVERY_MS = 3 * 60 * 60 * 1000; // не частіше ніж раз на 3 години
  const KEY = 'uuUpdate';

  const parse = (v) => String(v || '0').split(/[.\-+]/).map((x) => parseInt(x, 10) || 0);
  function cmpVer(a, b) {
    const x = parse(a), y = parse(b);
    for (let i = 0; i < Math.max(x.length, y.length); i++) {
      const d = (x[i] || 0) - (y[i] || 0);
      if (d) return d > 0 ? 1 : -1;
    }
    return 0;
  }

  async function latestNotes(version) {
    try {
      const r = await fetch(`https://api.github.com/repos/${REPO}/commits?path=src/manifest.json&per_page=1`, { cache: 'no-store' });
      if (!r.ok) return '';
      const [c] = await r.json();
      const first = String(c?.commit?.message || '').split('\n')[0].replace(/\s*\[skip ci\]/gi, '');
      return first.replace(new RegExp(`^v?${version.replace(/\./g, '\\.')}\\s*[:—-]\\s*`), '').slice(0, 300);
    } catch (_) {
      return '';
    }
  }

  /* store: { get(key) -> Promise<value>, set(key, value) -> Promise } */
  async function check(store, current, { force = false } = {}) {
    const cached = await store.get(KEY);
    if (!force && cached && Date.now() - cached.checkedAt < EVERY_MS) {
      return { ...cached, current, available: cmpVer(cached.latest, current) > 0 };
    }
    try {
      const r = await fetch(`${RAW}src/manifest.json?t=${Date.now()}`, { cache: 'no-store' });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const latest = String((await r.json()).version || '');
      if (!latest) throw new Error('no version');
      let notes = cached && cached.latest === latest ? cached.notes : '';
      if (!notes && cmpVer(latest, current) > 0) notes = await latestNotes(latest);
      const info = { latest, notes, checkedAt: Date.now() };
      await store.set(KEY, info);
      return { ...info, current, available: cmpVer(latest, current) > 0 };
    } catch (e) {
      // Немає інтернету / GitHub недоступний — відповідаємо тим, що знали раніше
      if (cached) return { ...cached, current, available: cmpVer(cached.latest, current) > 0 };
      return { current, latest: null, available: false, error: String(e && e.message || e) };
    }
  }

  globalThis.UUUpdate = Object.freeze({
    REPO,
    cmpVer,
    check,
    zipUrl: `https://github.com/${REPO}/raw/main/download/uu-smart-helper-chromium.zip`,
    batUrl: `https://github.com/${REPO}/raw/main/download/UU-Smart-Helper-Install.bat`,
    userscriptUrl: `${RAW}uu-smart-helper.user.js`,
    readmeUrl: `https://github.com/${REPO}#readme`
  });
})();
