// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Components that code draws, as a person uses them: their settings in the right panel, their code beside the
//! canvas. `KALKA_SHOTS=folder` keeps pictures.
use kalka_app::{Command, Deed, Kalka, Tab};
use kalka_doc::Id;
use kalka_parts as parts;
use kalka_parts::code::code_of;
use kalka_ui::{Harness, Key, Mods};
use std::sync::Arc;

const BUTTON: &str = r##"const sizes = {
  sm: { x: 12, y: 6, text: 13 },
  md: { x: 18, y: 10, text: 15 },
  lg: { x: 26, y: 14, text: 18 },
}

export default function Button({ label = "Get started", size = "md", color = "#2f5bea", count = 0, showBadge = false }) {
  const s = sizes[size]
  return (
    <Frame name="Button" flex="row" items="center" gap={8} px={s.x} py={s.y} bg={color} rounded={10}>
      <Text size={s.text} weight={600} color="#ffffff">{label}</Text>
      {showBadge && (
        <Frame name="Badge" flex="row" px={7} py={2} bg="#ffffff" rounded={99}>
          <Text size={12} weight={600} color={color}>{count}</Text>
        </Frame>
      )}
    </Frame>
  )
}
"##;

struct Desk {
    h: Harness<Kalka>,
}
fn desk() -> Option<Desk> {
    let mut d = kalka_files::blank();
    kalka_files::add_artboard(&mut d, 0, "Home", (0.0, 0.0, 420.0, 420.0));
    d.start_history();
    let mut k = Kalka::new(Arc::new(|| {}));
    k.add(Tab::new(d, None));
    k.own.prefs.set(|p| p.code = "jsx".into());
    let mut h = Harness::new(k, 1440.0, 900.0);
    h.open_gpu().then_some(Desk { h })
}
impl Desk {
    fn calm(&mut self) {
        for _ in 0..6 {
            self.h.wait(0.2);
            std::thread::sleep(std::time::Duration::from_millis(20));
            self.h.frame()
        }
        self.h.until(|k| k.now().canvas.as_ref().is_some_and(|c| !c.is_busy()));
        self.h.frame()
    }
    fn doc(&mut self) -> &mut kalka_doc::Doc {
        &mut self.h.app.now_mut().edit.doc
    }
    /// The component, on the page, and two instances of it in the frame.
    fn button(&mut self) -> (Id, Vec<Id>) {
        let body = self.h.app.now().edit.body();
        let d = self.doc();
        let board = d.layers(body).next().unwrap();
        let c = kalka_jsx::component::make(d, body, BUTTON, &[]).unwrap();
        d.set_place(c, 520.0, 60.0);
        let all = (0..2)
            .map(|n| {
                let i = parts::insert_instance(d, c, board, kalka_doc::NONE).unwrap();
                d.begin("Place");
                d.set_styles(i, &[("position", "absolute"), ("left", "60px"), ("top", &format!("{}px", 80 + 90 * n))]);
                d.commit();
                i
            })
            .collect();
        self.calm();
        (c, all)
    }
    fn pick(&mut self, id: Id) {
        self.h.app.now_mut().edit.pick([id]);
        self.calm()
    }
    fn tip(&mut self, words: &str) {
        let (x, y) = self.h.tipped(words).unwrap_or_else(|| panic!("no button says {words}")).center();
        self.h.click(x, y);
        self.calm()
    }
    fn say(&mut self, words: &str) {
        self.h.click_text(words);
        self.calm()
    }
    /// Presses the control at the right of a name.
    fn beside(&mut self, name: &str, over: f32) {
        let r = self.h.find(name).unwrap_or_else(|| panic!("no {name}"));
        self.h.click(r.x + over, r.center().1);
        self.calm()
    }
    fn shot(&mut self, name: &str) {
        if let Ok(dir) = std::env::var("KALKA_SHOTS") {
            self.h.app.own.prefs.set(|p| p.language = "fr".into());
            self.h.scale = 2.0;
            self.calm();
            self.h.shot(&format!("{dir}/{name}.png"));
            self.h.app.own.prefs.set(|p| p.language = "en".into());
            self.h.scale = 1.0;
            self.calm()
        }
    }
    fn code(&self, c: Id) -> String {
        code_of(&self.h.app.now().edit.doc, c).unwrap()
    }
}
fn text(d: &kalka_doc::Doc, id: Id) -> Vec<String> {
    d.walk(id).filter(|i| d.is_text_layer(*i)).map(|i| d.text_of(i)).collect()
}

