//! Checks edits: after each one, the page must be identical to the same page read again from scratch,
//! and everything that changed in the image must fall inside the reported areas.
//! `edits list.tsv [seed]` (with COLORS=1, only colours and shadows); `edits --times page.html` to measure.
use std::time::Instant;
fn url(p: &str) -> String {
    if p.contains("://") { p.into() } else { format!("file://{p}") }
}
fn main() {
    std::thread::Builder::new().stack_size(1 << 30).spawn(run).unwrap().join().unwrap();
}
struct Rng(u64);
impl Rng {
    fn n(&mut self, m: usize) -> usize {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        (self.0 >> 11) as usize % m.max(1)
    }
    fn of<'a, T>(&mut self, v: &'a [T]) -> &'a T {
        &v[self.n(v.len())]
    }
}
const STYLES: [(&str, &str); 26] = [
    ("color", "rgb(200, 30, 90)"), ("background", "rgb(30, 160, 220)"), ("width", "73px"), ("height", "41px"), ("margin-left", "13px"), ("padding", "7px"), ("opacity", "0.6"),
    ("transform", "rotate(8deg)"), ("display", "none"), ("display", "flex"), ("display", "inline"), ("display", ""), ("font-size", "22px"), ("position", "absolute"), ("position", "relative"), ("top", "9px"),
    ("border-radius", "12px"), ("border", "3px solid green"), ("float", "left"), ("overflow", "hidden"), ("z-index", "3"), ("box-shadow", "2px 4px 9px black"), ("filter", "blur(2px)"), ("letter-spacing", "2px"), ("width", ""), ("margin-left", ""),
];
const HTML: [&str; 6] = ["<b>bold</b> and more", "<div style='width:40px;height:20px;background:orange'></div>", "<p class=x>A paragraph</p>", "<ul><li>one<li>two</ul>", "words", "<span style='position:absolute;left:5px;top:6px'>placed</span>"];
const MASKS: [(&str, &str); 6] = [("-kalka-mask", "none"), ("-kalka-mask", "alpha"), ("-kalka-mask", "luminance"), ("-kalka-mask", "outline"), ("left", "25px"), ("transform", "rotate(30deg)")];
const INKS: [(&str, &str); 14] = [
    ("color", "rgb(200, 30, 90)"), ("color", "rgba(0, 90, 200, 0.5)"), ("color", ""), ("background-color", "rgb(30, 160, 220)"), ("background-color", "rgba(230, 60, 20, 0.4)"), ("background-color", "transparent"), ("background-color", ""),
    ("border-color", "green"), ("border-top-color", "currentcolor"), ("box-shadow", "2px 4px 9px black"), ("box-shadow", "0 0 0 3px red, inset 2px 2px 4px blue"), ("text-decoration-color", "orange"), ("outline-color", "teal"), ("background", "linear-gradient(red, blue)"),
];
fn edit(p: &mut kalka_engine::Page, r: &mut Rng) -> String {
    let all: Vec<usize> = p.query_all("body *, body");
    if all.is_empty() {
        return "nothing".into();
    }
    let n = *r.of(&all);
    if std::env::var("COLORS").is_ok() {
        let (k, v) = *r.of(&INKS);
        p.set_style(n, k, v);
        return format!("style {k}: {v} on {n}");
    }
    let what = match r.n(10) {
        0..=3 => {
            let (mut k, mut v) = *r.of(&STYLES);
            // A page that has layer masks changes those too
            if p.query("[style*=kalka-mask]").is_some() && r.n(2) == 0 {
                (k, v) = *r.of(&MASKS)
            }
            p.set_style(n, k, v);
            format!("style {k}: {v}")
        }
        4 | 5 => {
            let t: Vec<usize> = p.children(n).iter().copied().filter(|&c| p.name(c).is_empty() && !p.text(c).trim().is_empty()).collect();
            if t.is_empty() {
                return "nothing".into();
            }
            let t = *r.of(&t);
            p.set_text(t, *r.of(&["Other text", "x", "", "A text clearly longer than the one before"]));
            "text".into()
        }
        6 => {
            let h = *r.of(&HTML);
            let b = p.children(n).to_vec();
            let b = (!b.is_empty() && r.n(2) == 0).then(|| *r.of(&b));
            p.insert_html(n, b, h);
            format!("insert {h}")
        }
        7 => {
            if p.name(n) == "body" {
                return "nothing".into();
            }
            p.remove(n);
            "remove".into()
        }
        8 => {
            let to = *r.of(&all);
            let b = p.children(to).to_vec();
            let b = (!b.is_empty() && r.n(2) == 0).then(|| *r.of(&b));
            p.move_to(n, to, b);
            format!("moved to {to} before {b:?}")
        }
        _ => {
            let k: Vec<usize> = p.query_all("[class], [id]");
            if k.is_empty() {
                return "nothing".into();
            }
            let o = *r.of(&k);
            let a = if p.attr(o, "class").is_some() { "class" } else { "id" };
            let v = p.attr(o, a).unwrap_or("").to_string();
            if r.n(3) == 0 {
                p.remove_attr(n, a)
            } else {
                p.set_attr(n, a, &v)
            }
            format!("{a}={v}")
        }
    };
    format!("{what} on {n} {}", p.name(n))
}
fn run() {
    let a: Vec<String> = std::env::args().skip(1).collect();
    let load = kalka_engine::disk();
    let e = kalka_engine::Engine::new(move |u| load(u));
    if a[0] == "--times" {
        let s = std::fs::read_to_string(&a[1]).unwrap();
        let mut p = kalka_engine::Page::open(&e, &s, &url(&a[1]), 1200.0, 800.0);
        let t = Instant::now();
        p.keep(true);
        println!("prepare {:.2} ms", t.elapsed().as_secs_f64() * 1e3);
        let all = p.query_all("body *");
        let texts: Vec<usize> = all.iter().flat_map(|&n| p.children(n).to_vec()).filter(|&c| p.name(c).is_empty() && p.text(c).trim().len() > 3).collect();
        let lap = |p: &mut kalka_engine::Page, name: &str, f: &dyn Fn(&mut kalka_engine::Page, usize)| {
            let mut v = vec![];
            let mut z = vec![];
            for i in 0..15 {
                f(p, i);
                let t = Instant::now();
                z = p.update();
                v.push(t.elapsed().as_secs_f64() * 1e3)
            }
            v.sort_by(|a, b| a.total_cmp(b));
            println!("{name}: {:.2} ms (worst {:.2}), {} areas, {:.0} px²", v[7], v[14], z.len(), z.iter().map(|z| z[2] * z[3]).sum::<f32>())
        };
        let at = |i: usize| all[(all.len() / 2 + i * 7) % all.len()];
        lap(&mut p, "color", &|p, i| p.set_style(at(i), "background", &format!("rgb({i},9,9)")));
        lap(&mut p, "size", &|p, i| p.set_style(at(0), "width", &format!("{}px", 80 + i)));
        lap(&mut p, "text", &|p, i| p.set_text(texts[(texts.len() / 2 + i) % texts.len()], &format!("Text number {i}")));
        lap(&mut p, "insert", &|p, _| {
            p.insert_html(at(0), None, "<i>one</i>");
        });
        return;
    }
    let seed = a.get(1).and_then(|v| v.parse::<u64>().ok()).unwrap_or(7) * 7919 + 1;
    let quiet = std::env::var("CRASH").is_err();
    if quiet {
        std::panic::set_hook(Box::new(|_| {}))
    }
    let (mut all, mut wrong, mut out, mut dead) = (0, 0, 0, 0);
    for l in std::fs::read_to_string(&a[0]).unwrap().lines() {
        let v: Vec<&str> = l.split('\t').collect();
        let u = url(v[0].split(['#', '?']).next().unwrap());
        let (w, h): (u32, u32) = (v[2].trim().parse().unwrap(), v[3].trim().parse().unwrap());
        let Some(src) = kalka_engine::disk()(&u) else { continue };
        let src = kalka_engine::decode_text(src);
        // A sequence specific to each page: a failure can be replayed alone
        let mut r = Rng(v[0].bytes().fold(seed, |h, c| h.wrapping_mul(31).wrapping_add(c as u64)) | 1);
        let mut log = vec![];
        let res = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            let shot = |p: &kalka_engine::Page| {
                let mut b = vec![0u8; (w * h * 4) as usize];
                p.paint(0, 0, w, h, 1.0, &mut b);
                b
            };
            let mut p = kalka_engine::Page::open(&e, &src, &url(v[0]), w as f32, h as f32);
            p.set_ground([255; 4]);
            p.keep(true);
            let mut was = shot(&p);
            for _ in 0..5 {
                let d = edit(&mut p, &mut r);
                if d == "nothing" {
                    continue;
                }
                log.push(d);
                if r.n(4) == 0 {
                    log.push(edit(&mut p, &mut r))
                }
                let z = p.update();
                let now = shot(&p);
                let f = p.fresh();
                let full = shot(&f);
                let diff = |a: &[u8], b: &[u8], i: usize| (0..4).any(|c| a[i * 4 + c].abs_diff(b[i * 4 + c]) > 2);
                let bad = (0..(w * h) as usize).filter(|&i| diff(&now, &full, i)).count();
                let miss = (0..(w * h) as usize)
                    .filter(|&i| {
                        let (x, y) = ((i as u32 % w) as f32, (i as u32 / w) as f32);
                        diff(&was, &now, i) && !z.iter().any(|z| x + 1.0 > z[0] && y + 1.0 > z[1] && x < z[0] + z[2] && y < z[1] + z[3])
                    })
                    .count();
                // Pieces and texts: same order, same places as when read from scratch (node numbers are kept)
                let list = |p: &kalka_engine::Page| -> Vec<String> {
                    let b = p.boxes().map(|b| format!("{b:?}"));
                    b.chain(p.text_runs().iter().map(|t| format!("{} {:?} {} {:?}", t.node, t.rect, t.after, t.clip))).collect()
                };
                let (a, b) = (list(&p), list(&f));
                if a != b {
                    let i = a.iter().zip(&b).position(|(a, b)| a != b).unwrap_or(a.len().min(b.len()));
                    log.push(format!("LIST {} {} at {i}: {:?} / {:?}", a.len(), b.len(), a.get(i), b.get(i)));
                    return (bad, miss.max(1));
                }
                if miss > 0 && std::env::var("WHERE").is_ok() {
                    let hit = |i: &usize| {
                        let (x, y) = ((*i as u32 % w) as f32, (*i as u32 / w) as f32);
                        diff(&was, &now, *i) && !z.iter().any(|z| x + 1.0 > z[0] && y + 1.0 > z[1] && x < z[0] + z[2] && y < z[1] + z[3])
                    };
                    for i in (0..(w * h) as usize).filter(hit).step_by(1 + miss / 8) {
                        println!("  {},{} {:?} -> {:?}", i as u32 % w, i as u32 / w, &was[i * 4..i * 4 + 3], &now[i * 4..i * 4 + 3])
                    }
                    println!("  areas {z:?}")
                }
                if bad + miss > 0 {
                    return (bad, miss);
                }
                was = now
            }
            (0, 0)
        }));
        all += 1;
        match res {
            Ok((0, 0)) => {}
            Ok((b, m)) => {
                wrong += (b > 0) as u32;
                out += (m > 0) as u32;
                println!("{}\timage {b}\toutside areas {m}\t{}", v[0], log.join(" | "))
            }
            Err(_) => {
                dead += 1;
                println!("{}\tcrash\t{}", v[0], log.join(" | "))
            }
        }
    }
    println!("{all} pages, {wrong} wrong images, {out} areas too small, {dead} crashes")
}
