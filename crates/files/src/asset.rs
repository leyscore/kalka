// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Pictures and clips a document takes in are named after what is in them: the same one twice is one file.
use sha1::{Digest, Sha1};

pub fn sha1_hex(b: &[u8]) -> String {
    Sha1::digest(b).iter().map(|b| format!("{b:02x}")).collect()
}

/// The place of a picture or a clip in a document.
pub fn asset_path(b: &[u8]) -> String {
    format!("assets/images/{}.{}", sha1_hex(b), extension(b))
}

/// What some bytes are, whatever the name they came under.
fn extension(b: &[u8]) -> &'static str {
    let at = |i: usize, s: &[u8]| b.get(i..).is_some_and(|b| b.starts_with(s));
    let text = || {
        let head = String::from_utf8_lossy(&b[..b.len().min(512)]);
        let head = head.trim_start_matches('\u{feff}').trim_start();
        head.starts_with("<svg") || head.starts_with("<?xml") || head.starts_with("<!--")
    };
    match b {
        _ if at(0, b"\x89PNG") => "png",
        _ if at(0, b"\xff\xd8\xff") => "jpg",
        _ if at(0, b"GIF8") => "gif",
        _ if at(0, b"RIFF") && at(8, b"WEBP") => "webp",
        _ if at(0, b"\x1a\x45\xdf\xa3") => "webm",
        _ if at(4, b"ftyp") && (at(8, b"avi") || at(8, b"mif1")) => "avif",
        _ if at(4, b"ftyp") && at(8, b"hei") => "heic",
        _ if at(4, b"ftypqt") => "mov",
        _ if at(4, b"ftyp") => "mp4",
        _ if text() => "svg",
        _ => "png",
    }
}