#[test]
fn its_settings_come_from_its_code() {
    let Some(mut k) = desk() else { return };
    let (c, all) = k.button();
    k.pick(all[1]);
    for name in ["Label", "Size", "Color", "Count", "Show badge"] {
        assert!(k.h.sees(name), "{name}")
    }
    k.beside("Show badge", 110.0);
    k.beside("Count", 120.0);
    k.h.key(Key::Char('a'), Mods::CMD);
    k.h.type_text("7");
    k.h.key(Key::Enter, Mods::NONE);
    k.calm();
    assert_eq!(text(k.doc(), all[1]), ["Get started", "7"]);
    k.beside("Size", 150.0);
    k.say("Lg");
    let d = k.doc();
    assert_eq!((d.style(all[1], "padding").to_string(), d.style(all[0], "padding").to_string()), ("14px 26px".into(), "10px 18px".into()));
    // All of a slide over the shades is one step.
    let steps = k.doc().steps();
    k.beside("Color", 98.0);
    let r = k.h.find("Color").unwrap();
    k.shot("coded-color");
    k.h.key(Key::Esc, Mods::NONE);
    k.calm();
    assert_eq!(k.doc().steps(), steps, "{r:?}");
    // On the component itself, the same controls write its code.
    k.pick(c);
    assert!(k.h.sees("Show badge") && k.h.tipped("Add variant").is_none());
    k.beside("Label", 120.0);
    k.h.key(Key::Char('a'), Mods::CMD);
    k.h.type_text("Buy now");
    k.h.key(Key::Enter, Mods::NONE);
    k.calm();
    assert!(k.code(c).contains("label = \"Buy now\""));
    assert_eq!(text(k.doc(), all[0]), ["Buy now"]);
    k.tip("Edit its code");
    assert!(k.h.sees("Up to date"), "the code is beside the canvas");
    k.shot("coded-main")
}

#[test]
fn its_code_is_typed_beside_the_canvas() {
    let Some(mut k) = desk() else { return };
    let (c, all) = k.button();
    k.pick(all[0]);
    k.tip("Edit its code");
    k.h.click(200.0, 300.0);
    let find = |k: &mut Desk, words: &str| {
        k.h.key(Key::Char('f'), Mods::CMD);
        k.h.key(Key::Char('a'), Mods::CMD);
        k.h.type_text(words);
        k.h.key(Key::Esc, Mods::NONE);
        k.h.frame()
    };
    let steps = k.doc().steps();
    find(&mut k, "rounded={10");
    k.h.key(Key::Right, Mods::NONE);
    k.h.type_text("0");
    k.calm();
    assert!(k.h.sees("Updated live"), "{}", k.code(c));
    k.h.type_text("0");
    k.calm();
    assert!(k.code(c).contains("rounded={1000}"));
    assert_eq!((k.doc().style(all[1], "border-radius").to_string(), k.doc().steps()), ("1000px".into(), steps + 1), "typing is one step");
    // What does not read keeps what was drawn.
    k.h.type_text("{");
    k.calm();
    assert!(k.h.sees("Preview failed"));
    assert_eq!(k.doc().style(all[1], "border-radius"), "1000px");
    k.h.key(Key::Backspace, Mods::NONE);
    k.calm();
    assert!(k.h.sees("Updated live"));
    // A layer changed on the canvas is changed in the code on show.
    let d = k.doc();
    let words = d.walk(c).find(|i| d.is_text_layer(*i)).unwrap();
    k.pick(words);
    let d = k.doc();
    d.begin("Weight");
    d.set_style(words, "font-weight", "800");
    d.commit();
    k.calm();
    assert!(k.code(c).contains("weight={800}") && k.h.sees("Up to date"));
    k.shot("coded-layer")
}

