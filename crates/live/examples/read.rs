// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Reads pages and puts what comes back in a folder each, to compare them with what a browser shows:
//! `cargo run -p kalka-live --example read -- out 1440 900 https://kalka.design …`
use kalka_live::{Ask, Event, read};
use std::path::PathBuf;
use std::sync::mpsc::channel;
use std::time::Instant;

fn main() {
    let mut args = std::env::args().skip(1);
    let out = PathBuf::from(args.next().expect("a folder"));
    let mut size = || args.next().and_then(|n| n.parse().ok()).expect("a width and a height");
    let (width, height) = (size(), size());
    let program = std::env::current_exe().unwrap().parent().unwrap().join("../kalka-page");
    for address in args {
        let name: String = address.split("//").last().unwrap_or("").chars().map(|c| if c.is_ascii_alphanumeric() { c } else { '-' }).collect();
        let start = Instant::now();
        let (to, from) = channel();
        let run = read(&program, &Ask { address: address.clone(), width, height, typed: true, calm: std::env::var_os("KALKA_CALM").is_some() }, move |e| {
            let _ = to.send(e);
        });
        let _run = match run {
            Ok(r) => r,
            Err(w) => {
                println!("{address}: {w}");
                continue;
            }
        };
        for e in from {
            match e {
                Event::Progress(_) | Event::Shown | Event::Closed => {}
                Event::Failed(w) => println!("{address}: {w} ({:.1} s)", start.elapsed().as_secs_f32()),
                Event::Page(p) => {
                    let folder = out.join(name.trim_matches('-'));
                    std::fs::create_dir_all(&folder).unwrap();
                    std::fs::write(folder.join("page.html"), &p.html).unwrap();
                    std::fs::write(folder.join("base.txt"), format!("{}\n{}\n{}\n{}\n", p.base, p.address, p.width, p.height)).unwrap();
                    let mut list = String::new();
                    for (i, f) in p.files.iter().enumerate() {
                        std::fs::write(folder.join(format!("{i}.bin")), &f.bytes).unwrap();
                        list += &format!("{i}\t{}\t{}\n", f.kind, f.address)
                    }
                    std::fs::write(folder.join("files.tsv"), list).unwrap();
                    println!("{address}: {} × {}, {} KB of HTML, {} files, {:.1} s", p.width, p.height, p.html.len() / 1024, p.files.len(), start.elapsed().as_secs_f32())
                }
            }
        }
    }
}
