#!/usr/bin/env python3
"""Автоматичний випуск після push у main (запускає .github/workflows/release.yml).

  bump    — якщо змінено код (src/, userscript/, installer/…), а версію в src/manifest.json ні, піднімає останню цифру (1.5.2 -> 1.5.3)
  commit  — комітить зібрані файли (download/, uu-smart-helper.user.js) і оновлює код закладки в README

Встановлені розширення раз на 3 години порівнюють свою версію з src/manifest.json на GitHub
і пропонують оновитись, коли тут вища версія.
"""
import base64, hashlib, json, os, re, subprocess, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
MANIFEST = ROOT / 'src' / 'manifest.json'


def git(*args, check=True):
    return subprocess.run(['git', *args], cwd=ROOT, check=check, capture_output=True, text=True).stdout.strip()


def version() -> str:
    return json.loads(MANIFEST.read_text(encoding='utf-8'))['version']


def subject() -> str:
    s = git('log', '-1', '--format=%s')
    s = re.sub(r'\s*\[skip ci\]', '', s)
    return re.sub(r'^v?\d+(\.\d+)+\s*[:—-]\s*', '', s).strip() or 'оновлення'


def bump():
    before = os.environ.get('BEFORE', '')
    if not before or set(before) == {'0'}:
        print('Перший push гілки — версію не чіпаю'); return
    try:
        old = json.loads(git('show', f'{before}:src/manifest.json'))['version']
    except Exception:
        print('Не вдалося прочитати попередню версію'); return
    changed = git('diff', '--name-only', before, 'HEAD', '--', 'src', 'userscript', 'installer', 'piper', 'web-tts')
    if not changed:
        print('Код не змінено — версію не чіпаю'); return
    if version() != old:
        print(f'Версію вже змінено вручну: {old} -> {version()}'); return
    m = json.loads(MANIFEST.read_text(encoding='utf-8'))
    parts = [int(x) for x in m['version'].split('.')]
    parts[-1] += 1
    m['version'] = '.'.join(map(str, parts))
    MANIFEST.write_text(json.dumps(m, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    Path(ROOT / '.bumped').write_text('1')
    print(f'Версія піднята автоматично: {old} -> {m["version"]}')


def commit():
    git('config', 'user.name', 'github-actions[bot]')
    git('config', 'user.email', '41898282+github-actions[bot]@users.noreply.github.com')
    git('add', 'src/manifest.json', 'download', 'uu-smart-helper.user.js')
    ver = version()
    if git('diff', '--cached', '--name-only'):
        # список «- …» з опису коміту автора переносимо — його покаже картка «Що нового»
        body = [l for l in git('log', '-1', '--format=%B').splitlines()[1:] if re.match(r'\s*[-•*]\s+', l)]
        msg = (f'v{ver}: {subject()}' + ('\n\n' + '\n'.join(body) if body else '')) if (ROOT / '.bumped').exists() else f'Збірка v{ver} (автоматично)'
        git('commit', '-m', msg.replace('\n', ' [skip ci]\n', 1) if '\n' in msg else msg + ' [skip ci]')
    else:
        print('Збірка не змінилась')

    # Код закладки (iPad без застосунку): коміт, де лежить актуальний userscript, + контроль цілісності SRI
    sha = git('log', '-1', '--format=%H', '--', 'uu-smart-helper.user.js')
    readme = ROOT / 'README.md'
    sri = 'sha384-' + base64.b64encode(hashlib.sha384((ROOT / 'uu-smart-helper.user.js').read_bytes()).digest()).decode()
    text = readme.read_text(encoding='utf-8')
    new = re.sub(r"uu-smart-helper@[0-9a-f]{40}/uu-smart-helper\.user\.js';s\.integrity='sha384-[^']+'",
                 f"uu-smart-helper@{sha}/uu-smart-helper.user.js';s.integrity='{sri}'", text)
    if new != text:
        readme.write_text(new, encoding='utf-8')
        git('add', 'README.md')
        git('commit', '-m', f'README: код закладки v{ver} [skip ci]')
    print(git('log', '--oneline', '-3'))


if __name__ == '__main__':
    {'bump': bump, 'commit': commit}[sys.argv[1]]()
