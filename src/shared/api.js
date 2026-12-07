/*
 * Легка заміна webextension-polyfill.
 * Chrome/Edge (MV3) уже повертають Promise з chrome.*, Firefox/Safari мають browser.*.
 * Якщо підключите справжній webextension-polyfill через npm — цей файл можна видалити.
 */
(() => {
  if (typeof globalThis.browser === 'undefined' || !globalThis.browser.runtime) {
    globalThis.browser = globalThis.chrome;
  }
})();

/* Спільні константи (доступні в content scripts та popup) */
globalThis.UU_CONST = Object.freeze({
  ORIGIN: 'https://vo.uu.edu.ua',
  DEFAULTS: {
    darkMode: true,
    cleanMode: true,
    keepAlive: true,
    autoRefresh: true,
    pinnedCourses: []
  }
});
