// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! A film made of frames in the timeline, by hand in the app.
use kalka_app::{Kalka, Tab};
use kalka_doc::Id;
use kalka_proto::scenes::{How, Scenes};
use kalka_ui::{Harness, Key, Mods};
use std::sync::Arc;

type H = Harness<Kalka>;

fn calm(h: &mut H) {
    for _ in 0..3 {
        h.wait(0.2);
        std::thread::sleep(std::time::Duration::from_millis(60));
        h.until(|k| k.now().canvas.as_ref().is_some_and(|c| !c.is_busy()));
        h.frame()
    }
}
/// Three frames of a launch: a title, a box, an offer with the same box elsewhere.
fn open() -> Option<H> {
    let mut d = kalka_files::blank();
    let boxed = |x, y, w| format!(r##"<div data-kalka-name="Box" style="position:absolute;left:{x}px;top:{y}px;width:{w}px;height:{w}px;border-radius:24px;background:linear-gradient(135deg,#ff8a50,#ff5a7a)"></div>"##);
    let title = |words, ink, x| format!(r##"<p data-kalka-name="{words}" style="position:absolute;margin:0;left:{x}px;top:150px;width:300px;height:60px;color:{ink};font-size:44px;font-weight:700">{words}</p>"##);
    for (i, (name, ground, inside)) in [("Title", "#11132a", title("Hello", "#fff", 250)), ("Product", "#1d1846", boxed(220, 80, 200)), ("Offer", "#f3ede4", format!("{}{}", title("From 4", "#1d1846", 60), boxed(420, 110, 140)))].into_iter().enumerate() {
        let board = kalka_files::add_artboard(&mut d, 0, name, (i as f32 * 720.0, 0.0, 640.0, 360.0));
        d.set_style(board, "background", ground);
        d.read_nodes(&inside, board)
    }
    d.start_history();
    let mut k = Kalka::new(Arc::new(|| {}));
    k.add(Tab::new(d, None));
    let mut h = Harness::new(k, 1440.0, 900.0);
    if !h.open_gpu() {
        return None;
    }
    calm(&mut h);
    h.click_text("Prototype");
    pick(&mut h, "Title");
    h.click_text("Animate on a timeline");
    calm(&mut h);
    Some(h)
}
fn named(h: &H, name: &str) -> Id {
    let e = &h.app.now().edit;
    e.doc.walk(e.body()).find(|i| e.doc.layer_name(*i) == name).unwrap()
}
fn pick(h: &mut H, name: &str) {
    let id = named(h, name);
    h.app.now_mut().edit.pick([id]);
    calm(h)
}
fn see(h: &mut H, name: &str) {
    if let Ok(to) = std::env::var("KALKA_SEE") {
        h.scale = 2.0;
        h.frame();
        calm(h);
        h.shot(&format!("{to}/film-{name}.png"));
        h.scale = 1.0;
        h.frame()
    }
}
fn film(h: &H) -> Scenes {
    Scenes::read(&h.app.now().edit.doc, 0)
}
fn names(h: &H) -> Vec<String> {
    film(h).all.iter().map(|s| h.app.now().edit.doc.layer_name(s.frame)).collect()
}
/// The clip of a scene, by the name it tells.
fn clip(h: &H, name: &str) -> kalka_ui::Rect {
    h.tipped(name).unwrap_or_else(|| panic!("no scene {name}"))
}

#[test]
fn frames_become_a_film() {
    let Some(mut h) = open() else { return };
    h.click_text("Add a scene");
    calm(&mut h);
    see(&mut h, "add");
    h.click_text("All the frames");
    calm(&mut h);
    calm(&mut h);
    assert_eq!(names(&h), ["Title", "Product", "Offer"]);
    see(&mut h, "strip");

    h.app.own.prefs.set(|p| p.wide = true);
    calm(&mut h);
    see(&mut h, "isles");
    h.app.own.prefs.set(|p| p.theme = kalka_prefs::Theme::Light);
    calm(&mut h);
    see(&mut h, "isles-light");
    h.app.own.prefs.set(|p| p.theme = kalka_prefs::Theme::Dark);
    h.app.own.prefs.set(|p| p.wide = false);
    calm(&mut h);

    // The last is dragged before the second.
    let (a, b) = (clip(&h, "Offer").center(), clip(&h, "Product").center());
    h.drag(a, (b.0 - 20.0, b.1));
    calm(&mut h);
    assert_eq!(names(&h), ["Title", "Offer", "Product"]);
    h.app.now_mut().edit.doc.undo();
    calm(&mut h);
    assert_eq!(names(&h), ["Title", "Product", "Offer"]);

    // Its end is pulled.
    let r = clip(&h, "Title");
    let was = film(&h).all[0].long;
    h.drag((r.right() - 3.0, r.y + 5.0), (r.right() - 3.0 - r.w / 3.0, r.y + 5.0));
    calm(&mut h);
    let now = film(&h).all[0].long;
    assert!((now as i32 - was as i32 * 2 / 3).abs() <= 80 && now % 50 == 0, "{was} {now}");

    // The way to the last one: its layers go from one place to the other.
    let r = clip(&h, "Offer");
    h.click(r.x, r.center().1);
    calm(&mut h);
    see(&mut h, "way");
    h.click_text("Match layers");
    h.frame();
    assert_eq!(film(&h).all[2].into.how, How::Follow);
    see(&mut h, "match");
    // It stops by itself just after.
    for _ in 0..12 {
        h.wait(0.2);
        h.frame()
    }
    see(&mut h, "after");
    h.key(Key::Delete, Mods::default());
    calm(&mut h);
    assert_eq!((film(&h).all.len(), film(&h).all[2].into.how), (3, How::Cut));

    let r = clip(&h, "Product").center();
    h.click(r.0, r.1);
    calm(&mut h);
    h.key(Key::Delete, Mods::default());
    calm(&mut h);
    assert_eq!(names(&h), ["Title", "Offer"]);
    assert!(h.app.now().edit.doc.parent(named(&h, "Product")).is_some(), "the frame stays on the page")
}

/// A beat of so many seconds, as a file.
fn beat(name: &str, seconds: u32) -> std::path::PathBuf {
    const RATE: u32 = 8000;
    let one = |i: u32| {
        let t = i as f32 / RATE as f32;
        let since = (t * 2.0).fract();
        ((t * 220.0 * std::f32::consts::TAU).sin() * (-4.0 * since).exp() * 24_000.0) as i16
    };
    let sound: Vec<u8> = (0..RATE * seconds).flat_map(|i| one(i).to_le_bytes()).collect();
    let mut b = b"RIFF".to_vec();
    b.extend((36 + sound.len() as u32).to_le_bytes());
    b.extend(b"WAVEfmt \x10\0\0\0\x01\0\x01\0");
    b.extend(RATE.to_le_bytes());
    b.extend((2 * RATE).to_le_bytes());
    b.extend(b"\x02\0\x10\0data");
    b.extend((sound.len() as u32).to_le_bytes());
    b.extend(sound);
    let dir = std::env::temp_dir().join(format!("kalka-film-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let to = dir.join(format!("{name}.wav"));
    std::fs::write(&to, b).unwrap();
    to
}

#[test]
fn a_film_has_sounds() {
    let Some(mut h) = open() else { return };
    h.click_text("Add a scene");
    calm(&mut h);
    h.click_text("All the frames");
    calm(&mut h);
    let over = film(&h).ends();
    h.send(kalka_app::Msg::Dropped(vec![beat("Music", 20)], None));
    calm(&mut h);
    calm(&mut h);
    let s = film(&h).sounds;
    assert_eq!((s.len(), s[0].name.as_str(), s[0].at, s[0].long, s[0].fall), (1, "Music", 0, 20_000, 1000), "it is longer than the film, and leaves with it");
    assert!(h.app.now().files.has(&s[0].file));
    see(&mut h, "sound");

    // Another, from where the playhead is.
    h.send(kalka_app::Msg::Dropped(vec![beat("Voice", 2)], None));
    calm(&mut h);
    calm(&mut h);
    let s = film(&h).sounds;
    assert_eq!((s.len(), s[1].line, s[1].long), (2, 1, 2000));
    let r = clip(&h, "Voice");
    h.drag(r.center(), (r.center().0 + 150.0, r.center().1));
    calm(&mut h);
    let moved = film(&h).sounds[1].at;
    assert!(moved > 500 && film(&h).sounds[1].line == 1, "{moved}");
    see(&mut h, "sounds");

    // Its start and its end are pulled, then how loud it is.
    let r = clip(&h, "Voice");
    h.drag((r.x + 3.0, r.bottom() - 4.0), (r.x + 23.0, r.bottom() - 4.0));
    calm(&mut h);
    let s = film(&h).sounds[1].clone();
    assert!(s.at > moved && s.from == s.at - moved && s.ends() == moved + 2000, "{s:?}");
    let r = clip(&h, "Voice");
    h.drag((r.right() - 3.0, r.bottom() - 4.0), (r.right() - 23.0, r.bottom() - 4.0));
    calm(&mut h);
    assert!(film(&h).sounds[1].long < s.long);
    let y = r.y + 5.0 + 0.2 * 28.0;
    h.drag((r.center().0, y), (r.center().0, y + 12.0));
    calm(&mut h);
    let loud = film(&h).sounds[1].loud;
    assert!((0.3..0.6).contains(&loud), "{loud}");
    let r = clip(&h, "Voice");
    let y = r.y + 5.0 + (1.0 - loud * 0.8) * 28.0;
    h.drag((r.x + 8.0, y), (r.x + 30.0, y));
    calm(&mut h);
    assert!(film(&h).sounds[1].rise > 100, "{:?}", film(&h).sounds[1]);
    see(&mut h, "sound-changed");

    // One undo for each gesture.
    h.app.now_mut().edit.doc.undo();
    calm(&mut h);
    assert_eq!((film(&h).sounds[1].rise, film(&h).sounds[1].loud), (0, loud));

    // It plays, with a device or without one.
    h.key(Key::Space, Mods::default());
    for _ in 0..4 {
        h.wait(0.2);
        h.frame()
    }
    see(&mut h, "sound-plays");
    h.app.own.prefs.set(|p| p.wide = true);
    h.app.own.prefs.set(|p| p.theme = kalka_prefs::Theme::Light);
    see(&mut h, "sound-light");
    h.app.own.prefs.set(|p| p.theme = kalka_prefs::Theme::Dark);
    h.app.own.prefs.set(|p| p.wide = false);
    calm(&mut h);
    h.key(Key::Space, Mods::default());
    calm(&mut h);
    let r = clip(&h, "Music");
    h.click(r.x + 40.0, r.bottom() - 4.0);
    h.key(Key::Delete, Mods::default());
    calm(&mut h);
    let s = film(&h);
    assert_eq!((s.sounds.len(), s.sounds[0].line, s.ends()), (1, 0, over));

    // What is no sound says so, and changes nothing.
    let bad = beat("Music", 1).with_file_name("bad.mp3");
    std::fs::write(&bad, b"not a sound").unwrap();
    h.send(kalka_app::Msg::Dropped(vec![bad], None));
    calm(&mut h);
    assert_eq!((film(&h).sounds.len(), h.app.notice.as_deref()), (1, Some("This file has no sound Kalka can read")))
}
