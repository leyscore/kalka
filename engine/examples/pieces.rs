//! `pieces page.html folder`: each piece of the page, its styles and its drawing alone.
use kalka_engine::{Engine, Page};
fn main() {
    std::thread::Builder::new().stack_size(kalka_engine::STACK).spawn(run).unwrap().join().unwrap()
}
fn run() {
    let a: Vec<String> = std::env::args().skip(1).collect();
    let e = Engine::new(|u| std::fs::read(u.strip_prefix("file://")?).ok());
    let path = std::fs::canonicalize(&a[0]).unwrap();
    let p = Page::open(&e, &std::fs::read_to_string(&path).unwrap(), &format!("file://{}", path.display()), 1280.0, 800.0);
    let names = ["background-color", "background-image", "clip-path", "mask-image", "border-image-source", "-webkit-text-stroke-width", "-webkit-text-stroke-color", "perspective", "width"];
    for (i, b) in p.boxes().enumerate() {
        println!("{i} {:?} {:?} {:?}", b.kind, b.rect, p.box_styles(i, &names).into_iter().map(|v| v.unwrap_or_default()).collect::<Vec<_>>());
        let mut px = vec![0; 1280 * 800 * 4];
        p.paint_box(i, 0, 0, 1280, 800, 1.0, &mut px);
        if let Some(d) = a.get(1).filter(|_| px.iter().any(|v| *v > 0)) {
            image::save_buffer(format!("{d}/{i}.png"), &px, 1280, 800, image::ExtendedColorType::Rgba8).unwrap()
        }
    }
}
