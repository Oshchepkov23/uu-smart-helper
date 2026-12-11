# Реєструє посилання uuhelper://update для оновлення в один клік та автооновлення через 4 дні (лише для поточного користувача, без прав адміністратора)
function Register-UUUpdater([string]$target) {
  $dir = Join-Path (Split-Path -Parent $target) 'UU-Smart-Helper-Updater'
  try { New-Item -ItemType Directory -Force -Path $dir | Out-Null } catch {
    $dir = Join-Path $env:LOCALAPPDATA 'UU-Smart-Helper-Updater'
    New-Item -ItemType Directory -Force -Path $dir | Out-Null
  }
  $script = Join-Path $dir 'uu-update.ps1'
  [IO.File]::WriteAllText($script, $UpdaterScript, (New-Object Text.UTF8Encoding($true)))
  $cfg = [ordered]@{ target = $target }
  [IO.File]::WriteAllText((Join-Path $dir 'config.json'), ($cfg | ConvertTo-Json), (New-Object Text.UTF8Encoding($false)))

  $ps = (Get-Command powershell.exe).Source
  $key = 'HKCU:\Software\Classes\uuhelper'
  New-Item -Path "$key\shell\open\command" -Force | Out-Null
  Set-ItemProperty -LiteralPath $key -Name '(default)' -Value 'URL:UU Smart Helper Update'
  New-ItemProperty -LiteralPath $key -Name 'URL Protocol' -Value '' -PropertyType String -Force | Out-Null
  Set-ItemProperty -LiteralPath "$key\shell\open\command" -Name '(default)' -Value ('"' + $ps + '" -NoProfile -ExecutionPolicy Bypass -File "' + $script + '" "%1"')
  # Автооновлення через 4 дні (Планувальник завдань, без прав адміністратора)
  & $ps -NoProfile -ExecutionPolicy Bypass -File $script register | Out-Null
  return $dir
}
