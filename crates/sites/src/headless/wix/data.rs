// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The collections of the CMS of a site. Three kinds of them hide or show an item in three ways: those with a second
//! collection for drafts, those whose items say whether they are published, and the plain ones, where all is shown.
use super::*;

/// The collections of the site, by their name.
#[derive(Default)]
pub struct Data {
    all: BTreeMap<String, Json>,
}
impl Data {
    fn fields(&self, list: &str) -> Vec<&Json> {
        // What Wix itself fills in, and the addresses it makes, are nobody's to change here.
        self.all.get(list).and_then(|c| c["fields"].as_array()).into_iter().flatten().filter(|f| !s(&f["key"]).starts_with('_') && f["systemField"] != true && f["type"] != "PAGE_LINK" && !s(&f["key"]).contains(['/', '.'])).collect()
    }
    /// The field an item is called by.
    fn title(&self, list: &str) -> Option<String> {
        let own = self.all.get(list).map(|c| s(&c["displayField"])).unwrap_or_default();
        let all = self.fields(list);
        all.iter().find(|f| f["key"] == own.as_str()).or(all.iter().find(|f| f["type"] == "TEXT")).map(|f| s(&f["key"]))
    }
    fn options(&self, list: &str, kind: &str, name: [&str; 2]) -> Option<&Json> {
        let p = self.all.get(list)?["plugins"].as_array()?.iter().find(|p| p["type"] == kind)?;
        name.iter().find_map(|n| p.get(*n))
    }
    /// The collection that has its drafts.
    fn drafts(&self, list: &str) -> Option<String> {
        self.options(list, "DRAFT_ITEMS", ["draftItemsPluginOptions", "draftItemsOptions"]).map(|o| s(&o["draftsCollectionId"])).filter(|d| !d.is_empty() && d != list)
    }
    fn may(&self, list: &str, what: &str) -> bool {
        self.all.get(list).and_then(|c| c["capabilities"]["dataOperations"].as_array()).is_none_or(|a| a.iter().any(|o| o == what))
    }
    /// The page of an item, when the site has one for each.
    fn path(&self, list: &str, data: &Json) -> Option<String> {
        let all = self.all.get(list)?["fields"].as_array()?;
        all.iter().filter(|f| f["type"] == "PAGE_LINK").find_map(|f| data[f["key"].as_str()?].as_str()).filter(|p| p.starts_with('/')).map(Into::into)
    }
}
fn reference(f: &Json) -> String {
    let m = &f["typeMetadata"];
    [&m["reference"], &m["multiReference"]].iter().find_map(|m| m["referencedCollectionId"].as_str()).unwrap_or_default().into()
}
/// Items are named with their collection, as nothing else says which it is of.
fn named(list: &str, id: &str) -> String {
    format!("{list}/{}", encoded(id))
}
fn own(name: &str) -> String {
    let id = name.split_once('/').map_or(name, |n| n.1);
    let (mut out, mut all) = (vec![], id.bytes());
    while let Some(b) = all.next() {
        let two = (b == b'%').then(|| all.clone().take(2).filter_map(|b| (b as char).to_digit(16)).collect::<Vec<_>>());
        match two.as_deref() {
            Some([a, b]) => {
                out.push((a * 16 + b) as u8);
                all.nth(1);
            }
            _ => out.push(b),
        }
    }
    String::from_utf8_lossy(&out).into()
}
fn is_picture(v: &Json) -> bool {
    v["type"].as_str().is_none_or(|t| t.eq_ignore_ascii_case("image")) && picture(v).is_some_and(|p| p.address.starts_with("https://"))
}

