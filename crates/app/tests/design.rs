// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The right panel, used as a person does.
use kalka_app::{Kalka, Tab};
use kalka_doc::Id;
use kalka_ui::{Harness, Key, Mods};
use std::sync::Arc;

struct Desk {
    h: Harness<Kalka>,
}
/// A document with these layers in one artboard, and nothing picked. `None` without a graphics card.
fn desk(inside: &str) -> Option<Desk> {
    let mut d = kalka_files::blank();
    let board = kalka_files::add_artboard(&mut d, 0, "Home", (0.0, 0.0, 560.0, 620.0));
    d.read_nodes(inside, board);
    d.start_history();
    let mut k = Kalka::new(Arc::new(|| {}));
    k.add(Tab::new(d, None));
    let mut h = Harness::new(k, 1440.0, 1300.0);
    h.open_gpu().then_some(Desk { h })
}
impl Desk {
    fn calm(&mut self) {
        self.h.wait(0.2);
        std::thread::sleep(std::time::Duration::from_millis(60));
        self.h.until(|k| k.now().canvas.as_ref().is_some_and(|c| !c.is_busy()));
        self.h.frame();
        self.h.frame()
    }
    fn named(&self, name: &str) -> Id {
        let e = &self.h.app.now().edit;
        e.doc.walk(e.body()).find(|i| e.doc.is_layer(*i) && e.doc.layer_name(*i) == name).unwrap_or_else(|| panic!("no layer {name}"))
    }
    fn pick(&mut self, names: &[&str]) {
        self.calm();
        let ids: Vec<Id> = names.iter().map(|n| self.named(n)).collect();
        self.h.app.now_mut().edit.pick(ids);
        self.calm()
    }
    fn style(&self, name: &str, what: &str) -> String {
        self.h.app.now().edit.doc.style(self.named(name), what).into()
    }
    /// Types in the field that shows this.
    fn fill(&mut self, shown: &str, to: &str) {
        self.h.click_text(shown);
        self.h.type_text(to);
        self.h.key(Key::Enter, Mods::NONE);
        self.calm()
    }
    /// Presses the button that says this when the pointer stays on it.
    fn tip(&mut self, words: &str) {
        let r = self.h.tipped(words).unwrap_or_else(|| panic!("no button says {words}"));
        let (x, y) = r.center();
        self.h.click(x, y);
        self.calm()
    }
    fn undo(&mut self) {
        self.h.app.now_mut().edit.undo();
        self.calm()
    }
}

const CARD: &str = "<div data-kalka-name='Card' style='position:absolute;left:40px;top:60px;width:360px;height:300px;background:#335ceb;border-radius:12px'>\
<div data-kalka-name='One' style='position:absolute;left:20px;top:20px;width:80px;height:50px;background:#ffffff'></div>\
<div data-kalka-name='Two' style='position:absolute;left:20px;top:90px;width:80px;height:50px;background:#ffffff80'></div></div>";

#[test]
fn a_layer_moves_turns_and_grows_from_its_fields() {
    let Some(mut d) = desk(CARD) else { return };
    d.pick(&["One"]);
    d.fill("80", "80+40");
    assert_eq!(d.style("One", "width"), "120px");
    d.undo();
    assert_eq!(d.style("One", "width"), "80px");
    // The last field at zero is the radius.
    d.fill("0", "30");
    assert_eq!(d.style("One", "border-radius"), "30px");
    d.tip("Rotate 90°");
    assert_eq!(d.style("One", "transform"), "rotate(90deg)");
}

#[test]
fn a_layout_is_turned_on_set_and_taken_away() {
    let Some(mut d) = desk(CARD) else { return };
    d.pick(&["Card"]);
    d.tip("Vertical");
    assert_eq!((d.style("Card", "display").as_str(), d.style("Card", "flex-direction").as_str(), d.style("Card", "gap").as_str()), ("flex", "column", "20px"));
    assert_eq!(d.style("One", "position"), "");
    assert!(d.h.sees("Auto layout"));
    d.tip("Horizontal");
    d.tip("Grid");
    assert!(d.h.sees("Columns"));
    d.tip("Remove auto layout");
    assert_eq!((d.style("Card", "display"), d.style("One", "position")), (String::new(), "absolute".into()));
}

#[test]
fn a_layer_of_a_grid_covers_several_columns() {
    const GRID: &str = "<div data-kalka-name='Grid' style='position:absolute;left:40px;top:60px;width:360px;height:300px;display:grid;grid-template-columns:1fr 1fr 1fr'>\
<div data-kalka-name='Wide' style='grid-column:span 2;height:50px'></div></div>";
    let Some(mut d) = desk(GRID) else { return };
    d.pick(&["Wide"]);
    if let Ok(folder) = std::env::var("KALKA_SHOTS") {
        d.h.shot(&format!("{folder}/span.png"))
    }
    d.fill("2", "3");
    assert_eq!(d.style("Wide", "grid-column"), "span 3");
    d.undo();
    assert_eq!(d.style("Wide", "grid-column"), "span 2");
}

#[test]
fn a_colour_is_typed_dragged_and_undone_at_once() {
    let Some(mut d) = desk(CARD) else { return };
    d.pick(&["Card"]);
    d.fill("335CEB", "f00");
    assert_eq!(d.style("Card", "background-color"), "#ff0000");
    // The square opens the picker beside the panel.
    let r = d.h.find("FF0000").unwrap();
    d.h.click(r.x - 14.0, r.center().1);
    d.h.frame();
    assert!(d.h.sees("Hue") && d.h.sees("Alpha"));
    let hue = d.h.find("Hue").unwrap();
    let steps = d.h.app.now().edit.doc.can_undo();
    assert!(steps);
    d.h.drag((hue.x + 60.0, hue.center().1), (hue.x + 90.0, hue.center().1));
    let green = d.style("Card", "background-color");
    assert_ne!(green, "#ff0000");
    // Grey keeps the hue it came from.
    d.h.click(hue.x + 1.0, hue.y - 100.0);
    assert_ne!(d.style("Card", "background-color"), green);
    d.calm();
    d.undo();
    assert_eq!(d.style("Card", "background-color"), green);
    d.undo();
    assert_eq!(d.style("Card", "background-color"), "#ff0000");
}

#[test]
fn paints_are_added_hidden_and_taken_away() {
    let Some(mut d) = desk(CARD) else { return };
    d.pick(&["One"]);
    d.tip("Add stroke");
    assert_eq!(d.style("One", "outline"), "1px solid #000000");
    d.tip("Add effect");
    assert!(d.style("One", "box-shadow").contains("4px"));
    assert!(d.h.tipped("Blend mode").is_some());
    d.pick(&["One", "Two"]);
    assert!(d.h.sees("Click + to replace mixed fills"));
    d.tip("Add fill");
    assert_eq!(d.style("One", "background-color"), d.style("Two", "background-color"));
}

#[test]
fn a_paint_is_carried_over_another() {
    let Some(mut d) = desk(CARD) else { return };
    d.pick(&["One"]);
    d.tip("Add fill");
    let was = d.style("One", "background-image") + &d.style("One", "background-color");
    let r = d.h.find("FFFFFF").unwrap();
    // By the margin before its square.
    let (x, y) = (r.x - 31.0, r.center().1);
    d.h.drag((x, y), (x, y + 36.0));
    d.calm();
    assert_ne!(d.style("One", "background-image") + &d.style("One", "background-color"), was);
    d.undo();
    assert_eq!(d.style("One", "background-image") + &d.style("One", "background-color"), was);
}

