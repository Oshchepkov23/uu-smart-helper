/* UU Smart Helper — фоновий скрипт (Chromium: service worker, Firefox: event page) */
const api = globalThis.browser?.runtime ? globalThis.browser : globalThis.chrome;
// Chromium (service worker) підключає перевірку оновлень тут; Firefox — через background.scripts у manifest
if (typeof importScripts === 'function' && !globalThis.UUUpdate) importScripts('../shared/update-check.js');

const ORIGIN = 'https://vo.uu.edu.ua';
const KEEP_ALIVE_ALARM = 'uu_keep_alive';
const KEEP_ALIVE_MINUTES = 8;
const DEFAULTS = { darkMode: true, cleanMode: true, keepAlive: true, autoRefresh: true, ttsRate: 1, pinnedCourses: [] };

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
  // Озвучування (тільки локальний Piper) дозволене й «Супутнику» на інших сайтах; паролі — ні
  if (msg?.type === 'uu:piper' && !fromPortal && !fromExtension) {
    piper(msg).then(sendResponse, (e) => sendResponse({ ok: false, error: String(e?.message || e) }));
    return true;
  }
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
      case 'uu:piper':
        return piper(msg);
      case 'uu:update-status':
        return updateStatus(!!msg.force);
      case 'uu:update-start':
        return startUpdate(fromExtension && !fromPortal);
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

