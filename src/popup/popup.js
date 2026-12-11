/* Модуль 4. Popup: перемикачі + трекер дедлайнів. */
const ORIGIN = UU_CONST.ORIGIN;
const ORIGINS = { origins: [`${ORIGIN}/*`] };
const DAY_MS = 24 * 60 * 60 * 1000;
const $ = (sel) => document.querySelector(sel);

/* ---------- Перемикачі ---------- */
async function initScale() {
  const sel = $('#ui-scale');
  if (!sel) return;
  sel.value = (await browser.storage.local.get('uiScale')).uiScale || 'normal';
  sel.addEventListener('change', () => browser.storage.local.set({ uiScale: sel.value }));
}

async function initToggles() {
  const keys = ['darkMode', 'cleanMode', 'keepAlive', 'autoRefresh'];
  const stored = await browser.storage.local.get(keys);
  const settings = { ...UU_CONST.DEFAULTS, ...stored };
  document.documentElement.classList.toggle('dark', !!settings.darkMode);

  document.querySelectorAll('input[data-key]').forEach((input) => {
    const key = input.dataset.key;
    input.checked = !!settings[key];
    input.setAttribute('aria-checked', String(input.checked));
    input.addEventListener('change', async () => {
      const value = input.checked;
      input.setAttribute('aria-checked', String(value));
      await browser.storage.local.set({ [key]: value });
      if (key === 'darkMode') document.documentElement.classList.toggle('dark', value);
      notifyActiveTab(key, value);
    });
  });
}

/* «На сайтах, куди веде портал»: потрібен необов’язковий доступ до всіх сайтів (запитуємо лише за згодою). */
async function initFollowLinks() {
  const input = $('#follow-links');
  if (!input || !browser.permissions) { if (input) input.closest('label').hidden = true; return; }
  const ALL = { origins: ['<all_urls>'] };
  const { followLinks } = await browser.storage.local.get('followLinks');
  input.checked = followLinks !== false && (await browser.permissions.contains(ALL));
  input.addEventListener('change', async () => {
    if (input.checked) {
      let ok = false;
      try { ok = await browser.permissions.request(ALL); } catch (_) {}
      input.checked = ok;
      await browser.storage.local.set({ followLinks: ok });
    } else {
      await browser.storage.local.set({ followLinks: false });
      try { await browser.permissions.remove(ALL); } catch (_) {}
    }
    input.setAttribute('aria-checked', String(input.checked));
  });
}

/* Миттєве застосування в активній вкладці (storage.onChanged теж оновить решту вкладок). */
async function notifyActiveTab(key, value) {
  try {
    const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
    if (tab?.id !== undefined) await browser.tabs.sendMessage(tab.id, { type: 'uu:setting', key, value });
  } catch (_) {
    /* активна вкладка — не портал, це нормально */
  }
}

/* ---------- Доступ до сайту (Firefox MV3 видає host-доступ лише за згодою) ---------- */
async function ensurePermission() {
  if (!browser.permissions?.contains) return true;
  const granted = await browser.permissions.contains(ORIGINS);
  $('#perm-banner').hidden = granted;
  if (!granted) {
    $('#perm-btn').onclick = async () => {
      const ok = await browser.permissions.request(ORIGINS);
      if (ok) {
        $('#perm-banner').hidden = true;
        loadDeadlines();
      }
    };
  }
  return granted;
}

/* ---------- Дедлайни ---------- */
const fmtDate = new Intl.DateTimeFormat('uk-UA', {
  weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit'
});

function timeLeft(ms) {
  if (ms <= 0) return 'термін минув';
  const h = Math.floor(ms / 3600000);
  if (h < 1) return `${Math.max(1, Math.round(ms / 60000))} хв`;
  if (h < 48) return `${h} год`;
  return `${Math.floor(h / 24)} дн`;
}

function render(events) {
  const box = $('#deadlines');
  box.replaceChildren();
  if (!events.length) {
    box.append(Object.assign(document.createElement('p'), { className: 'muted', textContent: 'Найближчих дедлайнів немає 🎉' }));
    return;
  }
  const list = document.createElement('ul');
  list.className = 'dl-list';
  const now = Date.now();
  events
    .sort((a, b) => a.time - b.time)
    .slice(0, 10)
    .forEach((e) => {
      const left = e.time - now;
      const li = document.createElement('li');
      li.className = 'dl-item';
      const a = document.createElement('a');
      a.className = 'dl-link';
      a.href = e.url.startsWith(ORIGIN) ? e.url : `${ORIGIN}/calendar/view.php?view=upcoming`;
      a.target = '_blank';
      a.rel = 'noopener';

      const name = document.createElement('span');
      name.className = 'dl-name';
      name.textContent = e.title;
      if (left < DAY_MS) {
        const badge = document.createElement('span');
        badge.className = 'badge';
        badge.textContent = 'Терміново';
        name.append(badge);
      }
      const meta = document.createElement('span');
      meta.className = 'dl-meta';
      meta.textContent = [e.course, `${fmtDate.format(new Date(e.time))} · ${timeLeft(left)}`].filter(Boolean).join(' · ');
      a.append(name, meta);
      li.append(a);
      list.append(li);
    });
  box.append(list);
}