#[test]
fn a_page_has_a_colour_and_takes_frames_of_known_sizes() {
    let Some(mut d) = desk(CARD) else { return };
    d.pick(&[]);
    d.fill("171718", "ff8800");
    let e = &d.h.app.now().edit;
    assert!(e.doc.attr(e.body(), kalka_doc::name::KALKA_PROPS).contains("\"pageBackground\":\"#FF8800\""));
    assert!(d.h.app.own.prefs.page_background);
    d.h.app.now_mut().edit.tool = kalka_edit::Tool::Frame;
    d.calm();
    d.h.click_text("Phone");
    d.h.frame();
    d.h.click_text("iPhone 17");
    d.calm();
    assert_eq!((d.style("iPhone 17", "width").as_str(), d.style("iPhone 17", "height").as_str()), ("402px", "874px"));
    assert!(d.h.sees("Position"));
}

const TEXT: &str = "<p data-kalka-name='Words' style='position:absolute;left:40px;top:60px;margin:0;font-family:Inter;font-size:28px;color:#000'>Some words</p>";
#[test]
fn a_text_changes_its_letters() {
    let Some(mut d) = desk(TEXT) else { return };
    d.pick(&["Words"]);
    d.fill("28", "40");
    assert_eq!(d.style("Words", "font-size"), "40px");
    d.h.click_text("Regular");
    d.h.frame();
    d.h.click_text("Semi bold");
    assert_eq!(d.style("Words", "font-weight"), "600");
    d.tip("Underline");
    assert_eq!(d.style("Words", "text-decoration-line"), "underline");
    d.h.click_text("Original");
    d.h.frame();
    d.h.click_text("Uppercase");
    assert_eq!(d.style("Words", "text-transform"), "uppercase");
}

/// What the words of a text look like, by elements.
fn inside(d: &Desk, name: &str) -> String {
    let e = &d.h.app.now().edit;
    let all: String = e.doc.outer_html(d.named(name));
    // The numbers of elements are not what is looked at.
    let mut out = String::new();
    let mut rest = all.split_once('>').unwrap().1;
    while let Some((a, b)) = rest.split_once(" data-kalka-id=\"") {
        out += a;
        rest = b.split_once('"').unwrap().1
    }
    (out + rest).replace("</p>", "").trim_end().into()
}
/// Chooses the last letters of the text being typed in.
fn choose_last(d: &mut Desk, n: usize) {
    use kalka_edit::{Go, Reach};
    d.h.app.now_mut().with_sight(|e, s| {
        e.go(s, Go::Down, Reach::All, false);
        (0..n).for_each(|_| e.go(s, Go::Left, Reach::One, true))
    });
    d.calm()
}
#[test]
fn a_part_of_a_text_has_its_own_look() {
    let Some(mut d) = desk(TEXT) else { return };
    d.pick(&["Words"]);
    d.h.app.now_mut().edit.write();
    choose_last(&mut d, 5);
    d.fill("28", "44");
    assert_eq!(inside(&d, "Words"), "Some <span style=\"font-size: 44px\">words</span>");
    assert!(d.h.app.now().edit.typing().is_some(), "the panel does not end typing");
    d.tip("Italic");
    d.h.click_text("000000");
    d.h.type_text("ff0000");
    d.h.key(Key::Enter, Mods::NONE);
    d.calm();
    let red = inside(&d, "Words");
    assert!(red.contains("font-style: italic") && red.to_lowercase().contains("color: #ff0000") && red.starts_with("Some <span"), "{red}");
    // The panel says what is chosen.
    assert!(d.h.sees("44"));
    choose_last(&mut d, 7);
    assert!(!d.h.sees("44") && !d.h.sees("28"), "two sizes are chosen");
    // A caret alone: it is for the words to come.
    choose_last(&mut d, 0);
    d.fill("44", "12");
    assert_eq!(inside(&d, "Words"), red);
    assert!(d.h.sees("12"));
    d.h.app.now_mut().edit.type_words("!");
    assert!(inside(&d, "Words").contains("12px"));
    // Left, it is one text again: a size is for all of it, and one step takes it back.
    d.h.app.now_mut().edit.end_typing();
    d.calm();
    let mixed = inside(&d, "Words");
    d.tip("Bold");
    assert_eq!(d.style("Words", "font-weight"), "700");
    d.h.app.now_mut().with_sight(|e, _| e.undo());
    d.calm();
    assert_eq!((inside(&d, "Words"), d.style("Words", "font-weight").as_str()), (mixed, ""));
}
#[test]
fn a_frame_becomes_a_group_or_a_section() {
    let Some(mut d) = desk("<div data-kalka-name='Card' style='position:absolute;left:40px;top:60px;width:200px;height:100px;background:#fff'><div style='width:20px;height:20px'></div></div>") else { return };
    d.pick(&["Card"]);
    d.tip("Convert to");
    d.h.click_text("Section");
    d.calm();
    let kind = |d: &Desk| d.h.app.now().edit.doc.attr(d.named("Card"), kalka_doc::name::KALKA_TYPE).to_string();
    assert_eq!(kind(&d), "", "a section stands on the canvas");
    d.h.click_text("Group");
    d.calm();
    assert_eq!((kind(&d).as_str(), d.style("Card", "background").as_str()), ("group", ""));
    d.undo();
    assert_eq!(kind(&d), "");
}
#[test]
fn a_turned_layer_says_its_own_size() {
    let Some(mut d) = desk("<div data-kalka-type='rectangle' data-kalka-name='Card' style='position:absolute;left:40px;top:60px;width:120px;height:80px;transform:rotate(30deg)'></div>") else { return };
    d.pick(&["Card"]);
    assert!(d.h.sees("120") && d.h.sees("80") && d.h.sees("40") && d.h.sees("60"));
    d.fill("40", "50");
    assert_eq!((d.style("Card", "left").as_str(), d.style("Card", "top").as_str()), ("50px", "60px"));
    // Lined up by the box it is seen in.
    d.tip("Align left");
    let e = &d.h.app.now().edit;
    let (card, board) = (d.named("Card"), d.named("Home"));
    let x = |i| d.h.app.now().canvas.as_ref().unwrap().rect_of(&e.doc, i).unwrap().x;
    assert!((x(card) - x(board)).abs() < 0.1);
}
#[test]
fn a_star_has_as_many_corners_as_asked() {
    let Some(mut d) = desk("<svg data-kalka-type='star' data-kalka-name='Star' style='position:absolute;left:40px;top:60px;width:100px;height:90px' viewBox='0 0 100 90'><polygon points='0,0 100,0 50,90' fill='#ff0000'/></svg>") else { return };
    d.pick(&["Star"]);
    d.fill("5", "7");
    let e = &d.h.app.now().edit;
    let points = |d: &Desk| d.h.app.now().edit.doc.outer_html(d.named("Star")).split_once("points=\"").unwrap().1.split('"').next().unwrap().to_string();
    assert_eq!((kalka_edit::corners_of(&e.doc, d.named("Star")), points(&d).split_whitespace().count()), ((7, Some(0.38)), 14));
    let was = points(&d);
    d.fill("38", "60");
    assert_eq!(kalka_edit::corners_of(&d.h.app.now().edit.doc, d.named("Star")), (7, Some(0.6)));
    assert_ne!(points(&d), was);
    d.undo();
    assert_eq!(points(&d), was);
}
#[test]
fn a_text_has_a_stroke_around_its_letters() {
    let Some(mut d) = desk(TEXT) else { return };
    d.pick(&["Words"]);
    d.h.key(Key::Char('x'), Mods::SHIFT);
    d.calm();
    let line = d.style("Words", "-webkit-text-stroke").to_lowercase();
    assert_eq!((line.as_str(), d.style("Words", "outline").as_str(), d.style("Words", "color").as_str()), ("1px #000000", "", "transparent"));
}

