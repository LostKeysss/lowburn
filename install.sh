#!/usr/bin/env bash
# SPDX-License-Identifier: MIT
# Lowburn v1.4.2 installer, updater and uninstaller (Linux / macOS)
# Usage: install.sh [--config-dir <absolute-path>] [--dry-run] | install.sh [--config-dir <absolute-path>] --uninstall [--dry-run]
# Removes only known Lowburn files at known paths whose SHA-256 matches.
# Saved preferences and other extensions are never changed.
set -u
set -o pipefail

NEW_HASH=e4d96b6b3bff2bba23c921deb675d50bbee970a83b0b4db3ea6615e03f92a159
LICENSE_HASH=2e333fdbfeb92774b25eb7e3ac92a0b7ef640b1eb02834087a1620ea8734a8f2

MODE=install
DRY=0
OVERRIDE_SET=0
OVERRIDE=""
USAGE="Usage: install.sh [--config-dir <absolute-path>] [--dry-run] | install.sh [--config-dir <absolute-path>] --uninstall [--dry-run]"
while [[ $# -gt 0 ]]; do
  arg=$1
  shift
  case "$arg" in
    --uninstall) MODE=uninstall ;;
    --dry-run) DRY=1 ;;
    --config-dir|--config-dir=*)
      if [[ $OVERRIDE_SET -eq 1 ]]; then echo "Lowburn: --config-dir was specified more than once." >&2; exit 2; fi
      OVERRIDE_SET=1
      if [[ $arg == --config-dir ]]; then
        if [[ $# -eq 0 ]]; then echo "Lowburn: --config-dir requires an absolute directory path." >&2; exit 2; fi
        OVERRIDE=$1
        shift
      else
        OVERRIDE=${arg#--config-dir=}
      fi ;;
    -h|--help)
      echo "$USAGE"
      exit 0 ;;
    *) echo "Unknown option." >&2; exit 2 ;;
  esac
done

CLI_CONFIG_TIMEOUT=${LOWBURN_CONFIG_TIMEOUT:-30}
CLI_APPLY_TIMEOUT=${LOWBURN_APPLY_TIMEOUT:-120}
for limit in "$CLI_CONFIG_TIMEOUT" "$CLI_APPLY_TIMEOUT"; do
  if ! [[ $limit =~ ^[1-9][0-9]{0,3}$ ]]; then
    echo "Lowburn: CLI timeouts must be whole seconds from 1 to 9999." >&2
    exit 2
  fi
done

LOG=""
CFG=""
INI=""
TX=""
ACTIVE=0
CFG_TOUCHED=0
JS_TOUCHED=0
LIC_TOUCHED=0
HAD_JS=0
HAD_LIC=0
HAD_INI=0
CREATED_EXT=0
LOG_OK=0
REMOVE_FAILED=0
CLI_PID=""
CLI_WATCH=""
RETAINED_PENDING=0
RETAINED_LINE="Extensions/lowgpu-fullscreen.js: kept, unregistered"

log() { LOG="$LOG$1"$'\n'; }
exists() { [[ -e $1 || -L $1 ]]; }

hash_of() {
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum < "$1" | awk '{print $1}'
  else
    shasum -a 256 < "$1" | awk '{print $1}'
  fi
}

# Refuses traversal and every symlink in the absolute path, including ancestors.
safe() {
  local p=$1 cur="" part rest
  [[ -n $p && $p == /* ]] || return 1
  rest=${p#/}
  while [[ -n $rest ]]; do
    part=${rest%%/*}
    if [[ $rest == */* ]]; then rest=${rest#*/}; else rest=""; fi
    [[ $part == .. ]] && return 1
    [[ -z $part || $part == . ]] && continue
    cur="$cur/$part"
    [[ -L $cur ]] && return 1
  done
  return 0
}

plain_file() { safe "$1" && [[ -f $1 && ! -L $1 ]]; }

# Known hashes of Lowburn extension files written by earlier installers.
known_js() {
  case "$1" in
    e4d96b6b3bff2bba23c921deb675d50bbee970a83b0b4db3ea6615e03f92a159 | 7ccacf98900dc0f45f23385bee9ad2c328b91b5cb7f96d18a46ccbb1f78597b1 | 38912d146af8a7f0d88eb897d404c1e4c53ab9b924de82a3fa39cd72b8edc1d0 | 4c77fd502d94d35da649595fffdb96cef52a1590fa3ba4ef3a460aa7eee8f4e3 | 4fb509e58092874c89b14b4fc9816a90b307aa28a3104b539ebebbd5d4d4197e | 7bf3f2d82bfa914b15c94c309f50853d83c6bc94931b944c1f4a86f31271fd30 | cbbc38822378658c492cc3473bc0adff2d4f48fe2f5ca4c56101914fd9897627 | edb13d850ea1fc6e7776a42c92494d2ea14ff15bfa18b18dfb7b66a0624c5411 | f1cf2ae08bc7e1495d4de4805171d75a97fa76d0120d3a8ad330765fca90709a | f837a2b1fc281f9546afd2a83812d0ea50662b71e39debd13d9609d5facf7dd2 | fda5979dcb5c3a342b9929a17e86eb4032424d8ee3313f52a9d5aaba74fb9837) return 0 ;;
  esac
  return 1
}

# Exact allowed relative paths and content hashes.
matches() {
  local rel=$1
  local p="$CFG/$rel" h
  case "/$rel/" in */../*) return 1 ;; esac
  plain_file "$p" || return 1
  h=$(hash_of "$p") || return 1
  [[ ${#h} -eq 64 ]] || return 1

  case "$rel" in
    Extensions/lowburn.LICENSE.txt)
      [[ $h == "$LICENSE_HASH" ]] && return 0
      return 1 ;;
    Extensions/lowburn.js|Extensions/lowgpu-fullscreen.js)
      known_js "$h" && return 0
      return 1 ;;
  esac

  if [[ $rel =~ ^Extensions/(lowburn|lowgpu-fullscreen)\.js\.bak-[0-9]{8}-[0-9]{6}$ ]] ||
     [[ $rel =~ ^Extensions-retired/(lowburn|lowgpu-fullscreen)\.js(\.bak-[0-9]{8}-[0-9]{6})?(\.[0-9]{8}-[0-9]{6})?$ ]] ||
     [[ $rel =~ ^Extensions-backups/pre-lowgpu-v[0-9]+\.[0-9]+\.[0-9]+-[0-9]{8}-[0-9]{6}/lowgpu-fullscreen\.js$ ]] ||
     [[ $rel =~ ^Extensions-removed/[0-9]{8}-[0-9]{6}/lowgpu-fullscreen\.js$ ]]; then
    known_js "$h" && return 0
  fi
  return 1
}

relabel() {
  local r=${1#"$CFG"/}
  r=${r//$'\n'/?}
  r=${r//$'\r'/?}
  printf '%s' "$r"
}

skip() {
  local rel=$1 reason=$2
  if ! safe "$CFG/$rel"; then reason="unsafe path or symlink"; fi
  log "skipped $(relabel "$CFG/$rel") ($reason)"
}

registered() {
  local wanted=$1
  plain_file "$INI" || return 1
  awk -v wanted="$wanted" '
    {
      sub(/\r$/, "")
      line = $0
      sub(/^[ \t]+/, "", line)
      if (tolower(line) ~ /^extensions[ \t]*=/) {
        sub(/^[^=]*=/, "", line)
        n = split(line, parts, /[|,]/)
        for (i = 1; i <= n; i++) {
          p = parts[i]
          gsub(/^[ \t]+|[ \t]+$/, "", p)
          if (p == wanted) found = 1
        }
      }
    }
    END { exit(found ? 0 : 1) }
  ' "$INI"
}

flush_log() {
  if [[ $DRY -eq 1 ]]; then
    printf '%s' "$LOG"
    return 0
  fi
  if [[ $LOG_OK -eq 1 ]]; then
    safe "$CFG/lowburn" && safe "$CFG/lowburn/install.log" || return 1
    mkdir -p "$CFG/lowburn" 2>/dev/null || return 1
    if exists "$CFG/lowburn/install.log" && ! plain_file "$CFG/lowburn/install.log"; then return 1; fi
    printf 'Lowburn v1.4.2 %s\n%s' "$MODE" "$LOG" > "$CFG/lowburn/install.log" || return 1
  fi
  return 0
}

stop_cli() {
  if [[ -n $CLI_WATCH ]]; then
    kill -TERM -- "-$CLI_WATCH" 2>/dev/null || kill -TERM "$CLI_WATCH" 2>/dev/null || true
    wait "$CLI_WATCH" 2>/dev/null || true
    CLI_WATCH=""
  fi
  if [[ -n $CLI_PID ]]; then
    kill -KILL -- "-$CLI_PID" 2>/dev/null || kill -KILL "$CLI_PID" 2>/dev/null || true
    wait "$CLI_PID" 2>/dev/null || true
    CLI_PID=""
  fi
  return 0
}

restore_file() {
  local name=$1 had=$2
  local dest="$CFG/Extensions/$name"
  safe "$dest" || return 1
  if [[ $had -eq 1 ]]; then
    cp -p "$TX/$name.prev" "$TX/$name.restore" && mv -f "$TX/$name.restore" "$dest"
  else
    rm -f -- "$dest"
  fi
}

rollback() {
  local ok=1
  ACTIVE=0
  if [[ $JS_TOUCHED -eq 1 ]]; then restore_file lowburn.js "$HAD_JS" || ok=0; fi
  if [[ $LIC_TOUCHED -eq 1 ]]; then restore_file lowburn.LICENSE.txt "$HAD_LIC" || ok=0; fi
  if [[ $HAD_INI -eq 0 && ! -e $INI && ! -L $INI ]]; then
    :
  elif [[ $HAD_INI -eq 1 ]] && safe "$INI" && cmp -s "$TX/config.prev" "$INI"; then
    :
  else
    if ! safe "$INI"; then
      ok=0
    elif [[ $HAD_INI -eq 1 ]]; then
      cp -p "$TX/config.prev" "$INI" || ok=0
    else
      rm -f -- "$INI" || ok=0
    fi
  fi
  if [[ $CREATED_EXT -eq 1 ]] && safe "$CFG/Extensions"; then
    rmdir "$CFG/Extensions" 2>/dev/null || true
  fi
  if [[ $ok -eq 1 ]]; then
    log "rolled back"
    if [[ $RETAINED_PENDING -eq 1 ]]; then
      RETAINED_PENDING=0
      log "Extensions/lowgpu-fullscreen.js: kept; previous registration restored"
    fi
    return 0
  fi
  log "rollback incomplete"
  return 1
}

finish() {
  local rc=$?
  trap - EXIT INT TERM HUP
  stop_cli
  if [[ $ACTIVE -eq 1 ]]; then
    log "skipped cleanup (operation did not complete)"
    rollback || true
    [[ $rc -ne 0 ]] || rc=1
  fi
  if [[ -n $TX ]] && safe "$TX"; then
    rm -rf -- "$TX"
  fi
  flush_log || { echo "Could not write Lowburn install log." >&2; [[ $rc -ne 0 ]] || rc=1; }
  exit "$rc"
}

fail() {
  local msg=$1
  trap - INT TERM HUP
  stop_cli
  echo "Lowburn: $msg" >&2
  log "skipped cleanup ($msg)"
  if [[ $ACTIVE -eq 1 ]]; then rollback || true; fi
  exit 1
}

trap finish EXIT
trap 'fail interrupted' INT TERM HUP

# Discover the configuration directory without invoking Spicetify.
# config-dir can open a file manager. path userdata can create directories
# or rewrite configuration, so neither is used, including for dry runs.
clean_path() {
  case "$1" in
    *$'\n'*|*$'\r'*|*$'\t'*) return 1 ;;
  esac
  return 0
}

CFG_SOURCE=""
if [[ $OVERRIDE_SET -eq 1 ]]; then
  CFG=$OVERRIDE
  CFG_SOURCE="--config-dir"
elif [[ -n ${SPICETIFY_CONFIG:-} ]]; then
  CFG=$SPICETIFY_CONFIG
  CFG_SOURCE="SPICETIFY_CONFIG"
else
  CANDIDATES=()
  SOURCES=()
  if [[ -n ${XDG_CONFIG_HOME:-} ]]; then
    CANDIDATES+=("$XDG_CONFIG_HOME/spicetify")
    SOURCES+=("XDG_CONFIG_HOME")
  fi
  if [[ -n ${HOME:-} ]]; then
    CANDIDATES+=("$HOME/.config/spicetify" "$HOME/.spicetify")
    SOURCES+=("default configuration directory" "legacy configuration directory")
  fi
  i=0
  for candidate in ${CANDIDATES[@]+"${CANDIDATES[@]}"}; do
    if ! clean_path "$candidate" || ! safe "$candidate"; then
      fail "refused unsafe configuration directory (traversal, relative path or symlink); nothing changed"
    fi
    if [[ -d $candidate ]] && exists "$candidate/config-xpui.ini"; then
      plain_file "$candidate/config-xpui.ini" || fail "refused unsafe configuration file; nothing changed"
      CFG=$candidate
      CFG_SOURCE=${SOURCES[$i]}
      break
    fi
    i=$((i + 1))
  done
  if [[ -z $CFG ]]; then
    fail "could not find a Spicetify configuration directory containing config-xpui.ini; initialize Spicetify or rerun with --config-dir <absolute-path>; nothing changed"
  fi
fi
while [[ $CFG == */ && $CFG != / ]]; do CFG=${CFG%/}; done

