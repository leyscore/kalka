// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Pages painted by their worker before the window asks, and by several workers.
use kalka_canvas::{Camera, Canvas};
use kalka_doc::{Doc, Id};
use kalka_gfx::{Color, Gpu, Scene, Text};
use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::time::{Duration, Instant};

const SIZE: (f32, f32) = (300.0, 200.0);

/// `n` artboards of 100 by 80 in rows of 5, each in a colour of its own.
fn doc(n: usize) -> (Doc, Id) {
    let mut d = Doc::new();
    let all: String = (0..n)
        .map(|i| {
            let c = 40 + i * 12;
            format!("<div style='width:100px;height:80px;background:rgb({c},90,200)'><p>{i}</p></div>")
        })
        .collect();
    let (body, read) = d.read_page(&format!("<html><body>{all}</body></html>"));
    d.read_in_page(kalka_doc::Page { id: "p".into(), name: "Page".into(), file: "pages/p.html".into(), body, head: read.head, internal: false });
    let boards: Vec<Id> = d.layers(body).collect();
    d.begin("Place");
    boards.iter().enumerate().for_each(|(i, b)| d.set_place(*b, (i % 5 * 120) as f32, (i / 5 * 100) as f32));
    d.commit();
    (d, body)
}

struct Shown {
    canvas: Canvas,
    gpu: Gpu,
    /// How many answers the workers gave.
    said: Arc<AtomicUsize>,
}
impl Shown {
    fn new() -> Shown {
        let said = Arc::new(AtomicUsize::new(0));
        let s = said.clone();
        let wake = Arc::new(move || {
            s.fetch_add(1, Ordering::SeqCst);
        });
        Shown { canvas: Canvas::new(Arc::new(|_: &str| None), wake), gpu: Gpu::plain((SIZE.0 as u32, SIZE.1 as u32)).unwrap(), said }
    }
    /// Looks once. `true` when there is more to come.
    fn look(&mut self, d: &Doc, body: Id, zoom: f32) -> bool {
        self.canvas.prepare(d, body, &Camera { x: 0.0, y: 0.0, zoom }, SIZE, 1.0, &mut self.gpu) || self.canvas.is_busy()
    }
    fn wait(&mut self, d: &Doc, body: Id, zoom: f32) {
        let start = Instant::now();
        while self.look(d, body, zoom) {
            assert!(start.elapsed() < Duration::from_secs(20), "it never comes");
            std::thread::sleep(Duration::from_millis(2))
        }
    }
    fn picture(&mut self) -> Vec<u8> {
        let mut scene = Scene::new(1.0);
        self.canvas.draw(&mut scene, 0.0, 0.0, Color::WHITE);
        self.gpu.draw(&scene, &mut Text::new(), Color::WHITE);
        self.gpu.read().unwrap()
    }
}

/// Far more than there is room for: only those that are seen are drawn.
#[test]
fn a_pile_of_artboards_is_done_with() {
    pile("")
}
/// Something of each is seen in the corners of the one above.
#[test]
fn a_pile_of_round_artboards_is_done_with() {
    pile("border-radius:200px;")
}
fn pile(style: &str) {
    let mut d = Doc::new();
    let all: String = (0..200).map(|i| format!("<div style='{style}width:1400px;height:1400px;background:rgb({i},90,200)'><p>{i}</p></div>")).collect();
    let (body, read) = d.read_page(&format!("<html><body>{all}</body></html>"));
    d.read_in_page(kalka_doc::Page { id: "p".into(), name: "Page".into(), file: "pages/p.html".into(), body, head: read.head, internal: false });
    let boards: Vec<Id> = d.layers(body).collect();
    let mut s = Shown::new();
    // Its edge falls between two pixels.
    s.wait(&d, body, 0.1433);
    let at = |p: &[u8]| p[(150 * SIZE.0 as usize + 150) * 4];
    assert_eq!(at(&s.picture()), 199);
    // Zoomed to its pixels, a pile of them would be a thousand megabytes.
    let mut s = Shown { gpu: Gpu::plain((1400, 1400)).unwrap(), ..Shown::new() };
    let look = |s: &mut Shown, d: &Doc| {
        let start = Instant::now();
        while s.canvas.prepare(d, body, &Camera { x: 0.0, y: 0.0, zoom: 0.9993 }, (1400.0, 1400.0), 1.0, &mut s.gpu) || s.canvas.is_busy() {
            assert!(start.elapsed() < Duration::from_secs(20), "it never comes");
            std::thread::sleep(Duration::from_millis(2))
        }
        let mut scene = Scene::new(1.0);
        s.canvas.draw(&mut scene, 0.0, 0.0, Color::WHITE);
        s.gpu.draw(&scene, &mut Text::new(), Color::WHITE);
        s.gpu.read().unwrap()[(700 * 1400 + 700) * 4]
    };
    assert_eq!(look(&mut s, &d), 199);
    // The one on top goes away: what it hid is there.
    d.begin("Move");
    d.set_place(boards[199], 3000.0, 0.0);
    d.commit();
    assert_eq!(look(&mut s, &d), 198);
}

