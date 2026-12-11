/*
 * Міст до Google Identity Services (офіційна бібліотека входу Google, OAuth 2.0 token flow).
 * Працює в контексті сторінки vo.uu.edu.ua — саме це джерело вказане в OAuth-клієнті Google.
 * Розширення спілкується з ним подіями DOM:
 *   uu-gis-request  {id, op: 'load' | 'token' | 'revoke', clientId, scope, prompt, hint, token}
 *   uu-gis-response {id, access_token, expires_in, scope} або {id, error, error_description}
 * Токен передається лише назад розширенню; паролі Google сюди ніколи не потрапляють.
 */
(() => {
  if (window.__uuGisBridge) return;
  window.__uuGisBridge = true;
  const root = document.documentElement;
  root.dataset.uuGisBridge = '1';

  let loading = null;
  const load = () => loading || (loading = new Promise((resolve, reject) => {
    if (window.google?.accounts?.oauth2) return resolve();
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true;
    s.onload = () => (window.google?.accounts?.oauth2 ? resolve() : reject(new Error('gsi')));
    s.onerror = () => { loading = null; reject(new Error('gsi')); };
    (document.head || root).append(s);
  }).then(() => { root.dataset.uuGis = 'ready'; }));

  const reply = (id, data) => document.dispatchEvent(new CustomEvent('uu-gis-response', { detail: JSON.stringify({ id, ...data }) }));

  document.addEventListener('uu-gis-request', (e) => {
    let req;
    try { req = JSON.parse(e.detail); } catch (_) { return; }
    if (!req || !req.id) return;
    if (req.op === 'load') {
      load().then(() => reply(req.id, { ok: true }), () => reply(req.id, { error: 'load_failed', error_description: 'Не вдалося завантажити вхід Google (перевірте інтернет).' }));
      return;
    }
    const oauth2 = window.google?.accounts?.oauth2;
    if (!oauth2) { load().catch(() => {}); reply(req.id, { error: 'not_ready', error_description: 'Вхід Google ще завантажується — спробуйте ще раз.' }); return; }
    if (req.op === 'revoke') { oauth2.revoke(String(req.token || ''), () => reply(req.id, { ok: true })); return; }
    if (req.op !== 'token') return;
    try {
      const client = oauth2.initTokenClient({
        client_id: String(req.clientId),
        scope: String(req.scope),
        callback: (r) => reply(req.id, r.error
          ? { error: r.error, error_description: r.error_description || r.error }
          : { access_token: r.access_token, expires_in: r.expires_in, scope: r.scope }),
        error_callback: (err) => reply(req.id, { error: err?.type || 'popup_failed', error_description: err?.type === 'popup_closed' ? 'Вікно Google закрито.' : 'Браузер заблокував вікно Google — дозвольте спливаючі вікна для vo.uu.edu.ua.' })
      });
      // викликається синхронно в межах натискання кнопки — вікно не блокується
      client.requestAccessToken({ prompt: req.prompt ?? '', ...(req.hint ? { hint: req.hint } : {}) });
    } catch (err) {
      reply(req.id, { error: 'init_failed', error_description: String(err?.message || err) });
    }
  });
})();
