/* «Мої тести»: картка на головній і в особистому кабінеті + позначки на сторінках курсів. */
(() => {
  const UUH = window.UUH;
  const KEY = 'quizScan';
  const FRESH_MS = 30 * 60 * 1000;

  const STATUS = {
    continue: { label: 'Не завершено — продовжити', cls: 'warn', order: 0 },
    todo: { label: 'Треба пройти', cls: 'todo', order: 1 },
    soon: { label: 'Ще не відкрито', cls: 'muted', order: 2 },
    unknown: { label: 'Перевірте', cls: 'muted', order: 3 },
    done: { label: 'Пройдено', cls: 'ok', order: 4 },
    missed: { label: 'Закрито', cls: 'muted', order: 5 },
    locked: { label: 'Недоступно', cls: 'muted', order: 6 }
  };

  const store = {
    get: async () => (await browser.storage.local.get(KEY))[KEY] || null,
    set: (v) => browser.storage.local.set({ [KEY]: v })
  };

  let running = null;
  async function runScan(onProgress) {
    if (running) return running;
    running = (async () => {
      const r = await globalThis.UUQuizzes.scan({ onProgress });
      if (!r.error) await store.set(r);
      return r;
    })().finally(() => { running = null; });
    return running;
  }
  UUH.getQuizzes = async ({ force = false } = {}) => {
    const cached = await store.get();
    if (!force && cached && Date.now() - cached.at < FRESH_MS) return cached;
    return runScan();
  };

  const fmtDate = (ts) => new Date(ts).toLocaleString('uk-UA', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
  function leftText(ts) {
    const ms = ts - Date.now();
    if (ms <= 0) return 'час минув';
    const h = Math.floor(ms / 3600000);
    if (h < 24) return `залишилось ${h || '<1'} год`;
    return `залишилось ${Math.floor(h / 24)} дн`;
  }

  function sortQuizzes(list) {
    return [...list].sort((a, b) => (STATUS[a.status]?.order ?? 9) - (STATUS[b.status]?.order ?? 9)
      || (a.closeTs || Infinity) - (b.closeTs || Infinity) || a.course.localeCompare(b.course, 'uk'));
  }

  function itemNode(q) {
    const st = STATUS[q.status] || STATUS.unknown;
    const urgent = q.closeTs && q.closeTs - Date.now() < 3 * 86400000 && q.closeTs > Date.now() && ['todo', 'continue'].includes(q.status);
    return UUH.el('li', { class: `uu-quiz uu-quiz--${st.cls}${urgent ? ' uu-quiz--urgent' : ''}` }, [
      UUH.el('a', { class: 'uu-quiz__name', href: q.url || '#' }, q.name),
      UUH.el('div', { class: 'uu-quiz__meta' }, [
        UUH.el('span', { class: `uu-chip uu-chip--${st.cls}` }, st.label + (q.status === 'done' && q.grade ? ` · ${q.grade}` : '')),
        UUH.el('span', { class: 'uu-quiz__course' }, q.course + (q.section ? ` · ${q.section}` : '')),
        q.closeTs && ['todo', 'continue'].includes(q.status)
          ? UUH.el('span', { class: 'uu-quiz__due' }, `до ${fmtDate(q.closeTs)} (${leftText(q.closeTs)})`)
          : q.status === 'soon' && q.closeText ? UUH.el('span', { class: 'uu-quiz__due' }, q.closeText) : null
      ])
    ]);
  }

  /* ---------- Картка на головній / в кабінеті ---------- */
  function buildCard() {
    const box = UUH.el('section', { class: 'uu-quizzes', id: 'uu-quizzes', 'aria-labelledby': 'uu-quizzes-title' });
    const status = UUH.el('p', { class: 'uu-quizzes__status', 'aria-live': 'polite' });
    const body = UUH.el('div', { class: 'uu-quizzes__body' });
    const btn = UUH.el('button', { type: 'button', class: 'uu-tts__btn uu-quizzes__refresh' }, [UUH.svgIcon(UUH.ICONS.search, 18), ' Знайти тести']);
    box.append(
      UUH.el('div', { class: 'uu-quizzes__head' }, [UUH.el('h3', { id: 'uu-quizzes-title' }, 'Мої тести'), btn]),
      status, body
    );

    const render = (r) => {
      body.textContent = '';
      if (!r) { status.textContent = 'Натисніть «Знайти тести» — перевірю всі ваші курси.'; return; }
      if (r.error) { status.textContent = r.error === 'login' ? 'Увійдіть на портал, щоб знайти тести.' : 'Не вдалося перевірити курси. Спробуйте ще раз.'; return; }
      const list = sortQuizzes(r.quizzes || []);
      const active = list.filter((q) => ['continue', 'todo'].includes(q.status));
      const later = list.filter((q) => ['soon', 'unknown'].includes(q.status));
      const rest = list.filter((q) => ['done', 'missed', 'locked'].includes(q.status));
      status.textContent = list.length
        ? `Треба пройти: ${active.length} · усього тестів: ${list.length} · перевірено ${new Date(r.at).toLocaleTimeString('uk-UA', { hour: '2-digit', minute: '2-digit' })}`
        : 'У ваших курсах тестів не знайдено.';
      if (active.length) body.append(UUH.el('ul', { class: 'uu-quizzes__list' }, active.map(itemNode)));
      else if (list.length) body.append(UUH.el('p', { class: 'uu-quizzes__empty' }, 'Усі доступні тести пройдено. 🎉'));
      const only = (r.courses || []).filter((c) => c.onlyTests);
      if (only.length) body.append(UUH.el('p', { class: 'uu-quizzes__note' }, `Лише тести (без завдань): ${only.map((c) => c.name).join('; ')}`));
      if (later.length) body.append(UUH.el('details', { class: 'uu-quizzes__more' }, [UUH.el('summary', {}, `Ще не відкриті / перевірте (${later.length})`), UUH.el('ul', { class: 'uu-quizzes__list' }, later.map(itemNode))]));
      if (rest.length) body.append(UUH.el('details', { class: 'uu-quizzes__more' }, [UUH.el('summary', {}, `Пройдені та закриті (${rest.length})`), UUH.el('ul', { class: 'uu-quizzes__list' }, rest.map(itemNode))]));
    };

    const scanNow = async () => {
      btn.disabled = true;
      const r = await runScan(({ stage, done, total }) => {
        status.textContent = stage === 'courses' ? `Перевіряю курси: ${done} з ${total}…` : `Перевіряю тести: ${done} з ${total}…`;
      });
      btn.disabled = false;
      btn.lastChild.textContent = ' Оновити';
      render(r);
    };
    btn.addEventListener('click', scanNow);
    return { box, render, scanNow, btn };
  }

  async function initCard() {
    if (!(UUH.isDashboard() || UUH.isFrontPage()) || document.getElementById('uu-quizzes')) return;
    if (UUH.isLoggedIn && !UUH.isLoggedIn()) return;
    const main = document.querySelector('#region-main [role="main"], #region-main');
    if (!main) return;
    const card = buildCard();
    const anchor = main.querySelector('.uu-pinned-widget');
    if (anchor) anchor.after(card.box); else main.prepend(card.box);
    const cached = await store.get();
    card.render(cached);
    if (cached) card.btn.lastChild.textContent = ' Оновити';
    if (!cached || Date.now() - cached.at > FRESH_MS) card.scanNow();
  }

  /* ---------- Позначки на сторінці курсу ---------- */
  async function initCourseBadges() {
    if (!/^\/course\/view\.php/.test(location.pathname)) return;
    const lis = [...document.querySelectorAll('li.activity.modtype_quiz, li.activity.quiz')].slice(0, 60);
    if (!lis.length) return;
    const courseName = document.querySelector('.page-header-headings h1, h1')?.textContent.trim() || '';
    const items = lis.map((li) => {
      const a = li.querySelector('a[href*="/mod/quiz/view.php"]');
      return { li, q: { course: courseName, name: '', url: a ? a.href : null, completed: null } };
    });
    let i = 0;
    const worker = async () => {
      while (i < items.length) {
        const it = items[i++];
        let r;
        try { r = await globalThis.UUQuizzes.inspectQuiz(it.q); } catch (_) { continue; }
        const st = STATUS[r.status] || STATUS.unknown;
        const target = it.li.querySelector('.activityinstance') || it.li;
        target.querySelector('.uu-chip')?.remove();
        target.append(UUH.el('span', { class: `uu-chip uu-chip--${st.cls}`, title: r.closeText || '' },
          st.label + (r.status === 'done' && r.grade ? ` · ${r.grade}` : r.closeTs && ['todo', 'continue'].includes(r.status) ? ` · до ${fmtDate(r.closeTs)}` : '')));
      }
    };
    await Promise.all([worker(), worker(), worker()]);
  }

  UUH.initQuizzes = async () => {
    await initCard();
    await initCourseBadges();
  };
})();
