// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Where a frame stands: ready to be built, changed since and to look at again, or built.
use crate::thread::put;
use kalka_doc::{Doc, Id, name};
use kalka_files::REVIEWS;
use kalka_style::props::{Members, text_of};
use serde_json::{Value, json};

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Status {
    Ready,
    /// It was ready, and something in it changed.
    Changed,
    Completed,
}
impl Status {
    const ALL: [(Status, &str); 3] = [(Status::Ready, "ready"), (Status::Changed, "review"), (Status::Completed, "completed")];
}

#[derive(Clone, PartialEq, Debug)]
pub struct Review {
    /// The `data-kalka-id` of the frame.
    pub layer: String,
    pub status: Status,
    pub by: String,
    pub at: i64,
    pub about: String,
    kept: Members,
}

pub fn reviews(d: &Doc) -> Vec<Review> {
    let mut out: Vec<Review> = vec![];
    for v in serde_json::from_str::<Vec<Value>>(&d.text_file(REVIEWS)).unwrap_or_default() {
        let Value::Object(m) = v else { continue };
        let layer = text_of(&m, "nodeId").to_string();
        let Some(status) = Status::ALL.iter().find(|s| s.1 == text_of(&m, "status")).map(|s| s.0) else { continue };
        if !layer.is_empty() && out.iter().all(|r| r.layer != layer) {
            let at = m.get("at").and_then(Value::as_f64).unwrap_or(0.0) as i64;
            out.push(Review { layer, status, by: text_of(&m, "by").into(), at, about: text_of(&m, "description").into(), kept: m })
        }
    }
    out
}
pub fn review_of(d: &Doc, layer: &str) -> Option<Review> {
    reviews(d).into_iter().find(|r| r.layer == layer)
}
fn write(list: Vec<Review>) -> String {
    if list.is_empty() {
        return String::new();
    }
    let one = |r: Review| {
        let mut m = r.kept;
        put(&mut m, "nodeId", Some(json!(r.layer)));
        put(&mut m, "status", Some(json!(Status::ALL.iter().find(|s| s.0 == r.status).map(|s| s.1))));
        put(&mut m, "by", Some(json!(r.by)));
        put(&mut m, "at", Some(json!(r.at)));
        put(&mut m, "description", (!r.about.is_empty()).then(|| json!(r.about)));
        Value::Object(m)
    };
    Value::Array(list.into_iter().map(one).collect()).to_string()
}

/// Says where a frame stands, a step of undo; with `None` it is a draft again. What was said of it stays.
pub fn set_status(d: &mut Doc, layer: &str, to: Option<Status>, by: &str, at: i64) {
    let mut all = reviews(d);
    let was = all.iter().position(|r| r.layer == layer).map(|i| all.remove(i));
    if let Some(status) = to {
        let (about, kept) = was.map_or_else(Default::default, |r| (r.about, r.kept));
        all.push(Review { layer: layer.into(), status, by: by.into(), at, about, kept })
    }
    let own = !d.is_editing();
    if own {
        d.begin("Change dev status")
    }
    d.set_text_file(REVIEWS, &write(all));
    if own {
        d.commit()
    }
}

fn is_section(d: &Doc, id: Id) -> bool {
    d.attr(id, name::KALKA_TYPE) == "section"
}
/// A section, or a frame straight on the page or in a section.
pub fn can_have_status(d: &Doc, id: Id) -> bool {
    if !d.is_layer(id) || d.is_text_layer(id) || matches!(d.node(id).tag_name(), name::SVG | name::IMG) {
        return false;
    }
    if is_section(d, id) {
        return true;
    }
    // A shape or a group has its kind written; a frame has none.
    let shape = matches!(d.attr(id, name::KALKA_TYPE), "rectangle" | "ellipse" | "line" | "group" | "instance");
    !shape && (d.is_artboard(id) || d.parent(id).is_some_and(|p| d.is_layer(p) && is_section(d, p)))
}
/// What holds a layer, itself included, and can have a status, the nearest first.
pub fn status_targets(d: &Doc, id: Id) -> impl Iterator<Item = Id> {
    d.up(id).filter(|i| can_have_status(d, *i))
}

/// These layers changed: the frames ready to be built that hold them are to look at again. No step of
/// undo: nobody asked for it.
pub fn mark_changed(d: &mut Doc, layers: impl IntoIterator<Item = Id>) {
    let mut all = reviews(d);
    if all.iter().all(|r| r.status != Status::Ready) {
        return;
    }
    let hit: Vec<&str> = layers.into_iter().filter(|l| d.page_of(*l).is_some()).flat_map(|l| status_targets(d, l)).map(|t| d.attr(t, name::KALKA_ID)).collect();
    let mut any = false;
    for r in all.iter_mut().filter(|r| r.status == Status::Ready && hit.contains(&&*r.layer)) {
        r.status = Status::Changed;
        any = true
    }
    if any {
        d.read_text_file(REVIEWS, &write(all))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_frame_ready_to_build_is_to_look_at_again_once_it_changes() {
        let mut d = Doc::new();
        let page = d.add_page("Page");
        let body = d.pages()[page].body;
        d.read_nodes(r#"<div data-kalka-id="f"><div data-kalka-id="k"></div></div>"#, body);
        let (f, k) = (d.by_kalka_id("f").unwrap(), d.by_kalka_id("k").unwrap());
        assert!(can_have_status(&d, f) && !can_have_status(&d, k));
        set_status(&mut d, "f", Some(Status::Ready), "Ada", 5);
        mark_changed(&mut d, [k]);
        let r = &reviews(&d)[0];
        assert_eq!((r.status, &*r.by, r.at), (Status::Changed, "Ada", 5));
        set_status(&mut d, "f", None, "Ada", 6);
        assert!(reviews(&d).is_empty());
        d.undo();
        assert_eq!(reviews(&d)[0].status, Status::Changed)
    }
}
