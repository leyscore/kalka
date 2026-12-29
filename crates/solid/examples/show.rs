// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Draws objects side by side, to look at: `cargo run --release -p kalka-solid --example show -- out.png [files]`.
use kalka_solid::{Finish, Look, Ready, Shape, read};
use std::sync::atomic::AtomicBool;

fn main() {
    let mut args = std::env::args().skip(1);
    let out = args.next().unwrap_or("solid.png".into());
    let files: Vec<String> = args.collect();
    const N: usize = 360;
    let stop = AtomicBool::new(false);
    let mut rows: Vec<Vec<(Ready, Look)>> = vec![];
    if files.is_empty() {
        for f in Finish::ALL {
            let color = (!matches!(f, Finish::Original | Finish::Clay)).then(|| [[90, 110, 250], [250, 90, 60], [250, 200, 120], [120, 190, 255]][f as usize - 1]);
            rows.push(Shape::ALL.map(|s| (Ready::new(&s.model()), Look { finish: f, color, shadow: 0.6, ..Look::default() })).into())
        }
    }
    for f in files {
        let dir = std::path::Path::new(&f).parent().map(|p| p.to_path_buf()).unwrap_or_default();
        let t = std::time::Instant::now();
        let bytes = std::fs::read(&f).expect("a file");
        match read(&f, &bytes, &|n| std::fs::read(dir.join(n)).ok()) {
            Ok(m) => {
                println!("{f}: {} faces, {} pictures, read in {:?}", m.faces(), m.skins.len(), t.elapsed());
                rows.push([[-20.0, -30.0, 0.0], [-10.0, 40.0, 0.0], [-60.0, 150.0, 0.0]].map(|turn| (Ready::new(&m), Look { turn, shadow: 0.6, ..Look::default() })).into())
            }
            Err(e) => println!("{f}: {e:?}"),
        }
    }
    let (w, h) = (rows.iter().map(Vec::len).max().unwrap_or(1) * N, rows.len() * N);
    let mut all = image::RgbaImage::from_pixel(w as u32, h as u32, image::Rgba([240, 240, 242, 255]));
    for (y, r) in rows.iter().enumerate() {
        for (x, (o, look)) in r.iter().enumerate() {
            let t = std::time::Instant::now();
            let p = o.draw(look, N, N, &stop).expect("a picture");
            let first = t.elapsed();
            let t = std::time::Instant::now();
            o.draw(look, N, N, &stop);
            println!("{first:?} then {:?}", t.elapsed());
            let p = image::RgbaImage::from_raw(N as u32, N as u32, p).expect("as many");
            image::imageops::overlay(&mut all, &p, (x * N) as i64, (y * N) as i64)
        }
    }
    all.save(out).expect("saved")
}
