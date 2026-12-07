/* Завантаження дедлайнів. Спільне для popup і вкладки порталу (там запит гарантовано йде з вашою сесією). */
(() => {
  const ORIGIN = 'https://vo.uu.edu.ua';
  class NotLoggedIn extends Error {}
  
  async function getSesskey() {
    const res = await fetch(`${ORIGIN}/my/`, { credentials: 'include', cache: 'no-store' });
    if (res.url.includes('/login/')) throw new NotLoggedIn();
    const html = await res.text();
    const m = html.match(/"sesskey":"([A-Za-z0-9]+)"/);
    if (!m) {
      if (/id="login"|name="username"/.test(html)) throw new NotLoggedIn();
      throw new Error('sesskey not found');
    }
    return { sesskey: m[1], html };
  }
  
  /* Основне джерело — той самий API, що й блок «Шкала часу» в Moodle. */
  async function fetchViaAjax(sesskey) {
    const now = Math.floor(Date.now() / 1000);
    const body = [{
      index: 0,
      methodname: 'core_calendar_get_action_events_by_timesort',
      args: { limitnum: 20, timesortfrom: now - 3600, limittononsuspendedevents: true }
    }];
    const res = await fetch(`${ORIGIN}/lib/ajax/service.php?sesskey=${encodeURIComponent(sesskey)}&info=core_calendar_get_action_events_by_timesort`, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    const [result] = await res.json();
    if (!result || result.error) throw new Error(result?.exception?.message || 'ajax error');
    return (result.data.events || []).map((e) => ({
      title: e.activityname || e.name,
      course: e.course?.fullnamedisplay || e.course?.fullname || '',
      time: e.timesort * 1000,
      url: e.action?.url || e.url || `${ORIGIN}/calendar/view.php?view=upcoming`
    }));
  }
  
  /* Запасний варіант — парсинг сторінки «Майбутні події» через DOMParser. */
  async function fetchViaHtml() {
    const res = await fetch(`${ORIGIN}/calendar/view.php?view=upcoming`, { credentials: 'include', cache: 'no-store' });
    if (res.url.includes('/login/')) throw new NotLoggedIn();
    const doc = new DOMParser().parseFromString(await res.text(), 'text/html');
    return [...doc.querySelectorAll('.event[data-event-id], .eventlist .event')].map((ev) => {
      const timeLink = ev.querySelector('a[href*="time="]');
      const ts = timeLink ? Number(new URL(timeLink.getAttribute('href'), ORIGIN).searchParams.get('time')) * 1000 : NaN;
      const link = ev.querySelector('a.card-link, a[href*="/mod/"]');
      return {
        title: ev.dataset.eventTitle || ev.querySelector('.name, h3')?.textContent.trim() || 'Подія',
        course: ev.querySelector('a[href*="/course/view.php"]')?.textContent.trim() || '',
        time: ts,
        url: link ? new URL(link.getAttribute('href'), ORIGIN).href : `${ORIGIN}/calendar/view.php?view=upcoming`
      };
    }).filter((e) => !Number.isNaN(e.time));
  }

  async function loadDeadlines() {
    try {
      try {
        const { sesskey } = await getSesskey();
        return { events: await fetchViaAjax(sesskey) };
      } catch (e) {
        if (e instanceof NotLoggedIn) throw e;
        return { events: await fetchViaHtml() };
      }
    } catch (e) {
      return { error: e instanceof NotLoggedIn ? 'login' : 'network' };
    }
  }
  globalThis.UUDeadlines = { load: loadDeadlines };
})();
