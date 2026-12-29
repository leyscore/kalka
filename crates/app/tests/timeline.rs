// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The timeline, by hand in the app.
use kalka_app::{Command, Kalka, Msg, Tab};
use kalka_doc::Id;
use kalka_proto::keys::{self, What};
use kalka_proto::line::Row;
use kalka_proto::motion;
use kalka_proto::ready::{self, Ready};
use kalka_ui::{Harness, Key, Mods};
use std::sync::Arc;

type H = Harness<Kalka>;

fn calm(h: &mut H) {
    h.wait(0.2);
    std::thread::sleep(std::time::Duration::from_millis(130));
    h.until(|k| k.now().canvas.as_ref().is_some_and(|c| !c.is_busy()));
    h.frame()
}
/// A promotion: a card that zooms in, a title that slides, a button that is still.
fn open() -> Option<H> {
    open_with("")
}
/// The same with more in it, on top.
fn open_with(more: &str) -> Option<H> {
    let mut d = kalka_files::blank();
    let board = kalka_files::add_artboard(&mut d, 0, "Promo", (0.0, 0.0, 640.0, 360.0));
    d.set_style(board, "background", "#11132a");
    let ends = "cubic-bezier(0.16, 1, 0.3, 1)";
    d.read_nodes(
        &format!(
            r##"<div data-kalka-name="Card" style="position:absolute;left:64px;top:72px;width:224px;height:216px;border-radius:24px;background:#5a55fa"></div>
<p data-kalka-name="Title" style="position:absolute;margin:0;left:336px;top:104px;width:260px;height:48px;color:#fff;font-size:34px;font-weight:700;animation:kalka-key-opacity-t0v0eo-t600v1el 600ms linear 300ms both, kalka-key-position-t0v60w0eo-t600v0w0el 600ms linear 300ms both;--e:{ends}">New collection</p>
<div data-kalka-name="Button" style="position:absolute;left:336px;top:216px;width:120px;height:40px;border-radius:20px;background:#ffbe32"></div>{more}"##
        ),
        board,
    );
    d.start_history();
    let card = d.layers(board).next()?;
    motion::write(&mut d, card, Some(motion::Motion::new(motion::Preset::Zoom)));
    let mut k = Kalka::new(Arc::new(|| {}));
    k.add(Tab::new(d, None));
    let mut h = Harness::new(k, 1440.0, 900.0);
    if !h.open_gpu() {
        return None;
    }
    calm(&mut h);
    h.click_text("Prototype");
    Some(h)
}
fn pick(h: &mut H, name: &str) -> Id {
    let e = &h.app.now().edit;
    let id = e.doc.walk(e.body()).find(|i| e.doc.layer_name(*i) == name).unwrap();
    h.app.now_mut().edit.pick([id]);
    calm(h);
    id
}
fn see(h: &mut H, name: &str) {
    if let Ok(to) = std::env::var("KALKA_SEE") {
        h.scale = 2.0;
        h.frame();
        calm(h);
        h.shot(&format!("{to}/timeline-{name}.png"));
        h.scale = 1.0;
        h.frame()
    }
}
fn times(h: &H, id: Id, what: What) -> Vec<u32> {
    let all = keys::read(&h.app.now().edit.doc, id).unwrap_or_default();
    all.iter().find(|t| t.what == what).map(|t| t.keys.iter().map(|k| k.at).collect()).unwrap_or_default()
}
fn tip(h: &H, words: &str) -> (f32, f32) {
    h.tipped(words).unwrap_or_else(|| panic!("no {words}")).center()
}