function showMessage(text, cls = 'muted', linkText, href) {
  const box = $('#deadlines');
  const p = document.createElement('p');
  p.className = cls;
  p.textContent = text + ' ';
  if (linkText) {
    const a = Object.assign(document.createElement('a'), { href, textContent: linkText, target: '_blank', rel: 'noopener' });
    p.append(a);
  }
  box.replaceChildren(p);
}

/* ---------- Автовхід ---------- */
const send = (type, data = {}) => browser.runtime.sendMessage({ type, ...data }).catch(() => null);

async function renderLogin() {
  const st = await send('uu:creds-status');
  const status = $('#login-status');
  const form = $('#login-form');
  const forget = $('#login-forget');
  if (st?.username && !st.invalid) {
    status.className = 'ok';
    status.textContent = st.paused
      ? `Збережено для «${st.username}». Пауза після виходу — увійдіть один раз вручну.`
      : `Увімкнено для «${st.username}». Пароль вводити не потрібно.`;
    form.hidden = true;
    forget.hidden = false;
  } else {
    status.className = st?.invalid ? 'error' : 'muted';
    status.textContent = st?.invalid
      ? 'Збережений пароль не підійшов. Введіть новий:'
      : 'Не налаштовано. Увійдіть на порталі — розширення запропонує запам’ятати, або введіть тут:';
    form.hidden = false;
    forget.hidden = !st?.username;
    if (st?.username) $('#login-user').value = st.username;
  }
}

function initLogin() {
  $('#login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = e.submitter || $('#login-form button');
    btn.disabled = true;
    btn.textContent = 'Входимо…';
    const r = await send('uu:creds-save', { username: $('#login-user').value, password: $('#login-pass').value });
    $('#login-pass').value = '';
    btn.disabled = false;
    btn.textContent = 'Зберегти і увійти';
    await renderLogin();
    const s = await send('uu:creds-status');
    if (s?.invalid) {
      const st = $('#login-status');
      st.className = 'error';
      st.textContent = 'Портал не прийняв логін або пароль. Перевірте й спробуйте ще раз.';
    }
    if (r?.ok) loadDeadlines();
  });
  $('#login-forget').addEventListener('click', async () => {
    await send('uu:creds-clear');
    renderLogin();
  });
  renderLogin();
}

/* Спершу — через відкриту вкладку порталу (там точно ваша сесія), інакше — напряму */
async function viaPortalTab() {
  try {
    const tabs = await browser.tabs.query({ url: `${ORIGIN}/*` });
    for (const tab of tabs) {
      const r = await browser.tabs.sendMessage(tab.id, { type: 'uu:deadlines' }).catch(() => null);
      if (r && !r.error) return r;
    }
  } catch (_) {}
  return null;
}

async function loadDeadlines() {
  const btn = $('#refresh');
  btn.classList.add('spin');
  try {
    let r = await UUDeadlines.load();
    if (r.error) r = (await viaPortalTab()) || r;
    if (r.events) render(r.events);
    else if (r.error === 'login') showMessage('Ви не увійшли на портал.', 'muted', 'Увійти', `${ORIGIN}/login/index.php`);
    else showMessage('Не вдалося завантажити дедлайни. Перевірте інтернет.', 'error');
  } finally {
    btn.classList.remove('spin');
  }
}

