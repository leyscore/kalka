// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What a computer is called from outside its own network: it asks a public server, which says where the
//! question came from (STUN, RFC 8489). The way it opens in the router is the one others come in by.
use crate::code::some;
use std::net::SocketAddr;

const COOKIE: [u8; 4] = [0x21, 0x12, 0xa4, 0x42];

pub(crate) struct Question {
    pub id: [u8; 12],
}
impl Question {
    pub fn new() -> Question {
        Question { id: some() }
    }
    pub fn bytes(&self) -> Vec<u8> {
        [&[0, 1, 0, 0][..], &COOKIE, &self.id].concat()
    }
    /// The address in the answer to this question, and to no other.
    pub fn answer(&self, b: &[u8]) -> Option<SocketAddr> {
        let (head, mut rest) = b.split_at_checked(20)?;
        if head[..2] != [1, 1] || head[4..8] != COOKIE || head[8..] != self.id {
            return None;
        }
        while let Some((h, more)) = rest.split_at_checked(4) {
            let n = usize::from(u16::from_be_bytes([h[2], h[3]]));
            let v = more.get(..n)?;
            if h[..2] == [0, 0x20] {
                return crate::turn::address(v, &self.id);
            }
            rest = more.get(n.next_multiple_of(4)..)?
        }
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_answers_of_the_standard() {
        // RFC 5769, 2.2 and 2.3, without the parts that prove who speaks.
        let q = Question { id: *b"\xb7\xe7\xa7\x01\xbc\x34\xd6\x86\xfa\x87\xdf\xae" };
        let head = [&[1, 1, 0, 12][..], &COOKIE, &q.id].concat();
        let four = [&head[..], b"\x00\x20\x00\x08\x00\x01\xa1\x47\xe1\x12\xa6\x43"].concat();
        assert_eq!(q.answer(&four), Some("192.0.2.1:32853".parse().unwrap()));
        let six = [&head[..], b"\x80\x22\x00\x03abc\x20\x00\x20\x00\x14\x00\x02\xa1\x47\x01\x13\xa9\xfa\xa5\xd3\xf1\x79\xbc\x25\xf4\xb5\xbe\xd2\xb9\xd9"].concat();
        assert_eq!(q.answer(&six), Some("[2001:db8:1234:5678:11:2233:4455:6677]:32853".parse().unwrap()));
        assert_eq!(Question::new().answer(&four), None);
        for n in 0..six.len() {
            assert_eq!(q.answer(&six[..n]), None)
        }
        assert_eq!(q.bytes().len(), 20)
    }
}
