// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The frame someone chose for the picture of a document. With none, the picture shows its first page.
use crate::THUMBNAIL;
use kalka_doc::{Doc, Id, name};

/// The frame chosen, while it is still on a page.
pub fn thumbnail(d: &Doc) -> Option<Id> {
    let id: String = serde_json::from_str(&d.text_file(THUMBNAIL)).ok()?;
    d.by_kalka_id(&id).filter(|i| d.is_artboard(*i))
}
/// Chooses a frame of a page, or none, as one step. Whether it could be.
pub fn set_thumbnail(d: &mut Doc, id: Option<Id>) -> bool {
    let is_frame = |i: Id| !d.is_text_layer(i) && matches!(d.attr(i, name::KALKA_TYPE), "" | "frame" | "section" | "component" | "component-set" | "instance");
    if id.is_some_and(|i| !d.is_artboard(i) || !is_frame(i)) {
        return false;
    }
    d.begin(if id.is_some() { "Set as thumbnail" } else { "Restore default thumbnail" });
    let to = id.map_or(String::new(), |i| serde_json::Value::from(d.lasting_id(i)).to_string());
    d.set_text_file(THUMBNAIL, &to);
    d.commit();
    true
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn the_frame_chosen_is_saved_undone_and_lost_with_the_frame() {
        let mut d = crate::blank();
        let a = crate::add_artboard(&mut d, 0, "A", (0.0, 0.0, 10.0, 10.0));
        d.read_nodes("<div><p>Hi</p></div>", a);
        let inside = d.layers(a).next();
        assert!(!set_thumbnail(&mut d, inside));
        assert!(set_thumbnail(&mut d, Some(a)) && thumbnail(&d) == Some(a));
        let p = std::env::temp_dir().join(format!("kalka-thumbnail-{}.kalka", kalka_here::run_number()));
        let mut kept = crate::Folder::default();
        let mut again = |d: &Doc| {
            kept = kept.save_as(&crate::Copier::default().copy(d), &Default::default(), &p).unwrap().0;
            thumbnail(&crate::open(&p).unwrap().0).is_some()
        };
        assert!(again(&d));
        d.undo();
        assert!(thumbnail(&d).is_none() && !again(&d));
        d.redo();
        assert_eq!(thumbnail(&d), Some(a));
        d.begin("Delete");
        d.remove(a);
        d.commit();
        assert!(thumbnail(&d).is_none() && !again(&d));
        kalka_here::fs::remove_file(p).unwrap()
    }
}
