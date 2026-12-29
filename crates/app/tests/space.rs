// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Layers tilted out of the page and objects in three dimensions, used as a person does.
//! With `KALKA_SHOTS=folder` it takes pictures, and `KALKA_MODEL=file` is the object they show.
use kalka_app::{Command, Kalka, Msg, Tab};
use kalka_doc::{Id, name};
use kalka_edit::Sight;
use kalka_prefs::Theme;
use kalka_ui::{Harness, Key, Mods};
use std::path::{Path, PathBuf};
use std::sync::Arc;

struct Desk {
    h: Harness<Kalka>,
}
const CARD: &str = "<div data-kalka-name='Card' style='position:absolute;left:120px;top:90px;width:320px;height:200px;background:linear-gradient(135deg,#ff7a59,#c2347f);border-radius:20px'>\
<div data-kalka-name='One' style='position:absolute;left:200px;top:120px;width:80px;height:50px;border-radius:10px;background:#ffffff'></div></div>";
/// `None` without a graphics card.
fn desk(inside: &str, size: (f32, f32)) -> Option<Desk> {
    let mut d = kalka_files::blank();
    let board = kalka_files::add_artboard(&mut d, 0, "Home", (0.0, 0.0, 560.0, 620.0));
    d.read_nodes(inside, board);
    d.start_history();
    let mut k = Kalka::new(Arc::new(|| {}));
    k.add(Tab::new(d, None));
    let mut h = Harness::new(k, size.0, size.1);
    h.open_gpu().then_some(Desk { h })
}
fn opens(at: &Path) -> Option<Desk> {
    let (d, f) = kalka_files::open(at).unwrap();
    let mut k = Kalka::new(Arc::new(|| {}));
    let mut tab = Tab::new(d, Some(f));
    tab.path = Some(at.into());
    k.add(tab);
    let mut h = Harness::new(k, 1440.0, 900.0);
    h.open_gpu().then_some(Desk { h })
}
impl Desk {
    fn calm(&mut self) {
        for _ in 0..2 {
            self.h.wait(0.3);
            std::thread::sleep(std::time::Duration::from_millis(60));
            self.h.until(|k| k.now().canvas.as_ref().is_some_and(|c| !c.is_busy()));
            self.h.frame()
        }
    }
    fn named(&self, name: &str) -> Id {
        let e = &self.h.app.now().edit;
        e.doc.walk(e.body()).find(|i| e.doc.is_layer(*i) && e.doc.layer_name(*i) == name).unwrap_or_else(|| panic!("no layer {name}"))
    }
    fn pick(&mut self, name: &str) {
        self.calm();
        let id = self.named(name);
        self.h.app.now_mut().edit.pick(vec![id]);
        self.calm()
    }
    fn style(&self, name: &str, what: &str) -> String {
        self.h.app.now().edit.doc.style(self.named(name), what).into()
    }
    fn tip(&mut self, words: &str) {
        let r = self.h.tipped(words).unwrap_or_else(|| panic!("no button says {words}"));
        let (x, y) = r.center();
        self.h.click(x, y);
        self.calm()
    }
    fn undo(&mut self) {
        self.h.app.now_mut().edit.undo();
        self.calm()
    }
    fn shot(&mut self, name: &str) {
        if let Ok(to) = std::env::var("KALKA_SHOTS") {
            self.calm();
            self.h.shot(&format!("{to}/{name}.png"))
        }
    }
    /// The object in the document, waited for.
    fn object(&mut self) -> Id {
        fn find(k: &Kalka) -> Option<Id> {
            let e = &k.now().edit;
            e.doc.walk(e.body()).find(|i| !e.doc.attr(*i, name::KALKA_SOLID).is_empty())
        }
        self.h.until(|k| find(k).is_some());
        self.calm();
        find(&self.h.app).unwrap()
    }
    fn attr(&self, id: Id, n: kalka_doc::Name) -> String {
        self.h.app.now().edit.doc.attr(id, n).into()
    }
    /// Waits for the film of an object, which takes longer than anything else here.
    fn film(&mut self, id: Id) -> String {
        for _ in 0..9000 {
            if self.attr(id, name::SRC).ends_with(".webp") {
                break;
            }
            kalka_ui::App::woken(&mut self.h.app, &mut self.h.host.cx());
            self.h.wait(0.02);
            std::thread::sleep(std::time::Duration::from_millis(20))
        }
        self.calm();
        let src = self.attr(id, name::SRC);
        assert!(src.ends_with(".webp"), "{src}");
        src
    }
    /// Waits until the picture of the object is another one.
    fn redrawn(&mut self, id: Id, was: &str) -> String {
        self.h.until(|k| k.now().edit.doc.attr(id, name::SRC) != was && !k.now().edit.doc.is_editing());
        self.calm();
        self.attr(id, name::SRC)
    }
    fn middle(&self, id: Id) -> (f32, f32) {
        let t = self.h.app.now();
        let at = t.edit.camera.rect_to_view(t.canvas.as_ref().unwrap().rect_of(&t.edit.doc, id).unwrap()).center();
        let o = kalka_app::Spots::of(&self.h.app, self.h.size).stage;
        (o.x + at.0, o.y + at.1)
    }
}
fn folder(name: &str) -> PathBuf {
    let to = std::env::temp_dir().join(format!("kalka-space-{name}-{}", std::process::id()));
    std::fs::create_dir_all(&to).unwrap();
    to
}
fn opened(d: &mut Desk) -> Id {
    d.h.send(Msg::Do(Command::InsertSolid));
    d.calm();
    d.tip("Knot");
    d.object()
}

