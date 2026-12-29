// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Dictation, with a voice and a service of our own: no microphone is opened and nothing is paid.
use kalka_app::{Kalka, Tab, rail};
use kalka_prefs::{Served, Speech};
use kalka_ui::{Event, Harness, Key, Mods};
use serde_json::json;
use std::sync::Arc;

mod stand_in;
use stand_in::service;

fn open(keys: &[&str], sound: Vec<f32>, at: String) -> Option<Harness<Kalka>> {
    let mut k = Kalka::new(Arc::new(|| {}));
    k.add(Tab::new(kalka_files::blank(), None));
    k.panel = Some(rail::Panel::Agent);
    k.speak_with(sound, at);
    for key in keys {
        k.secrets.write(key, Some("sk-secret")).unwrap()
    }
    let keys: Vec<String> = keys.iter().map(|k| k.to_string()).collect();
    let model = Served { id: "a".into(), name: "Test model".into(), address: "http://127.0.0.1:9".into(), speech: Speech::Messages, model: "m".into(), ..Default::default() };
    k.own.prefs.set(|p| (p.keys, p.served, p.design_model, p.language) = (keys, vec![model], "key:a".into(), "en".into()));
    let mut h = Harness::new(k, 1440.0, 900.0);
    h.open_gpu().then_some(h)
}
fn voice() -> Vec<f32> {
    (0..16_000).map(|i| (i as f32 * 0.08).sin() * (i as f32 * 0.0011).sin() * 0.4).collect()
}
fn tip(h: &mut Harness<Kalka>, words: &str) {
    h.frame();
    let (x, y) = h.tipped(words).unwrap_or_else(|| panic!("no {words}")).center();
    h.click(x, y)
}
fn see(h: &mut Harness<Kalka>, name: &str) {
    if let Ok(to) = std::env::var("KALKA_SEE") {
        for _ in 0..30 {
            std::thread::sleep(std::time::Duration::from_millis(75));
            h.wait(0.08)
        }
        h.shot(&format!("{to}/{name}.png"))
    }
}

#[test]
fn what_is_said_comes_in_the_field() {
    let (at, asked) = service(|_, _| Some(json!({ "text": " a pricing page with three plans " }).to_string().into()));
    let Some(mut h) = open(&["groq"], voice(), at) else { return };
    h.click_text("Ask for a design or a change…");
    h.type_text("Draw");
    tip(&mut h, "Dictate");
    assert!(h.tipped("Dictate").is_none());
    see(&mut h, "voice");
    tip(&mut h, "Write what I said");
    let start = std::time::Instant::now();
    while !h.sees("Draw a pricing page with three plans") {
        assert!(start.elapsed().as_secs() < 9);
        std::thread::sleep(std::time::Duration::from_millis(2));
        h.frame()
    }
    let (path, key, body) = asked.try_recv().unwrap();
    assert_eq!((path.as_str(), key.as_str()), ("/openai/v1/audio/transcriptions", "Bearer sk-secret"));
    let said = String::from_utf8_lossy(&body);
    assert!(said.contains("whisper-large-v3-turbo") && said.contains("name=\"file\"; filename=\"voice.wav\"") && said.contains("WAVEfmt"));
    assert!(body.len() > 32_000);
    // The person goes on writing after it.
    h.type_text("!");
    assert!(h.sees("Draw a pricing page with three plans!"));
    assert!(h.tipped("Dictate").is_some())
}

