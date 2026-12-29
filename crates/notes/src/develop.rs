// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What a design tells its developers on a layer: notes, with properties of the layer to look at, and
//! measures from one layer to another. A note may have a category, one every document has or one of its
//! own. Unlike comments, each change is a step of undo.
use crate::thread::{developers, put, put_developers, words};
use crate::{Anchor, Message, Thread};
use kalka_doc::Doc;
use kalka_files::CATEGORIES;
use kalka_gfx::Rect;
use kalka_style::props::{Members, text_of};
use serde_json::{Value, json};

/// The categories every document has, and their words.
pub const PRESETS: [(&str, &str); 5] = [("accessibility", "Accessibility"), ("behavior", "Behavior"), ("content", "Content"), ("development", "Development"), ("interaction", "Interaction")];
/// The colours of a document's own categories, with their words.
pub const COLORS: [(&str, &str, u32); 8] = [
    ("yellow", "Yellow", 0xe5a800),
    ("orange", "Orange", 0xf2711c),
    ("red", "Red", 0xe5484d),
    ("pink", "Pink", 0xe93d82),
    ("violet", "Violet", 0x8e4ec6),
    ("blue", "Blue", 0x3e63dd),
    ("teal", "Teal", 0x12a594),
    ("green", "Green", 0x30a46c),
];
/// What a note can point at in its layer, in the order files list it, and the CSS that is.
pub const PINS: [(&str, &str); 33] = [
    ("fills", "background"),
    ("strokes", "border-color"),
    ("width", "width"),
    ("height", "height"),
    ("minWidth", "min-width"),
    ("minHeight", "min-height"),
    ("maxWidth", "max-width"),
    ("maxHeight", "max-height"),
    ("strokeWeight", "border-width"),
    ("cornerRadius", "border-radius"),
    ("effects", "box-shadow"),
    ("textStyleId", "font"),
    ("textAlignHorizontal", "text-align"),
    ("fontFamily", "font-family"),
    ("fontSize", "font-size"),
    ("fontWeight", "font-weight"),
    ("lineHeight", "line-height"),
    ("letterSpacing", "letter-spacing"),
    ("itemSpacing", "gap"),
    ("padding", "padding"),
    ("layoutMode", "flex-direction"),
    ("alignItems", "align-items"),
    ("opacity", "opacity"),
    ("mainComponent", "component"),
    ("fontStyle", "font-style"),
    ("gridRowGap", "row-gap"),
    ("gridColumnGap", "column-gap"),
    ("gridRowCount", "grid-template-rows"),
    ("gridColumnCount", "grid-template-columns"),
    ("gridRowAnchorIndex", "grid-row-start"),
    ("gridColumnAnchorIndex", "grid-column-start"),
    ("gridRowSpan", "grid-row-end"),
    ("gridColumnSpan", "grid-column-end"),
];