#[test]
fn an_artboard_comes_with_its_picture() {
    let (d, body) = doc(1);
    let mut s = Shown::new();
    assert!(s.look(&d, body, 1.0));
    let start = Instant::now();
    // The page, then its only tile, though the window asked for the page alone.
    while s.said.load(Ordering::SeqCst) < 2 {
        assert!(start.elapsed() < Duration::from_secs(20), "it waits for the window");
        std::thread::sleep(Duration::from_millis(1))
    }
    assert!(!s.look(&d, body, 1.0), "nothing is left to ask for");
    assert_eq!(s.picture()[(70 * 300 + 90) * 4..][..3], [40, 90, 200]);
}

#[test]
fn a_jump_shows_what_was_painted_for_it() {
    let (d, body) = doc(15);
    let mut far = Shown::new();
    far.wait(&d, body, 1.0);
    far.look(&d, body, 0.4);
    far.wait(&d, body, 0.4);
    let mut at_once = Shown::new();
    at_once.wait(&d, body, 0.4);
    assert!(far.picture() == at_once.picture());
    // All fifteen are there, whoever painted them.
    let px = at_once.picture();
    for i in 0..15 {
        let (x, y) = ((i % 5 * 120 + 80) * 2 / 5, (i / 5 * 100 + 60) * 2 / 5);
        assert_eq!(px[(y * 300 + x) * 4..][..3], [40 + i as u8 * 12, 90, 200], "artboard {i}")
    }
}

#[test]
fn while_the_zoom_goes_on_what_is_drawn_serves() {
    let (d, body) = doc(15);
    let mut s = Shown::new();
    s.wait(&d, body, 0.1);
    let said = s.said.load(Ordering::SeqCst);
    // Slow enough for each of the scales on the way to have had time to rest.
    for i in 1..=40 {
        s.look(&d, body, 0.1 + i as f32 * 0.005);
        std::thread::sleep(Duration::from_millis(10))
    }
    assert_eq!(s.said.load(Ordering::SeqCst), said, "pages were drawn on the way");
    assert!(s.canvas.again_in().is_some(), "nobody comes back once it rests");
    // Too blurred: it is drawn without waiting.
    let start = Instant::now();
    let mut zoom = 0.7;
    while s.said.load(Ordering::SeqCst) == said {
        assert!(start.elapsed() < Duration::from_secs(20), "it stays blurred");
        zoom += 0.0001;
        s.look(&d, body, zoom);
        std::thread::sleep(Duration::from_millis(2))
    }
    s.wait(&d, body, 0.4);
    let mut at_once = Shown::new();
    at_once.wait(&d, body, 0.4);
    assert!(s.picture() == at_once.picture(), "it is sharp once it rests")
}

#[test]
fn words_stay_sharp_while_the_zoom_goes_on() {
    let (d, body) = doc(15);
    let mut s = Shown::new();
    s.wait(&d, body, 0.6);
    let mut said = s.said.load(Ordering::SeqCst);
    // The zoom never rests: each step comes well before, and once the workers have answered.
    for i in 1..=5 {
        let zoom = 0.6 * 1.25f32.powi(i);
        let start = Instant::now();
        let mut near = 0.0;
        while s.said.load(Ordering::SeqCst) == said {
            assert!(start.elapsed() < Duration::from_secs(20), "it stays blurred at {zoom}");
            near += 0.00001;
            s.look(&d, body, zoom + near);
            std::thread::sleep(Duration::from_millis(2))
        }
        // All that was asked for has come.
        while s.canvas.is_behind() {
            near += 0.00001;
            s.look(&d, body, zoom + near);
            std::thread::sleep(Duration::from_millis(2))
        }
        said = s.said.load(Ordering::SeqCst)
    }
}

