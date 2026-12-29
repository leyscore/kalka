// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Videos, from the file let go on the window to the preview. Not tried without a screen or without
//! `kalka-page`.
use kalka_app::{Kalka, Tab};
use kalka_doc::Id;
use kalka_proto::model::{Action, Reaction, write};
use kalka_proto::{Do, On};
use kalka_style::video::{Painted, Playback, clip_files};
use kalka_ui::{Event, Harness, Rect};
use std::path::{Path, PathBuf};
use std::sync::Arc;

/// The app looks for `kalka-page` beside itself, and a test is a folder below.
fn bring_page() -> Option<()> {
    let own = std::env::current_exe().ok()?;
    let name = if cfg!(windows) { "kalka-page.exe" } else { "kalka-page" };
    let there = own.ancestors().skip(2).map(|p| p.join(name)).find(|p| p.is_file());
    let Some(p) = there.filter(|_| !cfg!(target_os = "linux") || std::env::var_os("DISPLAY").is_some()) else {
        eprintln!("not tried: no kalka-page (cargo build -p kalka-live) or no screen (xvfb-run)");
        return None;
    };
    let beside = own.with_file_name(name);
    let _ = std::fs::remove_file(&beside);
    std::fs::copy(p, beside).map(|_| ()).ok()
}
/// The canvas starts after the rail and the layers, under the bar.
const STAGE: (f32, f32) = (356.0, 45.0);
/// Three seconds, 160 by 90: red, green then blue, with a tone.
fn clip() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../clip/tests/three.webm")
}
fn calm(h: &mut Harness<Kalka>) {
    h.wait(0.2);
    std::thread::sleep(std::time::Duration::from_millis(100));
    h.until(|k| k.now().canvas.as_ref().is_some_and(|c| !c.is_busy()));
    h.frame()
}
fn wait(h: &mut Harness<Kalka>, seconds: f32) {
    let until = std::time::Instant::now() + std::time::Duration::from_secs_f32(seconds);
    h.until(|_| std::time::Instant::now() > until);
    h.frame()
}
fn colour(h: &mut Harness<Kalka>, x: f32, y: f32) -> [u8; 3] {
    let (w, _, p) = h.pixels().unwrap();
    let at = (y as usize * w as usize + x as usize) * 4;
    [p[at], p[at + 1], p[at + 2]]
}
fn video(h: &Harness<Kalka>) -> Id {
    let e = &h.app.now().edit;
    e.doc.walk(e.body()).find(|i| Painted::of(&e.doc, *i).is_some()).expect("a video is there")
}
fn play(h: &Harness<Kalka>) -> Playback {
    Playback::of(&h.app.now().edit.doc, video(h))
}
/// Presses a place of a track of the picker, from 0 to 1.
fn on_track(h: &mut Harness<Kalka>, name: &str, at: f32) {
    let r: Rect = h.find(name).unwrap();
    let x = r.x + 92.0 + 6.0 + at * 64.0;
    h.click(x, r.center().1);
    h.frame()
}

#[test]
fn a_video_is_placed_cut_and_played() {
    let Some(()) = bring_page() else { return };
    let mut d = kalka_files::blank();
    let home = kalka_files::add_artboard(&mut d, 0, "Home", (0.0, 0.0, 400.0, 300.0));
    d.start_history();
    let mut k = Kalka::new(Arc::new(|| {}));
    k.add(Tab::new(d, None));
    let mut h = Harness::new(k, 1440.0, 900.0);
    if !h.open_gpu() {
        return;
    }
    calm(&mut h);
    let steps = h.app.now().edit.doc.steps();
    let t = h.app.now();
    let r = t.edit.camera.rect_to_view(t.canvas.as_ref().unwrap().rect_of(&t.edit.doc, home).unwrap());
    let (x, y) = r.center();
    h.move_to(STAGE.0 + x, STAGE.1 + y);
    h.event(Event::Files(vec![clip()]));
    h.until(|k| k.now().edit.doc.steps() > steps);
    calm(&mut h);
    let id = video(&h);
    let d = &h.app.now().edit.doc;
    assert_eq!((d.style(id, "width"), d.style(id, "height"), d.layer_name(id).as_str()), ("160px", "90px", "three"));
    let clip = Painted::of(d, id).unwrap();
    assert!(clip_files(&clip.clip).any(|f| h.app.now().files.has(&f)) && clip.play == Playback::default());
    let first = d.style(id, "background-image").to_string();
    assert!(first.starts_with("url(../assets/images/") && first.ends_with(".jpg)"), "{first}");

    // Its picker: the picture looked at, the part that plays, the poster.
    h.app.now_mut().edit.pick([id]);
    calm(&mut h);
    let r = h.find("Video").expect("the fill says what it is");
    h.click(r.x - 14.0, r.center().1);
    h.frame();
    assert!(h.sees("Replace video") && h.sees("Autoplay"));
    for _ in 0..200 {
        if h.sees("Trim") {
            break;
        }
        wait(&mut h, 0.05)
    }
    assert!(h.sees("0 – 3 s"));
    if let Ok(p) = std::env::var("CLIP_SHOT") { wait(&mut h, 0.5); h.shot(&p) }
    on_track(&mut h, "Trim", 0.42);
    on_track(&mut h, "Trim", 0.9);
    let p = play(&h);
    assert!((p.from - 1.3).abs() < 0.11 && (p.to.unwrap() - 2.7).abs() < 0.11, "{p:?}");
    h.click_text("Loop");
    h.frame();
    h.click_text("Show controls");
    h.frame();
    assert_eq!((play(&h).again, play(&h).controls, play(&h).from), (false, true, p.from));
    on_track(&mut h, "Poster frame", 0.5);
    let steps = h.app.now().edit.doc.steps();
    h.click_text("Use this frame");
    h.until(|k| k.now().edit.doc.steps() > steps);
    assert_ne!(h.app.now().edit.doc.style(id, "background-image"), first);
    assert_eq!(Painted::of(&h.app.now().edit.doc, id).unwrap().clip, clip.clip);

    // Played: green, then blue, then back on its first picture, which leads to another screen.
    assert_eq!(h.app.now().edit.doc.artboard_of(id), Some(home));
    let e = &mut h.app.now_mut().edit;
    let end = kalka_files::add_artboard(&mut e.doc, 0, "End", (500.0, 0.0, 400.0, 300.0));
    let to = kalka_proto::links::id_of(&mut e.doc, end);
    write(&mut e.doc, id, &[Reaction::new(On::MediaEnd, vec![Action::to(Do::Navigate, &to)])]);
    e.pick([home]);
    h.click_text("Prototype");
    calm(&mut h);
    h.send(kalka_app::Msg::Do(kalka_app::Command::Play));
    h.until(|k| k.playing().is_some_and(|s| s.is_still() && s.videos().next().is_some_and(|v| v.at > 1.5)));
    let r = h.app.playing().unwrap().rect_of(id).unwrap().0;
    let (x, y) = (r.x + r.w / 2.0, r.y + 45.0 + 20.0);
    let c = colour(&mut h, x, y);
    assert!(c[1] > 200 && c[0] < 60 && c[2] < 60, "{c:?}");
    if let Ok(p) = std::env::var("CLIP_SHOT") { h.shot(&p.replace(".png", "-play.png")) }
    assert!(h.tipped("Pause").is_some() && h.tipped("Unmute").is_some());
    h.until(|k| k.playing().is_some_and(|s| s.player.screen() == end));
    h.until(|k| k.playing().is_some_and(|s| s.is_still() && s.videos().next().is_none()));
}
