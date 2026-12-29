//! `read width height output page.html…`: writes the computed values and the place of each letter, to compare with Chromium.
use std::fmt::Write;
fn main() {
    std::thread::Builder::new().stack_size(1 << 30).spawn(|| {
        let a: Vec<String> = std::env::args().skip(1).collect();
        let (w, h): (f32, f32) = (a[0].parse().unwrap(), a[1].parse().unwrap());
        let names: Vec<String> = std::fs::read_to_string(format!("{}/names.txt", a[2])).unwrap().split_whitespace().map(String::from).collect();
        let names: Vec<&str> = names.iter().map(|s| &**s).collect();
        for page in &a[3..] {
            let load = kalka_engine::disk();
            let e = kalka_engine::Engine::new(move |u| load(u));
            let p = kalka_engine::Page::open(&e, &kalka_engine::decode_text(std::fs::read(page).unwrap()), &format!("file://{page}"), w, h);
            let mut o = String::new();
            for n in p.query_all("*") {
                let _ = write!(o, "E\t{}", p.name(n));
                for v in p.styles(n, &names) {
                    let _ = write!(o, "\t{}", v.unwrap_or("?".into()));
                }
                o.push('\n');
                let kids = p.children(n).to_vec();
                for k in kids.into_iter().filter(|k| p.name(*k).is_empty()) {
                    let len = p.text(k).chars().count();
                    if len == 0 {
                        continue;
                    }
                    let _ = write!(o, "T\t{len}");
                    for t in p.lines(k) {
                        assert_eq!(t.xs.len() as u32, t.to - t.from + 1);
                        for i in 0..(t.to - t.from) as usize {
                            let m = |x: f32| {
                                let (x, y) = if t.vertical { (t.rect[0], t.rect[1] + x) } else { (t.rect[0] + x, t.rect[1]) };
                                let m = t.matrix;
                                let d = m[6] * x + m[7] * y + m[8];
                                ((m[0] * x + m[1] * y + m[2]) / d, (m[3] * x + m[4] * y + m[5]) / d)
                            };
                            let (p, q) = (m(t.xs[i]), m(t.xs[i + 1]));
                            let _ = write!(o, "\t{}:{:.2},{:.2},{:.2},{:.2}", t.from as usize + i, p.0.min(q.0), p.1, (p.0 - q.0).abs(), t.rect[3]);
                        }
                    }
                    o.push('\n');
                }
            }
            let f = page.rsplit('/').next().unwrap();
            std::fs::write(format!("{}/m/{f}.txt", a[2]), o).unwrap();
        }
    }).unwrap().join().unwrap()
}
