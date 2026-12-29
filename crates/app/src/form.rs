// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! A file sent as a form of a web page would, which some services want.

/// What such a request says it is, and its body: fields, and one file that goes under the name `file`.
pub fn form(fields: &[(&str, &str)], name: &str, kind: &str, file: &[u8]) -> (String, Vec<u8>) {
    // Long enough not to be in the file by chance.
    const EDGE: &str = "kalka-7f3a9c51e08b4d26a1c0";
    let mut b = Vec::with_capacity(file.len() + 512);
    for (n, v) in fields {
        b.extend_from_slice(format!("--{EDGE}\r\nContent-Disposition: form-data; name=\"{n}\"\r\n\r\n{v}\r\n").as_bytes())
    }
    b.extend_from_slice(format!("--{EDGE}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"{name}\"\r\nContent-Type: {kind}\r\n\r\n").as_bytes());
    b.extend_from_slice(file);
    b.extend_from_slice(format!("\r\n--{EDGE}--\r\n").as_bytes());
    (format!("multipart/form-data; boundary={EDGE}"), b)
}
