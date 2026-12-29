#!/bin/sh
# This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
# distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
# The installer for Windows, made on Linux: tools/windows.sh folder [blood-stt.exe]
#
# Wants gcc-mingw-w64-x86-64, nasm, nsis and the Rust target x86_64-pc-windows-gnu. `blood-stt.exe`, the separate program
# that hears, goes in when it is given. Nothing is signed here.
# This is the Kalka people have. With `KALKA_TRIAL=1` it is "Kalka Rust", which stands beside it and never updates itself.
set -e
out=$(realpath -m "$1")
ears=${2:+$(realpath "$2")}
cd "$(dirname "$0")/.."
name=Kalka id=design.kalka.app
if [ -n "$KALKA_TRIAL" ]; then name="Kalka Rust" id=design.kalka.rust; fi
target=x86_64-pc-windows-gnu
version=$(sed -n 's/^version = "\(.*\)"/\1/p' Cargo.toml | head -1)
export CARGO_PROFILE_RELEASE_STRIP=symbols
cargo build --release --target $target -p kalka-app --bin kalka -p kalka-live --bin kalka-page
made=target/$target/release
app="$out/app"
rm -rf "$app"
mkdir -p "$app"
cp $made/kalka.exe $made/kalka-page.exe LICENSE THIRD-PARTY.txt "$app/"
# Microsoft's, that `kalka-page` asks for the system's web view.
cp "$(ls -t $made/build/webview2-com-sys/*/out/x64/WebView2Loader.dll $made/build/webview2-com-sys-*/out/x64/WebView2Loader.dll 2>/dev/null | head -1)" "$app/"
[ -z "$ears" ] || cp "$ears" "$app/blood-stt.exe"
[ -z "$ears" ] || cp tools/blood-stt-LICENSE.txt "$app/"
# What the Kalka before this one was known by: the number electron-builder draws from its name (UUID 5).
[ -n "$KALKA_TRIAL" ] || set -- -DFORMER=a28ecdd4-7c5f-57f0-8ae7-0513cd297abf -DSCHEME=kalka
[ -z "$KALKA_TRIAL" ] || set --
makensis -V2 -WX "$@" "-DFROM=$app" "-DOUT=$out/$(echo "$name" | tr " " -)-Setup-$version.exe" "-DNAME=$name" "-DID=$id" "-DVERSION=$version" tools/windows/setup.nsi