/// In a field where nothing is written, held Space listens until it is let go; pressed, it is a space.
#[test]
fn space_is_held_to_speak() {
    let (at, _asked) = service(|_, _| Some(json!({ "text": "a pricing page" }).to_string().into()));
    let Some(mut h) = open(&["groq"], voice(), at) else { return };
    let said = |h: &mut Harness<Kalka>, words: &str| {
        let start = std::time::Instant::now();
        while !h.sees(words) {
            assert!(start.elapsed().as_secs() < 9, "{words}");
            std::thread::sleep(std::time::Duration::from_millis(2));
            h.frame()
        }
    };
    let down = |h: &mut Harness<Kalka>, repeat: bool| {
        h.event(Event::Key { key: Key::Space, repeat });
        h.event(Event::Text(" ".into()))
    };
    let typed = |h: &Harness<Kalka>| h.app.typed_to_agent();
    // Not long enough: a space, before what comes next.
    h.click_text("Ask for a design or a change…");
    down(&mut h, false);
    h.event(Event::Text("a".into()));
    h.event(Event::KeyUp(Key::Space));
    down(&mut h, false);
    h.wait(1.0);
    h.event(Event::KeyUp(Key::Space));
    assert_eq!((typed(&h).as_str(), h.tipped("Write what I said")), (" a ", None));
    h.key(Key::Backspace, Mods::NONE);
    h.key(Key::Backspace, Mods::NONE);
    h.key(Key::Backspace, Mods::NONE);

    down(&mut h, false);
    down(&mut h, true);
    assert!(h.tipped("Write what I said").is_none());
    h.wait(0.4);
    down(&mut h, true);
    assert!(h.tipped("Write what I said").is_some() && typed(&h).is_empty());
    h.wait(0.5);
    h.event(Event::KeyUp(Key::Space));
    said(&mut h, "a pricing page");
    assert_eq!(typed(&h), "a pricing page");

    // The same at Home, and under what is selected.
    let board = {
        let e = &mut h.app.now_mut().edit;
        kalka_files::add_artboard(&mut e.doc, 0, "Home", (0.0, 0.0, 560.0, 420.0));
        e.doc.layers(e.body()).next().unwrap()
    };
    h.app.panel = Some(rail::Panel::Layers);
    h.app.now_mut().edit.pick([board]);
    h.frame();
    h.until(|k| k.now().canvas.as_ref().is_some_and(|c| !c.is_busy()));
    h.send(kalka_app::Msg::Do(kalka_app::Command::Ask));
    h.wait(0.2);
    down(&mut h, false);
    h.wait(0.4);
    see(&mut h, "voice-here");
    h.event(Event::KeyUp(Key::Space));
    said(&mut h, "a pricing page");
    see(&mut h, "voice-here-said");
}

#[test]
fn it_listens_only_where_it_is_seen_and_until_it_is_left() {
    let (at, asked) = service(|_, _| None);
    let Some(mut h) = open(&["elevenlabs"], voice(), at) else { return };
    tip(&mut h, "Dictate");
    h.key(Key::Esc, Mods::NONE);
    h.frame();
    assert!(h.tipped("Write what I said").is_none() && h.tipped("Dictate").is_some());
    tip(&mut h, "Dictate");
    assert!(h.tipped("Write what I said").is_some());
    h.app.panel = Some(rail::Panel::Layers);
    h.frame();
    h.app.panel = Some(rail::Panel::Agent);
    h.frame();
    assert!(h.tipped("Write what I said").is_none());
    assert!(asked.try_recv().is_err(), "nothing was sent");
    // A key it refuses.
    tip(&mut h, "Dictate");
    h.key(Key::Enter, Mods::NONE);
    let start = std::time::Instant::now();
    while !h.sees("ElevenLabs: The service answered 401: No such key") {
        assert!(start.elapsed().as_secs() < 9);
        std::thread::sleep(std::time::Duration::from_millis(2));
        h.frame()
    }
    assert_eq!(asked.try_recv().unwrap().1, "sk-secret")
}

#[test]
fn silence_and_a_missing_service_are_said() {
    let (at, asked) = service(|_, _| None);
    let Some(mut h) = open(&["groq"], vec![0.0; 9000], at.clone()) else { return };
    tip(&mut h, "Dictate");
    tip(&mut h, "Write what I said");
    h.frame();
    assert!(h.sees("Kalka hears nothing. Check your microphone, and that your system lets Kalka use it."));
    let Some(mut h) = open(&[], voice(), at) else { return };
    tip(&mut h, "Dictate");
    see(&mut h, "voice-asked");
    h.app.own.prefs.set(|p| (p.language, p.theme) = ("fr".into(), kalka_prefs::Theme::Light));
    h.frame();
    see(&mut h, "voice-asked-fr");
    h.app.own.prefs.set(|p| (p.language, p.theme) = ("en".into(), kalka_prefs::Theme::Dark));
    h.frame();
    // Without the program that hears, this computer is not offered.
    assert!(h.sees("Who writes down what you say?") && !h.sees("This computer only") && h.tipped("Write what I said").is_none());
    // It listens as soon as there is a key, though they had wanted no sound to go out.
    h.app.own.prefs.set(|p| p.dictation = "computer".into());
    h.type_text("sk-mine");
    h.key(Key::Enter, Mods::NONE);
    h.until(|k| !k.own.prefs.keys.is_empty());
    h.wait(0.1);
    assert!(h.tipped("Write what I said").is_some() && !h.sees("Who writes down what you say?"));
    assert!(asked.try_recv().is_err())
}