if ! clean_path "$CFG" || ! safe "$CFG" || [[ $CFG == / ]]; then
  CFG=""
  fail "refused unsafe configuration directory (traversal, relative path or symlink)"
fi
if [[ ! -d $CFG ]] || ! plain_file "$CFG/config-xpui.ini"; then
  CFG=""
  fail "configuration directory must be an existing absolute directory containing a regular config-xpui.ini file; nothing changed"
fi
INI="$CFG/config-xpui.ini"

if ! safe "$CFG/lowburn" || ! safe "$CFG/lowburn/install.log"; then
  fail "refused unsafe install log path"
fi
if exists "$CFG/lowburn" && [[ ! -d $CFG/lowburn ]]; then fail "refused unsafe install log directory"; fi
if exists "$CFG/lowburn/install.log" && ! plain_file "$CFG/lowburn/install.log"; then fail "refused unsafe install log file"; fi
LOG_OK=1

if ! safe "$CFG/Extensions"; then fail "refused unsafe Extensions directory"; fi
if exists "$CFG/Extensions" && [[ ! -d $CFG/Extensions ]]; then fail "Extensions is not a directory"; fi
if ! safe "$INI"; then fail "refused unsafe configuration file"; fi
if exists "$INI" && ! plain_file "$INI"; then fail "configuration is not a regular file"; fi