impl Wix {
    pub(super) fn collections(&mut self) -> Result<Vec<List>, Trouble> {
        let mut all = vec![];
        loop {
            let some = self.door.get(&format!("/wix-data/v2/collections?paging.limit={AT_ONCE}&paging.offset={}", all.len()))?.body["collections"].take();
            let some = some.as_array().cloned().unwrap_or_default();
            let last = some.len() < AT_ONCE;
            all.extend(some);
            if last {
                break;
            }
        }
        // Those of an app are read here, and written by that app alone.
        self.data.all = all.into_iter().filter(|c| c["collectionType"].as_str().is_none_or(|t| t == "NATIVE")).map(|c| (s(&c["id"]), c)).collect();
        let drafts: Vec<String> = self.data.all.keys().filter_map(|c| self.data.drafts(c)).collect();
        let mut lists = vec![];
        for (id, c) in self.data.all.iter().filter(|(id, _)| !drafts.contains(id) && !id.contains('/')) {
            if self.data.options(id, "DRAFT_ITEMS", ["draftItemsPluginOptions", "draftItemsOptions"]).is_some_and(|o| o["publishedCollectionId"].is_string() && self.data.drafts(id).is_none()) {
                continue;
            }
            let count = match self.look(id, json!({}), 1, 0) {
                Ok(v) => v.1,
                // One this key does not open.
                Err(Trouble::Refused(c, _)) if matches!(c.as_str(), "rights" | "gone") => continue,
                Err(e) => return Err(e),
            };
            let name = c["displayName"].as_str().filter(|n| !n.is_empty()).map_or_else(|| super::super::spoken(id), Into::into);
            let single = self.data.options(id, "SINGLE_ITEM", ["singleItemOptions", "singleItemPluginOptions"]).is_some();
            lists.push(List { id: id.clone(), name, count, grows: self.data.may(id, "INSERT") && self.data.title(id).is_some() && !(single && count > 0) })
        }
        Ok(lists)
    }
    /// Items that answer to `filter`, the last changed first, and how many there are.
    fn look(&self, list: &str, filter: Json, limit: usize, offset: usize) -> Result<(Vec<Json>, usize), Trouble> {
        let many: Vec<Json> = self.data.fields(list).iter().filter(|f| f["type"] == "MULTI_REFERENCE").map(|f| json!({ "field": f["key"], "limit": AT_ONCE })).collect();
        let mut q = json!({ "dataCollectionId": list, "returnTotalCount": true, "consistentRead": true, "query": { "filter": filter, "sort": [{ "fieldName": "_updatedDate", "order": "DESC" }], "paging": { "limit": limit, "offset": offset } } });
        if !many.is_empty() && limit > 1 {
            q["includeReferences"] = json!(many)
        }
        if self.data.options(list, "PUBLISH", ["publishPluginOptions", "publishOptions"]).is_some() {
            q["publishPluginOptions"] = json!({ "includeDraftItems": true })
        }
        let mut v = self.door.look("/wix-data/v2/items/query", &q)?;
        let all = v["dataItems"].as_array_mut().map(std::mem::take).unwrap_or_default();
        let total = v["pagingMetadata"]["total"].as_u64().unwrap_or(0) as usize;
        let data = |mut v: Json| {
            let id = v["id"].take();
            let mut d = v["data"].take();
            if d["_id"].is_null() {
                d["_id"] = id
            }
            d
        };
        let many = total.max(offset + all.len());
        Ok((all.into_iter().map(data).collect(), many))
    }
    fn called_by(&self, list: &str, d: &Json) -> String {
        self.data.title(list).map(|t| s(&d[t])).unwrap_or_default()
    }
    pub(super) fn items(&mut self, list: &str, search: &str, page: usize) -> Result<(Vec<Brief>, usize), Trouble> {
        let filter = match self.data.title(list) {
            Some(t) if !search.is_empty() => json!({ (t): { "$contains": search } }),
            _ => json!({}),
        };
        let brief = |d: &Json, online: bool| Brief { id: named(list, &s(&d["_id"])), title: self.called_by(list, d), draft: !online, address: self.data.path(list, d).unwrap_or_default(), ..Brief::default() };
        let (all, many) = self.look(list, filter.clone(), PER_PAGE, (page - 1) * PER_PAGE)?;
        let mut out: Vec<Brief> = vec![];
        // Those that are not on the site yet come first. A draft of one that is there is no other item.
        if let Some(drafts) = self.data.drafts(list).filter(|_| page == 1) {
            let mut from = 0;
            loop {
                let (some, of) = self.look(&drafts, filter.clone(), AT_ONCE, from)?;
                if some.is_empty() {
                    break;
                }
                from += some.len();
                let ids: Vec<&Json> = some.iter().map(|d| &d["_id"]).collect();
                let (there, _) = self.look(list, json!({ "_id": { "$in": ids } }), AT_ONCE, 0)?;
                out.extend(some.iter().filter(|d| !there.iter().any(|t| t["_id"] == d["_id"])).map(|d| brief(d, false)));
                if from >= of {
                    break;
                }
            }
        }
        out.extend(all.iter().map(|d| brief(d, shown(d))));
        Ok((out, many))
    }
    /// What can change of an item: its references with their collection, its pictures all said the same way.
    fn content(&self, list: &str, d: &Json) -> Json {
        let one = |to: &str, v: &Json| v.as_str().or(v["_id"].as_str()).map(|i| json!(named(to, i)));
        let mut out = Map::new();
        for f in self.data.fields(list) {
            let (key, to) = (s(&f["key"]), reference(f));
            let raw = &d[&key];
            let v = match f["type"].as_str().unwrap_or_default() {
                "REFERENCE" => one(&to, raw).unwrap_or(Json::Null),
                "MULTI_REFERENCE" => match raw["items"].as_array().or(raw.as_array()) {
                    // More than one asks for at once: some would be lost.
                    Some(all) if all.len() < AT_ONCE => json!(all.iter().filter_map(|v| one(&to, v)).collect::<Vec<_>>()),
                    Some(_) => json!({ "many": true }),
                    None => json!([]),
                },
                "IMAGE" | "MEDIA_IMAGE" => known(raw),
                "MEDIA_GALLERY" if raw.as_array().into_iter().flatten().all(is_picture) => json!(raw.as_array().into_iter().flatten().map(known).collect::<Vec<_>>()),
                _ => raw.clone(),
            };
            if !v.is_null() {
                out.insert(key, v);
            }
        }
        Json::Object(out)
    }
    /// The same as Wix writes it.
    fn stored(&self, list: &str, key: &str, v: &Json) -> Json {
        let Some(f) = self.data.fields(list).into_iter().find(|f| f["key"] == key).filter(|_| !v.is_null()) else { return v.clone() };
        match f["type"].as_str().unwrap_or_default() {
            "REFERENCE" => json!(own(&s(v))),
            "MULTI_REFERENCE" => v.as_array().into_iter().flatten().map(|v| own(&s(v))).collect(),
            "IMAGE" => written(v, Shape::Line),
            "MEDIA_IMAGE" => written(v, Shape::Whole),
            "MEDIA_GALLERY" => v.as_array().into_iter().flatten().map(|v| if v.get("url").is_some() { written(v, Shape::Slide) } else { v.clone() }).collect(),
            _ => v.clone(),
        }
    }
    pub(super) fn read_items(&mut self, list: &str, ids: &[&str]) -> Result<Vec<Doc>, Trouble> {
        if !self.data.all.contains_key(list) {
            return Ok(vec![]);
        }
        let mut out = vec![];
        for some in ids.chunks(AT_ONCE) {
            let of: Vec<String> = some.iter().map(|i| own(i)).collect();
            let filter = json!({ "_id": { "$in": of } });
            let (live, _) = self.look(list, filter.clone(), AT_ONCE, 0)?;
            let drafts = match self.data.drafts(list) {
                Some(d) => self.look(&d, filter, AT_ONCE, 0)?.0,
                None => vec![],
            };
            for i in &of {
                let by = |all: &[Json]| all.iter().find(|d| d["_id"] == i.as_str()).cloned();
                let (live, draft) = (by(&live), by(&drafts));
                let online = live.as_ref().is_some_and(shown);
                let (d, draft) = match (live, draft) {
                    (Some(l), d) => (l, d),
                    (None, Some(d)) => (d, None),
                    _ => continue,
                };
                let stamp = |d: &Json| s(d["_updatedDate"].get("$date").unwrap_or(&d["_updatedDate"]));
                let content = self.content(list, &d);
                let draft_of = draft.as_ref().map(|d| self.content(list, d));
                out.push(Doc {
                    id: named(list, i),
                    list: list.into(),
                    title: self.called_by(list, &d),
                    path: self.data.path(list, &d),
                    version: format!("{}/{}", stamp(&d), draft.as_ref().map(stamp).unwrap_or_default()),
                    online,
                    // A draft that says what is shown holds nothing of anyone: a sending that was cut leaves one.
                    beside: draft_of.as_ref().is_some_and(|d| *d != content),
                    // Without drafts, an item that is there is on the site.
                    always: self.data.drafts(list).is_none(),
                    content,
                    draft: draft_of,
                    ..Doc::default()
                })
            }
        }
        Ok(out)
    }
    pub(super) fn item_layout(&self, content: &Json, list: &str) -> Layout {
        let mut out = Layout::default();
        let title = self.data.title(list);
        let locked = !self.data.may(list, "UPDATE");
        for f in self.data.fields(list) {
            let key = s(&f["key"]);
            let raw = &content[&key];
            let kind = match f["type"].as_str().unwrap_or_default() {
                "TEXT" => Kind::Text,
                "RICH_TEXT" => Kind::Rich(Dialect::Html, Json::Null),
                "RICH_CONTENT" => Kind::Rich(Dialect::Wix, Json::Null),
                "NUMBER" => Kind::Number { words: false, whole: false },
                "BOOLEAN" => Kind::Yes,
                "DATE" => Kind::Day,
                "DATETIME" => Kind::Moment,
                "URL" => Kind::Link,
                "IMAGE" | "MEDIA_IMAGE" => Kind::Picture,
                "MEDIA_GALLERY" if raw.as_array().into_iter().flatten().all(|v| v.get("url").is_some()) => Kind::Pictures,
                "ARRAY_STRING" => Kind::Several,
                "REFERENCE" => Kind::Items { one: true },
                "MULTI_REFERENCE" if raw["many"] != true => Kind::Items { one: false },
                _ => Kind::Other,
            };
            // People write anything in a field that is only meant for something: a day that is none stays as it is.
            let kind = match kind {
                Kind::Day if raw.as_str().is_some_and(|d| d.len() < 10) => Kind::Other,
                Kind::Text | Kind::Link | Kind::Rich(Dialect::Html, _) if !raw.is_null() && !raw.is_string() => Kind::Other,
                k => k,
            };
            let name = f["displayName"].as_str().filter(|n| !n.is_empty()).map_or_else(|| super::super::spoken(&key), Into::into);
            let mut one = Slot::new(&key, &name, kind);
            one.title = title.as_deref() == Some(key.as_str());
            one.field.needed = f["required"] == true || one.title;
            one.field.fixed |= locked || ["readOnly", "immutable", "encrypted"].iter().any(|n| f[*n] == true);
            match &mut one.field.value {
                Value::Text(_) => one.field.most = f["stringLengthRange"]["maxLength"].as_u64().map(|m| m as usize),
                Value::Number(_) => (one.field.least, one.field.greatest) = (f["numberRange"]["min"].as_f64(), f["numberRange"]["max"].as_f64()),
                // It has no list of what can be chosen: what it holds can go.
                Value::Several(_, all) => *all = itself(raw),
                Value::Items(_) => one.field.from = vec![reference(f)],
                _ => {}
            }
            out.slots.push(one)
        }
        out
    }
    pub(super) fn titles(&mut self, ids: &[String]) -> Result<BTreeMap<String, About>, Trouble> {
        let mut by: BTreeMap<&str, Vec<String>> = BTreeMap::new();
        for id in ids {
            if let Some((list, _)) = id.split_once('/') {
                by.entry(list).or_default().push(own(id))
            }
        }
        let mut out = BTreeMap::new();
        for (list, its) in by.into_iter().filter(|b| self.data.all.contains_key(b.0)) {
            for some in its.chunks(AT_ONCE) {
                for d in self.look(list, json!({ "_id": { "$in": some } }), AT_ONCE, 0)?.0 {
                    out.insert(named(list, &s(&d["_id"])), About { title: self.called_by(list, &d), ..About::default() });
                }
            }
        }
        Ok(out)
    }

