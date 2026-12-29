#!/usr/bin/env python3
# This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
# distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
"""Writes THIRD-PARTY.txt: every library and file of others that goes in the app, with its licence.

    python3 tools/notices.py          # after a change of Cargo.lock
    python3 tools/notices.py --check  # fails when the file is behind, or a licence is not one we take

Kalka is under MPL-2.0, its engine under MIT. What is here is only under licences that let it be shipped with it as long as their words go
with it; strong copyleft (GPL, AGPL) and anything unknown stops the script.
"""
import json, pathlib, re, subprocess, sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / "THIRD-PARTY.txt"
SYSTEMS = ["aarch64-apple-darwin", "x86_64-apple-darwin", "x86_64-pc-windows-msvc", "x86_64-unknown-linux-gnu", "wasm32-unknown-unknown"]
# The first that is offered is the one we take.
TAKEN = ["MIT", "Apache-2.0", "Zlib", "ISC", "BSD-3-Clause", "BSD-2-Clause", "BSL-1.0", "0BSD", "MIT-0", "CC0-1.0", "Unlicense",
         "Unicode-3.0", "OFL-1.1", "MPL-2.0", "CDLA-Permissive-2.0", "Apache-2.0 WITH LLVM-exception"]
NAMES = {"MIT": "MIT", "Apache-2.0": "APACHE", "BSD-3-Clause": "BSD", "BSD-2-Clause": "BSD", "Zlib": "ZLIB", "Unicode-3.0": "UNICODE", "BSL-1.0": "BOOST"}
OTHERS = [
    ("Kalka Engine", "MIT", "engine/LICENSE"),
    ("What Kalka Engine is built with and drew on, its data too", "as said in its own list", "engine/THIRD-PARTY.md"),
    ("Geist", "OFL-1.1", "crates/gfx/fonts/geist.LICENSE"),
    ("Geist Mono", "OFL-1.1", "crates/gfx/fonts/geist-mono.LICENSE"),
    ("Bricolage Grotesque", "OFL-1.1", "crates/gfx/fonts/bricolage-grotesque.LICENSE"),
    ("Cormorant Garamond", "OFL-1.1", "crates/gfx/fonts/cormorant-garamond.LICENSE"),
    ("Paper Shaders, the live backgrounds", "Apache-2.0", "crates/gfx/src/paper-shaders.LICENSE"),
    ("Paper Shaders, their notice", "Apache-2.0", "crates/gfx/src/paper-shaders.NOTICE"),
    ("Inter", "OFL-1.1", "crates/canvas/fonts/inter.LICENSE"),
    ("Hugeicons, free icons", "MIT", "crates/ui/icons.LICENSE"),
    ("LobeHub icons, marks of services", "MIT", "crates/app/src/settings/brain_marks.LICENSE"),
    ("Noto Emoji, eight reactions", "Apache-2.0", "crates/app/src/people/emoji/LICENSE"),
    ("Microsoft WebView2 Loader, on Windows", "BSD-3-Clause", "tools/windows/WebView2.LICENSE"),
    ("The start of the AppImage, on Linux, a program apart, whose source is at github.com/AppImage/type2-runtime", "MIT", "tools/linux/runtime.LICENSE"),
    ("OpenPencil, from which Kalka began: a few lists, said in docs/ORIGINS.md", "MIT", "tools/openpencil.LICENSE"),
    ("The words of the Boost licence", "BSL-1.0", "tools/BSL-1.0.LICENSE"),
]


def chosen(expression):
    """The licences taken out of an SPDX expression: one of each `OR`, all of each `AND`. None when one is not ours."""
    words = re.findall(r"\(|\)|[^\s()/]+", expression.replace("/", " OR "))
    at = 0

    def one():
        nonlocal at
        w = words[at]
        at += 1
        if w == "(":
            r = either()
            at += 1
            return r
        if at < len(words) and words[at] == "WITH":
            w = f"{w} WITH {words[at + 1]}"
            at += 2
        return [w] if w in TAKEN else None

    def every():
        nonlocal at
        r = one()
        while at < len(words) and words[at] == "AND":
            at += 1
            o = one()
            r = None if r is None or o is None else r + [x for x in o if x not in r]
        return r

    def either():
        nonlocal at
        found = [every()]
        while at < len(words) and words[at] == "OR":
            at += 1
            found.append(every())
        found = [f for f in found if f]
        return min(found, key=lambda f: (len(f), max(TAKEN.index(x) for x in f))) if found else None

    return either()


