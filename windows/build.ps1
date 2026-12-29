# Crea in dist\ la cartella dell'app, lo zip e, se c'è Inno Setup, l'installatore.
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$version = (Get-Content "$root\package.json" -Raw | ConvertFrom-Json).version
$env:IMGDOT_VERSION = $version
$out = "$root\dist\imgDOT"
Remove-Item $out -Recurse -Force -ErrorAction SilentlyContinue

node "$root\scripts\fetch.mjs" pacchetto
if ($LASTEXITCODE) { throw 'Download delle parti non riuscito' }
dotnet publish "$PSScriptRoot\imgDOT.csproj" -c Release -o $out -p:Version=$version
if ($LASTEXITCODE) { throw 'Compilazione non riuscita' }

# Solo ciò che serve a funzionare, elencato per nome: niente dati o modelli di chi crea il pacchetto.
$app = New-Item "$out\app\training" -ItemType Directory -Force
foreach ($d in 'server', 'web', 'engine', 'engine-cpu') { Copy-Item "$root\$d" "$out\app\$d" -Recurse }
Copy-Item "$root\package.json", "$root\LICENSE", "$root\THIRD-PARTY.md", "$root\dist\node\node.exe" "$out\app"
Copy-Item "$root\training\train_cuda.py", "$root\training\lora_names.py", "$root\training\requirements-windows.txt" $app
# Librerie di Visual C++ accanto al motore: così funziona anche dove non sono installate.
$vs = & "${env:ProgramFiles(x86)}\Microsoft Visual Studio\Installer\vswhere.exe" -latest -products * -property installationPath
$redist = Get-ChildItem "$vs\VC\Redist\MSVC\*\x64\Microsoft.VC*.CRT", "$vs\VC\Redist\MSVC\*\x64\Microsoft.VC*.OpenMP" -Directory
if (-not $redist) { throw 'Librerie di Visual C++ non trovate' }
foreach ($e in 'engine', 'engine-cpu') { $redist | Get-ChildItem -Filter *.dll | Copy-Item -Destination "$out\app\$e" -Force }

Compress-Archive $out "$root\dist\imgDOT-$version-windows.zip" -Force
$iscc = "${env:ProgramFiles(x86)}\Inno Setup 6\ISCC.exe"
if (Test-Path $iscc) { & $iscc /Q "$PSScriptRoot\setup.iss"; if ($LASTEXITCODE) { throw 'Installatore non creato' } }
else { Write-Warning 'Inno Setup non trovato: creato solo lo zip.' }
