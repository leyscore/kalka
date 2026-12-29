// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The posts of the blog of a site. Each has a draft that is always there, and what visitors see when it is published.
//! Wix keeps the last one that writes: what is there is read just before, and only what changed is sent.
use super::*;

const FIELDS: [(&str, &str); 7] = [("title", "title"), ("excerpt", "excerpt"), ("richContent", "text"), ("featured", "featured"), ("commentingEnabled", "comments"), ("categoryIds", "categories"), ("tagIds", "tags")];

impl Wix {
    pub(super) fn blog(&mut self) -> Result<List, Trouble> {
        let count = |path: &str, name: &str| -> Result<usize, Trouble> {
            let v = self.door.look(path, &json!({ "query": { "paging": { "limit": 1, "offset": 0 } } }))?;
            Ok((v["metaData"]["total"].as_u64().or(v["pagingMetadata"]["total"].as_u64()).unwrap_or(0) as usize).max(v[name].as_array().map_or(0, Vec::len)))
        };
        let count = count("/blog/v3/posts/query", "posts")? + count("/blog/v3/draft-posts/query", "draftPosts")?;
        (self.categories, self.tags) = (self.labels("/blog/v3/categories", "categories")?, self.labels("/blog/v3/tags", "tags")?);
        Ok(List { id: BLOG.into(), name: "Blog posts".into(), count, grows: true })
    }
    fn labels(&self, path: &str, name: &str) -> Result<Vec<(String, String)>, Trouble> {
        let mut out: Vec<(String, String)> = vec![];
        loop {
            // Tags are only given by a question.
            let paging = json!({ "limit": AT_ONCE, "offset": out.len() });
            let v = if name == "tags" { self.door.look(&format!("{path}/query"), &json!({ "query": { "paging": paging } }))? } else { self.door.get(&format!("{path}?paging.limit={AT_ONCE}&paging.offset={}", out.len()))?.body };
            let some = v[name].as_array().map_or(&[][..], Vec::as_slice);
            out.extend(some.iter().map(|c| (s(&c["id"]), s(&c["label"]))));
            if some.len() < AT_ONCE {
                return Ok(out);
            }
        }
    }
    pub(super) fn posts(&mut self, search: &str, page: usize) -> Result<(Vec<Brief>, usize), Trouble> {
        let ask = |path: &str, name: &str, sort: &str, limit: usize, offset: usize| -> Result<(Vec<Json>, usize), Trouble> {
            let filter = if search.is_empty() { json!({}) } else { json!({ "title": { "$contains": search } }) };
            let mut v = self.door.look(path, &json!({ "query": { "filter": filter, "sort": [{ "fieldName": sort, "order": "DESC" }], "paging": { "limit": limit, "offset": offset } }, "fieldsets": ["URL"] }))?;
            let all = v[name].as_array_mut().map(std::mem::take).unwrap_or_default();
            let many = v["metaData"]["total"].as_u64().or(v["pagingMetadata"]["total"].as_u64()).unwrap_or(0) as usize;
            let many = many.max(offset + all.len());
            Ok((all, many))
        };
        let brief = |v: &Json, online: bool| Brief { id: format!("{BLOG}/{}", s(&v["id"])), title: s(&v["title"]), draft: !online, address: if online { address(&v["url"]).unwrap_or_default() } else { String::new() }, language: String::new(), ..Brief::default() };
        let mut out: Vec<Brief> = vec![];
        while page == 1 {
            let (some, many) = ask("/blog/v3/draft-posts/query", "draftPosts", "editedDate", AT_ONCE, out.len())?;
            out.extend(some.iter().map(|v| brief(v, false)));
            if some.is_empty() || out.len() >= many {
                break;
            }
        }
        let (all, many) = ask("/blog/v3/posts/query", "posts", "lastPublishedDate", PER_PAGE, (page - 1) * PER_PAGE)?;
        // One that was published and is being worked on can be in both.
        out.retain(|d| !all.iter().any(|v| d.id.ends_with(&s(&v["id"]))));
        out.extend(all.iter().map(|v| brief(v, true)));
        Ok((out, many))
    }
    pub(super) fn post(&mut self, id: &str) -> Result<Option<Doc>, Trouble> {
        let one = |path: String, name: &str| match self.door.get(&path) {
            Ok(mut v) => Ok(Some(v.body[name].take()).filter(|v| v["id"].is_string())),
            Err(Trouble::Refused(c, _)) if c == "gone" => Ok(None),
            Err(e) => Err(e),
        };
        let Some(draft) = one(format!("/blog/v3/draft-posts/{}?fieldsets=RICH_CONTENT", encoded(id)), "draftPost")? else { return Ok(None) };
        let live = if draft["status"] == "PUBLISHED" { one(format!("/blog/v3/posts/{}?fieldsets=RICH_CONTENT&fieldsets=SEO&fieldsets=URL", encoded(id)), "post")? } else { None };
        let content = |v: &Json, slug: &str| {
            let mut out = Map::new();
            for (theirs, ours) in FIELDS {
                out.insert(ours.into(), v[theirs].clone());
            }
            let (title, about) = told(&v["seoData"]);
            let m = &v["media"];
            // A film, or a picture Wix chose by itself, is not one somebody put there.
            let mut cover = if m["displayed"] == false || m["custom"] == false { Json::Null } else { known(&m["wixMedia"]["image"]) };
            if !cover.is_null() && m["altText"].is_string() {
                cover["altText"] = m["altText"].clone()
            }
            let film = m["embedMedia"].is_object() || m["wixMedia"]["video"].is_object() || m["wixMedia"]["videoV2"].is_object();
            out.insert(if film { "film" } else { "cover" }.into(), if film { m.clone() } else { cover });
            out.insert("slug".into(), v[slug].clone());
            out.insert("seo_title".into(), json!(title));
            out.insert("seo_about".into(), json!(about));
            out.retain(|_, v| !v.is_null());
            Json::Object(out)
        };
        let theirs = content(&draft, "seoSlug");
        let id = format!("{BLOG}/{id}");
        let more = json!({ "member": draft["memberId"], "seo": draft["seoData"] });
        let doc = |v: &Json| Doc { id, list: BLOG.into(), title: s(&v["title"]), more, ..Doc::default() };
        Ok(Some(match &live {
            Some(l) => {
                let mut content = content(l, "slug");
                // Each of the two says its slug, or not, its own way.
                if theirs["slug"].is_null() {
                    content.as_object_mut().map(|c| c.remove("slug"));
                }
                // Wix says there is something new for a while after it is published: the contents say if it is so.
                let beside = draft["hasUnpublishedChanges"] == true && super::super::state(&bare(&content)) != super::super::state(&bare(&theirs));
                Doc { path: address(&l["url"]), version: format!("{}/{}", s(&l["lastPublishedDate"]), s(&draft["editedDate"])), online: true, beside, content, draft: beside.then_some(theirs), ..doc(l) }
            }
            None => Doc { version: s(&draft["editedDate"]), content: theirs, ..doc(&draft) },
        }))
    }
    pub(super) fn post_layout(&self) -> Layout {
        let mut out = Layout::default();
        let title = slot(&mut out, "title", "Title", Kind::Text);
        (title.title, title.field.needed, title.field.most) = (true, true, Some(200));
        slot(&mut out, "slug", "Slug", Kind::Slug).inner = true;
        slot(&mut out, "text", "Text", Kind::Rich(Dialect::Wix, Json::Null));
        slot(&mut out, "excerpt", "Excerpt", Kind::Text).field.most = Some(500);
        slot(&mut out, "cover", "Cover image", Kind::Picture);
        for (id, name, all) in [("categories", "Categories", &self.categories), ("tags", "Tags", &self.tags)] {
            slot(&mut out, id, name, Kind::Several).field.value = Value::Several(vec![], all.clone());
        }
        slot(&mut out, "featured", "Featured", Kind::Yes);
        slot(&mut out, "comments", "Comments", Kind::Yes);
        for_search(&mut out);
        out
    }
    pub(super) fn write_post(&mut self, was: &Doc, content: &Json, online: bool) -> Result<(), Trouble> {
        let id = was.id.split('/').nth(1).unwrap_or_default();
        let mut post = json!({ "id": id, "memberId": was.more["member"] });
        let all = changed(was.draft.as_ref().unwrap_or(&was.content), content);
        for (n, v) in &all {
            match n.as_str() {
                "cover" if v.is_null() => post["media"] = json!({ "displayed": false, "custom": true }),
                "cover" => post["media"] = json!({ "wixMedia": { "image": { "id": v["id"] } }, "displayed": true, "custom": true, "altText": v["altText"] }),
                "slug" => post["seoSlug"] = v.clone(),
                "seo_title" | "seo_about" => post["seoData"] = telling(&was.more["seo"], &s(&content["seo_title"]), &s(&content["seo_about"])),
                n => {
                    if let Some((theirs, _)) = FIELDS.iter().find(|f| f.1 == n) {
                        post[*theirs] = if v.is_null() && *theirs == "excerpt" { json!("") } else { v.clone() }
                    }
                }
            }
        }
        let action = match (was.online, online) {
            (_, true) => "UPDATE_PUBLISH",
            (true, false) => "UPDATE_REVERT_TO_DRAFT",
            _ if all.is_empty() => return Ok(()),
            _ => "UPDATE",
        };
        self.put(Verb::PATCH, &format!("/blog/v3/draft-posts/{}", encoded(id)), &json!({ "draftPost": post, "action": action })).map(drop)
    }
    pub(super) fn make_post(&mut self, title: &str) -> Result<String, Trouble> {
        // Each post is someone's: that of the last one, or the first member of the site. Nobody is made up for it.
        let last = |path: &str, name: &str| Ok::<_, Trouble>(self.door.look(path, &json!({ "query": { "paging": { "limit": 1, "offset": 0 } } }))?[name][0]["memberId"].as_str().map(String::from));
        let member = match last("/blog/v3/posts/query", "posts")?.or(last("/blog/v3/draft-posts/query", "draftPosts")?) {
            Some(m) => m,
            None => s(&self.door.get("/members/v1/members?fieldsets=PUBLIC&paging.limit=1")?.body["members"][0]["id"]),
        };
        if member.is_empty() {
            return Err(Trouble::Refused("value".into(), "This site has no member yet, and Wix wants each post to have an author.".into()));
        }
        let v = self.put(Verb::POST, "/blog/v3/draft-posts", &json!({ "draftPost": { "title": title, "memberId": member } }))?;
        let id = s(&v["draftPost"]["id"]);
        if id.is_empty() { no("gone") } else { Ok(format!("{BLOG}/{id}")) }
    }
}
/// Without what says how it is stored and not what it says: numbers of paragraphs, dates.
fn bare(v: &Json) -> Json {
    match v {
        Json::Object(o) => o.iter().filter(|(n, v)| !matches!(n.as_str(), "metadata" | "id" | "slug" | "as") && !v.is_null()).map(|(n, v)| (n.clone(), bare(v))).collect(),
        Json::Array(a) => a.iter().map(bare).collect(),
        v => v.clone(),
    }
}
