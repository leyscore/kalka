//! `svg page.html width height output.svg`: the texts of a page as SVG, from `text_runs` and `letter`.
use kalka_engine::{Shape, Seg};
use std::fmt::Write;
fn path(p: &[Seg]) -> String {
    let mut o = String::new();
    for s in p {
        let _ = match s {
            Seg::M(x, y) => write!(o, "M{x} {y}"),
            Seg::L(x, y) => write!(o, "L{x} {y}"),
            Seg::Q(a, b, x, y) => write!(o, "Q{a} {b} {x} {y}"),
            Seg::C(a, b, c, d, x, y) => write!(o, "C{a} {b} {c} {d} {x} {y}"),
            // Letters never contain arcs
            Seg::K(a, b, _, x, y) => write!(o, "Q{a} {b} {x} {y}"),
            Seg::Z => write!(o, "Z"),
        };
    }
    o
}
fn main() {
    std::thread::Builder::new().stack_size(1 << 30).spawn(|| {
        let a: Vec<String> = std::env::args().skip(1).collect();
        let load = kalka_engine::disk();
        let e = kalka_engine::Engine::new(move |u| load(u));
        let (w, h): (f32, f32) = (a[1].parse().unwrap(), a[2].parse().unwrap());
        let p = kalka_engine::Page::open(&e, &kalka_engine::decode_text(std::fs::read(&a[0]).unwrap()), &format!("file://{}", a[0]), w, h);
        let mut o = format!("<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"{w}\" height=\"{h}\"><style>path{{stroke-linejoin:round}}</style>");
        for r in p.text_runs() {
            let m = r.matrix;
            let c = r.color.map(|v| (v * 255.0).round() as u8);
            let _ = write!(o, "<g transform=\"matrix({} {} {} {} {} {})\" fill=\"rgb({} {} {})\" stroke=\"rgb({} {} {})\" stroke-width=\"0\" opacity=\"{}\">", m[0], m[3], m[1], m[4], m[2], m[5], c[0], c[1], c[2], c[0], c[1], c[2], r.color[3]);
            if !r.shape.is_empty() {
                let _ = write!(o, "<path d=\"{}\"/>", path(&r.shape));
            }
            for l in &r.letters {
                let k = r.size / 1000.0;
                let x = l.axes;
                let t = format!("matrix({} {} {} {} {} {})", x[0] * k, x[1] * k, x[2] * k, x[3] * k, l.x, l.y);
                let _ = match p.letter(l.font, l.glyph) {
                    Some(Shape::Contour { path: q, bold }) => write!(o, "<path transform=\"{t}\" stroke-width=\"{bold}\" d=\"{}\"/>", path(&q)),
                    Some(Shape::Image { png, rect: z }) => {
                        use base64::Engine;
                        write!(o, "<image transform=\"{t}\" x=\"{}\" y=\"{}\" width=\"{}\" height=\"{}\" href=\"data:image/png;base64,{}\"/>", z[0], z[1], z[2], z[3], base64::engine::general_purpose::STANDARD.encode(png))
                    }
                    None => Ok(()),
                };
            }
            o += "</g>";
            println!("{:>4} {:>3} {:?} {:?} {} {} {} base {} {:?}", r.node, r.after, r.text, r.rect, r.family, r.size, r.weight, r.baseline, r.underline);
        }
        o += "</svg>";
        std::fs::write(&a[3], o).unwrap()
    }).unwrap().join().unwrap()
}
