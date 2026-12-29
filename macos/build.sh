#!/bin/zsh
# Crea "imgDOT.app".
#   zsh macos/build.sh             nella cartella del progetto, che continua a usare: per lavorare ai sorgenti
#   zsh macos/build.sh pacchetto   in dist/, completa di Node e motore, con il file .dmg da distribuire
set -e
ROOT=${0:A:h:h}
RELEASE=${1:+1}
VERSION=$(plutil -extract version raw "$ROOT/package.json")
APP="$ROOT/${RELEASE:+dist/}imgDOT.app"
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT

rm -rf "$APP/Contents" # la cartella resta la stessa: il Dock continua a riconoscerla
RES="$APP/Contents/Resources"
mkdir -p "$APP/Contents/MacOS" "$RES" "$TMP/icon.iconset"
swiftc -O -target arm64-apple-macosx14.0 "$ROOT/macos/main.swift" -o "$APP/Contents/MacOS/imgDOT"
swiftc "$ROOT/macos/icon.swift" -o "$TMP/icon"
"$TMP/icon" "$ROOT/web/icon.svg" "$TMP/icon.iconset"
# Il nome cambia insieme al disegno: così macOS non mostra una vecchia icona in memoria.
ICON="icon-$(shasum "$ROOT/web/icon.svg" | cut -c1-8)"
iconutil -c icns "$TMP/icon.iconset" -o "$RES/$ICON.icns"

PLIST="$APP/Contents/Info.plist"
plutil -create xml1 "$PLIST"
set_key() { plutil -insert "$1" "$2" "$3" "$PLIST"; }
set_key CFBundleName -string "imgDOT"
[[ -n $RELEASE ]] && ID=app.imgdot || ID=local.imgdot.app
set_key CFBundleIdentifier -string "$ID"
set_key CFBundleExecutable -string imgDOT
set_key CFBundleIconFile -string "$ICON"
set_key CFBundlePackageType -string APPL
set_key CFBundleShortVersionString -string "$VERSION"
set_key CFBundleVersion -string "$(date +%Y%m%d%H%M)"
set_key CFBundleDevelopmentRegion -string en
set_key CFBundleLocalizations -json '["en","it","es","fr","de"]'
set_key NSHighResolutionCapable -bool YES
set_key NSAppTransportSecurity -json '{"NSAllowsLocalNetworking":true}'

if [[ -z $RELEASE ]]; then
  set_key LSMinimumSystemVersion -string 14.0
  set_key ProjectRoot -string "$ROOT"
  codesign --force --sign - "$APP"
  touch "$APP"
  /System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister -f "$APP" || true
  echo "Creata: $APP"
  exit
fi

set_key LSMinimumSystemVersion -string 26.0 # lo richiede il motore
# Solo ciò che serve a funzionare, elencato per nome: niente dati, modelli o ambienti di chi crea il pacchetto.
mkdir -p "$RES/app/training" "$RES/app/engine"
cp -R "$ROOT/server" "$ROOT/web" "$ROOT/package.json" "$ROOT/LICENSE" "$ROOT/THIRD-PARTY.md" "$RES/app/"
cp "$ROOT/training/"{train.py,convert.py,lora_names.py,requirements-mac.txt} "$RES/app/training/"
cp "$ROOT/engine/"{sd-server,libstable-diffusion.dylib,*.txt} "$RES/app/engine/"
NODE=${IMGDOT_NODE:-$ROOT/dist/node/bin/node}
lipo "$NODE" -thin arm64 -output "$RES/node" 2>/dev/null || cp "$NODE" "$RES/node"
chmod +x "$RES/node" "$RES/app/engine/sd-server"
# Il pacchetto è solo per Apple Silicon: si toglie la metà del motore scritta per i Mac Intel.
for f in "$RES/app/engine/libstable-diffusion.dylib" "$RES/app/engine/sd-server"; do lipo "$f" -thin arm64 -output "$f" 2>/dev/null || true; codesign --force --sign - "$f"; done
# Node ha bisogno di questi permessi per compilare il codice mentre gira.
print '<?xml version="1.0"?><plist version="1.0"><dict><key>com.apple.security.cs.allow-jit</key><true/></dict></plist>' > "$TMP/node.plist"
codesign --force --sign - --entitlements "$TMP/node.plist" "$RES/node"
codesign --force --sign - "$APP"
codesign --verify --deep --strict "$APP"

# La finestra del DMG: sfondo, icone al loro posto e icona del disco, preparati su un'immagine ancora scrivibile.
DMG="$ROOT/dist/imgDOT-$VERSION-mac.dmg"
swiftc "$ROOT/macos/dmg.swift" -o "$TMP/dmgtool"
mkdir -p "$TMP/dmg/.background"
cp -R "$APP" "$TMP/dmg/"
cp "$ROOT/macos/dmg/background.tiff" "$TMP/dmg/.background/"
ln -s /Applications "$TMP/dmg/Applications"
rm -f "$DMG"
hdiutil create -quiet -volname imgDOT -srcfolder "$TMP/dmg" -fs HFS+ -format UDRW "$TMP/rw.dmg"
VOL=$(hdiutil attach "$TMP/rw.dmg" -nobrowse -noautoopen | awk -F'\t' '/\/Volumes\// { print $NF }')
"$TMP/dmgtool" icona "$VOL" "$RES/$ICON.icns"
"$TMP/dmgtool" finestra "$VOL"
rm -rf "$VOL/.fseventsd" "$VOL/.Trashes"
sync
for i in 1 2 3 4 5; do hdiutil detach -quiet "$VOL" && break; sleep 1; done
hdiutil convert -quiet "$TMP/rw.dmg" -format UDZO -imagekey zlib-level=9 -o "$DMG"
# L'icona sul file non sopravvive a un download diretto, dentro uno zip sì: si distribuiscono entrambi.
mkdir "$TMP/zip"
cp "$DMG" "$TMP/zip/imgDOT.dmg"
"$TMP/dmgtool" icona "$TMP/zip/imgDOT.dmg" "$RES/$ICON.icns"
rm -f "${DMG%.dmg}.zip"
ditto -c -k --sequesterRsrc "$TMP/zip/imgDOT.dmg" "${DMG%.dmg}.zip"
echo "Creati: $DMG e .zip"
