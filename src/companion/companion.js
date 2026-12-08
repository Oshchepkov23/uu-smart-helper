/*
 * «Супутник» UU Smart Helper — працює поза Moodle:
 *   • на інших сайтах університету (*.uu.edu.ua);
 *   • на сайтах, куди веде портал (Google Drive/Docs, YouTube, Zoom, журнали тощо) —
 *     фоновий скрипт вставляє цей файл лише у вкладки, відкриті з порталу.
 * Дає: темну тему, озвучування тексту, велику панель кнопок і кнопку «Назад на портал».
 * Нічого не надсилає і не змінює на сайтах — лише відображення сторінки у твоєму браузері.
 */
(() => {
  if (window.__uuCompanion || window.top !== window) return;
  window.__uuCompanion = true;

  const api = globalThis.browser?.storage ? globalThis.browser : globalThis.chrome;
  const host = location.hostname;
  const root = document.documentElement;
  const PORTAL = 'https://vo.uu.edu.ua/my/';
  let settings = { darkMode: true, companionHidden: {}, companionDark: {} };

  /* ---------- Темна тема ---------- */
  // Чи сайт уже темний (тоді не інвертуємо, щоб не зробити його світлим)
  function looksDark() {
    const pick = (el) => el && getComputedStyle(el).backgroundColor;
    const bg = [pick(document.body), pick(root)].find((c) => c && !/rgba\(0, 0, 0, 0\)|transparent/.test(c));
    if (!bg) return false;
    const [r, g, b] = (bg.match(/\d+(\.\d+)?/g) || [255, 255, 255]).map(Number);
    return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255 < 0.4;
  }
  function wantDark() {
    const perSite = settings.companionDark?.[host];
    if (perSite === false) return false;
    if (perSite === true) return true;
    return settings.darkMode !== false && !looksDark();
  }
  function applyDark() {
    root.classList.toggle('uu-c-dark', wantDark());
    updatePanel();
  }

  /* ---------- Озвучування ---------- */
  let queue = [], idx = 0, speaking = false, rate = 1;
  function pageText() {
    const sel = String(getSelection() || '').trim();
    if (sel.length > 20) return sel;
    const main = document.querySelector('main, article, [role="main"], #content, .content') || document.body;
    const clone = main.cloneNode(true);
    clone.querySelectorAll('script, style, noscript, nav, footer, header, aside, button, svg, #uu-companion').forEach((n) => n.remove());
    clone.querySelectorAll('p, li, h1, h2, h3, h4, td, div, br').forEach((n) => n.append(document.createTextNode('. ')));
    return clone.textContent.replace(/\s+/g, ' ').replace(/(\.\s*){2,}/g, '. ').trim();
  }
  function chunk(text, max = 220) {
    const out = [];
    let cur = '';
    for (const s of text.match(/[^.!?…]+[.!?…]*\s*/g) || [text]) {
      if ((cur + s).length > max && cur) { out.push(cur.trim()); cur = ''; }
      cur += s.length > max ? s.slice(0, max) : s;
    }
    if (cur.trim()) out.push(cur.trim());
    return out.filter((s) => /[\p{L}\p{N}]/u.test(s));
  }
  function voice() {
    const v = speechSynthesis.getVoices();
    return v.find((x) => x.lang === 'uk-UA') || v.find((x) => x.lang?.toLowerCase().startsWith('uk')) || null;
  }
  /* Piper (Тетяна) через локальний сервер; якщо його немає — системний голос */
  let engine = null, audio = null, ahead = new Map();
  const send = (m) => new Promise((res) => { try { api.runtime.sendMessage(m, (r) => { void api.runtime.lastError; res(r); }); } catch (_) { res(null); } });
  async function detectEngine() {
    if (engine) return engine;
    const r = await send({ type: 'uu:piper', op: 'health' });
    return (engine = r && r.ok ? 'piper' : 'browser');
  }
  function synth(i) {
    if (!ahead.has(i)) ahead.set(i, send({ type: 'uu:piper', text: queue[i], opts: { length_scale: +(1.08 / rate).toFixed(3), noise_scale: 0.55, noise_w: 0.65, sentence_silence: 0.35 } }));
    return ahead.get(i);
  }
  async function nextPiper() {
    const my = idx;
    const r = await synth(my);
    if (my + 1 < queue.length) synth(my + 1);
    if (!speaking || my !== idx) return;
    if (!r || !r.ok) { engine = 'browser'; return next(); }
    const bin = Uint8Array.from(atob(r.b64), (c) => c.charCodeAt(0));
    const url = URL.createObjectURL(new Blob([bin], { type: 'audio/wav' }));
    audio = new Audio(url);
    audio.onended = () => { URL.revokeObjectURL(url); ahead.delete(my); if (speaking && my === idx) { idx++; next(); } };
    audio.onerror = () => { engine = 'browser'; next(); };
    audio.play().catch(() => { engine = 'browser'; next(); });
    updatePanel();
  }
  function next() {
    if (!speaking || idx >= queue.length) return stopSpeak();
    if (engine === 'piper') return nextPiper();
    const u = new SpeechSynthesisUtterance(queue[idx]);
    u.lang = 'uk-UA';
    const v = voice();
    if (v) u.voice = v;
    u.rate = rate;
    u.onend = () => { idx++; next(); };
    u.onerror = (e) => { if (e.error !== 'interrupted' && e.error !== 'canceled') { idx++; next(); } };
    speechSynthesis.speak(u);
    updatePanel();
  }
  async function speak() {
    const raw = pageText();
    if (!raw) return toast('На сторінці немає тексту для озвучування');
    const norm = window.UUH?.ttsNormalize ? window.UUH.ttsNormalize(raw) : raw;
    queue = window.UUH?.ttsChunk ? window.UUH.ttsChunk(norm, 260) : chunk(norm);
    idx = 0; speaking = true; ahead = new Map();
    try { speechSynthesis.cancel(); } catch (_) {}
    await detectEngine();
    if (engine === 'browser' && !('speechSynthesis' in window)) { speaking = false; return toast('Цей браузер не вміє озвучувати текст'); }
    next();
  }
  function stopSpeak() {
    speaking = false;
    try { speechSynthesis.cancel(); } catch (_) {}
    if (audio) { try { audio.pause(); } catch (_) {} audio = null; }
    updatePanel();
  }

  /* ---------- Панель (Shadow DOM: стилі сайту її не ламають) ---------- */
  let shadow, els = {};
  function btn(label, title, onclick) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    b.title = title;
    b.setAttribute('aria-label', title);
    b.addEventListener('click', onclick);
    return b;
  }
  function toast(msg) {
    if (!shadow) return;
    els.toast.textContent = msg;
    els.toast.hidden = false;
    clearTimeout(els.toastT);
    els.toastT = setTimeout(() => { els.toast.hidden = true; }, 3500);
  }
  function buildPanel() {
    if (document.getElementById('uu-companion') || !document.body) return;
    const hostEl = document.createElement('div');
    hostEl.id = 'uu-companion';
    // «Верхній шар» (popover): панель завжди біля краю екрана і не зачіпається темною темою сайту
    hostEl.setAttribute('popover', 'manual');
    hostEl.style.cssText = 'position:fixed;inset:auto auto 14px 14px;margin:0;padding:0;border:0;background:transparent;overflow:visible;z-index:2147483646;color-scheme:normal';
    shadow = hostEl.attachShadow({ mode: 'open' });
    const st = document.createElement('style');
    st.textContent = `
      :host{all:initial}
      .bar{position:relative;display:flex;gap:8px;align-items:center;
        background:#16181d;color:#e8eaed;border:1px solid #3a3f4b;border-radius:16px;padding:8px 10px;
        box-shadow:0 6px 24px rgba(0,0,0,.35);font:600 17px/1.2 system-ui,-apple-system,"Segoe UI",sans-serif}
      .bar.min .full{display:none}
      button{all:unset;cursor:pointer;background:#262a33;color:#fff;border-radius:12px;padding:10px 13px;font-size:17px;min-width:22px;text-align:center}
      button:hover{background:#334}
      button.on{background:#1565c0}
      .logo{font-weight:800;color:#64b5f6;padding:0 4px}
      select{all:unset;background:#262a33;color:#fff;border-radius:12px;padding:10px 10px;cursor:pointer}
      .toast{position:absolute;left:0;bottom:calc(100% + 8px);white-space:normal;width:max-content;background:#16181d;color:#fff;border:1px solid #3a3f4b;
        border-radius:12px;padding:10px 14px;font:500 16px/1.3 system-ui,sans-serif;max-width:360px}
    `;
    const bar = document.createElement('div');
    bar.className = 'bar';
    const full = document.createElement('span');
    full.className = 'full';
    full.style.display = 'contents';
    els.dark = btn('🌙', 'Темна тема на цьому сайті', () => {
      const now = root.classList.contains('uu-c-dark');
      settings.companionDark = { ...(settings.companionDark || {}), [host]: !now };
      api.storage.local.set({ companionDark: settings.companionDark });
      applyDark();
    });
    els.speak = btn('🔊', 'Озвучити сторінку (або виділений текст)', () => (speaking ? stopSpeak() : speak()));
    els.rate = document.createElement('select');
    els.rate.title = 'Швидкість читання';
    for (const r of [1, 1.25, 1.5]) els.rate.append(new Option(`${r}x`, r));
    els.rate.addEventListener('change', () => { rate = Number(els.rate.value); if (speaking) { speechSynthesis.cancel(); setTimeout(next, 50); } });
    const portal = btn('🎓 Портал', 'Повернутися на портал vo.uu.edu.ua', () => { location.href = PORTAL; });
    const hide = btn('✕', 'Сховати панель на цьому сайті', () => {
      settings.companionHidden = { ...(settings.companionHidden || {}), [host]: true };
      api.storage.local.set({ companionHidden: settings.companionHidden });
      hostEl.remove();
    });
    const min = btn('UU', 'Згорнути / розгорнути панель', () => bar.classList.toggle('min'));
    min.className = 'logo';
    full.append(els.dark, els.speak, els.rate, portal, hide);
    bar.append(min, full);
    els.toast = document.createElement('div');
    els.toast.className = 'toast';
    els.toast.hidden = true;
    shadow.append(st, bar, els.toast);
    document.body.append(hostEl);
    try { hostEl.showPopover(); } catch (_) { /* старий браузер — лишається звичайним fixed-блоком */ }
    if (innerWidth < 600) bar.classList.add('min');
    updatePanel();
  }
  function updatePanel() {
    if (!els.dark) return;
    els.dark.classList.toggle('on', root.classList.contains('uu-c-dark'));
    els.dark.textContent = root.classList.contains('uu-c-dark') ? '☀️' : '🌙';
    els.speak.classList.toggle('on', speaking);
    els.speak.textContent = speaking ? '⏹' : '🔊';
  }

  /* ---------- Запуск ---------- */
  api.storage.local.get(['darkMode', 'companionHidden', 'companionDark']).then((s) => {
    settings = { ...settings, ...s };
    const start = () => {
      applyDark();
      if (!settings.companionHidden?.[host]) buildPanel();
    };
    if (document.body) start();
    else document.addEventListener('DOMContentLoaded', start, { once: true });
  });
  api.storage.onChanged.addListener((ch, area) => {
    if (area && area !== 'local') return;
    for (const [k, { newValue }] of Object.entries(ch)) if (k in settings || k === 'darkMode') settings[k] = newValue;
    applyDark();
  });
  window.addEventListener('pagehide', () => { try { speechSynthesis.cancel(); } catch (_) {} });
})();
