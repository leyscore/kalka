#!/usr/bin/env python3
# This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
# distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
# rustc's link line, given to ld64.lld: what the system's libraries hold is looked for when the program starts.
import sys, os, subprocess, tempfile
SYS = os.environ["KALKA_MAC_SYSTEM"]
OWN = {"AppKit": "C", "Foundation": "C"}
LIBS = {"objc": "libobjc.A.dylib", "iconv": "libiconv.2.dylib", "c++": "libc++.1.dylib", "z": "libz.1.dylib"}
SUB = {"System", "c", "m", "gcc_s", "pthread", "dl"}
ARCH = os.environ.get("KALKA_MAC_ARCH", "arm64")
t = tempfile.mkdtemp()
def stub(name, path):
    f = f"{t}/{name}.tbd"
    open(f, "w").write(f"--- !tapi-tbd\ntbd-version: 4\ntargets: [ {ARCH}-macos ]\ninstall-name: '{path}'\n...\n")
    return f
a, out, seen = sys.argv[1:], [], set()
if len(a) == 1 and a[0].startswith("@"):
    a = [l.strip().strip('"') for l in open(a[0][1:])]
i = 0
while i < len(a):
    x = a[i]
    if x in ("-arch", "-isysroot", "-target", "-syslibroot"): i += 1
    elif x == "-platform_version": i += 3
    elif x == "-framework":
        i += 1; n = a[i]
        if n not in seen:
            seen.add(n); out.append(stub(n, f"/System/Library/Frameworks/{n}.framework/Versions/{OWN.get(n, 'A')}/{n}"))
    elif x.startswith("-l"):
        n = x[2:]
        if n not in SUB and n not in seen:
            if n not in LIBS: sys.exit(f"unknown library {n}")
            seen.add(n); out.append(stub("lib" + n, "/usr/lib/" + LIBS[n]))
    elif x.startswith("-Wl,"): out += x[4:].split(",")
    elif x.startswith(("-mmacosx-version-min", "-nodefaultlibs", "--target", "-fuse-ld")): pass
    else: out.append(x)
    i += 1
c = [os.environ.get("KALKA_LLD", "ld64.lld-19"), "-arch", ARCH, "-platform_version", "macos", "14.0", "15.0", "-undefined", "dynamic_lookup", *out, SYS]
print("libraries:", sorted(seen), file=sys.stderr)
sys.exit(subprocess.run(c).returncode)
