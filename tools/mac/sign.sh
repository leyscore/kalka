#!/bin/sh
# This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
# distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
# On the Mac: signs the app for this computer alone, then checks it. `SIGN=name` takes a certificate instead; with a
# "Developer ID Application" it is signed as Apple wants it to notarise it, which `xcrun notarytool` and `stapler` do after.
set -e
cd "$(dirname "$0")"
app=Kalka.app
[ -d "$app" ] || app="Kalka Rust.app"
xattr -cr "$app"
by=${SIGN:--}
set --
case "$by" in "Developer ID"*) set -- --options runtime --timestamp ;; esac
[ ! -f "$app/Contents/MacOS/blood-stt" ] || codesign -f -s "$by" "$@" -i design.kalka.ears "$app/Contents/MacOS/blood-stt"
codesign -f -s "$by" "$@" -i design.kalka.page --entitlements page.entitlements "$app/Contents/MacOS/kalka-page"
codesign -f -s "$by" "$@" --entitlements app.entitlements "$app"
codesign --verify --strict --verbose=2 "$app"
