/* Спільні утиліти content scripts. Простір імен: window.UUH */
window.UUH = window.UUH || {};

(() => {
  const UUH = window.UUH;

  UUH.debounce = (fn, ms) => {
    let t;
    return (...args) => {
      clearTimeout(t);
      t = setTimeout(() => fn(...args), ms);
    };
  };

  /* Безпечне створення елементів без innerHTML (захист від XSS через назви курсів). */
  UUH.el = (tag, attrs = {}, children = []) => {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(attrs)) {
      if (value === undefined || value === null || value === false) continue;
      if (key === 'class') node.className = value;
      else if (key === 'text') node.textContent = value;
      else if (key === 'dataset') Object.assign(node.dataset, value);
      else if (key.startsWith('on') && typeof value === 'function') {
        node.addEventListener(key.slice(2), value);
      } else node.setAttribute(key, value === true ? '' : String(value));
    }
    for (const child of [].concat(children)) {
      if (child === null || child === undefined || child === false) continue;
      node.append(child instanceof Node ? child : document.createTextNode(String(child)));
    }
    return node;
  };

  UUH.svgIcon = (pathData, size = 18) => {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', size);
    svg.setAttribute('height', size);
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    for (const d of [].concat(pathData)) {
      const p = document.createElementNS(ns, 'path');
      p.setAttribute('d', d);
      svg.append(p);
    }
    return svg;
  };

  /* Набір іконок у стилі Lucide (вбудовані, без CDN) */
  UUH.ICONS = {
    eye: ['M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z', 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6Z'],
    eyeOff: ['M9.9 4.2A10 10 0 0 1 12 4c7 0 10 8 10 8a17 17 0 0 1-2.2 3.2', 'M6.6 6.6A17 17 0 0 0 2 12s3 8 10 8a10 10 0 0 0 5.4-1.6', 'M2 2l20 20', 'M9.9 9.9a3 3 0 0 0 4.2 4.2'],
    panel: ['M3 3h18v18H3z', 'M15 3v18'],
    search: ['M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14Z', 'M21 21l-4.3-4.3'],
    play: ['M6 4l14 8-14 8z'],
    pause: ['M7 4h3v16H7z', 'M14 4h3v16h-3z'],
    stop: ['M5 5h14v14H5z'],
    volume: ['M11 5 6 9H2v6h4l5 4V5Z', 'M15.5 8.5a5 5 0 0 1 0 7', 'M19 5a10 10 0 0 1 0 14']
  };

  UUH.toast = (text, kind = 'ok', ms = 4000) => {
    const toast = UUH.el('div', { class: `uu-toast uu-toast--${kind}`, role: 'status', text });
    document.body.append(toast);
    setTimeout(() => toast.classList.add('uu-toast--hide'), ms - 300);
    setTimeout(() => toast.remove(), ms);
  };

  UUH.isMobile = () => window.matchMedia('(max-width: 768px)').matches;

  /* Нормалізація для пошуку: регістр, апострофи, ё/е, ї/і тощо. */
  UUH.normalize = (s) =>
    (s || '')
      .toLowerCase()
      .replace(/[ʼ’'`"]/g, '')
      .replace(/ё/g, 'е')
      .replace(/\s+/g, ' ')
      .trim();

  /* ---------- Нечіткий пошук (легка заміна fuse.js, ~1 KB) ----------
   * Прощає: регістр, апострофи, і/и/ї/ы, е/є/э/ё, г/ґ, латиницю замість кирилиці (ipz → іпз)
   * та 1–2 одруківки в кожному слові запиту. */
  const LAT = { shch: 'щ', sch: 'щ', zh: 'ж', kh: 'х', ts: 'ц', ch: 'ч', sh: 'ш', yu: 'ю', ya: 'я', ye: 'є', yi: 'ї',
    a: 'а', b: 'б', v: 'в', h: 'г', g: 'г', d: 'д', e: 'е', z: 'з', i: 'і', y: 'и', j: 'й', k: 'к', l: 'л', m: 'м',
    n: 'н', o: 'о', p: 'п', r: 'р', s: 'с', t: 'т', u: 'у', f: 'ф', c: 'к', w: 'в', x: 'кс', q: 'к' };
  const LAT_RE = new RegExp(Object.keys(LAT).sort((a, b) => b.length - a.length).join('|'), 'g');
  const toCyr = (s) => s.replace(LAT_RE, (m) => LAT[m]);
  const fold = (s) => UUH.normalize(s).replace(/[іїыи]/g, 'и').replace(/[єэё]/g, 'е').replace(/ґ/g, 'г').replace(/[^\p{L}\p{N} ]/gu, ' ').replace(/\s+/g, ' ').trim();

  function editDistance(a, b, limit) {
    if (Math.abs(a.length - b.length) > limit) return limit + 1;
    let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      const cur = [i];
      let rowMin = i;
      for (let j = 1; j <= b.length; j++) {
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        rowMin = Math.min(rowMin, cur[j]);
      }
      if (rowMin > limit) return limit + 1;
      prev = cur;
    }
    return prev[b.length];
  }

  function tokenMatches(token, words, joined) {
    if (joined.includes(token)) return true;
    const allowed = token.length >= 7 ? 2 : token.length >= 4 ? 1 : 0;
    if (!allowed) return false;
    return words.some((w) => {
      // порівнюємо з початком слова: «прогамн» ≈ «програмн(ої)»
      for (let len = token.length - 1; len <= token.length + 1; len++) {
        if (len > 0 && len <= w.length && editDistance(token, w.slice(0, len), allowed) <= allowed) return true;
      }
      return false;
    });
  }

  UUH.fuzzyMatch = (query, text) => {
    const hay = fold(text);
    if (!hay) return false;
    const words = hay.split(' ');
    const variants = new Set([fold(query)]);
    if (/[a-z]/i.test(query)) {
      const q = UUH.normalize(query);
      variants.add(fold(toCyr(q)));
      variants.add(fold(q.replace(/[a-z]/g, (ch) => LAT[ch] || ch))); // kyiv → киів (без диграфів)
    }
    for (const v of variants) {
      const tokens = v.split(' ').filter(Boolean);
      if (tokens.length && tokens.every((t) => tokenMatches(t, words, hay))) return true;
    }
    return false;
  };

  /* Спостерігач за DOM для блоків, що Moodle довантажує через AJAX. */
  UUH.observe = (callback, ms = 250) => {
    const run = UUH.debounce(callback, ms);
    const mo = new MutationObserver((mutations) => {
      if (mutations.some((m) => m.addedNodes.length)) run();
    });
    mo.observe(document.body, { childList: true, subtree: true });
    return mo;
  };

  UUH.path = () => window.location.pathname.replace(/\/+$/, '') || '/';
  UUH.isFrontPage = () => ['/', '/index.php'].includes(UUH.path());
  UUH.isDashboard = () => UUH.path() === '/my' || UUH.path().startsWith('/my/index.php') || UUH.path() === '/my/courses.php';
})();
