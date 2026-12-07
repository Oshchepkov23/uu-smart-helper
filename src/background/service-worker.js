/* UU Smart Helper — фоновий скрипт (Chromium: service worker, Firefox: event page) */
const api = globalThis.browser?.runtime ? globalThis.browser : globalThis.chrome;

const ORIGIN = 'https://vo.uu.edu.ua';
const KEEP_ALIVE_ALARM = 'uu_keep_alive';
const KEEP_ALIVE_MINUTES = 8;
const DEFAULTS = { darkMode: true, cleanMode: true, keepAlive: true, autoRefresh: true, pinnedCourses: [] };

/* Встановлюємо лише відсутні ключі — оновлення розширення не стирає «Обране». */
async function ensureDefaults() {
  const current = await api.storage.local.get(Object.keys(DEFAULTS));
  const missing = {};
  for (const [key, value] of Object.entries(DEFAULTS)) {
    if (current[key] === undefined) missing[key] = value;
  }
  if (Object.keys(missing).length) await api.storage.local.set(missing);
  // Один раз вмикаємо темну тему і тим, хто встановив раніше (далі вибір у меню зберігається)
  const { darkDefaultV2 } = await api.storage.local.get('darkDefaultV2');
  if (!darkDefaultV2) await api.storage.local.set({ darkMode: true, darkDefaultV2: true });
}

async function ensureAlarm() {
  const existing = await api.alarms.get(KEEP_ALIVE_ALARM);
  if (!existing) {
    api.alarms.create(KEEP_ALIVE_ALARM, { delayInMinutes: 1, periodInMinutes: KEEP_ALIVE_MINUTES });
  }
}

/* =================== Збережений вхід (AES-GCM, ключ лише в цьому браузері) =================== */
const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function cryptoKey() {
  let { uuKey } = await api.storage.local.get('uuKey');
  if (!uuKey) {
    const k = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
    uuKey = await crypto.subtle.exportKey('jwk', k);
    await api.storage.local.set({ uuKey });
  }
  return crypto.subtle.importKey('jwk', uuKey, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}

async function saveCreds(username, password) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await cryptoKey(), new TextEncoder().encode(password));
  await api.storage.local.set({
    autoLogin: { u: username, p: b64(ct), iv: b64(iv) },
    autoLoginInvalid: false,
    autoLoginPaused: false
  });
}

async function loadCreds() {
  const { autoLogin } = await api.storage.local.get('autoLogin');
  if (!autoLogin) return null;
  try {
    const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(autoLogin.iv) }, await cryptoKey(), unb64(autoLogin.p));
    return { username: autoLogin.u, password: new TextDecoder().decode(pt) };
  } catch (_) {
    return null;
  }
}

async function clearCreds() {
  await api.storage.local.remove(['autoLogin', 'autoLoginInvalid', 'autoLoginPaused']);
}

async function autoLoginAllowed() {
  const { autoLoginInvalid, autoLoginPaused } = await api.storage.local.get(['autoLoginInvalid', 'autoLoginPaused']);
  return !autoLoginInvalid && !autoLoginPaused;
}

/* Вхід «за лаштунками»: щоб, відкривши портал, ви вже були в акаунті */
let loginInFlight = null;
function backgroundLogin() {
  if (loginInFlight) return loginInFlight;
  loginInFlight = (async () => {
    try {
      if (!(await autoLoginAllowed())) return false;
      const creds = await loadCreds();
      if (!creds) return false;

      const page = await fetch(`${ORIGIN}/login/index.php`, { credentials: 'include', cache: 'no-store' });
      const html = await page.text();
      if (!/name="password"/.test(html)) return true; // уже в акаунті
      const token = html.match(/name="logintoken"\s+value="([^"]*)"/)?.[1] ?? '';

      const body = new URLSearchParams({ anchor: '', logintoken: token, username: creds.username, password: creds.password });
      const res = await fetch(`${ORIGIN}/login/index.php`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body
      });
      const after = await res.text();
      if (/loginerrormessage|class="loginerrors/.test(after) && /name="password"/.test(after)) {
        await api.storage.local.set({ autoLoginInvalid: true });
        return false;
      }
      return !/name="password"/.test(after);
    } catch (_) {
      return false;
    } finally {
      setTimeout(() => { loginInFlight = null; }, 1000);
    }
  })();
  return loginInFlight;
}

