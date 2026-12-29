//! The example of the README: draws a small page and saves it as `hello.png`.
fn main() {
    let run = || {
        let engine = kalka_engine::Engine::new(|_url| None::<Vec<u8>>);
        let page = kalka_engine::Page::open(&engine, "<h1>Hello</h1>", "app://page", 390.0, 844.0);
        let mut pixels = vec![0u8; 390 * 844 * 4];
        page.paint(0, 0, 390, 844, 1.0, &mut pixels);
        image::RgbaImage::from_raw(390, 844, pixels).unwrap().save("hello.png").unwrap()
    };
    std::thread::Builder::new().stack_size(kalka_engine::STACK).spawn(run).unwrap().join().unwrap()
}
