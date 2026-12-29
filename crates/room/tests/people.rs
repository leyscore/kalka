// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Several copies of a document, each changed by someone, with the room between them.
use kalka_doc::{Doc, Id, Kind, NONE, name};
use kalka_room::{Change, Mirror, UpTo, pack, unpack};
use std::collections::VecDeque;
use std::sync::Arc;

const PAGE: &str = r#"<body data-kalka-page="p1" style="background: #eee">
  <div data-kalka-id="a" data-kalka-name="Home" style="width: 400px; height: 300px; position: relative">
    <h1 data-kalka-id="t">Hello <b>you</b></h1>
    <div data-kalka-id="b" data-kalka-props='{"k":{"x":1},"list":[{"id":"q","n":1}]}' style="left: 1px; top: 2px"><p data-kalka-id="c">One</p><p data-kalka-id="d">Two</p></div>
    <svg data-kalka-id="s" viewBox="0 0 9 9"><path d="M0 0L9 9"/></svg>
  </div>
  <div data-kalka-id="e" style="width: 90px"></div>
</body>"#;

fn first() -> Doc {
    let mut d = Doc::new();
    d.read_sheet("styles.css", ".x {\n  color: red;\n}\n");
    let (body, read) = d.read_page(PAGE);
    d.read_in_page(kalka_doc::Page { id: "p1".into(), name: "One".into(), file: "pages/one.html".into(), body, head: read.head, internal: false });
    d.read_text_file("project.json#comments", r#"[{"id":"c1","text":"a"}]"#);
    d.start_history();
    d
}

struct Person {
    d: Doc,
    m: Mirror,
    /// What the server has for them and they have not read yet.
    post: VecDeque<Vec<u8>>,
}
struct Room {
    all: Vec<Person>,
    /// What the server keeps.
    log: Vec<Vec<u8>>,
}
impl Room {
    fn of(n: u32) -> Room {
        let d = first();
        let (m, said) = Mirror::first(&d, 1);
        let log = pack(&said, 1 << 20);
        let mut r = Room { all: vec![Person { d, m, post: VecDeque::new() }], log };
        for i in 2..=n {
            r.come(i)
        }
        r
    }
    fn come(&mut self, by: u32) {
        let all: Vec<Change> = self.log.iter().flat_map(|b| unpack(b).unwrap()).collect();
        let (d, m) = Mirror::open(&all, by).unwrap();
        self.all.push(Person { d, m, post: VecDeque::new() })
    }
    fn send(&mut self, i: usize) {
        let p = &mut self.all[i];
        for b in pack(&p.m.changes(&p.d), 1 << 20) {
            for (k, o) in self.all.iter_mut().enumerate() {
                if k != i {
                    o.post.push_back(b.clone())
                }
            }
            self.log.push(b)
        }
    }
    fn read(&mut self, i: usize) {
        let p = &mut self.all[i];
        while let Some(b) = p.post.pop_front() {
            p.m.apply(&mut p.d, &unpack(&b).unwrap(), None);
        }
    }
    fn calm(&mut self) {
        for _ in 0..12 {
            for i in 0..self.all.len() {
                self.send(i)
            }
            for i in 0..self.all.len() {
                self.read(i)
            }
        }
    }
    fn keep(&mut self, i: usize) {
        self.calm();
        self.log = pack(&self.all[i].m.whole(&self.all[i].d), 1 << 20)
    }
    fn same(&mut self, why: &str) {
        self.calm();
        self.come(99);
        let all: Vec<String> = self.all.iter().map(|p| said(&p.d)).collect();
        for (i, a) in all.iter().enumerate().skip(1) {
            assert!(*a == all[0], "{why}: {i}\n--- first\n{}\n--- other\n{a}", all[0])
        }
        self.all.pop();
    }
}

/// Everything a file would have of a document; declarations and attributes in the order of the alphabet.
fn said(d: &Doc) -> String {
    let mut out = String::new();
    for p in d.pages() {
        out += &format!("# {} {} {} {}\n", p.id, p.name, p.file, p.internal);
        node(d, p.body, 0, &mut out)
    }
    for s in d.sheets() {
        out += &format!("## {}\n{}", s.file, s.css)
    }
    for (n, t) in d.text_files() {
        out += &format!("## {n}\n{t}\n")
    }
    out
}
fn node(d: &Doc, id: Id, level: usize, out: &mut String) {
    let n = d.node(id);
    let mut attrs: Vec<String> = n
        .attrs()
        .iter()
        .map(|a| {
            let mut v: Vec<&str> = if a.name == name::STYLE { a.value.split("; ").collect() } else { vec![&a.value] };
            v.sort();
            format!("{:?}={}", a.name, v.join("; "))
        })
        .collect();
    attrs.sort();
    let at = if d.is_artboard(id) { format!(" at {:?}", d.place(id)) } else { String::new() };
    *out += &format!("{}{:?} {} {} {:?}{at}\n", "  ".repeat(level), n.kind(), n.tag(), attrs.join(" "), n.text());
    let mut words = String::new();
    for c in d.children(id).chain([NONE]) {
        // Two in a row are one in a file.
        if c != NONE && d.node(c).kind() == Kind::Text {
            words += d.node(c).text();
            continue;
        }
        if !words.is_empty() {
            *out += &format!("{}{:?}\n", "  ".repeat(level + 1), std::mem::take(&mut words))
        }
        if c != NONE {
            node(d, c, level + 1, out)
        }
    }
}

struct Dice(u64);
impl Dice {
    fn to(&mut self, n: usize) -> usize {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        (self.0 >> 11) as usize % n.max(1)
    }
    fn of<T: Clone>(&mut self, all: &[T]) -> Option<T> {
        (!all.is_empty()).then(|| all[self.to(all.len())].clone())
    }
}

fn act(d: &mut Doc, r: &mut Dice) {
    let page = r.to(d.pages().len());
    let body = d.pages()[page].body;
    let nodes: Vec<Id> = d.walk(body).skip(1).collect();
    let layers: Vec<Id> = nodes.iter().copied().filter(|n| d.is_layer(*n)).collect();
    let boxes: Vec<Id> = layers.iter().copied().filter(|n| !d.is_text_layer(*n) && d.node(*n).tag() == "div").chain([body]).collect();
    let words: Vec<Id> = nodes.iter().copied().filter(|n| d.node(*n).kind() == Kind::Text).collect();
    let n = r.to(1000);
    match r.to(20) {
        0..4 => {
            if let Some(l) = r.of(&layers) {
                let what = r.of(&["left", "top", "color", "width", "border", "border-left"]).unwrap();
                d.set_style(l, what, &if r.to(5) == 0 { String::new() } else { format!("{n}px") })
            }
        }
        4 => {
            if let Some(l) = r.of(&layers) {
                let x = r.of(&[name::CLASS, name::KALKA_NAME, name::HIDDEN]).unwrap();
                if r.to(3) == 0 { d.remove_attr(l, x) } else { d.set_attr(l, x, &if x == name::HIDDEN { String::new() } else { n.to_string() }) }
            }
        }
        5 | 6 => {
            if let Some(w) = r.of(&words) {
                d.set_text(w, &format!(" words  {n}"))
            }
        }
        7..10 => {
            let (Some(l), Some(to)) = (r.of(&layers), r.of(&boxes)) else { return };
            let kids: Vec<Id> = d.children(to).filter(|c| *c != l).chain([NONE]).collect();
            let before = r.of(&kids).unwrap();
            d.move_to(l, to, before);
        }
        10 | 11 => {
            let to = r.of(&boxes).unwrap();
            let kids: Vec<Id> = d.children(to).chain([NONE]).collect();
            let before = r.of(&kids).unwrap();
            d.begin("Draw");
            let k = d.create(if r.to(3) == 0 { "p" } else { "div" });
            if r.to(2) == 0 {
                let t = d.create_text(&format!("new {n}"));
                d.insert(t, k, NONE)
            }
            d.insert(k, to, before);
            d.set_style(k, "left", "3px");
            d.commit()
        }
        12 => {
            if let Some(l) = r.of(&layers) {
                d.remove(l)
            }
        }
        // A group, as the app makes one: what it holds goes in it.
        13 => {
            if let Some(l) = r.of(&layers) {
                d.begin("Group");
                let g = d.create("div");
                let (p, next) = (d.parent(l).unwrap(), d.next(l).unwrap_or(NONE));
                d.remove(l);
                d.insert(l, g, NONE);
                d.insert(g, p, next);
                d.commit()
            }
        }
        14 | 15 => {
            d.undo();
        }
        16 => {
            d.redo();
        }
        17 => {
            let list = ["c1", "c2", "c3"].iter().filter_map(|i| (r.to(2) == 0).then(|| format!(r#"{{"id":"{i}","text":"{}"}}"#, r.to(9)))).collect::<Vec<_>>();
            d.set_text_file("project.json#comments", &format!("[{}]", list.join(",")));
            let css = d.sheets()[0].css.to_string();
            let to = if r.to(2) == 0 { format!("{css}.y{n} {{\n  top: 0;\n}}\n") } else { css.replacen("color: red", &format!("color: c{n}; left: {n}px"), 1) };
            d.set_sheet("styles.css", &to)
        }
        18 => {
            if d.pages().len() < 3 {
                d.add_page(&format!("Page {n}"));
            } else {
                let mut all = d.pages().to_vec();
                if r.to(2) == 0 { all.rotate_left(1) } else { all.pop(); }
                all[0].name = format!("Named {n}");
                d.set_pages("Pages", all)
            }
        }
        _ => {
            if let Some(l) = r.of(&layers).filter(|l| d.is_artboard(*l)) {
                d.set_place(l, n as f32, 0.5)
            }
        }
    }
}

#[test]
fn everyone_ends_with_the_same_document() {
    let rounds = std::env::var("ROUNDS").ok().and_then(|r| r.parse().ok()).unwrap_or(150);
    for seed in 1..=rounds {
        let mut r = Dice(u64::wrapping_mul(seed, 0x9E37_79B9_7F4A_7C15) | 1);
        let mut room = Room::of(3);
        for step in 0..60 {
            let i = r.to(3);
            match r.to(5) {
                0 => room.send(i),
                1 => {
                    room.read(i);
                }
                _ => act(&mut room.all[i].d, &mut r),
            }
            if step == 40 {
                let i = r.to(3);
                room.keep(i)
            }
            if step % 20 == 19 {
                room.same(&format!("seed {seed} step {step}"))
            }
        }
    }
}

/// Without a server: lines between two people open and break, and what was missed comes by who has it.
#[test]
fn copies_that_lost_each_other_find_what_they_miss() {
    let rounds = std::env::var("ROUNDS").ok().and_then(|r| r.parse().ok()).unwrap_or(150);
    for seed in 1..=rounds {
        let mut r = Dice(u64::wrapping_mul(seed, 0x9E37_79B9_7F4A_7C15) | 1);
        let d = first();
        let (m, said) = Mirror::first(&d, 1);
        let mut all = vec![(Person { d, m, post: VecDeque::new() }, UpTo::default())];
        all[0].1.hear(&said);
        let tell = |all: &mut Vec<(Person, UpTo)>, from: usize, to: usize| {
            let (p, known) = &mut all[from];
            known.hear(&p.m.changes(&p.d));
            let known = UpTo::read(&all[to].1.bytes()).unwrap();
            let c = all[from].0.m.since(&all[from].0.d, &known);
            let theirs = all[from].1.clone();
            let (p, known) = &mut all[to];
            let mine = p.m.changes(&p.d);
            known.hear(&mine);
            known.join(&theirs);
            p.m.apply(&mut p.d, &c, None);
        };
        let come = |all: &mut Vec<(Person, UpTo)>, by: u32| {
            let whole = all[0].0.m.since(&all[0].0.d, &UpTo::default());
            let (d, m) = Mirror::open(&whole, by).unwrap();
            let mut known = UpTo::default();
            known.hear(&whole);
            all.push((Person { d, m, post: VecDeque::new() }, known))
        };
        come(&mut all, 2);
        for step in 0..60 {
            let i = r.to(all.len());
            if r.to(6) == 0 {
                let k = (i + 1 + r.to(all.len() - 1)) % all.len();
                tell(&mut all, i, k)
            } else {
                act(&mut all[i].0.d, &mut r)
            }
            if step == 25 {
                let c = { let p = &mut all[0].0; p.m.changes(&p.d) };
                all[0].1.hear(&c);
                come(&mut all, 3)
            }
        }
        for _ in 0..4 {
            for i in 0..3 {
                tell(&mut all, i, (i + 1) % 3)
            }
        }
        let ends: Vec<String> = all.iter().map(|p| self::said(&p.0.d)).collect();
        for (i, e) in ends.iter().enumerate().skip(1) {
            assert!(*e == ends[0], "seed {seed}: {i}\n--- first\n{}\n--- other\n{e}", ends[0])
        }
        assert!(!all[0].1.is_past(&all[1].1, 0) && !all[1].1.is_past(&all[2].1, 0))
    }
}

/// What a stranger sends is not what a copy says: it changes the document, or nothing, and stops nobody.
#[test]
fn what_is_broken_is_heard_without_harm() {
    let mut r = Dice(77);
    let mut room = Room::of(2);
    for _ in 0..40 {
        act(&mut room.all[0].d, &mut r)
    }
    let one = &mut room.all[0];
    let c = one.m.changes(&one.d);
    let raw = pack(&c, usize::MAX).remove(0);
    let inside = miniz_oxide::inflate::decompress_to_vec(&raw[6..]).unwrap();
    let mut read = 0;
    for _ in 0..3000 {
        let mut b = inside.clone();
        for _ in 0..=r.to(3) {
            let at = r.to(b.len());
            b[at] = r.to(256) as u8
        }
        b.truncate(b.len() - if r.to(2) == 0 { r.to(b.len()) } else { 0 });
        let b = [&raw[..6], &miniz_oxide::deflate::compress_to_vec(&b, 1)].concat();
        if let Some(c) = unpack(&b) {
            let p = &mut room.all[1];
            p.m.apply(&mut p.d, &c, None);
            p.m.whole(&p.d);
            read += 1
        }
    }
    assert!(read > 100, "{read}")
}

fn id(p: &Person, k: &str) -> Id {
    p.d.by_kalka_id(k).unwrap()
}

#[test]
fn two_people_change_one_layer() {
    let mut r = Room::of(2);
    let (a, b) = (id(&r.all[0], "b"), id(&r.all[1], "b"));
    r.all[0].d.set_style(a, "left", "10px");
    r.all[1].d.set_style(b, "top", "20px");
    r.all[1].d.set_attr(b, name::KALKA_PROPS, r#"{"k":{"x":1},"list":[{"id":"q","n":2}]}"#);
    r.all[0].d.set_attr(a, name::KALKA_PROPS, r#"{"k":{"x":5},"list":[{"id":"q","n":1}]}"#);
    r.same("both");
    assert_eq!(r.all[0].d.attr(a, name::STYLE), "left: 10px; top: 20px");
    assert_eq!(r.all[0].d.attr(a, name::KALKA_PROPS), r#"{"k":{"x":5},"list":[{"id":"q","n":2}]}"#);
    // Each takes back what they did, and only that.
    r.all[1].d.undo();
    r.all[1].d.undo();
    r.all[0].d.undo();
    r.same("undone");
    assert_eq!(r.all[1].d.attr(b, name::STYLE), "left: 10px; top: 2px");
}

#[test]
fn a_change_is_small_and_says_nothing_twice() {
    let mut r = Room::of(2);
    let a = id(&r.all[0], "b");
    r.all[0].d.set_style(a, "left", "10px");
    let p = &mut r.all[0];
    assert_eq!((p.m.changes(&p.d).len(), p.m.changes(&p.d).len()), (1, 0));
    // What others did is not said back.
    let b = id(&r.all[1], "t");
    r.all[1].d.remove(b);
    let p = &mut r.all[1];
    let said = p.m.changes(&p.d);
    let o = &mut r.all[0];
    o.m.apply(&mut o.d, &said, None);
    assert_eq!((said.len(), o.m.changes(&o.d).len(), o.d.by_kalka_id("t")), (1, 0, None));
}

#[test]
fn two_people_who_open_a_file_first_do_not_double_it() {
    let (a, b) = (first(), first());
    let (mut ma, said_a) = Mirror::first(&a, 1);
    let (_, said_b) = Mirror::first(&b, 2);
    let mut a = a;
    let before = said(&a);
    ma.apply(&mut a, &said_b, None);
    assert_eq!((said(&a), said_a), (before, said_b));
}

#[test]
fn a_text_someone_types_in_waits() {
    let mut r = Room::of(2);
    let (a, b) = (id(&r.all[0], "c"), id(&r.all[1], "c"));
    let of = |p: &Person, i: Id| p.d.text_of(i);
    let w = r.all[1].d.children(b).next().unwrap();
    r.all[1].d.set_text(w, "Theirs");
    let p = &mut r.all[1];
    let said = p.m.changes(&p.d);
    let p = &mut r.all[0];
    p.m.apply(&mut p.d, &said, Some(a));
    assert_eq!((of(p, a).as_str(), p.m.changes(&p.d).len()), ("One", 0));
    p.m.let_go(&mut p.d);
    assert_eq!((of(p, a).as_str(), p.m.changes(&p.d).len()), ("Theirs", 0));
}

#[test]
fn pictures_go_with_the_changes_until_the_file_has_them() {
    let mut r = Room::of(2);
    let b: Arc<[u8]> = vec![1, 2, 3].into();
    r.all[0].m.add_assets([("assets/a.png".into(), b.clone()), ("../x".into(), b.clone())]);
    let p = &mut r.all[0];
    let said = p.m.changes(&p.d);
    let o = &mut r.all[1];
    let got = o.m.apply(&mut o.d, &said, None);
    assert_eq!(got.assets, [("assets/a.png".into(), b)]);
    let p = &mut r.all[0];
    p.m.in_file(|n| n == "assets/a.png");
    let (whole, _) = (p.m.whole(&p.d), p.m.changes(&p.d));
    let new = Mirror::open(&whole, 7).unwrap().1.apply(&mut Doc::new(), &[], None);
    assert!(new.assets.is_empty());
    let mut m = Mirror::first(&p.d, 5).0;
    assert_eq!(m.apply(&mut p.d, &whole, None).in_file, ["assets/a.png".into()]);
}

/// `cargo test --release -p kalka-room --test people -- --ignored --nocapture`
#[test]
#[ignore = "a measure"]
fn a_hundred_thousand_layers() {
    let mut d = Doc::new();
    d.add_page("Page 1");
    let body = d.pages()[0].body;
    let mut html = String::new();
    for i in 0..1000 {
        html += &format!("<div data-kalka-id=\"f{i}\" style=\"width: 400px; height: 300px\">");
        for k in 0..50 {
            html += &format!("<div data-kalka-id=\"g{i}-{k}\" style=\"position: absolute; left: {k}px; top: {i}px; width: 40px; height: 20px; background-color: #fff\"><p data-kalka-id=\"p{i}-{k}\" style=\"font-size: 12px\">Text {k}</p></div>")
        }
        html += "</div>\n"
    }
    d.read_nodes(&html, body);
    d.start_history();
    let t = std::time::Instant::now();
    let took = |what: &str, t: std::time::Instant| println!("{what}: {:.2} ms", t.elapsed().as_secs_f64() * 1000.0);
    let (mut m, said) = Mirror::first(&d, 1);
    took("first", t);
    let t = std::time::Instant::now();
    let bytes = pack(&said, 900_000);
    took(&format!("pack, {} messages, {} KB", bytes.len(), bytes.iter().map(Vec::len).sum::<usize>() / 1024), t);
    let t = std::time::Instant::now();
    let all: Vec<Change> = bytes.iter().flat_map(|b| unpack(b).unwrap()).collect();
    took("unpack", t);
    let t = std::time::Instant::now();
    let (mut d2, mut m2) = Mirror::open(&all, 2).unwrap();
    took("open", t);
    let l = d.by_kalka_id("g5-5").unwrap();
    let t = std::time::Instant::now();
    d.set_style(l, "left", "77px");
    let said = m.changes(&d);
    took("one change said", t);
    let t = std::time::Instant::now();
    m2.apply(&mut d2, &said, None);
    took("one change heard", t);
    let t = std::time::Instant::now();
    for f in d.children(body).collect::<Vec<_>>() {
        d.set_place(f, 5.0, 5.0)
    }
    let said = m.changes(&d);
    took("a thousand frames moved", t);
    let t = std::time::Instant::now();
    m2.apply(&mut d2, &said, None);
    took("heard", t);
    let t = std::time::Instant::now();
    m.whole(&d);
    took("whole", t);
}
