//! Place of each letter of the SVG texts of a page, one per line: node, characters, start and end on the baseline.
use kalka_engine::*;
fn main() {
    let h = std::fs::read_to_string(std::env::args().nth(1).expect("page.html")).unwrap();
    let e = Engine::new(|_| None);
    let p = Page::open(&e, &h, "file:///", 1280.0, 800.0);
    let n = p.query("svg").unwrap();
    for t in p.lines(n) {
        let m = t.matrix;
        let at = |x: f32| (m[0] * x + m[2], m[3] * x + m[5]);
        let (a, b) = (at(t.xs[0]), at(*t.xs.last().unwrap()));
        println!("{} {} {} {:.2} {:.2} {:.2} {:.2} {:?}", t.node, t.from, t.to, a.0, a.1, b.0, b.1, t.rect)
    }
    for l in p.svg_text_runs() {
        eprintln!("{:?} {} {} {:?} {:?} {}", l.text, l.family, l.size, l.color, l.rect, l.letters.len())
    }
}