/// Many layers, read once a change and not at each frame.
#[test]
fn a_large_selection_stays_quick() {
    let many: String = (0..3000).map(|i| format!("<div style='position:absolute;left:{}px;top:{}px;width:8px;height:8px;background:#{:06x}'></div>", i % 60 * 9, i / 60 * 9, i * 991)).collect();
    let Some(mut d) = desk(&many) else { return };
    d.calm();
    let e = &mut d.h.app.now_mut().edit;
    let all: Vec<Id> = e.doc.layers(e.doc.layers(e.body()).next().unwrap()).collect();
    e.pick(all);
    d.calm();
    let start = std::time::Instant::now();
    for _ in 0..20 {
        d.h.frame()
    }
    eprintln!("a frame with 3,000 layers picked: {:.2} ms", start.elapsed().as_secs_f32() * 50.0);
    assert!(d.h.sees("3000 layers"));
}

/// Four squares of colour, twice as wide as high, in the files of the document.
fn quarters(d: &Desk, name: &str) {
    let i = image::RgbImage::from_fn(200, 100, |x, y| image::Rgb([[230, 60, 60], [60, 180, 90], [60, 90, 230], [240, 200, 60]][(x / 100 + y / 50 * 2) as usize]));
    let mut b = std::io::Cursor::new(vec![]);
    i.write_to(&mut b, image::ImageFormat::Png).unwrap();
    d.h.app.now().files.add(name, &b.into_inner())
}
/// Another scale, in the picker of a picture.
fn rescale(d: &mut Desk, to: &str) {
    let below = d.h.find("Adjustments").unwrap();
    d.h.click(below.x + 20.0, below.y - 22.0);
    d.h.frame();
    d.h.click_text(to);
    d.calm()
}
/// Paints that a star keeps beside its shape, looked at as well as read.
#[test]
fn a_drawing_takes_a_gradient_a_picture_and_a_tile() {
    let star = |name: &str, x: i32, more: &str, fill: &str| {
        format!("<svg data-kalka-type='star' data-kalka-name='{name}' style='position:absolute;left:{x}px;top:40px;width:120px;height:120px' viewBox='0 0 120 120'>{more}<polygon points='60,0 78,42 120,46 88,74 98,120 60,94 22,120 32,74 0,46 42,42' fill='{fill}'/></svg>")
    };
    let dots = "<defs><pattern id='dots' width='12' height='12' patternUnits='userSpaceOnUse'><circle cx='6' cy='6' r='4' fill='#e0457b'/></pattern></defs>";
    let photo = "<defs><pattern id='q' width='1' height='1' viewBox='0 0 200 100' preserveAspectRatio='xMidYMid slice'><image href='../assets/images/none.png' width='200' height='100'/></pattern></defs>";
    let Some(mut d) = desk(&format!("{}{}{}", star("Dots", 20, dots, "url(#dots)"), star("Sky", 160, "", "#3366ff"), star("Photo", 300, photo, "url(#q)"))) else { return };
    let html = |d: &Desk, n: &str| d.h.app.now().edit.doc.outer_html(d.named(n));
    let swatch = |d: &mut Desk, shown: &str| {
        let r = d.h.find(shown).unwrap_or_else(|| panic!("{shown} is not there"));
        d.h.click(r.x - 14.0, r.center().1);
        d.calm()
    };
    d.pick(&["Sky"]);
    swatch(&mut d, "3366FF");
    d.tip("Gradient");
    assert!(html(&d, "Sky").contains("<lineargradient") && html(&d, "Sky").contains("fill=\"url(#paint-"), "{}", html(&d, "Sky"));
    d.undo();
    assert!(!html(&d, "Sky").contains("<defs"));
    d.h.app.now_mut().edit.redo();
    quarters(&d, "assets/images/q.png");
    {
        // Written once the file is there: a page that asks too early is told once that it is not.
        let photo = d.named("Photo");
        let doc = &mut d.h.app.now_mut().edit.doc;
        let i = doc.walk(photo).find(|i| doc.node(*i).tag() == "image").unwrap();
        doc.begin("Photo");
        doc.set_attr(i, kalka_doc::Name::of("href"), "../assets/images/q.png");
        doc.commit()
    }
    // The picker is still open, on the paint of this one now.
    d.pick(&["Photo"]);
    rescale(&mut d, "Tile");
    assert!(html(&d, "Photo").contains("patternUnits=\"userSpaceOnUse\" width=\"200\" height=\"100\""), "{}", html(&d, "Photo"));
    rescale(&mut d, "Fit");
    d.pick(&["Dots"]);
    assert!(d.h.sees("Pattern"));
    swatch(&mut d, "Pattern");
    let r = d.h.find("Pattern").unwrap();
    d.h.click(r.x + 125.0, r.center().1);
    d.h.type_text("40");
    d.h.key(Key::Enter, Mods::NONE);
    swatch(&mut d, "Pattern");
    assert!(html(&d, "Dots").contains("fill=\"url(#dots)\" fill-opacity=\"0.4\""), "{}", html(&d, "Dots"));
    if let Ok(folder) = std::env::var("KALKA_SHOTS") {
        d.h.shot(&format!("{folder}/drawings.png"))
    }
    d.tip("Solid");
    assert!(!html(&d, "Dots").contains("url(#dots)"));
}

/// Opens the menu of the scale in the picker of the picture that `name` is painted with, and crops it.
fn crops(d: &mut Desk, name: &str) {
    d.pick(&[name]);
    let r = d.h.find("Image").unwrap();
    d.h.click(r.x - 14.0, r.center().1);
    d.h.frame();
    rescale(d, "Crop");
    // The picture is read on a thread of its own.
    d.h.until(kalka_app::crop_is_ready);
    d.calm()
}

#[test]
fn a_picture_is_cropped_by_hand() {
    let Some(mut d) = desk("<div data-kalka-name='Photo' style='position:absolute;left:100px;top:100px;width:200px;height:200px;background-image:url(../assets/images/q.png);background-size:cover'></div>") else { return };
    quarters(&d, "assets/images/q.png");
    crops(&mut d, "Photo");
    // Taken in hand, nothing has changed yet: the whole picture is twice as wide as the layer.
    assert_eq!(d.style("Photo", "background-size"), "cover");
    let (at, zoom) = {
        let t = d.h.app.now();
        let r = t.canvas.as_ref().unwrap().rect_of(&t.edit.doc, d.named("Photo")).unwrap();
        (t.edit.camera.rect_to_view(r), t.edit.camera.zoom)
    };
    let origin = kalka_app::Spots::of(&d.h.app, (1440.0, 1300.0)).stage;
    let mid = (origin.x + at.center().0, origin.y + at.center().1);
    d.h.drag(mid, (mid.0 + 50.0 * zoom, mid.1));
    d.calm();
    assert_eq!(d.style("Photo", "background-size"), "200% 100%");
    assert_eq!(d.style("Photo", "background-position"), "25% 0px");
    // The corner at the bottom right, about the one across.
    let corner = (mid.0 + 250.0 * zoom, mid.1 + 100.0 * zoom);
    d.h.drag(corner, (corner.0 + 400.0 * zoom, corner.1));
    d.calm();
    assert_eq!(d.style("Photo", "background-size"), "400% 200%");
    if let Ok(folder) = std::env::var("KALKA_SHOTS") {
        d.h.shot(&format!("{folder}/crop.png"))
    }
    d.undo();
    assert_eq!(d.style("Photo", "background-size"), "200% 100%");
    d.h.key(Key::Enter, Mods::NONE);
    d.calm();
    // Put down: the same drag moves the layer.
    d.h.drag(mid, (mid.0 + 30.0, mid.1));
    d.calm();
    assert_ne!(d.style("Photo", "left"), "100px");
    assert_eq!(d.style("Photo", "background-position"), "25% 0px")
}

