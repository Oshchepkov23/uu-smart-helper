/* Модуль 3. «Обрані» курси та миттєвий пошук по категоріях (філії, кафедри, групи). */
(() => {
  const UUH = window.UUH;
  let pinned = [];

  const courseIdFromHref = (href) => {
    try {
      const url = new URL(href, location.origin);
      if (url.origin !== location.origin || !url.pathname.endsWith('/course/view.php')) return null;
      return url.searchParams.get('id');
    } catch (_) {
      return null;
    }
  };

  const isPinned = (id) => pinned.some((c) => c.id === id);

  async function togglePin(course) {
    const { pinnedCourses = [] } = await browser.storage.local.get('pinnedCourses');
    const next = pinnedCourses.some((c) => c.id === course.id)
      ? pinnedCourses.filter((c) => c.id !== course.id)
      : [...pinnedCourses, course];
    await browser.storage.local.set({ pinnedCourses: next });
  }

  function cleanTitle(link) {
    // Беремо видимий текст без службових підписів Moodle (sr-only тощо)
    const clone = link.cloneNode(true);
    clone.querySelectorAll('.sr-only, .visually-hidden, .accesshide, .uu-star-btn').forEach((n) => n.remove());
    return clone.textContent.replace(/\s+/g, ' ').trim();
  }

  function renderStars() {
    document.querySelectorAll('a[href*="/course/view.php?id="]').forEach((link) => {
      if (link.dataset.uuProcessed || link.closest('.uu-pinned-widget, .breadcrumb, nav.navbar, .uu-clean-toggle')) return;
      const id = courseIdFromHref(link.href);
      // Пропускаємо посилання на розділи (#section-3) та посилання-картинки
      if (!id || new URL(link.href).hash) return;
      const title = cleanTitle(link);
      if (!title || title.length < 2) return;
      link.dataset.uuProcessed = '1';

      const btn = UUH.el('button', {
        type: 'button',
        class: 'uu-star-btn',
        dataset: { courseId: id },
        onclick: (e) => {
          e.preventDefault();
          e.stopPropagation();
          togglePin({ id, title, url: `${location.origin}/course/view.php?id=${id}` });
        }
      });
      updateStar(btn);
      link.after(btn);
    });
  }

  function updateStar(btn) {
    const active = isPinned(btn.dataset.courseId);
    btn.textContent = active ? '★' : '☆';
    btn.classList.toggle('active', active);
    btn.title = active ? 'Відкріпити курс' : 'Закріпити курс зверху';
    btn.setAttribute('aria-label', btn.title);
    btn.setAttribute('aria-pressed', String(active));
  }

  function renderWidget() {
    if (!(UUH.isFrontPage() || UUH.isDashboard())) return;
    document.querySelector('.uu-pinned-widget')?.remove();
    if (!pinned.length) return;

    const main = document.querySelector('#region-main') || document.querySelector('[role="main"]');
    if (!main) return;

    const grid = UUH.el('div', { class: 'uu-pinned-grid' },
      pinned.map((c) =>
        UUH.el('div', { class: 'uu-pinned-card' }, [
          UUH.el('a', { href: c.url, class: 'uu-pinned-link', text: c.title }),
          UUH.el('button', {
            type: 'button',
            class: 'uu-pinned-remove',
            title: 'Відкріпити',
            'aria-label': `Відкріпити ${c.title}`,
            text: '×',
            onclick: () => togglePin(c)
          })
        ])
      )
    );
    const widget = UUH.el('section', { class: 'uu-pinned-widget', 'aria-label': 'Мої закріплені дисципліни' }, [
      UUH.el('h3', { text: '★ Мої закріплені дисципліни' }),
      grid
    ]);
    main.prepend(widget);
  }

  /* ---------- Пошук по дереву категорій ---------- */
  function setupCategorySearch() {
    const tree = document.querySelector('.course_category_tree');
    if (!tree || document.querySelector('.uu-cat-search')) return;

    const input = UUH.el('input', {
      type: 'search',
      class: 'uu-cat-search__input',
      placeholder: 'Швидкий пошук філії, кафедри або групи...',
      'aria-label': 'Швидкий пошук філії, кафедри або групи',
      autocomplete: 'off'
    });
    const counter = UUH.el('span', { class: 'uu-cat-search__count', 'aria-live': 'polite' });
    const box = UUH.el('div', { class: 'uu-cat-search' }, [UUH.svgIcon(UUH.ICONS.search, 18), input, counter]);
    tree.before(box);

    let expandedAll = false;
    const expandAll = () => {
      if (expandedAll) return;
      expandedAll = true;
      // Moodle довантажує згорнуті гілки по кліку на «Розгорнути все»
      const link = tree.querySelector('.collapsible-actions .collapseexpand');
      if (link && !link.classList.contains('collapse-all')) link.click();
    };

    const run = UUH.debounce(() => {
      const q = UUH.normalize(input.value);
      const cats = tree.querySelectorAll('.category');
      const courses = tree.querySelectorAll('.coursebox, .course');
      tree.classList.toggle('uu-searching', !!q);
      if (!q) {
        tree.querySelectorAll('.uu-hidden').forEach((n) => n.classList.remove('uu-hidden'));
        tree.querySelectorAll('.uu-match').forEach((n) => n.classList.remove('uu-match'));
        counter.textContent = '';
        return;
      }
      expandAll();

      let hits = 0;
      const nameOf = (node) =>
        node.querySelector(':scope > .info .categoryname, :scope > .info .coursename, :scope > .info a, :scope > .info')?.textContent || '';

      cats.forEach((c) => c.classList.add('uu-hidden'));
      courses.forEach((c) => c.classList.add('uu-hidden'));
      tree.querySelectorAll('.uu-match').forEach((n) => n.classList.remove('uu-match'));

      const reveal = (node) => {
        // показуємо всіх предків і розгортаємо їх
        let p = node;
        while (p && p !== tree) {
          if (p.classList?.contains('category') || p.classList?.contains('coursebox') || p.classList?.contains('course')) {
            p.classList.remove('uu-hidden');
          }
          if (p.classList?.contains('category') && p !== node) {
            p.classList.remove('collapsed');
            p.setAttribute?.('aria-expanded', 'true');
          }
          p = p.parentElement;
        }
      };

      [...cats, ...courses].forEach((node) => {
        if (UUH.fuzzyMatch(input.value, nameOf(node))) {
          hits++;
          node.classList.add('uu-match');
          reveal(node);
          // нащадки збігу теж видимі
          node.querySelectorAll('.category, .coursebox, .course').forEach((d) => d.classList.remove('uu-hidden'));
        }
      });
      counter.textContent = hits ? `Знайдено: ${hits}` : 'Нічого не знайдено';
    }, 150);

    input.addEventListener('input', run);
    // повторний прогін, коли Moodle довантажить гілки
    new MutationObserver(UUH.debounce(() => input.value && run(), 200)).observe(tree, { childList: true, subtree: true });
  }

  UUH.initCourses = async () => {
    ({ pinnedCourses: pinned = [] } = await browser.storage.local.get('pinnedCourses'));
    renderWidget();
    renderStars();
    setupCategorySearch();
    UUH.observe(() => {
      renderStars();
      setupCategorySearch();
    }, 300);
  };

  UUH.onPinnedChanged = (value) => {
    pinned = value || [];
    renderWidget();
    document.querySelectorAll('.uu-star-btn').forEach(updateStar);
  };
})();
