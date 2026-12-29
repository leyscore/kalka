#!/bin/sh
# This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
# distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
# Makes the folder of the page: tools/web.sh <out> <welcome.kalka>
#
# Wants the target `wasm32-unknown-unknown` and the `wasm-bindgen` of Cargo.lock (WASM_BINDGEN says where it is).
# LETTERS=<the folder tools/letters.py makes> adds the Japanese, Chinese and Korean fonts the page asks for.
# PROFILE=web-trial builds sooner, for a page about twice as heavy. Nothing is put online.
set -e
[ $# -eq 2 ] || { echo "tools/web.sh <out> <welcome.kalka>" >&2; exit 2; }
mkdir -p "$1"
out=$(cd "$1" && pwd)
cp "$2" "$out/welcome.kalka"
cd "$(dirname "$0")/.."
profile=${PROFILE:-web}
cargo build --target wasm32-unknown-unknown -p kalka-browser --profile "$profile"
"${WASM_BINDGEN:-wasm-bindgen}" --target web --no-typescript --out-dir "$out" "${CARGO_TARGET_DIR:-target}/wasm32-unknown-unknown/$profile/kalka_browser.wasm"
# Hosts refuse a file as large as the program itself: the page unpacks it.
gzip -9 -n -f "$out/kalka_browser_bg.wasm"
cp browser/app/page/* THIRD-PARTY.txt "$out"
[ -z "$LETTERS" ] || { rm -rf "$out/letters"; cp -R "$LETTERS" "$out/letters"; }
du -ch "$out"/* | tail -8
