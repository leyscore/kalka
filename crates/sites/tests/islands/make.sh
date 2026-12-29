#!/bin/sh
# This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
# distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
#
# Makes the project of the trials of `islands.rs` in an empty folder, out of this repository: a page of Astro that
# holds pieces of React, Vue, Svelte, Solid and Preact, all of them ours.
#   sh make.sh <folder>
# It takes npm and the network.
set -e
here=$(cd "$(dirname "$0")" && pwd)
mkdir -p "$1"
cd "$1"
cp -R "$here/src" "$here/astro.config.mjs" .
printf '{ "name": "islands", "type": "module", "private": true }\n' > package.json
npm install --no-audit --no-fund astro @astrojs/react @astrojs/vue @astrojs/svelte @astrojs/solid-js @astrojs/preact react react-dom vue svelte solid-js preact
