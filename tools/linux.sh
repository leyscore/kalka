#!/bin/sh
# This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
# distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
# The package for Linux: tools/linux.sh folder [blood-stt]
#
# A folder that runs where it is unpacked; `install.sh` in it adds Kalka to the applications of the person, `remove.sh`
# takes it away. `blood-stt`, the separate program that hears, goes in when it is given.
# This is the Kalka people have. With `KALKA_TRIAL=1` it is "Kalka Rust", which stands beside it and never updates itself.
# `RUNTIME`, the start of every AppImage (`runtime-x86_64` of github.com/AppImage/type2-runtime, whose sum is below), makes
# one as well, with mksquashfs (squashfs-tools): what the Kalka before this one was given in, and updates itself to.
set -e
out=$(realpath -m "$1")
ears=${2:+$(realpath "$2")}
cd "$(dirname "$0")/.."
name=Kalka id=design.kalka.app short=kalka
if [ -n "$KALKA_TRIAL" ]; then name="Kalka Rust" id=design.kalka.rust short=kalka-rust; fi
version=$(sed -n 's/^version = "\(.*\)"/\1/p' Cargo.toml | head -1)
CARGO_PROFILE_RELEASE_STRIP=symbols cargo build --release -p kalka-app --bin kalka -p kalka-live --bin kalka-page
app="$out/$short"
rm -rf "$app"
mkdir -p "$app"
cp target/release/kalka target/release/kalka-page LICENSE THIRD-PARTY.txt "$app/"
cp crates/app/icon.png "$app/"
scheme=
[ -n "$KALKA_TRIAL" ] || scheme="x-scheme-handler/kalka;"
for f in install.sh remove.sh; do sed "s/APP_NAME/$name/; s/APP_ID/$id/g; s/APP_SHORT/$short/g; s|APP_SCHEME|$scheme|" tools/linux/$f > "$app/$f"; done
[ -z "$ears" ] || cp "$ears" "$app/blood-stt"
[ -z "$ears" ] || cp tools/blood-stt-LICENSE.txt "$app/"
chmod +x "$app/kalka" "$app/kalka-page" "$app/"*.sh
[ -z "$ears" ] || chmod +x "$app/blood-stt"
tar czf "$out/$short-linux.tar.gz" --owner=0 --group=0 -C "$out" "$short"
[ -n "$RUNTIME" ] || exit 0
echo "617aa77314d57c8b8e4fae9c3f0b35af7b30d5529cb69e98f64f92510ed98a46  $RUNTIME" | sha256sum -c --quiet
inside="$out/image"
rm -rf "$inside"
mkdir "$inside"
cp "$app/"* "$inside/"
rm "$inside/install.sh" "$inside/remove.sh"
# Its desktop file, at its top with its picture, is what puts it among the applications.
sed -n "/^\[Desktop Entry\]/,/^Terminal/p" "$app/install.sh" | sed 's/^Exec=.*/Exec=AppRun %U/' > "$inside/$id.desktop"
mv "$inside/icon.png" "$inside/$id.png"
ln -s "$id.png" "$inside/.DirIcon"
ln -s kalka "$inside/AppRun"
image="$out/$(echo "$name" | tr ' ' -)-$version.AppImage"
rm -f "$image" "$image.inside"
mksquashfs "$inside" "$image.inside" -root-owned -noappend -comp zstd -Xcompression-level 19 -quiet -no-progress
cat "$RUNTIME" "$image.inside" > "$image"
rm "$image.inside"
chmod +x "$image"
