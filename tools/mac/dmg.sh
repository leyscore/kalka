#!/bin/sh
# This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
# distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
# On a Mac: the image a person opens to put Kalka in Applications, `tools/mac/dmg.sh app out.dmg`. The app is signed,
# notarised and stapled before. `dmg/layout` is the .DS_Store of the window: it knows the picture and the place of the
# two icons by the names below, so none of them changes alone.
set -e
here=$(cd "$(dirname "$0")" && pwd)
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
ditto "$1" "$stage/Kalka.app"
ln -s /Applications "$stage/Applications"
cp "$here/dmg/background.tiff" "$stage/.background.tiff"
cp "$here/dmg/layout" "$stage/.DS_Store"
hdiutil create -quiet -ov -volname Kalka -fs HFS+ -format ULMO -srcfolder "$stage" "$2"
hdiutil verify -quiet "$2"
