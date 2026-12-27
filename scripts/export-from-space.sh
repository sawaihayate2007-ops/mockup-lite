#!/usr/bin/env bash
# スペース版 mockup-lite から、同一コードのファイルをこのリポジトリへ
# 写し直す。変更はスペース版へ先に入れ、ここへはこのスクリプトで
# 反映してから bun run build する（手で似せて直さない）。
set -euo pipefail

SRC="${MOCKUP_LITE_SPACE:-$HOME/workspace/ts-spaces/mockup-lite}"
DST="$(cd "$(dirname "$0")/.." && pwd)"

for f in client/src/App.tsx client/src/bridge.ts client/src/theme.css client/src/globals.d.ts; do
  cp "$SRC/$f" "$DST/$f"
  echo "copied: $f"
done

echo
echo "同一性（sha256 が両側で一致すること）:"
for f in client/src/App.tsx client/src/bridge.ts client/src/theme.css; do
  sha256sum "$SRC/$f" "$DST/$f"
done

echo
echo "次: cd $DST && bun install && bun run build"
