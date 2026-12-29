// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Layers copied in Figma, pasted in a document.
use base64::Engine;
use kalka_app::{Command, Kalka, Msg, Tab};
use kalka_files::Index;
use kalka_ui::{Clipboard, Harness, Key, Mods};
use std::io::Cursor;
use std::sync::Arc;

/// The clipboard as Figma leaves it: a page with the records, and the words of the layers.
struct Figma(String);
impl Clipboard for Figma {
    fn read(&mut self) -> Option<String> {
        Some("Buy".into())
    }
    fn write(&mut self, _: &str) {}
    fn html(&mut self) -> Option<String> {
        Some(self.0.clone())
    }
}
/// The page Figma would write for a `.fig` file.
fn page(fig: &[u8]) -> String {
    let mut r = Cursor::new(fig);
    let mut a = Index::open(&mut r).unwrap();
    let records = a.read(&mut r, "canvas.fig").unwrap();
    let b = base64::engine::general_purpose::STANDARD.encode(records);
    format!("<meta charset=\"utf-8\"><span data-metadata=\"<!--(figmeta)e30=(/figmeta)-->\"></span><span data-buffer=\"<!--(figma){b}(/figma)-->\"></span>")
}
fn open(copied: String) -> Option<Harness<Kalka>> {
    let mut k = Kalka::new(Arc::new(|| {}));
    k.add(Tab::new(kalka_files::blank(), None));
    let mut h = Harness::new(k, 1440.0, 900.0);
    h.host.set_clipboard(Box::new(Figma(copied)));
    h.open_gpu().then_some(h)
}

#[test]
fn layers_copied_in_figma_come_with_their_look_their_words_and_their_place() {
    let html = "<body style='margin:0;background:#fff'><style>:root{--ink:#3355ff}</style><div style='padding:20px;background:var(--ink)'><p style='color:#fff'>Buy</p></div></body>";
    let (d, ..) = kalka_web::from_html(html, "Shop").unwrap();
    let Some(mut h) = open(page(&kalka_fig::write(&d, None, &|_| None).unwrap())) else { return };
    h.key(Key::Char('v'), Mods::CMD);
    h.until(|k| !k.now().edit.picked().is_empty());
    let d = &h.app.now().edit.doc;
    let new = h.app.now().edit.picked()[0];
    assert!(d.is_artboard(new) && d.layer_name(new) == "Shop", "a frame is an artboard");
    let all = d.outer_html(new);
    assert!(all.contains("Buy") && all.contains("#3355ff") && !all.contains("var(--"), "{all}");
    // In one step of undo.
    h.send(Msg::Do(Command::Undo));
    assert_eq!(h.app.now().edit.doc.layers(h.app.now().edit.body()).count(), 0);
}

#[test]
fn what_cannot_be_read_is_said_and_nothing_changes() {
    let Some(mut h) = open("<!--(figmeta)e30=(/figmeta)--><!--(figma)AAAA(/figma)-->".into()) else { return };
    h.key(Key::Char('v'), Mods::CMD);
    h.until(|k| k.notice.is_some());
    h.frame();
    assert!(h.sees("What was copied in Figma could not be read"));
    assert_eq!(h.app.now().edit.doc.layers(h.app.now().edit.body()).count(), 0)
}

/// `KALKA_FIG=file.fig KALKA_SHOTS=folder`: how a file looks once pasted.
#[test]
fn a_file_of_ours_to_look_at() {
    let (Ok(f), Ok(to)) = (std::env::var("KALKA_FIG"), std::env::var("KALKA_SHOTS")) else { return };
    let mut h = open(page(&std::fs::read(f).unwrap())).unwrap();
    let from = std::time::Instant::now();
    h.key(Key::Char('v'), Mods::CMD);
    h.until(|k| !k.now().edit.picked().is_empty());
    println!("{} layers in {:?}", h.app.now().edit.doc.walk(h.app.now().edit.body()).count(), from.elapsed());
    h.key(Key::Char('1'), Mods::SHIFT);
    h.wait(2.0);
    h.shot(&format!("{to}/figma.png"))
}
