// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Reads the files of sound: MP3, AAC and Apple Lossless (M4A), WAV, AIFF, FLAC, Ogg Vorbis and Opus.
use crate::{LONGEST, Pcm, RATE};
use std::io::Cursor;
use symphonia::core::codecs::audio::AudioDecoderOptions;
use symphonia::core::errors::Error;
use symphonia::core::formats::probe::Hint;
use symphonia::core::formats::{FormatOptions, TrackType};
use symphonia::core::io::MediaSourceStream;
use symphonia::core::meta::MetadataOptions;

/// The file has no sound that is known here.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub struct Failed;

/// The file is a stranger's: whatever is in it, the worst is that it is refused.
pub fn read(bytes: Vec<u8>) -> Result<Pcm, Failed> {
    let is_opus = bytes.starts_with(b"OggS") && bytes.get(28..36) == Some(b"OpusHead");
    // A reader that gives up on a broken file is no reason for the app to.
    let read = std::panic::catch_unwind(move || if is_opus { opus(&bytes) } else { others(bytes) });
    read.ok().flatten().filter(|p| !p.all.is_empty()).ok_or(Failed)
}

/// Takes moments at their own pace, and keeps them at ours.
struct Taken {
    rate: u32,
    sides: usize,
    all: Vec<[f32; 2]>,
}
impl Taken {
    fn is_full(&self) -> bool {
        self.all.len() >= self.rate as usize * LONGEST as usize
    }
    fn add(&mut self, x: &[f32]) {
        self.all.extend(x.chunks_exact(self.sides).map(|m| match m {
            [one] => [*one; 2],
            [l, r] => [*l, *r],
            // The middle one is on both sides. Of the others, nothing is kept.
            [l, r, middle, ..] => [l + 0.7 * middle, r + 0.7 * middle],
            [] => [0.0; 2],
        }))
    }
    fn end(self) -> Pcm {
        let whole = |v: [f32; 2]| v.map(|v| if v.is_finite() { (v * 32768.0).round().clamp(-32768.0, 32767.0) as i16 } else { 0 });
        if self.rate == RATE {
            return Pcm { all: self.all.into_iter().map(whole).collect() };
        }
        Pcm { all: Between::new(self.rate).turn(&self.all).into_iter().map(whole).collect() }
    }
}

/// Sixteen moments on each side say what is between two.
const REACH: usize = 16;
const PARTS: usize = 256;
struct Between {
    step: f64,
    weights: Vec<[f32; 2 * REACH]>,
}
impl Between {
    fn new(rate: u32) -> Between {
        use std::f64::consts::PI;
        let step = f64::from(rate) / f64::from(RATE);
        // What is too high for the new pace is left out, or it would come back as another tone.
        let cut = 0.95 * (1.0 / step).min(1.0);
        let weights = (0..PARTS)
            .map(|p| {
                let mut w: [f64; 2 * REACH] = std::array::from_fn(|i| {
                    let x = i as f64 - (REACH - 1) as f64 - p as f64 / PARTS as f64;
                    let sinc = if x.abs() < 1e-9 { cut } else { (PI * x * cut).sin() / (PI * x) };
                    let t = x / REACH as f64;
                    sinc * (0.42 + 0.5 * (PI * t).cos() + 0.08 * (2.0 * PI * t).cos()).max(0.0)
                });
                let sum: f64 = w.iter().sum();
                w.iter_mut().for_each(|v| *v /= sum);
                w.map(|v| v as f32)
            })
            .collect();
        Between { step, weights }
    }
    fn turn(&self, x: &[[f32; 2]]) -> Vec<[f32; 2]> {
        let n = (x.len() as f64 / self.step) as usize;
        (0..n)
            .map(|i| {
                let at = i as f64 * self.step + 0.5 / PARTS as f64;
                let first = at as usize;
                let w = &self.weights[(at.fract() * PARTS as f64) as usize % PARTS];
                let mut out = [0.0; 2];
                for (k, w) in w.iter().enumerate() {
                    if let Some(v) = (first + k + 1).checked_sub(REACH).and_then(|i| x.get(i)) {
                        out[0] += v[0] * w;
                        out[1] += v[1] * w
                    }
                }
                out
            })
            .collect()
    }
}

fn others(bytes: Vec<u8>) -> Option<Pcm> {
    let from = MediaSourceStream::new(Box::new(Cursor::new(bytes)), Default::default());
    let mut file = symphonia::default::get_probe().probe(&Hint::new(), from, FormatOptions::default(), MetadataOptions::default()).ok()?;
    let track = file.default_track(TrackType::Audio)?;
    let id = track.id;
    let mut reader = symphonia::default::get_codecs().make_audio_decoder(track.codec_params.as_ref()?.audio()?, &AudioDecoderOptions::default()).ok()?;
    let mut out: Option<Taken> = None;
    let mut some = vec![];
    // A file cut short is heard as far as it goes.
    while let Ok(Some(p)) = file.next_packet() {
        if p.track_id != id {
            continue;
        }
        match reader.decode(&p) {
            Ok(b) => {
                let (rate, sides) = (b.spec().rate(), b.spec().channels().count());
                if !(4000..=384_000).contains(&rate) || !(1..=32).contains(&sides) {
                    return None;
                }
                let out = out.get_or_insert_with(|| Taken { rate, sides, all: vec![] });
                // One that changes on its way is not known here.
                if (out.rate, out.sides) != (rate, sides) || out.is_full() {
                    break;
                }
                some.resize(b.samples_interleaved(), 0.0f32);
                b.copy_to_slice_interleaved(&mut some);
                out.add(&some)
            }
            Err(Error::DecodeError(_)) => {}
            Err(_) => break,
        }
    }
    out.map(Taken::end)
}
fn opus(bytes: &[u8]) -> Option<Pcm> {
    use opus_pure::{MAX_PACKET_SAMPLES, OggOpusReader, Trim};
    let mut file = OggOpusReader::new(bytes).ok()?;
    let sides = file.head().channel_count as usize;
    if !(1..=2).contains(&sides) {
        return None;
    }
    let mut reader = file.head().decoder(RATE as i32).ok()?;
    let mut trim = Trim::new(file.head(), RATE as i32, sides).ok()?;
    let mut out = Taken { rate: RATE, sides, all: vec![] };
    let mut some = vec![0.0f32; MAX_PACKET_SAMPLES * sides];
    while let Ok(Some(p)) = file.read_packet() {
        if out.is_full() {
            break;
        }
        let Ok(n) = reader.decode(&p.data, MAX_PACKET_SAMPLES, &mut some) else { continue };
        out.add(trim.keep(&p, &some[..n * sides]))
    }
    Some(out.end())
}
