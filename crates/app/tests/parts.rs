// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Components, from the menus and the panels, used as a person does.

use kalka_app::{Command, Deed, Kalka, Panel, Tab};
use kalka_doc::Id;
use kalka_parts as parts;
use kalka_ui::{Harness, Key, Mods};
use std::sync::Arc;

struct Desk {
    h: Harness<Kalka>,
}
/// A document with these layers in one artboard. `None` without a graphics card.
fn desk(inside: &str) -> Option<Desk> {
    desk_of(inside, 900.0)
}
/// In a window this high.
fn desk_of(inside: &str, high: f32) -> Option<Desk> {
    let mut d = kalka_files::blank();
    let board = kalka_files::add_artboard(&mut d, 0, "Home", (0.0, 0.0, 560.0, 620.0));
    d.read_nodes(inside, board);
    d.start_history();
    let mut k = Kalka::new(Arc::new(|| {}));
    k.add(Tab::new(d, None));
    let mut h = Harness::new(k, 1440.0, high);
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
    fn doc(&self) -> &kalka_doc::Doc {
        &self.h.app.now().edit.doc
    }
    fn all(&self, name: &str) -> Vec<Id> {
        let (d, b) = (self.doc(), self.h.app.now().edit.body());
        d.walk(b).filter(|i| d.is_layer(*i) && d.layer_name(*i) == name).collect()
    }
    fn named(&self, name: &str) -> Id {
        *self.all(name).first().unwrap_or_else(|| panic!("no layer {name}"))
    }
    fn pick(&mut self, ids: &[Id]) {
        self.calm();
        self.h.app.now_mut().edit.pick(ids.to_vec());
        self.calm()
    }
    fn picked(&self) -> Id {
        self.h.app.now().edit.picked()[0]
    }
    fn run(&mut self, deed: Deed) {
        self.h.send(kalka_app::Msg::Do(Command::Part(deed)));
        self.calm()
    }
    fn fill(&mut self, shown: &str, to: &str) {
        self.h.click_text(shown);
        self.h.type_text(to);
        self.h.key(Key::Enter, Mods::NONE);
        self.calm()
    }
    fn tip(&mut self, words: &str) {
        let r = self.h.tipped(words).unwrap_or_else(|| panic!("no button says {words}"));
        let (x, y) = r.center();
        self.h.click(x, y);
        self.calm()
    }
    fn say(&mut self, words: &str) {
        self.h.click_text(words);
        self.calm()
    }
    /// Opens the choice named like this in the right panel.
    fn beside(&mut self, name: &str) {
        let r = self.h.find(name).unwrap_or_else(|| panic!("no choice {name}"));
        self.h.click(r.x + 150.0, r.center().1);
        self.calm()
    }
    /// A picture to look at, when a folder for them is given.
    fn shot(&mut self, name: &str) {
        if let Ok(dir) = std::env::var("KALKA_SHOTS") {
            self.calm();
            self.h.shot(&format!("{dir}/{name}.png"))
        }
    }
}

const BUTTON: &str = "<div data-kalka-name='Button' style='position:absolute;left:40px;top:60px;width:160px;height:44px;background:#335ceb;border-radius:8px;display:flex;align-items:center;justify-content:center'>\
<div data-kalka-name='Label' style='color:#ffffff;font-size:16px'>Get started</div></div>\
<div data-kalka-name='Panel' style='position:absolute;left:40px;top:300px;width:300px;height:200px;background:#eeeeee'></div>";

/// The button made a component, with a property for its words, and an instance of it picked.
fn button() -> Option<Desk> {
    let mut d = desk(BUTTON)?;
    let b = d.named("Button");
    d.pick(&[b]);
    d.run(Deed::Create);
    let l = d.named("Label");
    d.pick(&[l]);
    d.beside("Text");
    d.say("New property");
    d.pick(&[b]);
    Some(d)
}

#[test]
fn a_layer_becomes_a_component_and_its_instance_says_other_words() {
    let Some(mut d) = button() else { return };
    let main = d.named("Button");
    assert!(parts::is_component(d.doc(), main));
    assert!(d.h.sees("Properties") && d.h.sees("Get started"));
    d.shot("component");
    d.run(Deed::Instance);
    let copy = d.picked();
    assert!(copy != main && parts::component_of(d.doc(), copy) == Some(main));
    assert!(d.h.sees("Component properties"));
    d.shot("instance");
    d.fill("Get started", "Buy now");
    let words = |d: &Desk, id: Id| d.doc().text_of(id);
    assert!(words(&d, copy).contains("Buy now") && words(&d, main).contains("Get started"));
    d.run(Deed::ResetAll);
    assert!(words(&d, copy).contains("Get started"));
    d.tip("Detach instance");
    assert!(!parts::is_instance(d.doc(), copy));
    d.h.app.now_mut().edit.undo();
    assert!(parts::is_instance(d.doc(), copy));
}

#[test]
fn a_component_gets_a_variant_that_an_instance_chooses() {
    let Some(mut d) = button() else { return };
    let main = d.named("Button");
    d.tip("Add variant");
    let other = d.picked();
    let set = parts::set_of(d.doc(), other).expect("a set");
    assert_eq!(parts::variants(d.doc(), set), [main, other]);
    d.shot("variant");
    d.pick(&[set]);
    d.shot("set");
    d.pick(&[main]);
    d.run(Deed::Instance);
    let copy = d.picked();
    let values = parts::Set::of(d.doc(), set);
    let p = values.props.iter().find(|p| p.kind == parts::PropertyKind::Variant).unwrap().clone();
    let all = values.values(&p.id);
    assert_eq!(all.len(), 2);
    d.say(&all[0]);
    d.shot("values");
    d.say(&all[1]);
    assert_eq!(parts::component_of(d.doc(), copy), Some(other));
}

#[test]
fn a_property_is_named_given_a_default_and_deleted_from_its_card() {
    let Some(mut d) = button() else { return };
    let main = d.named("Button");
    let p = parts::defined(d.doc(), main)[0].clone();
    d.say(&p.name);
    d.shot("card");
    d.fill(&p.name.clone(), "Words");
    assert_eq!(parts::defined(d.doc(), main)[0].name, "Words");
    d.tip("Delete the property");
    assert!(parts::defined(d.doc(), main).is_empty());
}

#[test]
fn the_assets_are_found_told_and_carried_to_the_canvas() {
    let Some(mut d) = button() else { return };
    let main = d.named("Button");
    d.h.app.panel = Some(Panel::Assets);
    d.pick(&[]);
    d.calm();
    for _ in 0..8 {
        d.calm()
    }
    d.shot("assets");
    let r = d.h.tipped("List").unwrap();
    d.h.click(r.center().0, r.center().1);
    d.calm();
    d.shot("assets-list");
    let from = d.h.find("Button").unwrap().center();
    d.h.drag(from, (760.0, 700.0));
    d.calm();
    let copy = d.picked();
    assert_eq!(parts::component_of(d.doc(), copy), Some(main));
    d.h.click(from.0, from.1);
    d.calm();
    assert!(d.h.sees("Insert instance"));
    d.shot("asset");
    d.say("Insert instance");
    assert!(d.picked() != copy && parts::is_instance(d.doc(), d.picked()));
}