/// Colours in two modes, and sizes in two.
fn themed(d: &mut Desk) {
    use kalka_parts::variables::{VariableKind, Variables};
    let doc = &mut d.h.app.now_mut().edit.doc;
    let mut v = Variables::of(doc);
    for (name, kind, value, second, other) in [("Colors", VariableKind::Color, "#335ceb", "Dark", "#101014"), ("Sizes", VariableKind::Number, "12px", "Phone", "4px")] {
        let c = v.add_collection(doc, name);
        v.collections[c].modes[0].name = if c == 0 { "Light" } else { "Desktop" }.into();
        let id = v.add(doc, c, "card", kind, value);
        let m = v.add_mode(doc, c, second, 0);
        v.set(&id, m, other);
    }
    v.save(doc, "Variables");
}

#[test]
fn a_theme_is_shown_on_the_page_and_given_to_a_frame() {
    let card = CARD.replace("background:#335ceb;border-radius:12px", "background:var(--color-card);border-radius:12px");
    let Some(mut d) = desk(&card) else { return };
    d.pick(&[]);
    assert!(!d.h.sees("Collections"));
    themed(&mut d);
    d.calm();
    assert!(d.h.sees("Variables") && d.h.sees("Collections"));
    let steps = d.h.app.now().edit.doc.steps();
    d.h.click_text("Dark");
    d.calm();
    d.pick(&["Card"]);
    let ink = |d: &Desk| d.h.app.now().edit.doc.look(d.named("Card"), "background").to_string();
    assert!(d.h.sees("card") && ink(&d) == "#101014", "the card shows the colour of the theme chosen");
    assert_eq!(d.h.app.now().edit.doc.steps(), steps, "what the canvas shows is no edit");
    d.h.click_text("same as the page");
    d.calm();
    d.h.click_text("Light");
    d.calm();
    assert_eq!(ink(&d), "#335ceb");
    let set = |d: &Desk, what: &str| d.h.app.now().edit.doc.attr(d.named("Card"), kalka_doc::Name::of(what)).to_string();
    assert_eq!(set(&d, "data-colors"), "light");
    d.h.click_text("Auto");
    d.calm();
    assert!(ink(&d) == "#101014" && d.h.sees("This frame and everything inside it."));
    // Any collection, beside "Appearance", on several layers at once.
    d.pick(&["One", "Two"]);
    d.tip("Variable modes");
    d.h.click_text("Phone");
    d.calm();
    assert!(d.h.sees("Sizes"));
    let one = d.named("One");
    assert_eq!(d.h.app.now().edit.doc.attr(one, kalka_doc::Name::of("data-sizes")), "phone");
    d.undo();
    assert!(!d.h.sees("Sizes"));
}

#[test]
fn a_layer_is_given_a_tag_and_classes() {
    let Some(mut d) = desk(&format!("{CARD}{TEXT}")) else { return };
    let tag = |d: &Desk, n: &str| d.h.app.now().edit.doc.node(d.named(n)).tag().to_string();
    d.pick(&["Card"]);
    assert!(!d.h.sees("Classes"));
    d.tip("More");
    d.h.click_text("HTML");
    d.calm();
    d.h.click_text("Auto (div)");
    d.h.frame();
    d.h.click_text("section");
    d.calm();
    assert_eq!(tag(&d, "Card"), "section");
    d.fill("hero card", "card");
    assert_eq!(d.style("Card", "background"), "");
    assert_eq!(d.style("Card", "width"), "360px");
    assert!(d.h.sees("335CEB"), "the class gives the colour");
    let css = |d: &Desk| d.h.app.now().edit.doc.sheets().iter().find(|s| s.file == "styles.css").unwrap().css.to_string();
    assert!(css(&d).contains(".card {"));
    d.fill("335CEB", "ff0000");
    assert!(d.h.sees("1 value of its own"));
    d.h.click_text("Reset to class");
    d.calm();
    assert!(d.h.sees("335CEB") && !d.h.sees("1 value of its own"));
    d.fill("335CEB", "ff0000");
    d.h.click_text("Update class");
    d.calm();
    assert!(css(&d).contains("#ff0000") && !d.h.sees("1 value of its own"));
    // A title keeps the letters it had.
    d.pick(&["Words"]);
    let size = |d: &Desk| d.h.app.now().edit.doc.look(d.named("Words"), "font-size").to_string();
    let was = size(&d);
    d.tip("More");
    d.h.click_text("HTML");
    d.calm();
    let shown = if tag(&d, "Words") == "span" { "Auto (span)".to_string() } else { tag(&d, "Words") };
    d.h.click_text(&shown);
    d.h.frame();
    d.h.click_text("h1");
    d.calm();
    assert_eq!((tag(&d, "Words").as_str(), size(&d)), ("h1", was));
    assert!(!d.style("Words", "font-weight").is_empty());
}

/// `KALKA_SHOTS=folder cargo test -p kalka-app --test design pictures`
#[test]
fn pictures() {
    let Ok(folder) = std::env::var("KALKA_SHOTS") else { return };
    const MORE: &str = "<div data-kalka-name='Laid' style='position:absolute;left:40px;top:380px;width:360px;height:200px;display:flex;flex-direction:column;gap:12px;padding:16px;background:linear-gradient(180deg,#335ceb,#ffffff00);border-radius:8px 0 0 8px;outline:2px dashed #ff8800;outline-offset:-2px;box-shadow:0 4px 12px 0 #00000040'>\
<div data-kalka-name='Kid' style='width:80px;height:50px;background:#fff'></div></div>\
<div data-kalka-name='Cells' style='position:absolute;left:420px;top:380px;width:120px;height:200px;display:grid;grid-template-columns:1fr 1fr;padding:4px 8px 4px 2px;background:#fff'></div>";
    let mut d = desk(&format!("{CARD}{TEXT}{MORE}")).unwrap();
    d.h.scale = 2.0;
    let theme = if std::env::var("KALKA_LIGHT").is_ok() { kalka_prefs::Theme::Light } else { kalka_prefs::Theme::Dark };
    d.h.app.own.prefs.set(|p| p.theme = theme);
    for (name, ids) in [("board", &["Home"][..]), ("one", &["One"]), ("two", &["One", "Two"]), ("laid", &["Laid"]), ("cells", &["Cells"]), ("kid", &["Kid"]), ("words", &["Words"])] {
        d.pick(ids);
        d.h.shot(&format!("{folder}/{name}.png"))
    }
    d.pick(&[]);
    d.h.shot(&format!("{folder}/page.png"));
    d.h.app.now_mut().edit.tool = kalka_edit::Tool::Frame;
    d.calm();
    d.h.click_text("Phone");
    d.calm();
    d.h.shot(&format!("{folder}/sizes.png"));
    d.h.app.now_mut().edit.tool = kalka_edit::Tool::Move;
    let shot = |d: &mut Desk, name: &str| {
        d.h.frame();
        d.h.frame();
        d.h.shot(&format!("{folder}/{name}.png"));
        d.h.key(Key::Esc, Mods::NONE);
    };
    d.pick(&["Words"]);
    d.tip("Text settings");
    shot(&mut d, "text-settings");
    d.pick(&["Words"]);
    let r = d.h.tipped("Font weight").unwrap();
    d.h.click(r.x + 20.0, r.y - 18.0);
    d.h.wait(0.3);
    shot(&mut d, "fonts");
    d.pick(&["Laid"]);
    let r = d.h.find("Linear").unwrap();
    d.h.click(r.x + 4.0, r.center().1);
    shot(&mut d, "gradient");
    d.pick(&["Laid"]);
    d.tip("Stroke settings");
    shot(&mut d, "stroke");
    d.pick(&["Card"]);
    let r = d.h.find("335CEB").unwrap();
    d.h.click(r.x - 14.0, r.center().1);
    shot(&mut d, "solid");
    d.pick(&["Card"]);
    let r = d.h.find("335CEB").unwrap();
    d.h.click(r.x - 14.0, r.center().1);
    d.h.frame();
    d.tip("Image");
    shot(&mut d, "image");
    d.pick(&["Card"]);
    d.tip("Add layout guide");
    d.tip("Add layout guide");
    d.h.click_text("Grid 10px");
    d.h.frame();
    d.h.click_text("Columns");
    d.calm();
    d.tip("Settings");
    shot(&mut d, "guides");
    d.pick(&["Card"]);
    d.h.key(Key::Char('i'), Mods::NONE);
    // Over the corner of a white square.
    d.h.event(kalka_ui::Event::Move { x: 760.0, y: 500.0 });
    for _ in 0..4 {
        d.h.pixels();
        std::thread::sleep(std::time::Duration::from_millis(20))
    }
    shot(&mut d, "eyedropper");
    themed(&mut d);
    d.pick(&[]);
    shot(&mut d, "page-theme");
    d.pick(&["Card"]);
    d.h.click_text("same as the page");
    d.tip("Variable modes");
    d.h.click_text("Phone");
    d.calm();
    shot(&mut d, "frame-theme");
    d.pick(&["Card"]);
    d.tip("Variable modes");
    shot(&mut d, "modes");
    d.pick(&["Card"]);
    d.tip("More");
    d.h.click_text("HTML");
    d.calm();
    d.fill("hero card", "card");
    d.h.shot(&format!("{folder}/html.png"));
    d.h.click_text("Auto (div)");
    shot(&mut d, "tag");
    let star = "<svg data-kalka-type='star' data-kalka-name='Star' style='position:absolute;left:440px;top:40px;width:90px;height:90px' viewBox='0 0 90 90'><polygon points='0,0 90,0 45,90' fill='#ff8800'/></svg>";
    let mut d = desk(&format!("{CARD}{TEXT}{star}")).unwrap();
    d.h.scale = 2.0;
    d.h.app.own.prefs.set(|p| p.theme = theme);
    d.pick(&["Star"]);
    d.fill("5", "8");
    shot(&mut d, "star");
    d.pick(&["Home"]);
    d.tip("Convert to");
    shot(&mut d, "becomes");
    d.pick(&["Words"]);
    d.h.app.now_mut().edit.write();
    choose_last(&mut d, 5);
    d.fill("28", "44");
    d.tip("Bold");
    d.h.click_text("000000");
    d.h.type_text("ff0000");
    d.h.key(Key::Enter, Mods::NONE);
    d.calm();
    shot(&mut d, "part");
}

