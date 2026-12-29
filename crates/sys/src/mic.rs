// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The microphone, for words said and not typed: nothing is written on the disk.
use std::sync::mpsc::{Receiver, Sender, channel};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

/// Enough for speech, and small to send.
const RATE: u32 = 16_000;
/// It stops by itself after ten minutes.
const MOST: usize = RATE as usize * 600;

type Wake = Arc<dyn Fn() + Send + Sync>;

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Trouble {
    /// There is no microphone, or nothing that reads it.
    NoMic,
    /// The system does not let the app hear.
    Refused,
}

/// It listens until it is dropped or ended.
pub struct Mic {
    heard: Arc<Mutex<Heard>>,
    _stop: Sender<()>,
}

/// What was heard, as one voice.
#[derive(Default)]
struct Heard {
    sound: Vec<i16>,
    rate: u32,
    /// How loud it is now, from 0 to 1.
    level: f32,
    trouble: Option<Trouble>,
    /// The sound of the device that does not make one of ours yet: its sum, how much, and how far it is.
    sum: f32,
    count: u32,
    at: u32,
}

impl Heard {
    /// Sound as the device gives it: its channels one after the other, `rate` times a second.
    fn take(&mut self, new: impl Iterator<Item = f32>, channels: usize, rate: u32) {
        self.rate = rate.min(RATE);
        let (mut one, mut n, mut loud, mut all) = (0.0, 0, 0.0f32, 0);
        for s in new {
            (one, n) = (one + s, n + 1);
            if n < channels.max(1) {
                continue;
            }
            let s = one / n as f32;
            (one, n, loud, all) = (0.0, 0, loud + s * s, all + 1);
            // Several of the device make one of ours: their mean, which also keeps high sounds from coming back low.
            (self.sum, self.count, self.at) = (self.sum + s, self.count + 1, self.at + self.rate);
            if self.at >= rate {
                self.at -= rate;
                if self.sound.len() < MOST {
                    self.sound.push((self.sum / self.count as f32 * 32767.0).clamp(-32768.0, 32767.0) as i16)
                }
                (self.sum, self.count) = (0.0, 0)
            }
        }
        if all > 0 {
            // A voice is far quieter than the most there can be.
            self.level = ((loud / all as f32).sqrt() * 6.0).min(1.0)
        }
    }
}
fn open(h: &Mutex<Heard>) -> MutexGuard<'_, Heard> {
    h.lock().unwrap_or_else(PoisonError::into_inner)
}

impl Mic {
    /// Begins to listen, on a thread of its own: the system may ask the person first. `wake` is called as
    /// sound comes.
    pub fn listen(wake: Wake) -> Mic {
        let (_stop, until) = channel();
        let heard = Arc::new(Mutex::new(Heard::default()));
        let mine = heard.clone();
        kalka_here::thread::spawn(move || {
            if let Err(t) = listen(&mine, &wake, &until) {
                open(&mine).trouble = Some(t)
            }
            wake()
        });
        Mic { heard, _stop }
    }
    /// One that heard this already, for tests.
    pub fn of(sound: &[f32], rate: u32) -> Mic {
        let mut h = Heard::default();
        h.take(sound.iter().copied(), 1, rate);
        Mic { heard: Arc::new(Mutex::new(h)), _stop: channel().0 }
    }
    pub fn trouble(&self) -> Option<Trouble> {
        open(&self.heard).trouble
    }
    /// Sound comes.
    pub fn is_on(&self) -> bool {
        !open(&self.heard).sound.is_empty()
    }
    pub fn level(&self) -> f32 {
        open(&self.heard).level
    }
    pub fn is_full(&self) -> bool {
        open(&self.heard).sound.len() >= MOST
    }
    /// How much was heard, in samples: a place to cut at.
    pub fn far(&self) -> usize {
        open(&self.heard).sound.len()
    }
    /// What was heard since this place, and how many samples it has in a second.
    pub fn since(&self, from: usize) -> (Vec<i16>, u32) {
        let h = open(&self.heard);
        (h.sound.get(from..).unwrap_or_default().to_vec(), h.rate)
    }
    /// How long that is, in seconds.
    pub fn seconds(&self, samples: usize) -> f32 {
        samples as f32 / open(&self.heard).rate.max(1) as f32
    }
    /// It hears this too, for tests.
    pub fn hear(&self, sound: &[f32], rate: u32) {
        open(&self.heard).take(sound.iter().copied(), 1, rate)
    }
    /// Stops, and gives what was heard as a WAV file. The Mac gives silence to an app that may not listen.
    pub fn end(self) -> Result<Vec<u8>, Trouble> {
        let h = self.stop()?;
        Ok(wav(&h.sound, h.rate))
    }
    /// As `end`, in pieces that begin at these places. None for one where nobody speaks: a service would make
    /// words up for it.
    pub fn end_in(self, from: &[usize]) -> Result<Vec<Option<Vec<u8>>>, Trouble> {
        let h = self.stop()?;
        let all = h.sound.len();
        let ends = from.iter().skip(1).copied().chain([all]);
        let piece = |(a, b): (usize, usize)| {
            let of = &h.sound[a.min(all)..b.clamp(a.min(all), all)];
            speaks(of, h.rate).then(|| wav(of, h.rate))
        };
        Ok(from.iter().copied().zip(ends).map(piece).collect())
    }
    fn stop(self) -> Result<Heard, Trouble> {
        let h = std::mem::take(&mut *open(&self.heard));
        match h.trouble {
            Some(t) => Err(t),
            None if h.sound.iter().all(|s| *s == 0) => Err(Trouble::Refused),
            None => Ok(h),
        }
    }
}

