// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What goes between this app and a Kalka server's room: frames with a type, a channel, someone, and
//! what is said. The server passes on what editors say and keeps it, without reading it.

/// Someone's window in the room, by the name the server gave it.
pub type Peer = String;
/// The server itself.
pub const SERVER: &str = "server";

/// What editors change. The room keeps it, for those who come later.
pub const EDITS: &str = "yjs-update";
pub const LOAD: &str = "srv-load";
/// Every edit so far as one, which the server asked for with the number of the last one it counts.
pub const COMPACT: &str = "srv-compact";
pub const SNAPSHOT: &str = "srv-snap";
/// A version of the file someone put back, that waits to be applied.
pub const PENDING: &str = "srv-pending";
pub const COMMENT: &str = "srv-comment";
pub const COMMENT_DONE: &str = "srv-comment-ack";
/// Where people are and what they point at. Not kept.
pub const PEOPLE: &str = "kalka-people";

#[derive(Clone, PartialEq, Eq, Debug)]
pub enum Frame {
    Said { channel: String, by: Peer, what: Vec<u8> },
    Welcome { me: Peer, others: Vec<Peer> },
    Came(Peer),
    Left(Peer),
}

/// A piece of the room's document as it is sent to who comes in.
#[derive(PartialEq, Eq, Debug)]
pub enum Load<'a> {
    Snapshot(&'a [u8]),
    Edits(&'a [u8]),
    Done,
}
pub fn load(what: &[u8]) -> Option<Load<'_>> {
    Some(match what.split_first()? {
        (1, b) => Load::Snapshot(b),
        (2, b) => Load::Edits(b),
        (3, _) => Load::Done,
        _ => return None,
    })
}

fn put(out: &mut Vec<u8>, s: &str) {
    let b = &s.as_bytes()[..s.len().min(255)];
    out.push(b.len() as u8);
    out.extend_from_slice(b)
}
fn take(b: &mut &[u8]) -> Option<String> {
    let (n, rest) = b.split_first()?;
    let (s, rest) = rest.split_at_checked(usize::from(*n))?;
    *b = rest;
    String::from_utf8(s.to_vec()).ok()
}

/// Something to say on a channel, to one window or, with `""`, to all.
pub fn say(channel: &str, to: &str, what: &[u8]) -> Vec<u8> {
    let mut out = Vec::with_capacity(what.len() + 40);
    out.push(1);
    put(&mut out, channel);
    put(&mut out, to);
    out.extend_from_slice(what);
    out
}
/// The answer to `COMPACT`. The official app makes its own smaller this way: it passes over one that is not
/// for it, where it would stop at something else.
pub fn snapshot(number: u32, whole: &[u8]) -> Vec<u8> {
    say(SNAPSHOT, SERVER, &[&number.to_be_bytes()[..], &miniz_oxide::deflate::compress_to_vec(whole, 1)].concat())
}
/// What a snapshot holds, once all its pieces came.
pub fn whole(snapshot: &[u8]) -> Option<Vec<u8>> {
    miniz_oxide::inflate::decompress_to_vec_with_limit(snapshot, crate::change::MOST).ok()
}

pub fn read(b: &[u8]) -> Option<Frame> {
    let (kind, mut b) = b.split_first()?;
    let b = &mut b;
    Some(match kind {
        1 => Frame::Said { channel: take(b)?, by: take(b)?, what: b.to_vec() },
        2 => {
            let me = take(b)?;
            let (n, rest) = b.split_at_checked(2)?;
            *b = rest;
            let others = (0..u16::from_be_bytes([n[0], n[1]])).map(|_| take(b)).collect::<Option<_>>()?;
            Frame::Welcome { me, others }
        }
        3 => Frame::Came(take(b)?),
        4 => Frame::Left(take(b)?),
        _ => return None,
    })
}

/// A comment the server keeps until an editor writes it in the document.
#[derive(Clone, PartialEq, Eq, Debug)]
pub struct Queued {
    pub id: String,
    /// `client:…` for someone who has the client link.
    pub user: String,
    pub name: String,
    pub ops: String,
}
pub fn queued(mut b: &[u8]) -> Option<Queued> {
    let b = &mut b;
    Some(Queued { id: take(b)?, user: take(b)?, name: take(b)?, ops: String::from_utf8(b.to_vec()).ok()? })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn frames() {
        assert_eq!(read(&say(EDITS, "", &[9, 8])), Some(Frame::Said { channel: EDITS.into(), by: "".into(), what: vec![9, 8] }));
        assert_eq!(read(b"\x02\x02me\x00\x02\x06server\x01a"), Some(Frame::Welcome { me: "me".into(), others: vec!["server".into(), "a".into()] }));
        assert_eq!((read(b"\x03\x01a"), read(b"\x04\x01a")), (Some(Frame::Came("a".into())), Some(Frame::Left("a".into()))));
        assert_eq!((read(b""), read(b"\x01\x09a"), read(b"\x02\x01a\x00\x09")), (None, None, None));
        assert_eq!(queued(b"\x01i\x08client:v\x03Zo\x65{}").unwrap().name, "Zoe");
        assert_eq!((load(&[1, 5]), load(&[3])), (Some(Load::Snapshot(&[5])), Some(Load::Done)));
        let s = snapshot(258, &[7]);
        assert_eq!((&s[1 + 9 + 7..][..4], whole(&s[1 + 9 + 7 + 4..])), (&[0, 0, 1, 2][..], Some(vec![7])));
    }
}