#[test]
fn a_frame_gets_layout_guides() {
    let Some(mut d) = desk(CARD) else { return };
    let kept = |d: &Desk| kalka_style::guides::guides(&d.h.app.now().edit.doc, d.named("Card"));
    d.pick(&["One"]);
    assert!(!d.h.sees("Layout guide"), "nothing is laid in it");
    d.pick(&["Card"]);
    d.tip("Add layout guide");
    assert!(d.h.sees("Grid 10px"));
    d.h.click_text("Grid 10px");
    d.h.frame();
    d.h.click_text("Columns");
    d.calm();
    assert!(d.h.sees("5 columns"));
    d.tip("Settings");
    assert!(d.h.sees("Gutter") && d.h.sees("Stretch"));
    d.fill("5", "3");
    d.fill("20", "16");
    let g = &kept(&d)[0];
    assert_eq!((g.count, g.gutter, g.is_stretched()), (Some(3.0), 16.0, true));
    d.h.click_text("Stretch");
    d.h.frame();
    d.h.click_text("Center");
    d.calm();
    d.fill("3", "auto");
    assert!(d.h.sees("Columns (10px)"));
    d.fill("FF0000", "0000ff");
    let g = &kept(&d)[0];
    assert_eq!((g.count, g.color.digits().as_str(), (g.color.a * 100.0).round()), (None, "0000FF", 10.0));
    d.undo();
    assert_eq!(kept(&d)[0].color.digits(), "FF0000");
    d.tip("Remove");
    assert!(kept(&d).is_empty());
}

#[test]
fn the_eyedropper_takes_what_the_window_shows() {
    let Some(mut d) = desk(CARD) else { return };
    d.pick(&["One"]);
    // The middle of the blue card, away from the white squares.
    let at = {
        let t = d.h.app.now();
        let r = t.canvas.as_ref().unwrap().rect_of(&t.edit.doc, d.named("Card")).unwrap();
        let v = t.edit.camera.rect_to_view(r);
        // The canvas starts after the rail and the layers, under the bar.
        (356.0 + v.x + v.w * 0.7, 53.0 + v.y + v.h * 0.8)
    };
    // The window draws what the card is asked about.
    let take = |d: &mut Desk| {
        for _ in 0..3 {
            d.h.pixels();
            std::thread::sleep(std::time::Duration::from_millis(20))
        }
        d.h.click(at.0, at.1);
        for _ in 0..5 {
            d.h.pixels();
            std::thread::sleep(std::time::Duration::from_millis(20))
        }
        d.calm()
    };
    let r = d.h.find("FFFFFF").unwrap();
    d.h.click(r.x - 14.0, r.center().1);
    d.h.frame();
    d.tip("Pick a color from the screen");
    assert!(!d.h.sees("Hue"), "the picker leaves the window");
    take(&mut d);
    assert_eq!(d.style("One", "background-color"), "#335ceb");
    assert!(d.h.sees("Hue"), "and comes back");
    d.h.key(Key::Esc, Mods::NONE);
    d.pick(&["Two"]);
    d.h.key(Key::Char('i'), Mods::NONE);
    take(&mut d);
    // How much it lets through is its own.
    assert_eq!(d.style("Two", "background-color"), "#335ceb80");
    d.undo();
    assert_eq!(d.style("Two", "background"), "#ffffff80");
    d.h.key(Key::Char('i'), Mods::NONE);
    d.h.key(Key::Esc, Mods::NONE);
    assert_eq!(d.h.app.now().edit.picked().len(), 1, "Esc only puts the eyedropper down");
}

#[test]
fn fill_and_stroke_change_places() {
    let Some(mut d) = desk("<div data-kalka-type='rectangle' data-kalka-name='Card' style='position: absolute; left: 20px; top: 20px; width: 90px; height: 60px; background-color: #ff0000; border: 3px dashed #0000ff'></div><div data-kalka-type='rectangle' data-kalka-name='Bare' style='position: absolute; left: 20px; top: 120px; width: 90px; height: 60px; background-color: #00ff00'></div>") else { return };
    d.pick(&["Card", "Bare"]);
    d.h.key(Key::Char('x'), Mods::SHIFT);
    d.calm();
    assert_eq!(d.style("Card", "background-color").to_lowercase(), "#0000ff");
    assert!(d.style("Card", "border").to_lowercase().contains("3px dashed #ff0000"), "{}", d.style("Card", "border"));
    assert_eq!(d.style("Bare", "background-color"), "");
    assert!(d.style("Bare", "outline").to_lowercase().contains("1px solid #00ff00"), "{}", d.style("Bare", "outline"));
    d.h.key(Key::Char('/'), Mods::ALT);
    d.h.key(Key::Char('/'), Mods::SHIFT);
    d.calm();
    assert_eq!((d.style("Card", "background-color"), d.style("Card", "border"), d.style("Bare", "outline")), Default::default());
    (0..3).for_each(|_| d.undo());
    assert_eq!(d.style("Card", "background-color"), "#ff0000");
}

/// The live background of a layer.
fn shade_of(d: &Desk, name: &str) -> Option<kalka_shade::Shade> {
    kalka_shade::Shade::of(&d.h.app.now().edit.doc, d.named(name))
}