def shipped():
    """Every library that a build of the app holds, on any system; what only builds or tests is left out."""
    all_of = {}
    for system in SYSTEMS:
        m = json.loads(subprocess.check_output(["cargo", "metadata", "--format-version", "1", "--locked", "--filter-platform", system], cwd=ROOT, stderr=subprocess.DEVNULL))
        packages = {p["id"]: p for p in m["packages"]}
        nodes = {n["id"]: n for n in m["resolve"]["nodes"]}
        todo, seen = [i for i in m["workspace_members"]], set()
        while todo:
            i = todo.pop()
            if i in seen:
                continue
            seen.add(i)
            todo += [d["pkg"] for d in nodes[i]["deps"] if any(k["kind"] is None for k in d["dep_kinds"])]
        all_of.update({i: packages[i] for i in seen if packages[i]["source"]})
    return sorted(all_of.values(), key=lambda p: (p["name"], p["version"]))


def texts(p, licences):
    """The files of a library that say its licence, those of the ones not taken left out."""
    folder = pathlib.Path(p["manifest_path"]).parent
    files = sorted(f for f in folder.iterdir() if f.is_file() and re.match(r"(licen[cs]e|copying|copyright|notice|unlicense)", f.name, re.I) and f.suffix != ".rs")
    named = [NAMES[l] for l in licences if l in NAMES]
    ours = [f for f in files if any(n in f.name.upper() for n in named) or f.name.upper().startswith(("NOTICE", "COPYRIGHT"))]
    return [f.read_text(errors="replace").replace("\r\n", "\n").strip() for f in (ours if any(n in f.name.upper() for f in ours for n in named) else files)]


def main():
    bad, bare, by_text, rows = [], [], {}, []
    for p in shipped():
        who = f"{p['name']} {p['version']}"
        got = chosen(p["license"]) if p["license"] else None
        if not got:
            bad.append(f"{who}: {p['license'] or p['license_file'] or 'no licence said'}")
            continue
        rows.append(f"{who}  {' AND '.join(got)}  {p['repository'] or ''}".rstrip())
        said = texts(p, got)
        if not said:
            bare.append((who, got, ", ".join(p["authors"])))
        for t in said:
            by_text.setdefault(t, []).append(who)
    for name, licence, file in OTHERS:
        rows.append(f"{name}  {licence}")
        by_text.setdefault((ROOT / file).read_text().strip(), []).append(name)
    if bad:
        sys.exit("Not under a licence we take:\n  " + "\n  ".join(bad))
    line = "\n\n" + "=" * 100 + "\n\n"
    # Those that come without the words of their licence are under the usual ones, given with the others.
    alone = "\n".join(f"{w}  {' AND '.join(l)}{'  by ' + a if a else ''}" for w, l, a in bare)
    out = "Kalka is under the Mozilla Public License 2.0 (LICENSE). It holds the work of others, listed here with its licences.\n"
    out += "Written by tools/notices.py.\n\n" + "\n".join(rows)
    out += line + "Published without the words of their licence, which are the usual ones, below:\n\n" + alone
    for t, who in sorted(by_text.items(), key=lambda x: (-len(x[1]), x[1])):
        out += line + ", ".join(who) + "\n\n" + t
    out += "\n"
    if "--check" in sys.argv:
        if not OUT.exists() or OUT.read_text() != out:
            sys.exit("THIRD-PARTY.txt is behind: python3 tools/notices.py")
    else:
        OUT.write_text(out)
    print(f"{len(rows)} works, {len(by_text)} texts, {len(bare)} without their own, {len(out) // 1000} KB")


main()
