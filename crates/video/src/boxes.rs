// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The boxes films travel in: MP4 for H.264, WebM for VP8. Written from ISO 14496-12 and 14496-15, and from the
//! descriptions of Matroska and WebM.

pub struct Said {
    pub w: u32,
    pub h: u32,
    pub fps: u32,
}
/// Where each picture ends in the bytes of all of them, and whether it needs no other.
pub type Ends = Vec<(usize, bool)>;
/// What is heard: AAC for MP4, Opus for WebM, both sides at 48 000 moments a second.
pub struct Sound {
    /// What a reader has to know first.
    pub about: Vec<u8>,
    pub packets: Vec<Vec<u8>>,
    /// How many moments a packet has.
    pub each: u32,
    /// How many are heard before the first one that was given.
    pub late: u32,
}
const RATE: u32 = 48_000;

fn named(name: &[u8; 4], inside: &[&[u8]]) -> Vec<u8> {
    let long = 8 + inside.iter().map(|b| b.len()).sum::<usize>();
    let mut out = Vec::with_capacity(long);
    out.extend((long as u32).to_be_bytes());
    out.extend(name);
    inside.iter().for_each(|b| out.extend(*b));
    out
}
fn words(all: &[u32]) -> Vec<u8> {
    all.iter().flat_map(|v| v.to_be_bytes()).collect()
}
/// One picture lasts this many of the ticks of a film.
const TICKS: u32 = 512;

/// How a track goes: its samples by second, so that what is seen and what is heard at a moment are near one another.
struct Track {
    sizes: Vec<u32>,
    /// How many samples each second has.
    chunks: Vec<u32>,
}
impl Track {
    /// `per` samples make `of` seconds.
    fn new(sizes: Vec<u32>, per: u64, of: u64) -> Track {
        let n = sizes.len() as u64;
        let at = |s: u64| (s * per).div_ceil(of).min(n);
        let chunks = (0..).map(|s| (at(s), at(s + 1))).take_while(|c| c.0 < n).map(|c| (c.1 - c.0) as u32).collect();
        Track { sizes, chunks }
    }
    /// The bytes of each second.
    fn bytes(&self) -> Vec<u32> {
        let mut all = self.sizes.iter();
        self.chunks.iter().map(|n| all.by_ref().take(*n as usize).sum()).collect()
    }
    /// The table of its samples, each of which lasts so many ticks. `at` is where each second is in the file.
    fn table(&self, entry: &[u8], ticks: u32, whole: &[u8], at: &[u32]) -> Vec<u8> {
        let mut runs: Vec<u32> = vec![];
        for (i, n) in self.chunks.iter().enumerate() {
            if i == 0 || self.chunks[i - 1] != *n {
                runs.extend([i as u32 + 1, *n, 1])
            }
        }
        let n = self.sizes.len() as u32;
        named(
            b"stbl",
            &[
                &named(b"stsd", &[&words(&[0, 1]), entry]),
                &named(b"stts", &[&words(&[0, 1, n, ticks])]),
                whole,
                &named(b"stsc", &[&words(&[0, runs.len() as u32 / 3]), &words(&runs)]),
                &named(b"stsz", &[&words(&[0, 0, n]), &words(&self.sizes)]),
                &named(b"stco", &[&words(&[0, at.len() as u32]), &words(at)]),
            ],
        )
    }
}
/// A track in its boxes. `kind` is what it is, with the box that says so, and `edit` where it starts in itself.
fn track(id: u32, (kind, says): (&[u8; 4], &[u8]), millis: u32, (pace, long): (u32, u32), edit: &[u8], (w, h): (u32, u32), table: &[u8]) -> Vec<u8> {
    let dinf = named(b"dinf", &[&named(b"dref", &[&words(&[0, 1]), &named(b"url ", &[&words(&[1])])])]);
    let minf = named(b"minf", &[says, &dinf, table]);
    let mdia = named(b"mdia", &[&named(b"mdhd", &[&words(&[0, 0, 0, pace, long]), &[0x55, 0xc4, 0, 0]]), &named(b"hdlr", &[&words(&[0, 0]), kind, &words(&[0, 0, 0]), b"Kalka\0"]), &minf]);
    let loud = if w == 0 { 0x100_0000 } else { 0 };
    let tkhd = named(b"tkhd", &[&words(&[3, 0, 0, id, 0, millis, 0, 0, 0, loud]), &words(&FLAT), &words(&[w << 16, h << 16])]);
    named(b"trak", &[&tkhd, edit, &mdia])
}
const FLAT: [u32; 9] = [0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x4000_0000];

