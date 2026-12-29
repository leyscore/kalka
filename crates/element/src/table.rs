// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Tables: which cell is where, and rows and columns added, moved, sized and taken away.
use crate::{attr, copy_before, elements, tag_of};
use kalka_doc::{Doc, Id, NONE, Name, px_text};

/// A cell with the rows and columns it covers, counted from 0.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub struct Cell {
    pub id: Id,
    pub header: bool,
    pub row: usize,
    pub column: usize,
    pub down: usize,
    pub along: usize,
}

#[derive(Clone, Debug)]
pub struct Row {
    pub id: Id,
    /// The part of the table it is in, which rows and tall cells never leave, as a place among them.
    pub part: usize,
    /// The element that part is; the table itself for rows straight in it.
    pub holder: Id,
    pub head: bool,
    /// The cells that start in it, as places in `Table::cells`.
    pub cells: Vec<usize>,
}

/// The width a table gives one or several of its columns before any cell.
#[derive(Clone, Copy, Debug)]
struct Col {
    id: Id,
    column: usize,
    span: usize,
}

/// A table with its cells placed as a browser places them.
#[derive(Clone, Debug)]
pub struct Table {
    pub id: Id,
    pub rows: Vec<Row>,
    pub cells: Vec<Cell>,
    pub columns: usize,
    /// The cell that covers each place, by row and then column.
    grid: Vec<Vec<Option<usize>>>,
    cols: Vec<Col>,
}

/// How many columns a cell can cover, as in browsers, and how many places a table can have to be read.
const WIDEST: usize = 1000;
const MOST: usize = 500_000;

/// How many rows or columns an attribute says; one when it says nothing.
fn span(d: &Doc, id: Id, name: &str) -> usize {
    let s = attr(d, id, name).trim();
    let digits = &s[..s.bytes().take_while(u8::is_ascii_digit).count()];
    if digits.is_empty() { 1 } else { digits.parse().unwrap_or(WIDEST).min(WIDEST) }
}
/// Says how many rows or columns an element covers; one needs no saying.
fn set_span(d: &mut Doc, id: Id, name: &str, n: usize) {
    if n > 1 { d.set_attr(id, Name::of(name), &n.to_string()) } else { d.remove_attr(id, Name::of(name)) }
}

/// The rows of each part from the top of the table to its foot, wherever they are written: what holds
/// them, whether it is a head, and they.
fn parts_of(d: &Doc, id: Id) -> Vec<(Id, bool, Vec<Id>)> {
    let (mut heads, mut bodies, mut feet) = (vec![], vec![], vec![]);
    let mut loose = false;
    for c in elements(d, id) {
        let tag = tag_of(d, c);
        // A browser puts rows straight in the table in a body of their own.
        if tag == "tr" {
            match bodies.last_mut() {
                Some((_, _, rows)) if loose => Vec::push(rows, c),
                _ => bodies.push((id, false, vec![c])),
            }
            loose = true;
            continue;
        }
        let to = match tag {
            "thead" => &mut heads,
            "tbody" => &mut bodies,
            "tfoot" => &mut feet,
            _ => continue,
        };
        loose = false;
        to.push((c, tag == "thead", elements(d, c).filter(|r| tag_of(d, *r) == "tr").collect()))
    }
    heads.into_iter().chain(bodies).chain(feet).collect()
}