#[test]
fn a_layer_tilts_on_the_canvas_and_lies_flat_again() {
    let Some(mut d) = desk(CARD, (1440.0, 900.0)) else { return };
    d.pick("Card");
    d.tip("Tilt in 3D");
    let first = d.style("Card", "transform");
    assert!(first.starts_with("perspective(") && first.contains("rotateX(12deg)") && first.contains("rotateY(-24deg)"), "{first}");
    d.shot("tilt-turning");
    let m = d.middle(d.named("Card"));
    d.h.drag(m, (m.0 + 60.0, m.1));
    d.calm();
    let turned = d.style("Card", "transform");
    assert!(turned.contains("rotateX(12deg)") && turned.contains("rotateY(6deg)"), "{turned}");
    assert_eq!(d.style("Card", "left"), "120px");
    // The whole drag is one step.
    d.undo();
    assert_eq!(d.style("Card", "transform"), first);
    d.h.key(Key::Right, Mods::SHIFT);
    d.calm();
    assert!(d.style("Card", "transform").contains("rotateY(-9deg)"));
    d.h.key(Key::Esc, Mods::NONE);
    // What is inside is picked where it is seen.
    let inside = d.named("One");
    d.h.app.now_mut().edit.pick(vec![]);
    d.calm();
    let m = d.middle(inside);
    d.h.double_click(m.0, m.1);
    d.calm();
    assert_eq!(d.h.app.now().edit.picked(), [inside]);
    d.pick("Card");
    d.tip("Lay flat");
    assert_eq!(d.style("Card", "transform"), "");
}

#[test]
fn an_object_is_placed_turned_and_taken_back() {
    let Some(mut d) = desk(CARD, (1440.0, 900.0)) else { return };
    d.pick("Card");
    let o = opened(&mut d);
    let first = d.attr(o, name::SRC);
    assert!(first.starts_with("../assets/images/"));
    assert!(d.h.sees("3D object") && !d.h.sees("Fill image"));
    let m = d.middle(o);
    d.h.double_click(m.0, m.1);
    d.h.drag(m, (m.0 + 80.0, m.1 - 40.0));
    let second = d.redrawn(o, &first);
    let said = d.attr(o, name::KALKA_SOLID);
    assert_ne!(first, second);
    assert_eq!(d.style("Knot", "width"), "320px");
    // One step takes back the turn and its picture, one more the object.
    d.undo();
    assert_eq!(d.attr(o, name::SRC), first);
    d.h.app.now_mut().edit.redo();
    d.calm();
    assert_eq!((d.attr(o, name::SRC), d.attr(o, name::KALKA_SOLID)), (second.clone(), said));
    d.undo();
    d.undo();
    let e = &d.h.app.now().edit;
    assert!(e.doc.walk(e.body()).all(|i| i != o));
}

