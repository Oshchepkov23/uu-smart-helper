/*
 * Система оновлень на порталі — як у звичайних застосунках, але без примусу:
 *  • кнопка-«пігулка» внизу екрана, поки є нова версія;
 *  • картка «Доступне оновлення» з переліком змін — показується один раз, далі після «Нагадати завтра»;
 *  • якщо оновлення чекає кілька днів або позначене [важливо] — нагадує помітніше;
 *  • покрокове оновлення з прогресом; після оновлення — картка «Що нового».
 */
(() => {
  const UUH = window.UUH;
  const HOUR = 3600 * 1000;
  const DAY = 24 * HOUR;
  const store = browser.storage.local;

  const cmp = (a, b) => {
    const x = String(a || 0).split('.').map(Number), y = String(b || 0).split('.').map(Number);
    for (let i = 0; i < Math.max(x.length, y.length); i++) { const d = (x[i] || 0) - (y[i] || 0); if (d) return d > 0 ? 1 : -1; }
    return 0;
  };
  function h(tag, attrs = {}, kids = []) {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v == null || v === false) continue;
      if (k === 'class') n.className = v;
      else if (k === 'text') n.textContent = v;
      else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
      else n.setAttribute(k, v === true ? '' : v);
    }
    for (const c of [].concat(kids)) if (c != null && c !== false) n.append(c);
    return n;
  }
  const days = (t) => Math.floor((Date.now() - (t || Date.now())) / DAY);
  const plural = (n) => (n % 10 === 1 && n % 100 !== 11 ? 'день' : [2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100) ? 'дні' : 'днів');

  /* ---------- Пігулка внизу екрана ---------- */
  function chip(st, open) {
    document.querySelector('.uu-upc')?.remove();
    const b = h('button', {
      type: 'button',
      class: 'uu-upc' + (st.critical ? ' uu-upc--critical' : ''),
      'aria-label': `Доступне оновлення ${st.latest}. Відкрити`,
      onclick: open
    }, [h('span', { class: 'uu-upc__dot', 'aria-hidden': 'true' }), h('span', { text: `Оновлення ${st.latest}` }), h('b', { text: 'Оновити' })]);
    document.body.append(b);
    return b;
  }

  /* ---------- Картка-діалог (не блокує сайт: клік поза нею = «пізніше») ---------- */
  function shell(onDismiss) {
    document.querySelector('.uu-upd-wrap')?.remove();
    const wrap = h('div', { class: 'uu-upd-wrap' });
    const card = h('section', { class: 'uu-upd2', role: 'dialog', 'aria-modal': 'false', 'aria-labelledby': 'uu-upd2-title', tabindex: '-1' });
    const close = () => { wrap.remove(); document.removeEventListener('keydown', esc); };
    const esc = (e) => { if (e.key === 'Escape') { onDismiss?.(); close(); } };
    wrap.addEventListener('click', (e) => { if (e.target === wrap) { onDismiss?.(); close(); } });
    document.addEventListener('keydown', esc);
    card.append(h('button', { type: 'button', class: 'uu-upd2__x', 'aria-label': 'Закрити', text: '✕', onclick: () => { onDismiss?.(); close(); } }));
    wrap.append(card);
    document.body.append(wrap);
    setTimeout(() => card.focus(), 30);
    return { wrap, card, close };
  }

  function notesBlock(st, heading = 'Що нового') {
    const items = st.items?.length ? st.items : [];
    return [
      st.title ? h('p', { class: 'uu-upd2__lead', text: st.title }) : null,
      items.length ? h('h3', { class: 'uu-upd2__h', text: heading }) : null,
      items.length ? h('ul', { class: 'uu-upd2__list' }, items.map((t) => h('li', { text: t }))) : null
    ];
  }

  // Windows: через 4 дні оновлення встановлюється само (Планувальник завдань) — чесно попереджаємо
  const AUTO_DAYS = 4;
  function autoNote(st, waited) {
    if (st.autoOn) return h('p', { class: 'uu-upd2__auto' }, `🔒 Версія ${st.latest} уже працює — її ввімкнуло автооновлення. Оновіть сам скрипт, щоб вона завантажувалась одразу.`);
    if (!['windows', 'userscript', 'bookmarklet'].includes(st.mode)) return null;
    const left = AUTO_DAYS - waited;
    const win = st.mode === 'windows';
    return h('p', { class: 'uu-upd2__auto' }, [
      h('span', { 'aria-hidden': 'true', text: '🔒 ' }),
      left >= 1
        ? (win ? `Якщо не оновити, через ${left} ${plural(left)} оновлення встановиться автоматично — заради безпеки.`
          : `Якщо не оновити, через ${left} ${plural(left)} нова версія вмикатиметься автоматично — заради безпеки.`)
        : (win ? 'Оновлення чекає понад 4 дні — найближчим часом воно встановиться автоматично заради безпеки.'
          : 'Оновлення чекає понад 4 дні — з наступного відкриття сторінки нова версія ввімкнеться автоматично.')
    ]);
  }

  function offerCard(st) {
    // важливе оновлення відкладається не більше ніж на годину
    const snooze = (ms) => store.set({ uuUpdSnooze: { v: st.latest, until: Date.now() + (st.critical ? Math.min(ms, HOUR) : ms) } });
    const { card, close } = shell(() => snooze(4 * HOUR));
    const waited = days(st.firstSeen);
    card.classList.toggle('uu-upd2--critical', !!st.critical);
    card.append(
      h('div', { class: 'uu-upd2__top' }, [
        h('div', { class: 'uu-upd2__icon', 'aria-hidden': 'true', text: '⬆' }),
        h('div', {}, [
          h('div', { class: 'uu-upd2__eyebrow', text: st.critical ? 'Важливе оновлення' : 'Доступне оновлення' }),
          h('h2', { id: 'uu-upd2-title', class: 'uu-upd2__title', text: `UU Smart Helper ${st.latest}` }),
          h('div', { class: 'uu-upd2__ver' }, [h('span', { text: st.current }), ' → ', h('b', { text: st.latest })])
        ])
      ]),
      ...notesBlock(st),
      waited >= 2 ? h('p', { class: 'uu-upd2__wait', text: `⏳ Оновлення чекає вже ${waited} ${plural(waited)}.` }) : null,
      autoNote(st, waited),
      h('p', { class: 'uu-upd2__meta', text: '⏱ Близько 10 секунд · налаштування, вхід та історія чатів збережуться' })
    );
    const body = h('div', { class: 'uu-upd2__actions' }, [
      h('button', { type: 'button', class: 'uu-upd2__btn uu-upd2__btn--primary', text: 'Оновити зараз', onclick: () => install(st, card) }),
      h('button', { type: 'button', class: 'uu-upd2__btn', text: st.critical ? 'Нагадати пізніше' : 'Нагадати завтра', onclick: () => { snooze(DAY); close(); const c = document.querySelector('.uu-upc'); if (c) { c.classList.remove('uu-upc--nudge'); void c.offsetWidth; c.classList.add('uu-upc--nudge'); } } })
    ]);
    card.append(body);
  }

  /* ---------- Встановлення з кроками ---------- */
  function steps(list) {
    const ol = h('ol', { class: 'uu-upd2__steps' });
    const lis = list.map(([title, hint]) => h('li', {}, [h('span', { class: 'uu-upd2__mark', 'aria-hidden': 'true' }), h('div', {}, [h('b', { text: title }), hint ? h('div', { class: 'uu-upd2__hint', text: hint }) : null])]));
    ol.append(...lis);
    const set = (i) => lis.forEach((li, k) => { li.className = k < i ? 'is-done' : k === i ? 'is-active' : ''; });
    set(0);
    return { ol, set };
  }

  function install(st, card) {
    for (const n of [...card.children]) if (!n.classList.contains('uu-upd2__x') && !n.classList.contains('uu-upd2__top')) n.remove();
    const status = h('p', { class: 'uu-upd2__meta', 'aria-live': 'polite' });
    const bar = h('div', { class: 'uu-upd2__bar' }, [h('i')]);
    const actions = h('div', { class: 'uu-upd2__actions' });

    if (st.mode === 'windows') {
      const s = steps([
        ['Підтвердіть запуск', 'Браузер спитає «Відкрити Windows PowerShell?» — натисніть «Відкрити». Галочка «Завжди дозволяти» — і наступного разу питати не буде.'],
        ['Завантаження та встановлення', 'Нова версія з GitHub замінює файли розширення.'],
        ['Перезапуск', 'Розширення перезапуститься само.']
      ]);
      card.append(s.ol, bar, status, actions);
      browser.runtime.sendMessage({ type: 'uu:update-start' }).catch(() => {});
      const a = h('a', { href: 'uuhelper://update', style: 'display:none' });
      document.body.append(a); a.click(); a.remove();
      const t0 = Date.now();
      const timer = setInterval(() => {
        let alive = true;
        try { alive = !!(globalThis.chrome?.runtime?.id || browser.runtime?.id); } catch (_) { alive = false; }
        const sec = (Date.now() - t0) / 1000;
        if (!alive) {
          clearInterval(timer);
          s.set(3); bar.classList.add('is-full');
          document.querySelector('.uu-upc')?.remove();
          status.textContent = `Готово! Встановлено версію ${st.latest}.`;
          actions.replaceChildren(h('button', { type: 'button', class: 'uu-upd2__btn uu-upd2__btn--primary', text: 'Оновити сторінку', onclick: () => location.reload() }));
          actions.firstChild.focus();
          return;
        }
        if (sec > 6) s.set(1);
        if (sec > 60) {
          clearInterval(timer);
          bar.classList.add('is-stopped');
          status.textContent = 'Автоматично не вийшло — так буває, якщо розширення ставили старим інсталятором. Запустіть інсталятор один раз, далі оновлення будуть в один клік.';
          actions.replaceChildren(
            h('a', { class: 'uu-upd2__btn uu-upd2__btn--primary', href: st.batUrl, target: '_blank', rel: 'noopener', text: 'Завантажити інсталятор' }),
            h('button', { type: 'button', class: 'uu-upd2__btn', text: 'Спробувати ще раз', onclick: () => install(st, card) })
          );
        }
      }, 1000);
      return;
    }

    if (st.mode === 'userscript') {
      const s = steps([
        ['Відкрийте нову версію', 'Натисніть кнопку нижче — відкриється файл скрипту.'],
        ['«аА» → Userscripts → Update', 'У Safari торкніться «аА» в адресному рядку й оновіть скрипт.'],
        ['Поверніться й оновіть сторінку', 'Версія в ⚙ має стати ' + st.latest + '.']
      ]);
      card.append(s.ol, actions);
      actions.append(
        h('a', { class: 'uu-upd2__btn uu-upd2__btn--primary', href: st.userscriptUrl, target: '_blank', rel: 'noopener', text: 'Відкрити нову версію', onclick: () => setTimeout(() => s.set(1), 300) }),
        h('button', { type: 'button', class: 'uu-upd2__btn', text: 'Я оновив — перезавантажити', onclick: () => location.reload() })
      );
      return;
    }

    card.append(h('p', { class: 'uu-upd2__meta', text: st.mode === 'bookmarklet' ? 'Відкрийте інструкцію й замініть адресу закладки «UU» новим кодом.' : 'Завантажте нову версію за інструкцією — налаштування збережуться.' }), actions);
    actions.append(h('a', { class: 'uu-upd2__btn uu-upd2__btn--primary', href: st.readmeUrl, target: '_blank', rel: 'noopener', text: 'Відкрити інструкцію' }));
  }

  /* ---------- Після оновлення: «Що нового» ---------- */
  function whatsNew(version, rel) {
    const { card, close } = shell();
    card.classList.add('uu-upd2--done');
    card.append(
      h('div', { class: 'uu-upd2__top' }, [
        h('div', { class: 'uu-upd2__icon', 'aria-hidden': 'true', text: '✨' }),
        h('div', {}, [
          h('div', { class: 'uu-upd2__eyebrow', text: 'Оновлено' }),
          h('h2', { id: 'uu-upd2-title', class: 'uu-upd2__title', text: `UU Smart Helper ${version}` })
        ])
      ]),
      ...notesBlock(rel || {}, 'Що змінилось'),
      h('div', { class: 'uu-upd2__actions' }, [h('button', { type: 'button', class: 'uu-upd2__btn uu-upd2__btn--primary', text: 'Чудово', onclick: close })])
    );
  }

  UUH.initUpdate = async () => {
    if (window.top !== window) return;
    const st = await browser.runtime.sendMessage({ type: 'uu:update-status' }).catch(() => null);
    if (!st) return;
    const saved = await store.get(['uuLastVersion', 'uuUpdSnooze', 'uuUpdate', 'uuUpdatedTo']);

    // Щойно оновились — показуємо, що змінилось (один раз)
    if (saved.uuLastVersion && cmp(st.current, saved.uuLastVersion) > 0) {
      const rel = saved.uuUpdate?.latest === st.current ? saved.uuUpdate : null;
      whatsNew(st.current, rel);
    }
    if (saved.uuLastVersion !== st.current) await store.set({ uuLastVersion: st.current });
    if (saved.uuUpdatedTo) store.remove('uuUpdatedTo');

    // iPad: нову версію ввімкнуло автооновлення, але сам скрипт у Userscripts ще старий
    const auto = window.__uuAutoNext && window.__uuAutoNext.to ? window.__uuAutoNext : null;
    if (auto && cmp(auto.to, auto.from) > 0) {
      const st2 = { ...st, available: true, current: auto.from, latest: st.current, firstSeen: 0, autoOn: true };
      chip(st2, () => offerCard(st2));
      const shown = (await store.get('uuAutoToast')).uuAutoToast || 0;
      if (Date.now() - shown > DAY) {
        UUH.toast?.(`🔒 Увімкнено нову версію ${st.current} автоматично (безпека). Оновіть скрипт, щоб сторінки відкривались швидше.`, 'info', 8000);
        store.set({ uuAutoToast: Date.now() });
      }
      return;
    }

    if (!st.available || st.busy) return;
    const open = () => offerCard(st);
    chip(st, open);
    if (document.querySelector('.uu-upd-wrap')) return; // уже показали «Що нового»
    const sn = saved.uuUpdSnooze;
    const snoozed = sn && sn.v === st.latest && Date.now() < sn.until;
    if (!snoozed) open();
    else if (days(st.firstSeen) >= 3) document.querySelector('.uu-upc')?.classList.add('uu-upc--nudge');
  };
})();
