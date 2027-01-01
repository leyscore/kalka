// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! An artboard as a page for the engine: HTML where each element carries the number of its layer.
use crate::ground::{self, Grounds, OF};
use crate::look::{AsIf, as_if_sheet};
use std::cell::RefCell;
use std::collections::HashSet;
use kalka_doc::{Doc, Id, Kind, decls, escape_attr, escape_text, is_void, name, px};

/// Where a document's files are for the engine: `styles.css` is at `kalka://doc/styles.css`.
pub const BASE: &str = "kalka://doc/";

/// The attribute that holds a layer's number.
pub const LAYER: &str = "data-n";

/// What the canvas starts from: tags with a look of their own lose their margins and bullets. In the
/// lowest layer: the rules of a document win even when they are in layers of their own.
const CSS: &str = "@layer kalka-reset{*,*::before,*::after{box-sizing:border-box}html,body{margin:0!important;padding:0!important;background:none!important}body{font-family:Inter,system-ui,sans-serif}:where(h1,h2,h3,h4,h5,h6,p,ul,ol,li,dl,dd,figure,blockquote,pre,fieldset,legend){margin:0;padding:0}:where(ul,ol){list-style:none}:where(a){color:inherit;text-decoration:none}:where(button,input,select,textarea){margin:0;padding:0;border:0;background:none;font:inherit;color:inherit;appearance:none}:where(img,video){display:block}}";

/// The page of one artboard. `styles` changes when the document's stylesheets do, so that the engine
/// does not take the ones it had.
pub fn page_html(d: &Doc, artboard: Id, styles: u64, grounds: Grounds) -> String {
    page_with(d, artboard, styles, &Extra { grounds, movies: apart(grounds), ..Extra::default() })
}

/// The same, as if something happened to its layers: the pointer is on one.
pub fn page_as(d: &Doc, artboard: Id, styles: u64, grounds: Grounds, as_if: &AsIf) -> String {
    page_with(d, artboard, styles, &Extra { grounds, as_if: as_if.clone(), movies: apart(grounds), ..Extra::default() })
}

fn apart(g: Grounds) -> Films<'static> {
    if g == Grounds::Apart { Films::Apart } else { Films::Still }
}

/// What a page has beside the document, for the canvas alone.
#[derive(Default)]
pub(crate) struct Extra<'a> {
    pub sheet: String,
    /// Hidden layers take their place, to know where they would stand.
    pub unhide: bool,
    pub as_if: AsIf,
    pub grounds: Grounds,
    pub movies: Films<'a>,
}

/// What a page does with the objects that move.
#[derive(Default)]
pub(crate) enum Films<'a> {
    /// The first picture of each, as any other picture.
    #[default]
    Still,
    /// A hole for those that can be shown, by the names of their files. All are noted.
    Holes(&'a dyn Fn(Id, &str) -> bool, &'a RefCell<Vec<(Id, String)>>),
    /// Their places, empty: they are drawn by who asks for the page.
    Apart,
}

/// The film of what moves by itself: an object, a Lottie animation.
pub fn movie_of(d: &Doc, id: Id) -> Option<&str> {
    if d.attr(id, name::KALKA_SOLID).is_empty() && d.attr(id, name::KALKA_LOTTIE).is_empty() || !d.node(id).tag().eq_ignore_ascii_case("img") {
        return None;
    }
    d.attr(id, name::SRC).strip_prefix("../").filter(|f| f.ends_with(".webp"))
}
/// Has a picture take its place and show nothing there.
pub(crate) const EMPTY: &str = ";object-position:-99999px 0!important";
pub(crate) const OPEN: &str = ";-kalka-hole:open!important";

pub(crate) fn page_with(d: &Doc, artboard: Id, styles: u64, extra: &Extra) -> String {
    let mut out = String::with_capacity(4096);
    out.push_str("<!doctype html><html><head><style>");
    out.push_str(CSS);
    out.push_str(ground::CSS);
    out.push_str("[hidden]{display:none!important}");
    out.push_str("</style>");
    let Some(page) = d.page_of(artboard).map(|p| &d.pages()[p]) else { return out };
    if page.head.contains("fonts/fonts.css") {
        out.push_str("<link rel=\"stylesheet\" href=\"../fonts/fonts.css\">")
    }
    for s in d.shown_sheets().iter().filter(|s| !s.css.is_empty()) {
        out.push_str(&format!("<link rel=\"stylesheet\" href=\"../{}?{styles}\">", s.file))
    }
    if !extra.sheet.is_empty() {
        out.push_str("<style>");
        out.push_str(&extra.sheet);
        out.push_str("</style>")
    }
    out.push_str("</head><body");
    let asked = asked_of(d, artboard);
    attrs(d, page.body, None, &asked, extra, &mut out);
    out.push('>');
    node(d, artboard, Some(artboard), &asked, extra, &mut out);
    out.push_str("</body></html>");
    out
}

/// Opens the page of one artboard on this thread, for what is not the screen: an export, a thumbnail. `more` is
/// CSS put after the document's. The thread needs a stack of `moteur::STACK`.
pub fn open_board(engine: &moteur::Engine, d: &Doc, artboard: Id, more: &str) -> moteur::Page {
    let mut html = page_html(d, artboard, 0, Grounds::Still);
    if !more.is_empty()
        && let Some(at) = html.find("</head>")
    {
        html.insert_str(at, &format!("<style>{more}</style>"))
    }
    open_html(engine, d, artboard, &html)
}
/// The same with hidden layers in the place they would take.
pub fn open_whole(engine: &moteur::Engine, d: &Doc, artboard: Id) -> moteur::Page {
    open_html(engine, d, artboard, &page_with(d, artboard, 0, &Extra { unhide: true, ..Extra::default() }))
}
fn open_html(engine: &moteur::Engine, d: &Doc, artboard: Id, html: &str) -> moteur::Page {
    crate::app_fonts();
    let (w, h) = asked_size(d, artboard);
    crate::work::open_page(engine, html, (w.unwrap_or(1440.0), h.unwrap_or(900.0))).0
}