#[test]
fn a_component_is_begun_as_code_or_becomes_code() {
    let Some(mut k) = desk() else { return };
    k.h.app.now_mut().edit.pick([]);
    k.calm();
    k.tip("Code");
    k.shot("coded-none");
    k.say("New component");
    let c = k.h.app.now().edit.one().expect("it is picked");
    assert!(parts::code::is_coded(k.doc(), c) && k.h.sees("Updated live") && k.h.sees("Size"));
    k.shot("coded-new");
    k.h.send(kalka_app::Msg::Do(Command::Part(Deed::DropCode)));
    k.calm();
    assert!(!parts::code::is_coded(k.doc(), c) && k.doc().layers(c).count() == 1);
    k.h.send(kalka_app::Msg::Do(Command::Part(Deed::ToCode)));
    k.calm();
    assert!(k.code(c).contains("export default function Button("), "{}", k.code(c));
    k.shot("coded-turned")
}

const ITEM: &str = r##"const looks = {
  default: { bg: "#ffffff", ink: "#555555" },
  hover: { bg: "#f1f1f4", ink: "#111111" },
  active: { bg: "#111111", ink: "#ffffff" },
}

export default function NavItem({ label = "Home", state = "default" }) {
  const s = looks[state]
  return (
    <Frame name="NavItem" w={260} flex="row" items="center" gap={12} px={14} py={12} bg={s.bg} rounded={10}>
      <Text size={15} weight={600} color={s.ink}>{label}</Text>
    </Frame>
  )
}
"##;

/// A sheet shows each state on a copy: what one changes there is said to be on that copy alone, and one press gives
/// it to the component, for that state.
#[test]
fn a_change_on_a_copy_is_given_to_the_component_where_it_was_made() {
    let Some(mut k) = desk() else { return };
    let body = k.h.app.now().edit.body();
    let d = k.doc();
    let board = d.layers(body).next().unwrap();
    let c = kalka_jsx::component::make(d, body, ITEM, &[]).unwrap();
    d.set_place(c, 520.0, 60.0);
    let all: Vec<Id> = ["default", "hover", "active", "active"]
        .iter()
        .enumerate()
        .map(|(n, state)| {
            let i = parts::insert_instance(d, c, board, kalka_doc::NONE).unwrap();
            parts::set_property(d, i, "code:state", state);
            d.begin("Place");
            d.set_styles(i, &[("position", "absolute"), ("left", "60px"), ("top", &format!("{}px", 40 + 80 * n))]);
            d.commit();
            i
        })
        .collect();
    k.calm();
    k.pick(all[2]);
    assert!(!k.h.sees("Apply to component"));
    let d = k.doc();
    d.begin("Look");
    d.set_styles(all[2], &[("padding", "24px"), ("background", "#0a7d4f")]);
    d.commit();
    k.calm();
    k.shot("copy-changed");
    // From a layer in it too.
    let words = k.doc().layers(all[2]).next().unwrap();
    k.pick(words);
    assert!(k.h.sees("Apply to component"));
    k.pick(all[2]);
    k.say("Apply to component");
    assert!(k.h.sees("Applied to NavItem, wherever it is used") && !k.h.sees("Apply to component"));
    k.shot("copy-applied");
    let of = |k: &mut Desk, i: Id| (k.doc().style(i, "padding").to_string(), k.doc().attr(i, kalka_doc::name::STYLE).contains("#0a7d4f"));
    assert_eq!([of(&mut k, all[3]), of(&mut k, all[0])], [("24px".into(), true), ("24px".into(), false)]);
    k.say("Undo");
    assert!(k.h.sees("Apply to component"));
    // Under a component, nothing of what a screen alone has.
    k.pick(c);
    k.h.wait(0.5);
    assert!(k.h.sees("Default values") && k.h.sees("Examples") && !k.h.sees("States") && !k.h.sees("Phone"));
    k.shot("component-main")
}
