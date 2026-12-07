/* Автовхід. Логін і пароль зберігаються лише у вашому браузері (зашифровано) і йдуть тільки на vo.uu.edu.ua. */
(() => {
  const UUH = window.UUH;
  const TRY_KEY = 'uu_autologin_try';
  const msg = (type, data = {}) => browser.runtime.sendMessage({ type, ...data }).catch(() => null);

  function loginForm() {
    const form = document.querySelector('form#login') ||
      document.querySelector('form[action*="/login/index.php"]');
    const user = form?.querySelector('input[name="username"]');
    const pass = form?.querySelector('input[name="password"]');
    return form && user && pass ? { form, user, pass } : null;
  }

  function overlay(text) {
    const box = UUH.el('div', { class: 'uu-login-overlay', role: 'status' }, [
      UUH.el('div', { class: 'uu-login-overlay__card' }, [
        UUH.el('div', { class: 'uu-login-overlay__spin', 'aria-hidden': 'true' }),
        UUH.el('p', { text })
      ])
    ]);
    document.body.append(box);
  }

  function askToSave(username) {
    if (document.querySelector('.uu-save-login')) return;
    const close = () => card.remove();
    const card = UUH.el('div', { class: 'uu-save-login', role: 'dialog', 'aria-label': 'Автовхід' }, [
      UUH.el('p', { class: 'uu-save-login__title', text: 'Входити на портал автоматично?' }),
      UUH.el('p', { class: 'uu-save-login__text', text: `UU Helper запам’ятає вхід «${username}» у цьому браузері, і вводити пароль більше не доведеться.` }),
      UUH.el('div', { class: 'uu-save-login__row' }, [
        UUH.el('button', {
          type: 'button', class: 'uu-save-login__yes', text: 'Так, входити самому',
          onclick: async () => {
            const r = await msg('uu:creds-save-pending');
            close();
            UUH.toast(r?.ok ? 'Готово: тепер вхід автоматичний' : 'Не вдалося зберегти — спробуйте в меню розширення', r?.ok ? 'ok' : 'warn', 5000);
          }
        }),
        UUH.el('button', { type: 'button', class: 'uu-save-login__no', text: 'Ні', onclick: () => { msg('uu:creds-drop-pending'); close(); } })
      ])
    ]);
    document.body.append(card);
  }

  UUH.initAutoLogin = async () => {
    const lf = loginForm();

    if (!lf) {
      // Звичайна сторінка. Щойно увійшли вручну — запропонувати запам’ятати.
      if (UUH.isLoggedIn?.()) {
        const pending = await msg('uu:creds-take-pending');
        if (pending?.username) askToSave(pending.username);
        try { sessionStorage.removeItem(TRY_KEY); } catch (_) {}
      }
      // Натиснули «Вихід» — автовхід на паузі, доки не увійдете знову самі
      document.addEventListener('click', (e) => {
        if (e.target.closest?.('a[href*="/login/logout.php"]')) msg('uu:logout');
      }, true);
      return;
    }

    // ---- Сторінка входу ----
    const hasError = !!document.querySelector('#loginerrormessage, .loginerrors .error, .alert-danger, .loginerrormessage');
    let tried = 0;
    try { tried = Number(sessionStorage.getItem(TRY_KEY)) || 0; } catch (_) {}

    if (hasError) {
      msg('uu:creds-drop-pending');
      if (Date.now() - tried < 2 * 60 * 1000) {
        try { sessionStorage.removeItem(TRY_KEY); } catch (_) {}
        await msg('uu:creds-invalid');
        UUH.toast('Автовхід не вдався: пароль змінено? Увійдіть вручну — UU Helper запропонує зберегти новий.', 'warn', 9000);
      }
    } else if (Date.now() - tried > 2 * 60 * 1000) {
      const creds = await msg('uu:creds-get');
      if (creds?.username && creds?.password) {
        try { sessionStorage.setItem(TRY_KEY, String(Date.now())); } catch (_) {}
        lf.user.value = creds.username;
        lf.pass.value = creds.password;
        overlay('UU Helper: входимо в ваш акаунт…');
        HTMLFormElement.prototype.submit.call(lf.form);
        return;
      }
    }

    // Ручний вхід — тимчасово передаємо дані фону, щоб після успіху запитати «запам’ятати?»
    lf.form.addEventListener('submit', () => {
      if (lf.user.value && lf.pass.value) {
        msg('uu:creds-pending', { username: lf.user.value.trim(), password: lf.pass.value });
      }
    }, true);
  };
})();
