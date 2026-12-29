// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! A page seen on a phone.
use kalka_doc::{Doc, Id};
use kalka_proto::persona::{narrow, on_phone};
use std::collections::HashMap;

fn at(d: &Doc, id: &str) -> Id {
    d.by_kalka_id(id).unwrap()
}

#[test]
fn a_phone_starts_on_the_screen_drawn_for_it() {
    let mut d = Doc::new();
    d.add_page("Page 1");
    let body = d.pages()[0].body;
    d.read_nodes(r#"<div data-kalka-id="a" style="width:1200px"></div><div data-kalka-id="b" style="width:1200px"></div><div data-kalka-id="t" data-kalka-props='{"responsiveSource":"a"}' style="width:768px"></div><div data-kalka-id="p" data-kalka-props='{"responsiveSource":"a"}' style="width:393px"></div>"#, body);
    let of = |id: &str| on_phone(&d, 0, at(&d, id));
    let p = Some(at(&d, "p"));
    assert_eq!([of("a"), of("t"), of("p"), of("b")], [p, p, p, None])
}

#[test]
fn a_wide_screen_takes_the_width_of_a_phone() {
    let mut d = Doc::new();
    d.add_page("Page 1");
    let body = d.pages()[0].body;
    d.read_nodes(r#"<div data-kalka-id="s" style="display:flex;flex-direction:column;width:1200px;height:700px;padding:40px 64px"><div data-kalka-id="row" style="display:flex;height:80px;padding:0 10px"><div data-kalka-id="one" style="flex:1"><p>One</p></div><div data-kalka-id="gap" style="flex:1"></div></div><p data-kalka-id="words" style="height:20px;white-space:nowrap">Words</p><p data-kalka-id="small">Small</p></div>"#, body);
    let laid: HashMap<Id, (f32, f32)> = [("s", 0.0, 1200.0), ("row", 64.0, 1072.0), ("one", 74.0, 526.0), ("gap", 600.0, 526.0), ("words", 64.0, 900.0), ("small", 64.0, 60.0)].into_iter().map(|(i, x, w)| (at(&d, i), (x, w))).collect();
    let s = at(&d, "s");
    narrow(&mut d, s, 393.0, 852.0, &|i| laid.get(&i).copied());
    let of = |id: &str, name: &str| d.style(at(&d, id), name).to_string();
    assert_eq!([of("s", "width"), of("s", "min-height"), of("s", "padding-left")], ["393px", "852px", "20px"]);
    assert_eq!([of("row", "width"), of("row", "flex-wrap"), of("row", "height"), of("row", "min-height")], ["353px", "wrap", "auto", "80px"]);
    // The empty one between two only pushes them apart.
    assert_eq!([of("one", "flex-basis"), of("gap", "flex-basis")], ["333px", ""]);
    assert_eq!([of("words", "width"), of("words", "white-space"), of("words", "height"), of("small", "width")], ["353px", "normal", "", ""])
}