/// Reads a table; `None` for an element that is none, for one that has no cell, or far too many.
pub fn read_table(d: &Doc, id: Id) -> Option<Table> {
    if tag_of(d, id) != "table" {
        return None;
    }
    let mut t = Table { id, rows: vec![], cells: vec![], columns: 0, grid: vec![], cols: vec![] };
    let mut left = MOST;
    for (part, (holder, head, own)) in parts_of(d, id).into_iter().enumerate() {
        let first = t.rows.len();
        t.grid.resize(first + own.len(), vec![]);
        for (at, r) in own.iter().enumerate() {
            let row = first + at;
            let (mut mine, mut column) = (vec![], 0);
            for c in elements(d, *r) {
                while t.covers(row, column).is_some() {
                    column += 1
                }
                let along = span(d, c, "colspan").max(1);
                // None says all that are left.
                let down = match span(d, c, "rowspan") {
                    0 => own.len() - at,
                    n => n.min(own.len() - at),
                };
                left = left.checked_sub(along * down)?;
                let cell = t.cells.len();
                for line in &mut t.grid[row..row + down] {
                    if line.len() < column + along {
                        line.resize(column + along, None)
                    }
                    for place in line[column..column + along].iter_mut().filter(|p| p.is_none()) {
                        *place = Some(cell)
                    }
                }
                t.cells.push(Cell { id: c, header: tag_of(d, c) == "th", row, column, down, along });
                mine.push(cell);
                column += along;
                t.columns = t.columns.max(column)
            }
            t.rows.push(Row { id: *r, part, holder, head, cells: mine })
        }
    }
    let mut column = 0;
    for g in elements(d, id).filter(|g| tag_of(d, *g) == "colgroup") {
        let own: Vec<Id> = elements(d, g).filter(|c| tag_of(d, *c) == "col").collect();
        for c in if own.is_empty() { vec![g] } else { own } {
            let span = span(d, c, "span").max(1);
            t.cols.push(Col { id: c, column, span });
            column += span
        }
    }
    (t.columns > 0).then_some(t)
}

impl Table {
    /// The cell that covers a place.
    pub fn covers(&self, row: usize, column: usize) -> Option<usize> {
        *self.grid.get(row)?.get(column)?
    }
    /// The cells that cover a column, from the top.
    pub fn column(&self, column: usize) -> Vec<usize> {
        let mut out: Vec<usize> = (0..self.rows.len()).filter_map(|r| self.covers(r, column)).collect();
        out.dedup();
        out
    }
    /// The cells that cover a row, from the left.
    pub fn row(&self, row: usize) -> Vec<usize> {
        let mut out: Vec<usize> = self.grid.get(row).into_iter().flatten().copied().flatten().collect();
        out.dedup();
        out
    }
    /// The rows, or the columns, that hold nothing but some of these cells.
    pub fn wholly(&self, cells: &[usize], rows: bool) -> Vec<usize> {
        let mut held = vec![false; self.cells.len()];
        for c in cells {
            held[*c] = true
        }
        let all = if rows { self.rows.len() } else { self.columns };
        let whole = |at: &usize| {
            let own = if rows { self.row(*at) } else { self.column(*at) };
            !own.is_empty() && own.iter().all(|c| held[*c])
        };
        (0..all).filter(whole).collect()
    }
    /// Whether a row only names the columns under it.
    fn names_columns(&self, row: usize) -> bool {
        let r = &self.rows[row];
        r.head || !r.cells.is_empty() && r.cells.iter().all(|c| self.cells[*c].header)
    }
    /// Whether a column only names the rows beside it.
    fn names_rows(&self, column: usize) -> bool {
        let own: Vec<usize> = self.column(column).into_iter().filter(|c| !self.names_columns(self.cells[*c].row)).collect();
        !own.is_empty() && own.iter().all(|c| self.cells[*c].header)
    }
    /// The row under one in the same part of the table.
    fn under(&self, row: usize) -> Option<usize> {
        (self.rows.get(row + 1)?.part == self.rows[row].part).then_some(row + 1)
    }
    /// The cells that start above a row and cover it.
    fn reaching(&self, row: usize) -> Vec<Cell> {
        self.row(row).into_iter().map(|c| self.cells[c]).filter(|c| c.row < row).collect()
    }
    /// The upper of a row and the one it trades places with: the next, or the one before.
    fn upper(&self, row: usize, on: bool) -> Option<usize> {
        let upper = if on { row } else { row.checked_sub(1)? };
        let whole = |r: usize| self.row(r).iter().all(|c| self.cells[*c].down == 1);
        (upper < self.rows.len() && whole(upper) && whole(self.under(upper)?)).then_some(upper)
    }
    /// Whether a row can trade places with the one under it, or above: in the same part, and no cell is on
    /// both sides.
    pub fn can_move_row(&self, row: usize, on: bool) -> bool {
        self.upper(row, on).is_some()
    }
    fn left(&self, column: usize, on: bool) -> Option<usize> {
        let left = if on { column } else { column.checked_sub(1)? };
        let one = |r: usize, k: usize| self.covers(r, k).is_some_and(|c| self.cells[c].along == 1 && self.cells[c].down == 1);
        (left + 1 < self.columns && (0..self.rows.len()).all(|r| one(r, left) && one(r, left + 1))).then_some(left)
    }
    /// Whether a column can trade places with the next, or with the one before: no cell covers more.
    pub fn can_move_column(&self, column: usize, on: bool) -> bool {
        self.left(column, on).is_some()
    }
}