#[test]
fn a_frame_gets_a_live_background() {
    let Some(mut d) = desk(r#"<div data-kalka-name="Card" style="position:absolute;left:40px;top:40px;width:420px;height:260px;border-radius:24px"><p data-kalka-name="Words" style="position:absolute;left:24px;top:24px;color:#fff;font-size:32px">Over it</p></div>"#) else { return };
    let shot = |d: &mut Desk, name: &str| {
        if let Ok(to) = std::env::var("KALKA_SHOTS") {
            d.h.shot(&format!("{to}/{name}.png"))
        }
    };
    d.pick(&["Words"]);
    assert!(!d.h.sees("Shader"), "a text has no box to fill");
    d.pick(&["Card"]);
    d.tip("Add shader");
    let first = shade_of(&d, "Card").expect("it has one");
    assert_eq!((first.preset.name(), first.speed), ("mesh-gradient", 0.5));
    shot(&mut d, "shader");

    d.fill("80", "35");
    assert_eq!(shade_of(&d, "Card").map(|s| s.param("distortion")), Some(0.35));
    d.h.click_text("Mesh gradient");
    d.h.frame();
    shot(&mut d, "shader list");
    let r = d.h.find("Metaballs").expect("it is offered");
    d.h.move_to(r.center().0, r.center().1 - 30.0);
    d.h.frame();
    assert_eq!(shade_of(&d, "Card").map(|s| s.preset.name()), Some("mesh-gradient"), "only the canvas shows it");
    assert_eq!(kalka_app::tried(&d.h.app).map(|t| t.1.preset.name()), Some("metaballs"));
    d.h.frame();
    d.h.frame();
    shot(&mut d, "shader tried");
    d.h.click_text("Waves");
    d.calm();
    let s = shade_of(&d, "Card").unwrap();
    assert_eq!((s.preset.name(), s.colors.len()), ("waves", 2));
    assert!(kalka_app::tried(&d.h.app).is_none());
    shot(&mut d, "shader waves");
    d.undo();
    assert_eq!(shade_of(&d, "Card").map(|s| s.preset.name()), Some("mesh-gradient"));
    d.tip("Add color");
    assert_eq!(shade_of(&d, "Card").map(|s| s.colors.len()), Some(5));
    d.tip("Remove shader");
    assert_eq!(shade_of(&d, "Card"), None)
}

#[test]
fn an_artboard_is_tweaked_as_a_whole() {
    let screen = "<div data-kalka-name='Card' style='position:absolute;left:40px;top:40px;width:480px;display:flex;flex-direction:column;gap:16px;padding:24px;background:#ffffff;border-radius:12px;box-shadow:0px 8px 24px 0px #0000001f'><p data-kalka-name='Title' style='margin:0;font-family:Inter;font-size:32px;color:#111827'>A calmer inbox</p><p data-kalka-name='Text' style='margin:0;font-family:Inter;font-size:16px;color:#6b7280'>Letters in one place, answered when you choose.</p><div data-kalka-name='Button' style='align-self:start;padding:10px 18px;border-radius:8px;background:#2f5bea;display:flex'><p style='margin:0;font-family:Inter;font-size:14px;color:#ffffff'>Start</p></div></div>";
    let Some(mut d) = desk(screen) else { return };
    let shot = |d: &mut Desk, name: &str| {
        if let Ok(folder) = std::env::var("KALKA_SHOTS") {
            d.h.shot(&format!("{folder}/{name}.png"))
        }
    };
    let look = |d: &Desk, name: &str, what: &str| d.h.app.now().edit.doc.look(d.named(name), what).to_lowercase();
    d.pick(&["Home"]);
    d.tip("Create tweaks");
    d.calm();
    shot(&mut d, "tweaks");
    let steps = d.h.app.now().edit.doc.steps();
    // A drag is one step, and the bar goes where the pointer is.
    let r = d.h.find("Spacing").unwrap();
    let y = r.center().1;
    let end = d.h.tipped("Slider settings").unwrap().right() - 5.0;
    d.h.drag((r.x + 60.0, y), (end - 20.0, y));
    d.calm();
    assert_eq!(d.h.app.now().edit.doc.steps(), steps + 1);
    let gap: f32 = look(&d, "Card", "gap").trim_end_matches("px").parse().unwrap();
    assert!(gap > 24.0, "{gap}");
    // Twice puts it back.
    d.h.double_click(r.x + 5.0, y);
    d.calm();
    assert_eq!(look(&d, "Card", "gap"), "16px");
    d.h.click_text("Dark mode");
    d.calm();
    assert_eq!(look(&d, "Card", "background"), "#090909");
    let r = d.h.find("Color").unwrap();
    d.h.click(end - 14.0 - 64.0, r.center().1);
    d.calm();
    shot(&mut d, "tweaks-dark");
    assert_ne!(look(&d, "Button", "background"), "#2f5bea");
    // Kept under a name, put back, then used.
    d.h.click_text("Save as preset");
    d.h.frame();
    d.h.type_text("Night");
    d.h.key(Key::Enter, Mods::NONE);
    d.calm();
    assert!(d.h.sees("Night") && !d.h.sees("Preset 1"));
    d.tip("Slider settings");
    d.h.frame();
    shot(&mut d, "tweaks-menu");
    d.h.click_text("Reset all sliders");
    d.calm();
    assert_eq!(look(&d, "Card", "background"), "#ffffff");
    d.h.click_text("Night");
    d.calm();
    assert_eq!(look(&d, "Card", "background"), "#090909");
    // A layer alone has none of it.
    d.pick(&["Card"]);
    assert!(!d.h.sees("Tweaks"))
}

#[test]
fn a_stroke_swells_and_takes_a_brush() {
    let line = "<svg data-kalka-name='Line' viewBox='0 0 400 200' style='position:absolute;left:60px;top:80px;width:400px;height:200px;overflow:visible'><path d='M 0 150 C 100 -50 200 250 400 20' fill='none' stroke='#2f5bea' stroke-width='14'></path></svg>";
    let Some(mut d) = desk(line) else { return };
    let shot = |d: &mut Desk, name: &str| {
        if let Ok(folder) = std::env::var("KALKA_SHOTS") {
            d.h.shot(&format!("{folder}/{name}.png"))
        }
    };
    let brush = |d: &Desk| kalka_edit::brush_of(&d.h.app.now().edit.doc, d.named("Line"));
    d.pick(&["Line"]);
    d.tip("Stroke settings");
    assert!(d.h.sees("Dashed stroke"));
    d.tip("Eye");
    shot(&mut d, "swell-profile");
    assert_eq!(kalka_edit::widths_of(&d.h.app.now().edit.doc, d.named("Line")).len(), 3);
    assert!(!d.h.sees("Dashed stroke"));
    let now = d.h.app.now();
    let line = kalka_style::stroke::strokes(kalka_style::Said::of(&now.edit.doc), d.named("Line"));
    assert_eq!((line.list[0].paint.opacity, line.list[0].weight), (1.0, 14.0));
    d.tip("Uniform");
    d.tip("Leaves");
    d.fill("150", "200");
    shot(&mut d, "swell-brush");
    assert!(brush(&d).is_some_and(|b| b.gap == 2.0 && b.seed == 1));
    d.h.click_text("Shuffle");
    d.calm();
    assert_eq!(brush(&d).map(|b| b.seed), Some(2));
    d.tip("Ribbon");
    shot(&mut d, "swell-ribbon");
    d.h.click_text("Remove");
    d.calm();
    assert_eq!(brush(&d), None);
    d.undo();
    assert!(brush(&d).is_some())
}

#[test]
fn a_table_and_a_field_have_their_settings() {
    let html = "<table data-kalka-name='Plans' style='position:absolute;left:40px;top:40px;width:400px;border-collapse:collapse'><tr><th data-kalka-name='Plan'>Plan</th><th data-kalka-name='Price'>Price</th></tr>\
        <tr><td data-kalka-name='Free'>Free</td><td data-kalka-name='Zero'>0</td></tr><tr><td data-kalka-name='Pro'>Pro</td><td data-kalka-name='Nine'>9</td></tr></table>\
        <select data-kalka-name='Size' name='size' style='position:absolute;left:40px;top:240px;width:200px;height:36px'><option>Small</option><option>Large</option></select>\
        <input data-kalka-name='Mail' type='email' placeholder='you@example.com' style='position:absolute;left:40px;top:300px;width:200px;height:36px'>\
        <details data-kalka-name='More' style='position:absolute;left:40px;top:360px;width:300px'><summary>Details</summary><p data-kalka-name='Hidden'>Hidden words</p></details>";
    let Some(mut d) = desk(html) else { return };
    let shot = |d: &mut Desk, name: &str| {
        if let Ok(folder) = std::env::var("KALKA_SHOTS") {
            d.h.shot(&format!("{folder}/{name}.png"))
        }
    };
    let page = |d: &Desk, name: &str| d.h.app.now().edit.doc.outer_html(d.named(name));
    d.pick(&["Zero"]);
    d.tip("Add row below");
    assert_eq!(page(&d, "Plans").matches("<tr").count(), 4);
    d.undo();
    d.pick(&["Zero"]);
    d.tip("Move row down");
    let now = page(&d, "Plans");
    assert!(now.find("Nine") < now.find("Zero"), "{now}");
    d.pick(&["Zero"]);
    d.tip("Text align right");
    assert_eq!((d.style("Zero", "text-align"), d.style("Price", "text-align")), ("right".into(), "right".into()));
    shot(&mut d, "table");
    d.tip("Delete column");
    assert!(!page(&d, "Plans").contains("Price"));
    d.undo();

    d.pick(&["Size"]);
    d.fill("Add option", "Huge");
    d.fill("Small", "Tiny");
    d.h.click_text("Required");
    d.calm();
    shot(&mut d, "field-options");
    let now = page(&d, "Size");
    assert!(now.contains(">Tiny<") && now.contains(">Huge<") && now.contains("required"), "{now}");
    d.pick(&["Mail"]);
    d.fill("you@example.com", "Your address");
    d.h.click_text("Email");
    shot(&mut d, "field-kinds");
    d.h.click_text("Phone");
    d.calm();
    let now = page(&d, "Mail");
    assert!(now.contains("placeholder=\"Your address\"") && now.contains("type=\"tel\""), "{now}");

    d.pick(&["More"]);
    shot(&mut d, "field-details");
    d.h.click_text("Show content");
    d.calm();
    assert_eq!(d.h.app.now().edit.picked(), [d.named("Hidden")]);
    d.pick(&["More"]);
    d.h.click_text("Open when the page loads");
    d.calm();
    assert!(page(&d, "More").starts_with("<details") && page(&d, "More").contains(" open"), "{}", page(&d, "More"))
}
#[test]
fn a_layer_has_states_that_the_canvas_shows() {
    let Some(mut d) = desk(&CARD.replace("<div data-kalka-name='One'", "<style>.card:hover{opacity:0.5;color:#ff0000}</style><div data-kalka-name='One'").replacen("<div data-kalka-name='Card'", "<div class='card' data-kalka-name='Card'", 1)) else { return };
    let shot = |d: &mut Desk, name: &str| {
        if let Ok(folder) = std::env::var("KALKA_SHOTS") {
            d.h.shot(&format!("{folder}/{name}.png"))
        }
    };
    let states = |d: &Desk, name: &str| kalka_element::states_of(&d.h.app.now().edit.doc, d.named(name));
    d.pick(&["Card"]);
    d.h.click_text("Hover");
    d.calm();
    let card = d.named("Card");
    assert_eq!(d.h.app.now().as_if.on, [(card, "hover".to_string())]);
    d.fill("0.5", "0.8");
    assert!(states(&d, "Card")[0].values.contains(&("opacity".into(), "0.8".into())));
    d.h.click_text("Add a property");
    shot(&mut d, "states-menu");
    d.h.click_text("Another CSS property");
    d.calm();
    d.fill("letter-spacing: 1px", "border-radius: 40px");
    shot(&mut d, "states");
    assert!(states(&d, "Card")[0].values.contains(&("border-radius".into(), "40px".into())));
    // The square of a colour opens the picker, and a drag in it is one step.
    let r = d.h.find("#ff0000").unwrap();
    d.h.click(r.x - 12.0, r.center().1);
    d.calm();
    shot(&mut d, "states-color");
    let steps = d.h.app.now().edit.doc.steps();
    let hue = d.h.find("Hue").unwrap();
    d.h.drag((hue.x + 60.0, hue.center().1), (hue.x + 90.0, hue.center().1));
    d.calm();
    let ink = states(&d, "Card")[0].values.iter().find(|v| v.0 == "color").unwrap().1.clone();
    assert!(ink != "#ff0000" && d.h.app.now().edit.doc.steps() == steps + 1, "{ink}");
    d.undo();
    d.h.key(Key::Esc, Mods::NONE);
    d.calm();
    d.tip("Add a state");
    shot(&mut d, "states-add");
    d.h.click_text("Phone, up to 600 px");
    d.calm();
    assert_eq!(d.h.app.now().as_if.wide.map(|w| w.1), Some(560.0));
    d.h.click_text("Add a property");
    d.h.click_text("Width");
    d.calm();
    assert_eq!(states(&d, "Card").len(), 2);
    shot(&mut d, "states-screen");
    // Another layer, and the page is at rest again.
    d.pick(&["One"]);
    assert_eq!(d.h.app.now().as_if, Default::default());
    d.tip("More");
    shot(&mut d, "states-more");
}

#[test]
fn lines_become_items_from_the_settings_of_a_text() {
    let Some(mut d) = desk("<p data-kalka-name='Words' style='position:absolute;left:40px;top:40px;width:300px;margin:0;font-size:18px'>One<br>Two<br>Three</p>") else { return };
    let page = |d: &Desk| d.h.app.now().edit.doc.outer_html(d.named("Words"));
    d.pick(&["Words"]);
    let was = page(&d);
    d.tip("Text settings");
    d.tip("Numbered list");
    assert_eq!((page(&d).matches("<ol").count(), page(&d).matches("<li").count()), (1, 3), "{}", page(&d));
    assert!(d.h.sees("List spacing"), "the settings stay open");
    let r = d.h.find("List spacing").unwrap();
    d.h.click(r.x + 230.0, r.center().1);
    d.h.type_text("12");
    d.h.key(Key::Enter, Mods::NONE);
    d.calm();
    if let Ok(folder) = std::env::var("KALKA_SHOTS") {
        d.h.shot(&format!("{folder}/list.png"))
    }
    assert!(page(&d).contains("margin-bottom: 12px"), "{}", page(&d));
    d.undo();
    d.tip("None");
    assert!(!page(&d).contains("<li"));
    d.undo();
    d.undo();
    assert_eq!(page(&d), was)
}

#[test]
fn each_effect_is_written_and_has_its_settings() {
    const SETTING: [&str; 8] = ["Blend mode", "Blend mode", "", "", "", "Density", "Clip to shape", "Refraction"];
    let one = |i: usize, name: &str| format!("<div data-kalka-name='{name}' style='position:absolute;left:{}px;top:{}px;width:130px;height:130px;background:#ffffff;border-radius:16px'></div>", 40 + i % 3 * 170, 40 + i / 3 * 170);
    let kinds = ["Drop shadow", "Inner shadow", "Layer blur", "Background blur", "Foreground blur", "Noise", "Texture", "Glass"];
    let back = "<div data-kalka-name='Back' style='position:absolute;left:0;top:0;width:560px;height:620px;background:repeating-linear-gradient(45deg,#335ceb 0 14px,#f4b400 14px 28px)'></div>";
    let all: String = kinds.iter().enumerate().map(|(i, k)| one(i, k)).collect();
    let Some(mut d) = desk(&format!("{back}{all}")) else { return };
    for k in kinds {
        d.pick(&[k]);
        if matches!(k, "Background blur" | "Glass" | "Foreground blur") {
            d.fill("FFFFFF", "FFFFFF40");
        }
        d.tip("Add effect");
        if k != "Drop shadow" {
            let r = d.h.find("Effects").unwrap();
            // The choice under the title; the layer in the tree has the same words.
            d.h.click(r.x + 90.0, r.center().1 + 32.0);
            d.calm();
            d.h.click_text(k);
            d.calm()
        }
        let ways = ["box-shadow", "filter", "backdrop-filter"].map(|w| d.style(k, w));
        assert!(ways.iter().any(|w| !w.is_empty()), "{k} is not written");
        let words = if k.contains("blur") { "Blur type" } else { SETTING[kinds.iter().position(|x| *x == k).unwrap()] };
        assert!(d.h.sees(words) || d.h.tipped(words).is_some(), "{k} has no settings");
        if let Ok(folder) = std::env::var("KALKA_SHOTS") {
            d.h.shot(&format!("{folder}/fx-{}.png", k.replace(' ', "-")))
        }
    }
}

#[test]
fn a_colour_of_the_page_changes_everywhere_at_once() {
    let more = "<p data-kalka-name='Words' style='position:absolute;left:40px;top:400px;color:#335ceb;border:2px solid #335ceb;font-family:Geist'>Hello</p>\
<div data-kalka-name='Other' style='position:absolute;left:40px;top:500px;width:20px;height:20px;background:linear-gradient(#335ceb, #000000)'></div>";
    let Some(mut d) = desk(&format!("{CARD}{more}")) else { return };
    d.calm();
    assert!(d.h.sees("1 artboard") && d.h.sees("Colors") && d.h.sees("Not saved yet"));
    d.tip("#335CEB");
    assert!(d.h.sees("3 places"));
    d.fill("335CEB", "ff0000");
    assert_eq!(d.style("Card", "background"), "#ff0000");
    assert_eq!((d.style("Words", "color"), d.style("Words", "border")), ("#ff0000".into(), "2px solid #ff0000".into()));
    assert_eq!(d.style("Two", "background"), "#ffffff80");
    assert!(d.style("Other", "background").contains("#335ceb"), "a gradient is changed in its own panel");
    d.undo();
    assert_eq!((d.style("Card", "background"), d.style("Words", "color")), ("#335ceb".into(), "#335ceb".into()));
}

#[test]
fn a_text_shows_what_is_behind_it_and_keeps_it() {
    let Some(mut d) = desk(
        "<div data-kalka-name='Tag' data-kalka-type='text' style='position:absolute;left:40px;top:40px;padding:8px 14px;border-radius:8px;color:#112233;background:#ffcc00'>New</div>\
         <div data-kalka-name='Plain' data-kalka-type='text' style='position:absolute;left:40px;top:120px'>Words</div>",
    ) else {
        return;
    };
    d.pick(&["Plain"]);
    assert!(!d.h.sees("Background"));
    d.pick(&["Tag"]);
    assert!(d.h.sees("Background") && d.h.sees("FFCC00") && d.h.sees("112233"));
    if let Ok(folder) = std::env::var("KALKA_SHOTS") {
        d.h.shot(&format!("{folder}/behind.png"))
    }
    d.fill("112233", "f00");
    assert_eq!((d.style("Tag", "color").as_str(), d.style("Tag", "background-color").as_str()), ("#ff0000", "#ffcc00"));
    d.fill("8", "12");
    assert_eq!(d.style("Tag", "border-radius"), "12px");
    d.undo();
    d.fill("FFCC00", "00f");
    assert_eq!((d.style("Tag", "color").as_str(), d.style("Tag", "background-color").as_str()), ("#ff0000", "#0000ff"));
    d.undo();
    d.undo();
    assert_eq!((d.style("Tag", "color").as_str(), d.style("Tag", "background").as_str()), ("#112233", "#ffcc00"));
}

const PICTURE: &str = "<div data-kalka-name='Photo' style='position:absolute;left:40px;top:40px;width:200px;height:120px;background-image:linear-gradient(#335ceb,#ffcc00)'></div>\
    <img data-kalka-name='Img' alt='A lake' style='position:absolute;left:40px;top:200px;width:200px;height:120px' src='assets/lake.png'>\
    <div data-kalka-name='File' style='position:absolute;left:300px;top:40px;width:200px;height:120px;background-image:url(assets/lake.png)'></div>";

#[test]
fn a_picture_says_what_it_shows_or_that_it_decorates() {
    let Some(mut d) = desk(PICTURE) else { return };
    d.pick(&["Photo"]);
    assert!(!d.h.sees("Image description"));
    d.pick(&["Img"]);
    assert!(d.h.sees("Image description") && d.h.sees("A lake"));
    d.h.click_text("A lake");
    d.h.key(Key::Char('a'), Mods::CMD);
    d.h.type_text("A lake at dawn");
    d.h.key(Key::Enter, Mods::NONE);
    d.calm();
    let alt = |d: &Desk, n: &str| kalka_notes::about::description(&d.h.app.now().edit.doc, d.named(n));
    assert_eq!(alt(&d, "Img").as_deref(), Some("A lake at dawn"));
    d.pick(&["File"]);
    assert_eq!(alt(&d, "File"), None);
    // The words typed stay with their picture when another is picked before Enter.
    d.h.click_text("What does it show?");
    d.h.type_text("A map");
    if let Ok(folder) = std::env::var("KALKA_SHOTS") {
        d.h.shot(&format!("{folder}/described.png"))
    }
    let photo = d.named("Photo");
    let r = d.h.find("Image description").unwrap();
    d.h.click(r.x, r.y);
    d.h.app.now_mut().edit.pick(vec![photo]);
    d.calm();
    assert_eq!((alt(&d, "File").as_deref(), alt(&d, "Photo")), (Some("A map"), None));
    d.pick(&["File"]);
    let r = d.h.find("Only decorates the page").unwrap();
    d.h.click(1405.0, r.center().1);
    d.calm();
    assert_eq!(alt(&d, "File").as_deref(), Some(""));
    assert!(!d.h.sees("What does it show?"));
    d.undo();
    assert_eq!(alt(&d, "File").as_deref(), Some("A map"))
}

/// A line added comes in; another layer is there at once.
#[test]
fn the_panel_moves_for_its_lines_and_not_for_another_layer() {
    let Some(mut d) = desk(CARD) else { return };
    d.pick(&["Card"]);
    d.h.moves();
    d.h.wait(2.0);
    let panel = |d: &mut Desk| {
        let (w, _, p) = d.h.pixels().unwrap();
        p.chunks(4 * w as usize).flat_map(|l| l[l.len() * 5 / 6..].to_vec()).collect::<Vec<u8>>()
    };
    let one = d.named("One");
    d.h.app.now_mut().edit.pick(vec![one]);
    d.h.frame();
    let at_once = panel(&mut d);
    d.h.wait(1.0);
    assert!(at_once == panel(&mut d), "the panel moved for another layer");
    let r = d.h.tipped("Add fill").unwrap().center();
    d.h.click(r.0, r.1);
    d.h.move_to(600.0, 1200.0);
    d.h.wait(0.06);
    let coming = panel(&mut d);
    if let Ok(folder) = std::env::var("KALKA_SHOTS") {
        d.h.shot(&format!("{folder}/comes.png"))
    }
    d.h.wait(1.0);
    assert!(coming != panel(&mut d), "the new line did not come in");
}