#[test]
fn an_object_that_grows_is_drawn_again() {
    let Some(mut d) = desk(CARD, (1440.0, 900.0)) else { return };
    d.pick("Card");
    let o = opened(&mut d);
    let was = d.attr(o, name::SRC);
    d.h.app.now_mut().edit.pick(vec![o]);
    d.calm();
    let steps = d.h.app.now().edit.doc.steps();
    let r = d.h.find("320").unwrap();
    d.h.click(r.center().0, r.center().1);
    d.h.type_text("500");
    d.h.key(Key::Enter, Mods::NONE);
    d.redrawn(o, &was);
    assert_eq!(d.h.app.now().edit.doc.steps(), steps + 1);
}

#[test]
fn a_file_is_dropped_kept_and_refused_with_reasons() {
    let from = folder("drop");
    let to = from.join("Kept.kalka");
    let mut doc = kalka_files::blank();
    kalka_files::add_artboard(&mut doc, 0, "Home", (0.0, 0.0, 560.0, 620.0));
    let copy = kalka_files::Copier::default().copy(&doc);
    kalka_files::Folder::default().save_as(&copy, &Default::default(), &to).unwrap();
    let Some(mut d) = opens(&to) else { return };
    std::fs::write(from.join("Roof.obj"), "v 0 0 0\nv 1 0 0\nv 0 1 0\nv 0 0 1\nf 1 3 2\nf 1 2 4\nf 1 4 3\nf 2 3 4\n").unwrap();
    std::fs::write(from.join("Broken.glb"), b"glTF\x02\0\0\0\xff\xff").unwrap();
    d.calm();
    d.h.move_to(700.0, 420.0);
    d.h.event(kalka_ui::Event::Files(vec![from.join("Broken.glb")]));
    d.h.until(|k| k.notice.is_some());
    assert_eq!(d.h.app.notice.as_deref(), Some("This 3D file cannot be read"));
    d.h.event(kalka_ui::Event::Files(vec![from.join("Roof.obj")]));
    let o = d.object();
    assert_eq!(o, d.named("Roof"));
    let look = d.attr(o, name::SRC);
    // Saved and opened again, the object is still there to be turned.
    d.h.key(Key::Char('s'), Mods::CMD);
    d.h.until(|k| k.now().edit.doc.is_saved() && !k.is_saving());
    let Some(mut d) = opens(&to) else { return };
    d.pick("Roof");
    let o = d.object();
    assert_eq!(d.attr(o, name::SRC), look);
    d.tip("Turn on the canvas");
    d.h.key(Key::Right, Mods::SHIFT);
    d.redrawn(o, &look);
    std::fs::remove_dir_all(&from).ok();
}

#[test]
fn an_object_stays_where_it_is_let_go_in_a_page() {
    // A plain block, whose text flows.
    let page = "<div data-kalka-name='Block' style='position:relative;height:600px'><p style='margin:0'>Hello</p></div>";
    let Some(mut d) = desk(page, (1440.0, 900.0)) else { return };
    let from = folder("page");
    std::fs::write(from.join("Roof.obj"), "v 0 0 0\nv 1 0 0\nv 0 1 0\nv 0 0 1\nf 1 3 2\nf 1 2 4\nf 1 4 3\nf 2 3 4\n").unwrap();
    d.calm();
    let m = d.middle(d.named("Block"));
    d.h.move_to(m.0 + 30.0, m.1 + 20.0);
    d.h.event(kalka_ui::Event::Files(vec![from.join("Roof.obj")]));
    let o = d.object();
    let at = d.middle(o);
    assert!((at.0 - m.0 - 30.0).abs() < 1.5 && (at.1 - m.1 - 20.0).abs() < 1.5, "{at:?} {m:?}");
    std::fs::remove_dir_all(&from).ok();
}