#[derive(Clone, PartialEq, Debug, Default)]
pub struct Note {
    /// One of `PRESETS`, the id of one of the document's own, or `""`.
    pub category: String,
    /// Names of `PINS`.
    pub pins: Vec<String>,
    kept: Members,
}
impl Note {
    pub(crate) fn read(v: &Value) -> Option<Note> {
        let m = v.as_object()?;
        Some(Note { category: text_of(m, "category").into(), pins: words(m.get("properties")), kept: m.clone() })
    }
    pub(crate) fn write(&self) -> Value {
        let mut m = self.kept.clone();
        // In the order of the list; what is not in it stays, after.
        let place = |p: &String| PINS.iter().position(|x| x.0 == p).unwrap_or(PINS.len());
        let mut pins = self.pins.clone();
        pins.sort_by_key(place);
        pins.dedup();
        put(&mut m, "properties", Some(json!(pins)));
        put(&mut m, "category", (!self.category.is_empty()).then(|| json!(self.category)));
        Value::Object(m)
    }
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Side {
    Top,
    Bottom,
    Left,
    Right,
}
impl Side {
    const ALL: [(Side, &str); 4] = [(Side::Top, "top"), (Side::Bottom, "bottom"), (Side::Left, "left"), (Side::Right, "right")];
    fn against(self) -> Side {
        match self {
            Side::Top => Side::Bottom,
            Side::Bottom => Side::Top,
            Side::Left => Side::Right,
            Side::Right => Side::Left,
        }
    }
    fn of(self, r: &Rect) -> f32 {
        match self {
            Side::Top => r.y,
            Side::Bottom => r.bottom(),
            Side::Left => r.x,
            Side::Right => r.right(),
        }
    }
}

/// From a side of the thread's layer to the same side or the opposite one of `to`, which can be itself.
#[derive(Clone, PartialEq, Debug)]
pub struct Measure {
    pub to: String,
    pub side: Side,
    pub same: bool,
}
/// Where the line of a measure runs, and how long it is.
#[derive(Clone, Copy, PartialEq, Debug)]
pub struct Span {
    pub from: (f32, f32),
    pub to: (f32, f32),
    pub far: f32,
}

impl Measure {
    pub(crate) fn read(v: &Value) -> Option<Measure> {
        let m = v.as_object()?;
        let side = Side::ALL.iter().find(|s| s.1 == text_of(m, "side"))?.0;
        Some(Measure { to: text_of(m, "toNodeId").into(), side, same: m.get("toSameSide") == Some(&Value::Bool(true)) }).filter(|m| !m.to.is_empty())
    }
    pub(crate) fn write(&self) -> Value {
        let side = Side::ALL.iter().find(|s| s.0 == self.side).map_or("", |s| s.1);
        json!({ "toNodeId": self.to, "side": side, "toSameSide": self.same })
    }
    /// The measure two layers make: across the gap between them, or between their left sides when one is
    /// over the other.
    pub fn between(to: String, a: &Rect, b: &Rect) -> Measure {
        let gap = if a.right() <= b.x {
            Some(Side::Right)
        } else if b.right() <= a.x {
            Some(Side::Left)
        } else if a.bottom() <= b.y {
            Some(Side::Bottom)
        } else {
            (b.bottom() <= a.y).then_some(Side::Top)
        };
        Measure { to, side: gap.unwrap_or(Side::Left), same: gap.is_none() }
    }
    pub fn span(&self, a: &Rect, b: &Rect) -> Span {
        let there = if self.same { self.side } else { self.side.against() };
        let (from, to) = (self.side.of(a), there.of(b));
        let tall = matches!(self.side, Side::Top | Side::Bottom);
        // Through the middle of what both share across it, or of the first when they share nothing.
        let ((a0, a1), (b0, b1)) = if tall { ((a.x, a.right()), (b.x, b.right())) } else { ((a.y, a.bottom()), (b.y, b.bottom())) };
        let (low, high) = (a0.max(b0), a1.min(b1));
        let mid = if high > low { (low + high) / 2.0 } else { (a0 + a1) / 2.0 };
        let at = |v: f32| if tall { (mid, v) } else { (v, mid) };
        Span { from: at(from), to: at(to), far: (to - from).abs() }
    }
}

// ---- in a document

/// Puts a note or a measure on a layer.
pub fn add(d: &mut Doc, id: String, layer: Anchor, words: Message, note: Option<Note>, measure: Option<Measure>) {
    let label = if measure.is_some() { "Add measurement" } else { "Add annotation" };
    let mut all = developers(d);
    all.push(Thread { note, measure, ..Thread::new(id, layer, words) });
    put_developers(d, label, &all)
}
pub fn change(d: &mut Doc, id: &str, f: impl FnOnce(&mut Thread)) {
    let mut all = developers(d);
    if let Some(t) = all.iter_mut().find(|t| t.id == id) {
        f(t);
        put_developers(d, "Edit annotation", &all)
    }
}
pub fn delete(d: &mut Doc, id: &str) {
    let mut all = developers(d);
    if let Some(i) = all.iter().position(|t| t.id == id) {
        let label = if all.remove(i).measure.is_some() { "Delete measurement" } else { "Delete annotation" };
        put_developers(d, label, &all)
    }
}

/// A category of the document's own.
#[derive(Clone, PartialEq, Debug)]
pub struct Category {
    pub id: String,
    pub label: String,
    /// A name of `COLORS`.
    pub color: String,
}
impl Category {
    /// The colour of its dot.
    pub fn ink(&self) -> u32 {
        COLORS.iter().find(|c| c.0 == self.color).map_or(0x8b8b8e, |c| c.2)
    }
}

pub fn categories(d: &Doc) -> Vec<Category> {
    let one = |v: &Value| {
        let m = v.as_object()?;
        let c = Category { id: text_of(m, "id").into(), label: text_of(m, "label").into(), color: text_of(m, "color").into() };
        (!c.id.is_empty() && COLORS.iter().any(|x| x.0 == c.color)).then_some(c)
    };
    serde_json::from_str::<Vec<Value>>(&d.text_file(CATEGORIES)).unwrap_or_default().iter().filter_map(one).collect()
}
/// Changes the document's own categories; the notes of one that goes have none.
pub fn put_categories(d: &mut Doc, label: &str, list: &[Category]) {
    let gone: Vec<String> = categories(d).into_iter().map(|c| c.id).filter(|i| list.iter().all(|c| c.id != *i)).collect();
    d.begin(label);
    let json: Vec<Value> = list.iter().map(|c| json!({ "id": c.id, "label": c.label, "color": c.color })).collect();
    d.set_text_file(CATEGORIES, &if json.is_empty() { String::new() } else { Value::Array(json).to_string() });
    let mut all = developers(d);
    all.iter_mut().filter_map(|t| t.note.as_mut()).filter(|n| gone.contains(&n.category)).for_each(|n| n.category.clear());
    if !gone.is_empty() {
        put_developers(d, label, &all)
    }
    d.commit()
}
/// The first colour no category has yet.
pub fn free_color(list: &[Category]) -> &'static str {
    COLORS.iter().find(|c| list.iter().all(|x| x.color != c.0)).unwrap_or(&COLORS[0]).0
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{Author, threads};

