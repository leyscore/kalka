//! Times the conversion of a `.fig` message: `cargo run --release --example convert <request>`,
//! where the request is laid out as `fig::convert_packed` takes it.
fn main() {
    let path = std::env::args().nth(1).expect("a request file");
    let input = std::fs::read(path).expect("a readable request file");
    let start = std::time::Instant::now();
    let out = kalka_engine::fig::convert_packed(&input).expect("a valid request");
    eprintln!("{} bytes of JSON in {:?}", out.len(), start.elapsed());
}