/// `on` and `after` say on which side: that of the next row or column.
pub enum TableEdit {
    /// A row or a column like the one at `at`, words included, before it or after it.
    AddRow { at: usize, after: bool },
    AddColumn { at: usize, after: bool },
    /// Trades places with the next one, or with the one before.
    MoveRow { at: usize, on: bool },
    MoveColumn { at: usize, on: bool },
    RemoveRows(Vec<usize>),
    RemoveColumns(Vec<usize>),
    /// `None` leaves the width to the browser.
    ColumnWidth { at: usize, width: Option<f32> },
    /// `None` leaves a side as it is.
    CellSize { cell: Id, width: Option<f32>, height: Option<f32> },
    AlignColumn { at: usize, align: &'static str },
}

impl TableEdit {
    /// What the step of undo is called.
    pub fn label(&self) -> &'static str {
        match self {
            TableEdit::AddRow { .. } => "Add row",
            TableEdit::AddColumn { .. } => "Add column",
            TableEdit::MoveRow { .. } => "Move row",
            TableEdit::MoveColumn { .. } => "Move column",
            TableEdit::RemoveRows(_) => "Delete row",
            TableEdit::RemoveColumns(_) => "Delete column",
            TableEdit::ColumnWidth { .. } => "Column width",
            TableEdit::CellSize { .. } => "Resize",
            TableEdit::AlignColumn { .. } => "Column alignment",
        }
    }
}

/// Before the element, or after it.
fn beside(d: &Doc, id: Id, after: bool) -> Id {
    if after { d.next(id).unwrap_or(NONE) } else { id }
}

/// Writes a row like another next to it: one with no words could not be typed in. Cells that cover both
/// sides of it grow over it instead.
fn add_row(d: &mut Doc, t: &Table, row: usize, after: bool) {
    // Under the names of the columns comes a row of the table, not more names.
    if after && row + 1 < t.rows.len() && t.names_columns(row) && !t.names_columns(row + 1) {
        return add_row(d, t, row + 1, false);
    }
    let like = &t.rows[row];
    let above = t.reaching(row);
    let before = beside(d, like.id, after);
    let new = copy_before(d, like.id, like.holder, before);
    let copies: Vec<Id> = elements(d, new).collect();
    for (c, copy) in like.cells.iter().zip(&copies) {
        let cell = t.cells[*c];
        if cell.down == 1 {
            continue;
        }
        if after {
            d.remove(*copy);
            set_span(d, cell.id, "rowspan", cell.down + 1)
        } else {
            set_span(d, *copy, "rowspan", 1)
        }
    }
    for cell in above {
        if !after || cell.row + cell.down - 1 != row {
            set_span(d, cell.id, "rowspan", cell.down + 1);
            continue;
        }
        // It ends at this row: the new one gets a cell like it, before the first past its column.
        let past = like.cells.iter().zip(&copies).find(|(c, _)| t.cells[**c].column > cell.column).map_or(NONE, |p| *p.1);
        let copy = copy_before(d, cell.id, new, past);
        set_span(d, copy, "rowspan", 1)
    }
}

