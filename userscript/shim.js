/* ---- Заміна API розширення для userscript (Safari/iPad через Userscripts, також Tampermonkey) ---- */
(() => {
  const DEFAULTS = { darkMode: true, cleanMode: true, keepAlive: true, autoRefresh: true, pinnedCourses: [] };
  const listeners = [];
  const gm = typeof GM !== 'undefined' ? GM : null;
  // Закладка підвантажує скрипт з jsDelivr; Userscripts/Tampermonkey вставляють його інакше
  const auto = window.__uuAutoNext && window.__uuAutoNext.to ? window.__uuAutoNext : null; // нову версію ввімкнуло автооновлення
  const viaBookmark = auto ? !!auto.bookmark : /jsdelivr\.net/.test((document.currentScript && document.currentScript.src) || '');
  const VERSION = (gm && gm.info && gm.info.script && gm.info.script.version) || '__UU_VERSION__';

  async function getOne(key) {
    if (gm && gm.getValue) {
      const raw = await gm.getValue(key, undefined);
      if (raw === undefined || raw === null) return undefined;
      try { return JSON.parse(raw); } catch (_) { return raw; }
    }
    const raw = localStorage.getItem('uuh_' + key);
    return raw === null ? undefined : JSON.parse(raw);
  }
  async function setOne(key, value) {
    if (gm && gm.setValue) return gm.setValue(key, JSON.stringify(value));
    localStorage.setItem('uuh_' + key, JSON.stringify(value));
  }
  async function removeOne(key) {
    if (gm && gm.deleteValue) return gm.deleteValue(key);
    localStorage.removeItem('uuh_' + key);
  }

  const local = {
    async get(keys) {
      const list = keys == null ? Object.keys(DEFAULTS) : [].concat(keys);
      const out = {};
      for (const k of list) {
        const v = await getOne(k);
        out[k] = v === undefined ? DEFAULTS[k] : v;
      }
      return out;
    },
    async set(obj) {
      const changes = {};
      for (const [k, v] of Object.entries(obj)) {
        changes[k] = { oldValue: await getOne(k), newValue: v };
        await setOne(k, v);
      }
      listeners.forEach((fn) => { try { fn(changes, 'local'); } catch (_) {} });
    },
    async remove(keys) {
      for (const k of [].concat(keys)) await removeOne(k);
    }
  };

  /* ---------- Автовхід (те, що в розширенні робить фоновий скрипт) ---------- */
  const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
  const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  async function cryptoKey() {
    let jwk = await getOne('uuKey');
    if (!jwk) {
      const k = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
      jwk = await crypto.subtle.exportKey('jwk', k);
      await setOne('uuKey', jwk);
    }
    return crypto.subtle.importKey('jwk', jwk, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
  }
  async function enc(text) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await cryptoKey(), new TextEncoder().encode(text));
    return { p: b64(ct), iv: b64(iv) };
  }
  async function dec(o) {
    try {
      const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(o.iv) }, await cryptoKey(), unb64(o.p));
      return new TextDecoder().decode(pt);
    } catch (_) { return null; }
  }
  async function loadCreds() {
    const a = await getOne('autoLogin');
    if (!a) return null;
    const password = await dec(a);
    return password === null ? null : { username: a.u, password };
  }
  async function saveCreds(username, password) {
    await setOne('autoLogin', { u: username, ...(await enc(password)) });
    await setOne('autoLoginInvalid', false);
    await setOne('autoLoginPaused', false);
  }
  const allowed = async () => !(await getOne('autoLoginInvalid')) && !(await getOne('autoLoginPaused'));

  // «Очікуючий» вхід переживає перехід сторінки — зберігаємо зашифровано на 3 хв
  async function setPending(username, password) { await setOne('pendingLogin', { u: username, at: Date.now(), ...(await enc(password)) }); }
  async function takePending() {
    const p = await getOne('pendingLogin');
    if (!p || Date.now() - p.at > 180000) { await removeOne('pendingLogin'); return null; }
    return { username: p.u, password: await dec(p) };
  }

  async function handle(msg) {
    // Режим закладки (без GM-сховища): пароль не зберігаємо в сховищі сторінки — це робить Safari (Связка ключей)
    if (!gm && msg && /^uu:creds-(pending|take-pending|save-pending|get)$/.test(msg.type)) return null;
    if (!gm && msg && msg.type === 'uu:creds-status') return { username: null, invalid: false, paused: false, bookmarklet: true };
    switch (msg && msg.type) {
      case 'uu:creds-pending': await setPending(msg.username, msg.password); await setOne('autoLoginPaused', false); return { ok: true };
      case 'uu:creds-take-pending': {
        const p = await takePending();
        if (!p) return null;
        const saved = await loadCreds();
        if (saved && saved.username === p.username && saved.password === p.password) { await removeOne('pendingLogin'); await setOne('autoLoginInvalid', false); return null; }
        return { username: p.username };
      }
      case 'uu:creds-save-pending': {
        const p = await takePending();
        if (!p || !p.password) return { ok: false };
        await saveCreds(p.username, p.password); await removeOne('pendingLogin'); return { ok: true };
      }
      case 'uu:creds-drop-pending': await removeOne('pendingLogin'); return { ok: true };
      case 'uu:creds-get': return (await allowed()) ? loadCreds() : null;
      case 'uu:creds-invalid': await setOne('autoLoginInvalid', true); return { ok: true };
      case 'uu:logout': await setOne('autoLoginPaused', true); return { ok: true };
      case 'uu:creds-status': {
        const a = await getOne('autoLogin');
        return { username: a ? a.u : null, invalid: !!(await getOne('autoLoginInvalid')), paused: !!(await getOne('autoLoginPaused')) };
      }
      case 'uu:update-status': {
        const U = globalThis.UUUpdate;
        const current = VERSION;
        if (!U) return { current, available: false };
        const st = await U.check({ get: getOne, set: setOne }, current, { force: !!msg.force, withSha: !gm });
        return { ...st, mode: viaBookmark ? 'bookmarklet' : 'userscript', userscriptUrl: U.userscriptUrl, readmeUrl: U.readmeUrl };
      }
      case 'uu:update-start': return { ok: false };
      case 'uu:creds-clear': for (const k of ['autoLogin', 'autoLoginInvalid', 'autoLoginPaused', 'pendingLogin']) await removeOne(k); return { ok: true };
      default: return undefined;
    }
  }

  globalThis.browser = {
    storage: { local, onChanged: { addListener: (fn) => listeners.push(fn) } },
    runtime: {
      id: 'uu-userscript',
      sendMessage: (msg) => handle(msg),
      onMessage: { addListener() {} },
      getManifest: () => ({ version: VERSION, uuMode: viaBookmark ? 'bookmarklet' : 'userscript' })
    }
  };
  globalThis.UU_CONST = Object.freeze({ ORIGIN: 'https://vo.uu.edu.ua', DEFAULTS });
  globalThis.UUH_SAVE_CREDS = saveCreds;
})();
