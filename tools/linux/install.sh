#!/bin/sh
# This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
# distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
# Made by tools/linux.sh. Adds Kalka to the applications of this person. Nothing is written outside their own folder, and no password is asked.
set -e
data=${XDG_DATA_HOME:-$HOME/.local/share}
to="$data/APP_SHORT"
from=$(cd "$(dirname "$0")" && pwd)
if [ "$from" != "$to" ]; then
    # Put beside, then exchanged: an app that is open keeps its files.
    rm -rf "$to.new"
    mkdir -p "$to.new"
    cp -R "$from/." "$to.new/"
    rm -rf "$to"
    mv "$to.new" "$to"
fi
mkdir -p "$data/applications" "$data/mime/packages" "$data/icons/hicolor/256x256/apps" "$HOME/.local/bin"
cp "$to/icon.png" "$data/icons/hicolor/256x256/apps/APP_ID.png"
ln -sf "$to/kalka" "$HOME/.local/bin/APP_SHORT"
# In a desktop file, a path between quotes doubles what a shell would read in it.
path=$(printf '%s' "$to/kalka" | sed 's/[\\"`$]/\\\\&/g; s/%/%%/g')
cat > "$data/applications/APP_ID.desktop" <<DESKTOP
[Desktop Entry]
Type=Application
Name=APP_NAME
Comment=Design with real HTML and CSS
Comment[de]=Gestalten mit echtem HTML und CSS
Comment[es]=Diseña con HTML y CSS de verdad
Comment[fr]=Dessine avec du vrai HTML et CSS
Comment[it]=Disegna con vero HTML e CSS
Comment[ja]=本物の HTML と CSS でデザイン
Comment[pl]=Projektuj w prawdziwym HTML i CSS
Comment[ru]=Дизайн на настоящих HTML и CSS
Comment[zh]=用真正的 HTML 和 CSS 做设计
Exec="$path" %U
Icon=APP_ID
MimeType=application/x-kalka;APP_SCHEME
Categories=Graphics;Development;
StartupWMClass=APP_ID
Terminal=false
DESKTOP
cat > "$data/mime/packages/APP_ID.xml" <<MIME
<?xml version="1.0" encoding="UTF-8"?>
<mime-info xmlns="http://www.freedesktop.org/standards/shared-mime-info">
  <mime-type type="application/x-kalka"><comment>Kalka</comment><glob pattern="*.kalka"/></mime-type>
</mime-info>
MIME
update-mime-database "$data/mime" 2>/dev/null || true
update-desktop-database "$data/applications" 2>/dev/null || true
gtk-update-icon-cache -q "$data/icons/hicolor" 2>/dev/null || true
echo "Kalka is in your applications."
