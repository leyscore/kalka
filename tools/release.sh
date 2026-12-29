#!/bin/sh
# This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
# distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
# All that a version gives, from what tools/mac.sh, tools/windows.sh and tools/linux.sh made:
#
#   tools/release.sh folder [release.key]
#
# `folder` holds "Kalka.app" (signed, notarised and stapled), "intel/Kalka.app" (the same), `app` and
# "Kalka-Setup-<version>.exe" (Windows), `kalka` and "Kalka-<version>.AppImage" (Linux),
# "kalka-wordpress.zip" (`php wordpress/pack.php`, the plugin for WordPress), or some of them.
# The packages are made in `folder/give`: what the apps take by themselves, sealed when the key is given, on the computer
# of its owner; what a person fetches; and `latest*.yml`, by which the Kalka made with Electron (0.3.2 and before) finds
# this one and takes it for its next version. `SEAL` names a `kalka-seal` already built. Nothing is sent anywhere: it
# says what to run for that.
set -e
out=$(realpath "$1")
key=${2:+$(realpath "$2")}
cd "$(dirname "$0")/.."
version=$(sed -n 's/^version = "\(.*\)"/\1/p' Cargo.toml | head -1)
if [ -z "$SEAL" ]; then
    cargo build --release -p kalka-renew --bin kalka-seal
    SEAL="$PWD/target/release/kalka-seal"
fi
at=https://github.com/leyscore/kalka/releases/download/v$version
give="$out/give"
# `blood-stt` goes nowhere without its licence.
for f in "$out/Kalka.app/Contents/MacOS/blood-stt:$out/Kalka.app/Contents/Resources" \
    "$out/intel/Kalka.app/Contents/MacOS/blood-stt:$out/intel/Kalka.app/Contents/Resources" \
    "$out/app/blood-stt.exe:$out/app" "$out/kalka/blood-stt:$out/kalka"; do
    if [ -e "${f%:*}" ] && [ ! -e "${f##*:}/blood-stt-LICENSE.txt" ]; then echo "Without its licence: ${f%:*}"; exit 1; fi
done
rm -rf "$give"
mkdir "$give"
# An archive of a Mac opened elsewhere leaves files of its own in the app, which would break what Apple signed.
for a in "$out/Kalka.app" "$out/intel/Kalka.app"; do
    if [ -d "$a" ]; then find "$a" -name '._*' -type f -delete; fi
done
pack() {
    if [ -d "$out/$1" ]; then "$SEAL" pack "$out/$1" "$give/$2"; fi
}
pack Kalka.app kalka-mac-arm64.zip
pack intel/Kalka.app kalka-mac-x64.zip
pack app kalka-windows-x64.zip
pack kalka kalka-linux-x64.zip
image="Kalka-$version.AppImage"
if [ -f "$out/$image" ]; then cp "$out/$image" "$give/"; fi
set --
for p in "$give"/*; do
    if [ -f "$p" ]; then set -- "$@" "$p"; fi
done
[ $# -gt 0 ] || { echo "no app in $out" >&2; exit 1; }
if [ -n "$key" ]; then
    "$SEAL" word "$key" "$version" "$at" "$@" > "$give/kalka-update.txt"
    "$SEAL" check crates/renew/release.pub "$give/kalka-update.txt" "$@" || { rm "$give/kalka-update.txt"; exit 1; }
fi
# The updater of the Mac wants an archive that says which files may run, under the names it looks for.
former() {
    if [ -d "$out/$1" ]; then (cd "$out/$1/.." && zip -qryX "$give/$2" Kalka.app); fi
}
former Kalka.app "Kalka-$version-arm64-mac.zip"
former intel/Kalka.app "Kalka-$version-mac.zip"
# What the site gives to a person with a Mac, which only a Mac makes.
person() {
    if [ ! -d "$out/$1" ]; then return; fi
    if command -v hdiutil > /dev/null; then sh tools/mac/dmg.sh "$out/$1" "$give/$2"; else echo "Not made, this is no Mac: $2, without which the site has nothing for a Mac." >&2; fi
}
person Kalka.app "Kalka-$version-arm64.dmg"
person intel/Kalka.app "Kalka-$version.dmg"
if [ -f "$out/Kalka-Setup-$version.exe" ]; then cp "$out/Kalka-Setup-$version.exe" "$give/"; fi
if [ -f "$out/kalka-linux.tar.gz" ]; then cp "$out/kalka-linux.tar.gz" "$give/"; fi
# What Build asks of a WordPress site. No version of it sits next to its name: the site gives the one of the last version.
if [ -f "$out/kalka-wordpress.zip" ]; then cp "$out/kalka-wordpress.zip" "$give/"; else echo "Not there: kalka-wordpress.zip, without which nobody can open a WordPress site (php wordpress/pack.php $out/kalka-wordpress.zip)." >&2; fi
python3 tools/latest.py "$version" "$give"
if [ -z "$key" ]; then
    echo "$version is in $give, not sealed: tools/release.sh with the key, on the computer of its owner."
    exit
fi
cat <<END

Sealed. Once the owner said yes, from $give:
  gh release create v$version --repo leyscore/kalka --latest --title "Kalka $version" *
All at once: \`gh\` shows a version only when its files are there. Every later version must hold kalka-update.txt, the
latest*.yml and kalka-wordpress.zip too: the apps and the site look in the last one alone.
END
