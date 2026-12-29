// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! How long agents wait. Run by hand: `cargo test --release -p kalka-agent --test speed -- --ignored --nocapture`.
mod common;
use common::{Table, good};
use kalka_agent::{Worker, answer, read_message};
use serde_json::{Value, json};
use std::fmt::Write;
use std::time::{Duration, Instant};

/// 64 grids of 400 shapes, one of 10,000 and 12 of 60.
fn frames() -> Vec<Value> {
    // The same as another bench, to compare with it.
    if let Ok(f) = std::env::var("KALKA_FRAMES") {
        return serde_json::from_str(&std::fs::read_to_string(f).unwrap()).unwrap();
    }
    let grid = |i: usize, side: usize| {
        let mut h = format!("<div data-kalka-name=\"Grid {i}\" style=\"position:relative;width:{0}px;height:{0}px;background:#0b0b0d\">", side * 24);
        for n in 0..side * side {
            let _ = write!(h, "<div style=\"position:absolute;left:{}px;top:{}px;width:20px;height:20px;background:linear-gradient(135deg,hsl({} 85% 60%),hsl({} 85% 45%));border-radius:{}px\"></div>", n % side * 24, n / side * 24, (n * 7 + i) % 360, (n * 7 + i + 40) % 360, n % 5 * 2);
        }
        json!({ "html": h + "</div>" })
    };
    (0..77).map(|i| grid(i, if i == 64 { 100 } else if i > 64 { 8 } else { 20 })).collect()
}

#[test]
#[ignore = "a measure"]
fn seventy_seven_frames() {
    let calls: Vec<String> = frames().into_iter().map(|f| json!({ "jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": { "name": "write_html", "arguments": f } }).to_string()).collect();
    let mut all = vec![];
    for _ in 0..5 {
        let (mut t, mut w) = (Table::new(), Worker::default());
        let start = Instant::now();
        let mut longest = Duration::ZERO;
        for c in &calls {
            let one = Instant::now();
            let kalka_agent::Asked::Tool { id, name, args } = read_message(c, &[], false, kalka_agent::Reader::Other, false) else { panic!() };
            let a = good(&mut t, &mut w, &name, args);
            std::hint::black_box(answer(&id, &a).to_string());
            longest = longest.max(one.elapsed())
        }
        let layers = t.doc.walk(t.doc.pages()[0].body).filter(|i| t.doc.is_layer(*i)).count() - 1;
        all.push((start.elapsed(), longest, layers));
    }
    all.sort();
    println!("{} frames: {:?}, the longest call {:?}, {} layers", calls.len(), all[2].0, all[2].1, all[2].2);
}

/// The last write also answers with a picture and with the person's checks.
#[test]
#[ignore = "a measure"]
fn a_large_screen_that_is_done() {
    let mut args = frames().swap_remove(64);
    for done in [false, true] {
        args["done"] = done.into();
        let (mut t, mut w) = (Table::new(), Worker::default());
        let start = Instant::now();
        good(&mut t, &mut w, "write_html", args.clone());
        println!("done: {done}, {:?}", start.elapsed())
    }
}
