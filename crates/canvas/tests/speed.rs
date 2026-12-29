// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What the engine takes for an artboard, on one thread. By hand:
//! `cargo test --release -p kalka-canvas --test speed -- --ignored --nocapture`.
use kalka_canvas::{layers_of, open_board};
use kalka_doc::{Doc, Id, NONE};
use std::fmt::Write;
use std::time::Instant;

/// `side` rows of `side` shapes, with gradients or see-through.
fn shapes(side: usize, blend: bool) -> String {
    let mut h = format!("<div style=\"position:relative;width:{0}px;height:{0}px;background:#0b0b0d;overflow:hidden\">", side * 40);
    for n in 0..side * side {
        let (x, y, hue) = (n % side * 40, n / side * 40, n * 7 % 360);
        let look = if blend { format!("background:hsl({hue} 85% 55%);mix-blend-mode:multiply;opacity:.85") } else { format!("background:linear-gradient(135deg,hsl({hue} 85% 60%),hsl({} 85% 45%))", (hue + 40) % 360) };
        let turn = if n % 5 == 4 && !blend { ";transform:rotate(15deg)" } else { "" };
        let _ = write!(h, "<div style=\"position:absolute;left:{x}px;top:{y}px;width:32px;height:32px;{look};border-radius:{}px{turn}\"></div>", n % 2 * 12 + 4);
    }
    h + "</div>"
}

fn put(d: &mut Doc, html: &str) -> Id {
    let holder = d.read_loose(html, None, &mut |_, _| true);
    let top = d.children(holder).next().unwrap();
    d.loosen(top);
    let body = d.pages()[0].body;
    d.insert(top, body, NONE);
    top
}

#[test]
#[ignore = "a measure"]
fn an_artboard() {
    let run = || {
        for (what, side, blend) in [("400 gradients", 20, false), ("10,000 gradients", 100, false), ("64 blended", 8, true)] {
            let mut d = kalka_files::blank();
            let id = put(&mut d, &shapes(side, blend));
            let engine = moteur::Engine::new(|_| None);
            let mut all = vec![];
            for _ in 0..7 {
                let t = Instant::now();
                let page = open_board(&engine, &d, id, "");
                let opened = t.elapsed();
                let t = Instant::now();
                std::hint::black_box(layers_of(&page));
                let layers = t.elapsed();
                let mut times = vec![opened, layers];
                for scale in [0.04f32, 0.5, 1.0] {
                    let w = (side as f32 * 40.0 * scale).min(1024.0) as u32;
                    let mut px = vec![0u8; (w * w * 4) as usize];
                    let t = Instant::now();
                    page.paint(0, 0, w, w, scale, &mut px);
                    times.push(t.elapsed())
                }
                let t = Instant::now();
                drop(page);
                times.push(t.elapsed());
                all.push(times)
            }
            let mid = |i: usize| {
                let mut v: Vec<f64> = all.iter().map(|t| t[i].as_secs_f64() * 1000.0).collect();
                v.sort_by(f64::total_cmp);
                v[3]
            };
            println!("{what}: open {:.2} ms, layers {:.2}, paint at 4% {:.2}, at 50% {:.2}, at 100% {:.2}, let go {:.2}", mid(0), mid(1), mid(2), mid(3), mid(4), mid(5))
        }
    };
    std::thread::Builder::new().stack_size(moteur::STACK).spawn(run).unwrap().join().unwrap()
}
