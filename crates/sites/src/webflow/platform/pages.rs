// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The pages of a site at Webflow, with their elements, their classes and the variables of the site.
//!
//! A page is called `page/number`, a component `component/number`, and what the whole site shares [`SITE`]. Webflow
//! publishes a site whole, with all that anyone changed since: ours is only written there when it is asked to go
//! online, and when nothing of someone else waits there, which would go with it.
use super::super::bring::{self, Hand, Step, marked, real};
use super::super::door::{builds, touch, touch_all};
use super::super::draw::{Draw, Entry};
use super::super::edit::{self, COMING, Done, Editor, SITE, all_pieces};
use super::super::page::{El, Key, NEW, Now, PSEUDOS, WIDTHS, classes, inline, same, shown_link, var};
use super::*;
use crate::tree::Tree;
use jiff::Timestamp;

/// The most contents of a list that are read to find those a page shows.
const SOUGHT: usize = 1000;
/// The heaviest page or sheet.
const WEIGHT: usize = 16 << 20;
/// Webflow writes the state of a site a little after it is published.
const LATE: i64 = 1000;

#[derive(Clone, Debug, Default)]
struct Info {
    id: String,
    title: String,
    /// `/about`.
    path: String,
    /// The list whose contents it shows, one at a time.
    list: Option<String>,
    draft: bool,
    archived: bool,
    updated: String,
}
#[derive(Default)]
pub(super) struct Pages {
    all: Vec<Info>,
    /// The components: their name, and how many times they are shown.
    parts: BTreeMap<String, (String, usize)>,
    /// As Webflow has it, and with what waits.
    live: Now,
    now: Now,
    /// The sheets of the pages, by their address, which changes when they do.
    sheets: BTreeMap<String, String>,
}
/// Whether an item is of a page, and not a content.
pub(super) fn is_page(item: &str) -> bool {
    item == SITE || item.starts_with("page/") || item.starts_with("component/")
}
/// What an answer lists, under this name or by itself.
fn all(v: &Json, name: &str) -> Vec<Json> {
    v.as_array().cloned().unwrap_or_else(|| listed(v, name))
}
fn instant(t: &str) -> i64 {
    t.parse::<Timestamp>().map(|t| t.as_millisecond()).unwrap_or(0)
}
fn steps(k: &Kept, back: bool) -> Vec<Step> {
    let one = |(n, p): (&String, &Pair)| {
        let key = Key::read(n)?;
        Some(if back { (key, p.new.clone(), p.was.clone()) } else { (key, p.was.clone(), p.new.clone()) })
    };
    let mut all: Vec<Step> = k.fields.iter().filter_map(one).collect();
    all.sort_by(|a, b| a.0.cmp(&b.0));
    all
}
/// The elements of which the tree does not say enough.
fn unsaid(tree: &El) -> Vec<String> {
    let mut out = vec![];
    tree.each(&mut vec![], &mut |e, up| {
        let words = matches!(e.kind.as_str(), "Heading" | "Paragraph" | "Block" | "RichText" | "Link" | "LinkBlock" | "Button" | "Blockquote") && e.below.is_empty();
        let link = matches!(e.kind.as_str(), "Link" | "LinkBlock" | "Button") && e.link.is_null();
        let picture = e.kind == "Image" && e.asset.is_empty();
        if !inline(&e.kind) && (e.kind == "DynamoWrapper" || words || link || picture || up.iter().any(|u| u.kind == "DynamoItem")) {
            out.push(e.id.clone())
        }
    });
    out
}
/// The links among the words of these elements, and themselves.
fn with_links(tree: &El, ids: &BTreeSet<String>) -> Vec<String> {
    let inner = |e: &El| if e.is_words() { e.all().iter().filter(|b| b.kind == "Link").map(|b| b.id.clone()).collect() } else { vec![] };
    ids.iter().flat_map(|i| std::iter::once(i.clone()).chain(tree.find(i).map(inner).unwrap_or_default())).collect()
}
fn elements<'k>(keys: impl Iterator<Item = &'k Key>) -> BTreeSet<String> {
    keys.filter_map(|k| k.element()).filter(|i| !i.starts_with(NEW)).map(Into::into).collect()
}
/// What was seen is still so. How a link opens is not seen before it is asked.
fn unmoved(k: &Key, a: &Option<Json>, b: &Option<Json>) -> bool {
    match (k, a, b) {
        (Key::New(_), ..) => true,
        (Key::Link(_), Some(a), Some(b)) => shown_link(a) == shown_link(b),
        (Key::Picture(_), Some(a), Some(b)) => a[0] == b[0],
        (_, Some(a), Some(b)) => same(k, a, b),
        (_, a, b) => a == b,
    }
}
/// What a page writes for a field, and whether it can write it in another way.
fn written(kind: &Kind, raw: &Json) -> (String, bool) {
    let text = |t: &str| {
        let mut out = String::new();
        kalka_doc::escape_text(&mut out, t);
        out
    };
    match (kind, value(kind, raw, &Abouts::new()).0) {
        (_, Value::Rich(t)) => (t, false),
        (Kind::Choice(_), v) | (_, v @ Value::Text(_)) => (text(&shown(&v)), false),
        (_, Value::Picture(p)) => (p.map(|p| p.address).unwrap_or_default(), false),
        (_, v @ (Value::Number(_) | Value::Date(_) | Value::Moment(_))) => (text(&shown(&v)), true),
        _ => (String::new(), true),
    }
}