#[test]
fn a_slot_is_filled_and_emptied() {
    let Some(mut d) = button() else { return };
    let main = d.named("Button");
    let panel = d.named("Panel");
    d.h.app.now_mut().edit.doc.begin("Hold");
    let inner = d.h.app.now_mut().edit.doc.read_nodes("<div data-kalka-name='Body' style='width:200px;height:80px;background:#ffffff'></div>", panel);
    d.h.app.now_mut().edit.doc.commit();
    let _ = inner;
    d.pick(&[panel]);
    d.run(Deed::Create);
    let body = d.named("Body");
    d.pick(&[body]);
    d.shot("layer");
    d.run(Deed::Slot);
    assert!(parts::slot_of(d.doc(), body).is_some());
    d.pick(&[panel]);
    d.run(Deed::Instance);
    let copy = d.picked();
    d.tip("Add an instance");
    d.shot("chooser");
    d.say("Button");
    let frame = parts::slots_in(d.doc(), copy)[0].0;
    let held: Vec<Id> = d.doc().layers(frame).collect();
    assert_eq!(held.len(), 1);
    assert_eq!(parts::component_of(d.doc(), held[0]), Some(main));
    d.shot("slot");
    d.tip("Empty the slot");
    assert_eq!(d.doc().layers(frame).count(), 0);
}

#[test]
fn variables_are_made_changed_linked_and_undone_on_their_page() {
    use kalka_parts::variables::{Variables, VariableKind};
    let Some(mut d) = desk(BUTTON) else { return };
    let e = &mut d.h.app.now_mut().edit;
    let mut v = Variables::of(&e.doc);
    let c = v.add_collection(&mut e.doc, "Colors");
    v.collections[c].modes[0].name = "Light".into();
    v.add(&mut e.doc, c, "accent", VariableKind::Color, "#335ceb");
    v.add(&mut e.doc, c, "brand/primary", VariableKind::Color, "#335ceb");
    v.add(&mut e.doc, c, "brand/soft", VariableKind::Color, "#dce4fc80");
    v.add(&mut e.doc, c, "shown", VariableKind::Flag, "true");
    let dark = v.add_mode(&mut e.doc, c, "Dark", 0);
    let id = v.collections[c].variables[0].id.clone();
    v.set(&id, dark, "#728ff1");
    v.collections[c].modes[dark].condition = ".dark".into();
    let s = v.add_collection(&mut e.doc, "Sizes");
    v.add(&mut e.doc, s, "gap/small", VariableKind::Number, "8px");
    v.save(&mut e.doc, "Variables");
    d.h.app.panel = Some(Panel::Variables);
    d.calm();
    assert!(d.h.sees("4 variables") && d.h.sees("#335CEB") && d.h.sees(".dark"));
    d.shot("variables");
    let now = |d: &Desk| Variables::of(d.doc());
    d.say("#728FF1");
    d.shot("variables-cell");
    // The field has the value: another is typed over it.
    let r = d.h.find("#728FF1").unwrap();
    d.h.click(r.center().0, r.center().1);
    d.h.type_text("ff0000");
    d.h.key(Key::Enter, Mods::NONE);
    d.calm();
    assert_eq!(now(&d).collections[0].variables[0].values[1], "#ff0000");
    d.h.app.pop = None;
    d.calm();
    d.say("accent");
    d.shot("variables-card");
    d.fill("accent", "brand/accent");
    assert_eq!(now(&d).collections[0].variables[0].name, "brand/accent");
    d.h.app.now_mut().edit.undo();
    d.calm();
    assert_eq!(now(&d).collections[0].variables[0].name, "accent");
    d.h.app.pop = None;
    d.say("Sizes");
    assert!(d.h.sees("1 variable") && d.h.sees("8px"));
    d.say("Create variable");
    d.say("Number");
    d.shot("variables-new");
    d.h.app.pop = None;
    d.calm();
    d.say("0px");
    d.h.type_text("24");
    d.h.key(Key::Enter, Mods::NONE);
    d.calm();
    assert_eq!(now(&d).collections[1].variables[1].values[0], "24px");
    d.h.app.pop = None;
    d.calm();
    d.say("24px");
    d.say("gap/small");
    assert_eq!(now(&d).collections[1].variables[1].values[0], "var(--gap-small)");
    d.shot("variables-linked");
}

impl Desk {
    /// Presses a button of the section with this name: `n` from its right end.
    fn on_head(&mut self, name: &str, n: usize) {
        let r = self.h.find(name).unwrap_or_else(|| panic!("no section {name}"));
        let plus = self.h.tipped("Design system").map_or(1440.0, |r| r.x);
        let right = plus.min(1440.0) - 8.0 - 14.0 - 7.0;
        self.h.click(right - 26.0 * n as f32, r.center().1);
        self.calm()
    }
}

#[test]
fn a_style_is_made_from_a_layer_given_changed_and_taken_away() {
    use parts::styles::{StyleUse, style_used, styles};
    let Some(mut d) = desk(BUTTON) else { return };
    let ink = |d: &Desk, i: Id| kalka_style::Rgba::parse(d.doc().last_look(i, &["background", "background-color"]).map_or("", |v| v.1)).map_or(String::new(), |c| format!("#{}", c.digits().to_lowercase()));
    let (panel, button) = (d.named("Panel"), d.named("Button"));
    d.pick(&[panel]);
    d.shot("styles-none");
    d.on_head("Fill", 1);
    assert!(d.h.sees("Color styles") && d.h.sees("No color style yet"));
    d.shot("styles-empty");
    d.tip("Create style");
    d.h.type_text("Ground/Soft");
    d.h.key(Key::Enter, Mods::NONE);
    d.calm();
    let all = styles(d.doc(), StyleUse::Fill);
    assert_eq!(all.len(), 1);
    assert!(style_used(d.doc(), panel, StyleUse::Fill).is_some() && d.h.sees("Ground/Soft"));
    // Another layer takes it.
    d.pick(&[button]);
    d.on_head("Fill", 1);
    d.shot("styles-choose");
    d.say("Soft");
    assert_eq!(ink(&d, button), "#eeeeee");
    // Its card changes both.
    d.tip("Edit style");
    d.shot("styles-card");
    // The colour of the card opens the picker over it, and the card stays.
    let r = d.h.find("EEEEEE").unwrap();
    d.h.click(r.x - 14.0, r.center().1);
    d.calm();
    d.shot("styles-picker");
    assert!(d.h.sees("Edit style"));
    d.h.key(Key::Esc, Mods::NONE);
    d.calm();
    assert!(d.h.sees("Edit style"));
    d.fill("EEEEEE", "ff0000");

    assert_eq!((ink(&d, panel), ink(&d, button)), ("#ff0000".to_string(), "#ff0000".to_string()));
    assert!(style_used(d.doc(), button, StyleUse::Fill).is_some());
    d.h.key(Key::Esc, Mods::NONE);
    d.calm();
    assert!(!d.h.sees("2 layers use it"));
    d.tip("Detach style");
    assert!(style_used(d.doc(), button, StyleUse::Fill).is_none() && ink(&d, button) == "#ff0000");
    // A style of text, then the list of the page.
    let label = d.named("Label");
    d.pick(&[label]);
    d.on_head("Typography", 0);
    d.tip("Create style");
    d.h.type_text("Title");
    d.h.key(Key::Enter, Mods::NONE);
    d.calm();
    assert!(d.h.sees("Title"));
    d.shot("styles-text");
    d.tip("Edit style");
    d.shot("styles-text-card");
    d.fill("16", "20");
    assert_eq!(d.doc().style(label, "font-size"), "20px");
    d.h.key(Key::Esc, Mods::NONE);
    d.pick(&[]);
    assert!(d.h.sees("Local styles") && d.h.sees("Text styles") && d.h.sees("Color styles") && d.h.sees("Soft"));
    d.shot("styles-list");
    d.say("Soft");
    assert!(d.h.sees("1 layer uses it"));
    d.shot("styles-list-card");
    d.tip("Delete style");
    assert!(styles(d.doc(), StyleUse::Fill).is_empty() && ink(&d, panel) == "#ff0000");
    d.h.app.now_mut().edit.undo();
    assert!(style_used(d.doc(), panel, StyleUse::Fill).is_some());
}

