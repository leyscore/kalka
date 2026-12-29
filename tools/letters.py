#!/usr/bin/env python3
# This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
# distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
"""Makes the folder of fonts the page takes from what the app has not in itself: tools/letters.py <folder>

Noto, for Japanese, Chinese, Korean, Arabic, Hebrew, Thai, Hindi and emojis. The first three are cut in about a hundred files each
by their publisher: the page only fetches those a document needs. They come from npm, where each package is checked against
the sum below. `letters.json` says what each file holds."""
import hashlib, io, json, pathlib, re, sys, tarfile, urllib.request

# What each is for, its package, its version, the files taken of it, its sum.
ALL = [
    ("ja", "@fontsource-variable/noto-sans-jp", "6.0.0", "", "28bf558d18d611cfb73e3f2e5bd157dcf89d3031c50da697d11b2468d6e0006b"),
    ("zh", "@fontsource-variable/noto-sans-sc", "6.0.0", "", "8243063a67fab53e13cbca14ea058393ad1b1dfc8a8da02711faf254ab6af0bc"),
    ("ko", "@fontsource-variable/noto-sans-kr", "6.0.0", "", "e23b06347fbfde79eafdb30d1477ef1674e4707080af7d507fbd060e9c335379"),
    ("ar", "@fontsource-variable/noto-sans-arabic", "6.0.0", "arabic-arabic", "2875340ae21dcf54af1596096751c029bf1c8b05e447a61e2814446927ae2843"),
    ("he", "@fontsource-variable/noto-sans-hebrew", "6.0.1", "hebrew-hebrew", "b0879ad5c135c5bdac9d5385e15dcfa9a7be8c00d2ecd0327b1fc00674f475eb"),
    ("th", "@fontsource-variable/noto-sans-thai", "6.0.0", "thai-thai", "03d9a99f4766b68ebb74192d0b489a2bb992e34154df789818c9afbf2247108d"),
    ("hi", "@fontsource-variable/noto-sans-devanagari", "6.0.0", "devanagari-devanagari", "0f5963f8fcf4e9dfe62093a38e1f669fcb4fea614b42ba7897d3cd8190774807"),
    ("emoji", "@fontsource/noto-color-emoji", "6.0.1", "emoji", "dd2bb77c940d3f0f7b1608a555ab638304a84fd36c51ad820de148849a6cf0ae"),
]

out = pathlib.Path(sys.argv[1])
out.mkdir(parents=True, exist_ok=True)
index = {}
for tongue, package, version, taken, want in ALL:
    url = f"https://registry.npmjs.org/{package}/-/{package.split('/')[1]}-{version}.tgz"
    data = urllib.request.urlopen(url).read()
    if hashlib.sha256(data).hexdigest() != want:
        sys.exit(f"{url} is not the file it was")
    with tarfile.open(fileobj=io.BytesIO(data)) as t:
        read = lambda p: t.extractfile(f"package/{p}").read()
        css = read("400.css" if tongue == "emoji" else "wght.css").decode()
        faces = re.findall(r"url\(\./(files/[^)]+)\)[^}]*?unicode-range: ([^;]+);", css)
        # The app has its own Latin, Greek and Cyrillic: they are left out.
        held = []
        for file, ranges in faces:
            pairs = [[int(n, 16) for n in r.strip()[2:].split("-")] for r in ranges.split(",")]
            pairs = [[p[0], p[-1]] for p in pairs if p[-1] > 0x2FF]
            if taken not in file or not pairs or not taken and all(p[0] < 0x2E80 for p in pairs):
                continue
            (out / f"{tongue}-{len(held)}.woff2").write_bytes(read(file))
            held.append(" ".join(f"{a:x}" if a == b else f"{a:x}-{b:x}" for a, b in pairs))
        index[tongue] = held
        (out / f"{tongue}.LICENSE").write_bytes(read("LICENSE"))
(out / "letters.json").write_text(json.dumps(index, separators=(",", ":")))
print({k: len(v) for k, v in index.items()}, sum(f.stat().st_size for f in out.iterdir()), "bytes")