command -v spicetify >/dev/null 2>&1 || fail "Spicetify CLI not found; nothing changed"

# Only these commands may be sent to Spicetify. Every CLI call is bound to the
# resolved directory, has no interactive input, and is stopped after a timeout.
run_spice() {
  local limit rc=0 marker="$TX/cli.timeout" target
  case "$#:$*" in
    "3:config extensions lowburn.js"|"3:config extensions lowburn.js-"|"3:config extensions lowgpu-fullscreen.js-")
      limit=$CLI_CONFIG_TIMEOUT ;;
    "1:apply")
      limit=$CLI_APPLY_TIMEOUT ;;
    *) fail "refused unsupported Spicetify command" ;;
  esac
  safe "$marker" || fail "refused unsafe transaction path"
  rm -f -- "$marker"

  set -m
  SPICETIFY_CONFIG="$CFG" spicetify "$@" </dev/null >/dev/null 2>&1 &
  CLI_PID=$!
  target=$CLI_PID
  (
    trap - EXIT
    sleep "$limit" &
    sleeper=$!
    trap 'kill "$sleeper" 2>/dev/null || true; exit 0' TERM
    wait "$sleeper" 2>/dev/null || true
    if safe "$marker"; then : > "$marker"; fi
    kill -KILL -- "-$target" 2>/dev/null || kill -KILL "$target" 2>/dev/null || true
  ) </dev/null >/dev/null 2>&1 &
  CLI_WATCH=$!
  set +m

  wait "$CLI_PID" || rc=$?
  # The command has finished. Leave any Spotify process started by apply alone.
  CLI_PID=""
  kill -TERM -- "-$CLI_WATCH" 2>/dev/null || kill -TERM "$CLI_WATCH" 2>/dev/null || true
  wait "$CLI_WATCH" 2>/dev/null || true
  CLI_WATCH=""

  if [[ -e $marker ]]; then
    safe "$marker" && rm -f -- "$marker"
    # Stop any descendants of the timed-out command before rolling back.
    kill -KILL -- "-$target" 2>/dev/null || true
    return 124
  fi
  return "$rc"
}