/* =================== Piper TTS (локальний сервер на цьому ПК) =================== */
const PIPER = 'http://127.0.0.1:59125';
function bufToB64(buf) {
  const bytes = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
async function piper(msg) {
  try {
    if (msg.op === 'health') {
      const r = await fetch(`${PIPER}/health`, { cache: 'no-store', signal: AbortSignal.timeout(1500) });
      return r.ok ? { ok: true, ...(await r.json()) } : { ok: false };
    }
    const r = await fetch(`${PIPER}/tts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(Object.assign({ text: String(msg.text || '').slice(0, 2000) }, ...['length_scale', 'noise_scale', 'noise_w', 'sentence_silence'].filter((k) => Number.isFinite(msg.opts?.[k])).map((k) => ({ [k]: msg.opts[k] })))),
      signal: AbortSignal.timeout(60000)
    });
    if (!r.ok) return { ok: false, status: r.status };
    return { ok: true, b64: bufToB64(await r.arrayBuffer()) };
  } catch (e) {
    return { ok: false, error: String(e && e.message || e) };
  }
}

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

api.runtime.onInstalled.addListener(async (details) => {
  await ensureDefaults();
  await ensureAlarm();
  await ensureUpdateAlarm();
  if (details?.reason === 'update') await afterUpdate(details.previousVersion);
});

api.runtime.onStartup.addListener(async () => {
  await ensureDefaults();
  await ensureAlarm();
  await ensureUpdateAlarm();
  await touchSession(); // одразу після запуску браузера — вхід, якщо потрібно
  await syncDiskVersion();
  await updateStatus(false);
});

api.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name === UPDATE_ALARM) { await updateStatus(false); return; }
  if (alarm.name === DISK_ALARM) { await syncDiskVersion(); return; }
  if (alarm.name !== KEEP_ALIVE_ALARM) return;
  const { keepAlive } = await api.storage.local.get('keepAlive');
  if (keepAlive === false) return;
  await touchSession();
});

/* =================== «Супутник»: сайти, куди веде портал =================== */
/*
 * Вкладка вважається «пов’язаною з порталом», якщо на неї перейшли з порталу (клік, перенаправлення,
 * нова вкладка з посилання). Зв’язок зберігається при подальших кліках, а коли адресу набрано вручну
 * чи відкрито закладку — зникає. У такі вкладки вставляємо companion.js (темна тема + озвучування).
 * Потрібен дозвіл «На сайтах, куди веде портал» (необов’язковий доступ <all_urls> з меню розширення).
 */
const UU_HOST = /(^|\.)uu\.edu\.ua$/;
const MANUAL = new Set(['typed', 'auto_bookmark', 'generated', 'keyword', 'keyword_generated', 'start_page', 'reload_from_typed']);
const sess = api.storage.session || api.storage.local;

const hostOf = (url) => { try { return new URL(url).hostname; } catch (_) { return ''; } };
const isPortal = (url) => UU_HOST.test(hostOf(url));
const isWeb = (url) => /^https?:/.test(url || '');

async function linked() {
  const { uuLinkedTabs } = await sess.get('uuLinkedTabs');
  return uuLinkedTabs || {};
}
async function setLinked(tabId, on) {
  const map = await linked();
  if (on) map[tabId] = 1; else delete map[tabId];
  await sess.set({ uuLinkedTabs: map });
}

async function followEnabled() {
  const { followLinks } = await api.storage.local.get('followLinks');
  if (followLinks === false) return false;
  try { return await api.permissions.contains({ origins: ['<all_urls>'] }); } catch (_) { return false; }
}

async function injectCompanion(tabId) {
  try {
    await api.scripting.insertCSS({ target: { tabId }, files: ['companion/companion.css'] });
    await api.scripting.executeScript({ target: { tabId }, files: ['shared/api.js', 'content/tts-normalize.js', 'companion/companion.js'] });
  } catch (_) { /* сторінка браузера, магазин розширень, PDF-переглядач тощо — туди вставляти не можна */ }
}

if (api.webNavigation) {
  // Нова вкладка/вікно, відкрите посиланням з порталу або з уже пов’язаної вкладки
  api.webNavigation.onCreatedNavigationTarget.addListener(async ({ sourceTabId, tabId }) => {
    const map = await linked();
    let fromPortal = !!map[sourceTabId];
    if (!fromPortal) {
      try { fromPortal = isPortal((await api.tabs.get(sourceTabId)).url); } catch (_) {}
    }
    if (fromPortal) await setLinked(tabId, true);
  });

  // Перехід у тій самій вкладці
  api.webNavigation.onCommitted.addListener(async ({ tabId, frameId, url, transitionType }) => {
    if (frameId !== 0 || !isWeb(url)) return;
    if (isPortal(url)) return setLinked(tabId, true);          // будь-яка сторінка університету
    if (MANUAL.has(transitionType)) return setLinked(tabId, false); // адресу набрано вручну — це вже не «з порталу»
  });

  api.webNavigation.onDOMContentLoaded.addListener(async ({ tabId, frameId, url }) => {
    if (frameId !== 0 || !isWeb(url) || isPortal(url)) return; // на *.uu.edu.ua працюють content scripts
    if (!(await linked())[tabId]) return;
    if (await followEnabled()) await injectCompanion(tabId);
  });

  api.tabs.onRemoved.addListener((tabId) => setLinked(tabId, false));
}

/* =================== Оновлення з GitHub =================== */
/*
 * Раз на 3 години порівнюємо свою версію з src/manifest.json на GitHub.
 * Є новіша — значок «NEW» на іконці, банер на порталі та в меню розширення.
 * «Оновити» на Windows відкриває uuhelper://update — це посилання реєструє інсталятор (.bat):
 * PowerShell завантажує свіжий zip з GitHub і замінює файли в папці розширення.
 * Розпаковане розширення читає файли з диска, тож ми бачимо нову версію manifest.json
 * і перезапускаємо себе (runtime.reload) — налаштування в storage зберігаються.
 */
const UPDATE_ALARM = 'uu_update_check';
const isWindows = () => /Windows/i.test(globalThis.navigator?.userAgent || '');
const isFirefox = () => typeof api.runtime.getBrowserInfo === 'function';

async function ensureUpdateAlarm() {
  if (!(await api.alarms.get(UPDATE_ALARM))) api.alarms.create(UPDATE_ALARM, { delayInMinutes: 2, periodInMinutes: 180 });
  if (!(await api.alarms.get(DISK_ALARM))) api.alarms.create(DISK_ALARM, { delayInMinutes: 1, periodInMinutes: 10 });
}

/*
 * Автооновлення (Windows): якщо нову версію 4 дні не встановлювали, Планувальник завдань
 * сам замінює файли розширення. Тут ми помічаємо нові файли на диску й перезапускаємось —
 * але не посеред тесту на порталі: тоді чекаємо наступної перевірки.
 */
const DISK_ALARM = 'uu_disk_version';
async function syncDiskVersion() {
  const current = api.runtime.getManifest().version;
  const onDisk = await diskVersion();
  if (!onDisk || onDisk === current) return;
  try {
    const quiz = await api.tabs.query({ url: ['*://*.uu.edu.ua/mod/quiz/attempt.php*', '*://uu.edu.ua/mod/quiz/attempt.php*'] });
    if (quiz.length) return;
  } catch (_) {}
  await api.storage.local.set({ uuUpdatedFrom: current });
  api.runtime.reload();
}

async function updateStatus(force) {
  const current = api.runtime.getManifest().version;
  if (!globalThis.UUUpdate) return { current, available: false };
  const store = {
    get: async (k) => (await api.storage.local.get(k))[k],
    set: (k, v) => api.storage.local.set({ [k]: v })
  };
  const st = await globalThis.UUUpdate.check(store, current, { force });
  const mode = isFirefox() ? 'firefox' : isWindows() ? 'windows' : 'other';
  try {
    await api.action.setBadgeText({ text: st.available ? 'NEW' : '' });
    if (st.available) await api.action.setBadgeBackgroundColor({ color: '#2e7d32' });
  } catch (_) {}
  const { uuUpdateBusy } = await api.storage.local.get('uuUpdateBusy');
  return { ...st, mode, busy: !!(uuUpdateBusy && Date.now() - uuUpdateBusy < 120000), ...urls() };
}

function urls() {
  const U = globalThis.UUUpdate || {};
  return { batUrl: U.batUrl, readmeUrl: U.readmeUrl };
}

let watching = false;
async function diskVersion() {
  try {
    const r = await fetch(api.runtime.getURL('manifest.json') + '?t=' + Date.now(), { cache: 'no-store' });
    return (await r.json()).version;
  } catch (_) {
    return null; // файли саме замінюються
  }
}

/* Чекаємо, поки PowerShell підмінить файли, і перезапускаємо розширення. */
async function startUpdate(openProtocol) {
  if (openProtocol) {
    try { await api.tabs.create({ url: 'uuhelper://update', active: true }); } catch (_) {}
  }
  await api.storage.local.set({ uuUpdateBusy: Date.now() });
  if (watching) return { ok: true, watching: true };
  watching = true;
  const current = api.runtime.getManifest().version;
  const until = Date.now() + 120000;
  (async () => {
    while (Date.now() < until) {
      await new Promise((r) => setTimeout(r, 1500));
      await api.storage.local.get('uuUpdateBusy'); // виклик API не дає воркеру заснути
      const v = await diskVersion();
      if (v && v !== current) {
        await new Promise((r) => setTimeout(r, 2500)); // даємо дописати решту файлів
        await api.storage.local.set({ uuUpdatedFrom: current });
        api.runtime.reload();
        return;
      }
    }
    watching = false;
    await api.storage.local.remove('uuUpdateBusy');
  })();
  return { ok: true };
}

async function afterUpdate(previousVersion) {
  await api.storage.local.remove(['uuUpdateBusy', 'uuUpdateDismissed']);
  const { uuUpdatedFrom } = await api.storage.local.get('uuUpdatedFrom');
  await api.storage.local.set({ uuUpdatedTo: { from: uuUpdatedFrom || previousVersion, to: api.runtime.getManifest().version, at: Date.now() } });
  await api.storage.local.remove('uuUpdatedFrom');
  await updateStatus(true);
}
