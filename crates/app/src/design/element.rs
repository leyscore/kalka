// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What form fields, tables, dialogs and collapsible contents have that other layers do not.
//! `kalka_element` reads and writes them.
use super::bits::*;
use super::paints::ROW;
use super::{Pop, modes};
use crate::words::told;
use crate::{Kalka, t};
use kalka_doc::Id;
use kalka_edit::Editor;
use kalka_element::{Cell, Choice, Disclosure, Field, FieldEdit, Opens, Table, TableEdit, disclosed, disclosure_of, edit_field, edit_table, field_of, set_open, table_around};
use kalka_ui::theme::*;
use kalka_ui::{Act, Cursor, Edit, Float, Icon, Item, Look, bx, txt};

#[derive(Clone, Debug)]
pub enum Msg {
    /// The layer is named: the keyboard may leave a field because another was picked.
    Type(Id, Part, Edit),
    Kind(String),
    Flag(&'static str, bool),
    Tick(bool),
    Choose(Id),
    Drop(Id),
    /// A choice carried up or down its list: how far, and whether it is let go.
    Carry(usize, f32, bool),
    Table(Deed),
    Width(Edit),
    Open(bool),
    /// Selects what a closed one holds, which opens it on the canvas.
    Reveal,
}
/// What is typed of a field.
#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug)]
pub enum Part {
    Said(&'static str),
    Value,
    Choice(Id),
    Another,
}
/// What the buttons of a table do, to the rows or the columns selected.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Deed {
    /// Across, for a row, and after it.
    Add(bool, bool),
    Move(bool, bool),
    Remove(bool),
    Align(&'static str),
}

/// The table the selected layers are in, with the rows and the columns their cells cover.
struct Within {
    table: Table,
    rows: Vec<usize>,
    columns: Vec<usize>,
}
impl Within {
    fn new(e: &Editor) -> Option<Within> {
        let (table, cells) = table_around(&e.doc, e.picked())?;
        let of = |f: fn(&Cell) -> std::ops::Range<usize>| -> Vec<usize> { cells.iter().flat_map(|c| f(&table.cells[*c])).collect::<std::collections::BTreeSet<_>>().into_iter().collect() };
        let (rows, columns) = (of(|c| c.row..c.row + c.down), of(|c| c.column..c.column + c.along));
        Some(Within { rows, columns, table })
    }
    /// The change a button makes, `None` when it cannot. With no cell selected, what is added goes first or last.
    fn edit(&self, x: Deed) -> Option<TableEdit> {
        let side = |rows: bool| if rows { (&self.rows, self.table.rows.len()) } else { (&self.columns, self.table.columns) };
        let one = |rows: bool| if let [at] = side(rows).0[..] { Some(at) } else { None };
        Some(match x {
            Deed::Add(rows, after) => {
                let (picked, all) = side(rows);
                let at = if after { picked.last().copied().unwrap_or(all.checked_sub(1)?) } else { picked.first().copied().unwrap_or(0) };
                if rows { TableEdit::AddRow { at, after } } else { TableEdit::AddColumn { at, after } }
            }
            Deed::Move(true, on) => TableEdit::MoveRow { at: one(true).filter(|at| self.table.can_move_row(*at, on))?, on },
            Deed::Move(false, on) => TableEdit::MoveColumn { at: one(false).filter(|at| self.table.can_move_column(*at, on))?, on },
            Deed::Remove(rows) => {
                let (picked, all) = side(rows);
                if picked.is_empty() || picked.len() >= all {
                    return None;
                }
                if rows { TableEdit::RemoveRows(picked.clone()) } else { TableEdit::RemoveColumns(picked.clone()) }
            }
            Deed::Align(align) => TableEdit::AlignColumn { at: one(false)?, align },
        })
    }
    /// A cell of the one column selected that is in no other: it says how the column is.
    fn cell(&self) -> Option<Cell> {
        let [at] = self.columns[..] else { return None };
        self.table.column(at).into_iter().map(|c| self.table.cells[c]).find(|c| c.along == 1)
    }
}

/// What the sections show, read again after a change.
#[derive(Default)]
pub struct State {
    of: (u64, usize, Vec<Id>),
    field: Option<Field>,
    table: Option<Within>,
    opens: Option<Disclosure>,
    /// The choice carried, and where it would go.
    carried: Option<(usize, usize)>,
}
impl State {
    pub fn follow(&mut self, tab: usize, e: &Editor) {
        let same = self.of.1 == tab && self.of.2 == e.picked();
        // A gesture changes the document at each frame: a large table waits for its end.
        if same && (self.of.0 == e.doc.rev() || e.doc.is_editing()) {
            return;
        }
        if !same {
            self.of = (0, tab, e.picked().to_vec());
            self.carried = None
        }
        self.of.0 = e.doc.rev();
        let one = if let [id] = e.picked() { Some(*id) } else { None };
        self.field = one.and_then(|i| field_of(&e.doc, i));
        self.opens = one.and_then(|i| disclosure_of(&e.doc, i));
        self.table = Within::new(e)
    }
}

pub fn update(k: &mut Kalka, m: Msg) {
    k.follow_design();
    let s = &k.design.element;
    let change = |k: &mut Kalka, id: Id, e: FieldEdit| k.redesign("Edit field", false, |p| edit_field(&mut p.e.doc, id, e));
    match m {
        Msg::Type(id, part, Edit::Done(words)) => {
            let d = &k.now().edit.doc;
            let Some(f) = d.has(id).then(|| field_of(d, id)).flatten() else { return };
            let line = words.trim();
            let said = |n| d.attr(id, kalka_doc::Name::of(n));
            let e = match part {
                Part::Said(n) if said(n) != line => FieldEdit::Attribute(n, Some(line.to_string()).filter(|l| !l.is_empty())),
                Part::Value if f.value != words => FieldEdit::Value(words),
                // One with no words left keeps those it had.
                Part::Choice(c) if !line.is_empty() && f.choices.iter().any(|x| x.id == c && x.label != line) => FieldEdit::Rename(c, line.into()),
                Part::Another if !line.is_empty() => FieldEdit::Add(line.into()),
                _ => return,
            };
            // Not through the selection, which may be another by now.
            let d = &mut k.now_mut().edit.doc;
            d.begin("Edit field");
            edit_field(d, id, e);
            d.commit()
        }
        Msg::Type(..) => {}
        Msg::Width(e) => {
            let Some((at, now)) = s.table.as_ref().and_then(|w| w.columns.first().copied().zip(width(k, w))) else { return };
            let to = match e {
                Edit::Done(s) => kalka_style::value::typed(&s).filter(|n| *n != now),
                Edit::Step(by) => Some(now + by),
                _ => None,
            };
            if let Some(w) = to.filter(|n| n.is_finite() && *n >= 1.0) {
                table(k, TableEdit::ColumnWidth { at, width: Some(w.round()) })
            }
        }
        Msg::Table(x) => {
            if let Some(e) = s.table.as_ref().and_then(|w| w.edit(x)) {
                k.pop = None;
                table(k, e)
            }
        }
        Msg::Open(on) => k.redesign(if on { "Open" } else { "Close" }, false, |p| {
            if let [id] = *p.e.picked() {
                set_open(&mut p.e.doc, id, on)
            }
        }),
        Msg::Reveal => {
            let d = &k.now().edit.doc;
            if let Some(id) = s.opens.and_then(|x| disclosed(d, &x).first().copied()) {
                k.now_mut().edit.pick([id])
            }
        }
        _ => {
            let Some(f) = &s.field else { return };
            let id = f.id;
            let e = match m {
                Msg::Kind(to) => {
                    k.pop = None;
                    FieldEdit::Attribute("type", Some(to))
                }
                Msg::Flag(n, on) => FieldEdit::Attribute(n, on.then(String::new)),
                Msg::Tick(on) => FieldEdit::Ticked(on),
                Msg::Choose(c) => FieldEdit::Choose(c),
                Msg::Drop(c) => FieldEdit::Remove(c),
                Msg::Carry(i, by, last) => {
                    let Some(c) = f.choices.get(i).map(|c| c.id) else { return };
                    let to = (i as f32 + (by / ROW).round()).clamp(0.0, (f.choices.len() - 1) as f32) as usize;
                    k.design.element.carried = (!last).then_some((i, to));
                    if !last || to == i {
                        return;
                    }
                    FieldEdit::Move(c, to)
                }
                _ => return,
            };
            change(k, id, e)
        }
    }
}
fn table(k: &mut Kalka, e: TableEdit) {
    let Some(id) = k.design.element.table.as_ref().map(|w| w.table.id) else { return };
    k.redesign(e.label(), false, |p| {
        edit_table(&mut p.e.doc, id, e);
        // What was selected may have gone with its row.
        if !p.e.picked().iter().all(|i| p.e.doc.has(*i)) {
            p.e.pick([id])
        }
    })
}
/// How wide the column selected is on the canvas.
fn width(k: &Kalka, w: &Within) -> Option<f32> {
    let tab = k.now();
    Some(tab.canvas.as_ref()?.rect_of(&tab.edit.doc, w.cell()?.id)?.w.round())
}

fn m(x: Msg) -> crate::Msg {
    msg(super::Msg::Element(x))
}

pub fn sections(ui: &mut U, c: Cards) {
    let s = &c.k.design.element;
    if !c.here() {
        return;
    }
    if let Some(f) = &s.field {
        field(ui, c, f)
    }
    if let Some(w) = &s.table {
        grid(ui, c, w)
    }
    if let Some(x) = &s.opens {
        opens(ui, c, x)
    }
}
fn part(ui: &mut U, c: Cards, id: Id, words: &'static str, name: &'static str) {
    let now = c.k.now().edit.doc.attr(id, kalka_doc::Name::of(name));
    beside(ui, words, |ui| typed(ui, id, Part::Said(name), now, ""))
}
fn typed(ui: &mut U, id: Id, part: Part, now: &str, hint: &'static str) {
    ui.value((id, part), now, Look { prose: true, hint, ..Look::default() }, move |e| m(Msg::Type(id, part, e)));
}
fn field(ui: &mut U, c: Cards, f: &Field) {
    let (has, d) = (f.has(), &c.k.now().edit.doc);
    ui.col("field", bx().fill_w().gap(6.0).pads(0.0, 0.0, 0.0, 14.0).settles(), |ui| {
        head(ui, if has.button { "Button" } else { "Form field" }, |_| {});
        let kinds = f.kinds();
        if let Some(now) = kinds.iter().find(|x| x.0 == f.kind) {
            beside(ui, "Type", |ui| choice(ui, c, &told(now.1), Pop::FieldKind, || kinds.iter().map(|x| Item::new(told(x.1), m(Msg::Kind(x.0.into()))).on(x.0 == f.kind)).collect()))
        }
        if has.placeholder {
            part(ui, c, f.id, "Placeholder", "placeholder")
        }
        if has.value {
            beside(ui, "Value", |ui| typed(ui, f.id, Part::Value, &f.value, ""))
        }
        if has.choices {
            under(ui, "Options", |ui| choices(ui, c, f))
        }
        part(ui, c, f.id, "Name", "name");
        if has.range {
            line(ui, "range", |ui| {
                for (words, name) in [("Min", "min"), ("Max", "max"), ("Step", "step")] {
                    under(ui, words, |ui| typed(ui, f.id, Part::Said(name), d.attr(f.id, kalka_doc::Name::of(name)), ""))
                }
            })
        }
        ui.col("flags", bx().fill_w().gap(2.0).pads(0.0, 4.0, 0.0, 0.0), |ui| {
            let mut flag = |words: &'static str, name: &'static str| {
                let on = d.has_attr(f.id, kalka_doc::Name::of(name));
                ui.check(name, t(words), on, m(if name == "checked" { Msg::Tick(!on) } else { Msg::Flag(name, !on) }));
            };
            if has.ticked {
                flag("Checked", "checked")
            }
            if has.required {
                flag("Required", "required")
            }
            flag("Disabled", "disabled");
            if has.choices {
                flag("Several choices", "multiple")
            }
        });
    });
}
fn choices(ui: &mut U, c: Cards, f: &Field) {
    let carried = c.k.design.element.carried;
    ui.col("list", bx().fill_w().gap(ROW - 28.0), |ui| {
        for (i, x) in f.choices.iter().enumerate() {
            ui.stack(("choice", x.id), bx().fill_w().h(28.0).enter(COMES).settles(), |ui| {
                one(ui, f.id, x);
                if f.choices.len() > 1 {
                    ui.row("handle", bx().size(13.0, 28.0).center().float(Float::At(-14.0, 0.0)), |ui| {
                        if ui.hot() || carried.is_some_and(|h| h.0 == i) {
                            super::paints::dots(ui)
                        }
                    })
                    .cursor(Cursor::Grab)
                    .on_drag(move |p| Some(m(Msg::Carry(i, p.dy, p.act == Act::Up))));
                }
                if let Some((from, to)) = carried.filter(|h| h.0 != h.1 && h.1 == i) {
                    ui.rect("there", bx().fill_w().h(2.0).round(1.0).bg(ACCENT).float(Float::At(0.0, if to > from { 30.0 } else { -4.0 })));
                }
            });
        }
        line(ui, "another", |ui| {
            typed(ui, f.id, Part::Another, "", t("Add option"));
            ends(ui, 2, |_| {})
        })
    });
}
fn one(ui: &mut U, id: Id, x: &Choice) {
    line(ui, "one", |ui| {
        typed(ui, id, Part::Choice(x.id), &x.label, "");
        ends(ui, 2, |ui| {
            small(ui, Icon::Tick, "Selected at first", x.chosen, m(Msg::Choose(x.id)));
            small(ui, Icon::Minus, "Remove", false, m(Msg::Drop(x.id)))
        })
    })
}

const ROWS: [(Icon, &str, Deed); 5] = [
    (Icon::RowAbove, "Add row above", Deed::Add(true, false)),
    (Icon::RowBelow, "Add row below", Deed::Add(true, true)),
    (Icon::ArrowUp, "Move row up", Deed::Move(true, false)),
    (Icon::ArrowDown, "Move row down", Deed::Move(true, true)),
    (Icon::RowDelete, "Delete row", Deed::Remove(true)),
];
const COLUMNS: [(Icon, &str, Deed); 5] = [
    (Icon::ColumnBefore, "Add column to the left", Deed::Add(false, false)),
    (Icon::ColumnAfter, "Add column to the right", Deed::Add(false, true)),
    (Icon::ArrowLeft, "Move column left", Deed::Move(false, false)),
    (Icon::ArrowRight, "Move column right", Deed::Move(false, true)),
    (Icon::ColumnDelete, "Delete column", Deed::Remove(false)),
];
/// What can be done to the table selected, for the menu of the other button.
pub fn menu(k: &Kalka) -> Vec<Item<crate::Msg>> {
    let Some(w) = &k.design.element.table else { return vec![] };
    let one = |x: &(Icon, &'static str, Deed)| Item::new(t(x.1), m(Msg::Table(x.2))).icon(x.0).off(w.edit(x.2).is_none());
    ROWS.iter().map(one).chain([Item::LINE]).chain(COLUMNS.iter().map(one)).collect()
}
fn grid(ui: &mut U, c: Cards, w: &Within) {
    ui.col("table", bx().fill_w().gap(6.0).pads(0.0, 0.0, 0.0, 14.0).settles(), |ui| {
        head(ui, "Table", |_| {});
        for (words, all) in [("Row", &ROWS), ("Column", &COLUMNS)] {
            ui.row(words, bx().fill_w().h(28.0).mid().gap(6.0), |ui| {
                ui.text(t(words), txt(13.0).color(INK_MUTED).fill());
                ends(ui, 5, |ui| {
                    for (icon, tip, deed) in all {
                        if w.edit(*deed).is_some() {
                            small(ui, *icon, tip, false, m(Msg::Table(*deed)))
                        } else {
                            ui.row(tip, bx().size(24.0, 24.0).center(), |ui| {
                                ui.icon(*icon, 14.0, INK_OFF);
                            });
                        }
                    }
                })
            });
        }
        let Some(cell) = w.cell() else { return };
        line(ui, "one", |ui| {
            named(ui, "Column width", |ui| {
                let now = width(c.k, w).map(|v| kalka_style::value::show(v, 0)).unwrap_or_default();
                ui.value("w", &now, letter("W"), |e| m(Msg::Width(e)));
            });
            named(ui, "Column alignment", |ui| {
                let now = match c.k.now().edit.doc.look(cell.id, "text-align").as_ref() {
                    "left" | "start" => "left",
                    "center" => "center",
                    "right" | "end" => "right",
                    _ if cell.header => "center",
                    _ => "left",
                };
                group(ui, "align", |ui| {
                    for (icon, tip, to) in [(Icon::TextLeft, "Text align left", "left"), (Icon::TextCenter, "Text align center", "center"), (Icon::TextRight, "Text align right", "right")] {
                        in_group(ui, icon, tip, now == to, m(Msg::Table(Deed::Align(to))))
                    }
                })
            })
        })
    });
}

fn opens(ui: &mut U, c: Cards, x: &Disclosure) {
    // A page has no way to start with a popover open.
    if x.kind == Opens::Popover {
        return;
    }
    let e = &c.k.now().edit;
    ui.col("opens", bx().fill_w().gap(6.0).pads(0.0, 0.0, 0.0, 14.0).settles(), |ui| {
        head(ui, if x.kind == Opens::Dialog { "Dialog" } else { "Collapsible content" }, |_| {});
        ui.check("open", t("Open when the page loads"), x.open, m(Msg::Open(!x.open)));
        // What a closed one holds cannot be pressed before something in it is selected.
        let held = disclosed(&e.doc, x);
        if x.kind == Opens::Details && !x.open && !held.is_empty() && !e.picked().iter().any(|i| held.contains(i)) {
            modes::hint(ui, "Its content is hidden on the canvas while it is closed.");
            ui.row("show", bx().fill_w().h(28.0).center().round(6.0).bg(FIELD).hover(FIELD_HOVER), |ui| {
                ui.text(t("Show content"), txt(12.0).medium().color(INK_LABEL));
            })
            .on_click(m(Msg::Reveal));
        }
    });
}
