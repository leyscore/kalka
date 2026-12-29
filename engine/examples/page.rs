//! `page page.html width height output.png [scale]`: draws an open page, on white.
fn main() {
    std::thread::Builder::new().stack_size(1 << 30).spawn(|| {
        let a: Vec<String> = std::env::args().skip(1).collect();
        let load = kalka_engine::disk();
        let e = kalka_engine::Engine::new(move |u| load(u));
        let (w, h): (u32, u32) = (a[1].parse().unwrap(), a[2].parse().unwrap());
        let s = a.get(4).and_then(|v| v.parse().ok()).unwrap_or(1f32);
        let u = format!("file://{}", a[0]);
        let p = kalka_engine::Page::open(&e, &kalka_engine::decode_text(std::fs::read(&a[0]).unwrap()), &u, w as f32, h as f32);
        let (w, h) = ((w as f32 * s) as u32, (h as f32 * s) as u32);
        let mut px = vec![0; (w * h * 4) as usize];
        p.paint(0, 0, w, h, s, &mut px);
        println!("{} pieces, extent {:?}, content {:?}, first pixel {:?}, missing {:?}", p.boxes().len(), p.ink(), p.content_size(), &px[..4], p.missing());
        let rgb: Vec<u8> = px.chunks_exact(4).flat_map(|p| [0, 1, 2].map(|i| (p[i] as u32 + 255 - p[3] as u32).min(255) as u8)).collect();
        image::save_buffer(&a[3], &rgb, w, h, image::ColorType::Rgb8).unwrap();
    }).unwrap().join().unwrap()
}
