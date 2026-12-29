# Schermate dell'installatore e dell'app su un vero Windows. Installa davvero: solo per le macchine di GitHub.
if (-not $env:CI) { throw 'Solo su GitHub Actions.' }
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
$keys = New-Object -ComObject WScript.Shell
New-Item schermate -ItemType Directory -Force | Out-Null
function Shot($name) {
  $b = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
  $i = New-Object System.Drawing.Bitmap $b.Width, $b.Height
  [System.Drawing.Graphics]::FromImage($i).CopyFromScreen($b.Location, [System.Drawing.Point]::Empty, $b.Size)
  $i.Save("$pwd\schermate\$name.png")
}
function Theme($light) {
  foreach ($k in 'AppsUseLightTheme', 'SystemUsesLightTheme') { Set-ItemProperty HKCU:\Software\Microsoft\Windows\CurrentVersion\Themes\Personalize $k $light -Type DWord -Force }
}
function Enter { [void]$keys.AppActivate('imgDOT'); Start-Sleep 1; $keys.SendKeys('{ENTER}'); Start-Sleep 2 }
New-Item HKCU:\Software\Microsoft\Windows\CurrentVersion\Themes\Personalize -Force -ErrorAction SilentlyContinue | Out-Null
(New-Object -ComObject Shell.Application).MinimizeAll()
$setup = (Get-Item dist\*setup.exe).FullName

Theme 0
Start-Process $setup '/LANG=en'; Start-Sleep 7; Shot '1-benvenuto-scuro'
Enter; Shot '2-scelte-scuro'
Get-Process *setup* | Stop-Process -Force; Start-Sleep 2

Theme 1
Start-Process $setup '/LANG=it'; Start-Sleep 7; Shot '3-benvenuto-chiaro'
Enter; Shot '4-scelte-chiaro'
Enter; Shot '5-installazione'
# Il collegamento nel menu Start è tra le ultime cose create: prima di allora non bisogna premere nulla.
for ($i = 0; $i -lt 90 -and -not (Test-Path "$env:APPDATA\Microsoft\Windows\Start Menu\Programs\imgDOT.lnk"); $i++) { Start-Sleep 1; if ($i -eq 3) { Shot '5b-installazione' } }
Start-Sleep 8; Shot '6-fine'
Enter; Start-Sleep 5; Shot '7-app-apertura'
Start-Sleep 14; Shot '8-app-lingua'
Enter; Start-Sleep 4; Shot '9-app-modelli'
Get-Process imgDOT, node -ErrorAction SilentlyContinue | Select-Object Name, Id, Path | Format-Table | Out-String | Write-Host
Get-Process imgDOT -ErrorAction SilentlyContinue | ForEach-Object { [void]$_.CloseMainWindow() }
Start-Sleep 6
$left = Get-Process imgDOT -ErrorAction SilentlyContinue
Write-Host "Aperta ancora dopo la chiusura: $([bool]$left)"