/// `about` is what a reader has to know first. It is all before the pictures, so that a page can play it while it comes.
pub fn mp4(s: &Said, about: &(Vec<u8>, Vec<u8>), pictures: &[u8], ends: &Ends, sound: Option<&Sound>) -> Vec<u8> {
    let n = ends.len() as u32;
    let millis = (n as u64 * 1000).div_ceil(s.fps as u64) as u32;
    let (film, how) = about;
    let mut avcc = vec![1, film[1], film[2], film[3], 0xff, 0xe1];
    avcc.extend((film.len() as u16).to_be_bytes());
    avcc.extend(film);
    avcc.push(1);
    avcc.extend((how.len() as u16).to_be_bytes());
    avcc.extend(how);
    let mut entry = vec![0, 0, 0, 0, 0, 0, 0, 1];
    entry.extend([0; 16]);
    entry.extend(((s.w << 16) | s.h).to_be_bytes());
    entry.extend(words(&[0x48_0000, 0x48_0000, 0]));
    entry.extend([0, 1]);
    entry.extend([0; 32]);
    entry.extend([0, 24, 0xff, 0xff]);
    let colour = [b'n', b'c', b'l', b'x', 0, 1, 0, 13, 0, 1, 0];
    let avc1 = named(b"avc1", &[&entry, &named(b"avcC", &[&avcc]), &named(b"colr", &[&colour])]);
    let mut from = 0;
    let sizes: Vec<u32> = ends.iter().map(|e| (e.0 - std::mem::replace(&mut from, e.0)) as u32).collect();
    let whole: Vec<u32> = ends.iter().enumerate().filter(|(_, e)| e.1).map(|(i, _)| i as u32 + 1).collect();
    let whole = named(b"stss", &[&words(&[0, whole.len() as u32]), &words(&whole)]);
    let seen = Track::new(sizes, s.fps as u64, 1);
    let heard = sound.map(|x| (x, Track::new(x.packets.iter().map(|p| p.len() as u32).collect(), RATE as u64, x.each as u64)));
    let ftyp = named(b"ftyp", &[b"isom\0\0\x02\0isomiso2avc1mp41"]);
    let moov = |a: &[u32], b: &[u32]| {
        let video = track(1, (b"vide", &named(b"vmhd", &[&words(&[1, 0, 0])])), millis, (s.fps * TICKS, n * TICKS), &[], (s.w, s.h), &seen.table(&avc1, TICKS, &whole, a));
        let audio = heard.as_ref().map_or(vec![], |(x, t)| {
            // What was packed before the first moment is not heard.
            let edit = named(b"edts", &[&named(b"elst", &[&words(&[0, 1, millis, x.late, 0x10000])])]);
            track(2, (b"soun", &named(b"smhd", &[&words(&[0, 0])])), millis, (RATE, x.packets.len() as u32 * x.each), &edit, (0, 0), &t.table(&mp4a(x), x.each, &[], b))
        });
        let mvhd = named(b"mvhd", &[&words(&[0, 0, 0, 1000, millis, 0x10000]), &[1, 0], &[0; 10], &words(&FLAT), &[0; 24], &words(&[if sound.is_some() { 3 } else { 2 }])]);
        named(b"moov", &[&mvhd, &video, &audio])
    };
    let (a, b) = (seen.bytes(), heard.as_ref().map_or(vec![], |h| h.1.bytes()));
    // Its length does not depend on where the seconds are.
    let mut at = (ftyp.len() + moov(&a, &b).len() + 8) as u32;
    let mut out = ftyp;
    let mut places = (vec![], vec![]);
    let mut data: Vec<u8> = Vec::with_capacity(pictures.len());
    let mut pictures = pictures;
    let mut packets = sound.map(|s| s.packets.iter()).into_iter().flatten();
    for i in 0..a.len().max(b.len()) {
        if let Some(n) = a.get(i) {
            let (now, rest) = pictures.split_at(*n as usize);
            places.0.push(at);
            data.extend(now);
            (at, pictures) = (at + n, rest)
        }
        if let (Some(n), Some((_, t))) = (b.get(i), &heard) {
            places.1.push(at);
            packets.by_ref().take(t.chunks[i] as usize).for_each(|p| data.extend(p));
            at += n
        }
    }
    out.extend(moov(&places.0, &places.1));
    out.extend((data.len() as u32 + 8).to_be_bytes());
    out.extend(b"mdat");
    out.extend(data);
    out
}
/// What is said of AAC: ISO 14496-14.
fn mp4a(s: &Sound) -> Vec<u8> {
    let part = |tag: u8, inside: &[u8]| [&[tag, inside.len() as u8], inside].concat();
    let most = s.packets.iter().map(Vec::len).max().unwrap_or(0) as u32;
    let bits = |bytes: u64, packets: u64| (bytes * 8 * u64::from(RATE) / (packets.max(1) * u64::from(s.each))) as u32;
    let mean = bits(s.packets.iter().map(|p| p.len() as u64).sum(), s.packets.len() as u64);
    let mut how = vec![0x40, 0x15];
    how.extend(&most.to_be_bytes()[1..]);
    how.extend(words(&[bits(most as u64, 1), mean]));
    how.extend(part(5, &s.about));
    let all = part(3, &[&[0, 0, 0][..], &part(4, &how), &part(6, &[2])].concat());
    let mut entry = vec![0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 2, 0, 16, 0, 0, 0, 0];
    entry.extend((RATE << 16).to_be_bytes());
    named(b"mp4a", &[&entry, &named(b"esds", &[&[0; 4], &all])])
}