/* ---------- Мої тести (сканування робить вкладка порталу — там ваша сесія) ---------- */
const QUIZ_LABEL = { continue: 'Не завершено', todo: 'Треба пройти', soon: 'Ще не відкрито', unknown: 'Перевірте' };
function renderQuizzes(r) {
  const box = $('#quizzes');
  box.replaceChildren();
  const p = (text, cls = 'muted') => box.append(Object.assign(document.createElement('p'), { className: cls, textContent: text }));
  if (!r) return p('Відкрийте портал (особистий кабінет) — тести знайдуться автоматично. Або натисніть ↻.');
  if (r.error === 'noportal') return p('Відкрийте будь-яку сторінку порталу й натисніть ↻.');
  if (r.error) return p(r.error === 'login' ? 'Увійдіть на портал.' : 'Не вдалося перевірити курси.', 'error');
  const order = { continue: 0, todo: 1, soon: 2, unknown: 3 };
  const list = (r.quizzes || []).filter((q) => q.status in order)
    .sort((a, b) => order[a.status] - order[b.status] || (a.closeTs || Infinity) - (b.closeTs || Infinity));
  const todo = list.filter((q) => q.status === 'todo' || q.status === 'continue').length;
  p(`Треба пройти: ${todo} · усього тестів: ${(r.quizzes || []).length}`);
  if (!list.length) return;
  const ul = document.createElement('ul');
  ul.className = 'dl-list';
  for (const q of list.slice(0, 15)) {
    const li = document.createElement('li');
    li.className = 'dl-item';
    const a = Object.assign(document.createElement('a'), { className: 'dl-link', href: q.url || `${ORIGIN}/my/`, target: '_blank', rel: 'noopener' });
    const name = Object.assign(document.createElement('span'), { className: 'dl-name', textContent: q.name });
    if (q.status === 'continue' || (q.closeTs && q.closeTs - Date.now() < DAY_MS * 2 && q.closeTs > Date.now())) {
      name.append(Object.assign(document.createElement('span'), { className: 'badge', textContent: q.status === 'continue' ? 'Не завершено' : 'Терміново' }));
    }
    const meta = Object.assign(document.createElement('span'), { className: 'dl-meta' });
    meta.textContent = [QUIZ_LABEL[q.status], q.course, q.closeTs ? `до ${fmtDate.format(new Date(q.closeTs))}` : ''].filter(Boolean).join(' · ');
    a.append(name, meta);
    li.append(a);
    ul.append(li);
  }
  box.append(ul);
}
async function loadQuizzes(force) {
  const btn = $('#quiz-refresh');
  if (!force) renderQuizzes((await browser.storage.local.get('quizScan')).quizScan || null);
  if (!force) return;
  btn.classList.add('spin');
  $('#quizzes').replaceChildren(Object.assign(document.createElement('p'), { className: 'muted', textContent: 'Перевіряю всі курси… це може зайняти хвилину.' }));
  try {
    const tabs = await browser.tabs.query({ url: `${ORIGIN}/*` }).catch(() => []);
    let r = null;
    for (const tab of tabs) {
      r = await browser.tabs.sendMessage(tab.id, { type: 'uu:quizzes', force: true }).catch(() => null);
      if (r) break;
    }
    renderQuizzes(r || { error: 'noportal' });
  } finally {
    btn.classList.remove('spin');
  }
}

/* ---------- Оновлення з GitHub ---------- */
async function initUpdate() {
  $('#ver').textContent = browser.runtime.getManifest().version;
  const banner = $('#upd-banner');
  const text = $('#upd-text');
  const btn = $('#upd-btn');
  const bat = $('#upd-bat');
  const render = (st, manual) => {
    if (!st || !st.available) {
      banner.hidden = !manual;
      if (manual) {
        text.textContent = st && st.latest ? `У вас найновіша версія (${st.current}).` : 'Не вдалося перевірити — немає зв’язку з GitHub.';
        btn.hidden = true;
        bat.hidden = true;
      }
      return;
    }
    banner.hidden = false;
    text.textContent = `Вийшла нова версія ${st.latest} (у вас ${st.current}).` + (st.notes ? ` ${st.notes}` : '');
    bat.href = st.batUrl || '#';
    if (st.mode !== 'windows') {
      btn.hidden = true;
      bat.hidden = false;
      bat.textContent = 'Інструкція';
      bat.href = st.readmeUrl || '#';
    } else {
      btn.hidden = false;
      bat.hidden = true;
    }
  };
  render(await browser.runtime.sendMessage({ type: 'uu:update-status' }).catch(() => null), false);
  btn.addEventListener('click', async () => {
    btn.disabled = true;
    text.textContent = 'Відкриється вкладка — на питання «Відкрити Windows PowerShell?» натисніть «Відкрити». ' +
      'Через кілька секунд розширення перезапуститься само. Якщо нічого не сталося — запустіть інсталятор (.bat) один раз.';
    bat.hidden = false;
    bat.textContent = 'Інсталятор (.bat)';
    await browser.runtime.sendMessage({ type: 'uu:update-start' }).catch(() => null);
  });
  $('#upd-check').addEventListener('click', async () => {
    text.textContent = 'Перевіряю…';
    banner.hidden = false;
    render(await browser.runtime.sendMessage({ type: 'uu:update-status', force: true }).catch(() => null), true);
  });
}

(async () => {
  initUpdate().catch(() => {});
  await initToggles();
  await initScale();
  await initFollowLinks();
  initLogin();
  $('#refresh').addEventListener('click', loadDeadlines);
  $('#quiz-refresh').addEventListener('click', () => loadQuizzes(true));
  loadQuizzes(false);
  if (await ensurePermission()) loadDeadlines();
  else showMessage('Надайте доступ до сайту, щоб бачити дедлайни.');
})();