#[test]
fn a_tilted_layer_keeps_its_numbers() {
    let inside = "<div data-kalka-name='Turned' style='position:absolute;left:60px;top:230px;transform:rotate(-6deg)'><div data-kalka-name='Tin' style='position:relative;height:200px;width:auto'><div style='width:320px;height:10px'></div></div></div>";
    let Some(mut d) = desk(inside, (1440.0, 900.0)) else { return };
    d.pick("Tin");
    d.tip("Tilt in 3D");
    let (e, c) = (&d.h.app.now().edit, d.h.app.now().canvas.as_ref().unwrap());
    let r = c.frame_of(&e.doc, d.named("Tin")).unwrap().r;
    assert_eq!((r.w, r.h), (320.0, 200.0));
}

/// A square that goes from left to right in half a second, its numbers in another file.
fn mover() -> &'static str {
    r#"{"asset":{"version":"2.0"},"buffers":[{"uri":"mover.bin","byteLength":104}],"bufferViews":[{"buffer":0,"byteOffset":0,"byteLength":72},{"buffer":0,"byteOffset":72,"byteLength":8},{"buffer":0,"byteOffset":80,"byteLength":24}],
    "accessors":[{"bufferView":0,"componentType":5126,"count":6,"type":"VEC3"},{"bufferView":1,"componentType":5126,"count":2,"type":"SCALAR"},{"bufferView":2,"componentType":5126,"count":2,"type":"VEC3"}],
    "scenes":[{"nodes":[0]}],"nodes":[{"mesh":0}],"materials":[{"pbrMetallicRoughness":{"baseColorFactor":[1,0,0,1]},"extensions":{"KHR_materials_unlit":{}}}],
    "meshes":[{"primitives":[{"attributes":{"POSITION":0},"material":0}]}],
    "animations":[{"name":"Slide","samplers":[{"input":1,"output":2}],"channels":[{"sampler":0,"target":{"node":0,"path":"translation"}}]}]}"#
}
fn mover_bin() -> Vec<u8> {
    [0., 0., 0., 1., 0., 0., 1., 1., 0., 0., 0., 0., 1., 1., 0., 0., 1., 0., 0., 0.5, 0., 0., 0., 3., 0., 0.].iter().flat_map(|v: &f32| v.to_le_bytes()).collect()
}
/// How far to the right what is red goes on screen, now.
fn red(d: &mut Desk) -> Option<f32> {
    let (w, _, px) = d.h.pixels().unwrap();
    let at: Vec<f32> = px.chunks(4).enumerate().filter(|(_, p)| p[0] > 200 && p[1] < 60 && p[2] < 60).map(|(i, _)| (i as u32 % w) as f32).collect();
    (!at.is_empty()).then(|| at.iter().sum::<f32>() / at.len() as f32)
}
/// The places it goes through in a while.
fn goes(d: &mut Desk) -> Vec<f32> {
    // A preview that has just been opened has its first picture to read.
    for _ in 0..50 {
        if red(d).is_some() {
            break;
        }
        std::thread::sleep(std::time::Duration::from_millis(20));
        d.h.wait(0.02);
        d.h.frame()
    }
    let mut all = vec![];
    for _ in 0..24 {
        std::thread::sleep(std::time::Duration::from_millis(25));
        d.h.wait(0.025);
        d.h.frame();
        all.push(red(d).expect("it never leaves"))
    }
    all
}
fn wide(all: &[f32]) -> f32 {
    all.iter().fold(f32::MIN, |a, b| a.max(*b)) - all.iter().fold(f32::MAX, |a, b| a.min(*b))
}