#[test]
fn home_hears_too() {
    let (at, _asked) = service(|_, _| Some(json!({ "text": "A page for a bakery" }).to_string().into()));
    let Some(mut h) = open(&["model-openai"], voice(), at) else { return };
    h.app.tabs.clear();
    tip(&mut h, "Dictate");
    see(&mut h, "voice-home");
    tip(&mut h, "Write what I said");
    let start = std::time::Instant::now();
    while !h.sees("A page for a bakery") {
        assert!(start.elapsed().as_secs() < 9);
        std::thread::sleep(std::time::Duration::from_millis(2));
        h.frame()
    }
}

/// Syllables, some louder, and a breath between groups of them.
fn spoken() -> Vec<f32> {
    (0..64_000).map(|i| {
        let s = i as f32 / 16_000.0;
        let (beat, group) = ((s * 13.0).sin().abs().powi(2), (s * 2.6 + 0.5).sin().max(0.0).sqrt());
        (i as f32 * 0.08).sin() * beat * group * (0.6 + 0.4 * (s * 7.7).sin()) * 0.3
    })
    .collect()
}
/// How the field moves, as a film: `KALKA_FILM`, a file of frames of 760 by 480 pixels (380 by 240 points), RGBA, 60 a second, for
/// `ffmpeg -f rawvideo`. Without it, it is only walked through.
#[test]
fn the_field_moves() {
    use std::io::Write;
    let (at, _) = service(|_, _| {
        std::thread::sleep(std::time::Duration::from_millis(1500));
        Some(json!({ "text": "a home page for a bakery" }).to_string().into())
    });
    let Some(mut h) = open(&["groq"], spoken(), at) else { return };
    let folder = std::env::temp_dir().join(format!("kalka-field-{}", std::process::id()));
    std::fs::create_dir_all(&folder).unwrap();
    let files: Vec<_> = [[232, 120, 60], [60, 130, 230]].iter().enumerate().map(|(i, c)| {
        let to = folder.join(format!("{i}.png"));
        image::RgbImage::from_fn(300, 300, |x, y| image::Rgb(c.map(|c: i32| (c - (x as i32 - y as i32) / 4).clamp(0, 255) as u8))).save(&to).unwrap();
        to
    }).collect();
    h.wait(0.5);
    h.moves();
    let mut out = std::env::var("KALKA_FILM").ok().map(|to| std::io::BufWriter::new(std::fs::File::create(to).unwrap()));
    if out.is_some() {
        h.scale = 2.0;
        h.frame()
    }
    let foot = h.tipped("Dictate").unwrap();
    let mut film = |h: &mut Harness<Kalka>, seconds: f32| {
        for _ in 0..(seconds * if out.is_some() { 60.0 } else { 12.0 }) as u32 {
            h.wait(if out.is_some() { 1.0 / 60.0 } else { 1.0 / 12.0 });
            let Some(out) = &mut out else { continue };
            // A second of the voice is a second of the film.
            std::thread::sleep(std::time::Duration::from_millis(4));
            let (w, _, p) = h.pixels().unwrap();
            let top = ((foot.y + foot.h + 16.0) as usize - 240) * 2;
            for y in top..top + 480 {
                out.write_all(&p[(y * w as usize + 80) * 4..(y * w as usize + 840) * 4]).unwrap()
            }
        }
    };
    film(&mut h, 0.4);
    let mic = h.tipped("Dictate").unwrap().center();
    h.move_to(mic.0, mic.1);
    film(&mut h, 0.3);
    h.click(mic.0, mic.1);
    film(&mut h, 2.6);
    let end = h.tipped("Write what I said").unwrap().center();
    h.click(end.0, end.1);
    let start = std::time::Instant::now();
    while !h.sees("a home page for a bakery") {
        assert!(start.elapsed().as_secs() < 20);
        film(&mut h, 0.1)
    }
    film(&mut h, 1.2);
    h.event(kalka_ui::Event::FilesOver(files.clone()));
    film(&mut h, 0.8);
    h.move_to(foot.x - 80.0, foot.y + 10.0);
    h.event(kalka_ui::Event::Files(files));
    film(&mut h, 0.5);
    h.until(|k| k.pictures_to_send() == 2);
    film(&mut h, 1.4);
    // The first goes, the other takes its place.
    h.move_to(76.0, foot.y - 90.0);
    film(&mut h, 0.3);
    if let Some(r) = h.tipped("Remove") {
        h.click(r.center().0, r.center().1)
    }
    film(&mut h, 0.9);
    let send = h.tipped("Send").unwrap().center();
    h.move_to(send.0, send.1);
    film(&mut h, 0.3);
    h.click(send.0, send.1);
    film(&mut h, 1.2);
    // Where nothing moves, the room of the pictures is closed again.
    assert_eq!(h.app.pictures_to_send(), 0);
    let _ = std::fs::remove_dir_all(folder);
}

