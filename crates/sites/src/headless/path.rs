// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! How a value is found in a content: `body/[a1b2]/title` is the title of the block `a1b2` of `body`. A block is known
//! by its key and never by its place, so that a change still finds it after someone moved it.
use serde_json::{Value as Json, json};

/// A field that is there and holds nothing, which is not the same as one that is not there: undoing gives back either.
const NOTHING: &str = "kalka:null";

/// What a block is known by: `name` in it, or itself when it is but a name. Contentful puts its own one deeper.
pub fn key_of<'b>(b: &'b Json, name: &str) -> Option<&'b str> {
    if name == "sys" { b["sys"]["id"].as_str() } else { b[name].as_str() }.or(b.as_str())
}
/// The keys of a list, when each of its entries has one of its own.
pub fn keys(list: &Json, name: &str) -> Option<Vec<String>> {
    let all: Vec<String> = list.as_array()?.iter().map(|b| key_of(b, name).filter(|k| !k.is_empty() && !k.contains('/')).map(Into::into)).collect::<Option<_>>()?;
    let mut one = all.clone();
    one.sort();
    one.dedup();
    (one.len() == all.len()).then_some(all)
}
/// The list a block is in, and its key.
pub fn parted(at: &str) -> Option<(&str, &str)> {
    let (list, last) = at.rsplit_once('/')?;
    Some((list, last.strip_prefix('[')?.strip_suffix(']')?))
}
/// Whether this is that, or in it.
pub fn within(at: &str, top: &str) -> bool {
    at.strip_prefix(top).is_some_and(|r| r.is_empty() || r.starts_with('/'))
}
fn key(step: &str) -> Option<&str> {
    step.strip_prefix('[')?.strip_suffix(']')
}
pub fn find<'v>(v: &'v Json, at: &str, name: &str) -> Option<&'v Json> {
    at.split('/').try_fold(v, |v, step| match key(step) {
        Some(k) => v.as_array()?.iter().find(|b| key_of(b, name) == Some(k)),
        None => v.as_object()?.get(step),
    })
}
/// What a place holds, to keep it aside: nothing when there is none.
pub fn held(v: &Json, at: &str, name: &str) -> Json {
    match find(v, at, name) {
        Some(Json::Null) => json!({ NOTHING: true }),
        Some(v) => v.clone(),
        None => Json::Null,
    }
}
/// Puts there what [`held`] gave. It is false when what should hold it is gone.
pub fn put(v: &mut Json, at: &str, new: &Json, name: &str) -> bool {
    let (up, last) = at.rsplit_once('/').map_or((None, at), |(u, l)| (Some(u), l));
    let mut to = v;
    for step in up.into_iter().flat_map(|u| u.split('/')) {
        let next = match key(step) {
            Some(k) => to.as_array_mut().and_then(|a| a.iter_mut().find(|b| key_of(b, name) == Some(k))),
            None => to.as_object_mut().map(|o| o.entry(step).or_insert_with(|| json!({}))),
        };
        let Some(next) = next else { return false };
        to = next
    }
    if let Some(k) = key(last) {
        let Some(b) = to.as_array_mut().and_then(|a| a.iter_mut().find(|b| key_of(b, name) == Some(k))) else { return false };
        *b = new.clone();
        return true;
    }
    let Some(o) = to.as_object_mut() else { return false };
    match new {
        Json::Null => drop(o.shift_remove(last)),
        n if n[NOTHING] == true => drop(o.insert(last.into(), Json::Null)),
        n => drop(o.insert(last.into(), n.clone())),
    }
    true
}
/// The same value: nothing is nothing however it is said, and a number is one with or without its decimals.
pub fn same(a: &Json, b: &Json) -> bool {
    let empty = |v: &Json| match v {
        Json::Null => true,
        Json::String(s) => s.is_empty(),
        Json::Array(a) => a.is_empty(),
        Json::Object(o) => o.contains_key(NOTHING),
        _ => false,
    };
    a == b || empty(a) && empty(b) || a.as_f64().is_some_and(|a| b.as_f64() == Some(a))
}
#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_value_is_found_by_its_block_and_given_back_as_it_was() {
        let old = json!({ "body": [{ "_uid": "a", "t": "x" }, { "_uid": "b", "t": null, "in": [{ "_uid": "c", "n": 1 }] }] });
        let mut v = old.clone();
        for (at, new) in [("body/[a]/t", json!("y")), ("body/[b]/t", json!("z")), ("body/[b]/in/[c]/n", json!(2)), ("body/[a]/u", json!(true)), ("new/deep", json!(1))] {
            let was = held(&v, at, "_uid");
            assert!(put(&mut v, at, &new, "_uid"), "{at}");
            assert_eq!(held(&v, at, "_uid"), new);
            if at != "new/deep" {
                let mut back = v.clone();
                assert!(put(&mut back, at, &was, "_uid"));
                v = back
            }
        }
        v.as_object_mut().unwrap().remove("new");
        assert_eq!(v, old);
        assert!(!put(&mut v, "body/[gone]/t", &json!(1), "_uid"));
        assert_eq!(keys(&old["body"], "_uid").unwrap(), ["a", "b"]);
        assert_eq!(keys(&json!([{ "_uid": "a" }, { "_uid": "a" }]), "_uid"), None);
        assert_eq!(parted("body/[b]/in/[c]"), Some(("body/[b]/in", "c")));
    }
}