/* Ручний вхід: тримаємо дані в пам’яті до 3 хв, щоб після успіху запитати «запам’ятати?» */
let pending = null;
function setPending(username, password) {
  pending = { username, password, at: Date.now() };
  setTimeout(() => { if (pending && Date.now() - pending.at >= 180000) pending = null; }, 181000);
}

api.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  // Відповідаємо лише власним сторінкам розширення та вкладкам порталу
  if (sender.id !== api.runtime.id) return;
  const fromPortal = (sender.url || sender.tab?.url || '').startsWith(ORIGIN);
  const fromExtension = (sender.url || '').startsWith(api.runtime.getURL(''));
  if (!fromPortal && !fromExtension) return;

  const handle = async () => {
    switch (msg?.type) {
      case 'uu:creds-pending':
        if (fromPortal && msg.username && msg.password) setPending(msg.username, msg.password);
        await api.storage.local.set({ autoLoginPaused: false });
        return { ok: true };
      case 'uu:creds-take-pending': {
        if (!pending || Date.now() - pending.at > 180000) return null;
        const saved = await loadCreds();
        if (saved && saved.username === pending.username && saved.password === pending.password) {
          pending = null;
          await api.storage.local.set({ autoLoginInvalid: false });
          return null;
        }
        return { username: pending.username };
      }
      case 'uu:creds-save-pending':
        if (!pending) return { ok: false };
        await saveCreds(pending.username, pending.password);
        pending = null;
        return { ok: true };
      case 'uu:creds-drop-pending':
        pending = null;
        return { ok: true };
      case 'uu:creds-get':
        if (!fromPortal || !(await autoLoginAllowed())) return null;
        return loadCreds();
      case 'uu:creds-invalid':
        await api.storage.local.set({ autoLoginInvalid: true });
        return { ok: true };
      case 'uu:logout':
        await api.storage.local.set({ autoLoginPaused: true });
        return { ok: true };
      case 'uu:creds-status': {
        const { autoLogin, autoLoginInvalid, autoLoginPaused } = await api.storage.local.get(['autoLogin', 'autoLoginInvalid', 'autoLoginPaused']);
        return { username: autoLogin?.u || null, invalid: !!autoLoginInvalid, paused: !!autoLoginPaused };
      }
      case 'uu:creds-save':
        if (!fromExtension || !msg.username || !msg.password) return { ok: false };
        await saveCreds(msg.username.trim(), msg.password);
        return { ok: true, loggedIn: await backgroundLogin() };
      case 'uu:creds-clear':
        if (!fromExtension) return { ok: false };
        await clearCreds();
        return { ok: true };
      default:
        return undefined;
    }
  };
  // sendResponse + true — працює і в Chrome, і в Firefox
  handle().then((r) => sendResponse(r), () => sendResponse(null));
  return true;
});

/* =================== Keep-Alive =================== */
async function touchSession() {
  try {
    const res = await fetch(`${ORIGIN}/my/`, { method: 'HEAD', credentials: 'include', cache: 'no-store', redirect: 'manual' });
    if (res.status === 405 || res.status === 501) {
      await fetch(`${ORIGIN}/my/`, { credentials: 'include', cache: 'no-store', redirect: 'manual' });
    }
    // Moodle відправляє на сторінку входу — сесія скінчилась: входимо знову
    if (res.type === 'opaqueredirect' || (res.status >= 300 && res.status < 400)) await backgroundLogin();
  } catch (_) {
    /* Мережа тимчасово недоступна — спробуємо при наступному спрацюванні. */
  }
}

api.runtime.onInstalled.addListener(async () => {
  await ensureDefaults();
  await ensureAlarm();
});

api.runtime.onStartup.addListener(async () => {
  await ensureDefaults();
  await ensureAlarm();
  await touchSession(); // одразу після запуску браузера — вхід, якщо потрібно
});

api.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name !== KEEP_ALIVE_ALARM) return;
  const { keepAlive } = await api.storage.local.get('keepAlive');
  if (keepAlive === false) return;
  await touchSession();
});
