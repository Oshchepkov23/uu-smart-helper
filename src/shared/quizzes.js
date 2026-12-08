/* Пошук тестів у всіх курсах студента.
 * Працює з вашою сесією на вкладці порталу: читає сторінки курсів і сторінки тестів
 * (лише читання, нічого не надсилає і не починає спроб). */
(() => {
  const ORIGIN = 'https://vo.uu.edu.ua';
  const CONCURRENCY = 3;
  const MAX_QUIZZES = 250;

  const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim();
  const abs = (href) => new URL(href, ORIGIN).href;

  async function getHtml(url) {
    const res = await fetch(url, { credentials: 'include', cache: 'no-store' });
    if (res.url.includes('/login/')) throw Object.assign(new Error('login'), { login: true });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return new DOMParser().parseFromString(await res.text(), 'text/html');
  }

  async function pool(items, fn, onStep) {
    let i = 0, done = 0;
    const out = new Array(items.length);
    const worker = async () => {
      while (i < items.length) {
        const k = i++;
        try { out[k] = await fn(items[k]); } catch (e) { if (e.login) throw e; out[k] = null; }
        onStep?.(++done, items.length);
      }
    };
    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, items.length) }, worker));
    return out;
  }

  /* ---------- Курси ---------- */
  async function getCourses() {
    const my = await fetch(`${ORIGIN}/my/`, { credentials: 'include', cache: 'no-store' });
    if (my.url.includes('/login/')) throw Object.assign(new Error('login'), { login: true });
    const html = await my.text();
    const sesskey = (html.match(/"sesskey":"([A-Za-z0-9]+)"/) || [])[1];
    const found = new Map();
    if (sesskey) {
      for (const classification of ['inprogress', 'all']) {
        try {
          const res = await fetch(`${ORIGIN}/lib/ajax/service.php?sesskey=${sesskey}&info=core_course_get_enrolled_courses_by_timeline_classification`, {
            method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify([{ index: 0, methodname: 'core_course_get_enrolled_courses_by_timeline_classification', args: { offset: 0, limit: 0, classification, sort: 'fullname' } }])
          });
          const [r] = await res.json();
          for (const c of r?.data?.courses || []) found.set(String(c.id), clean(c.fullnamedisplay || c.fullname));
          if (found.size) break;
        } catch (_) { /* далі — запасний варіант */ }
      }
    }
    if (!found.size) {
      const doc = new DOMParser().parseFromString(html, 'text/html');
      for (const a of doc.querySelectorAll('#region-main a[href*="/course/view.php?id="], .block_myoverview a[href*="/course/view.php?id="], .dropdown-menu a[href*="/course/view.php?id="]')) {
        const id = new URL(a.href, ORIGIN).searchParams.get('id');
        const name = clean(a.textContent);
        if (id && id !== '1' && name && !found.has(id)) found.set(id, name);
      }
    }
    return [...found].map(([id, name]) => ({ id, name }));
  }

  /* ---------- Сторінка курсу: тести, завдання, позначки виконання ---------- */
  function completionOf(li) {
    const img = li.querySelector('.actions img, .autocompletion img, .togglecompletion img, img.icon[src*="completion"], i.icon[title*="иконан"]');
    const t = `${img?.getAttribute('alt') || ''} ${img?.getAttribute('title') || ''}`.toLowerCase();
    if (!t.trim()) return null;
    if (/не виконано|не завершено|not completed|incomplete|не выполнено/.test(t)) return false;
    if (/виконано|completed|выполнено|пройдено/.test(t)) return true;
    return null;
  }

  async function scanCourse(course) {
    const doc = await getHtml(`${ORIGIN}/course/view.php?id=${course.id}`);
    const acts = [...doc.querySelectorAll('li.activity')];
    const quizzes = [];
    let assigns = 0;
    const assignList = [];
    for (const li of acts) {
      if (li.matches('.modtype_assign, .assign')) {
        assigns++;
        const aa = li.querySelector('a[href*="/mod/assign/view.php"]');
        const nm = clean([...(li.querySelector('.instancename')?.childNodes || [])].filter((n) => !(n.classList && n.classList.contains('accesshide'))).map((n) => n.textContent).join(' ')) || clean(aa?.textContent) || 'Завдання';
        assignList.push({ course: course.name, courseId: course.id, section: clean(li.closest('li.section')?.querySelector('.sectionname, h3')?.textContent), name: nm, url: aa ? abs(aa.getAttribute('href')) : null, completed: completionOf(li) });
      }
      if (!li.matches('.modtype_quiz, .quiz')) continue;
      const a = li.querySelector('a[href*="/mod/quiz/view.php"]');
      const nameEl = li.querySelector('.instancename') || a;
      const name = clean([...(nameEl?.childNodes || [])].filter((n) => !(n.classList && n.classList.contains('accesshide'))).map((n) => n.textContent).join(' ')) || 'Тест';
      const section = clean(li.closest('li.section')?.querySelector('.sectionname, h3')?.textContent);
      quizzes.push({
        course: course.name, courseId: course.id, section, name,
        url: a ? abs(a.getAttribute('href')) : null,
        cmid: (li.id.match(/module-(\d+)/) || [])[1] || null,
        locked: !a,
        restriction: clean(li.querySelector('.availabilityinfo')?.textContent).slice(0, 160),
        completed: completionOf(li)
      });
    }
    return { course, quizzes, assigns, assignList };
  }

  /* ---------- Сторінка тесту: спроби, строки, оцінка ---------- */
  async function inspectQuiz(q) {
    if (!q.url) return { ...q, status: 'locked' };
    const doc = await getHtml(q.url);
    const main = doc.querySelector('#region-main') || doc.body;
    const info = [...main.querySelectorAll('.quizinfo p, .box.quizinfo p, .quizinfo')].map((p) => clean(p.textContent)).filter(Boolean);
    const infoText = info.join(' | ');
    const rows = [...main.querySelectorAll('table.quizattemptsummary tbody tr')];
    const rowText = rows.map((r) => clean(r.textContent)).join(' | ');
    const inProgress = /в процесі|виконується|триває|in progress|не надіслано|never submitted/i.test(rowText);
    const finished = rows.length > 0 && /завершено|надіслано|finished|submitted|переглянути|review/i.test(rowText);
    const buttons = [...main.querySelectorAll('form[action*="startattempt.php"] button, form[action*="startattempt.php"] input[type=submit], .quizstartbuttondiv button, .quizstartbuttondiv input[type=submit]')]
      .map((b) => clean(b.textContent || b.value));
    const canStart = buttons.length > 0;
    const text = clean(main.textContent);
    const notOpenYet = /буде відкрито|відкриється|not be available until|will open|не доступний до/i.test(infoText);
    const closed = /закрито|закрився|closed on|was closed|тест закрит/i.test(infoText) && !/закриється|will close/i.test(infoText);
    const closeLine = info.find((s) => /закри|close/i.test(s)) || '';
    const closeTs = parseUkDate(closeLine);
    const gradeEl = main.querySelector('#feedback h3, .quizgradefeedback, #feedback');
    const grade = clean(gradeEl?.textContent).replace(/^.*?:\s*/, '').replace(/[.\s]+$/, '').slice(0, 60);
    const attemptsLine = info.find((s) => /дозволено спроб|attempts allowed/i.test(s)) || '';
    const noMore = /більше спроб не дозволено|no more attempts|не залишилося спроб/i.test(text);

    let status;
    if (inProgress || buttons.some((b) => /продовж|continue/i.test(b))) status = 'continue';
    else if (finished || q.completed === true) status = 'done';
    else if (notOpenYet) status = 'soon';
    else if (closed || (!canStart && /закрито|closed/i.test(text))) status = 'missed';
    else if (canStart) status = 'todo';
    else status = q.completed === false ? 'todo' : 'unknown';

    return { ...q, status, closeText: closeLine.slice(0, 140), closeTs, grade: status === 'done' ? grade : '', attempts: attemptsLine.slice(0, 60), noMore };
  }

  const MONTHS = { січ: 0, лют: 1, бер: 2, кві: 3, тра: 4, чер: 5, лип: 6, сер: 7, вер: 8, жов: 9, лис: 10, гру: 11, янв: 0, фев: 1, мар: 2, апр: 3, мая: 4, май: 4, июн: 5, июл: 6, авг: 7, сен: 8, окт: 9, ноя: 10, дек: 11, jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };
  function parseUkDate(s) {
    // «Тест закриється середа 24 грудня 2026 23:59» або «24 December 2026, 11:59 PM»
    const m = String(s).match(/(\d{1,2})\s+([A-Za-zА-Яа-яІіЇїЄєҐґ]{3,})\.?\s+(\d{4})(?:[^\d]+(\d{1,2}):(\d{2})\s*(AM|PM)?)?/);
    if (!m) return null;
    const mon = MONTHS[m[2].toLowerCase().slice(0, 3)];
    if (mon === undefined) return null;
    let h = m[4] ? +m[4] : 23, min = m[5] ? +m[5] : 59;
    if (m[6] === 'PM' && h < 12) h += 12;
    if (m[6] === 'AM' && h === 12) h = 0;
    return new Date(+m[3], mon, +m[1], h, min).getTime();
  }

  /* ---------- Повне сканування ---------- */
  async function scan({ onProgress, courseIds } = {}) {
    try {
      let courses = await getCourses();
      if (courseIds) courses = courses.filter((c) => courseIds.includes(String(c.id)));
      onProgress?.({ stage: 'courses', done: 0, total: courses.length });
      const perCourse = (await pool(courses, scanCourse, (d, t) => onProgress?.({ stage: 'courses', done: d, total: t }))).filter(Boolean);
      const list = perCourse.flatMap((c) => c.quizzes).slice(0, MAX_QUIZZES);
      onProgress?.({ stage: 'quizzes', done: 0, total: list.length });
      const quizzes = (await pool(list, inspectQuiz, (d, t) => onProgress?.({ stage: 'quizzes', done: d, total: t }))).filter(Boolean);
      const courseInfo = perCourse.map((c) => ({ id: c.course.id, name: c.course.name, quizzes: c.quizzes.length, assigns: c.assigns, onlyTests: c.quizzes.length > 0 && c.assigns === 0 }));
      return { at: Date.now(), quizzes, courses: courseInfo };
    } catch (e) {
      return { error: e.login ? 'login' : 'network', message: String(e.message || e) };
    }
  }

  /* ---------- Завдання: статус здачі, строк, оцінка ---------- */
  async function inspectAssign(a) {
    if (!a.url) return { ...a, status: 'locked' };
    const doc = await getHtml(a.url);
    const rows = {};
    const st = doc.querySelector('.submissionstatustable') || doc;
    // класи Moodle не залежать від мови інтерфейсу
    const cls = [...st.querySelectorAll('td[class]')].map((td) => td.className).join(' ');
    for (const tr of doc.querySelectorAll('.submissionstatustable tr, table.generaltable tr')) {
      const k = clean(tr.querySelector('th, td.cell.c0')?.textContent).toLowerCase();
      const v = clean(tr.querySelector('td:last-child')?.textContent);
      if (k && v) rows[k] = v;
    }
    const find = (re) => Object.entries(rows).find(([k]) => re.test(k))?.[1] || '';
    const sub = find(/статус відповіді|статус надсилання|submission status/);
    const grade = find(/статус оцінювання|grading status/);
    const due = find(/кінцевий термін|термін здачі|due date/);
    const left = find(/залишилось часу|time remaining/);
    const gradeVal = find(/^оцінка$|^grade$/);
    let status;
    const notAccessible = !doc.querySelector('.submissionstatustable') && /не доступн|недоступн|not available|немає доступу|cannot access|обмежено/i.test(clean(doc.querySelector('#region-main')?.textContent).slice(0, 2000));
    if (notAccessible) status = 'locked';
    else if (/submissionstatussubmitted|submissiongraded/.test(cls) || /надіслано|відправлено|submitted/i.test(sub) || /оцінено|graded/i.test(grade) && !/не оцінено|not graded/i.test(grade)) status = 'done';
    else if (/\boverdue\b/.test(cls) || /прострочен|overdue/i.test(left + ' ' + sub)) status = 'overdue';
    else if (/submissionstatusdraft/.test(cls) || /чернетк|draft/i.test(sub)) status = 'draft';
    else if (sub || a.completed === false) status = 'todo';
    else status = a.completed ? 'done' : 'unknown';
    return { ...a, status, submission: sub.slice(0, 80), grading: grade.slice(0, 60), grade: gradeVal.slice(0, 40), due: due.slice(0, 80), dueTs: parseUkDate(due), left: left.slice(0, 80) };
  }
  async function scanAssignments({ onProgress } = {}) {
    try {
      const courses = await getCourses();
      const perCourse = (await pool(courses, scanCourse, (d, t) => onProgress?.({ stage: 'courses', done: d, total: t }))).filter(Boolean);
      const list = perCourse.flatMap((c) => c.assignList).slice(0, MAX_QUIZZES);
      const assignments = (await pool(list, inspectAssign, (d, t) => onProgress?.({ stage: 'assign', done: d, total: t }))).filter(Boolean);
      return { at: Date.now(), assignments };
    } catch (e) {
      return { error: e.login ? 'login' : 'network', message: String(e.message || e) };
    }
  }

  globalThis.UUQuizzes = { scan, inspectQuiz, scanCourse, parseUkDate, getCourses, scanAssignments, inspectAssign };
})();
