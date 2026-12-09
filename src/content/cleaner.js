/* Модуль 2. «Чистий портал», темна тема, мобільна адаптація. */
(() => {
  const UUH = window.UUH;
  const root = document.documentElement;
  const OLD_YEARS = /\b20(1[4-9]|20)\b/;
  const NEW_YEARS = /\b20(2[1-9]|3\d)\b/;
  const SIDE_REGIONS = '#block-region-side-pre, #block-region-side-post, [data-region="blocks-column"]';
  const ONLINE_TITLES = ['зараз на сайті', 'сейчас на сайте', 'online users'];

  // «Зараз на сайті»: імен інших людей розширення не показує — лише їхню кількість
  function onlineOnlyCount(block) {
    block.classList.add('uu-clutter', 'uu-online');
    if (block.querySelector('.uu-online-count')) return;
    const txt = block.textContent || '';
    const m = txt.match(/(?:хвилин|минут|minutes)[^\d]{0,6}([\d\s\u00a0]+)/i);
    const n = m ? m[1].replace(/\D/g, '') : String(block.querySelectorAll('li').length || '');
    const host = block.querySelector('.card-body') || block.querySelector('.content') || block;
    const title = host.querySelector(':scope > .card-title, :scope > h2, :scope > h3, :scope > h5, :scope > .header');
    const line = UUH.el('p', { class: 'uu-online-count', text: `👥 ${n || '—'} користувачів (імена приховано)` });
    if (title) title.after(line); else host.prepend(line);
    hideOnlineNames(block);
  }
  function hideOnlineNames(block) {
    const host = block.querySelector('.card-body') || block.querySelector('.content') || block;
    for (const el of host.children) {
      if (el.matches('.uu-online-count, .card-title, h2, h3, h5, .header')) continue;
      el.classList.add('uu-online-hide');
    }
  }

  function markClutter() {
    document.querySelectorAll('.block_online_users').forEach(onlineOnlyCount);
    document.querySelectorAll('.uu-online').forEach(hideOnlineNames); // якщо блок оновився
    document.querySelectorAll('.block').forEach((block) => {
      const title = block.querySelector('.card-title, .header .title h2, .header h2, h5, h2, h3, .title');
      const text = UUH.normalize(title?.textContent);
      if (text && ONLINE_TITLES.some((t) => text.includes(t))) onlineOnlyCount(block);
    });

    // Застарілі банери/інструкції 2014–2020 — лише на головній
    if (UUH.isFrontPage()) {
      document.querySelectorAll('#region-main .mod_label, #region-main .activity.label, #region-main .modtype_label, #region-main li.label').forEach((label) => {
        const text = label.textContent || '';
        if (OLD_YEARS.test(text) && !NEW_YEARS.test(text)) label.classList.add('uu-clutter');
      });
    }
  }

  const hiddenCount = () => document.querySelectorAll('.uu-clutter').length;
  function applyClean(enabled, fromClick) {
    root.classList.toggle('uu-clean-mode', enabled);
    const btn = document.querySelector('.uu-clean-toggle');
    if (!btn) return;
    const n = hiddenCount();
    // на сторінці нічого не сховано — кнопка лише плутає
    btn.hidden = n === 0;
    btn.replaceChildren(
      UUH.svgIcon(enabled ? UUH.ICONS.eye : UUH.ICONS.eyeOff, 16),
      UUH.el('span', { text: enabled ? `Сховано зайве (${n}) · показати` : 'Знову сховати зайве' })
    );
    btn.title = enabled
      ? `UU Helper сховав ${n} зайвих блоків: «Зараз на сайті» (лише кількість, без імен) та старі оголошення 2014–2020 рр. Натисніть, щоб їх показати.`
      : 'Сховати «Зараз на сайті» та старі оголошення.';
    btn.setAttribute('aria-pressed', String(enabled));
    if (fromClick && !enabled && n) {
      // показуємо, ЩО саме з’явилося і де
      const first = [...document.querySelectorAll('.uu-clutter')].find((e) => e.offsetParent !== null);
      document.querySelectorAll('.uu-clutter').forEach((e) => { e.classList.add('uu-reveal'); setTimeout(() => e.classList.remove('uu-reveal'), 2600); });
      first?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      UUH.toast(`Показано ${n} сховані блоки (підсвічені жовтим). ${first ? '' : 'На вузькому екрані бічні блоки — під кнопкою ☰ внизу.'}`, 'ok', 5000);
    }
  }

  function addHeaderToggle() {
    if (document.querySelector('.uu-clean-toggle')) return;
    if (document.querySelector('form#login input[name="password"]')) return; // на сторінці входу не потрібна
    const btn = UUH.el('button', {
      type: 'button',
      class: 'uu-clean-toggle',
      title: 'UU Helper: режим «Чистий портал»',
      onclick: async () => {
        const { cleanMode } = await browser.storage.local.get('cleanMode');
        const next = cleanMode === false;
        applyClean(next, true);
        await browser.storage.local.set({ cleanMode: next });
      }
    });
    // Moodle 3.8 + Adaptable: верхня смуга #above-header з меню користувача; далі — Moodle 4.x і загальні варіанти
    const userMenu = document.querySelector(
      '#above-header .usermenu, #above-header .dropdown.usermenu, .usermenu-container, #usernavigation, .navbar .usermenu'
    );
    const host =
      document.querySelector('#usernavigation') ||
      document.querySelector('.navbar-nav.ml-auto, .navbar-nav.ms-auto') ||
      document.querySelector('#above-header .navbar-nav, #main-navbar, header .navbar, nav.navbar, #header');
    if (userMenu && userMenu.parentElement && userMenu.id !== 'usernavigation') userMenu.before(btn);
    else if (host) host.prepend(btn);
    else {
      btn.classList.add('uu-clean-toggle--floating');
      document.body.append(btn);
    }
  }

  function applyDark(enabled) {
    root.classList.toggle('uu-dark-mode', enabled);
    try { localStorage.setItem('uu_dark_hint', enabled ? '1' : '0'); } catch (_) {}
  }

  /* Обгортка таблиць для горизонтального скролу (на всіх екранах — шкоди немає). */
  function wrapTables() {
    document.querySelectorAll('table.generaltable, table.user-grade, table.flexible, table.quizattemptsummary').forEach((table) => {
      if (table.parentElement?.classList.contains('uu-table-scroll')) return;
      const wrap = UUH.el('div', { class: 'uu-table-scroll' });
      table.before(wrap);
      wrap.append(table);
    });
  }

  /* Мобільний режим: бічні колонки блоків ховаються, лишається кнопка виклику. */
  function setupMobileBlocks() {
    if (document.querySelector('.uu-blocks-fab')) return;
    const regions = document.querySelectorAll(SIDE_REGIONS);
    if (!regions.length) return;
    const fab = UUH.el('button', {
      type: 'button',
      class: 'uu-blocks-fab',
      title: 'Показати / сховати бічні блоки',
      'aria-label': 'Показати або сховати бічні блоки',
      onclick: () => {
        const open = root.classList.toggle('uu-blocks-open');
        fab.setAttribute('aria-expanded', String(open));
      }
    }, [UUH.svgIcon(UUH.ICONS.panel, 22)]);
    fab.setAttribute('aria-expanded', 'false');
    document.body.append(fab);
  }

  UUH.initCleaner = async () => {
    const { cleanMode, darkMode, uiScale } = await browser.storage.local.get(['cleanMode', 'darkMode', 'uiScale']);
    applyScale(uiScale);
    browser.storage.onChanged.addListener((ch) => { if (ch.uiScale) applyScale(ch.uiScale.newValue); });
    markClutter();
    addHeaderToggle();
    applyClean(cleanMode !== false);
    applyDark(darkMode !== false);
    wrapTables();
    setupMobileBlocks();

    UUH.observe(() => {
      markClutter();
      const b = document.querySelector('.uu-clean-toggle');
      if (b && b.hidden && hiddenCount()) applyClean(root.classList.contains('uu-clean-mode'));
      wrapTables();
    }, 400);
  };

  // Розмір тексту для слабкого зору: звичайний / великий / дуже великий
  function applyScale(v) {
    if (v === 'large' || v === 'xlarge') root.dataset.uuScale = v; else delete root.dataset.uuScale;
  }
  UUH.applyScale = applyScale;
  UUH.applyClean = applyClean;
  UUH.applyDark = applyDark;
})();
