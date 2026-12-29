// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! A line of an arrow pulled as the divider between two panes: it alone moves, and the ends stay where they are.
use super::*;
use crate::Tab;
use kalka_ui::{Event, Harness};
use std::sync::Arc;

/// Three forms one over the other, and an arrow of this shape from one back to the first.
fn open(from: usize, shape: Shape, label: &str) -> Option<Harness<Kalka>> {
    let mut d = kalka_files::blank();
    let at = [(0.0, 0.0), (0.0, 460.0), (0.0, 920.0)];
    let made: Vec<Id> = at.iter().map(|p| kalka_files::add_artboard(&mut d, 0, "Screen", (p.0, p.1, 300.0, 380.0))).collect();
    let id = arrows::link(&mut d, 0, made[from], made[0], label).unwrap();
    let (a, ..) = arrows::arrows(&d, 0).remove(0);
    arrows::set(&mut d, 0, Arrow { shape, ..a });
    d.start_history();
    let mut k = Kalka::new(Arc::new(|| {}));
    k.add(Tab::new(d, None));
    let mut h = Harness::new(k, 1440.0, 900.0);
    if !h.open_gpu() {
        return None;
    }
    h.wait(0.2);
    kalka_here::thread::sleep(std::time::Duration::from_millis(130));
    h.until(|k| k.now().canvas.as_ref().is_some_and(|c| !c.is_busy()));
    h.frame();
    pick(&mut h.app, &id);
    h.frame();
    Some(h)
}
fn now(h: &Harness<Kalka>) -> Placed {
    let t = h.app.now();
    placed(&t.edit.doc, t.canvas.as_ref().unwrap(), 0, &t.edit.camera, h.app.screens.held.as_ref()).remove(0)
}
const STAGE: Pt = (356.0, 45.0);
fn close(a: Pt, b: Pt) -> bool {
    way::length(a, b) < 1.0
}
/// Pulls from a point of the view by so much, a little at a time, and says where the arrow was at each step.
fn pull(h: &mut Harness<Kalka>, from: Pt, by: Pt) -> Vec<Placed> {
    h.move_to(STAGE.0 + from.0, STAGE.1 + from.1);
    h.event(Event::Down(Button::Left));
    let mut all = vec![];
    for i in 1..=30 {
        let t = i as f32 / 30.0;
        h.move_to(STAGE.0 + from.0 + by.0 * t, STAGE.1 + from.1 + by.1 * t);
        h.frame();
        all.push(now(h))
    }
    h.event(Event::Up(Button::Left));
    h.frame();
    all.push(now(h));
    all
}

fn is_kept(steps: &[Placed], was: &Placed) -> bool {
    steps.iter().all(|s| s.ends == was.ends && close(s.tips().0, was.tips().0) && close(s.tips().1, was.tips().1))
}
fn shot(h: &mut Harness<Kalka>, name: &str) {
    if let Ok(to) = std::env::var("KALKA_SHOTS") {
        h.shot(std::path::Path::new(&to).join(name).to_str().unwrap())
    }
}

#[test]
fn the_line_along_the_screens_is_pushed_aside() {
    for by_label in [false, true] {
        let Some(mut h) = open(2, Shape::Elbow, "Address in use") else { return };
        let was = now(&h);
        assert_eq!(was.corners.len(), 4);
        let from = if by_label { was.label_at } else { (was.label_at.0 + 3.0, was.label_at.1 + 40.0) };
        h.move_to(STAGE.0 + from.0, STAGE.1 + from.1);
        h.frame();
        assert_eq!(h.host.cursor(), Cursor::SizeX);
        shot(&mut h, "push-1-over.png");
        let steps = pull(&mut h, from, (-60.0, 25.0));
        shot(&mut h, "push-2-done.png");
        assert!(is_kept(&steps, &was));
        for (i, s) in steps.iter().enumerate() {
            // With the hand all along, and nothing but the two parts beside it gets longer.
            let x = was.corners[1].0 - 60.0 * (i + 1).min(30) as f32 / 30.0;
            let there = [was.corners[0], (x, was.corners[1].1), (x, was.corners[2].1), was.corners[3]];
            assert!(s.corners.len() == 4 && s.corners.iter().zip(there).all(|(p, q)| way::length(*p, q) < 5.0), "{i} {:?} {there:?}", s.corners);
            assert!((s.label_at.0 - x).abs() < 5.0 && (s.label_at.1 - was.label_at.1).abs() < 1.0)
        }
        // Pushed into the screens, it stops beside them.
        let at = now(&h);
        let steps = pull(&mut h, at.label_at, (300.0, 0.0));
        assert!(is_kept(&steps, &was) && now(&h).corners[1].0 < was.corners[0].0);
        assert!(delete(&mut h.app))
    }
}

