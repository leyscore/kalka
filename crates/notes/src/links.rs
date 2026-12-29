// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What developers find beside a layer: a ticket, the code of a component, a page of documentation.
use kalka_doc::{Doc, Id};
use kalka_style::props::{self, text_of};
use serde_json::{Value, json};

#[derive(Clone, PartialEq, Debug)]
pub struct Link {
    pub name: String,
    pub url: String,
}
impl Link {
    /// One without a name is called by its address.
    pub fn label(&self) -> &str {
        let bare = || self.url.trim_start_matches("https://").trim_start_matches("http://");
        Some(self.name.trim()).filter(|n| !n.is_empty()).unwrap_or_else(bare)
    }
}
const MEMBER: &str = "devResources";

pub fn read(d: &Doc, id: Id) -> Vec<Link> {
    let Some(Value::Array(all)) = props::member(d, id, MEMBER) else { return vec![] };
    all.iter().filter_map(Value::as_object).map(|m| Link { name: text_of(m, "name").into(), url: text_of(m, "url").into() }).filter(|l| !l.url.is_empty()).collect()
}
pub fn write(d: &mut Doc, id: Id, list: &[Link]) {
    let all: Vec<Value> = list.iter().map(|l| json!({ "name": l.name, "url": l.url })).collect();
    d.begin("Dev resources");
    props::set(d, id, [(MEMBER, (!all.is_empty()).then(|| all.into()))]);
    d.commit()
}
/// An `http` or `https` address with a host and no spaces, short enough to keep.
pub fn is_address(url: &str) -> bool {
    let low = url.to_ascii_lowercase();
    let host = low.strip_prefix("https://").or_else(|| low.strip_prefix("http://"));
    url.len() <= 2048 && !url.contains(|c: char| c.is_whitespace() || c.is_control()) && host.is_some_and(|h| !h.is_empty() && !h.starts_with(['/', ':', '?', '#']))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn links_are_addresses_of_the_web() {
        assert!(is_address("https://kalka.test/a") && !["ftp://x", "https://a b", "https://", "javascript:alert(1)", "https:///x"].iter().any(|u| is_address(u)));
        let mut d = Doc::new();
        let id = d.create("div");
        write(&mut d, id, &[Link { name: " ".into(), url: "https://a.test/x".into() }]);
        assert_eq!(read(&d, id)[0].label(), "a.test/x");
        write(&mut d, id, &[]);
        assert!(!d.has_attr(id, kalka_doc::name::KALKA_PROPS))
    }
}