#[test]
fn keys_are_put_dragged_and_taken() {
    let Some(mut h) = open() else { return };
    let title = pick(&mut h, "Title");
    h.click_text("Animate on a timeline");
    calm(&mut h);
    assert!(h.sees("0.00 s") && h.sees("/ 0.90 s") && !h.sees("Rotation"));
    see(&mut h, "open");
    // The key at the end, a little later.
    let (x, y) = tip(&h, "Opacity, key at 0.90 s");
    h.drag((x, y), (x + 60.0, y));
    calm(&mut h);
    let all = times(&h, title, What::Opacity);
    assert!(all[0] == 300 && all[1] > 900 && all[1].is_multiple_of(50), "{all:?}");
    see(&mut h, "dragged");
    // Its keyboard: a step back, then gone. The layer stays.
    h.key(Key::Left, Mods::NONE);
    assert_eq!(times(&h, title, What::Opacity)[1], all[1] - 50);
    h.key(Key::Delete, Mods::NONE);
    assert_eq!(times(&h, title, What::Opacity), [300]);
    h.key(Key::Delete, Mods::NONE);
    assert!(h.app.now().edit.doc.parent(title).is_some());
    for _ in 0..3 {
        h.key(Key::Char('z'), Mods::CMD)
    }
    calm(&mut h);
    assert_eq!(times(&h, title, What::Opacity), [300, 900]);
    // How it goes to the next one.
    let (x, y) = tip(&h, "Position, key at 0.30 s");
    h.click(x, y);
    h.frame();
    let (x, y) = tip(&h, "Spring");
    h.click(x, y);
    calm(&mut h);
    assert!(h.app.now().edit.doc.style(title, "animation").contains("kalka-key-position-t0v60w0es-"));
    see(&mut h, "spring");
    // Its bounce, then a curve bent by its handle.
    let (x, y) = tip(&h, "Spring");
    h.drag((x - 45.0, y + 74.0), (x - 100.0, y + 74.0));
    calm(&mut h);
    let said = |h: &H| h.app.now().edit.doc.style(title, "animation").to_owned();
    assert!(said(&h).contains("kalka-key-position-t0v60w0es0p"), "{}", said(&h));
    let (x, y) = tip(&h, "Smooth");
    h.click(x, y);
    calm(&mut h);
    h.drag((x + 58.0, y - 48.0), (x + 28.0, y - 70.0));
    calm(&mut h);
    assert!(said(&h).contains("kalka-key-position-t0v60w0ec"), "{}", said(&h));
    see(&mut h, "bent");
    // Anything pressed elsewhere has the keyboard back.
    h.click_text("Layers");
    h.key(Key::Esc, Mods::NONE);
    calm(&mut h);
    assert!(h.sees("0.30 s"))
}

#[test]
fn a_value_where_the_playhead_is_becomes_a_key() {
    let Some(mut h) = open() else { return };
    let button = pick(&mut h, "Button");
    h.send(Msg::Do(Command::Timeline));
    calm(&mut h);
    assert!(h.sees("Card") && h.sees("Title"));
    // A property still at first is there when it is asked for, with a key that says what it is.
    let add = |h: &mut H, name: &str| {
        h.click_text("Add a property");
        calm(h);
        if name == "Color" {
            see(h, "add")
        }
        let at = h.find_all(name).into_iter().max_by(|a, b| a.y.total_cmp(&b.y)).unwrap().center();
        h.click(at.0, at.1);
        calm(h)
    };
    add(&mut h, "Color");
    assert!(h.app.now().edit.doc.style(button, "animation").contains("kalka-key-fill-t0v255w190w50w1e"));
    let square = tip(&h, "#ffbe32");
    h.click(square.0, square.1);
    calm(&mut h);
    see(&mut h, "color");
    // What the picker does is a key, painted at once.
    h.click_text("FFBE32");
    h.type_text("ff0000");
    h.key(Key::Enter, Mods::NONE);
    calm(&mut h);
    assert!(h.app.now().edit.doc.style(button, "animation").contains("kalka-key-fill-t0v255w0w0w1e"));
    // The timeline draws on a thread of its own: `calm` does not know of it.
    let mut red = 0;
    for _ in 0..100 {
        red = h.pixels().unwrap().2.chunks_exact(4).filter(|p| p[0] == 255 && p[1] == 0 && p[2] == 0).count();
        if red > 3000 {
            break;
        }
        calm(&mut h)
    }
    assert!(red > 3000, "{red} red points");
    h.key(Key::Esc, Mods::NONE);
    calm(&mut h);
    add(&mut h, "Rotation");
    let field = |h: &H, name: &str| h.find_all(name).into_iter().max_by(|a, b| a.y.total_cmp(&b.y)).unwrap();
    let r = field(&h, "Rotation");
    // The value is on the same line, the field before its unit.
    let unit = h.find_all("°").into_iter().find(|u| (u.center().1 - r.center().1).abs() < 8.0).unwrap();
    h.click(unit.x - 20.0, r.center().1);
    h.type_text("90");
    h.key(Key::Enter, Mods::NONE);
    calm(&mut h);
    assert_eq!(times(&h, button, What::Rotation), [0]);
    see(&mut h, "value");
    let was = h.pixels().unwrap().2;
    // Turned on the canvas while the document only has its animation.
    assert_eq!(h.app.now().edit.doc.style(button, "rotate"), "");
    h.key(Key::Char('z'), Mods::CMD);
    calm(&mut h);
    assert!(was != h.pixels().unwrap().2)
}

