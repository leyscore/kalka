//! `element page.html selector output.png [scale]`: draws a single element, without the page around it.
use kalka_engine::{Engine, Page};
fn main() {
    std::thread::Builder::new().stack_size(kalka_engine::STACK).spawn(run).unwrap().join().unwrap()
}
fn run() {
    let a: Vec<String> = std::env::args().skip(1).collect();
    let k: f32 = a.get(3).and_then(|v| v.parse().ok()).unwrap_or(1.0);
    let e = Engine::new(|u| std::fs::read(u.strip_prefix("file://")?).ok());
    let path = std::fs::canonicalize(&a[0]).unwrap();
    let p = Page::open(&e, &std::fs::read_to_string(&path).unwrap(), &format!("file://{}", path.display()), 1280.0, 800.0);
    let n = p.query(&a[1]).expect("element not found");
    let [x, y, w, h] = p.ink_of(n);
    println!("extent {x} {y} {w} {h}");
    let (x0, y0) = ((x * k).floor() as i32, (y * k).floor() as i32);
    let (w, h) = ((((x + w) * k).ceil() as i32 - x0).max(1) as u32, (((y + h) * k).ceil() as i32 - y0).max(1) as u32);
    let mut px = vec![0; (w * h * 4) as usize];
    let t = std::time::Instant::now();
    p.paint_node(n, x0, y0, w, h, k, &mut px);
    println!("{} × {} in {:.2} ms", w, h, t.elapsed().as_secs_f64() * 1e3);
    for c in px.chunks_exact_mut(4) {
        let a = c[3] as u32;
        if a > 0 {
            c[..3].iter_mut().for_each(|v| *v = (*v as u32 * 255 / a).min(255) as u8)
        }
    }
    image::save_buffer(&a[2], &px, w, h, image::ExtendedColorType::Rgba8).unwrap()
}
