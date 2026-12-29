//! `elements page.html…`: drawing the root alone must give the whole page, and drawing an element must change nothing in the page.
use kalka_engine::{Engine, Page};
fn main() {
    std::thread::Builder::new().stack_size(kalka_engine::STACK).spawn(run).unwrap().join().unwrap()
}
fn run() {
    let e = Engine::new(|u| std::fs::read(u.strip_prefix("file://")?).ok());
    let (mut n, mut bad, mut tight) = (0, 0, 0);
    for f in std::env::args().skip(1) {
        let path = std::fs::canonicalize(&f).unwrap();
        let Ok(s) = std::fs::read_to_string(&path) else { continue };
        let p = Page::open(&e, &s, &format!("file://{}", path.display()), 800.0, 600.0);
        let Some(r) = p.query(":root") else { continue };
        let (mut a, mut b) = (vec![0; 800 * 600 * 4], vec![0; 800 * 600 * 4]);
        p.paint(0, 0, 800, 600, 1.0, &mut a);
        p.paint_node(r, 0, 0, 800, 600, 1.0, &mut b);
        n += 1;
        let d = a.chunks(4).zip(b.chunks(4)).filter(|(x, y)| x != y).count();
        if d > 0 {
            bad += 1;
            println!("{d} {f}")
        }
        // Nothing is drawn outside the reported extent
        for k in p.query_all("body *").into_iter().step_by(7).take(6) {
            let [x, y, w, h] = p.ink_of(k);
            p.paint_node(k, 0, 0, 800, 600, 1.0, &mut b);
            let out = b.chunks(4).enumerate().filter(|(i, c)| c[3] > 8 && { let (u, v) = ((i % 800) as f32, (i / 800) as f32); u + 3.0 < x || v + 3.0 < y || u > x + w + 2.0 || v > y + h + 2.0 }).count();
            if out > 0 {
                tight += 1;
                println!("outside extent {out} {} {f}", p.name(k))
            }
        }
        p.paint(0, 0, 800, 600, 1.0, &mut b);
        if a != b {
            println!("page changed {f}")
        }
    }
    println!("{n} pages, {bad} different, {tight} elements overflow")
}
