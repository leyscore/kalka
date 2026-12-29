// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! A clip open in the system's web view. Not tried without a screen or without `kalka-page`.
use kalka_clip::{News, Play, Projector, first, kind_of};
use std::path::PathBuf;
use std::sync::mpsc::{Receiver, channel};
use std::time::Duration;

/// Three seconds, 160 by 90: a second red, one green, one blue, with a tone.
const CLIP: &[u8] = include_bytes!("three.webm");

fn program() -> Option<PathBuf> {
    let p = std::env::current_exe().ok()?.ancestors().map(|p| p.join("kalka-page")).find(|p| p.is_file());
    if p.is_none() || cfg!(target_os = "linux") && std::env::var_os("DISPLAY").is_none() {
        eprintln!("not tried: no kalka-page (cargo build -p kalka-live) or no screen (xvfb-run)");
        return None;
    }
    p
}
fn next(r: &Receiver<News>) -> News {
    r.recv_timeout(Duration::from_secs(30)).expect("the page answers")
}
/// Which of red, green and blue a picture is.
fn colour(f: &kalka_clip::Frame) -> usize {
    let mid = ((f.height / 2 * f.width + f.width / 2) * 4) as usize;
    (0..3).max_by_key(|i| f.pixels[mid + i]).unwrap()
}

#[test]
fn a_clip_is_looked_through_and_played() {
    let Some(p) = program() else { return };
    let (tell, news) = channel();
    let mut c = Projector::open(Some(p.clone()), || Some(CLIP.to_vec()), move |n| drop(tell.send(n)));
    let a = c.look(1.5, 80);
    let News::Ready { seconds, width, height } = next(&news) else { panic!() };
    assert!((seconds - 3.0).abs() < 0.2 && (width, height) == (160, 90), "{seconds} {width} {height}");
    let News::Frame(f) = next(&news) else { panic!() };
    assert_eq!((f.ask, f.width, f.height, colour(&f)), (a, 80, 45, 1));
    // The end of a part, once, and pictures that go forward until then.
    let b = c.play(Play { at: 2.2, from: 2.0, to: Some(2.7), again: false, muted: true, side: 160 });
    let (mut at, mut many) = (0.0, 0);
    loop {
        match next(&news) {
            News::Frame(f) if f.ask == b => {
                assert!(f.at >= at && f.at >= 2.1 && f.at < 3.0 && colour(&f) == 2, "{} after {at}", f.at);
                (at, many) = (f.at, many + 1)
            }
            News::End(ask) => break assert_eq!(ask, b),
            n => panic!("{n:?}"),
        }
    }
    assert!(many > 2, "{many} pictures");
    let (long, f) = first(Some(p), CLIP.to_vec()).unwrap();
    assert!((long - 3.0).abs() < 0.2 && (f.width, colour(&f)) == (160, 0))
}

#[test]
fn what_is_no_clip_is_said() {
    assert_eq!((kind_of(CLIP), kind_of(b"\0\0\0\x20ftypavif"), kind_of(b"\0\0\0\x20ftypqt  "), kind_of(b"hey")), (Some(("video/webm", "webm")), None, Some(("video/quicktime", "mov")), None));
    assert!(first(Some("nowhere".into()), CLIP.to_vec()).is_none() && first(None, CLIP.to_vec()).is_none());
    // It says it is one and is not.
    if let Some(p) = program() {
        assert!(first(Some(p), [&CLIP[..64], &[7; 4000]].concat()).is_none())
    }
}