spice_fail() {
  if [[ $1 -eq 124 ]]; then fail "$2 (timed out)"; fi
  fail "$2"
}

if [[ $DRY -eq 1 ]]; then
  echo "Dry run: configuration directory source: $CFG_SOURCE."
fi

commit_tx() {
  # Once committed, an interrupted cleanup must never restore an older version.
  safe "$TX/journal" && rm -f -- "$TX/journal" || fail "could not commit transaction"
  ACTIVE=0
}

write_journal() {
  printf 'had_ini=%s\nhad_js=%s\nhad_lic=%s\ncreated_ext=%s\njs=%s\nlic=%s\n' \
    "$HAD_INI" "$HAD_JS" "$HAD_LIC" "$CREATED_EXT" "$1" "$2" > "$TX/journal.tmp" || fail "could not write transaction journal"
  mv -f "$TX/journal.tmp" "$TX/journal" || fail "could not write transaction journal"
}

recover_previous() {
  local d key val f bad
  shopt -s nullglob dotglob
  for d in "$CFG"/.lowburn-transaction.*; do
    if [[ $DRY -eq 1 ]]; then fail "a previous interrupted operation needs recovery; run without --dry-run"; fi
    if ! safe "$d" || [[ ! -d $d ]]; then fail "refused unsafe previous transaction directory"; fi
    bad=0
    shopt -s nullglob dotglob
    for f in "$d"/*; do
      if ! plain_file "$f"; then bad=1; fi
      case "${f##*/}" in
        journal|journal.tmp|config.prev|lowburn.js.prev|lowburn.LICENSE.txt.prev|lowburn.js.new|lowburn.LICENSE.txt.new|lowburn.js.restore|lowburn.LICENSE.txt.restore|cli.timeout) ;;
        *) bad=1 ;;
      esac
    done
    if [[ $bad -eq 1 ]]; then fail "refused unknown or unsafe content in previous transaction directory"; fi
    TX="$d"
    if [[ -f $d/journal ]]; then
      HAD_INI=0; HAD_JS=0; HAD_LIC=0; CREATED_EXT=0; JS_TOUCHED=0; LIC_TOUCHED=0
      while IFS='=' read -r key val; do
        [[ $val == 0 || $val == 1 ]] || bad=1
        case "$key" in
          had_ini) HAD_INI=$val ;;
          had_js) HAD_JS=$val ;;
          had_lic) HAD_LIC=$val ;;
          created_ext) CREATED_EXT=$val ;;
          js) JS_TOUCHED=$val ;;
          lic) LIC_TOUCHED=$val ;;
          *) bad=1 ;;
        esac
      done < "$d/journal"
      if [[ $bad -eq 1 ]]; then TX=""; fail "previous transaction journal is invalid"; fi
      if ! rollback; then TX=""; fail "could not recover previous interrupted operation"; fi
      log "recovered previous interrupted operation"
    fi
    rm -rf -- "$d"
    TX=""
    HAD_INI=0; HAD_JS=0; HAD_LIC=0; CREATED_EXT=0
    JS_TOUCHED=0; LIC_TOUCHED=0; CFG_TOUCHED=0
    shopt -s nullglob dotglob
  done
  shopt -u nullglob dotglob
}
recover_previous

