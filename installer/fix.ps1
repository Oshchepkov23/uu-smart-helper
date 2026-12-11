$ErrorActionPreference = 'Stop'
try { $Host.UI.RawUI.WindowTitle = 'UU Smart Helper — перевірка і ремонт' } catch {}
function Say($t, $c = 'Gray') { Write-Host $t -ForegroundColor $c }
$report = New-Object System.Collections.Generic.List[string]
function Rep($t) { $report.Add($t) }

Say ''
Say '  ============================================' 'Cyan'
Say '     UU Smart Helper — перевірка і ремонт'      'Cyan'
Say '  ============================================' 'Cyan'
Say ''

# ---------- 1. Папка розширення: знайти і оновити файли ----------
$cands = @('D:\UU-Smart-Helper', (Join-Path $env:LOCALAPPDATA 'UU-Smart-Helper'))
$target = $cands | Where-Object { Test-Path (Join-Path $_ 'manifest.json') } | Select-Object -First 1
if (-not $target) {
  $target = if (Test-Path 'D:\') { 'D:\UU-Smart-Helper' } else { $cands[1] }
}
try { New-Item -ItemType Directory -Path $target -Force | Out-Null } catch { $target = $cands[1]; New-Item -ItemType Directory -Path $target -Force | Out-Null }

$text = [IO.File]::ReadAllText($env:UUH_SELF, [Text.Encoding]::UTF8)
$mark = '##' + 'PAYLOAD'
$s = $text.IndexOf($mark) + $mark.Length
$e = $text.IndexOf('#>', $s)
$b64 = $text.Substring($s, $e - $s) -replace '\s', ''
$bytes = [Convert]::FromBase64String($b64)
$zip = Join-Path $env:TEMP ('uuh-' + [guid]::NewGuid().ToString('N') + '.zip')
[IO.File]::WriteAllBytes($zip, $bytes)
Get-ChildItem -LiteralPath $target -Force | Remove-Item -Recurse -Force
Expand-Archive -LiteralPath $zip -DestinationPath $target -Force
Remove-Item $zip -Force -ErrorAction SilentlyContinue
$ver = (Get-Content (Join-Path $target 'manifest.json') -Raw -Encoding UTF8 | ConvertFrom-Json).version
Say "  [OK] Файли оновлено: $target (версія $ver)" 'Green'
Rep "Папка: $target, версія файлів $ver"

# ---------- Оновлення в один клік (посилання uuhelper://update) ----------
if (Get-Command Register-UUUpdater -ErrorAction SilentlyContinue) {
  try { $null = Register-UUUpdater $target; Say '  [OK] Оновлення в один клік увімкнено; якщо 4 дні не оновлювати - встановиться само (безпека).' 'Green' }
  catch { Say "  Оновлення в один клік не налаштовано: $($_.Exception.Message)" 'Yellow' }
}

# ---------- 2. Chrome ----------
$chrome = @("$env:ProgramFiles\Google\Chrome\Application\chrome.exe", "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe", "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe") |
  Where-Object { Test-Path $_ } | Select-Object -First 1
if ($chrome) { $cv = (Get-Item $chrome).VersionInfo.ProductVersion; Rep "Chrome $cv"; Say "  [OK] Chrome $cv" 'Green' }
else { Rep 'Chrome не знайдено'; Say '  [!] Google Chrome не знайдено' 'Yellow' }

# ---------- 3. Налаштування розширення в профілях Chrome ----------
$userData = Join-Path $env:LOCALAPPDATA 'Google\Chrome\User Data'
$problems = @()
$found = $false
$parseFailed = $false
function Norm($p) { if ($p) { ($p -replace '/', '\').TrimEnd('\').ToLowerInvariant() } }
$tNorm = Norm $target

if (Test-Path $userData) {
  $profiles = Get-ChildItem $userData -Directory | Where-Object { $_.Name -eq 'Default' -or $_.Name -like 'Profile *' }
  foreach ($p in $profiles) {
    $settings = @{}
    $restricted = @()
    foreach ($fileName in @('Preferences', 'Secure Preferences')) {
      $f = Join-Path $p.FullName $fileName
      if (-not (Test-Path $f)) { continue }
      try { $j = Get-Content $f -Raw -Encoding UTF8 | ConvertFrom-Json } catch { $parseFailed = $true; Rep "Не вдалося прочитати $($p.Name)\$fileName"; continue }
      if ($j.extensions.settings) {
        foreach ($prop in $j.extensions.settings.PSObject.Properties) { $settings[$prop.Name] = $prop.Value }
      }
      if ($j.extensions.user_permissions.restricted_sites) { $restricted += $j.extensions.user_permissions.restricted_sites }
    }
    foreach ($id in $settings.Keys) {
      $x = $settings[$id]
      $path = Norm $x.path
      $isOurs = ($path -and ($path -eq $tNorm -or $path -like '*uu-smart-helper*'))
      if (-not $isOurs) { continue }
      $found = $true
      Rep "Профіль '$($p.Name)': id $id, шлях $($x.path)"
      Say "  [OK] Знайдено в профілі Chrome «$($p.Name)»" 'Green'
      if ((Norm $x.path) -ne $tNorm) {
        $problems += "Розширення завантажене з іншої папки: $($x.path). Видаліть його в chrome://extensions і завантажте знову з $target"
      }
      $dis = $x.disable_reasons
      if (($dis -is [array] -and $dis.Count -gt 0) -or ($dis -is [int] -and $dis -ne 0) -or ($x.state -eq 0)) {
        $problems += 'Розширення ВИМКНЕНЕ. Увімкніть перемикач на його картці в chrome://extensions.'
        Rep "disable_reasons: $($dis | ConvertTo-Json -Compress)"
      }
      if ($x.withholding_permissions -eq $true) {
        $granted = @($x.runtime_granted_permissions.explicit_host) + @($x.runtime_granted_permissions.scriptable_host) -join ' '
        Rep "withholding_permissions: true; granted: $granted"
        if ($granted -notmatch 'vo\.uu\.edu\.ua|<all_urls>') {
          $problems += 'Доступ до сайту = «При натисканні» — тому розширення не працює на порталі.'
        }
      }
    }
    if ($restricted | Where-Object { $_ -match 'uu\.edu\.ua' }) {
      $problems += "У профілі «$($p.Name)» сайт vo.uu.edu.ua заборонено для ВСІХ розширень (налаштування «пазла»)."
      Rep "restricted_sites: $($restricted -join ', ')"
    }
  }
}
if (-not $found -and -not $parseFailed) {
  $problems += 'Chrome не знайшов розширення UU Smart Helper (воно не завантажене або Chrome ще не зберіг налаштування — закрийте й відкрийте Chrome).'
  Rep 'Розширення в профілях не знайдено'
}

# ---------- 4. Політики (компʼютер організації) ----------
foreach ($hive in 'HKLM:', 'HKCU:') {
  $k = "$hive\SOFTWARE\Policies\Google\Chrome"
  if (Test-Path $k) {
    $pol = Get-ItemProperty $k
    $names = ($pol.PSObject.Properties | Where-Object { $_.Name -notlike 'PS*' } | ForEach-Object { $_.Name }) -join ', '
    Rep "Політики $hive : $names"
    if ($pol.ExtensionSettings -and $pol.ExtensionSettings -match 'runtime_blocked_hosts') {
      $problems += 'Політика Chrome забороняє розширенням деякі сайти (runtime_blocked_hosts). Таке ставить адміністратор компʼютера.'
    }
    if ($pol.DeveloperToolsAvailability -eq 2 -or $pol.ExtensionDeveloperModeSettings -eq 1) {
      $problems += 'Політика Chrome забороняє режим розробника — розширення з папки не працюватимуть.'
    }
  }
}

# ---------- 5. Підсумок ----------
Say ''
if ($problems.Count -eq 0) {
  Say '  Налаштування Chrome в порядку.' 'Green'
  Say ''
  Say '  Зробіть 2 кроки:' 'Cyan'
  Say '   1. chrome://extensions → на картці UU Smart Helper натисніть круглу стрілку (оновити).' 'White'
  Say '   2. Поверніться на портал і натисніть Ctrl+F5.' 'White'
} else {
  Say '  ЗНАЙДЕНО ПРИЧИНУ:' 'Yellow'
  foreach ($pr in $problems) { Say "   • $pr" 'Yellow'; Rep "ПРОБЛЕМА: $pr" }
  Say ''
  Say '  Як виправити (1 хвилина):' 'Cyan'
  Say '   1. Відкрийте портал vo.uu.edu.ua.' 'White'
  Say '   2. Натисніть значок пазла праворуч від адреси → UU Smart Helper.' 'White'
  Say '      Якщо є кнопка «Надати доступ» — натисніть її і «Дозволити».' 'White'
  Say '   3. Або: chrome://extensions → «Сведения» на картці → «Доступ к сайтам» → «На всех сайтах».' 'White'
  Say '   4. Якщо сайт заборонено для всіх розширень: на порталі натисніть пазл → вгорі' 'White'
  Say '      «Расширения могут читать и изменять сайт» → увімкнути.' 'White'
  Say '   5. Натисніть круглу стрілку на картці розширення і Ctrl+F5 на порталі.' 'White'
}

$out = ($report -join "`r`n")
$file = Join-Path ([Environment]::GetFolderPath('Desktop')) 'UU-Helper-zvit.txt'
try { [IO.File]::WriteAllText($file, $out, [Text.Encoding]::UTF8) } catch {}
try { Set-Clipboard -Value $out } catch {}
Say ''
Say '  Звіт скопійовано в буфер і збережено на робочий стіл: UU-Helper-zvit.txt' 'DarkGray'
Say '  Якщо не запрацює — вставте звіт (Ctrl+V) у чат. Паролів і особистих даних у ньому немає.' 'DarkGray'
Say ''
if ($chrome) { try { Start-Process $chrome 'https://vo.uu.edu.ua/' } catch {} }
return
