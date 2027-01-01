// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Sound the app makes: short and known whole, or made as it is heard. A system that has no way to play it stays
//! silent.
use std::sync::mpsc::{Receiver, Sender, channel};
use std::time::Duration;

/// It plays until its end, or until this is dropped.
pub struct Sound {
    _stop: Sender<()>,
}
impl Sound {
    /// Plays `sound`: its left then its right side, each sample two bytes, `rate` times a second. It is heard
    /// from a thread of its own: opening the way out takes a moment.
    pub fn play(sound: &'static [u8], rate: u32) -> Sound {
        let (_stop, until) = channel();
        // That it is not heard changes nothing for the person.
        if !is_silent() {
            kalka_here::thread::spawn(move || _ = play(sound, rate, &until));
        }
        Sound { _stop }
    }
}

/// `KALKA_SILENT=1` tries the app without a sound, on the computer of someone who works.
fn is_silent() -> bool {
    std::env::var_os("KALKA_SILENT").is_some()
}

/// Makes the moments to come, each its left and its right. It is told how many of them a second has, and how long it
/// takes until the first is heard.
type Fill = Box<dyn FnMut(&mut [[f32; 2]], u32, Duration) + Send>;

/// A sound that is made as it is heard, until this is dropped.
pub struct Player {
    _stop: Sender<()>,
}
impl Player {
    /// `fill` runs on a thread of its own, which nothing may hold: what it does not have, it leaves silent.
    pub fn start(mut fill: impl FnMut(&mut [[f32; 2]], u32, Duration) + Send + 'static) -> Player {
        // What plays goes by what the sound says of the time: it is made, and not heard.
        let silent = is_silent();
        let fill = move |out: &mut [[f32; 2]], own: u32, in_: Duration| {
            fill(out, own, in_);
            if silent {
                out.fill([0.0; 2])
            }
        };
        let (_stop, until) = channel();
        kalka_here::thread::spawn(move || _ = make(Box::new(fill), &until));
        Player { _stop }
    }
}

/// Both sides at a moment, between two samples when the device counts otherwise than the sound.
fn at(sound: &[u8], moment: f64) -> Option<[f32; 2]> {
    let one = |i: usize| {
        let b = sound.get(i * 4..i * 4 + 4)?;
        Some([i16::from_le_bytes([b[0], b[1]]) as f32 / 32768.0, i16::from_le_bytes([b[2], b[3]]) as f32 / 32768.0])
    };
    let i = moment as usize;
    let (a, part) = (one(i)?, (moment - i as f64) as f32);
    let b = one(i + 1).unwrap_or([0.0; 2]);
    Some([a[0] + (b[0] - a[0]) * part, a[1] + (b[1] - a[1]) * part])
}
fn play(sound: &'static [u8], rate: u32, until: &Receiver<()>) -> Option<()> {
    let mut n = 0u64;
    let (tell, over) = channel();
    let (_stop, inner) = channel();
    let fill = move |out: &mut [[f32; 2]], own: u32, _: Duration| {
        for v in out {
            let now = at(sound, n as f64 * rate as f64 / own as f64);
            *v = now.unwrap_or_default();
            n += 1;
            if now.is_none() {
                let _ = tell.send(());
            }
        }
    };
    kalka_here::thread::spawn(move || _ = make(Box::new(fill), &inner));
    // Until its end, with what the device still holds, or until the other side goes.
    while matches!(until.try_recv(), Err(std::sync::mpsc::TryRecvError::Empty)) {
        if !matches!(over.recv_timeout(Duration::from_millis(50)), Err(std::sync::mpsc::RecvTimeoutError::Timeout)) {
            let _ = until.recv_timeout(Duration::from_millis(300));
            break;
        }
    }
    Some(())
}

#[cfg(any(target_os = "macos", windows))]
fn make(fill: Fill, until: &Receiver<()>) -> Option<()> {
    use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
    use cpal::{FromSample, SampleFormat, SizedSample};

    fn stream<T: SizedSample + FromSample<f32>>(d: &cpal::Device, c: cpal::StreamConfig, mut fill: Fill) -> Option<cpal::Stream> {
        let (channels, rate) = ((c.channels as usize).max(1), c.sample_rate);
        let mut some = vec![];
        let to = move |out: &mut [T], info: &cpal::OutputCallbackInfo| {
            some.clear();
            some.resize(out.len() / channels, [0.0; 2]);
            let t = info.timestamp();
            fill(&mut some, rate, t.playback.duration_since(t.callback));
            for (frame, [l, r]) in out.chunks_mut(channels).zip(&some) {
                for (i, s) in frame.iter_mut().enumerate() {
                    let v = match (channels, i) {
                        (1, _) => (l + r) / 2.0,
                        (_, 0) => *l,
                        (_, 1) => *r,
                        _ => 0.0,
                    };
                    *s = <T as FromSample<f32>>::from_sample_(v)
                }
            }
        };
        d.build_output_stream(c, to, |_| {}, None).ok()
    }
    let d = cpal::default_host().default_output_device()?;
    let c = d.default_output_config().ok()?;
    let s = match c.sample_format() {
        SampleFormat::F32 => stream::<f32>(&d, c.into(), fill),
        SampleFormat::I16 => stream::<i16>(&d, c.into(), fill),
        SampleFormat::I32 => stream::<i32>(&d, c.into(), fill),
        _ => None,
    }?;
    s.play().ok()?;
    let _ = until.recv();
    Some(())
}

