#!/bin/zsh
# Schermate della finestra del DMG, in chiaro e in scuro. Cambia il tema del sistema: solo per le macchine di GitHub.
[[ -n $CI ]] || { echo "Solo su GitHub Actions."; exit 1; }
mkdir -p schermate
for mode in false true; do
  osascript -e "tell application \"System Events\" to tell appearance preferences to set dark mode to $mode"
  sleep 2
  open dist/*.dmg
  sleep 8
  screencapture -x schermate/dmg-$([[ $mode == true ]] && echo scuro || echo chiaro).png
  hdiutil detach -quiet /Volumes/imgDOT
  sleep 2
done
