import json, re
from pathlib import Path
ROOT=Path(__file__).resolve().parent.parent; SRC=ROOT/'src'; US=ROOT/'userscript'
ver=json.loads((SRC/'manifest.json').read_text(encoding='utf-8'))['version']
rd=lambda p: Path(p).read_text(encoding='utf-8')
css=rd(SRC/'content/content.css')+rd(US/'panel.css')
main_parts=['content/utils.js','shared/deadlines.js','content/cleaner.js','content/courses.js','content/quiz-guard.js','content/tts-normalize.js','content/tts.js','content/session.js','content/autologin.js','content/live.js']
out=f'''// ==UserScript==
// @name         UU Smart Helper
// @namespace    uu-smart-helper
// @version      {ver}
// @description  Портал vo.uu.edu.ua: темна тема, автовхід, захист тестів, дедлайни, обрані курси, озвучування. Для Safari на iPad (Userscripts) та інших браузерів.
// @match        https://vo.uu.edu.ua/*
// @match        https://uu.edu.ua/*
// @match        https://*.uu.edu.ua/*
// @run-at       document-start
// @inject-into  content
// @noframes
// @grant        GM.getValue
// @grant        GM.setValue
// @grant        GM.deleteValue
// @grant        GM.info
// ==/UserScript==

(function () {{
'use strict';
if (window.__uuHelperLoaded) return;
window.__uuHelperLoaded = true;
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
''' + "\n".join(f"/* ==== {p} ==== */\n"+rd(SRC/p) for p in main_parts) + f'''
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
(ROOT/'dist'/'uu-smart-helper.user.js').write_text(out,encoding='utf-8')
print('ok', len(out)//1024, 'KB')
