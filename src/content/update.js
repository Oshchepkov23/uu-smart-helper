/* Банер «Вийшла нова версія» на порталі + оновлення в один клік (Windows) */
(() => {
  const UUH = window.UUH;
  const DAY = 24 * 60 * 60 * 1000;

  function node(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text) n.textContent = text;
    return n;
  }
  function button(text, primary, onClick) {
    const b = node('button', 'uu-upd__btn' + (primary ? ' uu-upd__btn--primary' : ''), text);
    b.type = 'button';
    b.addEventListener('click', onClick);
    return b;
  }
  function link(text, href, primary) {
    const a = node('a', 'uu-upd__btn' + (primary ? ' uu-upd__btn--primary' : ''), text);
    a.href = href;
    a.target = '_blank';
    a.rel = 'noopener';
    return a;
  }

  function showBanner(st) {
    document.querySelector('.uu-upd')?.remove();
    const box = node('section', 'uu-upd');
    box.setAttribute('role', 'region');
    box.setAttribute('aria-label', 'Оновлення UU Smart Helper');
    const title = node('h2', 'uu-upd__title', `Вийшла нова версія UU Smart Helper — ${st.latest}`);
    const sub = node('p', 'uu-upd__text', `У вас зараз ${st.current}.` + (st.notes ? ` Що нового: ${st.notes}` : ''));
    const msg = node('p', 'uu-upd__text uu-upd__msg');
    msg.setAttribute('aria-live', 'polite');
    const row = node('div', 'uu-upd__row');
    const later = button('Пізніше', false, async () => {
      box.remove();
      await browser.storage.local.set({ uuUpdateDismissed: { v: st.latest, at: Date.now() } });
    });
    box.append(title, sub, msg, row);

    if (st.mode === 'windows') {
      const go = button('Оновити зараз', true, () => {
        go.disabled = true;
        msg.textContent = 'Браузер спитає «Відкрити Windows PowerShell?» — натисніть «Відкрити». ' +
          'Поставте галочку «Завжди дозволяти», і наступного разу питати не буде. Оновлення займе кілька секунд…';
        browser.runtime.sendMessage({ type: 'uu:update-start' }).catch(() => {});
        const a = document.createElement('a');
        a.href = 'uuhelper://update';
        a.style.display = 'none';
        document.body.append(a);
        a.click();
        a.remove();
        watch(box, msg, row, st);
      });
      row.append(go, later);
    } else if (st.mode === 'userscript') {
      msg.textContent = 'Натисніть «Оновити» — відкриється нова версія скрипту. Торкніться «аА» → Userscripts → Update (або Install).';
      row.append(link('Оновити', st.userscriptUrl, true), later);
    } else if (st.mode === 'bookmarklet') {
      msg.textContent = 'Відкрийте інструкцію і замініть адресу закладки «UU» новим кодом.';
      row.append(link('Інструкція', st.readmeUrl, true), later);
    } else {
      msg.textContent = 'Завантажте нову версію за інструкцією (налаштування збережуться).';
      row.append(link('Інструкція', st.readmeUrl, true), later);
    }
    document.body.append(box);
  }

  /* Після перезапуску розширення цей скрипт «від’єднується» (runtime.id зникає) — значить, оновилось. */
  function watch(box, msg, row, st) {
    const started = Date.now();
    const t = setInterval(() => {
      let alive = true;
      try { alive = !!(globalThis.chrome?.runtime?.id || browser.runtime?.id); } catch (_) { alive = false; }
      if (!alive) {
        clearInterval(t);
        msg.textContent = `Готово! Встановлено версію ${st.latest}. Оновіть сторінку, щоб усе запрацювало.`;
        row.replaceChildren(button('Оновити сторінку (F5)', true, () => location.reload()));
        box.classList.add('uu-upd--done');
        return;
      }
      if (Date.now() - started > 45000) {
        clearInterval(t);
        msg.textContent = 'Не вийшло автоматично. Так буває, якщо розширення встановлене старим інсталятором. ' +
          'Завантажте інсталятор і запустіть його один раз — далі оновлення будуть в один клік.';
        row.replaceChildren(link('Завантажити інсталятор (.bat)', st.batUrl, true),
          button('Закрити', false, () => box.remove()));
      }
    }, 1500);
  }

  UUH.initUpdate = async () => {
    if (window.top !== window) return;
    const { uuUpdatedTo, uuUpdateDismissed } = await browser.storage.local.get(['uuUpdatedTo', 'uuUpdateDismissed']);
    if (uuUpdatedTo && Date.now() - uuUpdatedTo.at < 30 * 60 * 1000) {
      UUH.toast?.(`UU Smart Helper оновлено до версії ${uuUpdatedTo.to}`, 'ok', 6000);
      await browser.storage.local.remove('uuUpdatedTo');
    }
    const st = await browser.runtime.sendMessage({ type: 'uu:update-status' });
    if (!st || !st.available || st.busy) return;
    if (uuUpdateDismissed && uuUpdateDismissed.v === st.latest && Date.now() - uuUpdateDismissed.at < DAY) return;
    showBanner(st);
  };
})();