/// The size the artboard's own style asks for, to open its page and to show where it will be.
pub fn asked_size(d: &Doc, artboard: Id) -> (Option<f32>, Option<f32>) {
    let (mut w, mut h) = (None, None);
    for (n, v) in decls(d.attr(artboard, name::STYLE)) {
        match n {
            "width" => w = px(v),
            "height" => h = px(v),
            "min-height" if h.is_none() => h = px(v),
            _ => {}
        }
    }
    (w, h)
}

/// How a mask cuts the layers over it, as the engine says it.
pub fn mask_of(d: &Doc, id: Id) -> Option<&'static str> {
    let props = d.attr(id, name::KALKA_PROPS);
    if !props.contains("\"isMask\":true") {
        return None;
    }
    let is = |how: &str| props.contains(&format!("\"maskType\":\"{how}\""));
    Some(if is("LUMINANCE") { "luminance" } else if is("VECTOR") { "outline" } else { "alpha" })
}

/// The ids that rules written in the artboard go by: `@scope ([data-kalka-id="…"])`, as agents have theirs.
type Asked<'a> = HashSet<&'a str>;
fn asked_of(d: &Doc, artboard: Id) -> Asked<'_> {
    let rules = d.walk(artboard).filter(|i| d.node(*i).kind() == Kind::Raw).map(|i| d.node(i).text()).filter(|t| t.starts_with("<style"));
    rules.flat_map(|t| t.split("[data-kalka-id=").skip(1)).filter_map(|t| t.split(']').next()).map(|t| t.trim_matches(['"', '\''])).collect()
}

fn attrs(d: &Doc, id: Id, artboard: Option<Id>, asked: &Asked, extra: &Extra, out: &mut String) {
    let film = match &extra.movies {
        Films::Still => None,
        Films::Apart => movie_of(d, id).map(|_| ""),
        Films::Holes(ready, all) => movie_of(d, id).and_then(|f| {
            all.borrow_mut().push((id, f.into()));
            ready(id, f).then_some(OPEN)
        }),
    };
    if film == Some(OPEN) {
        out.push_str(&format!(" {OF}={id}"))
    }
    let mask = mask_of(d, id).filter(|_| artboard != Some(id));
    if let Some(how) = mask {
        out.push_str(" style=\"");
        escape_attr(out, d.attr(id, name::STYLE));
        out.push_str(&format!(";-kalka-mask:{how}\""))
    }
    // Most layers go without: nothing asks for them by this name, and it would be a good part of the page.
    let own = || d.node(id).attr(name::KALKA_ID).filter(|o| asked.contains(*o));
    if let Some(mark) = (!asked.is_empty()).then(|| d.scope_mark(id).or_else(own)).flatten() {
        out.push_str(&format!(" {}=\"", name::KALKA_ID.text()));
        escape_attr(out, mark);
        out.push('"')
    }
    for a in d.node(id).attrs() {
        // What only the app reads: often longer than all the rest. `hidden` is taken off, not outweighed:
        // the document's own stylesheet hides with !important too.
        if a.name == name::KALKA_PROPS || a.name == name::PAPER_SHADER || a.name == name::KALKA_ID || a.name == name::KALKA_NAME || (artboard == Some(id) || mask.is_some()) && a.name == name::STYLE || extra.unhide && a.name == name::HIDDEN {
            continue;
        }
        // A popover shows as any other layer does once it is none.
        if a.name.text() == "popover" && extra.as_if.open.contains(&id) {
            continue;
        }
        out.push(' ');
        out.push_str(a.name.text());
        if !a.value.is_empty() {
            out.push_str("=\"");
            escape_attr(out, &a.value);
            if let Some(open) = film.filter(|_| a.name == name::STYLE) {
                out.push_str(EMPTY);
                out.push_str(open)
            }
            out.push('"')
        }
    }
}

fn node(d: &Doc, id: Id, artboard: Option<Id>, asked: &Asked, extra: &Extra, out: &mut String) {
    let n = d.node(id);
    match n.kind() {
        Kind::Text => return escape_text(out, n.text()),
        Kind::Raw if !extra.as_if.on.is_empty() && n.text().starts_with("<style") => return out.push_str(&as_if_sheet(n.text())),
        Kind::Raw => return out.push_str(n.text()),
        _ => {}
    }
    out.push('<');
    out.push_str(n.tag());
    out.push_str(&format!(" {LAYER}={id}"));
    if !extra.sheet.is_empty() && d.is_text_layer(id) {
        out.push(' ');
        out.push_str(crate::look::LETTERS)
    }
    extra.as_if.attrs(id, n.tag(), out);
    attrs(d, id, artboard, asked, extra, out);
    if artboard == Some(id) {
        // The canvas places it: its page starts at its corner.
        out.push_str(" style=\"");
        escape_attr(out, d.attr(id, name::STYLE));
        out.push_str(";position:relative;inset:auto;margin:0");
        if let Some((_, w)) = extra.as_if.wide {
            out.push_str(&format!(";width:{w}px"))
        }
        out.push('"')
    }
    out.push('>');
    if is_void(n.tag()) {
        return;
    }
    ground::write(d, id, extra.grounds, out);
    // What a joined shape is made of is only there to be edited.
    let joined = d.is_joined(id);
    for c in d.children(id).filter(|c| !joined || !d.is_layer(*c)) {
        node(d, c, None, asked, extra, out)
    }
    out.push_str("</");
    out.push_str(n.tag());
    out.push('>')
}
