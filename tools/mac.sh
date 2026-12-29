#!/bin/sh
# This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
# distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
# The app for a Mac, made on Linux: tools/mac.sh folder [blood-stt]
#
# For an Apple processor, or an Intel one with `CHIP=x64`.
# This is the Kalka people have. With `KALKA_TRIAL=1` it is "Kalka Rust", which stands beside it and never updates itself.
# Wants `pip install ziglang` (Apple's C headers), lld 19 and the Rust target aarch64-apple-darwin or x86_64-apple-darwin. `blood-stt`, the
# separate program that hears, is put beside the app when it is given. `RCODESIGN` names the `rcodesign` of apple-codesign:
# it signs the app here, by nobody, which is enough to open it, but then a Mac takes each version for another app and asks
# again for the microphone. `IDENTITY`, a certificate with its key (PEM), keeps what was allowed. Without `RCODESIGN`, `sh sign.sh` in the folder does it on the Mac.
set -e
out=$(realpath -m "$1")
ears=${2:+$(realpath "$2")}
cd "$(dirname "$0")/.."
name=Kalka id=design.kalka.app
if [ -n "$KALKA_TRIAL" ]; then name="Kalka Rust" id=design.kalka.rust; fi
arch=aarch64 KALKA_MAC_ARCH=arm64
if [ "$CHIP" = x64 ]; then arch=x86_64 KALKA_MAC_ARCH=x86_64; fi
export KALKA_MAC_ARCH
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
zig=$(python3 -c 'import os, ziglang; print(os.path.dirname(ziglang.__file__))')
# lld does not know Apple's latest processors yet.
python3 -c 'import re, sys; s = sys.stdin.read(); print(re.sub(r"arm64e\.x1-mac\w+,?\s*", "", re.sub(r",\s*arm64e\.x1-mac\w+", "", s)))' \
    < "$zig/lib/libc/darwin/libSystem.tbd" > "$tmp/libSystem.tbd"
cat > "$tmp/cc" <<CC
#!/bin/sh
for a; do
    shift
    case "\$a" in --target=*|-arch|arm64|x86_64|-mmacosx-version-min=*|-isysroot) ;; *) set -- "\$@" "\$a" ;; esac
done
exec "$zig/zig" cc -target $arch-macos.14.0 "\$@"
CC
printf '#!/bin/sh\nexec "%s/zig" ar "$@"\n' "$zig" > "$tmp/ar"
chmod +x "$tmp/cc" "$tmp/ar"
export TARGET_CC="$tmp/cc" TARGET_CXX="$tmp/cc" TARGET_AR="$tmp/ar" SDKROOT="$tmp" MACOSX_DEPLOYMENT_TARGET=14.0
export KALKA_MAC_SYSTEM="$tmp/libSystem.tbd" CARGO_TARGET_AARCH64_APPLE_DARWIN_LINKER="$PWD/tools/mac/ld.py" CARGO_TARGET_X86_64_APPLE_DARWIN_LINKER="$PWD/tools/mac/ld.py" CARGO_PROFILE_RELEASE_STRIP=symbols
target=$arch-apple-darwin
made=target/$target/release
cargo build --release --target $target -p kalka-app --bin kalka
cargo rustc --release --target $target -p kalka-live --bin kalka-page -- \
    -C link-arg=-sectcreate -C link-arg=__TEXT -C link-arg=__info_plist -C link-arg="$PWD/crates/live/mac/Info.plist"
app="$out/$name.app"
rm -rf "$app"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources"
version=$(sed -n 's/^version = "\(.*\)"/\1/p' Cargo.toml | head -1)
scheme=kalka rank=Owner
if [ -n "$KALKA_TRIAL" ]; then scheme=kalka-rust rank=Alternate; fi
sed "s/VERSION/$version/; s/APP_ID/$id/; s/APP_NAME/$name/; s/APP_SCHEME/$scheme/; s/APP_RANK/$rank/" crates/app/mac/Info.plist > "$app/Contents/Info.plist"
cp -R crates/app/mac/words/*.lproj "$app/Contents/Resources/"
cp crates/app/mac/icon.icns LICENSE THIRD-PARTY.txt "$app/Contents/Resources/"
cp $made/kalka $made/kalka-page "$app/Contents/MacOS/"
[ -z "$ears" ] || cp "$ears" "$app/Contents/MacOS/blood-stt"
[ -z "$ears" ] || cp tools/blood-stt-LICENSE.txt "$app/Contents/Resources/"
chmod +x "$app/Contents/MacOS/"*
# Every account of a Mac reads all of it, or the signature does not hold for the others.
chmod -R a+rX "$app"
cp crates/live/mac/page.entitlements crates/app/mac/app.entitlements tools/mac/sign.sh "$out/"
if [ -n "$RCODESIGN" ]; then
    set --
    if [ -n "$IDENTITY" ]; then
        python3 tools/mac/requirement.py "$IDENTITY" "$tmp/requirement"
        set -- --pem-file "$IDENTITY" --code-requirements-file "$tmp/requirement" --timestamp-url none
    fi
    cd "$out"
    "$RCODESIGN" sign "$@" --binary-identifier Contents/MacOS/kalka-page:design.kalka.page \
        --binary-identifier Contents/MacOS/blood-stt:design.kalka.ears \
        --entitlements-xml-file Contents/MacOS/kalka-page:page.entitlements "$name.app"
fi
