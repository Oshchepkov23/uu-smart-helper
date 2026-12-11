# UU Smart Helper - оновлення.
#   uu-update.ps1 uuhelper://update  - вручну, кнопкою «Оновити зараз» у розширенні (вікно з ходом оновлення)
#   uu-update.ps1 auto               - тихо, із Планувальника завдань Windows: якщо нова версія вийшла
#                                      4+ дні тому, а її так і не встановили - ставить сама (заради безпеки)
#   uu-update.ps1 register           - реєструє завдання в Планувальнику (робить інсталятор)
# Завантажує лише з репозиторію GitHub автора. Аргумент посилання не виконується.
param([string]$Link = '')
$ErrorActionPreference = 'Stop'

$Repo = 'Oshchepkov23/uu-smart-helper'
$ZipUrl = "https://github.com/$Repo/raw/main/download/uu-smart-helper-chromium.zip"
$ManifestUrl = "https://raw.githubusercontent.com/$Repo/main/src/manifest.json"
$AutoAfterDays = 4
$TaskName = 'UU Smart Helper Update'
$Mode = if ($Link -eq 'auto') { 'auto' } elseif ($Link -eq 'register') { 'register' } else { 'manual' }
$Silent = $Mode -ne 'manual'

$LogFile = Join-Path $PSScriptRoot 'update.log'
function Log($text) {
  try {
    $line = (Get-Date -Format 'yyyy-MM-dd HH:mm') + '  ' + $text
    $old = if (Test-Path -LiteralPath $LogFile) { @(Get-Content -LiteralPath $LogFile -Encoding UTF8 | Select-Object -Last 200) } else { @() }
    [IO.File]::WriteAllLines($LogFile, [string[]]($old + $line), (New-Object Text.UTF8Encoding($true)))
  } catch {}
}
function Say($text, $color = 'Gray') { if (-not $Silent) { Write-Host $text -ForegroundColor $color } }
function Ver($v) { try { return [version]([string]$v) } catch { return [version]'0.0' } }

