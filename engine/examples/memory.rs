//! `memory page.html [sizes]`: memory kept by an open page once it has been drawn.
use std::alloc::{GlobalAlloc, Layout, System};
use std::sync::atomic::{AtomicIsize, Ordering::Relaxed};
struct Count;
static LIVE: AtomicIsize = AtomicIsize::new(0);
static PEAK: AtomicIsize = AtomicIsize::new(0);
static BY: [AtomicIsize; 4096] = [const { AtomicIsize::new(0) }; 4096];
fn note(l: usize, k: isize) {
    let n = LIVE.fetch_add(l as isize * k, Relaxed) + l as isize * k;
    PEAK.fetch_max(n, Relaxed);
    BY[(l / 8).min(4095)].fetch_add(k, Relaxed);
}
static SPY: AtomicIsize = AtomicIsize::new(-1);
static SEEN: AtomicIsize = AtomicIsize::new(0);
/// `SIZE=4096`: shows where a few blocks of this size come from.
fn spy(l: usize) {
    if SPY.load(Relaxed) == l as isize && SEEN.fetch_add(1, Relaxed) % 700 == 699 {
        SPY.store(-1, Relaxed);
        let b = std::backtrace::Backtrace::force_capture().to_string();
        let v: Vec<&str> = b.lines().filter(|x| x.contains("kalka_engine::")).take(6).collect();
        println!("{}\n", v.join("\n"));
        SPY.store(l as isize, Relaxed)
    }
}
unsafe impl GlobalAlloc for Count {
    unsafe fn alloc(&self, l: Layout) -> *mut u8 {
        note(l.size(), 1);
        spy(l.size());
        unsafe { System.alloc(l) }
    }
    unsafe fn dealloc(&self, p: *mut u8, l: Layout) {
        note(l.size(), -1);
        unsafe { System.dealloc(p, l) }
    }
}
#[global_allocator]
static A: Count = Count;
fn main() {
    std::thread::Builder::new().stack_size(kalka_engine::STACK).spawn(run).unwrap().join().unwrap()
}
fn run() {
    let a: Vec<String> = std::env::args().skip(1).collect();
    let html = std::fs::read_to_string(&a[0]).unwrap();
    let e = kalka_engine::Engine::new(|_| None);
    // A first page loads the fonts and the shared rules
    let first = kalka_engine::Page::open(&e, &html, "a:", 1280.0, 800.0);
    drop(first);
    let k0: Vec<isize> = BY.iter().map(|b| b.load(Relaxed)).collect();
    let m0 = LIVE.load(Relaxed);
    PEAK.store(m0, Relaxed);
    if let Some(n) = std::env::var("SIZE").ok().and_then(|v| v.parse().ok()) {
        SPY.store(n, Relaxed)
    }
    let t = std::time::Instant::now();
    let mut p = kalka_engine::Page::open(&e, &html, "a:", 1280.0, 800.0);
    let ms = t.elapsed().as_secs_f64() * 1e3;
    let n = p.query_all("*").len().max(1) as f64;
    let show = |s: &str| println!("{s}: {:.0} KB, {:.0} bytes per element", (LIVE.load(Relaxed) - m0) as f64 / 1e3, (LIVE.load(Relaxed) - m0) as f64 / n);
    println!("{n} elements, {} boxes, opened in {ms:.1} ms, peak {:.0} bytes per element", p.boxes().len(), (PEAK.load(Relaxed) - m0) as f64 / n);
    show("open");
    let sizes = || {
        let mut v: Vec<(isize, usize, isize)> = (0..4096).map(|i| { let c = BY[i].load(Relaxed) - k0[i]; (c * i as isize * 8, i * 8, c) }).collect();
        v.sort_by_key(|x| -x.0);
        for (b, s, c) in v.iter().take(26) {
            println!("{:>9.0} KB  {c:>8} × {s}", *b as f64 / 1e3)
        }
        println!("over 32 KB: {} blocks", BY[4095].load(Relaxed) - k0[4095])
    };
    if a.len() > 1 {
        sizes()
    }
    let mut px = vec![0; 512 * 512 * 4];
    p.paint(0, 0, 512, 512, 1.0, &mut px);
    show("after one tile");
    p.keep(true);
    show("ready to edit");
    if a.len() > 1 {
        sizes()
    }
}
