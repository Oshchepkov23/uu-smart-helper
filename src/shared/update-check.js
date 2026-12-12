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

  /*
   * Опис випуску з повідомлення коміту, яким змінено версію:
   *   перший рядок        → заголовок («v1.7.0: …» без номера)
   *   рядки «- …» нижче   → список «Що нового»
   *   [важливо] у тексті  → важливе оновлення (нагадуємо наполегливіше, але не змушуємо)
   */
  function parseNotes(message, version) {
    const lines = String(message || '').split('\n');
    const clean = (t) => t.replace(/\s*\[(skip ci|важливо|important)\]/gi, '').trim();
    const title = clean(lines[0] || '').replace(new RegExp(`^v?${String(version).replace(/\./g, '\\.')}\\s*[:—-]\\s*`), '').slice(0, 200);
    const items = lines.slice(1).map((l) => l.trim()).filter((l) => /^[-•*]\s+/.test(l)).map((l) => clean(l.replace(/^[-•*]\s+/, ''))).filter(Boolean).slice(0, 8);
    return { title, items, critical: /\[(важливо|important)\]/i.test(message) };
  }

  async function latestNotes(version) {
    try {
      const r = await fetch(`https://api.github.com/repos/${REPO}/commits?path=src/manifest.json&per_page=1`, { cache: 'no-store' });
      if (!r.ok) return null;
      const [c] = await r.json();
      return parseNotes(c?.commit?.message, version);
    } catch (_) {
      return null;
    }
  }

  /* store: { get(key) -> Promise<value>, set(key, value) -> Promise } */
  // коміт, у якому лежить зібраний userscript нової версії (для автооновлення на iPad)
  async function latestSha() {
    try {
      const r = await fetch(`https://api.github.com/repos/${REPO}/commits?path=uu-smart-helper.user.js&per_page=1`, { cache: 'no-store' });
      if (!r.ok) return '';
      const [c] = await r.json();
      return /^[0-9a-f]{40}$/.test(c?.sha || '') ? c.sha : '';
    } catch (_) {
      return '';
    }
  }

  async function check(store, current, { force = false, withSha = false } = {}) {
    const cached = await store.get(KEY);
    if (!force && cached && Date.now() - cached.checkedAt < EVERY_MS) {
      return { ...cached, current, available: cmpVer(cached.latest, current) > 0 };
    }
    try {
      const r = await fetch(`${RAW}src/manifest.json?t=${Date.now()}`, { cache: 'no-store' });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const latest = String((await r.json()).version || '');
      if (!latest) throw new Error('no version');
      const same = cached && cached.latest === latest;
      let rel = same && cached.title !== undefined ? { title: cached.title, items: cached.items || [], critical: !!cached.critical } : null;
      if (!rel && cmpVer(latest, current) > 0) rel = await latestNotes(latest);
      rel = rel || { title: '', items: [], critical: false };
      // firstSeen — коли вперше побачили цю версію (для «оновлення чекає вже N днів»)
      const info = { latest, ...rel, notes: rel.title, firstSeen: same && cached.firstSeen ? cached.firstSeen : Date.now(), checkedAt: Date.now() };
      if (withSha && cmpVer(latest, current) > 0) info.sha = (same && cached.sha) || await latestSha();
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
    parseNotes,
    zipUrl: `https://github.com/${REPO}/raw/main/download/uu-smart-helper-chromium.zip`,
    batUrl: `https://github.com/${REPO}/raw/main/download/UU-Smart-Helper-Install.bat`,
    userscriptUrl: `${RAW}uu-smart-helper.user.js`,
    readmeUrl: `https://github.com/${REPO}#readme`
  });
})();
