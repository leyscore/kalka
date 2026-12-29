#!/usr/bin/env python3
# This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
# distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
# What the Kalka made with Electron reads to find its next version: tools/latest.py version folder
import base64, datetime, hashlib, os, sys

version, folder = sys.argv[1:]
now = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.000Z")
# A Mac with an Intel processor takes the one that does not say arm64, the first of the two.
kinds = {
    "latest-mac.yml": [f"Kalka-{version}-mac.zip", f"Kalka-{version}-arm64-mac.zip"],
    "latest.yml": [f"Kalka-Setup-{version}.exe"],
    "latest-linux.yml": [f"Kalka-{version}.AppImage"],
}
for name, all in kinds.items():
    files = []
    for f in all:
        if os.path.isfile(p := os.path.join(folder, f)):
            b = open(p, "rb").read()
            files.append((f, base64.b64encode(hashlib.sha512(b).digest()).decode(), len(b)))
    if not files:
        continue
    lines = [f"version: {version}", "files:"]
    for f, sum, size in files:
        lines += [f"  - url: {f}", f"    sha512: {sum}", f"    size: {size}"]
    lines += [f"path: {files[0][0]}", f"sha512: {files[0][1]}", f"releaseDate: '{now}'"]
    # macOS 15, by the number of its kernel: an older Mac keeps the Kalka it has.
    if name == "latest-mac.yml":
        lines.append("minimumSystemVersion: 24.0.0")
    open(os.path.join(folder, name), "w").write("\n".join(lines) + "\n")
    print(name, *[f[0] for f in files])