    fn words() -> Message {
        Message::new("m".into(), Author::default(), "Mind the focus ring", 1)
    }
    fn on(layer: &str) -> Anchor {
        Anchor { page: "p".into(), layer: layer.into(), x: 0.0, y: 0.0 }
    }

    #[test]
    fn undo_takes_back_a_note_and_leaves_what_people_said() {
        let mut d = Doc::new();
        add(&mut d, "n".into(), on("a"), words(), Some(Note { pins: vec!["width".into(), "fills".into()], ..Note::default() }), None);
        crate::add(&mut d, Thread::new("t".into(), on("a"), words()));
        let all = threads(&d);
        assert_eq!((all.len(), &*all[1].id, &all[1].note.as_ref().unwrap().pins[..]), (2, "n", &["fills".to_string(), "width".into()][..]));
        d.undo();
        assert_eq!(threads(&d).iter().map(|t| &*t.id).collect::<Vec<_>>(), ["t"]);
        d.redo();
        assert_eq!(threads(&d).len(), 2)
    }

    #[test]
    fn a_measure_runs_across_the_gap_of_two_layers() {
        let (a, b) = (Rect::new(0.0, 0.0, 10.0, 20.0), Rect::new(34.0, 10.0, 10.0, 20.0));
        let m = Measure::between("b".into(), &a, &b);
        assert_eq!((m.side, m.same, m.span(&a, &b)), (Side::Right, false, Span { from: (10.0, 15.0), to: (34.0, 15.0), far: 24.0 }));
        assert_eq!(Measure::read(&m.write()), Some(m));
        let inside = Measure::between("b".into(), &Rect::new(2.0, 2.0, 4.0, 4.0), &a);
        assert!(inside.side == Side::Left && inside.same)
    }

    #[test]
    fn a_category_that_goes_leaves_its_notes_without_one() {
        let mut d = Doc::new();
        put_categories(&mut d, "Add", &[Category { id: "c".into(), label: "Legal".into(), color: "yellow".into() }]);
        assert_eq!(free_color(&categories(&d)), "orange");
        add(&mut d, "n".into(), on("a"), words(), Some(Note { category: "c".into(), ..Note::default() }), None);
        put_categories(&mut d, "Delete", &[]);
        assert_eq!(threads(&d)[0].note.as_ref().unwrap().category, "");
        d.undo();
        assert_eq!((threads(&d)[0].note.as_ref().unwrap().category.as_str(), categories(&d).len()), ("c", 1))
    }
}
