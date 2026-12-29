// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Tables changed as the official app changes them: `tables.txt` holds an edit, a table, and what the
//! official app makes of it, on a line each.
use kalka_doc::{Doc, Id, Kind};
use kalka_element::*;

fn page(html: &str) -> (Doc, Id) {
    let mut d = Doc::new();
    d.add_page("Page 1");
    let body = d.pages()[0].body;
    d.read_nodes(html, body);
    d.start_history();
    let first = d.children(body).next().unwrap();
    (d, first)
}

/// An element in one line: its tag, its attributes in order, what is in it.
fn shape(d: &Doc, id: Id) -> String {
    let n = d.node(id);
    if n.kind() != Kind::Element {
        return n.text().trim().into();
    }
    let mut attrs: Vec<String> = n.attrs().iter().filter(|a| a.name.text() != "data-kalka-id").map(|a| format!("{}={}", a.name.text(), a.value.replace(": ", ":").replace("; ", ";"))).collect();
    attrs.sort();
    let own = if attrs.is_empty() { String::new() } else { format!("{{{}}}", attrs.join(",")) };
    format!("{}{own}({})", n.tag(), d.children(id).map(|c| shape(d, c)).collect::<String>())
}

fn after(html: &str, op: &str) -> String {
    let (mut d, id) = page(html);
    let words: Vec<&str> = op.split(' ').collect();
    let cells: Vec<usize> = words[1].split(',').map(|n| n.parse().unwrap()).collect();
    let (at, on) = (cells[0], words[2] == "1");
    let edit = match words[0] {
        "addrow" => TableEdit::AddRow { at, after: on },
        "addcol" => TableEdit::AddColumn { at, after: on },
        "moverow" => TableEdit::MoveRow { at, on },
        "movecol" => TableEdit::MoveColumn { at, on },
        "delrow" => TableEdit::RemoveRows(vec![at]),
        "delcol" => TableEdit::RemoveColumns(vec![at]),
        "width" => TableEdit::ColumnWidth { at, width: Some(120.0) },
        "align" => TableEdit::AlignColumn { at, align: "right" },
        _ => {
            let t = read_table(&d, id).unwrap();
            d.begin("Edit");
            if words[0] == "dup" { duplicate_cells(&mut d, &t, &cells) } else { delete_cells(&mut d, &t, &cells) }
            d.commit();
            return shape(&d, id);
        }
    };
    let was = shape(&d, id);
    d.begin(edit.label());
    edit_table(&mut d, id, edit);
    d.commit();
    let now = shape(&d, id);
    if now != was {
        d.undo();
        assert_eq!(shape(&d, id), was, "one step back, and the table is as it was")
    }
    now
}

#[test]
fn tables_change_as_in_the_official_app() {
    let cases: Vec<&str> = include_str!("tables.txt").lines().collect();
    let cases: Vec<&[&str]> = cases.chunks(4).collect();
    assert_eq!(cases.len(), 89);
    let wrong: Vec<String> = cases.iter().filter_map(|c| Some((c, after(c[1], c[0]))).filter(|(c, got)| got != c[2]).map(|(c, got)| format!("{}\n  {}\n  want {}\n  got  {got}\n", c[0], c[1], c[2]))).collect();
    assert!(wrong.is_empty(), "{} are not the same:\n{}", wrong.len(), wrong.concat())
}

#[test]
fn tall_cells_go_on_under_a_row_that_goes_in_their_order() {
    assert_eq!(after("<table><tr><td>a</td><td rowspan=2>b</td><td rowspan=2>c</td></tr><tr><td>d</td></tr></table>", "delrow 0 0"), "table(tr(td(d)td(b)td(c)))")
}

#[test]
fn a_selection_finds_its_table_and_its_cells() {
    let (d, id) = page("<table><tr><td>a<p>b</p></td><td>c</td></tr></table>");
    let kids = |i: Id| d.layers(i).collect::<Vec<_>>();
    let row = kids(id)[0];
    let cells = kids(row);
    let p = kids(cells[0])[0];
    let found = |ids: &[Id]| table_around(&d, ids).map(|f| (f.0.id, f.1));
    assert_eq!(found(&[p, cells[1]]), Some((id, vec![0, 1])));
    assert_eq!(found(&[id]), Some((id, vec![])));
    assert_eq!(found(&[row]), Some((id, vec![0, 1])));
    assert_eq!(found(&[p, d.parent(id).unwrap()]), None);
    assert_eq!((mover(&d, cells[1]), mover(&d, p)), (id, p))
}

#[test]
fn a_table_made_to_be_huge_is_left_alone() {
    let cell = "<td colspan=99999 rowspan=99999>x</td>";
    let (mut d, id) = page(&format!("<table>{}</table>", format!("<tr>{cell}{cell}</tr>").repeat(3000)));
    let was = shape(&d, id);
    assert!(read_table(&d, id).is_none());
    edit_table(&mut d, id, TableEdit::AddRow { at: 0, after: true });
    assert_eq!(shape(&d, id), was);
    // Spans that say nothing sensible cover one place, or all that is left.
    let (d, id) = page("<table><tr><td colspan=0 rowspan=0>a</td><td colspan=-2>b</td></tr><tr><td rowspan=x>c</td></tr></table>");
    let t = read_table(&d, id).unwrap();
    assert_eq!((t.columns, t.cells[0].down, t.covers(1, 0), t.covers(1, 1)), (2, 2, Some(0), Some(2)))
}
