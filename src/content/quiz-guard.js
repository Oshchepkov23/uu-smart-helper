/* Модуль 1. Автобекап відповідей у тестах + плаваючий таймер. */
(() => {
  const UUH = window.UUH;
  const PREFIX = 'uu_quiz_backup_';
  const MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000;
  const SKIP_NAMES = /(^sesskey$|:sequencecheck$|^slots$|^thispage$|^nextpage$|^timeup$|^scrollpos$|^attempt$|^mdlscrollto$|^cmid$|^next$|^previous$|^finishattempt$)/;
  const SKIP_TYPES = new Set(['hidden', 'submit', 'button', 'reset', 'image', 'file', 'password']);

  /* Ключ питання (q123:4_) — щоб відновлювати лише ті питання, де ще немає відповіді. */
  const questionKey = (name) => (name.match(/^q\d+:\d+_/) || [name])[0];

  function cleanupOld() {
    const now = Date.now();
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const key = localStorage.key(i);
      if (!key || !key.startsWith(PREFIX)) continue;
      try {
        const { savedAt } = JSON.parse(localStorage.getItem(key)) || {};
        if (!savedAt || now - savedAt > MAX_AGE_MS) localStorage.removeItem(key);
      } catch (_) {
        localStorage.removeItem(key);
      }
    }
  }

  /* ---------- Rich-text редактори (TinyMCE / Atto) для питань «Есе» ---------- */
  function editorFor(textarea) {
    if (!textarea.id) return null;
    const iframe = document.getElementById(`${textarea.id}_ifr`);
    if (iframe) {
      try {
        const body = iframe.contentDocument?.body;
        if (body) return { kind: 'tinymce', node: body, doc: iframe.contentDocument };
      } catch (_) { /* інший origin */ }
    }
    const atto = document.getElementById(`${textarea.id}editable`);
    if (atto) return { kind: 'atto', node: atto, doc: document };
    return null;
  }

  const isEditorEmpty = (node) => !node.textContent.trim() && !node.querySelector('img, video, audio, table');

  function collect(form) {
    const fields = {};
    const editors = {};
    for (const el of form.elements) {
      const name = el.name;
      if (!name || SKIP_NAMES.test(name) || SKIP_TYPES.has(el.type) || el.disabled) continue;
      if (el.type === 'radio') {
        if (el.checked) fields[name] = el.value;
      } else if (el.type === 'checkbox') {
        if (el.checked) fields[`cb::${name}`] = el.value;
      } else if (el.tagName === 'SELECT' && el.multiple) {
        fields[name] = [...el.selectedOptions].map((o) => o.value);
      } else if (el.value !== '') {
        fields[name] = el.value;
      }
      if (el.tagName === 'TEXTAREA') {
        const ed = editorFor(el);
        if (ed && !isEditorEmpty(ed.node)) editors[el.id] = ed.node.innerHTML;
      }
    }
    return { fields, editors };
  }

  const fire = (el) => {
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  };

  function restore(form, saved) {
    let restored = 0;
    const answeredQuestions = new Set();

    // які питання вже мають відповідь на сервері — їх не чіпаємо
    for (const el of form.elements) {
      if (!el.name || SKIP_NAMES.test(el.name) || SKIP_TYPES.has(el.type)) continue;
      const answered =
        ((el.type === 'radio' || el.type === 'checkbox') && el.checked) ||
        (el.tagName === 'SELECT' && el.value !== '' && el.value !== '0') ||
        ((el.tagName === 'TEXTAREA' || el.type === 'text' || el.type === 'number') && el.value.trim() !== '');
      if (answered) answeredQuestions.add(questionKey(el.name));
    }

    for (const [rawName, value] of Object.entries(saved.fields || {})) {
      const isCb = rawName.startsWith('cb::');
      const name = isCb ? rawName.slice(4) : rawName;
      if (answeredQuestions.has(questionKey(name))) continue;
      const els = form.querySelectorAll(`[name="${CSS.escape(name)}"]`);
      els.forEach((el) => {
        if (SKIP_TYPES.has(el.type)) return;
        if (el.type === 'radio' || el.type === 'checkbox') {
          if (el.value === value && !el.checked) {
            el.checked = true;
            fire(el);
            restored++;
          }
        } else if (el.tagName === 'SELECT' && el.multiple && Array.isArray(value)) {
          [...el.options].forEach((o) => { o.selected = value.includes(o.value); });
          fire(el);
          restored++;
        } else if (typeof value === 'string' && el.value !== value) {
          el.value = value;
          fire(el);
          restored++;
        }
      });
    }

    for (const [id, html] of Object.entries(saved.editors || {})) {
      const textarea = document.getElementById(id);
      if (!textarea) continue;
      const ed = editorFor(textarea);
      if (ed && isEditorEmpty(ed.node)) {
        ed.node.innerHTML = html;
        textarea.value = html;
        fire(ed.node);
        fire(textarea);
        restored++;
      }
    }
    return restored;
  }

  function initBackup(form, storageKey) {
    const page = form.querySelector('input[name="thispage"]')?.value
      ?? new URLSearchParams(location.search).get('page') ?? '0';
    let savedAll = {};
    try { savedAll = JSON.parse(localStorage.getItem(storageKey)) || {}; } catch (_) { savedAll = {}; }
    if (!savedAll.pages) savedAll = { pages: {} }; // старий формат — ігноруємо
    let lastJson = '';
    let ready = false; // до завершення відновлення не перезаписуємо бекап порожніми полями
    const save = () => {
      if (!ready) return;
      const data = collect(form);
      const json = JSON.stringify(data);
      if (json === lastJson) return;
      lastJson = json;
      try {
        // Тест може мати кілька сторінок — зберігаємо кожну окремо в межах однієї спроби
        savedAll.pages = savedAll.pages || {};
        savedAll.pages[page] = data;
        savedAll.savedAt = Date.now();
        localStorage.setItem(storageKey, JSON.stringify(savedAll));
      } catch (e) {
        console.warn('UU Helper: не вдалося зберегти бекап тесту', e);
      }
    };
    const saveSoon = UUH.debounce(save, 300);

    // Якщо студент почав відповідати до відновлення — відновлюємо негайно
    const onUserInput = (e) => {
      if (!ready && e.isTrusted) finishRestore();
      saveSoon();
    };
    form.addEventListener('input', onUserInput);
    form.addEventListener('change', onUserInput);

    // Редактори в iframe не «спливають» події у форму — підписуємось окремо.
    const hooked = new WeakSet();
    const hookEditors = () => {
      form.querySelectorAll('textarea').forEach((ta) => {
        const ed = editorFor(ta);
        if (ed && !hooked.has(ed.node)) {
          hooked.add(ed.node);
          ['input', 'keyup', 'paste', 'cut'].forEach((ev) => ed.doc.addEventListener(ev, saveSoon));
        }
      });
    };

    // Відновлення: чекаємо, поки ініціалізуються редактори (до ~4 с), потім один раз відновлюємо
    let attempts = 0;
    const tryRestore = () => {
      attempts++;
      hookEditors();
      // поле «Есе» ще без редактора? чекаємо ініціалізацію TinyMCE/Atto
      const editorsPending = [...form.querySelectorAll('.qtype_essay textarea')]
        .some((ta) => !ta.matches('.qtype_essay_plain, .qtype_essay_monospaced') && !editorFor(ta));
      if (!ready && editorsPending && attempts < 8) return setTimeout(tryRestore, 500);
      finishRestore();
    };
    const finishRestore = () => {
      if (ready) return;
      hookEditors();
      const pageData = savedAll.pages?.[page];
      if (pageData) {
        try {
          const count = restore(form, pageData);
          if (count > 0) UUH.toast(`Відновлено збережені відповіді (${count})`, 'ok', 5000);
        } catch (e) {
          console.error('UU Helper: помилка відновлення тесту', e);
        }
      }
      ready = true;
      save();
    };
    setTimeout(tryRestore, 400);

    // Запасний варіант: періодичне збереження + перед закриттям вкладки
    setInterval(() => { hookEditors(); save(); }, 5000);
    window.addEventListener('pagehide', save);
    document.addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && save());
  }

  /* ---------- Плаваючий таймер ---------- */
  const parseSeconds = (text) => {
    const parts = (text.match(/\d+/g) || []).map(Number);
    if (!parts.length) return null;
    return parts.reduce((acc, n) => acc * 60 + n, 0);
  };

  function beep() {
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      const ctx = new Ctx();
      ctx.resume?.();
      [0, 0.35, 0.7].forEach((offset) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = 880;
        gain.gain.setValueAtTime(0.0001, ctx.currentTime + offset);
        gain.gain.exponentialRampToValueAtTime(0.3, ctx.currentTime + offset + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + offset + 0.25);
        osc.connect(gain).connect(ctx.destination);
        osc.start(ctx.currentTime + offset);
        osc.stop(ctx.currentTime + offset + 0.3);
      });
      setTimeout(() => ctx.close(), 1500);
    } catch (_) { /* аудіо недоступне */ }
    navigator.vibrate?.([200, 100, 200]);
  }

  function initFloatingTimer() {
    const source = document.querySelector('#quiz-timer');
    if (!source || document.querySelector('.uu-quiz-timer')) return;
    const timeNode = source.querySelector('#quiz-time-left') || source;

    const value = UUH.el('span', { class: 'uu-quiz-timer__value' });
    const widget = UUH.el('div', { class: 'uu-quiz-timer', role: 'timer', 'aria-live': 'off', title: 'Залишок часу (UU Helper)' }, [
      UUH.el('span', { class: 'uu-quiz-timer__label', text: '⏱' }),
      value
    ]);
    document.body.append(widget);

    let warned = false;
    const sync = () => {
      const text = timeNode.textContent.trim();
      widget.hidden = !text;
      value.textContent = text;
      const secs = parseSeconds(text);
      const danger = secs !== null && secs <= 180;
      widget.classList.toggle('uu-quiz-timer--danger', danger);
      if (danger && !warned && secs > 0) {
        warned = true;
        beep();
        UUH.toast('До кінця тесту менше 3 хвилин!', 'warn', 6000);
      }
    };
    sync();
    new MutationObserver(sync).observe(timeNode, { childList: true, characterData: true, subtree: true });
    // Moodle може оновити таймер, замінивши вузол цілком
    setInterval(sync, 1000);
  }

  UUH.initQuizGuard = () => {
    if (!location.pathname.includes('/mod/quiz/attempt.php')) return;
    try { cleanupOld(); } catch (_) {}

    const attemptId = new URLSearchParams(location.search).get('attempt');
    const form = document.querySelector('#responseform');
    if (attemptId && form) initBackup(form, `${PREFIX}${attemptId}`);
    initFloatingTimer();
  };

  // для тестів
  UUH._quiz = { parseSeconds, questionKey };
})();
