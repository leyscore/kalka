#!/bin/sh
# Puts the notice of the MPL at the top of the source files that lack it. `--check` only names them.
cd "$(dirname "$0")/.." || exit 1
a='This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not'
b='distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.'
lacking=$(find crates tools \( -name '*.rs' -o -name '*.js' -o -name '*.wgsl' -o -name '*.py' -o -name '*.sh' \) -type f -exec grep -L 'https://mozilla.org/MPL/2.0/' {} +)
[ -z "$lacking" ] && exit 0
if [ "$1" = --check ]; then echo "$lacking"; exit 1; fi
for f in $lacking; do
    case $f in *.py | *.sh) c='#' ;; *) c='//' ;; esac
    { case $(head -c 2 "$f") in '#!') head -n 1 "$f" ;; esac
      printf '%s %s\n%s %s\n' "$c" "$a" "$c" "$b"
      case $(head -c 2 "$f") in '#!') tail -n +2 "$f" ;; *) cat "$f" ;; esac
    } > "$f.new" && cat "$f.new" > "$f" && rm "$f.new"
done