#[test]
fn a_part_that_touches_a_screen_leaves_its_end_there() {
    // All straight between two screens, then the first part of one with corners.
    for (from, part, corners) in [(1, 0, 6), (2, 0, 6), (2, 2, 6)] {
        let Some(mut h) = open(from, Shape::Elbow, "Wrong entry") else { return };
        let was = now(&h);
        let (p, q) = (was.corners[part], was.corners[part + 1]);
        let at = (p.0 + (q.0 - p.0) * 0.5, p.1 + (q.1 - p.1) * 0.5);
        let by = if was.is_upright(part) { (40.0, 0.0) } else { (0.0, 40.0) };
        let steps = pull(&mut h, at, by);
        shot(&mut h, &format!("push-3-{from}-{part}.png"));
        assert!(is_kept(&steps, &was));
        let done = now(&h);
        assert_eq!(done.corners.len(), corners, "{:?}", done.corners);
        assert_eq!(done.label_at.0 != was.label_at.0, from == 1);
        // Back in line, it is as straight as before.
        let at = way::at(&[done.corners[part + if part == 0 { 2 } else { 0 }], done.corners[part + if part == 0 { 3 } else { 1 }]], 3.0);
        let steps = pull(&mut h, at, (-by.0, -by.1));
        assert!(is_kept(&steps, &was) && now(&h).corners.len() == was.corners.len(), "{:?}", now(&h).corners)
    }
}

#[test]
fn a_curve_and_a_straight_line_bend_without_letting_go() {
    for shape in [Shape::Curve, Shape::Straight] {
        for from in [1, 2] {
            let Some(mut h) = open(from, shape, "") else { return };
            let was = now(&h);
            let at = way::at(&was.points, way::total(&was.points) * 0.4);
            let steps = pull(&mut h, at, (-50.0, 20.0));
            shot(&mut h, &format!("push-4-{shape:?}-{from}.png"));
            assert!(is_kept(&steps, &was), "{shape:?} {from}");
            // It starts from what it was.
            let far = |s: &Placed| (0..=20).map(|i| way::along(&s.points, way::at(&was.points, way::total(&was.points) * i as f32 / 20.0)).1).fold(0.0, f32::max);
assert!(far(&steps[2]) < 8.0, "{shape:?} {from} {}", far(&steps[2]))
        }
    }
}

#[test]
fn from_afar_a_label_hides_nothing_and_comes_back_under_the_pointer() {
    // A flow of phones, close to each other.
    let mut d = kalka_files::blank();
    let names = ["Sign up", "Check", "Place", "Town", "Plants", "Reminders", "Ready"];
    let made: Vec<Vec<Id>> = (0..3)
        .map(|row| {
            let one = |(i, n): (usize, &&str)| {
                let b = kalka_files::add_artboard(&mut d, 0, n, (i as f32 * 575.0, row as f32 * 975.0, 375.0, 812.0));
                d.read_nodes("<div style=\"position:absolute;left:0;top:0;width:375px;height:300px;background:#a52a45\"></div>", b);
                b
            };
            names.iter().enumerate().map(one).collect()
        })
        .collect();
    for i in 0..6 {
        arrows::link(&mut d, 0, made[0][i], made[0][i + 1], "Continue or skip");
        arrows::link(&mut d, 0, made[0][i], made[1][i], "Wrong entry");
    }
    arrows::link(&mut d, 0, made[2][0], made[0][0], "Address already in use");
    arrows::link(&mut d, 0, made[2][3], made[2][6], "Go");
    d.start_history();
    let mut k = Kalka::new(Arc::new(|| {}));
    k.add(Tab::new(d, None));
    let mut h = Harness::new(k, 1440.0, 900.0);
    if !h.open_gpu() {
        return;
    }
    h.wait(0.2);
    kalka_here::thread::sleep(std::time::Duration::from_millis(130));
    h.until(|k| k.now().canvas.as_ref().is_some_and(|c| !c.is_busy()));
    h.frame();
    let every = |h: &Harness<Kalka>| {
        let t = h.app.now();
        placed(&t.edit.doc, t.canvas.as_ref().unwrap(), 0, &t.edit.camera, None)
    };
    let all = every(&h);
    assert!(all.len() == 14 && all[..12].iter().all(|a| a.tight), "{}", h.app.now().edit.camera.zoom);
    shot(&mut h, "far-1.png");
    let at = way::at(&all[0].points, way::total(&all[0].points) / 2.0);
    h.move_to(STAGE.0 + at.0, STAGE.1 + at.1);
    h.frame();
    shot(&mut h, "far-2-over.png");
    assert_eq!(super::at(&h.app, at.0, at.1).map(|a| a.arrow.id), Some(all[0].arrow.id.clone()));
    // From near, they all show.
    h.app.now_mut().edit.camera.zoom = 1.0;
    assert!(every(&h).iter().all(|a| !a.tight))
}
