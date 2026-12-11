# UU Smart Helper - оновлення в один клік.
# Запускається, коли розширення відкриває посилання uuhelper://update (реєструє інсталятор .bat).
# Завантажує свіжий zip лише з репозиторію GitHub і замінює файли в папці розширення.
# Нічого з адреси посилання не виконується: аргумент ігнорується.
param([string]$Link = '')
$ErrorActionPreference = 'Stop'
try { $Host.UI.RawUI.WindowTitle = 'UU Smart Helper - оновлення' } catch {}
try { $Host.UI.RawUI.BackgroundColor = 'Black'; Clear-Host } catch {}

$ZipUrl = 'https://github.com/Oshchepkov23/uu-smart-helper/raw/main/download/uu-smart-helper-chromium.zip'

function Say($text, $color = 'Gray') { Write-Host $text -ForegroundColor $color }

$zip = $null; $tmp = $null
try {
  $cfg = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'config.json') -Raw -Encoding UTF8 | ConvertFrom-Json
  $target = [string]$cfg.target
  if (-not $target -or -not (Test-Path -LiteralPath (Join-Path $target 'manifest.json'))) {
    throw "Не знайдено папку розширення ($target). Запустіть UU-Smart-Helper-Install.bat ще раз."
  }
  $old = (Get-Content -LiteralPath (Join-Path $target 'manifest.json') -Raw -Encoding UTF8 | ConvertFrom-Json).version

  Say ''
  Say '  UU Smart Helper - оновлення' 'Cyan'
  Say "  Зараз встановлено: $old" 'Gray'
  Say '  Завантажую нову версію з GitHub...' 'Gray'
  [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
  $ProgressPreference = 'SilentlyContinue'
  $zip = Join-Path $env:TEMP ('uu-upd-' + [guid]::NewGuid().ToString('N') + '.zip')
  $tmp = Join-Path $env:TEMP ('uu-upd-' + [guid]::NewGuid().ToString('N'))
  Invoke-WebRequest -UseBasicParsing -Uri $ZipUrl -OutFile $zip
  Expand-Archive -LiteralPath $zip -DestinationPath $tmp -Force

  $mf = Join-Path $tmp 'manifest.json'
  if (-not (Test-Path -LiteralPath $mf)) { throw 'Завантажений архів пошкоджений (немає manifest.json).' }
  $m = Get-Content -LiteralPath $mf -Raw -Encoding UTF8 | ConvertFrom-Json
  if ($m.name -notlike '*UU Smart Helper*') { throw 'Завантажено не той архів.' }
  $new = [string]$m.version

  # Замінюємо файли: спершу копіюємо нові, потім прибираємо зайві старі (manifest.json - останнім)
  Get-ChildItem -LiteralPath $tmp -Force | Where-Object { $_.Name -ne 'manifest.json' } |
    ForEach-Object { Copy-Item -LiteralPath $_.FullName -Destination $target -Recurse -Force }
  $keep = @{}
  Get-ChildItem -LiteralPath $tmp -Recurse -Force -File | ForEach-Object { $keep[$_.FullName.Substring($tmp.Length).TrimStart('\')] = 1 }
  Get-ChildItem -LiteralPath $target -Recurse -Force -File | ForEach-Object {
    $rel = $_.FullName.Substring($target.TrimEnd('\').Length).TrimStart('\')
    if (-not $keep.ContainsKey($rel)) { Remove-Item -LiteralPath $_.FullName -Force -ErrorAction SilentlyContinue }
  }
  Copy-Item -LiteralPath $mf -Destination (Join-Path $target 'manifest.json') -Force

  Say ''
  if ($new -eq $old) {
    Say "  Файли оновлено (версія $new)." 'Green'
  } else {
    Say "  [OK] Оновлено: $old -> $new" 'Green'
  }
  Say '  Розширення перезапуститься саме за кілька секунд. Це вікно закриється.' 'Gray'
  Start-Sleep -Seconds 5
} catch {
  Say ''
  Say "  [!] Не вдалося оновити: $($_.Exception.Message)" 'Yellow'
  Say '  Завантажте UU-Smart-Helper-Install.bat з GitHub і запустіть його - налаштування збережуться.' 'Yellow'
  Say ''
  Read-Host '  Натисніть Enter, щоб закрити'
} finally {
  if ($zip) { Remove-Item -LiteralPath $zip -Force -ErrorAction SilentlyContinue }
  if ($tmp) { Remove-Item -LiteralPath $tmp -Recurse -Force -ErrorAction SilentlyContinue }
}
