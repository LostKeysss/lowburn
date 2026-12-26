#!/usr/bin/env bash
set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SRC="${SCRIPT_DIR}/lowburn.js"
if [[ ! -f "$SRC" ]]; then
  echo "lowburn.js not found beside install.sh" >&2
  exit 1
fi
CFG_DIR="$(spicetify config-dir)"
EXT_DIR="${CFG_DIR}/Extensions"
mkdir -p "$EXT_DIR"
cp "$SRC" "${EXT_DIR}/lowburn.js"
spicetify config extensions lowburn.js
spicetify apply
echo "Lowburn installed and applied."