/// Takes a row away; what its tall cells say goes on in the row under it.
fn remove_row(d: &mut Doc, t: &Table, row: usize) {
    if t.rows.len() < 2 || row >= t.rows.len() {
        return;
    }
    let gone = &t.rows[row];
    if let Some(under) = t.under(row).map(|u| &t.rows[u]) {
        for cell in gone.cells.iter().map(|c| t.cells[*c]).filter(|c| c.down > 1) {
            set_span(d, cell.id, "rowspan", cell.down - 1);
            let past = under.cells.iter().map(|k| t.cells[*k]).find(|k| k.column > cell.column).map_or(NONE, |k| k.id);
            d.move_to(cell.id, under.id, past);
        }
    }
    for c in t.reaching(row) {
        set_span(d, c.id, "rowspan", c.down - 1)
    }
    let alone = t.rows.iter().filter(|r| r.part == gone.part).count() == 1;
    d.remove(if alone && gone.holder != t.id { gone.holder } else { gone.id })
}

/// Writes a column like another next to it. A cell that covers both sides of it grows over it instead.
fn add_column(d: &mut Doc, t: &Table, column: usize, after: bool) {
    // After the names of the rows comes a column of the table, not more names.
    if after && column + 1 < t.columns && t.names_rows(column) && !t.names_rows(column + 1) {
        return add_column(d, t, column + 1, false);
    }
    let edge = column + usize::from(after);
    let mut written = false;
    for cell in t.column(column).into_iter().map(|c| t.cells[c]) {
        if cell.column < edge && edge < cell.column + cell.along {
            set_span(d, cell.id, "colspan", cell.along + 1);
            continue;
        }
        let before = beside(d, cell.id, after);
        let new = copy_before(d, cell.id, t.rows[cell.row].id, before);
        set_span(d, new, "colspan", 1);
        written = true
    }
    for x in t.cols.iter().filter(|x| written && (x.column..x.column + x.span).contains(&column)) {
        if x.span > 1 || tag_of(d, x.id) == "colgroup" {
            set_span(d, x.id, "span", x.span + 1)
        } else if let Some(holder) = d.parent(x.id) {
            let before = beside(d, x.id, after);
            copy_before(d, x.id, holder, before);
        }
    }
}

/// Takes a column away; a cell wider than it covers one column less.
fn remove_column(d: &mut Doc, t: &Table, column: usize) {
    if t.columns < 2 || column >= t.columns {
        return;
    }
    for cell in t.column(column).into_iter().map(|c| t.cells[c]) {
        if cell.along > 1 { set_span(d, cell.id, "colspan", cell.along - 1) } else { d.remove(cell.id) }
    }
    for x in t.cols.iter().filter(|x| (x.column..x.column + x.span).contains(&column)) {
        if x.span > 1 { set_span(d, x.id, "span", x.span - 1) } else { d.remove(x.id) }
    }
}

fn move_column(d: &mut Doc, t: &Table, left: usize) {
    for (r, row) in t.rows.iter().enumerate() {
        if let (Some(a), Some(b)) = (t.covers(r, left), t.covers(r, left + 1)) {
            d.move_to(t.cells[b].id, row.id, t.cells[a].id);
        }
    }
    let one = |k: usize| t.cols.iter().find(|x| x.column == k && x.span == 1);
    if let (Some(a), Some(b)) = (one(left), one(left + 1))
        && let Some(holder) = d.parent(a.id).filter(|h| *h != t.id)
    {
        d.move_to(b.id, holder, a.id);
    }
}

/// Gives a column a width, on the first of its cells, and takes away the widths others were given one by one.
fn set_column_width(d: &mut Doc, t: &Table, column: usize, width: Option<f32>) {
    let mut own = t.column(column).into_iter().map(|c| t.cells[c]).filter(|c| c.along == 1);
    let Some(first) = own.next() else { return };
    // The width of a layer holds its padding; that of a cell only does when told so.
    d.set_style(first.id, "box-sizing", if width.is_some() { "border-box" } else { "" });
    d.set_style(first.id, "width", &width.map_or(String::new(), px_text));
    for c in own {
        d.set_style(c.id, "width", "")
    }
    for x in t.cols.iter().filter(|x| x.column == column && x.span == 1) {
        d.set_style(x.id, "width", "")
    }
}