# ---------- Реєстрація завдання в Планувальнику (лише для поточного користувача, без прав адміністратора) ----------
function Register-AutoTask {
  $ps = (Get-Command powershell.exe).Source
  $arg = '-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File "' + $PSCommandPath + '" auto'
  try {
    $action = New-ScheduledTaskAction -Execute $ps -Argument $arg
    $triggers = @(
      (New-ScheduledTaskTrigger -AtLogOn -User "$env:USERDOMAIN\$env:USERNAME"),
      (New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(15) -RepetitionInterval (New-TimeSpan -Hours 12) -RepetitionDuration (New-TimeSpan -Days 3650))
    )
    $settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Minutes 10) -MultipleInstances IgnoreNew
    Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $triggers -Settings $settings -Description 'Встановлює оновлення UU Smart Helper, якщо його не встановили вручну протягом 4 днів (безпека).' -Force | Out-Null
  } catch {
    # запасний варіант - schtasks (старіші Windows)
    & schtasks.exe /Create /F /SC HOURLY /MO 12 /TN $TaskName /TR "`"$ps`" $arg" | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'Не вдалося створити завдання в Планувальнику' }
  }
  Log 'Автооновлення увімкнено (Планувальник завдань)'
}

if ($Mode -eq 'register') {
  try { Register-AutoTask; exit 0 } catch { Log "Помилка реєстрації: $($_.Exception.Message)"; exit 1 }
}

if (-not $Silent) {
  try { $Host.UI.RawUI.WindowTitle = 'UU Smart Helper - оновлення' } catch {}
  try { $Host.UI.RawUI.BackgroundColor = 'Black'; Clear-Host } catch {}
}

# одночасно працює лише одне оновлення
$lock = $null
try { $lock = [IO.File]::Open((Join-Path $PSScriptRoot 'update.lock'), 'OpenOrCreate', 'ReadWrite', 'None') } catch { if ($Silent) { exit 0 } }

$zip = $null; $tmp = $null
try {
  [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
  $ProgressPreference = 'SilentlyContinue'
  $cfg = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'config.json') -Raw -Encoding UTF8 | ConvertFrom-Json
  $target = [string]$cfg.target
  if (-not $target -or -not (Test-Path -LiteralPath (Join-Path $target 'manifest.json'))) {
    throw "Не знайдено папку розширення ($target). Запустіть UU-Smart-Helper-Install.bat ще раз."
  }
  $old = [string](Get-Content -LiteralPath (Join-Path $target 'manifest.json') -Raw -Encoding UTF8 | ConvertFrom-Json).version

  if ($Mode -eq 'auto') {
    # Тихий режим: чи є новіша версія і скільки днів вона чекає
    $remote = [string](Invoke-RestMethod -UseBasicParsing -Uri ($ManifestUrl + '?t=' + [DateTimeOffset]::UtcNow.ToUnixTimeSeconds())).version
    $stateFile = Join-Path $PSScriptRoot 'state.json'
    $state = if (Test-Path -LiteralPath $stateFile) { Get-Content -LiteralPath $stateFile -Raw -Encoding UTF8 | ConvertFrom-Json } else { $null }
    if ((Ver $remote) -le (Ver $old)) { exit 0 }
    if (-not $state -or $state.version -ne $remote) {
      $state = [pscustomobject]@{ version = $remote; firstSeen = (Get-Date).ToString('o') }
      [IO.File]::WriteAllText($stateFile, ($state | ConvertTo-Json), (New-Object Text.UTF8Encoding($false)))
      Log "Знайдено версію $remote (встановлено $old). Автоматично - через $AutoAfterDays дн., якщо не оновлять вручну."
      exit 0
    }
    $waited = ((Get-Date) - [datetime]::Parse($state.firstSeen)).TotalDays
    if ($waited -lt $AutoAfterDays) { exit 0 }
    Log "Версія $remote чекає $([math]::Floor($waited)) дн. - встановлюю автоматично (безпека)"
  }

  Say ''
  Say '  UU Smart Helper - оновлення' 'Cyan'
  Say "  Зараз встановлено: $old" 'Gray'
  Say '  Завантажую нову версію з GitHub...' 'Gray'
  $zip = Join-Path $env:TEMP ('uu-upd-' + [guid]::NewGuid().ToString('N') + '.zip')
  $tmp = Join-Path $env:TEMP ('uu-upd-' + [guid]::NewGuid().ToString('N'))
  Invoke-WebRequest -UseBasicParsing -Uri $ZipUrl -OutFile $zip
  Expand-Archive -LiteralPath $zip -DestinationPath $tmp -Force

  $mf = Join-Path $tmp 'manifest.json'
  if (-not (Test-Path -LiteralPath $mf)) { throw 'Завантажений архів пошкоджений (немає manifest.json).' }
  $m = Get-Content -LiteralPath $mf -Raw -Encoding UTF8 | ConvertFrom-Json
  if ($m.name -notlike '*UU Smart Helper*') { throw 'Завантажено не той архів.' }
  $new = [string]$m.version

  # Замінюємо файли: спершу нові, потім прибираємо зайві старі; manifest.json - останнім
  Get-ChildItem -LiteralPath $tmp -Force | Where-Object { $_.Name -ne 'manifest.json' } |
    ForEach-Object { Copy-Item -LiteralPath $_.FullName -Destination $target -Recurse -Force }
  $keep = @{}
  Get-ChildItem -LiteralPath $tmp -Recurse -Force -File | ForEach-Object { $keep[$_.FullName.Substring($tmp.Length).TrimStart('\')] = 1 }
  Get-ChildItem -LiteralPath $target -Recurse -Force -File | ForEach-Object {
    $rel = $_.FullName.Substring($target.TrimEnd('\').Length).TrimStart('\')
    if (-not $keep.ContainsKey($rel)) { Remove-Item -LiteralPath $_.FullName -Force -ErrorAction SilentlyContinue }
  }
  Copy-Item -LiteralPath $mf -Destination (Join-Path $target 'manifest.json') -Force
  Remove-Item -LiteralPath (Join-Path $PSScriptRoot 'state.json') -Force -ErrorAction SilentlyContinue
  Log "Оновлено: $old -> $new ($Mode)"

  # Оновлювач теж оновлюється: нова копія лежить в архіві в папці updater/
  $fresh = Join-Path $tmp 'updater\uu-update.ps1'
  if ((Test-Path -LiteralPath $fresh) -and ((Get-FileHash -LiteralPath $fresh).Hash -ne (Get-FileHash -LiteralPath $PSCommandPath).Hash)) {
    $bytes = [IO.File]::ReadAllBytes($fresh)
    [IO.File]::WriteAllBytes($PSCommandPath, $bytes)
    Log 'Оновлювач оновлено'
    try { & (Get-Command powershell.exe).Source -NoProfile -ExecutionPolicy Bypass -File $PSCommandPath register | Out-Null } catch {}
  } elseif (-not (Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue)) {
    try { Register-AutoTask } catch {}
  }

  Say ''
  if ($new -eq $old) { Say "  Файли оновлено (версія $new)." 'Green' } else { Say "  [OK] Оновлено: $old -> $new" 'Green' }
  Say '  Розширення перезапуститься саме за кілька секунд. Це вікно закриється.' 'Gray'
  if (-not $Silent) { Start-Sleep -Seconds 5 }
} catch {
  Log "Помилка ($Mode): $($_.Exception.Message)"
  if (-not $Silent) {
    Say ''
    Say "  [!] Не вдалося оновити: $($_.Exception.Message)" 'Yellow'
    Say '  Завантажте UU-Smart-Helper-Install.bat з GitHub і запустіть його - налаштування збережуться.' 'Yellow'
    Say ''
    Read-Host '  Натисніть Enter, щоб закрити'
  }
} finally {
  if ($zip) { Remove-Item -LiteralPath $zip -Force -ErrorAction SilentlyContinue }
  if ($tmp) { Remove-Item -LiteralPath $tmp -Recurse -Force -ErrorAction SilentlyContinue }
  if ($lock) { $lock.Close() }
}
