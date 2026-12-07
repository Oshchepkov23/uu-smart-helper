/* Модуль 5. Озвучування лекцій через нативний speechSynthesis (uk-UA). */
(() => {
  const UUH = window.UUH;
  const PAGES = ['/mod/page/', '/mod/book/', '/mod/assign/'];
  const RATES = [1, 1.25, 1.5];
  const SKIP = 'nav, footer, script, style, noscript, button, .uu-tts, .uu-pinned-widget, .activity-navigation, .navitem, .btn, .sr-only, .visually-hidden, .accesshide, .action-menu, .dropdown-menu, #page-footer, .book_toc, .secondary-navigation';

  let queue = [];
  let index = 0;
  let rate = 1;
  let voice = null;
  let state = 'idle'; // idle | playing | paused

  function pickVoice() {
    const voices = speechSynthesis.getVoices();
    voice =
      voices.find((v) => v.lang === 'uk-UA') ||
      voices.find((v) => v.lang?.toLowerCase().startsWith('uk')) ||
      null;
    return voice;
  }

  function extractText() {
    const main = document.querySelector('#region-main [role="main"]') || document.querySelector('#region-main');
    if (!main) return '';
    const clone = main.cloneNode(true);
    clone.querySelectorAll(SKIP).forEach((n) => n.remove());
    // Абзаци/заголовки розділяємо крапкою, щоб синтезатор робив паузи
    clone.querySelectorAll('p, li, h1, h2, h3, h4, h5, h6, td, div, br').forEach((n) => n.append(document.createTextNode('. ')));
    return clone.textContent.replace(/\s+/g, ' ').replace(/(\.\s*){2,}/g, '. ').trim();
  }

  /* Chrome обриває довгі фрази (~15 с) — ріжемо текст на шматки до ~220 символів по реченнях. */
  function chunk(text, max = 220) {
    const sentences = text.match(/[^.!?…]+[.!?…]*\s*/g) || [text];
    const out = [];
    let cur = '';
    for (const s of sentences) {
      if ((cur + s).length > max && cur) {
        out.push(cur.trim());
        cur = '';
      }
      if (s.length > max) {
        s.split(/(?<=[,;:])\s+/).forEach((part) => {
          if ((cur + part).length > max && cur) { out.push(cur.trim()); cur = ''; }
          cur += part + ' ';
        });
      } else cur += s;
    }
    if (cur.trim()) out.push(cur.trim());
    return out.filter((s) => /[\p{L}\p{N}]/u.test(s));
  }

  function speakNext() {
    if (state !== 'playing') return;
    if (index >= queue.length) return stop();
    const u = new SpeechSynthesisUtterance(queue[index]);
    u.lang = 'uk-UA';
    if (voice) u.voice = voice;
    u.rate = rate;
    u.onend = () => { index++; speakNext(); };
    u.onerror = (e) => {
      if (e.error === 'interrupted' || e.error === 'canceled') return;
      index++;
      speakNext();
    };
    speechSynthesis.speak(u);
    updateUI();
  }

  function play() {
    if (state === 'paused') {
      state = 'playing';
      speechSynthesis.resume();
      // деякі мобільні браузери не підтримують resume — перезапускаємо поточний шматок
      setTimeout(() => {
        if (state === 'playing' && !speechSynthesis.speaking) speakNext();
      }, 300);
      return updateUI();
    }
    const text = extractText();
    if (!text) return UUH.toast('На сторінці немає тексту для озвучування', 'warn');
    pickVoice();
    if (!voice) UUH.toast('Український голос не знайдено — буде використано стандартний голос системи', 'warn', 6000);
    queue = chunk(text);
    index = 0;
    state = 'playing';
    speechSynthesis.cancel();
    speakNext();
  }

  function pause() {
    if (state !== 'playing') return;
    state = 'paused';
    speechSynthesis.pause();
    updateUI();
  }

  function stop() {
    state = 'idle';
    index = 0;
    speechSynthesis.cancel();
    updateUI();
  }

  let ui = {};
  function updateUI() {
    if (!ui.panel) return;
    ui.play.disabled = state === 'playing';
    ui.pause.disabled = state !== 'playing';
    ui.stop.disabled = state === 'idle';
    ui.status.textContent =
      state === 'playing' ? `Читаю… ${Math.min(index + 1, queue.length)}/${queue.length}` :
      state === 'paused' ? 'Пауза' : '';
  }

  function button(label, icon, onclick) {
    return UUH.el('button', { type: 'button', class: 'uu-tts__btn', onclick, 'aria-label': label }, [
      UUH.svgIcon(icon, 18),
      UUH.el('span', { text: label })
    ]);
  }

  UUH.initTTS = () => {
    if (!('speechSynthesis' in window)) return;
    if (!PAGES.some((p) => location.pathname.includes(p))) return;
    const main = document.querySelector('#region-main');
    if (!main || document.querySelector('.uu-tts')) return;

    ui.play = button('Прослухати', UUH.ICONS.play, play);
    ui.pause = button('Пауза', UUH.ICONS.pause, pause);
    ui.stop = button('Стоп', UUH.ICONS.stop, stop);
    ui.rate = UUH.el('select', {
      class: 'uu-tts__rate',
      'aria-label': 'Швидкість читання',
      onchange: (e) => {
        rate = Number(e.target.value);
        // нова швидкість — з поточного шматка
        if (state === 'playing') { speechSynthesis.cancel(); setTimeout(speakNext, 50); }
      }
    }, RATES.map((r) => UUH.el('option', { value: r, text: `${r.toFixed(2).replace(/0$/, '')}x` })));
    ui.status = UUH.el('span', { class: 'uu-tts__status', 'aria-live': 'polite' });
    ui.panel = UUH.el('div', { class: 'uu-tts', role: 'region', 'aria-label': 'Озвучування лекції' }, [
      UUH.el('span', { class: 'uu-tts__title' }, [UUH.svgIcon(UUH.ICONS.volume, 18), ' Озвучування']),
      ui.play, ui.pause, ui.stop, ui.rate, ui.status
    ]);
    main.prepend(ui.panel);
    updateUI();

    speechSynthesis.onvoiceschanged = pickVoice;
    pickVoice();
    window.addEventListener('pagehide', () => speechSynthesis.cancel());
  };

  UUH._tts = { chunk };
})();
