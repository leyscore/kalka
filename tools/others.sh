#!/bin/sh
# This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
# distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
# Checks the whole app for the two systems this computer is not: tools/others.sh [cargo check's options]
#
# `aws-lc`, under our TLS, compiles C. That needs Apple's and Microsoft's headers, which are not here, and
# `cargo check` never uses what comes out: a stand-in for the compiler writes empty files.
set -e
cd "$(dirname "$0")/.."
fake=$(mktemp -d)
trap 'rm -rf "$fake"' EXIT
cat > "$fake/cc" <<'CC'
#!/bin/sh
for a; do
    case "$a" in
        -[Ff]o*) : > "${a#-[Ff]o}" ;;
        [-/][Oo][Uu][Tt]:*) : > "${a#*:}" ;;
        *) [ "$last" != -o ] || : > "$a" ;;
    esac
    last=$a
done
CC
chmod +x "$fake/cc"
[ $# -gt 0 ] || set -- --workspace
for target in aarch64-apple-darwin x86_64-pc-windows-msvc; do
    echo "== $target"
    TARGET_CC="$fake/cc" TARGET_AR="$fake/cc" cargo check --target $target "$@"
done