verify_install() {
  plain_file "$CFG/Extensions/lowburn.js" || return 1
  plain_file "$CFG/Extensions/lowburn.LICENSE.txt" || return 1
  [[ $(hash_of "$CFG/Extensions/lowburn.js") == "$NEW_HASH" ]] || return 1
  [[ $(hash_of "$CFG/Extensions/lowburn.LICENSE.txt") == "$LICENSE_HASH" ]] || return 1
  registered lowburn.js || return 1
  ! registered lowgpu-fullscreen.js || return 1
  return 0
}

verify_uninstall() {
  ! registered lowburn.js && ! registered lowgpu-fullscreen.js
}

remove_known() {
  local rel=$1
  local p="$CFG/$rel"
  exists "$p" || return 0
  if ! matches "$rel"; then skip "$rel" "hash mismatch or not a regular file"; return 0; fi
  if [[ $MODE == install ]]; then
    verify_install || { log "skipped cleanup (verification failed)"; REMOVE_FAILED=1; return 0; }
  else
    verify_uninstall || { log "skipped cleanup (unregistration verification failed)"; REMOVE_FAILED=1; return 0; }
  fi
  if ! matches "$rel"; then skip "$rel" "changed before removal"; return 0; fi
  if rm -f -- "$p"; then
    log "removed $(relabel "$p")"
  else
    log "skipped $(relabel "$p") (removal failed)"
    REMOVE_FAILED=1
  fi
}

