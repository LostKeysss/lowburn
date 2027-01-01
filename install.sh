#!/usr/bin/env bash
# Lowburn v1.4.1 installer / updater (Linux / macOS)
# Installs lowburn.js and retires the previous lowgpu-fullscreen.js extension
# by moving it out of the Extensions folder. Saved preferences stay in place
# and are migrated by the extension on next launch. Nothing is deleted.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SRC="${SCRIPT_DIR}/lowburn.js"
NAME="lowburn.js"
OLD_NAME="lowgpu-fullscreen.js"

if [[ ! -f "$SRC" ]]; then
  echo "lowburn.js not found beside install.sh" >&2
  exit 1
fi

if [[ -n "${SPICETIFY_CONFIG:-}" ]]; then
  CFG_DIR="$SPICETIFY_CONFIG"
elif command -v spicetify >/dev/null 2>&1; then
  CFG_DIR="$(spicetify config-dir)"
elif [[ "$(uname -s)" == "Darwin" ]]; then
  CFG_DIR="$HOME/.config/spicetify"
else
  CFG_DIR="${XDG_CONFIG_HOME:-$HOME/.config}/spicetify"
fi

EXT_DIR="${CFG_DIR}/Extensions"
RETIRED_DIR="${CFG_DIR}/Extensions-retired"
mkdir -p "$EXT_DIR"

retire_old() {
  local src="$1"
  local base dest
  base="$(basename "$src")"
  mkdir -p "$RETIRED_DIR"
  dest="${RETIRED_DIR}/${base}"
  if [[ -e "$dest" ]]; then
    dest="${RETIRED_DIR}/${base}.$(date +%Y%m%d-%H%M%S)"
  fi
  mv "$src" "$dest"
  echo "Moved orphaned $base out of Extensions to $dest"
}

shopt -s nullglob
for old in "$EXT_DIR/$OLD_NAME" "$EXT_DIR/$OLD_NAME".bak-* "$EXT_DIR/$NAME".bak-*; do
  if [[ -e "$old" ]]; then
    retire_old "$old"
  fi
done
shopt -u nullglob

cp "$SRC" "${EXT_DIR}/${NAME}"
echo "Installed: ${EXT_DIR}/${NAME}"

if command -v spicetify >/dev/null 2>&1; then
  spicetify config extensions "${OLD_NAME}-" >/dev/null || true
  spicetify config extensions "$NAME"
  spicetify apply
  echo "Lowburn enabled and applied. Previous extension disabled if it was listed."
else
  echo "Spicetify CLI not found on PATH. Enable it manually with:"
  echo "  spicetify config extensions ${OLD_NAME}-"
  echo "  spicetify config extensions $NAME"
  echo "  spicetify apply"
fi
