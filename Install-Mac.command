#!/bin/bash
set -euo pipefail

EXT_ID="com.textcomposer.panel"
SRC_DIR="$(cd "$(dirname "$0")" && pwd)"
DEST_ROOT="$HOME/Library/Application Support/Adobe/CEP/extensions"
DEST="$DEST_ROOT/$EXT_ID"
INSTALLED_OK=0

show_error() {
  local msg="$1"
  osascript - "$msg" <<'APPLESCRIPT' >/dev/null 2>&1 || echo "ERROR: $msg" >&2
on run argv
  display dialog (item 1 of argv) buttons {"OK"} default button "OK" with icon stop with title "Nyx Text Composer Installer"
end run
APPLESCRIPT
}

on_err() {
  local code=$?
  if [ "$INSTALLED_OK" -eq 0 ]; then
    show_error "Installation failed (exit code $code). Make sure you extracted the full folder and close After Effects before retrying."
  fi
  exit "$code"
}
trap on_err ERR

# Validate source payload before removing any existing installation
for REQ in "CSXS/manifest.xml" "client/index.html" "host/index.jsx" "package.json"; do
  if [ ! -e "$SRC_DIR/$REQ" ]; then
    show_error "Missing $REQ next to Install-Mac.command. Please extract the full folder before installing."
    INSTALLED_OK=1
    exit 1
  fi
done

# If already installed, offer Reinstall / Uninstall / Cancel via native macOS dialog
if [ -e "$DEST" ] || [ -L "$DEST" ]; then
  CHOICE=$(osascript -e 'button returned of (display dialog "Nyx Text Composer is already installed." buttons {"Cancel", "Uninstall", "Reinstall"} default button "Reinstall" with title "Nyx Text Composer Installer")' 2>/dev/null || echo "Cancel")
  if [ "$CHOICE" = "Cancel" ]; then
    INSTALLED_OK=1
    exit 0
  fi
  rm -rf "$DEST"
  if [ "$CHOICE" = "Uninstall" ]; then
    INSTALLED_OK=1
    osascript -e 'display dialog "Nyx Text Composer has been uninstalled." buttons {"OK"} default button "OK" with title "Nyx Text Composer Installer"' >/dev/null
    exit 0
  fi
fi

# 1. Enable Adobe CEP PlayerDebugMode for After Effects 2022 - 2026+ (CSXS 11-14)
for VER in 11 12 13 14; do
  defaults write "com.adobe.CSXS.$VER" PlayerDebugMode 1
done
killall cfprefsd 2>/dev/null || true

# 2. Copy extension files into ~/Library/Application Support/Adobe/CEP/extensions/
mkdir -p "$DEST"
cp -R "$SRC_DIR/CSXS" "$DEST/"
cp -R "$SRC_DIR/client" "$DEST/"
cp -R "$SRC_DIR/host" "$DEST/"
cp "$SRC_DIR/package.json" "$DEST/"

# 3. Verify and show confirmation dialog
if [ ! -f "$DEST/CSXS/manifest.xml" ]; then
  show_error "Installation verification failed: CSXS/manifest.xml not found in $DEST."
  INSTALLED_OK=1
  exit 1
fi

INSTALLED_OK=1
osascript -e 'display dialog "Nyx Text Composer is installed!\n\nRestart After Effects, then open:\nWindow > Extensions > Nyx Text Composer" buttons {"OK"} default button "OK" with title "Nyx Text Composer Installer"' >/dev/null