impl Webflow {
    /// Whether the account and the version of the server let one read pages, then write them.
    pub(super) fn draws(&self) -> bool {
        ["list_pages", "get_all_elements", "get_settings", "get_styles", "get_variables"].iter().all(|a| takes(&self.mcp, a, None))
    }
    fn writes(&self) -> bool {
        ["set_text", "set_style", "set_settings", "create_style", "update_style", "publish_site"].iter().all(|a| takes(&self.mcp, a, None)) && builds(&self.mcp)
    }
    pub(super) fn restyles(&self) -> bool {
        self.draws() && self.writes() && takes(&self.mcp, "update_color_variable", None)
    }
    fn infos(&mut self) -> Result<(), Trouble> {
        let mut out: Vec<Info> = vec![];
        loop {
            let v = act(&mut self.mcp, "list_pages", &[("site_id", json!(self.site)), ("limit", json!(AT_ONCE)), ("offset", json!(out.len()))])?;
            let some = listed(&v, "pages");
            let new: Vec<Info> = some
                .iter()
                .filter(|p| p["isBranch"] != true && !out.iter().any(|o| p["id"] == *o.id))
                .map(|p| Info { id: s(&p["id"]), title: s(&p["title"]), path: text(p, &["publishedPath"]), list: p["collectionId"].as_str().map(Into::into), draft: p["draft"] == true, archived: p["archived"] == true, updated: s(&p["lastUpdated"]) })
                .collect();
            let last = some.len() < AT_ONCE || new.is_empty();
            out.extend(new);
            if last {
                break;
            }
        }
        self.pages.live.pages = out.iter().filter(|p| p.list.is_none()).map(|p| (p.id.clone(), if p.path.is_empty() { "/".into() } else { p.path.clone() })).collect();
        self.pages.all = out;
        Ok(())
    }
    fn home(&self) -> Option<&Info> {
        let all = || self.pages.all.iter().filter(|p| p.list.is_none());
        all().find(|p| p.path == "/").or_else(|| all().find(|p| !p.archived))
    }
    /// The page and the component an item is.
    fn way(&self, item: &str) -> (String, Option<String>) {
        let home = self.home().map(|h| h.id.clone()).unwrap_or_default();
        match item.split_once('/') {
            Some(("page", p)) => (p.to_string(), None),
            Some(("component", c)) => (home, Some(c.to_string())),
            _ => (home, None),
        }
    }
    fn hand(&mut self, item: &str) -> Hand<'_> {
        let (page, component) = self.way(item);
        Hand { mcp: &mut self.mcp, site: self.site.clone(), page, component }
    }
    /// What the tools of a page want to know first.
    fn where_(&self) -> Vec<(&'static str, Json)> {
        vec![("site_id", json!(self.site)), ("page_id", json!(self.home().map(|h| h.id.as_str()).unwrap_or_default()))]
    }
    /// The variables of the site, then its classes, which name them.
    fn styles(&mut self, now: &mut Now) -> Result<(), Trouble> {
        let with = |more: Vec<(&'static str, Json)>, w: &[(&'static str, Json)]| w.iter().cloned().chain(more).collect::<Vec<_>>();
        let w = self.where_();
        let of = touch(&mut self.mcp, "get_variable_collections", &with(vec![("query", json!("all"))], &w))?;
        let of: Vec<String> = all(&of, "collections").iter().map(|c| s(&c["id"])).filter(|c| !c.is_empty()).collect();
        let each: Vec<_> = of.iter().map(|c| with(vec![("variable_collection_id", json!(c))], &w)).collect();
        now.vars.clear();
        for (of, v) in of.iter().zip(touch_all(&mut self.mcp, "get_variables", &each)) {
            now.vars.extend(all(&v?, "variables").iter().map(|v| var(of, v)))
        }
        let widths: Vec<&str> = WIDTHS.iter().map(|w| w.0).filter(|w| *w != "base").collect();
        let more = vec![("query", json!("all")), ("include_properties", json!(true)), ("include_base_pseudos", json!(PSEUDOS)), ("include_breakpoints", json!(widths)), ("include_breakpoints_pseudos", json!(PSEUDOS))];
        let v = touch(&mut self.mcp, "get_styles", &with(more, &w))?;
        now.classes = classes(&all(&v, "styles"), &now.vars);
        Ok(())
    }
    /// The elements of an item, with what is not said of these unless one asks.
    fn tree(&mut self, item: &str, touched: &BTreeSet<String>) -> Result<El, Trouble> {
        let mut h = self.hand(item);
        let mut t = h.tree()?;
        let mut ids: BTreeSet<String> = unsaid(&t).into_iter().collect();
        ids.extend(with_links(&t, touched));
        h.learn(&mut t, &ids.into_iter().collect::<Vec<_>>())?;
        Ok(t)
    }
    /// A page and all the components it shows, one in the other. Those that are not told are given back.
    fn trees(&mut self, page: &str, now: &mut Now) -> Result<Vec<String>, Trouble> {
        let t = self.tree(page, &BTreeSet::new())?;
        let shown = |t: &El| t.all().iter().filter_map(|e| e.shows.as_ref()).map(|c| format!("component/{}", c.0)).collect::<Vec<_>>();
        let mut left = shown(&t);
        now.trees.insert(page.into(), t);
        let mut closed: Vec<String> = vec![];
        while let Some(c) = left.pop() {
            if now.trees.contains_key(&c) || closed.contains(&c) {
                continue;
            }
            match self.tree(&c, &BTreeSet::new()) {
                Ok(t) => {
                    left.extend(shown(&t));
                    now.trees.insert(c, t);
                }
                // One of a library can be told of by its name only.
                Err(Trouble::Refused(..) | Trouble::Said(_)) => closed.push(c),
                Err(e) => return Err(e),
            }
        }
        if now.trees.len() > 1 || !closed.is_empty() {
            let mut w = self.where_();
            w.push(("options", json!({ "includeInstanceCount": true })));
            if let Ok(v) = touch(&mut self.mcp, "get_all_components", &w) {
                self.pages.parts = all(&v, "components").iter().map(|c| (s(&c["id"]), (s(&c["name"]), c["instanceCount"].as_u64().unwrap_or(1) as usize))).collect()
            }
        }
        // What comes from a library is changed where it is made.
        closed.extend(now.trees.keys().filter(|t| t.starts_with("component/library:")).cloned());
        Ok(closed)
    }
    /// The addresses of the pictures these show.
    fn pictures(&mut self, now: &mut Now, used: BTreeSet<String>) -> Result<(), Trouble> {
        let used: Vec<String> = used.into_iter().filter(|a| !a.is_empty() && !now.assets.contains_key(a)).collect();
        let each: Vec<_> = used.iter().map(|a| vec![("asset_id", json!(a))]).collect();
        for (id, v) in used.iter().zip(act_all(&mut self.mcp, "get_asset", &each)) {
            match v {
                Ok(v) => {
                    now.assets.insert(id.clone(), text(&v, &["hostedUrl", "assetUrl", "url"]));
                }
                Err(Trouble::Refused(c, _)) if c == "gone" => {}
                Err(e) => return Err(e),
            }
        }
        Ok(())
    }
    /// The fields of the lists that are shown, and those lists.
    fn shown_lists(&mut self, now: &mut Now, page: Option<&str>) -> Result<BTreeSet<String>, Trouble> {
        let wraps: Vec<&El> = now.trees.values().flat_map(|t| t.all()).filter(|e| e.kind == "DynamoWrapper").collect();
        let lists: BTreeSet<String> = wraps.iter().map(|w| s(&w.list["list"])).filter(|l| !l.is_empty()).collect();
        for l in lists.iter().cloned().chain(page.map(Into::into)).collect::<BTreeSet<_>>() {
            let shelf = self.shelf(&l)?;
            now.texts.extend(shelf.fields.iter().filter(|f| f.1.binds).filter_map(|f| shelf.numbers.get(&f.1.id).cloned()));
            now.fields.insert(l, shelf.fields.iter().filter_map(|(_, f)| Some((f.id.clone(), shelf.numbers.get(&f.id)?.clone(), f.name.clone()))).collect());
        }
        Ok(lists)
    }
    fn entry(&self, shelf: &Shelf, id: &str, item: &Json) -> Entry {
        let k = self.book.waiting(id);
        let mut e = Entry { id: id.split_once('/').map_or(id, |i| i.1).into(), path: format!("/{}/{}", shelf.slug, s(&item["fieldData"]["slug"])), ..Entry::default() };
        for (kind, f) in &shelf.fields {
            let raw = &item["fieldData"][&f.id];
            let (live, loose) = written(kind, raw);
            let now = k.and_then(|k| k.fields.get(&f.id)).filter(|p| !super::same(kind, raw, &p.new)).map_or_else(|| live.clone(), |p| written(kind, &p.new).0);
            if loose {
                e.loose.insert(f.id.clone());
            }
            e.live.insert(f.id.clone(), live);
            e.now.insert(f.id.clone(), now);
        }
        e
    }
    /// The contents of a list a page can show.
    fn sought(&mut self, list: &str) -> Result<Vec<Json>, Trouble> {
        let with = |from: usize| vec![("collection_id", json!(list)), ("limit", json!(AT_ONCE)), ("offset", json!(from))];
        let v = act(&mut self.mcp, "list_collection_items", &with(0))?;
        let mut out = listed(&v, "items");
        let all = total(&v).unwrap_or(0).min(SOUGHT);
        let each: Vec<_> = (AT_ONCE..all).step_by(AT_ONCE).map(with).collect();
        for v in act_all(&mut self.mcp, "list_collection_items", &each) {
            out.extend(listed(&v?, "items"))
        }
        Ok(out)
    }
    /// A page as visitors have it. One that cannot be read is drawn from what Webflow tells.
    fn fetched(&mut self, address: &str) -> Result<Option<String>, Trouble> {
        match self.mcp.net().send(Ask::get(address)).and_then(|a| a.good()).and_then(|a| a.bytes(WEIGHT)) {
            Ok(b) => Ok(Some(String::from_utf8_lossy(&b).into_owned())),
            Err(kalka_net::Error::Stopped) => Err(kalka_net::Error::Stopped.into()),
            Err(_) => Ok(None),
        }
    }
    /// The sheets Webflow made for a page.
    fn sheets(&mut self, html: &str) -> Result<String, Trouble> {
        let t = Tree::read(html);
        let site = self.place()?.address;
        let to = |h: String| if h.starts_with("//") { format!("https:{h}") } else if h.starts_with('/') { format!("{site}{h}") } else { h };
        let links = (0..t.all.len()).filter(|n| t.all[*n].tag == "link" && t.attr(*n, "rel").is_some_and(|r| r == "stylesheet")).filter_map(|n| t.attr(n, "href"));
        let all: Vec<String> = links.filter(|h| h.contains(".webflow.") && h.contains(".css")).map(to).collect();
        let mut out = String::new();
        for a in all {
            if !self.pages.sheets.contains_key(&a)
                && let Some(css) = self.fetched(&a)?
            {
                self.pages.sheets.insert(a.clone(), css);
            }
            out.push_str(self.pages.sheets.get(&a).map_or("", String::as_str))
        }
        Ok(out)
    }
    /// With what waits for these pages and for the site. What a publishing that was cut made already is left as it is.
    fn awaiting(&self, live: &Now) -> Now {
        let mut now = live.clone();
        let mut n = 0;
        let mut next = || {
            n += 1;
            format!("{NEW}s{n}")
        };
        for k in self.book.kept.iter().filter(|k| !k.live && is_page(&k.item) && (k.item == SITE || live.trees.contains_key(&k.item))) {
            for (key, _, to) in steps(k, false) {
                let there = |id: &str| live.trees.get(&k.item).and_then(|t| t.find(&real(&k.aside, id)).or_else(|| marked(t, id)));
                match &key {
                    Key::New(id) if there(id).is_some() => {}
                    Key::Inside(_) => {
                        let ids: Vec<String> = to.as_array().into_iter().flatten().map(|i| there(&s(i)).map_or_else(|| s(i), |e| e.id.clone())).collect();
                        now.set(&k.item, &key, &json!(ids), &mut next)
                    }
                    _ => now.set(&k.item, &key, &to, &mut next),
                }
            }
        }
        now
    }
    fn list_of_page(&self, item: &str) -> Option<&str> {
        let id = item.strip_prefix("page/")?;
        self.pages.all.iter().find(|p| p.id == id)?.list.as_deref()
    }
    fn named(&self, item: &str) -> String {
        match item.split_once('/') {
            Some(("page", p)) => self.pages.all.iter().find(|i| i.id == p).map(|i| i.title.clone()).unwrap_or_default(),
            Some(("component", c)) => self.pages.parts.get(c).map(|c| c.0.clone()).unwrap_or_default(),
            _ => "Styles".into(),
        }
    }
    fn part_of(&self, item: &str) -> Part {
        let n = &self.pages;
        let touches = match item.split_once('/') {
            Some(("page", _)) => Some(1),
            Some(("component", c)) => n.parts.get(c).map(|c| c.1.min(n.all.len())),
            _ => None,
        };
        let mut looks: Vec<String> = edit::LOOKS.iter().chain(edit::SHORT).map(|l| l.to_string()).collect();
        looks.sort();
        let version = n.live.trees.get(item).map(El::shape).unwrap_or_default();
        Part { title: self.named(item), version, touches, pieces: all_pieces(&n.now, item, self.list_of_page(item)), looks, ..Part::default() }
    }
    /// The page that shows the contents of a list, one at a time.
    pub(super) fn template(&mut self, list: &str) -> Result<Option<String>, Trouble> {
        self.infos()?;
        Ok(self.pages.all.iter().find(|p| p.list.as_deref() == Some(list) && !p.archived).map(|p| p.id.clone()))
    }
    /// The home page, one by its number, or the one that shows this content.
    pub(super) fn page(&mut self, id: Option<&str>, content: Option<&str>) -> Result<Page, Trouble> {
        self.infos()?;
        let Some(info) = (match id {
            Some(id) => self.pages.all.iter().find(|p| p.id == id).cloned(),
            None => self.home().cloned(),
        }) else {
            return no("gone");
        };
        let site = self.place()?;
        let item = format!("page/{}", info.id);
        // A list shows its contents each on this page: without one, the first.
        let mut contents: BTreeMap<String, (String, Json)> = BTreeMap::new();
        let shown_now = match (&info.list, content) {
            (Some(l), None) => {
                let v = act(&mut self.mcp, "list_collection_items", &[("collection_id", json!(l)), ("limit", json!(1))])?;
                listed(&v, "items").first().map(|i| format!("{l}/{}", s(&i["id"])))
            }
            (_, c) => c.map(Into::into),
        };
        let mut live = Now { pages: self.pages.live.pages.clone(), assets: std::mem::take(&mut self.pages.live.assets), ..Now::default() };
        let mut closed = self.trees(&item, &mut live)?;
        self.styles(&mut live)?;
        let mut lists = BTreeMap::new();
        for l in self.shown_lists(&mut live, info.list.as_deref())? {
            let shelf = self.shelf(&l)?;
            let found = self.sought(&l)?;
            lists.insert(l.clone(), found.iter().map(|i| self.entry(&shelf, &format!("{l}/{}", s(&i["id"])), i)).collect::<Vec<_>>());
            contents.extend(found.into_iter().map(|i| (format!("{l}/{}", s(&i["id"])), (l.clone(), i))))
        }
        let mut entry = None;
        let mut path = info.path.clone();
        if let (Some(l), Some(c)) = (&info.list, &shown_now) {
            let r = self.live(c)?;
            let shelf = self.shelf(l)?;
            let e = self.entry(&shelf, c, &r.item);
            path = if r.live() { e.path.clone() } else { String::new() };
            contents.insert(c.clone(), (l.clone(), r.item));
            entry = Some((l.clone(), e))
        }
        // Drawn from what is online, with what other pages left here.
        let address = if path.is_empty() || info.draft { String::new() } else { format!("{}{}", site.address, if path == "/" { "" } else { &path }) };
        let html = if site.published && !address.is_empty() { self.fetched(&address)? } else { None };
        let mut css = match &html {
            Some(h) => self.sheets(h)?,
            None => String::new(),
        };
        if css.is_empty()
            && site.published
            && let Some(h) = self.fetched(&site.address)?
        {
            // A page that is not online yet has the sheet of the others.
            css = self.sheets(&h)?
        }
        let old = std::mem::take(&mut self.pages.live);
        for (i, t) in old.trees {
            live.trees.entry(i).or_insert(t);
        }
        live.said.extend(old.said);
        let mut now = self.awaiting(&live);
        let used = [&live, &now].into_iter().flat_map(|n| n.trees.values()).flat_map(|t| t.all()).map(|e| e.asset.clone()).collect();
        self.pictures(&mut live, used)?;
        now.assets = live.assets.clone();
        let html = html.unwrap_or_default();
        let drawn = Draw { live: &live, now: &now, item: &item, title: &info.title, html: &html, css: &css, lists: &lists, entry: entry.as_ref().map(|(l, e)| (l.as_str(), e)) }.draw();
        live.said.extend(drawn.said.clone());
        now.said.extend(live.said.clone());
        (self.pages.live, self.pages.now) = (live, now);
        // The contents it shows, each to be changed from here.
        let used: BTreeSet<String> = drawn.used.into_iter().chain(shown_now).collect();
        let mut names_of = BTreeSet::new();
        for (l, i) in used.iter().filter_map(|u| contents.get(u)) {
            for (kind, f) in &self.shelf(l)?.fields {
                names_of.extend(names(kind, &i["fieldData"][&f.id]))
            }
        }
        self.titled(names_of)?;
        let mut parts = BTreeMap::new();
        for id in used {
            let Some((l, i)) = contents.remove(&id) else { continue };
            let shelf = self.shelf(&l)?;
            let r = self.made(&id, &shelf, i)?;
            let r = self.with(r);
            parts.insert(id.clone(), r.part());
            self.seen.insert(id, r);
        }
        let mut items = vec![item.clone(), SITE.to_string()];
        let mut more = vec![&item];
        while let Some(i) = more.pop() {
            for c in self.pages.live.trees.get(i).map(El::all).unwrap_or_default().iter().filter_map(|e| e.shows.as_ref()) {
                let c = format!("component/{}", c.0);
                if let Some((c, _)) = self.pages.live.trees.get_key_value(&c)
                    && !items.contains(c)
                {
                    items.push(c.clone());
                    more.push(c)
                }
            }
        }
        items.retain(|i| !closed.contains(i));
        if !self.writes() {
            closed.append(&mut items)
        }
        parts.extend(items.into_iter().map(|i| (i.clone(), self.part_of(&i))));
        Ok(Page { read: if address.is_empty() { site.address } else { address.clone() }, address, html: Some(drawn.html), parts, closed, copies: false, plays: false })
    }
    pub(super) fn page_lines(&mut self, search: &str, page: usize) -> Result<Briefs, Trouble> {
        self.infos()?;
        let site = self.place()?;
        let low = search.to_lowercase();
        let all: Vec<&Info> = self.pages.all.iter().filter(|p| p.list.is_none() && !p.archived && p.title.to_lowercase().contains(&low)).collect();
        let one = |p: &&Info| {
            let id = format!("page/{}", p.id);
            let address = if p.draft || !site.published { String::new() } else { format!("{}{}", site.address, if p.path == "/" { "" } else { &p.path }) };
            Brief { title: p.title.clone(), draft: p.draft, address, waiting: self.book.waiting(&id).is_some(), id, ..Brief::default() }
        };
        Ok(Briefs { items: all.iter().skip((page - 1) * PER_PAGE).take(PER_PAGE).map(one).collect(), pages: all.len().div_ceil(PER_PAGE).max(1) })
    }
    /// The pages, the colours and the fonts of the site.
    pub(super) fn shared(&mut self, out: &mut Site) -> Result<(), Trouble> {
        self.pages = Pages::default();
        self.infos()?;
        let count = self.pages.all.iter().filter(|p| p.list.is_none() && !p.archived).count();
        out.lists.insert(0, List { id: "page".into(), name: "Pages".into(), count, grows: false });
        let mut now = Now::default();
        self.styles(&mut now)?;
        self.pages.live.vars = now.vars.clone();
        self.pages.live.classes = now.classes;
        let now = self.awaiting(&self.pages.live);
        let worth = |v: &super::super::page::Var| match v.value.strip_prefix('@') {
            Some(id) => now.vars.iter().find(|x| x.id == id).map(|x| x.value.clone()).unwrap_or_default(),
            None => v.value.clone(),
        };
        let of = |kind: &str| now.vars.iter().filter(|v| v.kind == kind).map(|v| Token { id: v.id.clone(), name: v.name.clone(), value: worth(v), used: format!("var({})", v.css) }).collect::<Vec<_>>();
        (out.colors, out.fonts) = (of("Color"), of("FontFamily"));
        out.may.restyle = self.restyles();
        Ok(())
    }

    fn done_of(&self, now: &Now, e: &Edit) -> Result<Done, Cannot> {
        if !self.writes() {
            return Err(Cannot::Rights);
        }
        let (item, at) = match &e.on {
            Origin::Piece { item, at } => (item.as_str(), at.as_str()),
            _ if matches!(e.what, What::Color { .. }) => (SITE, ""),
            _ => return Err(Cannot::Unknown),
        };
        Editor { now, item, page: self.list_of_page(item), seed: "" }.edit(at, &e.what)
    }
    /// What each of these comes to, on what those before it did.
    fn run(&self, now: &Now, edits: &[&Edit]) -> Vec<Result<Done, Cannot>> {
        let mut then: Option<Now> = None;
        let mut n = 0;
        let mut out = vec![];
        for (i, e) in edits.iter().enumerate() {
            let d = self.done_of(then.as_ref().unwrap_or(now), e);
            if let Ok(d) = &d
                && i + 1 < edits.len()
            {
                let t = then.get_or_insert_with(|| now.clone());
                for (k, v) in sorted(d) {
                    t.set(&d.item, k, v, &mut || {
                        n += 1;
                        format!("{NEW}r{n}")
                    })
                }
            }
            out.push(d)
        }
        out
    }
    pub(super) fn plan_pages(&self, page: &Page, edits: &[&Edit]) -> Vec<Planned> {
        let on = |e: &Edit| match &e.on {
            Origin::Piece { item, .. } => page.parts.contains_key(item),
            _ => matches!(e.what, What::Color { .. }) && page.parts.contains_key(SITE),
        };
        let known: Vec<&Edit> = edits.iter().copied().filter(|e| on(e)).collect();
        let mut done = self.run(&self.pages.now, &known).into_iter();
        let one = |e: &&Edit| {
            if !on(e) {
                let closed = matches!(&e.on, Origin::Piece { item, .. } if page.closed.contains(item));
                return Err(if !closed { Cannot::Unknown } else if self.writes() { Cannot::Locked } else { Cannot::Rights });
            }
            let d = done.next().unwrap_or(Err(Cannot::Unknown))?;
            let part = page.parts.get(&d.item).ok_or(Cannot::Unknown)?;
            Ok(Write { item: d.item, title: part.title.clone(), before: d.before, after: d.after, version: part.version.clone(), touches: part.touches })
        };
        edits.iter().map(one).collect()
    }
    /// What Webflow has now of these, beside what is known of the rest.
    fn again(&mut self, touched: &BTreeMap<String, BTreeSet<String>>) -> Result<Now, Trouble> {
        let mut now = self.pages.live.clone();
        for (item, ids) in touched.iter().filter(|t| t.0 != SITE) {
            let t = self.tree(item, ids)?;
            now.trees.insert(item.clone(), t);
        }
        self.styles(&mut now)?;
        Ok(now)
    }
    /// The same edits with their new pictures in the library.
    fn uploaded(&mut self, edits: &[&Edit]) -> Result<Vec<Edit>, Trouble> {
        fn news<'n>(all: &'n mut [New], out: &mut Vec<(&'n mut Picture, String)>) {
            for n in all {
                match n {
                    New::Picture { picture, alt, .. } => out.push((picture, alt.clone())),
                    New::Box { inner, .. } => news(inner, out),
                    _ => {}
                }
            }
        }
        let mut all: Vec<Edit> = edits.iter().map(|e| (*e).clone()).collect();
        for e in &mut all {
            let mut found = vec![];
            match &mut e.what {
                What::Picture { picture, alt } => found.push((picture, alt.clone().unwrap_or_default())),
                What::Add { new, .. } => news(new, &mut found),
                _ => {}
            }
            for (p, alt) in found {
                if let Picture::New { name, bytes } = p {
                    let there = self.upload(name, bytes, &alt)?;
                    self.pages.live.assets.insert(there.id.clone(), there.address.clone());
                    *p = Picture::There(there)
                }
            }
        }
        Ok(all)
    }
    /// Adds edits of pages to what waits for them. Nothing is kept when one of them cannot be.
    pub(super) fn prepare_pages(&mut self, edits: &[&Edit]) -> Result<Vec<Sent>, Trouble> {
        let refused = |c: Cannot| Trouble::Refused(code(c).into(), String::new());
        let first = self.run(&self.pages.now, edits).into_iter().collect::<Result<Vec<_>, _>>().map_err(refused)?;
        let mut touched: BTreeMap<String, BTreeSet<String>> = BTreeMap::new();
        for d in &first {
            touched.entry(d.item.clone()).or_default().extend(elements(d.pairs.iter().map(|p| &p.0)))
        }
        for e in edits.iter().filter(|e| e.what == What::Copy) {
            // All of what is copied is asked, and not only what a page shows.
            if let Origin::Piece { item, at } = &e.on
                && let Some(e) = self.pages.now.trees.get(item).and_then(|t| super::super::page::at(t, at))
            {
                touched.entry(item.clone()).or_default().extend(e.all().iter().filter(|b| !b.is_new() && !inline(&b.kind)).map(|b| b.id.clone()))
            }
        }
        if touched.keys().any(|i| self.book.waiting(i).is_some_and(|k| k.aside.contains_key("going"))) {
            // Half of it is there already: it ends first, or is given up.
            return no("state");
        }
        let fresh = self.again(&touched)?;
        // What these edits were made on is still so.
        if first.iter().any(|d| d.pairs.iter().any(|(k, _)| !unmoved(k, &self.pages.live.get(&d.item, k), &fresh.get(&d.item, k)))) {
            return no("version");
        }
        let edits = self.uploaded(edits)?;
        let live = Now { assets: self.pages.live.assets.clone(), ..fresh };
        let base = self.awaiting(&live);
        let done = self.run(&base, &edits.iter().collect::<Vec<_>>()).into_iter().collect::<Result<Vec<_>, _>>().map_err(refused)?;
        let mut kept: BTreeMap<String, Kept> = BTreeMap::new();
        let mut after = base;
        let mut n = 0;
        for d in &done {
            let k = kept.entry(d.item.clone()).or_insert_with(|| self.book.waiting(&d.item).cloned().unwrap_or_else(|| Kept { item: d.item.clone(), title: self.named(&d.item), ..Kept::default() }));
            for (key, new) in sorted(d) {
                debug_assert!(!new.to_string().contains(&format!("\"{COMING}\"")));
                after.set(&d.item, key, new, &mut || {
                    n += 1;
                    format!("{NEW}p{n}")
                });
                let name = key.text();
                let was = k.fields.get(&name).map(|p| p.was.clone()).or_else(|| live.get(&d.item, key)).unwrap_or_default();
                if same(key, &was, new) {
                    k.fields.remove(&name);
                } else {
                    k.fields.insert(name, Pair { was, new: new.clone() });
                }
            }
        }
        for k in kept.values_mut() {
            let used = |p: &[String]| after.trees.values().any(|t| t.all().iter().any(|e| e.classes.starts_with(p)));
            let tree = after.trees.get(&k.item);
            // What was made for this change and that nothing uses any more.
            let keys: Vec<Key> = k.fields.keys().filter_map(|n| Key::read(n)).collect();
            let gone: Vec<Vec<String>> = keys.iter().filter_map(|key| if let Key::Class(p) = key { Some(p.clone()) } else { None }).filter(|p| !used(p)).collect();
            k.fields.retain(|n, _| match Key::read(n) {
                Some(Key::Class(p) | Key::Look(p, _)) => !gone.contains(&p),
                Some(Key::New(id)) => tree.is_some_and(|t| t.find(&id).is_some()),
                _ => true,
            })
        }
        let mut out = vec![];
        for (item, mut k) in kept {
            let title = k.title.clone();
            let change = if k.fields.is_empty() {
                self.book.drop(k.id);
                None
            } else {
                if k.id == 0 {
                    k.id = self.book.number()
                }
                let c = k.change();
                self.book.put(k);
                Some(c)
            };
            out.push(Sent { item, title, done: Ok(change), left: vec![] })
        }
        self.book.save()?;
        self.pages.now = self.awaiting(&live);
        self.pages.live = live;
        Ok(out)
    }

    /// Whether publishing the site would show visitors something else than ours.
    fn others(&mut self, site: &Place) -> Result<bool, Trouble> {
        let out = instant(&site.out) + LATE;
        self.infos()?;
        if instant(&site.updated) > out || self.pages.all.iter().any(|p| !p.draft && !p.archived && instant(&p.updated) > out) {
            return Ok(true);
        }
        let mut each = vec![];
        let queued = |i: &Json| i["isDraft"] != true && i["isArchived"] != true && (!is_live(i) || has_beside(i));
        let with = |l: &str, from: usize| vec![("collection_id", json!(l)), ("limit", json!(AT_ONCE)), ("offset", json!(from))];
        let lists: Vec<String> = self.lists.iter().map(|l| l.0.clone()).collect();
        let first: Vec<_> = lists.iter().map(|l| with(l, 0)).collect();
        for (l, v) in lists.iter().zip(act_all(&mut self.mcp, "list_collection_items", &first)) {
            let v = v?;
            if listed(&v, "items").iter().any(queued) {
                return Ok(true);
            }
            each.extend((AT_ONCE..total(&v).unwrap_or(0)).step_by(AT_ONCE).map(|f| with(l, f)))
        }
        for some in each.chunks(AT_ONCE) {
            for v in act_all(&mut self.mcp, "list_collection_items", some) {
                if listed(&v?, "items").iter().any(queued) {
                    return Ok(true);
                }
            }
        }
        Ok(false)
    }
    /// Whether another page or component uses one of our classes since: only what someone worked on after can.
    fn given(&mut self, class: &str, k: &Kept) -> Result<bool, Trouble> {
        let ask = |scope: Option<&str>| {
            let mut q = json!({ "label": "used", "element_filter": { "style": class }, "limit": 1 });
            if let Some(c) = scope {
                q["scope_component_id"] = json!(c)
            }
            q
        };
        let some = |v: &Json| all(v, "queries").iter().any(|q| q["total_matches"].as_u64().unwrap_or(0) > 0);
        let since = k.aside.get("at").map_or(0, |a| instant(a));
        let pages: Vec<String> = self.pages.all.iter().filter(|p| instant(&p.updated) > since && k.item != format!("page/{}", p.id)).map(|p| p.id.clone()).collect();
        for p in pages {
            let v = touch(&mut self.mcp, "query_elements", &[("site_id", json!(self.site)), ("page_id", json!(p)), ("queries", json!([ask(None)]))])?;
            if some(&v) {
                return Ok(true);
            }
        }
        let mut w = self.where_();
        let v = touch(&mut self.mcp, "get_all_components", &w)?;
        let parts: Vec<String> = all(&v, "components").iter().filter(|c| c["readOnly"] != true).map(|c| s(&c["id"])).filter(|c| k.item != format!("component/{c}") && !c.starts_with("library:")).collect();
        if parts.is_empty() {
            return Ok(false);
        }
        w.push(("queries", parts.iter().map(|c| ask(Some(c))).collect()));
        touch(&mut self.mcp, "query_elements", &w).map(|v| some(&v))
    }
    fn publish_all(&mut self, site: &Place) -> Result<(), Trouble> {
        let own = self.homes.replace("{}", &site.short);
        // Its address at Webflow is only published again when it already is: some keep it for nobody.
        let own = site.domains.is_empty() || self.fetched(&own)?.is_some();
        act(&mut self.mcp, "publish_site", &[("site_id", json!(self.site)), ("custom_domains", json!(site.domains)), ("publish_to_webflow_subdomain", json!(own))])?;
        // It goes on after the answer: what comes next compares with its end.
        for _ in 0..20 {
            self.place = None;
            if self.place()?.out != site.out {
                return Ok(());
            }
            if self.mcp.net().is_stopped() {
                return Err(kalka_net::Error::Stopped.into());
            }
            kalka_here::thread::sleep(std::time::Duration::from_millis(500))
        }
        Ok(())
    }
    /// Brings a page where a change leads, or back, then publishes. `quits`: the person gives up a change that was
    /// half written; it is put back, and published only when nothing else would be.
    pub(super) fn bring_page(&mut self, k: &mut Kept, back: bool, over: bool, quits: bool) -> Result<(), Trouble> {
        self.place = None;
        let site = self.place()?;
        if !site.published {
            return no("state");
        }
        let going = k.aside.contains_key("going");
        if !going && !over && self.others(&site)? {
            return no("beside");
        }
        if self.pages.all.is_empty() || going || over {
            self.infos()?
        }
        let item = k.item.clone();
        let mut steps = steps(k, back);
        let ids: BTreeSet<String> = steps.iter().filter_map(|s| s.0.element()).map(|i| real(&k.aside, i)).filter(|i| !i.starts_with(NEW)).collect();
        let touched: BTreeMap<String, BTreeSet<String>> = [(item.clone(), ids)].into();
        let mut now = self.again(&touched)?;
        for p in steps.iter().filter_map(|s| if let (Key::Class(p), false) = (&s.0, s.2 == true) { Some(p.clone()) } else { None }).collect::<Vec<_>>() {
            // Someone took it for something of theirs: it stays there, as it is.
            if let Some(name) = p.last()
                && now.class(&p).is_some()
                && self.given(name, k)?
            {
                steps.retain(|s| !matches!(&s.0, Key::Class(q) | Key::Look(q, _) if *q == p))
            }
        }
        let left = bring::left(&now, &item, &steps, &k.aside, going, over)?;
        let rest = bring::rest(&now, &item, &steps, &k.aside);
        if going && !over && !quits && k.aside.get("rest") != Some(&rest) {
            return no("beside");
        }
        if !left.is_empty() || going {
            let first = if going { k.aside.get("rest").cloned().unwrap_or_default() } else { rest };
            k.aside.insert("going".into(), if back { "back" } else { "on" }.into());
            k.aside.insert("rest".into(), first.clone());
            let (page, component) = self.way(&item);
            let saved = std::cell::RefCell::new((&mut self.book, k.clone()));
            let mut keep = |a: &BTreeMap<String, String>| {
                let mut s = saved.borrow_mut();
                s.1.aside = a.clone();
                let k = s.1.clone();
                s.0.put(k);
                s.0.save()
            };
            keep(&k.aside)?;
            let mut h = Hand { mcp: &mut self.mcp, site: self.site.clone(), page, component };
            h.write(&mut now, &item, &left, &mut k.aside, &mut keep)?;
            if item != SITE {
                let t = h.tree()?;
                let marks: Vec<&str> = steps.iter().filter_map(|s| if let Key::New(id) = &s.0 { Some(id.as_str()) } else { None }).collect();
                h.tidy(&t, &marks, &touched[&item])?
            }
            now = self.again(&touched)?;
            // Someone worked there while we did: theirs waits, and so does ours, beside what is online.
            let alone = bring::rest(&now, &item, &steps, &k.aside) == first;
            if !alone && !over && !quits {
                return no("beside");
            }
            if alone || !quits {
                self.publish_all(&site)?
            }
            k.aside.remove("going");
            k.aside.remove("rest");
        }
        if !back {
            k.aside.insert("at".into(), self.place()?.out);
            // As Webflow has them: undoing compares with that.
            let ids = |v: &Json, a: &BTreeMap<String, String>| v.as_array().into_iter().flatten().map(|i| json!(real(a, &s(i)))).collect::<Json>();
            for (n, p) in &mut k.fields {
                match Key::read(n) {
                    Some(Key::New(id)) => {
                        if let Some(e) = now.trees.get(&item).and_then(|t| t.find(&real(&k.aside, &id))) {
                            k.aside.insert(format!("shape:{id}"), e.shape());
                        }
                    }
                    Some(Key::Inside(_)) => p.new = ids(&p.new, &k.aside),
                    Some(key) => {
                        if let Some(v) = now.get(&item, &key) {
                            p.new = v
                        }
                    }
                    None => {}
                }
            }
        }
        self.pages.live = now;
        Ok(())
    }
    /// What waits, seen again from what was just read.
    pub(super) fn seen_again(&mut self) {
        self.pages.now = self.awaiting(&self.pages.live)
    }
}
/// In an order where each finds what it needs: a class before what it says, an element before what holds it.
fn sorted(d: &Done) -> Vec<(&Key, &Json)> {
    let mut all: Vec<(&Key, &Json)> = d.pairs.iter().map(|p| (&p.0, &p.1)).collect();
    all.sort_by_key(|p| p.0);
    all
}
