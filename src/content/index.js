/* Точка входу content scripts: запуск модулів + реакція на зміни налаштувань без перезавантаження. */
(() => {
  const UUH = window.UUH;
  if (UUH.started) return;
  UUH.started = true;
  console.info('%cUU Smart Helper працює', 'color:#64b5f6;font-weight:bold', browser.runtime.getManifest().version);
  document.documentElement.dataset.uuHelper = 'on';

  const safe = async (name, fn) => {
    try {
      await fn();
    } catch (e) {
      console.warn(`UU Helper [${name}]:`, e);
    }
  };

  (async () => {
    await safe('cleaner', UUH.initCleaner);
    await safe('quiz', UUH.initQuizGuard);
    await safe('courses', UUH.initCourses);
    if (UUH.initQuizzes) await safe('quizzes', UUH.initQuizzes);
    await safe('tts', UUH.initTTS);
    await safe('session', UUH.initSessionKeeper);
    await safe('autologin', UUH.initAutoLogin);
    await safe('live', UUH.initLive);
    if (UUH.initAI) await safe('ai', UUH.initAI);
    if (UUH.initPanel) await safe('panel', UUH.initPanel);
    if (UUH.initUpdate) await safe('update', UUH.initUpdate);
  })();

  const apply = (key, value) => {
    if (key === 'darkMode') UUH.applyDark(!!value);
    if (key === 'cleanMode') UUH.applyClean(value !== false);
    if (key === 'pinnedCourses') UUH.onPinnedChanged(value);
  };

  // Зміни зі storage (popup, інші вкладки) — застосовуються в усіх відкритих вкладках
  browser.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    for (const [key, { newValue }] of Object.entries(changes)) apply(key, newValue);
  });

  // Пряме повідомлення з popup (tabs.sendMessage)
  browser.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg && msg.type === 'uu:setting') apply(msg.key, msg.value);
    if (msg && msg.type === 'uu:deadlines' && sender.id === browser.runtime.id) {
      globalThis.UUDeadlines.load().then(sendResponse, () => sendResponse({ error: 'network' }));
      return true;
    }
    if (msg && msg.type === 'uu:quizzes' && sender.id === browser.runtime.id) {
      UUH.getQuizzes({ force: !!msg.force }).then(sendResponse, () => sendResponse({ error: 'network' }));
      return true;
    }
  });
})();
