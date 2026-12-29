// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What goes over the pipes between the app and `kalka-page`: a kind, a length, then bytes. Everything
//! has a limit, as the other side runs the code of strangers.
use std::io::{self, Read, Write};

/// The app asks for a page, after the files of a prototype. JSON.
pub const ASK: u8 = 1;
/// How far the page is, out of 100. One byte.
pub const PROGRESS: u8 = 2;
/// A file the page uses, either way: its address or path, its type, its bytes.
pub const FILE: u8 = 3;
/// The page itself, after its files. JSON.
pub const PAGE: u8 = 4;
/// It did not work. One of the words of [`crate::Why`].
pub const FAILED: u8 = 5;
/// The prototype is in its window. The program ends when the window is closed.
pub const SHOWN: u8 = 6;

/// The longest message, and the most one page may send.
pub const LONGEST: usize = 64 << 20;
pub const MOST: usize = 256 << 20;
pub const MOST_FILES: usize = 4000;

pub fn send(to: &mut impl Write, kind: u8, parts: &[&[u8]]) -> io::Result<()> {
    let len: usize = parts.iter().map(|p| p.len()).sum();
    if len > LONGEST {
        return Err(io::ErrorKind::InvalidInput.into());
    }
    to.write_all(&[kind])?;
    to.write_all(&(len as u32).to_le_bytes())?;
    for p in parts {
        to.write_all(p)?
    }
    to.flush()
}

/// The next message; None at the end. `room` is what may still come, and goes down.
pub fn receive(from: &mut impl Read, room: &mut usize) -> io::Result<Option<(u8, Vec<u8>)>> {
    let mut head = [0; 5];
    if from.read(&mut head[..1])? == 0 {
        return Ok(None);
    }
    from.read_exact(&mut head[1..])?;
    let len = u32::from_le_bytes([head[1], head[2], head[3], head[4]]) as usize;
    if len > LONGEST || len > *room {
        return Err(io::ErrorKind::FileTooLarge.into());
    }
    *room -= len;
    // Read as it comes: a length alone must not take memory.
    let mut body = Vec::new();
    from.take(len as u64).read_to_end(&mut body)?;
    if body.len() < len {
        return Err(io::ErrorKind::UnexpectedEof.into());
    }
    Ok(Some((head[0], body)))
}

pub fn send_file(to: &mut impl Write, url: &str, kind: &str, bytes: &[u8]) -> io::Result<()> {
    let (u, k) = (url.len() as u32, kind.len() as u32);
    send(to, FILE, &[&u.to_le_bytes(), url.as_bytes(), &k.to_le_bytes(), kind.as_bytes(), bytes])
}

/// The address, the type and the bytes of a [`FILE`].
pub fn file_of(mut body: Vec<u8>) -> Option<(String, String, Vec<u8>)> {
    let word = |at: usize| -> Option<(String, usize)> {
        let len = u32::from_le_bytes(body.get(at..at + 4)?.try_into().ok()?) as usize;
        let end = (at + 4).checked_add(len)?;
        Some((std::str::from_utf8(body.get(at + 4..end)?).ok()?.to_string(), end))
    };
    let (url, at) = word(0)?;
    let (kind, at) = word(at)?;
    body.drain(..at);
    Some((url, kind, body))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn there_and_back() {
        let mut pipe = Vec::new();
        send(&mut pipe, PROGRESS, &[&[40]]).unwrap();
        send_file(&mut pipe, "https://a.com/é.png", "image/png", b"png").unwrap();
        let (mut from, mut room) = (&pipe[..], MOST);
        assert_eq!(receive(&mut from, &mut room).unwrap(), Some((PROGRESS, vec![40])));
        let (kind, body) = receive(&mut from, &mut room).unwrap().unwrap();
        assert_eq!(kind, FILE);
        assert_eq!(file_of(body), Some(("https://a.com/é.png".into(), "image/png".into(), b"png".to_vec())));
        assert_eq!(receive(&mut from, &mut room).unwrap(), None);
    }

    #[test]
    fn a_liar_gets_nothing() {
        let mut room = MOST;
        // A length without its bytes, one too long, one past what is left.
        assert!(receive(&mut &[FILE, 9, 0, 0, 0, 1][..], &mut room).is_err());
        assert!(receive(&mut &[FILE, 255, 255, 255, 255][..], &mut room).is_err());
        assert!(receive(&mut &[FILE, 9, 0, 0, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9][..], &mut 8).is_err());
        for b in [&[][..], &[1, 0, 0], &[255, 255, 255, 255, 1], &[1, 0, 0, 0, 0xff, 0, 0, 0, 0]] {
            assert_eq!(file_of(b.to_vec()), None)
        }
    }
}