    /// Only what changed is written: what others wrote elsewhere in the item stays.
    fn patch(&self, list: &str, at: &str, id: &str, old: &Json, new: &Json) -> Result<(), Trouble> {
        let all: Vec<Json> = changed(old, new).iter().map(|(n, v)| match self.stored(list, n, v) {
            Json::Null => json!({ "fieldPath": n, "action": "REMOVE_FIELD" }),
            v => json!({ "fieldPath": n, "action": "SET_FIELD", "setFieldOptions": { "value": v } }),
        }).collect();
        if all.is_empty() {
            return Ok(());
        }
        let mut body = json!({ "dataCollectionId": at, "patch": { "dataItemId": id, "fieldModifications": all } });
        if self.data.options(list, "PUBLISH", ["publishPluginOptions", "publishOptions"]).is_some() {
            body["publishPluginOptions"] = json!({ "includeDraftItems": true })
        }
        self.put(Verb::PATCH, &format!("/wix-data/v2/items/{}", encoded(id)), &body).map(drop)
    }
    pub(super) fn write_item(&mut self, was: &Doc, content: &Json, draft: Option<&Json>, online: bool) -> Result<(), Trouble> {
        let id = own(&was.id);
        let Some(drafts) = self.data.drafts(&was.list) else { return self.patch(&was.list, &was.list, &id, &was.content, content) };
        let turn = |how: &str, more: Json| {
            let mut body = json!({ "dataCollectionId": was.list, "dataItemId": id });
            for (n, v) in more.as_object().into_iter().flatten() {
                body[n] = v.clone()
            }
            self.put(Verb::POST, &format!("/wix-data/v2/items/{how}"), &body).map(drop)
        };
        match (was.online, &was.draft) {
            // Its draft has what waits there, and ours with it.
            (true, Some(old)) => self.patch(&was.list, &drafts, &id, old, draft.unwrap_or(old))?,
            (true, None) if online => {
                turn("create-draft", json!({}))?;
                self.patch(&was.list, &drafts, &id, &was.content, content)?
            }
            (true, None) => {
                turn("unpublish", json!({ "copyToDraft": true }))?;
                return self.patch(&was.list, &drafts, &id, &was.content, content);
            }
            (false, _) => self.patch(&was.list, &drafts, &id, &was.content, content)?,
        }
        match (was.online, online) {
            (_, true) => turn("publish-draft", json!({})),
            // What waits in its draft would go with a copy of what is shown.
            (true, false) => turn("unpublish", json!({ "copyToDraft": false })),
            _ => Ok(()),
        }
    }
    pub(super) fn blank_item(&mut self, list: &str, title: &str) -> Option<Doc> {
        if [BLOG, PRODUCTS].contains(&list) || self.data.drafts(list).is_some() {
            return None;
        }
        let id = named(list, &super::super::uuid());
        Some(Doc { id, list: list.into(), title: title.into(), content: json!({ (self.data.title(list)?): title }), ..Doc::default() })
    }
    pub(super) fn add_item(&mut self, new: &Doc, content: &Json) -> Result<String, Trouble> {
        match self.insert(&new.list, &new.list, &own(&new.id), content) {
            // Its number is ours: it can only be there from a sending that was cut.
            Err(Trouble::Refused(c, w)) if c == "version" => match self.read_items(&new.list, &[new.id.split_once('/').unwrap_or_default().1])?.pop() {
                Some(d) => self.patch(&new.list, &new.list, &own(&new.id), &d.content, content)?,
                None => return Err(Trouble::Refused(c, w)),
            },
            r => r?,
        }
        Ok(new.id.clone())
    }
    fn insert(&self, list: &str, at: &str, id: &str, content: &Json) -> Result<(), Trouble> {
        // The items a field names are only taken once the item is there.
        let many = |n: &str| self.data.fields(list).iter().any(|f| f["key"] == n && f["type"] == "MULTI_REFERENCE");
        let (later, now): (Map<_, _>, Map<_, _>) = content.as_object().cloned().unwrap_or_default().into_iter().partition(|(n, _)| many(n));
        let mut data: Map<String, Json> = now.iter().map(|(n, v)| (n.clone(), self.stored(list, n, v))).filter(|v| !v.1.is_null()).collect();
        data.insert("_id".into(), json!(id));
        self.put(Verb::POST, "/wix-data/v2/items", &json!({ "dataCollectionId": at, "dataItem": { "id": id, "data": data } }))?;
        self.patch(list, at, id, &json!({}), &Json::Object(later))
    }
    pub(super) fn make_item(&mut self, list: &str, title: &str) -> Result<String, Trouble> {
        let (Some(t), Some(drafts)) = (self.data.title(list), self.data.drafts(list)) else { return no("type") };
        let id = super::super::uuid();
        self.insert(list, &drafts, &id, &json!({ (t): title }))?;
        Ok(named(list, &id))
    }
    pub(super) fn erase_item(&mut self, doc: &Doc) -> Result<(), Trouble> {
        let at = self.data.drafts(&doc.list).unwrap_or(doc.list.clone());
        self.door.ask(Verb::DELETE, &format!("/wix-data/v2/items/{}?dataCollectionId={}", encoded(&own(&doc.id)), encoded(&at)), &[], None).map(drop)
    }
}
/// Items of the older kind of collection with drafts say it themselves; all the others are on the site.
fn shown(d: &Json) -> bool {
    d["_publishStatus"] != "DRAFT"
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_item_is_named_with_its_collection() {
        for id in ["1f0c", "a b:c/d", "é%"] {
            let n = named("Team", id);
            assert!(!n.contains(':') && n.starts_with("Team/") && n.matches('/').count() == 1);
            assert_eq!(own(&n), id)
        }
        assert_eq!(own("Team/50%"), "50%");
    }
}
