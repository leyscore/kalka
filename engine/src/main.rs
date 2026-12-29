//! Command line: one image per page.
fn shot(g: &kalka_engine::Tools, src: &str, out: &str, w: u32, h: u32) -> Result<(), String> {
    let url = if src.contains("://") {
        src.to_string()
    } else {
        let p = std::fs::canonicalize(src.split(['#', '?']).next().unwrap()).map_err(|e| format!("{src}: {e}"))?;
        let to = src.find('#').map_or("", |i| &src[i..]);
        let p = p.display().to_string();
        // Windows: the path starts with two bars and a question mark, keep /C:/folder/page.html
        #[cfg(windows)]
        let p = format!("/{}", p.trim_start_matches(r"\\?\").replace('\\', "/"));
        format!("file://{}{to}", p.replace('%', "%25"))
    };
    let l = kalka_engine::shot(g, &url, w, h).ok_or(format!("{src}: cannot read this page"))?;
    // Lossless and fast: the test bench reads the image straight away
    let f = std::io::BufWriter::new(std::fs::File::create(out).map_err(|e| format!("{out}: {e}"))?);
    let e = image::codecs::png::PngEncoder::new_with_quality(f, image::codecs::png::CompressionType::Fast, image::codecs::png::FilterType::Sub);
    use image::ImageEncoder;
    let px: Vec<u8> = l.px.chunks_exact(4).flat_map(|p| [p[0], p[1], p[2]]).collect();
    e.write_image(&px, w, h, image::ExtendedColorType::Rgb8).map_err(|e| e.to_string())
}

fn main() {
    let a: Vec<String> = std::env::args().skip(1).collect();
    let opt = |n: &str| a.iter().position(|x| x == n).and_then(|i| a.get(i + 1));
    let num = |n: &str, d: u32| opt(n).and_then(|v| v.parse().ok()).unwrap_or(d);
    // Deeply nested pages need a lot of stack
    let run = std::thread::Builder::new().stack_size(1 << 30);
    let ok = run
        .spawn({
            let (cmd, src, out, w, h) = (a.first().cloned(), a.get(1).cloned(), opt("-o").cloned().unwrap_or("page.png".into()), num("--width", 1280), num("--height", 800));
            move || match (cmd.as_deref(), src) {
                (Some("shot"), Some(s)) => {
                    let g = kalka_engine::Tools::new(kalka_engine::disk());
                    shot(&g, &s, &out, w, h).map_err(|e| eprintln!("{e}")).is_ok()
                }
                (Some("batch" | "lot"), Some(s)) => {
                    let Ok(t) = std::fs::read_to_string(&s) else {
                        eprintln!("{s}: cannot read");
                        return false;
                    };
                    std::panic::set_hook(Box::new(|_| {}));
                    let mut ok = true;
                    let mut g = kalka_engine::Tools::new(kalka_engine::disk());
                    for l in t.lines() {
                        let v: Vec<&str> = l.split('\t').collect();
                        if v.len() < 4 {
                            continue;
                        }
                        let (w, h) = (v[2].trim().parse().unwrap_or(800), v[3].trim().parse().unwrap_or(600));
                        let r = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| shot(&g, v[0], v[1], w, h)));
                        match r {
                            Ok(Ok(())) => {}
                            Ok(Err(e)) => {
                                eprintln!("{e}");
                                ok = false
                            }
                            Err(e) => {
                                let m = e.downcast_ref::<String>().cloned().or(e.downcast_ref::<&str>().map(|s| s.to_string())).unwrap_or_default();
                                eprintln!("CRASH {} : {m}", v[0]);
                                g = kalka_engine::Tools::new(kalka_engine::disk());
                                ok = false
                            }
                        }
                    }
                    ok
                }
                _ => {
                    eprintln!("kalka-engine shot page.html -o image.png --width 1280 --height 800\nkalka-engine batch list.tsv");
                    false
                }
            }
        })
        .unwrap()
        .join()
        .unwrap_or(false);
    std::process::exit(if ok { 0 } else { 1 })
}
