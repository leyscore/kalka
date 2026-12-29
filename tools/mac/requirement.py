#!/usr/bin/env python3
# This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
# distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
"""requirement.py certificate.pem out: what a Mac must find in the next version to take it for the same app, and so keep
what the person allowed (the microphone, the keys): the certificate, `certificate leaf = H"…"`. For a certificate of our
own; one of Apple's says it alone."""
import base64, hashlib, re, struct, sys

pem = open(sys.argv[1]).read()
leaf = hashlib.sha1(base64.b64decode(re.search(r"BEGIN CERTIFICATE-----(.*?)-----END", pem, re.S)[1])).digest()
body = struct.pack(">IIiI", 1, 4, 0, len(leaf)) + leaf
open(sys.argv[2], "wb").write(struct.pack(">II", 0xFADE0C00, 8 + len(body)) + body)