#[test]
fn a_preset_is_moved_whole_and_plays() {
    let Some(mut h) = open() else { return };
    let card = pick(&mut h, "Card");
    h.send(Msg::Do(Command::Timeline));
    calm(&mut h);
    let bar = h.find_all("Zoom").into_iter().max_by(|a, b| a.y.total_cmp(&b.y)).unwrap().center();
    h.drag(bar, (bar.0 + 80.0, bar.1));
    calm(&mut h);
    let m = motion::read(&h.app.now().edit.doc, card).unwrap();
    assert!(m.preset == motion::Preset::Zoom && m.delay > 0.0 && m.delay % 50.0 == 0.0, "{m:?}");
    see(&mut h, "moved");
    h.key(Key::Space, Mods::NONE);
    h.wait(0.4);
    std::thread::sleep(std::time::Duration::from_millis(400));
    h.frame();
    h.wait(0.05);
    see(&mut h, "playing");
    assert!(h.tipped("Pause").is_some());
    h.wait(3.0);
    h.frame();
    assert!(h.tipped("Pause").is_none(), "it stops at the end")
}

#[test]
fn it_fits_a_small_window_and_the_longest_words() {
    let Some(mut h) = open() else { return };
    h.app.own.prefs.set(|p| p.language = "fr".into());
    pick(&mut h, "Title");
    h.frame();
    h.click_text("Animer sur une ligne de temps");
    calm(&mut h);
    see(&mut h, "french");
    h.size = (900.0, 560.0);
    h.light = true;
    calm(&mut h);
    assert!(h.sees("Position") && h.tipped("Fermer la ligne de temps").is_some());
    see(&mut h, "small");
}

