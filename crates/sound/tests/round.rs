// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What is packed is read again, and sounds as it did.
use kalka_sound::{Failed, Pcm, RATE, aac, opus, read};

/// Two tones on the left, one and some hiss on the right, then silence and a knock.
fn song(seconds: f32) -> Vec<[f32; 2]> {
    let mut hiss = 1u32;
    (0..(seconds * RATE as f32) as usize)
        .map(|i| {
            let t = i as f32 / RATE as f32;
            let tone = |f: f32| (std::f32::consts::TAU * f * t).sin();
            if t > seconds * 0.8 {
                let since = t - seconds * 0.9;
                let v = if since > 0.0 { 0.7 * tone(180.0) * (-since * 40.0).exp() } else { 0.0 };
                return [v; 2];
            }
            [0.3 * tone(440.0) + 0.2 * tone(3100.0), 0.3 * tone(660.0) + 0.05 * next(&mut hiss)]
        })
        .collect()
}
/// Any number from -1 to 1.
fn next(v: &mut u32) -> f32 {
    *v = v.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
    (*v >> 16) as f32 / 32768.0 - 1.0
}
fn wav(x: &[[f32; 2]], rate: u32) -> Vec<u8> {
    let long = x.len() as u32 * 4;
    let mut out = [b"RIFF", &(36 + long).to_le_bytes()[..], b"WAVEfmt ", &16u32.to_le_bytes(), &1u16.to_le_bytes(), &2u16.to_le_bytes(), &rate.to_le_bytes(), &(rate * 4).to_le_bytes(), &4u16.to_le_bytes(), &16u16.to_le_bytes(), b"data", &long.to_le_bytes()].concat();
    out.extend(x.iter().flatten().flat_map(|v| ((v * 32767.0).round() as i16).to_le_bytes()));
    out
}
/// How much louder the sound is than what was added to it, in decibels. `late` is how many moments late it comes.
fn clean(x: &[[f32; 2]], y: &Pcm, late: usize) -> f32 {
    let (mut own, mut added) = (0.0, 0.0);
    for (a, b) in x.iter().zip(&y.all[late..]) {
        for s in 0..2 {
            own += a[s] * a[s];
            added += (a[s] - f32::from(b[s]) / 32768.0).powi(2)
        }
    }
    10.0 * (own / added).log10()
}
/// Packets each with what says where the next one is.
fn adts(all: &[Vec<u8>]) -> Vec<u8> {
    let mut out = vec![];
    for p in all {
        let n = p.len() as u32 + 7;
        out.extend([0xff, 0xf1, 0x4c, 0x80 | (n >> 11) as u8, (n >> 3) as u8, (n << 5) as u8 | 0x1f, 0xfc]);
        out.extend(p)
    }
    out
}
fn save(name: &str, bytes: &[u8]) {
    if let Ok(to) = std::env::var("KALKA_SEE") {
        std::fs::write(format!("{to}/{name}"), bytes).unwrap()
    }
}

#[test]
fn aac_sounds_as_it_did() {
    let x = song(4.0);
    let mut to = aac::Packer::default();
    let mut all: Vec<Vec<u8>> = x.chunks(aac::PACKET).map(|c| to.add(&std::array::from_fn(|i| c.get(i).copied().unwrap_or_default()))).collect();
    all.push(to.add(&[[0.0; 2]; aac::PACKET]));
    let file = adts(&all);
    save("song.aac", &file);
    save("song.wav", &wav(&x, RATE));
    let kbps = file.len() as f32 * 8.0 / 4.0 / 1000.0;
    let y = read(file).unwrap();
    let is = clean(&x, &y, aac::PACKET);
    println!("{kbps} kbit/s, {is} dB");
    assert!(is > 16.0, "{is}");
    assert!(kbps < 320.0, "{kbps}")
}

#[test]
fn a_silence_costs_nothing_and_a_loud_mess_fits() {
    let mut to = aac::Packer::default();
    assert!(to.add(&[[0.0; 2]; aac::PACKET]).len() < 24);
    let mut v = 7u32;
    for _ in 0..6 {
        let x = std::array::from_fn(|_| [next(&mut v).signum(), next(&mut v).signum()]);
        assert!(to.add(&x).len() <= 1536)
    }
}

#[test]
fn opus_is_packed() {
    let mut to = opus::Packer::new().unwrap();
    assert_eq!((to.about().len(), &to.about()[..8]), (19, &b"OpusHead"[..]));
    let x = song(1.0);
    let all: Vec<Vec<u8>> = x.chunks_exact(opus::PACKET).map(|c| to.add(c.try_into().unwrap()).unwrap()).collect();
    assert_eq!(all.len(), 50);
    assert!(all.iter().all(|p| (1..1500).contains(&p.len())))
}

#[test]
fn a_file_at_another_pace_is_as_long_and_the_same() {
    let tone = |rate: u32| -> Vec<[f32; 2]> { (0..rate).map(|i| [0.5 * (std::f32::consts::TAU * 1000.0 * i as f32 / rate as f32).sin(); 2]).collect() };
    for rate in [22_050, 44_100, 96_000] {
        let y = read(wav(&tone(rate), rate)).unwrap();
        assert_eq!(y.long(), 1000, "{rate}");
        let is = clean(&tone(RATE)[100..47_000], &Pcm { all: y.all[100..47_000].to_vec() }, 0);
        assert!(is > 45.0, "{rate}: {is}")
    }
}

#[test]
fn a_strangers_file_is_refused() {
    let whole = wav(&song(0.1), RATE);
    assert_eq!(read(vec![]).err(), Some(Failed));
    assert_eq!(read(b"not a sound at all, only words".to_vec()).err(), Some(Failed));
    assert_eq!(read(whole[..30].to_vec()).err(), Some(Failed));
    // Cut short, it is heard as far as it goes.
    let half = read(whole[..whole.len() / 2].to_vec()).map(|p| p.long());
    assert!(half.is_ok_and(|p| (20..=55).contains(&p)), "{half:?}")
}

#[test]
fn the_wave_is_as_loud_as_the_sound() {
    let p = Pcm { all: [vec![[0, 0]; 480], vec![[16384, -32768]; 480], vec![[8192, 0]; 100]].concat() };
    assert_eq!(p.wave(), [0, 255, 64]);
    assert_eq!(p.at(479.5), [0.25, -0.5]);
    assert_eq!(p.at(-3.0), [0.0; 2]);
    assert_eq!(p.at(9e9), [0.0; 2])
}
