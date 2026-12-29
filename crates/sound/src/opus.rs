// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Sound packed as Opus, for WebM, by the `opus-pure` library.
use opus_pure::{Application, OpusEncoder};

/// How many moments a packet holds: a fiftieth of a second.
pub const PACKET: usize = 960;

pub struct Packer {
    to: OpusEncoder,
}
impl Packer {
    pub fn new() -> Option<Packer> {
        let mut to = OpusEncoder::new(crate::RATE as i32, 2, Application::Audio).ok()?;
        to.bitrate_bps = 160_000;
        Some(Packer { to })
    }
    /// How many moments late it is heard.
    pub fn late(&self) -> usize {
        self.to.lookahead()
    }
    /// What a reader must know first (RFC 7845, 5.1).
    pub fn about(&self) -> Vec<u8> {
        let mut out = b"OpusHead\x01\x02".to_vec();
        out.extend((self.late() as u16).to_le_bytes());
        out.extend(crate::RATE.to_le_bytes());
        // As loud as it is, a left and a right.
        out.extend([0; 3]);
        out
    }
    pub fn add(&mut self, x: &[[f32; 2]; PACKET]) -> Option<Vec<u8>> {
        let mut out = vec![0; 4000];
        let n = self.to.encode(x.as_flattened(), PACKET, &mut out).ok()?;
        out.truncate(n);
        Some(out)
    }
}