/// An element of WebM: its name, its length, what it holds.
fn part(name: u32, inside: &[u8]) -> Vec<u8> {
    let mut out: Vec<u8> = name.to_be_bytes().into_iter().skip_while(|b| *b == 0).collect();
    out.extend((inside.len() as u64 | 1 << 56).to_be_bytes());
    out.extend(inside);
    out
}
fn number(name: u32, v: u64) -> Vec<u8> {
    let b = v.to_be_bytes();
    part(name, &b[b.iter().position(|b| *b != 0).unwrap_or(7)..])
}

pub fn webm(s: &Said, pictures: &[u8], ends: &Ends, sound: Option<&Sound>) -> Vec<u8> {
    let at = |n: usize| (n as u64 * 1000 + s.fps as u64 / 2) / s.fps as u64;
    let head = part(0x1A45_DFA3, &[number(0x4286, 1), number(0x42F7, 1), number(0x42F2, 4), number(0x42F3, 8), part(0x4282, b"webm"), number(0x4287, 2), number(0x4285, 2)].concat());
    let long = (ends.len() as f64 * 1000.0 / s.fps as f64).to_be_bytes();
    let info = part(0x1549_A966, &[number(0x2A_D7B1, 1_000_000), part(0x4489, &long), part(0x4D80, b"Kalka"), part(0x5741, b"Kalka")].concat());
    // BT.601 numbers for the colours of a screen.
    let colour = part(0x55B0, &[number(0x55B1, 6), number(0x55B9, 1), number(0x55BA, 13), number(0x55BB, 1)].concat());
    let video = part(0xE0, &[number(0xB0, s.w as u64), number(0xBA, s.h as u64), colour].concat());
    let track = part(0xAE, &[number(0xD7, 1), number(0x73C5, 1), number(0x9C, 0), number(0x83, 1), part(0x86, b"V_VP8"), number(0x23_E383, 1_000_000_000 / s.fps as u64), video].concat());
    let nanos = |n: u32| n as u64 * 1_000_000_000 / RATE as u64;
    let audio = sound.map_or(vec![], |x| {
        let how = part(0xE1, &[part(0xB5, &(RATE as f64).to_be_bytes()), number(0x9F, 2)].concat());
        part(0xAE, &[number(0xD7, 2), number(0x73C5, 2), number(0x9C, 0), number(0x83, 2), part(0x86, b"A_OPUS"), part(0x63A2, &x.about), number(0x56AA, nanos(x.late)), number(0x56BB, 80_000_000), how].concat())
    });
    let tracks = part(0x1654_AE6B, &[track, audio].concat());
    // The packets of before the next picture go with those of this one.
    let mut packets = sound.map(|x| x.packets.iter().enumerate().map(|(i, p)| (nanos(i as u32 * x.each) / 1_000_000, p))).into_iter().flatten().peekable();
    // A cluster from each picture that needs no other: players go there.
    let (mut clusters, mut starts) = (vec![], vec![]);
    let (mut from, mut open): (usize, Vec<u8>) = (0, vec![]);
    let mut first = 0;
    for (n, (end, whole)) in ends.iter().enumerate() {
        if *whole && n > 0 {
            clusters.push(part(0x1F43_B675, &std::mem::take(&mut open)))
        }
        if *whole {
            first = at(n);
            starts.push(first);
            open = number(0xE7, first)
        }
        let mut block = vec![0x81];
        block.extend(((at(n) - first) as i16).to_be_bytes());
        block.push(if *whole { 0x80 } else { 0 });
        block.extend(&pictures[from..*end]);
        open.extend(part(0xA3, &block));
        from = *end;
        let next = if n + 1 < ends.len() { at(n + 1) } else { u64::MAX };
        while let Some((ms, p)) = packets.next_if(|p| p.0 < next) {
            let mut block = vec![0x82];
            block.extend(((ms - first) as i16).to_be_bytes());
            block.push(0x80);
            block.extend(p);
            open.extend(part(0xA3, &block))
        }
    }
    clusters.push(part(0x1F43_B675, &open));
    // Where each starts, from the start of what the segment holds. A place takes eight bytes, whatever it is.
    let cues = |after: usize| {
        let mut at = after as u64;
        let all: Vec<u8> = starts
            .iter()
            .zip(&clusters)
            .flat_map(|(t, c)| {
                let place = part(0xB7, &[number(0xF7, 1), part(0xF1, &std::mem::replace(&mut at, 0).to_be_bytes())].concat());
                at = u64::from_be_bytes(place[place.len() - 8..].try_into().unwrap_or_default()) + c.len() as u64;
                part(0xBB, &[number(0xB3, *t), place].concat())
            })
            .collect();
        part(0x1C53_BB6B, &all)
    };
    let before = info.len() + tracks.len();
    let cues = cues(before + cues(0).len());
    [head, part(0x1853_8067, &[info, tracks, cues, clusters.concat()].concat())].concat()
}
