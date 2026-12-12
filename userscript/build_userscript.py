import json, re
from pathlib import Path
ROOT=Path(__file__).resolve().parent.parent; SRC=ROOT/'src'; US=ROOT/'userscript'
ver=json.loads((SRC/'manifest.json').read_text(encoding='utf-8'))['version']
rd=lambda p: Path(p).read_text(encoding='utf-8')
import hashlib, subprocess, os
WT=ROOT/'web-tts'
WT_FILES=['ort.wasm.min.js','ort-wasm-simd-threaded.mjs','ort-wasm-simd-threaded.wasm','piper_phonemize.js','piper_phonemize.wasm','piper_phonemize.data']
wt_ref=os.environ.get('WEBTTS_REF') or subprocess.run(['git','log','-1','--format=%H','--','web-tts'],cwd=ROOT,capture_output=True,text=True).stdout.strip() or 'main'
WEBTTS={'base':f'https://cdn.jsdelivr.net/gh/Oshchepkov23/uu-smart-helper@{wt_ref}/web-tts/','files':{f:hashlib.sha256((WT/f).read_bytes()).hexdigest() for f in WT_FILES}}
css=rd(SRC/'content/content.css')+rd(US/'panel.css')
main_parts=['shared/update-check.js','content/utils.js','shared/deadlines.js','shared/quizzes.js','content/cleaner.js','content/courses.js','content/quiz-guard.js','content/quizzes.js','content/tts-normalize.js','__webpiper__','content/tts.js','content/session.js','content/autologin.js','content/live.js','content/ai-files.js','shared/gis-bridge.js','content/ai.js','content/update.js']
out=f'''// ==UserScript==
// @name         UU Smart Helper
// @namespace    uu-smart-helper
// @version      {ver}
// @description  Портал vo.uu.edu.ua: темна тема, «Мої тести», що лишилось зробити, ШІ-помічник, озвучування, захист тестів. Для Safari на iPad/iPhone (застосунок Userscripts) та інших браузерів.
// @homepageURL  https://github.com/Oshchepkov23/uu-smart-helper
// @updateURL    https://raw.githubusercontent.com/Oshchepkov23/uu-smart-helper/main/uu-smart-helper.user.js
// @downloadURL  https://raw.githubusercontent.com/Oshchepkov23/uu-smart-helper/main/uu-smart-helper.user.js
// @match        https://vo.uu.edu.ua/*
// @match        https://uu.edu.ua/*
// @match        https://*.uu.edu.ua/*
// @run-at       document-start
// @inject-into  page
// @noframes
// @grant        GM.getValue
// @grant        GM.setValue
// @grant        GM.deleteValue
// @grant        GM.info
// ==/UserScript==

(function uuBoot() {{
'use strict';
if (window.__uuHelperLoaded) return;
/* ---------- Автооновлення на iPad (безпека) ----------
   Якщо нова версія вийшла 4+ дні тому, а скрипт так і не оновили, — замість себе вмикаємо її:
   незмінну копію за комітом із jsDelivr. Лише там, де немає GM-сховища (Userscripts у режимі сторінки,
   закладка), тож налаштування ті самі. Tampermonkey оновлюється сам через @updateURL. */
const AUTO_SELF_BOOKMARK = !!(document.currentScript && /jsdelivr\\.net/.test(document.currentScript.src || ''));
if (!window.__uuAutoNext && typeof GM === 'undefined') {{
  try {{
    const c = JSON.parse(localStorage.getItem('uuh_uuUpdate') || 'null');
    const ver = (v) => String(v || 0).split('.').map(Number);
    const newer = (a, b) => {{ const x = ver(a), y = ver(b); for (let i = 0; i < 3; i++) {{ if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); }} return false; }};
    if (c && /^[0-9a-f]{{40}}$/.test(c.sha || '') && newer(c.latest, '__UU_VERSION__') && Date.now() - (c.firstSeen || Date.now()) >= 4 * 864e5) {{
      window.__uuAutoNext = {{ from: '__UU_VERSION__', to: c.latest, bookmark: AUTO_SELF_BOOKMARK }};
      const s = document.createElement('script');
      s.src = 'https://cdn.jsdelivr.net/gh/Oshchepkov23/uu-smart-helper@' + c.sha + '/uu-smart-helper.user.js';
      s.onerror = () => {{ window.__uuAutoNext = {{ failed: true }}; uuBoot(); }}; // немає мережі — працюємо як є
      (document.head || document.documentElement).appendChild(s);
      return;
    }}
  }} catch (_) {{}}
}}
window.__uuHelperLoaded = true;
// закладка вставляє скрипт із src; менеджер (Userscripts, Tampermonkey) — без нього
window.__uuBookmarklet = window.__uuAutoNext && window.__uuAutoNext.to ? !!window.__uuAutoNext.bookmark : !!(document.currentScript && document.currentScript.src);
{rd(US/'shim.js')}

/* ---------- Поза порталом (інші сайти університету або сторінка, куди перейшли з порталу):
   лише «Супутник» — темна тема, озвучування, кнопка «Портал». На iPad: торкніться закладки UU ще раз. ---------- */
if (location.hostname !== 'vo.uu.edu.ua') {{
  const cst = document.createElement('style');
  cst.textContent = {json.dumps(rd(SRC/'companion/companion.css'), ensure_ascii=False)};
  if (document.documentElement) (document.head || document.documentElement).appendChild(cst);
  else document.addEventListener('DOMContentLoaded', () => document.head.appendChild(cst), {{ once: true }});
{rd(SRC/'content/tts-normalize.js')}
{rd(SRC/'companion/companion.js')}
  return;
}}

/* ---------- Стилі ---------- */
(function addCss() {{
  const style = document.createElement('style');
  style.id = 'uu-smart-helper-css';
  style.textContent = {json.dumps(css, ensure_ascii=False)};
  const put = () => (document.head || document.documentElement).appendChild(style);
  if (document.documentElement) put();
  else new MutationObserver((m, o) => {{ if (document.documentElement) {{ o.disconnect(); put(); }} }}).observe(document, {{ childList: true }});
}})();

/* ---------- Темна тема до першої відмальовки ---------- */
(function early() {{
  if (!document.documentElement) {{ new MutationObserver((m, o) => {{ if (document.documentElement) {{ o.disconnect(); early(); }} }}).observe(document, {{ childList: true }}); return; }}
{rd(SRC/'content/early.js')}
}})();

function uuMain() {{
''' + "\n".join(f"/* ==== {p} ==== */\n"+(("window.__UU_WEBTTS__ = window.__UU_WEBTTS__ || "+json.dumps(WEBTTS)+";\n"+rd(US/'web-piper.js')) if p=='__webpiper__' else rd(SRC/p)) for p in main_parts) + f'''
/* ==== panel.js ==== */
{rd(US/'panel.js')}
/* ==== index.js ==== */
{rd(SRC/'content/index.js')}
}}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', uuMain, {{ once: true }});
else uuMain();
}})();
'''
(ROOT/'dist').mkdir(exist_ok=True)
out=out.replace('__UU_VERSION__', ver)
(ROOT/'dist'/'uu-smart-helper.user.js').write_text(out,encoding='utf-8')
print('ok', len(out)//1024, 'KB')