#[test]
fn a_view_on_its_way_is_sharp_once_there() {
    let (d, body) = doc(15);
    for (from, to) in [(1.0, 1.3), (0.8, 2.5), (2.0, 0.8)] {
        let mut s = Shown::new();
        s.wait(&d, body, from);
        let to = Camera { x: 0.0, y: 0.0, zoom: to };
        let start = Instant::now();
        let mut zoom = from;
        // Slowly enough for the workers to have answered on the way.
        while start.elapsed() < Duration::from_millis(400) || s.canvas.is_behind() {
            assert!(start.elapsed() < Duration::from_secs(20), "it never comes");
            zoom += (to.zoom - zoom) * 0.02;
            s.canvas.heads_to(Some(to));
            s.look(&d, body, zoom);
            std::thread::sleep(Duration::from_millis(5))
        }
        let said = s.said.load(Ordering::SeqCst);
        assert!(!s.look(&d, body, to.zoom), "it is not ready from {from}");
        assert_eq!(s.said.load(Ordering::SeqCst), said);
        let mut at_once = Shown::new();
        at_once.wait(&d, body, to.zoom);
        assert!(s.picture() == at_once.picture(), "it is blurred from {from}")
    }
}

#[test]
fn an_edit_and_an_artboard_gone_are_seen() {
    let (mut d, body) = doc(6);
    let mut s = Shown::new();
    s.wait(&d, body, 1.0);
    let boards: Vec<Id> = d.layers(body).collect();
    d.begin("Edit");
    d.set_style(boards[0], "background", "rgb(1,2,3)");
    d.remove(boards[1]);
    d.commit();
    s.wait(&d, body, 1.0);
    let px = s.picture();
    let at = |x: usize, y: usize| px[(y * 300 + x) * 4..][..3].to_vec();
    assert_eq!((at(90, 70), at(210, 70), at(90, 170)), (vec![1, 2, 3], vec![255; 3], vec![100, 90, 200]))
}

/// Each step of a drag is another page: the tiles of those that were never done must not fill the card, or what
/// comes after the drag has no room.
#[test]
fn a_long_drag_over_a_large_page_is_seen_and_ends() {
    let mut d = Doc::new();
    let cards: String = (0..24).map(|i| format!("<div style='position:absolute;left:{}px;top:{}px;width:260px;height:300px;border-radius:16px;box-shadow:0 8px 30px rgba(0,0,0,.3);background:linear-gradient(rgb({},90,160),#eee)'><p>Card {i}</p></div>", 40 + i % 4 * 300, 60 + i / 4 * 340, i * 10)).collect();
    let (body, read) = d.read_page(&format!("<html><body><div style='position:relative;width:1440px;height:2500px;background:white'>{cards}<div data-kalka-name='Moved' style='position:absolute;left:0;top:0;width:100px;height:100px;background:rgb(255,0,0)'></div></div></body></html>"));
    d.read_in_page(kalka_doc::Page { id: "p".into(), name: "Page".into(), file: "pages/p.html".into(), body, head: read.head, internal: false });
    let moved = d.walk(body).find(|i| d.layer_name(*i) == "Moved").unwrap();
    let mut s = Shown::new();
    let (view, scale) = ((1200.0, 800.0), 2.0);
    s.gpu = Gpu::plain((view.0 as u32, view.1 as u32)).unwrap();
    // A sixth of what an app has.
    s.gpu.most_layers = 20;
    let look = |s: &mut Shown, d: &Doc| s.canvas.prepare(d, body, &Camera { x: 0.0, y: 0.0, zoom: 1.0 }, view, scale, &mut s.gpu) || s.canvas.is_busy();
    let wait = |s: &mut Shown, d: &Doc| {
        let start = Instant::now();
        while look(s, d) {
            assert!(start.elapsed() < Duration::from_secs(20), "it never comes");
            std::thread::sleep(Duration::from_millis(2))
        }
    };
    wait(&mut s, &d);
    d.begin("Move");
    let (mut seen, mut last) = (0, 0);
    for i in 1..=150 {
        d.set_style(moved, "left", &format!("{}px", i * 2));
        for _ in 0..4 {
            look(&mut s, &d);
            std::thread::sleep(Duration::from_millis(4))
        }
        if i % 5 == 0 {
            let px = s.picture();
            let row = &px[50 * 1200 * 4..][..1200 * 4];
            let at = row.chunks_exact(4).position(|p| p[0] > 250 && p[1] < 5).unwrap_or(0);
            seen += (at != last) as usize;
            last = at
        }
    }
    d.commit();
    eprintln!("{seen} of 30 seen on the way, {} texels", s.gpu.picture_texels());
    wait(&mut s, &d);
    let px = s.picture();
    let row = &px[50 * 1200 * 4..][..1200 * 4];
    assert_eq!(row.chunks_exact(4).position(|p| p[0] > 250 && p[1] < 5), Some(600));
}
