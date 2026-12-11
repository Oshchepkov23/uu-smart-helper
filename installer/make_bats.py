# Збирає UU-Smart-Helper-Install.bat і UU-Smart-Helper-Fix.bat у dist/ (спершу запустіть build.py)
import base64, textwrap
from pathlib import Path
HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
payload=(ROOT/'dist'/'uu-smart-helper-chromium.zip').read_bytes()
b64="\n".join(textwrap.wrap(base64.b64encode(payload).decode(),76))
def build(ps_file, out, title):
    ps=(HERE/ps_file).read_text(encoding='utf-8').replace("""Start-Process explorer.exe -ArgumentList "`"$target`"" -ErrorAction SilentlyContinue
""","")
    ps=ps.replace("""  Say '  Після цього відкрийте vo.uu.edu.ua — усе запрацює саме.' 'Green'""","""  Say '  Після цього відкрийте vo.uu.edu.ua і увійдіть один раз —' 'Green'
  Say '  розширення запитає «Входити автоматично?» — натисніть «Так». Більше пароль не потрібен.' 'Green'""")
    srv=(ROOT/'piper'/'uu-piper-server.ps1').read_text(encoding='utf-8')
    assert "'@" not in srv
    upd=(HERE/'uu-update.ps1').read_text(encoding='utf-8')
    assert "'@" not in upd
    ps = ("$PiperServerScript = @'\n" + srv.rstrip('\n') + "\n'@\n"
          + "$UpdaterScript = @'\n" + upd.rstrip('\n') + "\n'@\n"
          + (HERE/'register-updater.ps1').read_text(encoding='utf-8') + ps)
    head = f'''@echo off
setlocal
title {title}
set "UUH_SELF=%~f0"
powershell -NoProfile -ExecutionPolicy Bypass -Command "$t=[IO.File]::ReadAllText($env:UUH_SELF,[Text.Encoding]::UTF8);$m='##'+'PS-BEGIN';$i=$t.IndexOf($m);iex $t.Substring($i+$m.Length)"
if errorlevel 1 (
  echo.
  echo   Error. Take a screenshot of this window and send it.
)
echo.
pause
exit /b
'''
    body = head + "##PS-BEGIN\n" + ps + "\n<#\n##PAYLOAD\n" + b64 + "\n#>\n"
    import re
    assert not re.search('[\u2018\u2019\u201a\u201b\u201c\u201d\u201e]', ps), 'PowerShell-unsafe quote'
    assert body.count("##PS-BEGIN")==1 and body.count("##PAYLOAD")==1
    (ROOT/'dist'/out).write_bytes(body.replace('\r\n','\n').replace('\n','\r\n').encode('utf-8'))
build('install.ps1','UU-Smart-Helper-Install.bat','UU Smart Helper')
build('fix.ps1','UU-Smart-Helper-Fix.bat','UU Smart Helper Fix')
