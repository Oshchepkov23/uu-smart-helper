/* Панель налаштувань ⚙ на самому порталі (замість меню розширення на iPad) */
(() => {
  const UUH = window.UUH;
  const ORIGIN = 'https://vo.uu.edu.ua';
  const send = (type, data = {}) => browser.runtime.sendMessage({ type, ...data });
  const TOGGLES = [
    ['darkMode', 'Темна тема', 'Темний фон для порталу'],
    ['cleanMode', 'Чистий портал', 'Ховає «Зараз на сайті» та старі банери'],
    ['keepAlive', 'Захист сесії', 'Не дає порталу «викинути»'],
    ['autoRefresh', 'Автооновлення', 'Оцінки й статус ДЗ без оновлення сторінки']
  ];

  const fmt = new Intl.DateTimeFormat('uk-UA', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const left = (ms) => {
    if (ms <= 0) return 'термін минув';
    const h = Math.floor(ms / 3600000);
    return h < 1 ? `${Math.max(1, Math.round(ms / 60000))} хв` : h < 48 ? `${h} год` : `${Math.floor(h / 24)} дн`;
  };

  async function renderDeadlines(box) {
    box.replaceChildren(UUH.el('p', { class: 'uup-muted', text: 'Завантаження…' }));
    const r = await globalThis.UUDeadlines.load();
    box.replaceChildren();
    if (r.error === 'login') return box.append(UUH.el('p', { class: 'uup-muted', text: 'Увійдіть на портал, щоб бачити дедлайни.' }));
    if (r.error) return box.append(UUH.el('p', { class: 'uup-err', text: 'Не вдалося завантажити. Перевірте інтернет.' }));
    if (!r.events.length) return box.append(UUH.el('p', { class: 'uup-muted', text: 'Найближчих дедлайнів немає 🎉' }));
    const now = Date.now();
    r.events.sort((a, b) => a.time - b.time).slice(0, 8).forEach((e) => {
      const urgent = e.time - now < 86400000;
      box.append(UUH.el('a', { class: 'uup-dl', href: e.url.startsWith(ORIGIN) ? e.url : `${ORIGIN}/calendar/view.php?view=upcoming` }, [
        UUH.el('span', { class: 'uup-dl__name' }, [e.title, urgent ? UUH.el('span', { class: 'uup-badge', text: 'Терміново' }) : null]),
        UUH.el('span', { class: 'uup-dl__meta', text: [e.course, `${fmt.format(new Date(e.time))} · ${left(e.time - now)}`].filter(Boolean).join(' · ') })
      ]));
    });
  }

  async function renderLogin(box) {
    const st = await send('uu:creds-status');
    box.replaceChildren();
    if (st && st.username && !st.invalid) {
      box.append(
        UUH.el('p', { class: 'uup-ok', text: st.paused ? `Збережено для «${st.username}». Пауза після виходу — увійдіть раз вручну.` : `Увімкнено для «${st.username}». Пароль вводити не потрібно.` }),
        UUH.el('button', { type: 'button', class: 'uup-btn', text: 'Забути пароль', onclick: async () => { await send('uu:creds-clear'); renderLogin(box); } })
      );
    } else if (st && st.bookmarklet) {
      box.append(UUH.el('p', { class: 'uup-muted', text: 'У режимі закладки пароль запам’ятовує сам Safari: при вході погодьтесь «Зберегти пароль», далі він підставлятиметься сам.' }));
    } else {
      box.append(UUH.el('p', { class: st && st.invalid ? 'uup-err' : 'uup-muted', text: st && st.invalid
        ? 'Збережений пароль не підійшов. Увійдіть вручну — скрипт запропонує зберегти новий.'
        : 'Увійдіть на портал — після входу з’явиться питання «Входити автоматично?».' }));
    }
  }

  function openPanel() {
    if (document.querySelector('.uup')) return document.querySelector('.uup').remove();
    const toggles = UUH.el('div', { class: 'uup-card' }, [UUH.el('h3', { text: 'Налаштування' })]);
    browser.storage.local.get(TOGGLES.map((t) => t[0])).then((s) => {
      TOGGLES.forEach(([key, title, hint]) => {
        const input = UUH.el('input', { type: 'checkbox', role: 'switch' });
        input.checked = s[key] !== false;
        input.addEventListener('change', () => browser.storage.local.set({ [key]: input.checked }));
        toggles.append(UUH.el('label', { class: 'uup-switch' }, [
          UUH.el('span', { class: 'uup-switch__text' }, [UUH.el('b', { text: title }), UUH.el('small', { text: hint })]),
          input, UUH.el('span', { class: 'uup-switch__track', 'aria-hidden': 'true' })
        ]));
      });
    });
    const scale = UUH.el('select', { class: 'uup-select', 'aria-label': 'Розмір тексту' }, [['normal', 'Звичайний'], ['large', 'Великий'], ['xlarge', 'Дуже великий']].map(([v, t]) => UUH.el('option', { value: v, text: t })));
    browser.storage.local.get('uiScale').then((s) => { scale.value = s.uiScale || 'normal'; });
    scale.addEventListener('change', () => browser.storage.local.set({ uiScale: scale.value }));
    toggles.append(UUH.el('label', { class: 'uup-switch' }, [UUH.el('span', { class: 'uup-switch__text' }, [UUH.el('b', { text: 'Розмір тексту' }), UUH.el('small', { text: 'Портал і вікна помічника' })]), scale]));
    const loginBox = UUH.el('div');
    const dl = UUH.el('div');
    const panel = UUH.el('div', { class: 'uup', role: 'dialog', 'aria-label': 'UU Smart Helper' }, [
      UUH.el('div', { class: 'uup-head' }, [
        UUH.el('b', { text: 'UU Smart Helper' }),
        UUH.el('button', { type: 'button', class: 'uup-x', 'aria-label': 'Закрити', text: '×', onclick: () => panel.remove() })
      ]),
      toggles,
      UUH.el('div', { class: 'uup-card' }, [UUH.el('h3', { text: 'Автовхід' }), loginBox]),
      UUH.el('div', { class: 'uup-card' }, [
        UUH.el('div', { class: 'uup-row' }, [UUH.el('h3', { text: 'Найближчі дедлайни' }),
          UUH.el('button', { type: 'button', class: 'uup-btn uup-btn--sm', text: '↻', 'aria-label': 'Оновити', onclick: () => renderDeadlines(dl) })]),
        dl
      ]),
      UUH.el('div', { class: 'uup-row' }, [
        UUH.el('a', { class: 'uup-btn', href: `${ORIGIN}/my/`, text: 'Особистий кабінет' }),
        UUH.el('a', { class: 'uup-btn', href: `${ORIGIN}/grade/report/overview/index.php`, text: 'Оцінки' })
      ])
    ]);
    document.body.append(panel);
    renderLogin(loginBox);
    renderDeadlines(dl);
  }

  UUH.initPanel = () => {
    if (document.querySelector('.uup-fab')) return;
    document.body.append(UUH.el('button', {
      type: 'button', class: 'uup-fab', 'aria-label': 'Налаштування UU Smart Helper', title: 'UU Smart Helper', text: '⚙',
      onclick: openPanel
    }));
  };
})();