#[test]
fn a_theme_is_made_from_colours_with_its_dark_one() {
    use kalka_app::PartMsg::Theme;
    use kalka_parts::variables::Variables;
    let Some(mut d) = desk(BUTTON) else { return };
    let open = |d: &mut Desk| {
        d.h.send(kalka_app::Msg::Parts(Theme));
        d.calm()
    };
    open(&mut d);
    d.shot("theme-first");
    // Its name is ready to be replaced.
    d.h.type_text("Day");
    assert!(d.h.app.panel == Some(Panel::Variables) && d.h.app.pop.is_none());
    d.fill("2F5BEA", "4f46e5");
    // What it gives is beside it, and the document does not have it yet.
    assert!(d.h.sees("4F46E5") && d.h.sees("6565FF") && Variables::of(d.doc()).is_empty());
    d.tip("Remove");
    d.shot("theme-changed");
    d.say("Create");
    let v = Variables::of(d.doc());
    let c = &v.collections[0];
    assert_eq!((c.modes[0].name.as_str(), c.modes[1].name.as_str(), c.variables.len()), ("Day", "Dark", 6));
    let ink = |v: &str| kalka_style::Rgba::parse(v).unwrap().digits().to_lowercase();
    assert_eq!((ink(&c.variables[4].values[0]), ink(&c.variables[4].values[1])), ("4f46e5".into(), "6565ff".into()));
    open(&mut d);
    assert!(d.h.sees("Primary") && !d.h.sees("Add color"));
    d.say("Make it dark");
    d.shot("theme-third");
    d.h.key(Key::Esc, Mods::NONE);
    assert!(!d.h.sees("Make it dark") && d.h.app.panel == Some(Panel::Variables), "the page stays");
    open(&mut d);
    d.say("Make it dark");
    d.say("Create");
    let v = Variables::of(d.doc());
    assert_eq!((v.collections[0].modes[2].name.as_str(), v.collections[0].shown), ("Theme 3", 2));
    for _ in 0..2 {
        d.h.app.now_mut().edit.undo();
    }
    assert!(Variables::of(d.doc()).is_empty());
}

// ---- libraries

impl Desk {
    /// Until the window says this, once the disk has answered.
    fn hear(&mut self, words: &str) {
        for _ in 0..200 {
            self.h.frame();
            if self.h.sees(words) {
                return self.calm();
            }
            std::thread::sleep(std::time::Duration::from_millis(25))
        }
        panic!("nothing says {words}")
    }
    fn until(&mut self, what: &str, is: impl Fn(&Desk) -> bool) {
        for _ in 0..60 {
            // Once with what the other threads made.
            let mut woken = false;
            self.h.until(|_| std::mem::replace(&mut woken, true));
            self.calm();
            if is(self) {
                return;
            }
        }
        self.shot("never");
        eprintln!("{:?} {}", self.h.app.notice, self.h.app.is_opening());
        panic!("never {what}")
    }
    /// Another document, on screen.
    fn turn_to(&mut self, tab: usize) {
        self.h.app.tab = tab;
        self.calm()
    }
}

