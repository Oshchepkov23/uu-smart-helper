/* Модуль 5. Озвучування лекцій.
 * Основний голос — Piper (uk_UA-tetiana-high): на ПК через локальний сервер,
 * на iPad / телефоні — той самий голос прямо в браузері (UUH.webPiper, WebAssembly).
 * Якщо жоден варіант недоступний — системний голос speechSynthesis.
 * Текст перед озвучуванням нормалізується (UUH.ttsNormalize), звук проходить обробку для чіткості. */
(() => {
  const UUH = window.UUH;
  const PAGES = ['/mod/page/', '/mod/book/', '/mod/assign/', '/mod/forum/discuss.php', '/mod/lesson/', '/mod/glossary/'];
  const RATES = [0.85, 1, 1.15, 1.25, 1.5];
  const SKIP = 'nav, footer, script, style, noscript, button, select, .uu-tts, .uu-pinned-widget, .activity-navigation, .navitem, .btn, .sr-only, .visually-hidden, .accesshide, .action-menu, .dropdown-menu, #page-footer, .book_toc, .secondary-navigation, .uu-cat-search, .uup, .uup-fab';

  // Налаштування Piper (як задав користувач): «оксамитова» Тетяна
  const PIPER_BASE = { length_scale: 1.08, noise_scale: 0.55, noise_w: 0.65, sentence_silence: 0.35 };

  const state = {
    engine: null,          // 'piper' (сервер) | 'web' (у браузері) | 'browser' (системний)
    queue: [],
    index: 0,
    status: 'idle',        // idle | playing | paused
    rate: 1,
    cache: new Map(),      // index -> Promise<AudioBuffer>
    ctx: null,
    chain: null,
    source: null,
    voice: null,
    runId: 0
  };
  const ui = {};

  const send = (msg) => browser.runtime.sendMessage(msg).catch(() => null);

  /* ---------- Текст сторінки ---------- */
  function extractText() {
    const main = document.querySelector('#region-main [role="main"]') || document.querySelector('#region-main');
    if (!main) return '';
    const clone = main.cloneNode(true);
    clone.querySelectorAll(SKIP).forEach((n) => n.remove());
    clone.querySelectorAll('h1, h2, h3, h4, h5, h6, p, li, td, th, div, br, tr, dt, dd, blockquote').forEach((n) => n.append(document.createTextNode('. ')));
    return clone.textContent.replace(/\s+/g, ' ').replace(/(\s*\.\s*){2,}/g, '. ').trim();
  }

  /* ---------- Piper ---------- */
  const neural = () => state.engine === 'piper' || state.engine === 'web';

  async function detectEngine() {
    const h = await send({ type: 'uu:piper', op: 'health' });
    if (h && h.ok) state.engine = 'piper';
    else if (UUH.webPiper?.supported()) state.engine = 'web';
    else state.engine = 'browser';
    return state.engine;
  }

  /* Перший раз голос завантажується (~145 МБ) — питаємо дозволу і показуємо прогрес */
  async function prepareWeb(run) {
    const wp = UUH.webPiper;
    if (!(await wp.isCached())) {
      let ok = false;
      try { ok = (await browser.storage.local.get('webVoiceOk')).webVoiceOk === true; } catch (_) {}
      if (!ok) {
        ok = window.confirm(`Увімкнути голос «${wp.voiceName}» (як на комп’ютері)?\n\nОдин раз завантажиться ~${wp.sizeMB} МБ — краще через Wi‑Fi. Потім голос працює з пам’яті пристрою, текст нікуди не надсилається.\n\n«Скасувати» — читати системним голосом.`);
        if (!ok) return false;
        await browser.storage.local.set({ webVoiceOk: true });
      }
    }
    try {
      await wp.load((pct) => { if (run === state.runId) { state.loadPct = pct; updateUI(); } });
      state.loadPct = null;
      return true;
    } catch (e) {
      state.loadPct = null;
      console.warn('UU Helper web-piper:', e);
      UUH.toast('Не вдалося завантажити голос Тетяни — читаю системним голосом', 'warn', 6000);
      return false;
    }
  }

  function audioCtx() {
    if (state.ctx) return state.ctx;
    const Ctx = window.AudioContext || window.webkitAudioContext;
    const ctx = new Ctx();
    // Обробка для розбірливості: прибрати гул, трохи підняти «присутність» голосу, вирівняти гучність
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 80;
    const presence = ctx.createBiquadFilter(); presence.type = 'peaking'; presence.frequency.value = 3000; presence.Q.value = 0.9; presence.gain.value = 2.5;
    const air = ctx.createBiquadFilter(); air.type = 'highshelf'; air.frequency.value = 7500; air.gain.value = 1.5;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -22; comp.knee.value = 8; comp.ratio.value = 3; comp.attack.value = 0.004; comp.release.value = 0.18;
    const out = ctx.createGain(); out.gain.value = 1.25;
    hp.connect(presence).connect(air).connect(comp).connect(out).connect(ctx.destination);
    state.ctx = ctx;
    state.chain = hp;
    return ctx;
  }

  const b64ToBuf = (b64) => {
    const bin = atob(b64);
    const u = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    return u.buffer;
  };

  function normalizeBuffer(buf) {
    // вирівнювання піку до −1 дБ: тихі й гучні шматки звучать однаково
    let peak = 0;
    for (let c = 0; c < buf.numberOfChannels; c++) {
      const d = buf.getChannelData(c);
      for (let i = 0; i < d.length; i++) { const a = Math.abs(d[i]); if (a > peak) peak = a; }
    }
    if (peak > 0.001) {
      const k = 0.89 / peak;
      for (let c = 0; c < buf.numberOfChannels; c++) {
        const d = buf.getChannelData(c);
        for (let i = 0; i < d.length; i++) d[i] *= k;
      }
    }
    return buf;
  }

  function synth(i) {
    if (state.cache.has(i)) return state.cache.get(i);
    const opts = { ...PIPER_BASE, length_scale: +(PIPER_BASE.length_scale / state.rate).toFixed(3) };
    const p = state.engine === 'web'
      ? UUH.webPiper.synth(state.queue[i], opts).then(({ pcm, sampleRate }) => {
        const buf = audioCtx().createBuffer(1, Math.max(1, pcm.length), sampleRate);
        buf.getChannelData(0).set(pcm);
        return normalizeBuffer(buf);
      })
      : send({ type: 'uu:piper', op: 'tts', text: state.queue[i], opts }).then(async (r) => {
        if (!r || !r.ok) throw new Error('piper');
        const buf = await audioCtx().decodeAudioData(b64ToBuf(r.b64));
        return normalizeBuffer(buf);
      });
    state.cache.set(i, p);
    return p;
  }

  async function playPiper(run) {
    while (run === state.runId && state.index < state.queue.length) {
      const i = state.index;
      updateUI();
      let buf;
      try {
        buf = await synth(i);
      } catch (_) {
        // Piper перестав відповідати — продовжуємо системним голосом
        if (run !== state.runId) return;
        state.engine = 'browser';
        UUH.toast(state.engine === 'web' ? 'Голос Тетяни не спрацював — читаю системним голосом' : 'Piper не відповідає — читаю системним голосом', 'warn');
        return playBrowser(run);
      }
      // наперед готуємо наступні шматки (у браузері — по одному, щоб не перевантажувати телефон)
      const ahead = state.engine === 'web' ? 1 : 2;
      for (let k = 1; k <= ahead; k++) if (i + k < state.queue.length) synth(i + k).catch(() => {});
      if (run !== state.runId) return;
      await new Promise((resolve) => {
        const src = state.ctx.createBufferSource();
        src.buffer = buf;
        src.connect(state.chain);
        src.onended = resolve;
        state.source = src;
        src.start();
      });
      state.source = null;
      if (run !== state.runId) return;
      state.cache.delete(i);
      state.index++;
    }
    if (run === state.runId) stop();
  }

  /* ---------- Системний голос (запасний; на iPad — основний) ---------- */
  function pickVoice() {
    const voices = window.speechSynthesis ? speechSynthesis.getVoices() : [];
    state.voice = voices.find((v) => v.lang === 'uk-UA' && /lesya|леся|natalia|ostap|polina/i.test(v.name)) ||
      voices.find((v) => v.lang === 'uk-UA') || voices.find((v) => v.lang?.toLowerCase().startsWith('uk')) || null;
    return state.voice;
  }

  function playBrowser(run) {
    if (!('speechSynthesis' in window)) return stop();
    pickVoice();
    const speakNext = () => {
      if (run !== state.runId || state.status !== 'playing') return;
      if (state.index >= state.queue.length) return stop();
      updateUI();
      const u = new SpeechSynthesisUtterance(state.queue[state.index]);
      u.lang = 'uk-UA';
      if (state.voice) u.voice = state.voice;
      u.rate = 0.95 * state.rate;
      u.onend = () => { if (run === state.runId) { state.index++; speakNext(); } };
      u.onerror = (e) => { if (e.error === 'interrupted' || e.error === 'canceled') return; state.index++; speakNext(); };
      speechSynthesis.speak(u);
    };
    state.browserNext = speakNext;
    speakNext();
  }

  /* ---------- Керування ---------- */
  async function play() {
    // iPad/iPhone: звук дозволено вмикати лише прямо в момент натискання — розблоковуємо одразу
    try { const c = audioCtx(); if (c.state !== 'running') c.resume(); } catch (_) {}
    if (state.status === 'paused') {
      state.status = 'playing';
      if (neural() && state.ctx) await state.ctx.resume();
      else if (window.speechSynthesis) {
        speechSynthesis.resume();
        setTimeout(() => { if (state.status === 'playing' && !speechSynthesis.speaking) state.browserNext?.(); }, 300);
      }
      return updateUI();
    }
    const raw = extractText();
    if (!raw) return UUH.toast('На сторінці немає тексту для озвучування', 'warn');
    state.queue = UUH.ttsChunk(UUH.ttsNormalize(raw), 260);
    state.index = 0;
    state.cache.clear();
    state.status = 'playing';
    const run = ++state.runId;
    updateUI();
    if (state.engine === null) await detectEngine();
    if (state.engine === 'web') {
      state.loadPct = (await UUH.webPiper.isCached()) ? null : 0;
      if (!(await prepareWeb(run))) state.engine = 'browser';
      // у браузері — коротші шматки: перший звук з’являється за кілька секунд
      else state.queue = UUH.ttsChunk(UUH.ttsNormalize(raw), 150);
    }
    if (run !== state.runId) return;
    if (neural()) {
      audioCtx();
      await state.ctx.resume();
      playPiper(run);
    } else {
      if (!pickVoice()) UUH.toast('Український системний голос не знайдено — встановіть Piper або голос «Українська» в налаштуваннях', 'warn', 7000);
      playBrowser(run);
    }
  }

  async function pause() {
    if (state.status !== 'playing') return;
    state.status = 'paused';
    if (neural() && state.ctx) await state.ctx.suspend();
    else if (window.speechSynthesis) speechSynthesis.pause();
    updateUI();
  }

  function stop() {
    state.runId++;
    state.loadPct = null;
    state.status = 'idle';
    state.index = 0;
    state.cache.clear();
    try { state.source?.stop(); } catch (_) {}
    state.source = null;
    if (state.ctx && state.ctx.state === 'suspended') state.ctx.resume();
    if (window.speechSynthesis) speechSynthesis.cancel();
    updateUI();
  }

  function seek(delta) {
    if (state.status === 'idle') return;
    const target = Math.max(0, Math.min(state.queue.length - 1, state.index + delta));
    const wasPaused = state.status === 'paused';
    state.runId++;
    try { state.source?.stop(); } catch (_) {}
    if (window.speechSynthesis) speechSynthesis.cancel();
    state.index = target;
    state.status = 'playing';
    const run = state.runId;
    if (neural()) {
      state.ctx.resume().then(() => playPiper(run));
    } else playBrowser(run);
    if (wasPaused) updateUI();
  }

  async function setRate(r) {
    state.rate = r;
    await browser.storage.local.set({ ttsRate: r });
    state.cache.clear(); // наступні шматки — з новою швидкістю
  }

  /* ---------- Інтерфейс ---------- */
  function updateUI() {
    if (!ui.panel) return;
    const playing = state.status === 'playing';
    ui.play.disabled = playing;
    ui.pause.disabled = !playing;
    ui.stop.disabled = state.status === 'idle';
    ui.prev.disabled = ui.next.disabled = state.status === 'idle';
    ui.engine.textContent = state.engine === 'piper' ? 'Голос: Тетяна (Piper)' : state.engine === 'web' ? 'Голос: Тетяна (Piper у браузері)' : state.engine === 'browser' ? 'Голос: системний' : '';
    const total = state.queue.length;
    ui.status.textContent = state.loadPct != null && state.status !== 'idle'
      ? `Завантажую голос: ${state.loadPct}% (лише перший раз)`
      : state.status === 'idle' ? '' : `${state.status === 'paused' ? 'Пауза' : 'Читаю'} · ${Math.min(state.index + 1, total)} / ${total}`;
    ui.caption.textContent = state.status === 'idle' ? '' : state.queue[state.index] || '';
    ui.caption.hidden = state.status === 'idle';
  }

  function button(label, icon, onclick, cls = '') {
    return UUH.el('button', { type: 'button', class: `uu-tts__btn ${cls}`, onclick, 'aria-label': label, title: label }, [
      UUH.svgIcon(icon, 20),
      UUH.el('span', { text: label })
    ]);
  }

  UUH.initTTS = async () => {
    if (!PAGES.some((p) => location.pathname.includes(p))) return;
    const main = document.querySelector('#region-main');
    if (!main || document.querySelector('.uu-tts')) return;

    const { ttsRate } = await browser.storage.local.get('ttsRate');
    state.rate = RATES.includes(+ttsRate) ? +ttsRate : 1;

    ui.play = button('Прослухати', UUH.ICONS.play, play, 'uu-tts__btn--main');
    ui.pause = button('Пауза', UUH.ICONS.pause, pause);
    ui.stop = button('Стоп', UUH.ICONS.stop, stop);
    ui.prev = button('Назад', ['M11 17l-5-5 5-5', 'M18 17l-5-5 5-5'], () => seek(-1));
    ui.next = button('Далі', ['M13 17l5-5-5-5', 'M6 17l5-5-5-5'], () => seek(1));
    ui.rate = UUH.el('select', { class: 'uu-tts__rate', 'aria-label': 'Швидкість читання', onchange: (e) => setRate(+e.target.value) },
      RATES.map((r) => UUH.el('option', { value: r, text: `${r}x`, selected: r === state.rate })));
    ui.engine = UUH.el('span', { class: 'uu-tts__engine' });
    ui.status = UUH.el('span', { class: 'uu-tts__status', 'aria-live': 'polite' });
    ui.caption = UUH.el('p', { class: 'uu-tts__caption', 'aria-live': 'off' });
    ui.panel = UUH.el('div', { class: 'uu-tts', role: 'region', 'aria-label': 'Озвучування лекції' }, [
      UUH.el('div', { class: 'uu-tts__row' }, [
        UUH.el('span', { class: 'uu-tts__title' }, [UUH.svgIcon(UUH.ICONS.volume, 20), ' Озвучування']),
        ui.play, ui.pause, ui.prev, ui.next, ui.stop, ui.rate
      ]),
      UUH.el('div', { class: 'uu-tts__row uu-tts__row--info' }, [ui.engine, ui.status]),
      ui.caption
    ]);
    main.prepend(ui.panel);
    updateUI();

    if (window.speechSynthesis) speechSynthesis.onvoiceschanged = pickVoice;
    detectEngine().then(updateUI);
    window.addEventListener('pagehide', stop);
  };

  UUH._tts = { chunk: (t, m) => UUH.ttsChunk(t, m), state };
})();
