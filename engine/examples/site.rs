//! `site page.html width height output.png output.txt`: whole page on white, and the place of each element marked `data-k`.
fn main() {
    let go = || {
        let a: Vec<String> = std::env::args().skip(1).collect();
        let load = kalka_engine::disk();
        let e = kalka_engine::Engine::new(move |u| load(u));
        let (w, h): (u32, u32) = (a[1].parse().unwrap(), a[2].parse().unwrap());
        let t = std::time::Instant::now();
        let p = kalka_engine::Page::open(&e, &kalka_engine::decode_text(std::fs::read(&a[0]).unwrap()), &format!("file://{}", a[0]), w as f32, h as f32);
        let open = t.elapsed();
        let o: Vec<String> = p
            .query_all("[data-k]")
            .into_iter()
            .map(|n| {
                let r = p.bounds(n).unwrap_or([0.0; 4]);
                format!("{}\t{:.3}\t{:.3}\t{:.3}\t{:.3}", p.attr(n, "data-k").unwrap_or_default(), r[0], r[1], r[2], r[3])
            })
            .collect();
        std::fs::write(&a[4], o.join("\n")).unwrap();
        let tall = (p.content_size().1.round() as u32).clamp(h, 16000);
        let t = std::time::Instant::now();
        let mut px = vec![0; (w * tall * 4) as usize];
        p.paint(0, 0, w, tall, 1.0, &mut px);
        println!("{w}×{tall}, open {open:?}, paint {:?}", t.elapsed());
        let rgb: Vec<u8> = px.chunks_exact(4).flat_map(|p| [0, 1, 2].map(|i| (p[i] as u32 + 255 - p[3] as u32).min(255) as u8)).collect();
        image::save_buffer(&a[3], &rgb, w, tall, image::ColorType::Rgb8).unwrap();
    };
    std::thread::Builder::new().stack_size(1 << 30).spawn(go).unwrap().join().unwrap()
}
