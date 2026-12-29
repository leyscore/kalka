// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Films read back by another program, when this computer has ffmpeg: each picture must be the one that was given.
use kalka_video::{Film, Kind, Quality};
use std::process::Command;

/// A slope of colours, stripes as sharp as letters, a square that crosses, one that grows, and a noise that jumps.
fn picture(w: usize, h: usize, n: usize) -> Vec<u8> {
    let mut out = vec![255; w * h * 4];
    for y in 0..h {
        for x in 0..w {
            let mut c = [(x * 200 / w) as u8 + 20, (y * 200 / h) as u8 + 20, 120];
            if y > h / 2 && y < h / 2 + 20 && x < w / 2 {
                c = if (x / 2 + y / 3) % 2 == 0 { [10; 3] } else { [250; 3] }
            }
            let (a, b) = (n * 7 % w, n * 3 % h);
            if x >= a && x < a + 40 && y >= b && y < b + 30 {
                c = if (x - a) / 5 % 2 == 0 { [255, 60, 30] } else { [255, 255, 255] }
            }
            if x.abs_diff(w * 3 / 4) < n && y.abs_diff(h / 4) < n {
                c = [30, 90, 240]
            }
            if n % 20 > 15 && x + 40 > w && y + 40 > h {
                let v = (x * 7919 + y * 104729 + n * 31).wrapping_mul(2654435761) >> 9;
                c = [v as u8, (v >> 8) as u8, (v >> 5) as u8]
            }
            out[(y * w + x) * 4..][..3].copy_from_slice(&c)
        }
    }
    out
}

#[test]
fn films_are_read_as_they_were_given() {
    let there = Command::new("ffmpeg").arg("-version").output().is_ok();
    let dir = std::env::temp_dir().join(format!("kalka-video-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    use Quality::*;
    let mut weights = vec![];
    let all = [(Kind::Mp4, "a.mp4", [30.0, 34.0, 38.0]), (Kind::Webm, "a.webm", [30.0, 34.0, 38.0]), (Kind::Gif, "a.gif", [25.0, 30.0, 30.0])];
    for (kind, name, q, least) in all.into_iter().flat_map(|(k, n, l)| [Light, Good, Best].into_iter().zip(l).map(move |(q, l)| (k, n, q, l))) {
        let sizes = if q == Good { &[(322, 218), (64, 48), (18, 2)][..] } else { &[(322, 218)] };
        for &(w, h) in sizes {
            let count = 150;
            let mut f = Film::new(kind, w, h, 25, q).unwrap();
            let all: Vec<_> = (0..count).map(|n| picture(w as usize, h as usize, n)).collect();
            all.iter().for_each(|p| f.add(p));
            let bytes = f.end().unwrap();
            if w > 300 {
                weights.push(bytes.len())
            }
            assert!(q == Best || bytes.len() < (w * h) as usize * count / 2 + 20_000, "{name} {w} {}", bytes.len());
            if !there {
                continue;
            }
            std::fs::write(dir.join(name), &bytes).unwrap();
            let read = Command::new("ffmpeg")
                .args(["-v", "warning", "-xerror", "-i"])
                .arg(dir.join(name))
                .args(["-f", "rawvideo", "-pix_fmt", "rgba", "-sws_flags", "accurate_rnd+full_chroma_int", "-fps_mode", "passthrough", "-"])
                .output()
                .unwrap();
            assert!(read.stderr.is_empty(), "{name} {w}: {}", String::from_utf8_lossy(&read.stderr));
            let long = (w * h * 4) as usize;
            // A GIF says nothing of a picture that is the one before.
            if kind != Kind::Gif || w > 300 {
                assert_eq!(read.stdout.len(), long * count, "{name} {w}")
            }
            // The noise has no colour of its own once halved, and small ones are all edges.
            if w > 300 {
                for (n, (a, b)) in all.iter().zip(read.stdout.chunks(long)).enumerate().filter(|(n, _)| n % 20 < 15) {
                    let light = |p: &[u8]| 0.3 * p[0] as f64 + 0.6 * p[1] as f64 + 0.1 * p[2] as f64;
                    let off: f64 = a.chunks(4).zip(b.chunks(4)).map(|(a, b)| (light(a) - light(b)).powi(2)).sum::<f64>() / (w * h) as f64;
                    let alike = 10.0 * (255.0f64.powi(2) / off).log10();
                    assert!(alike > least, "{name} picture {n}: {alike}")
                }
            }
            println!("{name} {q:?} {w}x{h}: {} bytes", bytes.len())
        }
    }
    std::fs::remove_dir_all(dir).unwrap();
    // Each weighs more than the one before, but for a GIF, which has no more colours to give.
    assert!(weights.chunks(3).all(|w| w[0] < w[1] && w[1] <= w[2]), "{weights:?}")
}

#[test]
fn no_film_of_an_odd_size() {
    assert!(Film::new(Kind::Mp4, 321, 200, 30, Quality::Good).is_none() && Film::new(Kind::Gif, 321, 200, 20, Quality::Good).is_some());
    assert!(Film::new(Kind::Webm, 0, 0, 30, Quality::Good).is_none() && Film::new(Kind::Webm, 5000, 200, 30, Quality::Good).is_none());
    assert_eq!((Film::even(Kind::Mp4, 321), Film::even(Kind::Gif, 321)), (320, 321));
    assert!(Film::new(Kind::Mp4, 320, 200, 30, Quality::Good).unwrap().end().is_none())
}

#[test]
fn a_gif_can_play_one_time() {
    let of = |once: bool| {
        let mut f = Film::new(Kind::Gif, 20, 20, 10, Quality::Good).unwrap();
        if once {
            f.once()
        }
        (0..3).for_each(|n| f.add(&picture(20, 20, n)));
        f.end().unwrap()
    };
    let loops = |b: &[u8]| b.windows(11).any(|w| w == b"NETSCAPE2.0");
    assert!(loops(&of(false)) && !loops(&of(true)));
    assert_eq!((Film::wholes(Kind::Gif, 25, 500), Film::wholes(Kind::Mp4, 30, 120), Film::wholes(Kind::Webm, 30, 121)), (1, 1, 2))
}
