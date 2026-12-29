//! `bounds page.html [width]`: place on screen of each element that has an id.
fn main() {
    let a: Vec<String> = std::env::args().skip(1).collect();
    let e = kalka_engine::Engine::new(|u| std::fs::read(u.strip_prefix("file://")?).ok());
    let w = a.get(1).and_then(|w| w.parse().ok()).unwrap_or(900.0);
    let p = kalka_engine::Page::open(&e, &std::fs::read_to_string(&a[0]).unwrap(), &format!("file://{}", a[0]), w, 600.0);
    for n in p.query_all("[id]") {
        if let Some(r) = p.bounds(n) {
            println!("{} {:.2} {:.2} {:.2} {:.2}", p.attr(n, "id").unwrap_or_default(), r[0], r[1], r[2], r[3])
        }
    }
}