#[test]
fn a_document_publishes_its_components_and_another_uses_and_updates_them() {
    let Some(mut d) = button() else { return };
    let own = std::env::temp_dir().join(format!("kalka-books-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&own);
    d.h.app.remember(own.clone());
    d.run(Deed::Libraries);
    d.hear("Button");
    assert!(d.h.app.pop.is_none() && !d.h.sees("Libraries"), "nothing to list yet");
    d.shot("libraries");

    // The id follows the name.
    d.tip("Libraries");
    d.shot("libraries-menu");
    d.say("Publish this document…");
    d.hear("Changes: 1 of 1");
    d.h.type_text("Our buttons");
    d.calm();
    assert!(d.h.sees("our-buttons"));
    d.shot("publish");
    d.say("Publish");
    d.hear("“Our buttons” is published, with 1 component");
    let main = d.named("Button");
    assert_eq!(parts::library::publication(d.doc()).map(|p| p.library), Some("our-buttons".into()));

    // Another document takes it.
    let mut other = kalka_files::blank();
    kalka_files::add_artboard(&mut other, 0, "Shop", (0.0, 0.0, 560.0, 620.0));
    other.start_history();
    d.h.app.add(Tab::new(other, None));
    d.turn_to(1);
    d.run(Deed::Libraries);
    d.hear("Our buttons");
    d.shot("libraries-two");
    d.tip("Use in this document");
    d.hear("Button");
    std::thread::sleep(std::time::Duration::from_millis(300));
    d.calm();
    d.shot("assets-lent");
    d.say("Button");
    d.shot("lent-card");
    d.say("Insert instance");
    let copy = d.picked();
    assert!(parts::is_instance(d.doc(), copy));
    assert_eq!(d.doc().text_of(copy).trim(), "Get started");
    let color = |d: &Desk, i| d.doc().style(i, "background").to_string();
    assert!(color(&d, copy).contains("#335ceb"), "{}", color(&d, copy));

    // The first changes, and is published again.
    d.turn_to(0);
    let doc = &mut d.h.app.now_mut().edit.doc;
    doc.begin("Color");
    doc.set_style(main, "background", "#c0392b");
    doc.commit();
    d.tip("Libraries");
    d.say("Publish this document…");
    d.hear("Changed");
    d.shot("publish-again");
    d.say("Publish");
    d.hear("A new version of “Our buttons” is published");

    // The second is told, looks at it, and takes it.
    d.turn_to(1);
    let steps = d.doc().steps();
    d.hear("“Our buttons” has a new version");
    d.shot("news");
    d.say("What changes");
    d.hear("1 instance");
    d.shot("updates");
    d.tip("Compare");
    d.hear("Side by side");
    std::thread::sleep(std::time::Duration::from_millis(500));
    d.calm();
    d.shot("compare");
    d.say("Stacked");
    d.shot("compare-over");
    assert_eq!(d.doc().steps(), steps, "a look changes nothing");
    assert!(color(&d, copy).contains("#335ceb"));
    d.say("Update");
    d.hear("1 instance is up to date");
    assert!(!d.h.sees("“Our buttons” has a new version"));
    d.shot("up-to-date");
    assert!(color(&d, copy).contains("#c0392b"), "{}", color(&d, copy));
    d.h.key(Key::Esc, Mods::NONE);
    d.h.app.now_mut().edit.undo();
    assert!(color(&d, copy).contains("#335ceb"));
    let _ = std::fs::remove_dir_all(&own);
}

#[test]
fn an_instance_without_a_width_of_its_own_follows_its_component() {
    let Some(mut d) = desk("<div data-kalka-name='Pill' style='position:absolute;left:40px;top:60px;padding:8px 16px;background:#335ceb'><div data-kalka-name='Label'>New</div></div>") else { return };
    let main = d.named("Pill");
    d.pick(&[main]);
    d.run(Deed::Create);
    d.h.app.panel = Some(Panel::Assets);
    d.calm();
    d.say("Find a component");
    d.h.type_text("Pill");
    d.h.key(Key::Enter, Mods::NONE);
    d.calm();
    d.say("Insert instance");
    let copy = d.picked();
    assert!(parts::is_instance(d.doc(), copy) && copy != main);
    assert_eq!((d.doc().style(copy, "width"), d.doc().style(copy, "height")), ("", ""));
}

/// The app came with a library once.
#[test]
fn a_document_that_used_the_library_of_the_app_keeps_its_components() {
    let Some(mut d) = button() else { return };
    let of = parts::library::Release { library: "kalka-fresh", name: "Kalka Fresh", about: "", at: 1 };
    let keys: Vec<String> = parts::library::changes_in(d.doc(), None).into_iter().map(|c| c.asset.key).collect();
    let picked: Vec<&str> = keys.iter().map(|k| &**k).collect();
    let v = parts::library::publish(&mut d.h.app.now_mut().edit.doc, of, &picked, None, &|_| None).unwrap();
    let mut old = kalka_files::blank();
    let board = kalka_files::add_artboard(&mut old, 0, "Shop", (0.0, 0.0, 560.0, 620.0));
    parts::library::use_library(&mut old, &v.info.library, &v.info.id, true);
    let c = parts::library::borrow(&mut old, &v, &keys[0]).unwrap();
    let copy = parts::insert_instance(&mut old, c, board, kalka_doc::NONE).unwrap();
    old.start_history();
    d.h.app.add(Tab::new(old, None));
    d.turn_to(1);
    d.h.app.panel = Some(Panel::Assets);
    d.hear("No component yet");
    d.run(Deed::Libraries);
    d.calm();
    assert!(!d.h.sees("Libraries") && !d.h.sees("kalka-fresh"), "nobody can bring it back: nothing to say");
    d.pick(&[copy]);
    assert!(parts::component_of(d.doc(), copy).is_some() && d.doc().text_of(copy).trim() == "Get started");
    d.shot("fresh-kept");
}

/// Words too pale, a small link, a hidden layer and a name no one gave.
const POOR: &str = "<div data-kalka-name='Card' style='position:absolute;left:40px;top:60px;width:300px;height:200px;background-color:#ffffff'>\
<p data-kalka-name='Pale' style='position:absolute;left:20px;top:20px;width:200px;height:20px;font-size:14px;color:#c4c4c4'>Hard to read</p>\
<p data-kalka-name='Tiny' style='position:absolute;left:20px;top:60px;width:200px;height:14px;font-size:9px;color:#111111'>Hard to read too</p></div>\
<div data-kalka-name='Half' style='position:absolute;left:40.5px;top:300px;width:100px;height:60px;background-color:#335ceb'></div>";

#[test]
fn design_issues_are_listed_opened_mended_and_turned_off() {
    let Some(mut d) = desk(POOR) else { return };
    d.h.app.panel = Some(Panel::Lint);
    d.hear("Low contrast");
    assert!(d.h.sees("Pale") && d.h.sees("Small text") && d.h.sees("Between two pixels"));
    assert!(!d.h.sees("40.5"), "a hint is folded at first");
    d.shot("lint");
    d.say("Pale");
    assert_eq!(d.picked(), d.named("Pale"));
    // A rule is opened, then all that is safe is mended.
    d.say("Between two pixels");
    assert!(d.h.sees("Half"));
    d.shot("lint-open");
    let half = d.named("Half");
    let (x, y) = d.h.find("Between two pixels").unwrap().center();
    d.h.move_to(x, y);
    d.h.frame();
    let all = d.h.tipped("Only what leaves the design as it looks").unwrap().center();
    d.h.click(all.0, all.1);
    d.calm();
    assert_ne!(&*d.doc().look(half, "left"), "40.5px");
    d.until("the issue is gone", |d| !d.h.sees("Between two pixels"));
    d.h.app.now_mut().edit.doc.undo();
    d.until("it is back", |d| d.h.sees("Between two pixels"));
    // One rule less, then the others only.
    d.tip("Rules");
    d.shot("lint-rules");
    d.say("Accessibility");
    d.until("only what people need to read", |d| !d.h.sees("Between two pixels"));
    assert!(d.h.sees("Low contrast"));
}

#[test]
fn design_issues_are_marked_on_the_canvas_and_in_the_layers() {
    let Some(mut d) = desk(POOR) else { return };
    d.h.send(kalka_app::Msg::Do(Command::Show(kalka_app::Show::Issues)));
    d.h.app.panel = Some(Panel::Lint);
    d.hear("Low contrast");
    d.shot("lint-marks");
    d.h.app.panel = Some(Panel::Layers);
    d.calm();
    d.shot("lint-layers");
    d.pick(&[]);
    // The mark stands at the corner of the layer.
    let pale = d.named("Pale");
    let t = d.h.app.now();
    let r = t.edit.camera.rect_to_view(t.canvas.as_ref().unwrap().rect_of(&t.edit.doc, pale).unwrap());
    let stage = kalka_app::Spots::of(&d.h.app, (1440.0, 900.0)).stage;
    d.h.move_to(stage.x + r.right() - 9.0, stage.y + r.y);
    d.calm();
    d.shot("lint-mark");
    d.h.click(stage.x + r.right() - 9.0, stage.y + r.y);
    d.calm();
    assert!(d.h.app.now().edit.picked().contains(&pale));
}

#[test]
fn the_issues_of_other_pages_are_found_without_opening_them() {
    let Some(mut d) = desk(BUTTON) else { return };
    let doc = &mut d.h.app.now_mut().edit.doc;
    doc.begin("Add page");
    let page = doc.add_page("Other");
    let board = kalka_files::add_artboard(doc, page, "Far", (0.0, 0.0, 400.0, 300.0));
    doc.read_nodes(POOR, board);
    doc.commit();
    d.h.app.panel = Some(Panel::Lint);
    d.until("this page is checked", |d| !d.h.sees("Checking…"));
    assert!(!d.h.sees("Low contrast"));
    d.say("Document");
    d.hear("Low contrast");
    let (x, y) = d.h.find("Pale").unwrap().center();
    d.h.click(x, y);
    d.calm();
    assert_eq!(d.h.app.now().edit.page, page);
    assert_eq!(d.picked(), d.named("Pale"));
}

/// A document in a folder of its own, with a place for its versions.
fn kept(name: &str) -> Option<(Desk, std::path::PathBuf)> {
    let home = std::env::temp_dir().join(format!("kalka-app-versions-{name}-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&home);
    std::fs::create_dir_all(home.join("work")).unwrap();
    let mut d = desk(BUTTON)?;
    d.h.app.remember(home.join("settings"));
    d.h.app.panel = Some(Panel::History);
    d.calm();
    Some((d, home))
}
impl Desk {
    fn paint(&mut self, name: &str, color: &str) {
        let (id, d) = (self.named(name), &mut self.h.app.now_mut().edit.doc);
        d.begin("Fill");
        d.set_style(id, "background", color);
        d.commit();
        self.calm()
    }
    fn color(&self, name: &str) -> String {
        self.doc().style(self.named(name), "background").to_string()
    }
    fn name_version(&mut self, name: &str) {
        self.run(Deed::NameVersion);
        self.h.type_text(name);
        self.h.key(Key::Enter, Mods::NONE);
        self.until("the version is listed", |d| d.h.sees(name));
        self.calm()
    }
}

#[test]
fn a_version_is_named_compared_and_brought_back_in_part_or_whole() {
    let Some((mut d, home)) = kept("named") else { return };
    assert!(d.h.sees("The first version comes with your first change"));
    d.name_version("First idea");
    d.shot("versions-one");
    d.paint("Panel", "#ff0000");
    d.until("the document as it was opened is kept", |d| !d.h.sees("The first version comes with your first change"));
    d.paint("Button", "#00aa00");
    let (panel, button) = (d.color("Panel"), d.color("Button"));
    d.say("First idea");
    d.until("the window", |d| d.h.sees("Go back to this version"));
    d.until("both pictures", |d| d.h.sees("Now") && d.h.sees("This version"));
    assert!(d.h.sees("Panel") && d.h.sees("Button"));
    d.shot("compare");
    // One of the two only.
    let r = d.h.find("Button").unwrap();
    d.h.click(r.x - 34.0, r.center().1 + 8.0);
    d.calm();
    d.say("Take back 1 of 2");
    let first = d.color("Panel");
    assert!(first != panel && d.color("Button") == button, "{first} {panel}");
    d.until("what there was is kept", |d| d.h.sees("Before going back"));
    d.shot("versions-list");
    d.h.app.now_mut().edit.undo();
    assert_eq!(d.color("Panel"), panel);
    // All of it.
    d.say("First idea");
    d.until("the window", |d| d.h.sees("Go back to this version"));
    d.say("Go back to this version");
    assert!(d.color("Panel") == first && d.color("Button") != button);
    d.say("First idea");
    d.until("nothing differs", |d| d.h.sees("Nothing differs"));
    d.say("Open in a new tab");
    d.until("another tab", |d| d.h.app.tabs.len() == 2 && d.h.app.now().name().contains("First idea"));
    assert_eq!(d.color("Panel"), first);
    let _ = std::fs::remove_dir_all(home);
}

#[test]
fn versions_are_kept_by_themselves_and_go_with_the_document_once_saved() {
    let Some((mut d, home)) = kept("auto") else { return };
    d.paint("Panel", "#ff0000");
    d.until("as it was opened", |d| d.h.sees("Kept by itself"));
    let at = home.join("work/shop.kalka");
    d.h.app.now_mut().path = Some(at.clone());
    d.calm();
    d.until("still there", |d| d.h.sees("Kept by itself"));
    let shelf = kalka_versions::Kept::new(home.join("settings/versions"));
    let key = at.to_string_lossy().into_owned();
    assert_eq!(shelf.of(&key).len(), 1);
    // Rest, then one more.
    d.h.wait(31.0);
    d.until("a second one", |_| shelf.of(&key).len() == 2);
    d.paint("Panel", "#00ff00");
    d.h.wait(60.0);
    d.calm();
    assert_eq!(shelf.of(&key).len(), 2, "not so soon after the last");
    d.h.wait(600.0);
    d.until("a third one", |_| shelf.of(&key).len() == 3);
    let _ = std::fs::remove_dir_all(home);
}

#[test]
fn a_document_has_versions_and_branches_in_git() {
    if std::process::Command::new("git").arg("--version").output().is_err() {
        return;
    }
    let Some((mut d, home)) = kept("git") else { return };
    let at = home.join("work/shop.kalka");
    let copy = kalka_files::Copier::default().copy(d.doc());
    kalka_files::Folder::default().save_as(&copy, &Default::default(), &at).unwrap();
    d.h.app.open(&at);
    d.until("the document of the disk", |d| d.h.app.now().path.is_some() && d.h.sees("Use Git for this document"));
    d.shot("git-offer");
    d.say("Use Git for this document");
    d.until("a repository", |d| !d.h.sees("Use Git for this document"));
    d.until("its branch", |d| d.h.sees("main") || d.h.sees("master"));
    let main = if d.h.sees("main") { "main" } else { "master" };
    let git = kalka_versions::Git::new("git", &at);
    if d.h.sees("Your name") {
        d.shot("git-sign");
        d.say("Your name");
        d.h.type_text("Ada");
        d.say("Your e-mail");
        d.h.type_text("ada@example.com");
        d.say("Sign versions");
        d.until("signed", |d| !d.h.sees("Sign versions"));
    }
    d.paint("Panel", "#ff0000");
    // An agent had a hand in it: the version says so, and the next one no more.
    d.h.app.now_mut().hands = vec!["Moss".into()];
    d.name_version("Red panel");
    d.until("in git", |d| d.h.sees("In Git"));
    let first = git.read().unwrap().unwrap().log.remove(0);
    assert_eq!((first.subject.as_str(), &first.agents[..]), ("Red panel", &["Moss".to_string()][..]));
    assert!(d.h.sees(&format!("{}, Moss", first.author)) && d.h.app.now().hands.is_empty());
    let red = d.color("Panel");
    // A branch, with a change of its own.
    d.say(main);
    d.say("New branch…");
    d.say("Name of the branch");
    d.h.type_text("green");
    d.h.key(Key::Enter, Mods::NONE);
    d.until("on the branch", |d| d.h.sees("green") && !d.h.sees("Name of the branch"));
    d.until("told so", |_| git.read().unwrap().unwrap().branch == "green");
    d.paint("Panel", "#00aa00");
    let green = d.color("Panel");
    d.name_version("Green panel");
    d.until("two in git", |_| git.read().unwrap().unwrap().log.len() == 2);
    d.calm();
    d.shot("git-branch");
    d.say("green");
    d.shot("git-branches");
    d.say(main);
    d.until("the panel is red again", |d| d.color("Panel") == red);
    d.until("the branch is told", |d| d.h.sees(main) && !d.h.sees("One moment…"));
    // Merged through the window.
    d.paint("Button", "#111111");
    d.name_version("Dark button");
    d.until("in git", |_| git.read().unwrap().unwrap().log[0].subject == "Dark button");
    d.until("nothing runs", |d| !d.h.sees("One moment…"));
    d.say(main);
    d.say("Merge into this one");
    let all = d.h.find("green").unwrap();
    d.h.click(all.center().0, all.center().1);
    d.until("the window", |d| d.h.sees("Merge “green”") && d.h.sees("Now"));
    d.shot("git-merge");
    assert!(!d.h.sees("Button"), "only what the branch changed");
    d.say("Merge");
    assert_eq!(d.color("Panel"), green);
    d.until("merged", |d| d.h.sees("“green” is merged"));
    let r = git.read().unwrap().unwrap();
    assert_eq!((r.log[0].subject.as_str(), r.files.len()), ("Merge green", 0));
    d.shot("git-merged");
    let _ = std::fs::remove_dir_all(home);
}

#[test]
fn a_component_becomes_a_control_from_its_section() {
    let Some(mut d) = button() else { return };
    let main = d.named("Button");
    d.tip("Add variant");
    let set = parts::set_of(d.doc(), d.picked()).unwrap();
    d.pick(&[set]);
    d.shot("behave-none");
    d.tip("Make it a control");
    d.shot("behave-kinds");
    d.say("Switch");
    let c = |d: &Desk| parts::Control::of(d.doc(), set).expect("a control");
    assert_eq!((c(&d).kind.id, c(&d).lacks(d.doc(), set)), ("switch", vec!["value"]));
    assert!(d.h.sees("It does not work yet: choose what plays the marked roles, or have it made."));
    d.shot("behave-lacks");
    // The property of its variants says whether it is on.
    let p = parts::defined(d.doc(), set).into_iter().find(|p| p.kind == parts::PropertyKind::Variant).unwrap();
    let r = d.h.find("On").unwrap();
    d.h.click(r.x + 150.0, r.center().1);
    d.calm();
    let shown = d.h.find("New property").unwrap();
    d.h.click(shown.center().0, shown.y - 32.0);
    d.calm();
    let tie = c(&d).tied("value").cloned().expect("a property plays it");
    assert_eq!((tie.property.as_str(), tie.on.as_str(), tie.off.as_str()), (p.id.as_str(), "Variant2", "Default"));
    assert!(c(&d).lacks(d.doc(), set).is_empty());
    // Its thumb is made, in each variant.
    d.beside("Thumb");
    d.say("Make a frame for it");
    assert_eq!(c(&d).layers(d.doc(), set, "thumb").len(), 2);
    d.beside("Disabled");
    d.say("New property");
    assert!(parts::defined(d.doc(), set).iter().any(|p| p.name == "Disabled") && c(&d).tied("disabled").is_some());
    d.shot("behave");
    // A slider has numbers.
    d.beside("Works as");
    d.say("Slider");
    assert!(c(&d).kind.counts && c(&d).tied("disabled").is_some());
    d.fill("100", "10");
    assert_eq!(c(&d).range.max, 10.0);
    d.shot("behave-slider");
    d.beside("Works as");
    d.say("Remove behaviour");
    assert!(parts::Control::of(d.doc(), set).is_none());
    d.h.app.now_mut().edit.undo();
    assert_eq!(c(&d).kind.id, "slider");
    d.pick(&[main]);
    d.run(Deed::Instance);
    assert!(d.h.sees("Works as: Slider"));
}

#[test]
fn a_component_is_tried_before_it_is_put_in_the_design() {
    let Some(mut d) = button() else { return };
    d.tip("Add variant");
    let set = parts::set_of(d.doc(), d.picked()).unwrap();
    d.paint("Panel", "#dddddd");
    d.pick(&[set]);
    let before = d.doc().outer_html(d.h.app.now().edit.body());
    d.tip("Try it");
    d.until("its words", |d| d.h.sees("Try its properties: nothing changes in the design") && d.h.sees("Get started"));
    d.shot("play");
    let stage = |d: &mut Desk| {
        let (w, _, px) = d.h.pixels().unwrap();
        (430..490).flat_map(|y| px[(y * w as usize + 480) * 4..(y * w as usize + 660) * 4].to_vec()).collect::<Vec<u8>>()
    };
    let was = stage(&mut d);
    let words = d.h.find("Label").map(|r| (r.x + 120.0, r.center().1)).unwrap();
    // The one of the window, over the panel's.
    let side = d.h.find("Preview").unwrap();
    d.h.click(side.x + 120.0, words.1.max(side.y - 40.0));
    d.h.key(Key::Char('a'), Mods::CMD);
    d.h.type_text("Order now");
    d.h.key(Key::Enter, Mods::NONE);
    d.calm();
    d.h.click(side.x + 120.0, side.y - 74.0);
    d.calm();
    assert!(stage(&mut d) != was, "the picture follows");
    d.shot("play-menu");
    d.say("Variant2");
    d.say("Dark");
    d.shot("play-dark");
    assert_eq!(d.doc().outer_html(d.h.app.now().edit.body()), before);
    d.say("Put it in the design");
    let new = d.picked();
    assert!(parts::is_instance(d.doc(), new) && d.doc().text_of(new).contains("Order now"));
    let main = parts::component_of(d.doc(), new).unwrap();
    assert!(parts::variant_values(d.doc(), main).values().any(|v| v == "Variant2"));
    d.shot("played");
}

#[test]
fn the_assets_are_walked_with_the_keyboard() {
    let many: String = (0..14).map(|i| format!("<div data-kalka-name='Part {i:02}' style='position:absolute;left:{}px;top:{}px;width:30px;height:30px;background:#335ceb'></div>", 40 * (i % 5), 40 * (i / 5))).collect();
    let Some(mut d) = desk(&many) else { return };
    let all: Vec<Id> = (0..14).map(|i| d.named(&format!("Part {i:02}"))).collect();
    d.pick(&all);
    d.run(Deed::CreateMany);
    d.pick(&[]);
    d.h.app.panel = Some(Panel::Assets);
    d.calm();
    let open = |d: &Desk| d.h.sees("Insert instance").then(|| d.h.app.pop);
    d.say("Find a component");
    d.h.key(Key::Enter, Mods::NONE);
    d.calm();
    let first = open(&d).expect("the first one is open");
    d.shot("first");
    d.h.key(Key::Down, Mods::NONE);
    d.calm();
    let below = open(&d).expect("the one under it");
    assert_ne!(first, below);
    d.h.key(Key::Right, Mods::NONE);
    d.calm();
    let next = open(&d);
    assert!(next.is_some() && next != Some(below), "{next:?} {below:?}");
    d.h.key(Key::Left, Mods::NONE);
    d.h.key(Key::Up, Mods::NONE);
    d.calm();
    assert_eq!(open(&d), Some(first));
    for _ in 0..6 {
        d.h.key(Key::Down, Mods::NONE);
        d.calm()
    }
    // It is brought in sight.
    d.shot("walk");
    assert!(open(&d).is_some());
    let n = d.doc().walk(d.h.app.now().edit.body()).filter(|i| parts::is_instance(d.doc(), *i)).count();
    d.h.key(Key::Enter, Mods::NONE);
    d.calm();
    assert_eq!(d.doc().walk(d.h.app.now().edit.body()).filter(|i| parts::is_instance(d.doc(), *i)).count(), n + 1);
}

#[test]
fn what_comes_of_a_file_of_variables_is_chosen() {
    let Some(mut d) = desk(BUTTON) else { return };
    let dir = std::env::temp_dir().join(format!("kalka-app-tokens-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let write = |name: &str, text: &str| {
        let p = dir.join(name);
        std::fs::write(&p, text).unwrap();
        p
    };
    let color = |v: &str| format!(r##"{{"$type":"color","$value":"{v}"}}"##);
    let one = write("one.json", &format!(r#"{{"Brand":{{"ink":{},"gap":{{"$type":"number","$value":4}}}}}}"#, color("#112233")));
    d.h.app.import_variables(&one);
    d.calm();
    let worth = |d: &Desk, name: &str| {
        let v = parts::variables::Variables::of(d.doc());
        v.all().find(|x| x.1.name.ends_with(name)).map(|x| x.1.values[0].clone())
    };
    assert_eq!(worth(&d, "ink").as_deref(), Some("#112233"), "nothing to choose");
    // The same names again: the person says what becomes of them.
    let two = write("two.json", &format!(r#"{{"Brand":{{"ink":{},"new":{}}}}}"#, color("#ff0000"), color("#00ff00")));
    d.h.app.import_variables(&two);
    d.calm();
    assert!(d.h.sees("Choose the collections to bring in") && d.h.sees("Import 2"));
    d.shot("coming");
    d.say("Keep mine");
    d.say("Import 1");
    assert_eq!((worth(&d, "ink").unwrap(), worth(&d, "new").unwrap()), ("#112233".into(), "#00ff00".to_string()));
    d.h.app.import_variables(&two);
    d.calm();
    d.say("Import 2");
    assert_eq!(worth(&d, "ink").unwrap(), "#ff0000");
    let _ = std::fs::remove_dir_all(dir);
}

#[test]
fn a_design_system_is_made_from_the_screens() {
    let card = |w: &str, x: u32| format!("<div style='position:absolute;left:{x}px;top:220px;width:150px;display:flex;flex-direction:column;gap:8px;padding:16px;border-radius:14px;background:#f1f5f9;box-shadow:0 6px 18px 0 #0f172a1f'><p style='margin:0;font-size:16px;color:#0f172a'>{w}</p><p style='margin:0;font-size:14px;color:#475569'>More of it</p></div>");
    let html = format!("<h1 style='position:absolute;left:24px;top:24px;margin:0;font-size:40px;color:#0f172a'>Invoices</h1><button style='position:absolute;left:24px;top:120px;padding:10px 18px;border:none;border-radius:8px;background:#4f46e5'><span style='font-size:14px;color:#ffffff'>Start free</span></button>{}{}", card("Bank", 24), card("Portal", 220));
    let Some(mut d) = desk(&html) else { return };
    d.h.app.panel = Some(Panel::Variables);
    d.calm();
    let rev = d.doc().write_page(0);
    d.say("Make my variables");
    d.shot("system");
    assert_eq!(d.doc().pages()[d.h.app.now().edit.page].name, "System");
    assert!(d.h.sees("Design system ready. Colors: 5, text sizes: 3, components: 2"));
    let screen = d.doc().write_page(0);
    assert!(!screen.contains("#4f46e5") && screen.contains("var(--"), "{screen}");
    d.h.app.now_mut().edit.go_to_page(0);
    d.calm();
    d.shot("screen");
    d.h.key(Key::Char('z'), Mods::CMD);
    d.calm();
    assert_eq!(d.doc().write_page(0), rev);
}

#[test]
fn layout_guides_are_a_style_that_layers_share() {
    use parts::styles::{StyleUse, style_used, styles};
    let frame = |name: &str, x: i32| format!("<div data-kalka-name='{name}' style='position:absolute;left:{x}px;top:40px;width:200px;height:200px;background:#fff'><i data-kalka-name='In' style='position:absolute;left:0;top:0;width:20px;height:20px;background:red'></i></div>");
    let Some(mut d) = desk_of(&(frame("Panel", 20) + &frame("Button", 300)), 1300.0) else { return };
    let (panel, button) = (d.named("Panel"), d.named("Button"));
    let guides = |d: &Desk, i| kalka_style::guides::guides(d.doc(), i);
    d.pick(&[panel]);
    d.tip("Add layout guide");
    d.on_head("Layout guide", 1);
    assert!(d.h.sees("Grid styles"));
    d.tip("Create style");
    d.h.type_text("Tens");
    d.h.key(Key::Enter, Mods::NONE);
    d.calm();
    assert_eq!(styles(d.doc(), StyleUse::Grid).len(), 1);
    d.pick(&[button]);
    d.on_head("Layout guide", 1);
    d.say("Tens");
    assert!(style_used(d.doc(), button, StyleUse::Grid).is_some());
    d.tip("Edit style");
    d.tip("Settings");
    d.shot("styles-guides");
    let size = d.h.find("Size").unwrap();
    d.h.click(size.x + 130.0, size.center().1);
    d.h.type_text("24");
    d.h.key(Key::Enter, Mods::NONE);
    d.calm();
    assert_eq!((guides(&d, panel)[0].size, guides(&d, button)[0].size), (24.0, 24.0));
    d.h.key(Key::Esc, Mods::NONE);
    d.pick(&[]);
    assert!(d.h.sees("Grid styles") && d.h.sees("Tens"))
}

/// Every value of a style of text is changed on its card, from the selection and from the list of the page: the
/// layers keep the style and follow it.
#[test]
fn a_style_of_text_is_changed_on_its_card() {
    use parts::styles::{StyleUse, style_used, styles};
    let words = "<p data-kalka-name='One' style='position:absolute;left:20px;top:20px;font-family:Inter;font-size:16px;font-weight:400'>First</p><p data-kalka-name='Two' style='position:absolute;left:20px;top:90px;font-family:Inter;font-size:16px;font-weight:400'>Second</p>";
    let Some(mut d) = desk(words) else { return };
    let (one, two) = (d.named("One"), d.named("Two"));
    d.pick(&[one]);
    d.on_head("Typography", 0);
    d.tip("Create style");
    d.h.type_text("Title");
    d.h.key(Key::Enter, Mods::NONE);
    d.calm();
    d.pick(&[two]);
    d.on_head("Typography", 0);
    d.say("Title");
    let style = styles(d.doc(), StyleUse::Text)[0];
    let all = |d: &Desk, n: &str| [style, one, two].map(|i| d.doc().style(i, n).to_string());
    let kept = |d: &Desk| [one, two].iter().all(|i| style_used(d.doc(), *i, StyleUse::Text).is_some());
    for (from_page, weight, size, next) in [(false, "Bold", "16", "20"), (true, "Regular", "20", "24")] {
        if from_page {
            d.h.key(Key::Esc, Mods::NONE);
            d.pick(&[]);
            d.say("Title")
        } else {
            d.tip("Edit style")
        }
        let was = if from_page { "Bold" } else { "Regular" };
        d.shot(&format!("text-card-{from_page}"));
        d.say(was);
        d.shot(&format!("text-card-weight-{from_page}"));
        d.say(weight);
        assert_eq!(all(&d, "font-weight"), [if from_page { "400" } else { "700" }; 3], "from the page: {from_page}");
        d.fill(size, next);
        assert_eq!(all(&d, "font-size"), [format!("{next}px"), format!("{next}px"), format!("{next}px")]);
        let (font, to) = if from_page { ("DejaVu Serif", "Inter") } else { ("Inter", "DejaVu Serif") };
        d.say(font);
        d.h.type_text(to);
        d.calm();
        d.shot(&format!("text-card-font-{from_page}"));
        if !from_page && !d.h.sees(to) {
            return eprintln!("skipped: no DejaVu Serif here");
        }
        d.h.key(Key::Enter, Mods::NONE);
        d.calm();
        assert!(all(&d, "font-family").iter().all(|f| f.contains(to)), "{:?}", all(&d, "font-family"));
        assert!(kept(&d) && d.h.sees("Edit style"))
    }
}

/// The page of a font test: a title, and a list of fonts that has one everybody here has.
fn titled(more: &str) -> Option<Desk> {
    desk(&format!("<p data-kalka-name='Title' style='position:absolute;left:20px;top:20px;margin:0;white-space:nowrap;font-size:32px;{more}'>A title that is long enough</p>"))
}
/// A font shows on the canvas while the pointer is over it, or the arrows on it, and the document keeps its own.
#[test]
fn a_font_shows_on_the_design_before_it_is_taken() {
    let Some(mut d) = titled("font-family:Inter") else { return };
    let title = d.named("Title");
    let wide = |d: &Desk| d.h.app.now().canvas.as_ref().unwrap().rect_of(d.doc(), title).unwrap().w;
    d.pick(&[title]);
    let own = wide(&d);
    d.say("Inter");
    d.h.type_text("DejaVu S");
    d.calm();
    let Some(r) = d.h.find("DejaVu Serif") else { return eprintln!("skipped: no DejaVu Serif here") };
    let rev = d.doc().rev();
    d.h.move_to(r.center().0, r.center().1);
    d.calm();
    d.shot("font-tried");
    let tried = wide(&d);
    assert!((tried - own).abs() > 4.0, "{own} {tried}");
    d.h.move_to(600.0, 880.0);
    d.calm();
    assert_eq!(wide(&d), own);
    for _ in 0..12 {
        d.h.key(Key::Down, Mods::NONE)
    }
    d.calm();
    assert_ne!(wide(&d), own);
    d.h.key(Key::Esc, Mods::NONE);
    d.calm();
    assert_eq!((wide(&d), d.doc().rev()), (own, rev));
    // From the fonts of the page too, whose list stays when its field is pressed.
    d.pick(&[]);
    if !d.h.sees("Fonts") {
        d.h.app.now_mut().edit.doc.set_style(title, "font-family", "DejaVu Sans");
        d.calm();
        std::thread::sleep(std::time::Duration::from_millis(600));
        d.calm()
    }
    let own = wide(&d);
    d.say("DejaVu Sans");
    let r = d.h.find("Search fonts…").unwrap();
    d.h.click(r.center().0, r.center().1);
    d.calm();
    d.h.type_text("DejaVu Serif");
    d.calm();
    d.shot("font-tried-page");
    let r = *d.h.find_all("DejaVu Serif").iter().max_by(|a, b| a.y.total_cmp(&b.y)).unwrap();
    d.h.move_to(r.center().0, r.center().1);
    d.calm();
    assert_ne!(wide(&d), own);
    d.h.key(Key::Enter, Mods::NONE);
    d.calm();
    assert!(d.doc().style(title, "font-family").contains("DejaVu Serif"))
}

/// The colours and fonts of a page that come from variables are changed in the variables.
#[test]
fn what_a_page_is_made_of_changes_its_variables() {
    use kalka_parts::variables::{VariableKind, Variables};
    let Some(mut d) = titled("font-family:var(--font-title);color:var(--color-ink)") else { return };
    let title = d.named("Title");
    let doc = &mut d.h.app.now_mut().edit.doc;
    let mut v = Variables::of(doc);
    let c = v.add_collection(doc, "Theme");
    v.add(doc, c, "ink", VariableKind::Color, "#4f46e5");
    v.add(doc, c, "font/title", VariableKind::Text, "DejaVu Sans");
    v.save(doc, "Add");
    d.calm();
    std::thread::sleep(std::time::Duration::from_millis(600));
    d.pick(&[]);
    d.shot("made-variables");
    let worth = |d: &Desk, n: &str| Variables::of(d.doc()).all().find(|x| x.1.name == n).unwrap().1.values[0].to_lowercase();
    d.tip("#4F46E5");
    d.fill("4F46E5", "ff0000");
    assert_eq!(worth(&d, "ink"), "#ff0000");
    assert_eq!(d.doc().style(title, "color"), "var(--color-ink)");
    d.h.key(Key::Esc, Mods::NONE);
    d.calm();
    d.h.key(Key::Char('z'), Mods::CMD);
    d.calm();
    assert_eq!(worth(&d, "ink"), "#4f46e5");
    if !d.h.sees("DejaVu Sans") {
        return eprintln!("skipped: no DejaVu Sans here");
    }
    d.say("DejaVu Sans");
    d.h.type_text("Inter");
    d.h.key(Key::Enter, Mods::NONE);
    d.calm();
    assert_eq!((worth(&d, "font/title"), d.doc().style(title, "font-family")), ("inter".into(), "var(--font-title)"));
}
