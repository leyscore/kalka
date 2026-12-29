//! Checks the holes of the page: erased pixels, refused holes, drawing stopped before an element, edits.
use kalka_engine::*;
fn main() {
    std::thread::Builder::new().stack_size(STACK).spawn(run).unwrap().join().unwrap()
}
fn run() {
    let e = Engine::new(|_| None);
    let html = r#"<!DOCTYPE html><style>body{margin:0;background:#fff}.h{-kalka-hole:open;background:red;width:80px;height:60px}</style>
<div id=wrap style="width:200px;height:100px;background:#00f">
 <div id=a class=h style="border-radius:20px;border:4px solid #000;box-shadow:0 0 0 2px lime"><p id=t style="margin:20px 0 0 20px;width:10px;height:10px;background:#0f0"></p></div></div>
<div id=o style="opacity:.5"><div id=b class=h></div></div>
<div id=r style="overflow:hidden;border-radius:30px;width:60px;height:60px;border:2px solid #000"><div id=c class=h></div></div>
<div style="transform:rotate(10deg);width:80px"><div id=d class=h></div></div>
<div id=o2 style="opacity:.5;position:relative"><div id=e class=h></div></div>"#;
    let mut p = Page::open(&e, html, "", 300.0, 500.0);
    p.keep(true);
    p.update();
    let shot = |p: &Page| {
        let mut v = vec![0; 300 * 500 * 4];
        p.paint(0, 0, 300, 500, 1.0, &mut v);
        v
    };
    let px = |v: &[u8], x: usize, y: usize| <[u8; 4]>::try_from(&v[(y * 300 + x) * 4..][..4]).unwrap();
    let id = |p: &Page, s: &str| p.query(s).unwrap();
    for h in p.holes() {
        println!("{:?} {:?}", p.attr(h.node, "id"), h)
    }
    let v = shot(&p);
    let names: Vec<_> = p.holes().iter().map(|h| p.attr(h.node, "id").unwrap().to_string()).collect();
    assert_eq!(names, ["a", "c", "d"]);
    assert_eq!(px(&v, 60, 20), [0; 4], "hole");
    assert_eq!(px(&v, 40, 2), [0, 0, 0, 255], "border on top");
    assert_eq!(px(&v, 28, 28), [0, 255, 0, 255], "child on top");
    assert_eq!(px(&v, 1, 1), [0, 0, 255, 255], "rounded corner kept");
    assert_eq!(px(&v, 150, 50), [0, 0, 255, 255], "around");
    assert_eq!(px(&v, 40, 130)[3], 255, "hole refused under an opacity");
    let a = id(&p, "#a");
    let mut u = vec![0; 300 * 500 * 4];
    p.paint_under(a, 0, 0, 300, 500, 1.0, &mut u);
    assert_eq!(px(&u, 60, 20), [0, 0, 255, 255], "under");
    assert_eq!(px(&u, 28, 28), [0, 0, 255, 255], "child absent");
    assert_eq!(px(&u, 60, 300), [255; 4], "what follows is absent");
    assert_eq!(shot(&p), v, "paint unchanged after paint_under");
    // Edits: the returned areas cover every difference
    for (sel, k, val) in [("#o2", "opacity", "1"), ("#r", "opacity", ".9"), ("#a", "-kalka-hole", "none"), ("#a", "-kalka-hole", "open"), ("#r", "opacity", "1"), ("#r", "overflow", "visible"), ("#wrap", "filter", "blur(1px)"), ("#a", "border-radius", "3px")] {
        let old = shot(&p);
        let n = id(&p, sel);
        p.set_style(n, k, val);
        let z = p.update();
        let new = shot(&p);
        assert!(new == shot(&p.fresh()), "{sel} {k} {val}: differs from a new page");
        let out = (0..300 * 500).filter(|i| old[i * 4..][..4] != new[i * 4..][..4]).filter(|i| {
            let (x, y) = ((i % 300) as f32 + 0.5, (i / 300) as f32 + 0.5);
            !z.iter().any(|r| x > r[0] - 1.0 && y > r[1] - 1.0 && x < r[0] + r[2] + 1.0 && y < r[1] + r[3] + 1.0)
        });
        assert_eq!(out.count(), 0, "{sel} {k} {val}: areas {z:?}");
        println!("{sel} {k}: {val} -> {} holes", p.holes().len())
    }
    println!("all good")
}