/// The words as they are said, then the language that was missing, as a film of the same size at 30 frames a second:
/// `KALKA_FILM_LIVE`, with a folder in `KALKA_EARS` that holds the program that hears (`blood-stt`), the files of its
/// models and the voices (`said.wav`, `other.wav`, 16,000 samples a second). It takes as long as the voices do, so it is
/// only made on demand.
#[test]
fn the_words_flow() {
    use std::io::Write;
    let (Ok(to), Ok(from)) = (std::env::var("KALKA_FILM_LIVE"), std::env::var("KALKA_EARS")) else { return };
    let light = std::env::var("KALKA_LIGHT").is_ok();
    let voices = ["said", "other"].map(|v| sound_of(&format!("{from}/{v}.wav")));
    // The second one is in Spanish, whose file comes from here, slowly enough to be seen.
    let files = ["fr-de.tzf.gz", "en-es-it-pt.tzf.gz", "silero_vad.onnx.gz", "tinylid.bin.gz"].map(|f| (f, std::fs::read(format!("{from}/{f}")).unwrap()));
    let served = files.clone();
    let (at, _) = service(move |path, _| {
        std::thread::sleep(std::time::Duration::from_millis(900));
        served.iter().find(|f| path.ends_with(f.0)).map(|f| f.1.clone())
    });
    let folder = std::env::temp_dir().join(format!("kalka-flow-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&folder);
    let Some(mut h) = open(&[], voices[0].clone(), String::new()) else { return };
    std::fs::create_dir_all(folder.join("ears")).unwrap();
    for f in [0, 2, 3] {
        std::fs::write(folder.join("ears").join(files[f].0), &files[f].1).unwrap()
    }
    let theme = if light { kalka_prefs::Theme::Light } else { kalka_prefs::Theme::Dark };
    alone(&mut h, &folder, "fr");
    h.app.own.prefs.set(|p| p.theme = theme);
    let all: Vec<_> = files.iter().map(|f| (f.0, sum(&f.1), f.1.len() as u64)).collect();
    h.app.hear_with(format!("{from}/blood-stt").into(), format!("{at}/"), &all.iter().map(|f| (f.0, f.1.as_str(), f.2)).collect::<Vec<_>>());
    h.light = light;
    h.wait(0.5);
    h.moves();
    h.scale = 2.0;
    h.frame();
    let mut out = std::io::BufWriter::new(std::fs::File::create(to).unwrap());
    let foot = h.tipped("Dicter").unwrap();
    let mut film = |h: &mut Harness<Kalka>, seconds: f32| {
        for _ in 0..(seconds * 30.0) as u32 {
            let from = std::time::Instant::now();
            h.wait(1.0 / 30.0);
            let (w, _, p) = h.pixels().unwrap();
            let top = ((foot.y + foot.h + 16.0) as usize - 170) * 2;
            for y in top..top + 480 {
                out.write_all(&p[(y * w as usize + 80) * 4..(y * w as usize + 840) * 4]).unwrap()
            }
            // A second of the voice is a second of the film.
            std::thread::sleep(std::time::Duration::from_secs_f32(1.0 / 30.0).saturating_sub(from.elapsed()))
        }
    };
    film(&mut h, 0.4);
    for v in &voices {
        h.app.speak_with(v.clone(), String::new());
        let mic = h.tipped("Dicter").unwrap().center();
        h.move_to(mic.0, mic.1);
        film(&mut h, 0.3);
        h.click(mic.0, mic.1);
        film(&mut h, v.len() as f32 / 16_000.0 + 0.6);
        h.key(Key::Enter, Mods::NONE);
        film(&mut h, 1.8);
        if let Some(r) = h.find("33 Mo") {
            h.move_to(r.center().0, r.center().1);
            film(&mut h, 0.5);
            h.click(r.center().0, r.center().1);
            film(&mut h, 5.0)
        }
        // The next one has the field for itself.
        while h.tipped("Dicter").is_none() {
            film(&mut h, 0.1)
        }
        for _ in 0..600 {
            h.key(Key::Backspace, Mods::NONE)
        }
    }
    let _ = std::fs::remove_dir_all(folder);
}

/// The true program and a true voice, on demand: `KALKA_EARS`, a folder that holds `blood-stt`, `said.wav` (16,000
/// samples a second) and the files that `KALKA_EARS_HAS` names, separated by spaces, for the language `KALKA_SPEAKS`.
/// `KALKA_HEARS`: the larger model that writes. It
/// says how long the words took to be all there, and `KALKA_SEE` shows them.
#[test]
fn a_true_voice() {
    let of = |name: &str| std::env::var(name).unwrap_or_default();
    let (from, has) = (of("KALKA_EARS"), of("KALKA_EARS_HAS"));
    if from.is_empty() {
        return;
    }
    let folder = std::env::temp_dir().join(format!("kalka-true-{}", std::process::id()));
    std::fs::create_dir_all(folder.join("ears")).unwrap();
    let Some(mut h) = open(&[], sound_of(&format!("{from}/said.wav")), String::new()) else { return };
    alone(&mut h, &folder, "en");
    h.app.own.prefs.set(|p| (p.spoken, p.hears) = (of("KALKA_SPEAKS"), of("KALKA_HEARS")));
    let files: Vec<_> = has.split(' ').map(|f| (f, std::fs::copy(format!("{from}/{f}"), folder.join("ears").join(f)).unwrap())).collect();
    h.app.hear_with(format!("{from}/blood-stt").into(), String::new(), &files.iter().map(|f| (f.0, "", f.1)).collect::<Vec<_>>());
    tip(&mut h, "Dictate");
    h.key(Key::Enter, Mods::NONE);
    let start = std::time::Instant::now();
    until_tip(&mut h, "Dictate");
    println!("{:?}, spoken {:?}", start.elapsed(), h.app.own.prefs.spoken);
    see(&mut h, "true-voice");
    let _ = std::fs::remove_dir_all(folder);
}

fn sound_of(file: &str) -> Vec<f32> {
    std::fs::read(file).unwrap()[44..].as_chunks::<2>().0.iter().map(|b| i16::from_le_bytes(*b) as f32 / 32768.0).collect()
}
/// Kalka's folder is this one, and only this computer writes down what is said.
fn alone(h: &mut Harness<Kalka>, folder: &std::path::Path, language: &str) {
    h.app.own = kalka_prefs::Own::open(folder.to_path_buf(), 0, Arc::new(|| {}));
    let served = Served { id: "a".into(), name: "Test model".into(), address: "http://127.0.0.1:9".into(), speech: Speech::Messages, model: "m".into(), ..Default::default() };
    h.app.own.prefs.set(|p| (p.served, p.design_model, p.language, p.dictation) = (vec![served], "key:a".into(), language.into(), "computer".into()));
}
#[track_caller]
fn until(h: &mut Harness<Kalka>, words: &str) {
    let from = std::time::Instant::now();
    while !h.sees(words) {
        if from.elapsed().as_secs() > 30 {
            see(h, "voice-failed");
            panic!("no {words:?}")
        }
        std::thread::sleep(std::time::Duration::from_millis(5));
        h.wait(0.005)
    }
}
fn sum(b: &[u8]) -> String {
    use sha2::{Digest, Sha256};
    Sha256::digest(b).iter().map(|b| format!("{b:02x}")).collect()
}

/// The program that hears, as its README says it speaks, for the tests that start this one in its place. It knows a
/// sentence in each language; the voice is in the language of the file `speaks` beside it.
#[test]
fn the_program_that_hears() {
    use std::io::Read;
    let (Ok(asr), Ok(beside)) = (std::env::var("KALKA_FAKE_EARS"), std::env::var("KALKA_FAKE_AT")) else { return };
    let speaks = || std::fs::read_to_string(format!("{beside}/speaks")).unwrap_or_default();
    // What the runner of the tests wrote is on a line of its own.
    println!();
    if std::fs::read(&asr).unwrap().starts_with(b"broken") {
        return println!("{}", json!({ "voice": 0, "wrong": "not a model" }));
    }
    println!("{}", json!({ "voice": 0, "ready": true }));
    let mut from = std::io::stdin().lock();
    let (mut voice, mut code, mut heard, mut told) = (0, String::new(), 0, false);
    let mut head = [0; 5];
    while from.read_exact(&mut head).is_ok() {
        let mut b = vec![0; u32::from_le_bytes(head[1..].try_into().unwrap()) as usize];
        from.read_exact(&mut b).unwrap();
        let all: &[&str] = match code.as_str() {
            "es" => &["Una página", "para una", "panadería"],
            "de" => &["Eine Seite", "für eine", "Bäckerei"],
            _ => &["A paige", "for a", "bakery"],
        };
        match head[0] {
            b'v' => (voice, code, heard, told) = (u32::from_le_bytes(b[..4].try_into().unwrap()), String::from_utf8(b[4..].to_vec()).unwrap(), 0, false),
            b's' => {
                heard += b.len() / 2;
                println!("{}", json!({ "voice": voice, "words": all[..(heard / 5_000).clamp(1, 2)].join(" ") }))
            }
            _ => println!("{}", json!({ "voice": voice, "words": all.join(" ").replace("paige", "page") })),
        }
        if head[0] != b'v' && !told {
            told = true;
            println!("{}", json!({ "voice": voice, "language": speaks(), "sure": 0.9 }))
        }
        if head[0] == b'e' {
            println!("{}", json!({ "voice": voice, "end": true }))
        }
    }
}
/// A program that is this one, as the test above.
#[cfg(unix)]
fn stand_in_program(folder: &std::path::Path) -> std::path::PathBuf {
    use std::os::unix::fs::PermissionsExt;
    std::fs::create_dir_all(folder).unwrap();
    let to = folder.join("blood-stt");
    let me = std::env::current_exe().unwrap();
    std::fs::write(&to, format!("#!/bin/sh\nKALKA_FAKE_EARS=\"$1\" KALKA_FAKE_AT='{}' exec '{}' --exact the_program_that_hears --nocapture\n", folder.display(), me.display())).unwrap();
    std::fs::set_permissions(&to, std::fs::Permissions::from_mode(0o700)).unwrap();
    to
}
const FILES: [&str; 4] = ["en-ru-uk.tzf.gz", "en-es-it-pt.tzf.gz", "silero_vad.onnx.gz", "tinylid.bin.gz"];

#[cfg(unix)]
#[test]
fn this_computer_hears_alone_once_the_files_of_a_language_are_there() {
    let folder = std::env::temp_dir().join(format!("kalka-ears-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&folder);
    let program = stand_in_program(&folder.join("program"));
    let speaks = |l: &str| std::fs::write(folder.join("program/speaks"), l).unwrap();
    speaks("en");
    let (at, asked) = service(|path, _| FILES.iter().any(|f| path.ends_with(f)).then(|| vec![7; 1_400_000]));
    let Some(mut h) = open(&[], voice(), at.clone()) else { return };
    alone(&mut h, &folder, "en");
    let of = |sum: &str| FILES.map(|f| (f, sum.to_string(), 1_400_000));
    let (wrong, right) = (of(&sum(b"other")), of(&sum(&vec![7; 1_400_000])));
    let hears = |h: &mut Harness<Kalka>, all: &[(&str, String, u64); 4]| h.app.hear_with(program.clone(), format!("{at}/"), &all.each_ref().map(|f| (f.0, f.1.as_str(), f.2)));
    // What is not the file that was announced is not kept.
    hears(&mut h, &wrong);
    tip(&mut h, "Dictate");
    see(&mut h, "ears-absent");
    h.click_text("Download, 5 MB");
    until(&mut h, "What came is not the whole model. Try again.");
    assert_eq!(std::fs::read_dir(folder.join("ears")).unwrap().count(), 0);
    hears(&mut h, &right);
    h.click_text("Download, 5 MB");
    until(&mut h, "Dictation works on this computer");
    // The files of one language, and no other.
    assert!(folder.join("ears").join(FILES[0]).is_file() && !folder.join("ears").join(FILES[1]).exists());
    see(&mut h, "ears-there");
    while asked.try_recv().is_ok() {}
    // The words are there before the person says that they are done, a word that changes takes the place of the
    // other, and all go when they give up.
    h.click_text("Dictate");
    h.frame();
    assert!(!h.sees("Who writes down what you say?"));
    until(&mut h, "A paige for a");
    assert!(h.tipped("Write what I said").is_some());
    h.key(Key::Esc, Mods::NONE);
    until(&mut h, "Ask for a design or a change…");
    h.type_text("Draw:");
    tip(&mut h, "Dictate");
    until(&mut h, "Draw: A paige for a");
    h.key(Key::Enter, Mods::NONE);
    until(&mut h, "Draw: A page for a bakery");
    h.type_text("!");
    assert!(h.sees("Draw: A page for a bakery!"));
    (0..40).for_each(|_| h.key(Key::Backspace, Mods::NONE));
    // Another language, whose file is not there: it is offered, and what was said is written again.
    speaks("es");
    tip(&mut h, "Dictate");
    until(&mut h, "Do you speak Spanish?");
    see(&mut h, "ears-other-on");
    h.key(Key::Enter, Mods::NONE);
    until(&mut h, "A page for a bakery");
    until_tip(&mut h, "Dictate");
    see(&mut h, "ears-other");
    assert!(asked.try_recv().is_err(), "nothing comes before they say so");
    h.click_text("2 MB");
    until(&mut h, "Una página para una panadería");
    until_tip(&mut h, "Dictate");
    assert!(!h.sees("A page for a bakery") && h.app.own.prefs.spoken == "es");
    h.wait(0.5);
    assert!(!h.sees("Do you speak Spanish?"));
    (0..40).for_each(|_| h.key(Key::Backspace, Mods::NONE));
    // Both are there by now: it goes from one to the other alone, while they speak.
    speaks("en");
    tip(&mut h, "Dictate");
    until(&mut h, "A paige for a");
    assert_eq!(h.app.own.prefs.spoken, "en");
    h.key(Key::Esc, Mods::NONE);
    // One they do not want is not offered again.
    speaks("de");
    for offered in [true, false] {
        until(&mut h, "Ask for a design or a change…");
        until_tip(&mut h, "Dictate");
        tip(&mut h, "Dictate");
        until(&mut h, "A paige for a");
        h.key(Key::Enter, Mods::NONE);
        until(&mut h, "A page for a bakery");
        until_tip(&mut h, "Dictate");
        h.wait(0.3);
        assert_eq!(h.sees("Do you speak German?"), offered);
        if offered {
            tip(&mut h, "Do not offer again")
        }
        (0..40).for_each(|_| h.key(Key::Backspace, Mods::NONE))
    }
    assert_eq!(h.app.own.prefs.not_spoken, ["de"]);
    drop(h);
    // A file that cannot be read is said.
    let Some(mut h) = open(&[], voice(), at.clone()) else { return };
    alone(&mut h, &folder, "en");
    std::fs::write(folder.join("ears").join(FILES[0]), [b"broken".to_vec(), vec![7; 1_399_994]].concat()).unwrap();
    hears(&mut h, &right);
    tip(&mut h, "Dictate");
    until(&mut h, "The model on this computer cannot be read. Remove it, then download it again.");
    drop(h);
    let _ = std::fs::remove_dir_all(&folder);
}
/// A larger model is fetched, then writes what is said, in the languages it has, without beginning again.
#[cfg(unix)]
#[test]
fn a_larger_model_takes_the_place_of_the_light_ones() {
    const LARGE: &str = "parakeet-tdt-0.6b-v3-Q4_K_M.gguf";
    let folder = std::env::temp_dir().join(format!("kalka-ears-large-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&folder);
    let program = stand_in_program(&folder.join("program"));
    std::fs::write(folder.join("program/speaks"), "es").unwrap();
    let (at, asked) = service(|path, _| path.ends_with(".gguf").then(|| vec![7; 1_400_000]));
    let Some(mut h) = open(&[], voice(), at.clone()) else { return };
    std::fs::create_dir_all(folder.join("ears")).unwrap();
    [2, 3].iter().for_each(|i| std::fs::write(folder.join("ears").join(FILES[*i]), [7; 9]).unwrap());
    alone(&mut h, &folder, "en");
    let right = sum(&vec![7; 1_400_000]);
    h.app.hear_with(program, format!("{at}/"), &[(FILES[0], "", 9), (FILES[2], "", 9), (FILES[3], "", 9), (LARGE, &right, 1_400_000)]);
    h.key(Key::Char(','), Mods::CMD);
    h.click_text("Models");
    // On a busy machine the page may come some frames later.
    until(&mut h, "TinyASR");
    h.click_text("TinyASR");
    h.wait(0.3);
    h.click_text("Parakeet v3");
    until(&mut h, "Parakeet v3 writes what you say from now on");
    assert!(asked.try_recv().is_ok() && asked.try_recv().is_err() && h.app.own.prefs.hears == "Parakeet v3");
    h.key(Key::Esc, Mods::NONE);
    h.wait(0.5);
    tip(&mut h, "Dictate");
    until(&mut h, "A paige for a");
    h.key(Key::Enter, Mods::NONE);
    until(&mut h, "A page for a bakery");
    until_tip(&mut h, "Dictate");
    assert!(h.app.own.prefs.spoken == "es" && !h.sees("Do you speak Spanish?"));
    drop(h);
    let _ = std::fs::remove_dir_all(&folder);
}
fn until_tip(h: &mut Harness<Kalka>, words: &str) {
    let from = std::time::Instant::now();
    while h.tipped(words).is_none() {
        assert!(from.elapsed().as_secs() < 20, "no {words}");
        std::thread::sleep(std::time::Duration::from_millis(5));
        h.wait(0.005)
    }
}
/// Home and a small window offer the other language too, and it can be refused there.
#[cfg(unix)]
#[test]
fn the_other_language_is_offered_in_home_and_in_a_small_window() {
    let folder = std::env::temp_dir().join(format!("kalka-ears-home-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&folder);
    let program = stand_in_program(&folder.join("program"));
    std::fs::write(folder.join("program/speaks"), "es").unwrap();
    std::fs::create_dir_all(folder.join("ears")).unwrap();
    [0, 2, 3].iter().for_each(|i| std::fs::write(folder.join("ears").join(FILES[*i]), [7; 9]).unwrap());
    for (home, size, language) in [(true, (1440.0, 900.0), "en"), (true, (900.0, 560.0), "ru"), (false, (900.0, 560.0), "de")] {
        let Some(mut h) = open(&[], voice(), String::new()) else { return };
        alone(&mut h, &folder, "en");
        h.app.own.prefs.set(|p| (p.spoken, p.not_spoken) = ("en".into(), vec![]));
        h.app.hear_with(program.clone(), "http://127.0.0.1:9/".into(), &[(FILES[0], "", 9), (FILES[1], "", 33_000_000), (FILES[2], "", 9), (FILES[3], "", 9)]);
        if home {
            h.app.tabs.clear()
        }
        h.size = size;
        tip(&mut h, "Dictate");
        until(&mut h, "Do you speak Spanish?");
        assert!(h.sees("33 MB"));
        h.key(Key::Enter, Mods::NONE);
        until_tip(&mut h, "Dictate");
        h.app.own.prefs.set(|p| p.language = language.into());
        see(&mut h, &format!("ears-small-{language}"));
        h.app.own.prefs.set(|p| p.language = "en".into());
        tip(&mut h, "Do not offer again");
        h.wait(0.5);
        assert!(!h.sees("Do you speak Spanish?") && h.app.own.prefs.not_spoken == ["es"])
    }
    let _ = std::fs::remove_dir_all(&folder);
}

/// Without a key and without a model, the Mac writes by itself, as one speaks.
#[test]
fn the_mac_writes_by_itself() {
    let Some(mut h) = open(&[], voice(), String::new()) else { return };
    h.app.mac_hears("a page with three plans");
    tip(&mut h, "Dictate");
    let until = |h: &mut Harness<Kalka>, words: &str| {
        let start = std::time::Instant::now();
        while h.app.typed_to_agent() != words {
            assert!(start.elapsed().as_secs() < 9, "{}", h.app.typed_to_agent());
            std::thread::sleep(std::time::Duration::from_millis(2));
            h.frame()
        }
    };
    until(&mut h, "a");
    tip(&mut h, "Write what I said");
    until(&mut h, "a page with three plans");
    h.frame();
    assert!(h.tipped("Dictate").is_some());
    h.app.own.prefs.set(|p| (p.dictation, p.language) = ("system".into(), "fr".into()));
    h.send(kalka_app::Msg::Do(kalka_app::Command::Settings));
    h.until(|k| k.looked());
    h.click_text("Modèles");
    h.wait(0.5);
    assert!(h.sees("La dictée de ton Mac. Aucun son n’en sort."));
    see(&mut h, "voice-mac")
}