clean_backups() {
  local d f sub rel base all
  shopt -s nullglob dotglob

  remove_known "Extensions/lowgpu-fullscreen.js"
  for f in "$CFG/Extensions"/lowgpu-fullscreen.js.bak-* "$CFG/Extensions"/lowburn.js.bak-*; do
    remove_known "Extensions/${f##*/}"
  done

  d="$CFG/Extensions-retired"
  if exists "$d"; then
    all=1
    if ! safe "$d" || [[ ! -d $d ]]; then
      all=0
    else
      for f in "$d"/*; do
        rel="Extensions-retired/${f##*/}"
        if ! matches "$rel"; then all=0; fi
      done
    fi
    if [[ $all -eq 0 ]]; then
      skip "Extensions-retired" "folder contains unknown, modified or unsafe entries"
    else
      for f in "$d"/*; do
        remove_known "Extensions-retired/${f##*/}"
      done
      if safe "$d" && rmdir "$d" 2>/dev/null; then
        log "removed Extensions-retired"
      else
        skip "Extensions-retired" "folder not empty"
      fi
    fi
  fi

  for base in Extensions-backups Extensions-removed; do
    d="$CFG/$base"
    exists "$d" || continue
    if ! safe "$d" || [[ ! -d $d ]]; then
      skip "$base" "unsafe path or symlink"
      continue
    fi
    for sub in "$d"/*; do
      if ! safe "$sub" || [[ ! -d $sub ]]; then
        skip "$base/${sub##*/}" "unknown entry or unsafe path"
        continue
      fi
      if [[ ( $base == Extensions-backups ) ]] && [[ ${sub##*/} =~ ^pre-lowgpu-v[0-9]+\.[0-9]+\.[0-9]+-[0-9]{8}-[0-9]{6}$ ]]; then
        :
      elif [[ $base == Extensions-removed && ${sub##*/} =~ ^[0-9]{8}-[0-9]{6}$ ]]; then
        :
      else
        skip "$base/${sub##*/}" "unknown directory retained"
        continue
      fi
      remove_known "$base/${sub##*/}/lowgpu-fullscreen.js"
      if safe "$sub" && rmdir "$sub" 2>/dev/null; then
        log "removed $base/${sub##*/}"
      else
        for f in "$sub"/*; do
          skip "$base/${sub##*/}/${f##*/}" "saved configuration or unknown file retained"
        done
      fi
    done
    if safe "$d"; then
      if rmdir "$d" 2>/dev/null; then log "removed $base"; fi
    fi
  done
  shopt -u nullglob dotglob
}

prepare_tx() {
  TX=$(mktemp -d "$CFG/.lowburn-transaction.XXXXXXXX") || fail "could not create temporary transaction directory"
  if exists "$INI"; then
    HAD_INI=1
    cp -p "$INI" "$TX/config.prev" || fail "could not save configuration for rollback"
  fi
}

if [[ $MODE == install ]]; then
  case $0 in
    /*) SCRIPT_PATH=$0 ;;
    *) SCRIPT_PATH="$PWD/$0" ;;
  esac
  SCRIPT_DIR=$(dirname "$SCRIPT_PATH")
  SRC="$SCRIPT_DIR/lowburn.js"
  LIC_SRC="$SCRIPT_DIR/LICENSE"

  plain_file "$SRC" || fail "lowburn.js is missing, unsafe or a symlink"
  plain_file "$LIC_SRC" || fail "LICENSE is missing, unsafe or a symlink"
  [[ $(hash_of "$SRC") == "$NEW_HASH" ]] || fail "package lowburn.js hash verification failed"
  [[ $(hash_of "$LIC_SRC") == "$LICENSE_HASH" ]] || fail "package LICENSE hash verification failed"

  TARGET="$CFG/Extensions/lowburn.js"
  LT="$CFG/Extensions/lowburn.LICENSE.txt"
  if exists "$TARGET" && ! matches "Extensions/lowburn.js"; then
    skip "Extensions/lowburn.js" "existing file is modified, unknown or unsafe"
    fail "existing lowburn.js was left untouched"
  fi
  if exists "$LT" && ! matches "Extensions/lowburn.LICENSE.txt"; then
    skip "Extensions/lowburn.LICENSE.txt" "existing file is modified, unknown or unsafe"
    fail "existing license file was left untouched"
  fi

  if [[ $DRY -eq 1 ]]; then
    echo "Dry run: would install and verify Extensions/lowburn.js and Extensions/lowburn.LICENSE.txt."
    shopt -s nullglob dotglob
    for f in "$CFG/Extensions/lowgpu-fullscreen.js" "$CFG/Extensions"/lowgpu-fullscreen.js.bak-* "$CFG/Extensions"/lowburn.js.bak-* "$CFG/Extensions-retired"/*; do
      exists "$f" || continue
      if matches "$(relabel "$f")"; then log "would remove $(relabel "$f") (after verification)"; else skip "$(relabel "$f")" "hash mismatch or unsafe path"; fi
    done
    exit 0
  fi

  mkdir -p "$CFG" || fail "could not create configuration directory"
  prepare_tx
  ACTIVE=1

  if ! exists "$CFG/Extensions"; then
    CREATED_EXT=1
    mkdir "$CFG/Extensions" || fail "could not create Extensions directory"
  fi

  if exists "$TARGET"; then HAD_JS=1; cp -p "$TARGET" "$TX/lowburn.js.prev" || fail "could not save previous extension"; fi
  if exists "$LT"; then HAD_LIC=1; cp -p "$LT" "$TX/lowburn.LICENSE.txt.prev" || fail "could not save previous license"; fi

  cp "$SRC" "$TX/lowburn.js.new" || fail "could not stage lowburn.js"
  cp "$LIC_SRC" "$TX/lowburn.LICENSE.txt.new" || fail "could not stage license"
  [[ $(hash_of "$TX/lowburn.js.new") == "$NEW_HASH" ]] || fail "staged lowburn.js hash verification failed"
  [[ $(hash_of "$TX/lowburn.LICENSE.txt.new") == "$LICENSE_HASH" ]] || fail "staged license hash verification failed"
  chmod 644 "$TX/lowburn.js.new" "$TX/lowburn.LICENSE.txt.new" || fail "could not set file permissions"

  write_journal 1 1
  if [[ $HAD_JS -eq 0 ]] || [[ $(hash_of "$TARGET") != "$NEW_HASH" ]]; then
    safe "$TARGET" || fail "unsafe extension path"
    if [[ $HAD_JS -eq 1 ]] && ! matches "Extensions/lowburn.js"; then fail "existing extension changed during installation"; fi
    JS_TOUCHED=1
    mv -f "$TX/lowburn.js.new" "$TARGET" || fail "could not place lowburn.js"
  fi
  if [[ $HAD_LIC -eq 0 ]] || [[ $(hash_of "$LT") != "$LICENSE_HASH" ]]; then
    safe "$LT" || fail "unsafe license path"
    if [[ $HAD_LIC -eq 1 ]] && ! matches "Extensions/lowburn.LICENSE.txt"; then fail "existing license changed during installation"; fi
    LIC_TOUCHED=1
    mv -f "$TX/lowburn.LICENSE.txt.new" "$LT" || fail "could not place license"
  fi

  plain_file "$TARGET" && [[ $(hash_of "$TARGET") == "$NEW_HASH" ]] || fail "installed lowburn.js hash verification failed"
  plain_file "$LT" && [[ $(hash_of "$LT") == "$LICENSE_HASH" ]] || fail "installed license hash verification failed"

  CHANGED=0
  if [[ $JS_TOUCHED -eq 1 || $LIC_TOUCHED -eq 1 ]]; then CHANGED=1; fi

  if ! registered lowburn.js; then
    CFG_TOUCHED=1
    CHANGED=1
    run_spice config extensions lowburn.js || spice_fail $? "could not register lowburn.js"
  fi
  registered lowburn.js || fail "Spicetify configuration does not list lowburn.js"

  if registered lowgpu-fullscreen.js; then
    retained=0
    if exists "$CFG/Extensions/lowgpu-fullscreen.js" && ! matches "Extensions/lowgpu-fullscreen.js"; then retained=1; fi
    CFG_TOUCHED=1
    CHANGED=1
    run_spice config extensions lowgpu-fullscreen.js- || spice_fail $? "could not unregister previous extension"
    ! registered lowgpu-fullscreen.js || fail "previous extension is still registered"
    if [[ $retained -eq 1 ]]; then
      RETAINED_PENDING=1
    fi
  fi

  if [[ $CHANGED -eq 1 ]]; then
    APPLIED=1
    run_spice apply || spice_fail $? "Spicetify apply failed"
  fi

  verify_install || fail "installed extension verification failed"
  if [[ $RETAINED_PENDING -eq 1 ]]; then
    log "$RETAINED_LINE"
    RETAINED_PENDING=0
  fi
  flush_log || fail "could not write install log"

  # Cleanup begins only after the new installation is verified.
  commit_tx
  clean_backups
  if [[ $REMOVE_FAILED -ne 0 ]]; then
    echo "Lowburn installed, but some old files could not be removed." >&2
    exit 1
  fi
  echo "Lowburn installed. Preferences are migrated on next launch."
  exit 0
fi

# Uninstall
if [[ $DRY -eq 1 ]]; then
  echo "Dry run: would unregister Lowburn."
  for name in lowburn.js lowburn.LICENSE.txt lowgpu-fullscreen.js; do
    rel="Extensions/$name"
    exists "$CFG/$rel" || continue
    if matches "$rel"; then log "would remove $rel"; else skip "$rel" "hash mismatch or unsafe path"; fi
  done
  exit 0
fi

if ! exists "$CFG"; then
  echo "Lowburn is not installed."
  LOG_OK=0
  exit 0
fi

prepare_tx
write_journal 0 0
ACTIVE=1
CHANGED=0
for name in lowburn.js lowgpu-fullscreen.js; do
  if registered "$name"; then
    CFG_TOUCHED=1
    CHANGED=1
    run_spice config extensions "$name-" || spice_fail $? "could not unregister extension"
  fi
done
verify_uninstall || fail "Spicetify configuration still lists the extension"

if [[ $CHANGED -eq 1 ]]; then
  run_spice apply || spice_fail $? "Spicetify apply failed"
fi
verify_uninstall || fail "Spicetify configuration still lists the extension"

flush_log || fail "could not write install log"
commit_tx
remove_known "Extensions/lowburn.js"
remove_known "Extensions/lowburn.LICENSE.txt"
clean_backups
if [[ $REMOVE_FAILED -ne 0 ]]; then
  echo "Lowburn unregistered, but some files could not be removed." >&2
  exit 1
fi
echo "Lowburn uninstalled. Saved preferences were kept."
exit 0