/// Does something with several rows or columns, the last first, the table read again each time.
fn each(d: &mut Doc, id: Id, mut places: Vec<usize>, act: impl Fn(&mut Doc, &Table, usize)) {
    places.sort_unstable();
    places.dedup();
    for at in places.into_iter().rev() {
        if let Some(t) = read_table(d, id) {
            act(d, &t, at)
        }
    }
}

pub fn edit_table(d: &mut Doc, id: Id, edit: TableEdit) {
    let Some(t) = read_table(d, id) else { return };
    match edit {
        TableEdit::AddRow { at, after } if at < t.rows.len() => add_row(d, &t, at, after),
        TableEdit::AddColumn { at, after } if at < t.columns => add_column(d, &t, at, after),
        TableEdit::MoveRow { at, on } => {
            if let Some(upper) = t.upper(at, on) {
                d.move_to(t.rows[upper + 1].id, t.rows[upper].holder, t.rows[upper].id);
            }
        }
        TableEdit::MoveColumn { at, on } => {
            if let Some(left) = t.left(at, on) {
                move_column(d, &t, left)
            }
        }
        TableEdit::RemoveRows(at) => each(d, id, at, remove_row),
        TableEdit::RemoveColumns(at) => each(d, id, at, remove_column),
        TableEdit::ColumnWidth { at, width } => set_column_width(d, &t, at, width),
        TableEdit::CellSize { cell, width, height } => {
            let Some(c) = t.cells.iter().find(|c| c.id == cell) else { return };
            // The width of a cell over several columns is theirs.
            if width.is_some() && c.along == 1 {
                set_column_width(d, &t, c.column, width)
            }
            if let Some(h) = height {
                d.set_style(cell, "box-sizing", "border-box");
                d.set_style(cell, "height", &px_text(h))
            }
        }
        TableEdit::AlignColumn { at, align } => {
            for c in t.column(at).into_iter().map(|c| t.cells[c]).filter(|c| c.along == 1) {
                d.set_style(c.id, "text-align", align)
            }
        }
        _ => {}
    }
}

/// Copies the columns selected whole, or else the rows of some cells, next to each of them.
pub fn duplicate_cells(d: &mut Doc, t: &Table, cells: &[usize]) {
    let columns = t.wholly(cells, false);
    if !columns.is_empty() && t.rows.len() > 1 {
        each(d, t.id, columns, |d, t, at| add_column(d, t, at, true))
    } else {
        each(d, t.id, cells.iter().map(|c| t.cells[*c].row).collect(), |d, t, at| add_row(d, t, at, true))
    }
}

/// Deletes some cells: rows or columns selected whole go, and other cells are emptied, since the ones after
/// them would slide into their places.
pub fn delete_cells(d: &mut Doc, t: &Table, cells: &[usize]) {
    let (rows, columns) = (t.wholly(cells, true), t.wholly(cells, false));
    each(d, t.id, rows, remove_row);
    each(d, t.id, columns, remove_column);
    for id in cells.iter().map(|c| t.cells[*c].id).filter(|c| d.is_inside(*c, t.id)).collect::<Vec<_>>() {
        for k in d.children(id).collect::<Vec<_>>() {
            d.remove(k)
        }
    }
}

/// The table layers are, or are cells of or in, with those cells; `None` when some are in none, or in another.
pub fn table_around(d: &Doc, ids: &[Id]) -> Option<(Table, Vec<usize>)> {
    let near = |id: Id| d.up(id).find(|i| tag_of(d, *i) == "table");
    let id = near(*ids.first()?)?;
    if !ids.iter().all(|i| near(*i) == Some(id)) {
        return None;
    }
    let t = read_table(d, id)?;
    let mut out = vec![];
    for i in ids {
        if tag_of(d, *i) == "tr" {
            // A whole row stands for its cells.
            out.extend(t.rows.iter().filter(|r| r.id == *i).flat_map(|r| &r.cells))
        } else {
            out.extend(d.up(*i).take_while(|u| *u != id).find_map(|u| t.cells.iter().position(|c| c.id == u)))
        }
    }
    let mut met = std::collections::HashSet::new();
    out.retain(|c| met.insert(*c));
    Some((t, out))
}
