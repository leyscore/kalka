//! `style page.html "selector" "properties" [width height]`: computed styles, like getComputedStyle.
fn main() {
    let go = || {
        let a: Vec<String> = std::env::args().skip(1).collect();
        let load = kalka_engine::disk();
        let e = kalka_engine::Engine::new(move |u| load(u));
        let n = |i: usize, d| a.get(i).and_then(|v| v.parse().ok()).unwrap_or(d);
        let path = std::fs::canonicalize(&a[0]).unwrap();
        let p = kalka_engine::Page::open(&e, &kalka_engine::decode_text(std::fs::read(&path).unwrap()), &format!("file://{}", path.display()), n(3, 1280.0), n(4, 800.0));
        for x in p.query_all(&a[1]) {
            let o: Vec<String> = a[2].split(',').map(|s| format!("{s}: {}", p.style(x, s).unwrap_or("?".into()))).collect();
            println!("{:?} {}", p.bounds(x), o.join(" | "))
        }
    };
    std::thread::Builder::new().stack_size(1 << 30).spawn(go).unwrap().join().unwrap()
}
