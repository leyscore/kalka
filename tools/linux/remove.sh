#!/bin/sh
# This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
# distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
# Takes Kalka away. Documents and settings stay.
data=${XDG_DATA_HOME:-$HOME/.local/share}
rm -f "$data/applications/APP_ID.desktop" "$data/icons/hicolor/256x256/apps/APP_ID.png" "$HOME/.local/bin/APP_SHORT"
rm -f "$data/mime/packages/APP_ID.xml"
rm -rf "${data:?}/APP_SHORT"
update-mime-database "$data/mime" 2>/dev/null || true
update-desktop-database "$data/applications" 2>/dev/null || true
echo "Kalka is gone. Your documents and settings are still there."
