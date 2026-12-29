//! Checks the open page: tiles and whole image must be identical, and close to the command line image.
//! `tiles list.tsv`, or `tiles --frames N page.html` to measure many small pages.
use std::time::Instant;
fn url(p: &str) -> String {
    if p.contains("://") { p.into() } else { format!("file://{p}") }
}
fn mem() -> f64 {
    let s = std::fs::read_to_string("/proc/self/statm").unwrap_or_default();
    s.split(' ').nth(1).and_then(|v| v.parse::<f64>().ok()).unwrap_or(0.0) * 4096.0 / 1e6
}
fn main() {
    std::thread::Builder::new().stack_size(1 << 30).spawn(run).unwrap().join().unwrap();
}
fn run() {
    let a: Vec<String> = std::env::args().skip(1).collect();
    let load = kalka_engine::disk();
    let e = kalka_engine::Engine::new(move |u| load(u));
    if a[0] == "--frames" {
        let n: usize = a[1].parse().unwrap();
        let s = std::fs::read_to_string(&a[2]).unwrap();
        let u = url(&a[2]);
        let t = Instant::now();
        let first = kalka_engine::Page::open(&e, &s, &u, 400.0, 300.0);
        println!("first page {:.2} ms", t.elapsed().as_secs_f64() * 1e3);
        let m = mem();
        let t = Instant::now();
        let v: Vec<kalka_engine::Page> = (0..n).map(|_| kalka_engine::Page::open(&e, &s, &u, 400.0, 300.0)).collect();
        let d = t.elapsed().as_secs_f64() * 1e3;
        println!("{n} pages: {d:.0} ms, that is {:.3} ms and {:.1} KB each, {} pieces", d / n as f64, (mem() - m) * 1e3 / n as f64, first.boxes().len());
        let mut px = vec![0u8; 512 * 512 * 4];
        let t = Instant::now();
        for p in &v {
            p.paint(0, 0, 512, 512, 1.0, &mut px)
        }
        println!("one 512 tile: {:.3} ms", t.elapsed().as_secs_f64() * 1e3 / n as f64);
        return;
    }
    let (mut bad, mut far, mut all) = (0, 0, 0);
    let l = std::fs::read_to_string(&a[0]).unwrap();
    let scale: f32 = a.get(1).and_then(|v| v.parse().ok()).unwrap_or(1.0);
    std::panic::set_hook(Box::new(|_| {}));
    for l in l.lines() {
        let v: Vec<&str> = l.split('\t').collect();
        if v.len() < 4 {
            continue;
        }
        let u = url(v[0].split(['#', '?']).next().unwrap());
        let (w, h): (u32, u32) = (v[2].trim().parse().unwrap(), v[3].trim().parse().unwrap());
        let Some(src) = kalka_engine::disk()(&u) else { continue };
        let src = kalka_engine::decode_text(src);
        let r = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            let p = kalka_engine::Page::open(&e, &src, &url(v[0]), w as f32, h as f32);
            let (sw, sh) = ((w as f32 * scale) as usize, (h as f32 * scale) as usize);
            let mut one = vec![0u8; sw * sh * 4];
            p.paint(0, 0, sw as u32, sh as u32, scale, &mut one);
            let mut many = vec![0u8; sw * sh * 4];
            let t = 256usize;
            let mut px = vec![0u8; t * t * 4];
            for y in (0..sh).step_by(t) {
                for x in (0..sw).step_by(t) {
                    p.paint(x as i32, y as i32, t as u32, t as u32, scale, &mut px);
                    for j in 0..t.min(sh - y) {
                        let n = t.min(sw - x) * 4;
                        let d = ((y + j) * sw + x) * 4;
                        many[d..d + n].copy_from_slice(&px[j * t * 4..j * t * 4 + n])
                    }
                }
            }
            let d = one.chunks_exact(4).zip(many.chunks_exact(4)).filter(|(a, b)| a.iter().zip(*b).any(|(a, b)| a.abs_diff(*b) > 2)).count();
            if std::env::var("WHERE").is_ok() {
                for (i, (a, b)) in one.chunks_exact(4).zip(many.chunks_exact(4)).enumerate().filter(|(_, (a, b))| a.iter().zip(*b).any(|(a, b)| a.abs_diff(*b) > 2)).take(12) {
                    eprintln!("{},{} {a:?} {b:?}", i % sw, i / sw)
                }
            }
            let mut f = 0;
            if scale == 1.0 {
                let t = kalka_engine::Tools::new(kalka_engine::disk());
                if let Some(l) = kalka_engine::shot(&t, &url(v[0]), w, h) {
                    f = l.px.chunks_exact(4).zip(one.chunks_exact(4)).filter(|(a, b)| (0..3).any(|i| a[i].abs_diff((b[i] as u32 + 255 - b[3] as u32).min(255) as u8) > 4)).count()
                }
            }
            (d, f)
        }));
        all += 1;
        match r {
            Ok((0, 0)) => {}
            Ok((d, f)) => {
                bad += (d > 0) as u32;
                far += (f > 0) as u32;
                println!("{}\ttiles {d}\timage {f}", v[0])
            }
            Err(_) => println!("{}\tcrash", v[0]),
        }
    }
    println!("{all} pages, {bad} with different tiles, {far} far from the command line")
}
