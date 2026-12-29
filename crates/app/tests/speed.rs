// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Times of a big document, by hand:
//! `KALKA_DOC=folder cargo test --release -p kalka-app --test speed -- --nocapture`
use kalka_app::{Kalka, Tab};
use kalka_ui::{Event, Harness, Mods};
use std::sync::Arc;
use std::time::{Duration, Instant};

/// As the app itself.
#[global_allocator]
static MEMORY: mimalloc::MiMalloc = mimalloc::MiMalloc;

/// `field` of what Linux says of this program, in MB.
#[cfg(target_os = "linux")]
fn said(field: &str) -> u64 {
    let s = std::fs::read_to_string("/proc/self/status").unwrap_or_default();
    s.lines().find_map(|l| l.strip_prefix(field)?.trim().split(' ').next()?.parse::<u64>().ok()).unwrap_or(0) / 1024
}
#[cfg(target_os = "linux")]
fn memory() -> u64 {
    said("VmRSS:")
}
/// The most it ever took.
#[cfg(target_os = "linux")]
fn peak() -> u64 {
    said("VmHWM:")
}
/// Elsewhere `ps` says it, in KB.
#[cfg(not(target_os = "linux"))]
fn memory() -> u64 {
    let me = std::process::id().to_string();
    let said = std::process::Command::new("ps").args(["-o", "rss=", "-p", &me]).output();
    let now = said.ok().and_then(|o| String::from_utf8_lossy(&o.stdout).trim().parse::<u64>().ok()).unwrap_or(0) / 1024;
    MOST.fetch_max(now, std::sync::atomic::Ordering::Relaxed);
    now
}
/// The most it had each time it was asked: it may have had more in between.
#[cfg(not(target_os = "linux"))]
fn peak() -> u64 {
    memory();
    MOST.load(std::sync::atomic::Ordering::Relaxed)
}
#[cfg(not(target_os = "linux"))]
static MOST: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
/// Until nothing is left to draw. A document full of photos takes longer than `until` waits.
fn drawn(h: &mut Harness<Kalka>) {
    let t = Instant::now();
    while h.app.now().canvas.as_ref().is_none_or(|c| c.is_busy()) {
        assert!(t.elapsed().as_secs() < 90, "it never came");
        std::thread::sleep(Duration::from_millis(2));
        h.frame()
    }
}
/// Milliseconds: the middle one and the slowest.
fn of(mut v: Vec<f64>) -> String {
    v.sort_by(f64::total_cmp);
    format!("{:.2} ms, at worst {:.2} ms", v[v.len() / 2], v[v.len() - 1])
}
/// The time the app takes for frames, the graphics card's own left out.
fn frames(h: &mut Harness<Kalka>, n: usize, mut f: impl FnMut(&mut Harness<Kalka>, usize)) -> String {
    let v = (0..n)
        .map(|i| {
            let t = Instant::now();
            f(h, i);
            t.elapsed().as_secs_f64() * 1000.0
        })
        .collect();
    of(v)
}

#[test]
fn big_document() {
    let Ok(doc) = std::env::var("KALKA_DOC") else { return };
    let t = Instant::now();
    let (d, f) = kalka_files::open(doc.as_ref()).unwrap();
    println!("read: {:?}, {} nodes, {} MB", t.elapsed(), d.len(), memory());
    let mut k = Kalka::new(Arc::new(|| {}));
    k.add(Tab::new(d, Some(f)));
    let t = Instant::now();
    let mut h = Harness::new(k, 1440.0, 900.0);
    assert!(h.open_gpu());
    println!("first frame: {:?}", t.elapsed());
    std::thread::sleep(Duration::from_millis(130));
    drawn(&mut h);
    println!("all on screen: {:?}, {} MB, at most {} MB", t.elapsed(), memory(), peak());
    println!("on the card: {} MB", h.app.card_megabytes);
    let shot = Instant::now();
    h.shot("/tmp/speed.png");
    println!("picture: {:?}", shot.elapsed());

    h.event(Event::Move { x: 740.0, y: 400.0 });
    println!("frames with nothing: {}", frames(&mut h, 100, |h, _| h.frame()));
    println!("pan: {}", frames(&mut h, 200, |h, i| h.event(Event::Wheel { dx: 0.0, dy: if i % 100 < 50 { 6.0 } else { -6.0 }, smooth: true })));
    h.event(Event::Mods(Mods::CMD));
    println!("zoom: {}", frames(&mut h, 200, |h, i| h.event(Event::Wheel { dx: 0.0, dy: if i % 100 < 50 { 3.0 } else { -3.0 }, smooth: true })));
    h.event(Event::Mods(Mods::NONE));
    println!("pointing: {}", frames(&mut h, 200, |h, i| h.event(Event::Move { x: 500.0 + i as f32, y: 300.0 + i as f32 })));
    h.app.now_mut().edit.pick_all();
    println!("select all: {}", frames(&mut h, 3, |h, _| h.frame()));
    let t = Instant::now();
    let e = &mut h.app.now_mut().edit;
    e.doc.begin("Move");
    let ids = e.picked().to_vec();
    println!("move {} artboards: {}", ids.len(), {
        frames(&mut h, 60, |h, i| {
            let e = &mut h.app.now_mut().edit;
            for id in &ids {
                let (x, y) = e.doc.place(*id);
                e.doc.set_place(*id, x + if i % 2 == 0 { 3.0 } else { -3.0 }, y)
            }
            h.frame()
        })
    });
    h.app.now_mut().edit.doc.commit();
    // The same by hand: with what a drag shows.
    let at = |h: &Harness<Kalka>| h.app.now().edit.doc.place(ids[0]);
    let was = at(&h);
    let held = (0..400).map(|i| (330.0 + (i % 20) as f32 * 37.0, 90.0 + (i / 20) as f32 * 37.0)).find(|p| {
        h.app.now_mut().edit.pick_all();
        h.frame();
        h.event(Event::Move { x: p.0, y: p.1 });
        h.event(Event::Down(kalka_ui::Button::Left));
        h.event(Event::Move { x: p.0 + 8.0, y: p.1 });
        h.event(Event::Move { x: p.0 + 12.0, y: p.1 });
        let moved = at(&h) != was;
        if !moved {
            h.event(Event::Up(kalka_ui::Button::Left))
        }
        moved
    });
    let (x, y) = held.expect("an artboard to hold");
    println!("held at {x} {y}, {} picked", h.app.now().edit.picked().len());
    println!("dragged: {}", frames(&mut h, 100, |h, i| h.event(Event::Move { x: x + 20.0 + i as f32, y })));
    let t0 = Instant::now();
    h.event(Event::Up(kalka_ui::Button::Left));
    println!("let go: {:?}", t0.elapsed());
    println!("in all: {:?}, {} MB, at most {} MB", t.elapsed(), memory(), peak());
    std::thread::sleep(Duration::from_millis(130));
    let t = Instant::now();
    h.frame();
    drawn(&mut h);
    println!("sharp again after the zoom: {:?}, {} MB", t.elapsed(), memory());
    // One word changed, until it shows.
    let e = &mut h.app.now_mut().edit;
    let id = e.doc.layers(e.body()).next().unwrap();
    e.unpick();
    h.frame();
    let t = Instant::now();
    h.app.now_mut().edit.doc.set_style(id, "background-color", "#ff0000");
    h.frame();
    drawn(&mut h);
    println!("a change shows after: {:?}", t.elapsed())
}