#[test]
fn a_file_that_moves_plays_on_the_canvas_and_in_the_preview() {
    let Some(mut d) = desk("", (1440.0, 900.0)) else { return };
    let from = folder("moves");
    std::fs::write(from.join("Mover.gltf"), mover()).unwrap();
    std::fs::write(from.join("mover.bin"), mover_bin()).unwrap();
    d.calm();
    let m = d.middle(d.named("Home"));
    d.h.move_to(m.0, m.1);
    d.h.event(kalka_ui::Event::Files(vec![from.join("Mover.gltf")]));
    let o = d.object();
    let filmed = |k: &Kalka| k.now().edit.doc.attr(o, name::SRC).ends_with(".webp");
    let film = d.film(o);
    let all = goes(&mut d);
    assert!(wide(&all) > 60.0, "{all:?}");
    // Its film came in the step that placed it.
    d.undo();
    assert!(!d.h.app.now().edit.doc.has(o) || d.h.app.now().edit.doc.artboard_of(o).is_none());
    d.h.app.now_mut().edit.redo();
    d.calm();
    assert_eq!(d.attr(o, name::SRC), film);
    // Another pace: it goes on moving meanwhile.
    d.h.app.now_mut().edit.pick(vec![o]);
    d.calm();
    let r = d.h.tipped("Speed").expect("a pace");
    d.h.click(r.x + 12.0, r.center().1);
    d.h.key(Key::Char('a'), Mods::CMD);
    d.h.type_text("50");
    d.h.key(Key::Enter, Mods::NONE);
    assert!(filmed(&d.h.app));
    let slow = d.redrawn(o, &film);
    assert!(slow.ends_with(".webp") && d.attr(o, name::KALKA_SOLID).contains("\"speed\":0.5"));
    // The playhead of the timeline holds it where it is at that time, forth and back.
    d.h.send(Msg::Do(Command::Timeline));
    d.calm();
    d.h.click_text("0.00 s");
    let mut steps = |key, n: usize| {
        (0..n).for_each(|_| d.h.key(key, Mods::NONE));
        let all = goes(&mut d);
        assert!(wide(&all[12..]) < 1.0, "it stays there: {all:?}");
        all[12]
    };
    let (early, late) = (steps(Key::Right, 2), steps(Key::Right, 12));
    assert!(late > early + 60.0, "{early} {late}");
    assert!((steps(Key::Left, 12) - early).abs() < 1.0);
    d.shot("held");
    d.h.send(Msg::Do(Command::Timeline));
    d.h.send(Msg::Do(Command::Play));
    d.calm();
    let all = goes(&mut d);
    assert!(wide(&all) > 40.0, "{all:?}");
    std::fs::remove_dir_all(&from).ok();
}

#[test]
fn a_shape_turns_about_itself_until_told_not_to() {
    let Some(mut d) = desk(CARD, (1440.0, 900.0)) else { return };
    let o = opened(&mut d);
    d.h.app.now_mut().edit.pick(vec![o]);
    d.calm();
    let still = d.attr(o, name::SRC);
    assert!(still.ends_with(".png"));
    assert!(d.h.find("Remove background").is_none(), "what is drawn again is not retouched");
    let r = d.h.find("Animation").expect("a line for it");
    d.h.click(r.right() + 40.0, r.center().1);
    d.h.click_text("Spins");
    d.film(o);
    d.shot("turns");
    d.undo();
    assert_eq!((d.attr(o, name::SRC), d.attr(o, name::KALKA_SOLID).contains("motion")), (still, false))
}

#[test]
fn pictures_of_it() {
    if std::env::var("KALKA_SHOTS").is_err() {
        return;
    }
    let model = std::env::var("KALKA_MODEL").ok();
    for (end, theme) in [("light", Theme::Light), ("dark", Theme::Dark)] {
        let Some(mut d) = desk(CARD, (1440.0, 900.0)) else { return };
        d.h.app.own.prefs.set(|p| (p.theme, p.language) = (theme, "fr".into()));
        d.h.scale = 2.0;
        d.pick("Card");
        d.h.send(Msg::Do(Command::InsertSolid));
        let start = std::time::Instant::now();
        d.h.until(|_| start.elapsed().as_millis() > 1500);
        d.shot(&format!("sheet-{end}"));
        d.h.key(Key::Esc, Mods::NONE);
        match &model {
            Some(m) => {
                d.h.move_to(700.0, 520.0);
                d.h.event(kalka_ui::Event::Files(vec![m.into()]))
            }
            None => d.tip("Nœud"),
        }
        let o = d.object();
        d.h.app.now_mut().edit.pick(vec![o]);
        d.shot(&format!("object-{end}"));
        d.pick("Card");
        d.tip("Incliner en 3D");
        d.shot(&format!("tilted-{end}"))
    }
}