/// What an agent writes: classes, `@keyframes`, a delay on each layer. It opens as keys, and plays.
const WRITTEN: &str = r##"<style>@keyframes rise { from { opacity: 0; transform: translateY(40px) rotate(-8deg) } to { opacity: 1; transform: none } }
@keyframes float { 0%, 100% { transform: translateY(0) } 50% { transform: translateY(-24px) } }
@keyframes glow { from { background-color: #5a55fa; border-radius: 8px; box-shadow: none } to { background-color: rgb(255, 90, 80); border-radius: 60px; box-shadow: 0px 15px 30px rgba(0, 0, 0, 0.3) } }
@keyframes wide { from { width: 60px; height: 40px } to { width: 200px; height: 80px } }
@keyframes open { from { letter-spacing: 0px; color: #ffffff } to { letter-spacing: 6px; color: #ffbe32 } }
@keyframes tilt { from { transform: perspective(800px) rotateX(50deg) rotateY(-30deg) } to { transform: none } }
@keyframes draw { from { stroke-dashoffset: 300px } to { stroke-dashoffset: 0px } }
@keyframes wipe { from { clip-path: inset(0 100% 0 0) } to { clip-path: inset(0) } }</style>
<div class="rise" data-kalka-name="First" style="position:absolute;left:30px;top:40px;width:80px;height:80px;background:#ffffff"></div>
<div class="rise" data-kalka-name="Second" style="position:absolute;left:130px;top:40px;width:80px;height:80px;background:#ffffff;animation-delay:200ms"></div>
<div data-kalka-name="Float" style="position:absolute;left:240px;top:60px;width:60px;height:60px;border-radius:30px;background:#ffbe32;animation:float 1.6s ease-in-out infinite"></div>
<div data-kalka-name="Glow" style="position:absolute;left:340px;top:40px;width:120px;height:120px;animation:glow 800ms cubic-bezier(0.4, 0, 0.2, 1) both"></div>
<div data-kalka-name="Wide" style="position:absolute;left:30px;top:180px;background:#36c98f;animation:wide 800ms linear both"></div>
<p data-kalka-name="Open" style="position:absolute;margin:0;left:260px;top:190px;width:340px;font-size:30px;font-weight:700;animation:open 800ms linear both">Letters</p>
<div data-kalka-name="Tilt" style="position:absolute;left:490px;top:40px;width:120px;height:120px;background:#5a55fa;animation:tilt 800ms linear both"></div>
<svg data-kalka-name="Line" style="position:absolute;left:30px;top:290px;width:300px;height:20px;overflow:visible;stroke-dasharray:300px 300px;animation:draw 800ms linear both" viewBox="0 0 300 20"><path d="M0 10 L300 10" stroke="#ff7a59" stroke-width="6" fill="none"/></svg>
<div data-kalka-name="Wipe" style="position:absolute;left:400px;top:270px;width:200px;height:50px;background:#ffffff;animation:wipe 700ms ease 100ms both"></div>"##;

#[test]
fn css_written_by_hand_opens_as_keys() {
    let mut d = kalka_files::blank();
    let board = kalka_files::add_artboard(&mut d, 0, "Promo", (0.0, 0.0, 640.0, 360.0));
    d.set_style(board, "background", "#11132a");
    d.set_sheet("styles/classes.css", ".rise { animation: rise 800ms cubic-bezier(0.16, 1, 0.3, 1) both }");
    d.read_nodes(WRITTEN, board);
    d.start_history();
    let mut k = Kalka::new(Arc::new(|| {}));
    k.add(Tab::new(d, None));
    let mut h = Harness::new(k, 1440.0, 900.0);
    if !h.open_gpu() {
        return;
    }
    calm(&mut h);
    let id = pick(&mut h, "Second");
    h.send(Msg::Do(Command::Timeline));
    calm(&mut h);
    see(&mut h, "css");
    assert!(h.tipped("Opacity, key at 0.20 s").is_some() && h.tipped("Rotation, key at 1.00 s").is_some());
    // The file is as it was until a key moves.
    assert_eq!(h.app.now().edit.doc.style(id, "animation"), "");
    let (x, y) = tip(&h, "Opacity, key at 1.00 s");
    h.drag((x, y), (x - 40.0, y));
    calm(&mut h);
    assert!(times(&h, id, What::Opacity)[1] < 1000 && times(&h, id, What::Rotation) == [200, 1000]);
    h.key(Key::Char('z'), Mods::CMD);
    calm(&mut h);
    assert_eq!(h.app.now().edit.doc.style(id, "animation-delay"), "200ms");
    h.key(Key::Home, Mods::NONE);
    for _ in 0..8 {
        h.key(Key::Right, Mods::NONE)
    }
    calm(&mut h);
    see(&mut h, "css-half");
    // One that keys cannot say is moved whole, and stays what it was.
    let wipe = pick(&mut h, "Wipe");
    let bar = h.find("wipe").unwrap().center();
    h.drag(bar, (bar.0 + 40.0, bar.1));
    calm(&mut h);
    let said = h.app.now().edit.doc.style(wipe, "animation").to_owned();
    assert!(said.starts_with("wipe 700ms ease ") && !said.contains(" 100ms"), "{said}")
}

/// A way to come, one to go on and one to leave, from the tiles of the panel.
#[test]
fn a_layer_comes_goes_on_and_leaves() {
    let Some(mut h) = open() else { return };
    let card = pick(&mut h, "Card");
    h.click_text("Animate on a timeline");
    calm(&mut h);
    h.click_text("Loop");
    h.wait(0.3);
    h.click_text("Float");
    calm(&mut h);
    let read = |h: &H, id: Id| keys::read(&h.app.now().edit.doc, id).unwrap_or_default();
    assert!(Ready::Float.is_on(&read(&h, card)));
    h.click_text("Exit");
    h.wait(0.3);
    h.click_text("Shrink");
    calm(&mut h);
    let all = read(&h, card);
    assert!(Ready::Float.is_on(&all) && ready::leaving(&all).is_some_and(|x| x.0 == Ready::Shrink) && ready::coming(&all) == Some(motion::Preset::Zoom));
    see(&mut h, "parts");
    // Another entrance, and the rest stays.
    h.click_text("Entrance");
    h.wait(0.3);
    h.click_text("Appear");
    calm(&mut h);
    let all = read(&h, card);
    assert!(Ready::Float.is_on(&all) && ready::coming(&all) == Some(motion::Preset::Appear) && ready::leaving(&all).is_some());
    see(&mut h, "entrance");
    // All of it is one step each.
    h.key(Key::Char('z'), Mods::CMD);
    h.key(Key::Char('z'), Mods::CMD);
    h.key(Key::Char('z'), Mods::CMD);
    assert_eq!(motion::read(&h.app.now().edit.doc, card).unwrap().preset, motion::Preset::Zoom)
}

#[test]
fn several_layers_start_one_after_the_other() {
    let Some(mut h) = open() else { return };
    let all = ["Card", "Title", "Button"].map(|n| pick(&mut h, n));
    h.app.now_mut().edit.pick(all);
    calm(&mut h);
    h.click_text("Slide");
    calm(&mut h);
    let starts = |h: &H| all.map(|i| Row::read(&h.app.now().edit.doc, i, None).span.unwrap().start);
    assert_eq!(starts(&h), [0; 3]);
    let field = h.find("ms").unwrap();
    h.click(field.x - 40.0, field.center().1);
    h.type_text("120");
    h.key(Key::Enter, Mods::NONE);
    calm(&mut h);
    assert_eq!(starts(&h), [0, 120, 240]);
    see(&mut h, "stagger")
}

#[test]
fn a_gesture_is_recorded_on_the_canvas() {
    let Some(mut h) = open() else { return };
    let button = pick(&mut h, "Button");
    h.click_text("Animate on a timeline");
    calm(&mut h);
    let place = h.app.now().edit.doc.style(button, "left").to_string();
    let (x, y) = tip(&h, "Record a gesture: drag the layer");
    h.click(x, y);
    h.frame();
    see(&mut h, "armed");
    let t = h.app.now();
    let r = t.edit.camera.rect_to_view(t.canvas.as_ref().unwrap().rect_of(&t.edit.doc, button).unwrap());
    let (x, y, zoom) = (356.0 + r.x + r.w / 2.0, 53.0 + r.y + r.h / 2.0, t.edit.camera.zoom);
    h.move_to(x, y);
    // Just inside its left side: it is not there any more once it has gone to the right.
    let left = |h: &mut H| {
        let k = h.scale;
        let (w, _, p) = h.pixels().unwrap();
        let i = (((y * k) as usize) * w as usize + ((x - r.w * 0.45) * k) as usize) * 4;
        [p[i], p[i + 1], p[i + 2]]
    };
    let at_rest = left(&mut h);
    h.event(kalka_ui::Event::Down(kalka_ui::Button::Left));
    for i in 1..=40 {
        let v = i as f32 / 40.0;
        h.wait(0.02);
        h.move_to(x + 100.0 * v * zoom, y - 60.0 * (v * 6.0).sin() * zoom)
    }
    see(&mut h, "recording");
    calm(&mut h);
    assert_ne!(left(&mut h), at_rest, "the layer follows the hand");
    h.event(kalka_ui::Event::Up(kalka_ui::Button::Left));
    calm(&mut h);
    let all = keys::read(&h.app.now().edit.doc, button).unwrap();
    let t = all.iter().find(|t| t.what == What::Position).unwrap();
    let last = t.keys.last().unwrap();
    assert!((4..=24).contains(&t.keys.len()) && last.at >= 700 && (last.v[0] - 100.0).abs() < 2.0, "{t:?}");
    // The layer itself did not move.
    assert_eq!(h.app.now().edit.doc.style(button, "left"), place);
    see(&mut h, "recorded");
    h.key(Key::Char('z'), Mods::CMD);
    assert_eq!(keys::read(&h.app.now().edit.doc, button), None)
}

#[test]
fn a_title_comes_letter_by_letter() {
    let Some(mut h) = open() else { return };
    let id = pick(&mut h, "Title");
    h.click_text("Slide");
    calm(&mut h);
    h.click_text("Animate on a timeline");
    calm(&mut h);
    let whole = Row::read(&h.app.now().edit.doc, id, None);
    h.click_text("Letters");
    calm(&mut h);
    let row = Row::read(&h.app.now().edit.doc, id, None);
    // « New collection » is thirteen letters.
    assert_eq!((row.span.clone(), row.tail), (whole.span.clone(), 12 * 30));
    // On the ruler, over its bar.
    let bar = h.find_all("Slide").into_iter().max_by(|a, b| a.y.total_cmp(&b.y)).unwrap();
    h.click(bar.x + 32.0, bar.center().1 - 30.0);
    calm(&mut h);
    for _ in 0..3 {
        calm(&mut h)
    }
    // The first are there and the last are not yet.
    let (w, _, p) = h.pixels().unwrap();
    let lit = |from: usize| (240..300).flat_map(|y| (from..from + 60).map(move |x| (y * w as usize + x) * 4)).filter(|i| p[*i] > 160).count();
    assert!(lit(766) > 200 && lit(950) < 20, "{} {}", lit(766), lit(950));
    see(&mut h, "letters");
    h.click_text("Words");
    calm(&mut h);
    assert_eq!(Row::read(&h.app.now().edit.doc, id, None).tail, 80);
    see(&mut h, "words");
    h.click_text("Whole text");
    calm(&mut h);
    assert_eq!(Row::read(&h.app.now().edit.doc, id, None), whole)
}

#[test]
fn a_layer_follows_a_drawn_path() {
    let Some(mut h) = open_with(r##"<svg data-kalka-name="Wave" viewBox="0 0 400 120" style="position:absolute;left:100px;top:180px;width:400px;height:120px"><path d="M0 60C100 -60 100 180 200 60S300 180 400 60" fill="none" stroke="#7b83ff" stroke-width="2"/></svg>"##) else { return };
    let button = pick(&mut h, "Button");
    h.click_text("Animate on a timeline");
    calm(&mut h);
    h.click_text("Add a property");
    calm(&mut h);
    see(&mut h, "paths");
    let wave = h.find_all("Wave").into_iter().max_by(|a, b| a.x.total_cmp(&b.x)).unwrap().center();
    h.click(wave.0, wave.1);
    calm(&mut h);
    let all = keys::read(&h.app.now().edit.doc, button).unwrap();
    let t = all.iter().find(|t| t.what == What::Position).unwrap();
    // Its middle is at 396, 236 on the screen: from one end of the wave to the other.
    let ends = [t.keys[0], *t.keys.last().unwrap()].map(|k| (k.at, k.v[0], k.v[1]));
    assert_eq!(ends, [(0, -296.0, 4.0), (2000, 104.0, 4.0)]);
    // On the ruler, over its row.
    let row = h.find_all("Button").into_iter().max_by(|a, b| a.y.total_cmp(&b.y)).unwrap();
    h.click(row.x + 440.0, row.center().1 - 30.0);
    for _ in 0..3 {
        calm(&mut h)
    }
    see(&mut h, "along")
}