/// On Linux a program of the sound server plays it, as one reads the microphone.
#[cfg(not(any(target_os = "macos", windows)))]
fn make(mut fill: Fill, until: &Receiver<()>) -> Option<()> {
    use std::os::fd::AsRawFd;
    use std::process::{Command, Stdio};
    let players: [(&str, &[&str]); 2] = [("pacat", &["--raw", "--rate=48000", "--channels=2", "--format=s16le", "--latency-msec=60"]), ("aplay", &["-q", "-t", "raw", "-f", "S16_LE", "-r", "48000", "-c", "2", "-B", "60000"])];
    let (program, args) = players.iter().find_map(|p| Some((crate::programs::find(p.0)?, p.1)))?;
    let mut run = Command::new(program).args(args).stdin(Stdio::piped()).stdout(Stdio::null()).stderr(Stdio::null()).spawn().ok()?;
    let to = run.stdin.take()?;
    // A pipe holds a third of a second by itself: what is heard would be as late.
    // SAFETY: the pipe is open, and this only asks for its size.
    unsafe { libc::fcntl(to.as_raw_fd(), libc::F_SETPIPE_SZ, 8192) };
    write(to, &mut fill, until);
    let _ = run.kill();
    let _ = run.wait();
    Some(())
}
/// A fiftieth of a second at a time, which it takes as it plays.
#[cfg(not(any(target_os = "macos", windows)))]
fn write(mut to: impl std::io::Write, fill: &mut Fill, until: &Receiver<()>) {
    /// What the program and the pipe hold.
    const LATE: Duration = Duration::from_millis(100);
    let mut some = [[0.0; 2]; 960];
    while matches!(until.try_recv(), Err(std::sync::mpsc::TryRecvError::Empty)) {
        some.fill([0.0; 2]);
        fill(&mut some, 48_000, LATE);
        let bytes: Vec<u8> = some.iter().flatten().flat_map(|v| ((v.clamp(-1.0, 1.0) * 32767.0) as i16).to_le_bytes()).collect();
        if to.write_all(&bytes).is_err() {
            return;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_moment_between_two_samples_is_between_them() {
        let sound: Vec<u8> = [0i16, 16384, 16384, -16384].iter().flat_map(|s| s.to_le_bytes()).collect();
        assert_eq!(at(&sound, 0.0), Some([0.0, 0.5]));
        assert_eq!(at(&sound, 0.5), Some([0.25, 0.0]));
        assert_eq!(at(&sound, 1.5), Some([0.25, -0.25]), "it goes to silence");
        assert_eq!(at(&sound, 2.0), None);
        assert_eq!(at(&[], 0.0), None);
    }
    #[test]
    fn a_player_stops_when_it_is_let_go() {
        // With or without a sound card, neither waits for the other.
        let (tell, told) = channel();
        let p = Player::start(move |out, rate, _| {
            out.fill([0.0; 2]);
            let _ = tell.send(rate);
        });
        drop(p);
        while told.recv_timeout(Duration::from_secs(5)).is_ok() {}
        assert_eq!(told.recv(), Err(std::sync::mpsc::RecvError), "its thread is over")
    }

    #[cfg(not(any(target_os = "macos", windows)))]
    #[test]
    fn what_is_made_is_written_until_it_is_let_go() {
        struct To(Vec<u8>, Option<Sender<()>>);
        impl std::io::Write for &mut To {
            fn write(&mut self, b: &[u8]) -> std::io::Result<usize> {
                self.0.extend(b);
                if self.0.len() > 960 * 4 {
                    self.1 = None
                }
                Ok(b.len())
            }
            fn flush(&mut self) -> std::io::Result<()> {
                Ok(())
            }
        }
        let (stop, until) = channel();
        let mut to = To(vec![], Some(stop));
        let mut n = 0.0;
        let mut fill: Fill = Box::new(move |out, _, _| {
            n += 0.25;
            out.fill([n, -2.0])
        });
        write(&mut to, &mut fill, &until);
        assert_eq!(to.0.len(), 2 * 960 * 4);
        let first = |i: usize| i16::from_le_bytes([to.0[i], to.0[i + 1]]);
        assert_eq!([first(0), first(2), first(960 * 4)], [8191, -32767, 16383])
    }
}
