// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Writes the movement of a file as a picture that plays: `film in.glb out.webp [animation, or turn] [side]`.
use kalka_solid::{Look, Motion, Ready, Shape, film, read};
use std::sync::atomic::AtomicBool;
use std::time::Instant;

fn main() {
    let a: Vec<String> = std::env::args().skip(1).collect();
    let model = match Shape::of(&a[0]) {
        Some(s) => s.model(),
        None => read(&a[0], &std::fs::read(&a[0]).expect("a file"), &|n| std::fs::read(std::path::Path::new(&a[0]).with_file_name(n)).ok()).expect("a model"),
    };
    let mut r = Ready::new(&model);
    for (i, c) in r.clips().iter().enumerate() {
        println!("{i}: {} {:.2} s", c.name, c.long)
    }
    let motion = a.get(2).map_or(Motion::Clip(0), |m| m.parse().map_or(Motion::Turn, Motion::Clip));
    let side = a.get(3).and_then(|s| s.parse().ok()).unwrap_or(640);
    let start = Instant::now();
    let made = film(&mut r, &Look { motion, ..Look::default() }, side, side, &AtomicBool::new(false), &|_| {}).expect("a movement");
    println!("{} KB in {:.1} s", made.len() / 1024, start.elapsed().as_secs_f32());
    std::fs::write(&a[1], made).expect("written")
}