/// A word takes longer than a click of the mouse, and is louder than a quiet room.
fn speaks(sound: &[i16], rate: u32) -> bool {
    let beat = (rate as usize / 20).max(1);
    let loud = |s: &&[i16]| (s.iter().map(|v| (*v as f32 / 32768.0).powi(2)).sum::<f32>() / s.len() as f32).sqrt() > 0.004;
    sound.chunks_exact(beat).filter(loud).count() >= 4
}

fn wav(sound: &[i16], rate: u32) -> Vec<u8> {
    let long = sound.len() as u32 * 2;
    let mut b = Vec::with_capacity(44 + long as usize);
    b.extend_from_slice(b"RIFF");
    b.extend_from_slice(&(36 + long).to_le_bytes());
    b.extend_from_slice(b"WAVEfmt \x10\0\0\0\x01\0\x01\0");
    b.extend_from_slice(&rate.to_le_bytes());
    b.extend_from_slice(&(rate * 2).to_le_bytes());
    b.extend_from_slice(b"\x02\0\x10\0data");
    b.extend_from_slice(&long.to_le_bytes());
    b.extend(sound.iter().flat_map(|s| s.to_le_bytes()));
    b
}

#[cfg(any(target_os = "macos", windows))]
fn listen(heard: &Arc<Mutex<Heard>>, wake: &Wake, until: &Receiver<()>) -> Result<(), Trouble> {
    use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
    use cpal::{ErrorKind, FromSample, SampleFormat, SizedSample};

    fn stream<T: SizedSample>(d: &cpal::Device, c: cpal::StreamConfig, heard: &Arc<Mutex<Heard>>, wake: &Wake) -> Result<cpal::Stream, cpal::Error>
    where
        f32: FromSample<T>,
    {
        let (channels, rate) = (c.channels as usize, c.sample_rate);
        let (mine, wake) = (heard.clone(), wake.clone());
        let (theirs, wake_too) = (heard.clone(), wake.clone());
        let failed = move |e: cpal::Error| {
            // A few sounds lost, or another microphone: it goes on.
            if !matches!(e.kind(), ErrorKind::Xrun | ErrorKind::DeviceChanged | ErrorKind::RealtimeDenied) {
                open(&theirs).trouble = Some(why(&e));
                wake_too()
            }
        };
        d.build_input_stream(
            c,
            move |data: &[T], _: &_| {
                open(&mine).take(data.iter().map(|s| <f32 as FromSample<T>>::from_sample_(*s)), channels, rate);
                wake()
            },
            failed,
            None,
        )
    }
    fn why(e: &cpal::Error) -> Trouble {
        if e.kind() == ErrorKind::PermissionDenied { Trouble::Refused } else { Trouble::NoMic }
    }
    let d = cpal::default_host().default_input_device().ok_or(Trouble::NoMic)?;
    let c = d.default_input_config().map_err(|e| why(&e))?;
    let s = match c.sample_format() {
        SampleFormat::F32 => stream::<f32>(&d, c.into(), heard, wake),
        SampleFormat::I16 => stream::<i16>(&d, c.into(), heard, wake),
        SampleFormat::I32 => stream::<i32>(&d, c.into(), heard, wake),
        SampleFormat::U8 => stream::<u8>(&d, c.into(), heard, wake),
        _ => return Err(Trouble::NoMic),
    }
    .map_err(|e| why(&e))?;
    s.play().map_err(|e| why(&e))?;
    // Nothing is ever sent: it ends when the other side goes.
    let _ = until.recv();
    Ok(())
}

/// On Linux a program of the sound server reads it: the app then needs none of its libraries.
#[cfg(not(any(target_os = "macos", windows)))]
fn listen(heard: &Arc<Mutex<Heard>>, wake: &Wake, until: &Receiver<()>) -> Result<(), Trouble> {
    use std::io::Read;
    use std::process::{Command, Stdio};
    const READERS: [(&str, &[&str]); 2] = [("parec", &["--raw", "--rate=16000", "--channels=1", "--format=s16le", "--latency-msec=60"]), ("arecord", &["-q", "-t", "raw", "-f", "S16_LE", "-r", "16000", "-c", "1"])];
    let (program, args) = READERS.iter().find_map(|r| Some((crate::programs::find(r.0)?, r.1))).ok_or(Trouble::NoMic)?;
    let mut run = Command::new(program).args(args).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::null()).spawn().map_err(|_| Trouble::NoMic)?;
    let mut from = run.stdout.take().ok_or(Trouble::NoMic)?;
    let (mut b, mut kept, mut any) = ([0u8; 3200], 0, false);
    while matches!(until.try_recv(), Err(std::sync::mpsc::TryRecvError::Empty)) {
        match from.read(&mut b[kept..]) {
            Ok(n) if n > 0 => {
                let all = kept + n;
                open(heard).take(b[..all / 2 * 2].chunks_exact(2).map(|s| i16::from_le_bytes([s[0], s[1]]) as f32 / 32768.0), 1, RATE);
                // Half of one waits for the rest.
                kept = all % 2;
                b[0] = b[all - 1];
                any = true;
                wake()
            }
            _ => break,
        }
    }
    let _ = run.kill();
    let _ = run.wait();
    if any { Ok(()) } else { Err(Trouble::NoMic) }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sound_becomes_one_voice_of_our_rate() {
        // A second of 440 Hz in two channels, one of them silent.
        let of = |rate: u32| (0..rate).flat_map(move |i| [(i as f32 * 440.0 * std::f32::consts::TAU / rate as f32).sin() * 0.5, 0.0]);
        for rate in [48_000, 44_100, 16_000] {
            let mut h = Heard::default();
            let all: Vec<f32> = of(rate).collect();
            // It comes in pieces.
            all.chunks(1000).for_each(|c| h.take(c.iter().copied(), 2, rate));
            assert!((h.sound.len() as i32 - 16_000).abs() <= 1, "{rate}: {}", h.sound.len());
            let turns = h.sound.windows(2).filter(|w| w[0] < 0 && w[1] >= 0).count();
            assert!((438..=441).contains(&turns), "{rate}: {turns}");
            let most = h.sound.iter().max().unwrap();
            assert!((7400..=8200).contains(most), "{rate}: {most}");
            assert!(h.level > 0.5);
        }
        let mut h = Heard::default();
        h.take([0.5; 80].into_iter(), 1, 8_000);
        assert_eq!((h.rate, h.sound.len()), (8_000, 80))
    }

    #[test]
    fn what_was_heard_is_a_file() {
        let b = Mic::of(&[0.5, -0.5], 16_000).end().unwrap();
        assert_eq!((b.len(), &b[..4], &b[8..16], &b[40..44]), (48, &b"RIFF"[..], &b"WAVEfmt "[..], &4u32.to_le_bytes()[..]));
        assert_eq!(Mic::of(&[0.0; 90], 16_000).end(), Err(Trouble::Refused));
    }

    #[test]
    fn it_is_cut_where_it_is_asked() {
        let voice = |n: usize| (0..n).map(|i| (i as f32 * 0.1).sin() * 0.3).collect::<Vec<f32>>();
        let m = Mic::of(&voice(16_000), 16_000);
        let mut cuts = vec![0, m.far()];
        m.hear(&[0.0; 8000], 16_000);
        cuts.push(m.far());
        // A click, no word.
        m.hear(&voice(800), 16_000);
        m.hear(&[0.0; 4000], 16_000);
        cuts.push(m.far());
        m.hear(&voice(8000), 16_000);
        assert_eq!(m.seconds(m.far()), 2.3);
        cuts.push(m.far() + 9);
        let got: Vec<Option<usize>> = m.end_in(&cuts).unwrap().into_iter().map(|p| p.map(|b| b.len())).collect();
        assert_eq!(got, [Some(32_044), None, None, Some(16_044), None])
    }
}
