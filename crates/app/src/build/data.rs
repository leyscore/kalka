// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What a page shows of the contents of its site: the words an element has from one, which are written in the tool, and
//! the field an element is bound to, which is chosen here.
use super::contents::{short, told};
use super::{Open, Tool, changes, contents, first_list, kinds_of, view};
use crate::{Kalka, t};
use kalka_doc::{Doc, Id, Kind, name};
use kalka_sites::model::{Cannot, Edit, Field, Origin, Page, Part, Site, Takes, Value, What};
use kalka_ui::theme::*;
use kalka_ui::{Float, Icon, Item, Ui, bx, txt};
use std::collections::HashMap;
use std::sync::mpsc::{Receiver, TryRecvError, channel};

/// How wide a picture is asked, where a tool can make it smaller.
const WIDE: u32 = 1600;

type U<'a> = Ui<'a, crate::Msg>;

// ---- what is written elsewhere

/// This part is a content of the site, not a page nor what pages are made of.
fn is_content(s: &Site, p: &Part) -> bool {
    !p.list.is_empty() && first_list(s).as_deref() != Some(&p.list) && !super::MADE.contains(&p.list.as_str())
}
/// What this element says is what a content of the site says.
fn is_given(s: &Site, page: &Page, from: &Origin) -> bool {
    let Some(p) = from.item().and_then(|i| page.parts.get(i)).filter(|p| is_content(s, p)) else { return false };
    match from {
        Origin::Field { .. } => true,
        // The text of an article. A kind of one's own can be drawn in blocks, as a page is.
        Origin::Piece { .. } => matches!(p.list.as_str(), "post" | "product") || Tool::of(&s.tool).is_some_and(Tool::is_code),
        Origin::Unknown => false,
    }
}
/// Marks what is written elsewhere, for nobody to type in it here.
pub fn mark(s: &Site, page: &Page, d: &mut Doc) {
    let all: Vec<Id> = d.pages().iter().map(|p| p.body).collect();
    let given: Vec<Id> = all.into_iter().flat_map(|b| d.walk(b).filter(|i| is_given(s, page, &changes::words_of(d, *i))).collect::<Vec<_>>()).collect();
    given.into_iter().for_each(|i| d.set_attr(i, name::KALKA_GIVEN, ""))
}
/// Why a change is not for this place, whatever the tool would do with it.
pub fn refuses(s: &Site, page: &Page, e: &Edit) -> Option<Cannot> {
    let writes = matches!(e.what, What::Words(_) | What::Picture { .. } | What::Value(_) | What::Add { .. } | What::Copy | What::Another { .. } | What::Place { .. } | What::Remove | What::Move { .. });
    (writes && is_given(s, page, &e.on)).then_some(Cannot::Written)
}

// ---- the field an element shows

/// What the selected element has to do with the contents.
pub struct Bound {
    pub(super) of: Id,
    /// The same element in each line of the list it is in.
    pub(super) all: Vec<Id>,
    pub(super) from: Origin,
    /// The field it showed when the page was read.
    pub(super) shows: Option<String>,
    /// It can have words of its own again.
    pub(super) frees: bool,
    /// Those it can show.
    pub(super) fields: Vec<Field>,
    /// The content it speaks of.
    pub(super) item: Option<String>,
}
/// Looks at the element that is selected now. Nothing is asked twice of the same one.
pub fn follow(o: &mut Open, d: &Doc, one: Option<Id>) {
    let Some(of) = one.and_then(|i| changes::owner(d, i)) else {
        (o.bound, o.binds) = (None, false);
        return;
    };
    if o.bound.as_ref().is_some_and(|b| b.of == of) {
        return;
    }
    o.binds = false;
    if let Some(b) = look(o, d, of) {
        o.bound = Some(b)
    }
}
/// `None` as long as the site is busy with something else, or has not answered yet.
pub(super) fn look(o: &Open, d: &Doc, of: Id) -> Option<Bound> {
    let page = &o.leaf.page;
    let said = changes::words_of(d, of);
    let field = if let Origin::Field { item, field } = &said { Some((item.clone(), field.clone())) } else { None };
    let from = changes::look_of(d, of);
    let mut b = Bound { of, all: vec![of], shows: field.as_ref().map(|f| f.1.clone()), frees: false, fields: vec![], item: field.map(|f| f.0).filter(|i| page.parts.get(i).is_some_and(|p| is_content(&o.site, p))), from };
    let (Origin::Piece { item, at }, Some(p)) = (&b.from, changes::piece(page, &b.from)) else { return Some(b) };
    b.shows = p.shows.clone().filter(|s| !s.is_empty()).or(b.shows);
    if p.takes == Takes::Nothing && !p.frees {
        return Some(b);
    }
    let platform = o.platform.as_ref()?.try_lock().ok()?;
    let waits = std::cell::Cell::new(false);
    let takes = |what: What| {
        let is = platform.plan(page, &[Edit { on: b.from.clone(), what }]).first().is_some_and(|p| p.is_ok());
        waits.set(waits.get() || platform.pending());
        is
    };
    b.frees = p.frees && takes(What::Show(None));
    let part = page.parts.get(item)?;
    // Those of the list it is in; else those of what the page is about.
    let of_list = part.list_of(at).map(|r| r.1.list.clone());
    let about: Vec<&Part> = match &of_list {
        Some(l) => page.parts.values().filter(|p| p.list == *l).collect(),
        None => o.item.iter().filter_map(|i| page.parts.get(i)).chain([part]).chain(page.parts.values().filter(|p| is_content(&o.site, p))).collect(),
    };
    for one in about {
        let named = one.fields.iter().any(|f| f.binds);
        let fits = |f: &&Field| {
            (f.binds || !named) && matches!(f.value, Value::Picture(_)) == (p.takes == Takes::Picture) && !matches!(f.value, Value::Pictures(_) | Value::Items(_) | Value::Several(..) | Value::Yes(_) | Value::Other(_))
        };
        b.fields = one.fields.iter().filter(fits).filter(|f| takes(What::Show(Some(f.id.clone())))).cloned().collect();
        if !b.fields.is_empty() {
            break;
        }
    }
    if waits.get() {
        return None;
    }
    if of_list.is_some() {
        b.all = d.walk(d.artboard_of(of).unwrap_or(of)).filter(|i| changes::look_of(d, *i) == b.from).collect()
    }
    Some(b)
}
/// The field it shows now, changed or not; nothing for words of its own.
pub(super) fn now<'a>(b: &'a Bound, d: &'a Doc) -> Option<&'a str> {
    match d.has_attr(b.of, name::KALKA_SHOW) {
        true => Some(d.attr(b.of, name::KALKA_SHOW)).filter(|f| !f.is_empty()),
        false => b.shows.as_deref(),
    }
}
/// The content a line of a list is about: what its other elements say they come from.
fn spoken_of<'a>(page: &'a Page, d: &Doc, id: Id, all: &[Id], field: &str) -> Option<&'a Part> {
    let has = |p: &&Part| p.fields.iter().any(|f| f.id == field);
    let one = |i: Id| {
        let entry = changes::place_of(d, i);
        [changes::words_of(d, i), entry].iter().filter(|o| matches!(o, Origin::Field { .. })).find_map(|o| page.parts.get(o.item()?).filter(has))
    };
    if all.len() < 2 {
        return one(id);
    }
    // No further than the line itself.
    d.up(id).take_while(|u| d.walk(*u).filter(|i| all.contains(i)).count() < 2).find_map(|u| d.walk(u).find_map(one))
}
/// What each of them is about to say.
type Said = Vec<(Id, Option<Value>)>;
/// Pictures on their way, for the elements that will show them: by their address, the file each became.
pub struct Pictures {
    of: Id,
    field: Option<String>,
    said: Said,
    told: Receiver<HashMap<String, (String, Vec<u8>)>>,
}
/// Shows another field there, or lets it have words of its own.
pub fn bind(k: &mut Kalka, field: Option<String>) {
    let wake = k.waker();
    let tab = k.now_mut();
    let Some(o) = tab.site.as_deref_mut() else { return };
    (o.binds, o.pictures) = (false, None);
    let (Some(b), Some(was)) = (&o.bound, &o.leaf.was) else { return };
    let page = &o.leaf.page;
    let mut wanted = vec![];
    let said: Said = b
        .all
        .iter()
        .map(|id| {
            let one = field.as_deref().filter(|_| field != b.shows).and_then(|f| {
                let of = spoken_of(page, was, *id, &b.all, f);
                // Alone, it is about what its page is about.
                let v = of.and_then(|p| p.fields.iter().find(|x| x.id == f)).or_else(|| b.fields.iter().find(|x| x.id == f).filter(|_| b.all.len() < 2))?.value.clone();
                if let Value::Picture(Some(p)) = &v {
                    let from = page.parts.iter().find(|(_, x)| of.is_some_and(|o| std::ptr::eq(*x, o))).map_or("", |x| x.0);
                    wanted.extend(super::table::got(o, from, &p.address, WIDE).map(|(_, get)| (p.address.clone(), get)))
                }
                Some(v)
            });
            (*id, one)
        })
        .collect();
    if wanted.is_empty() {
        return show(tab, field, said, &HashMap::new());
    }
    let (tell, told) = channel();
    o.pictures = Some(Pictures { of: b.of, field, said, told });
    kalka_here::thread::spawn(move || {
        let net = kalka_net::Net::new();
        let came = wanted.into_iter().filter_map(|(address, get)| get(&net).map(|bytes| (address, (kalka_files::asset_path(&bytes), bytes))));
        let _ = tell.send(came.collect());
        wake()
    });
}
/// The pictures that were asked for, once they came.
pub fn came(tab: &mut crate::Tab) {
    let Some(o) = tab.site.as_deref_mut() else { return };
    let Some(p) = &o.pictures else { return };
    let came = match p.told.try_recv() {
        Err(TryRecvError::Empty) => return,
        told => told.unwrap_or_default(),
    };
    let Some(p) = o.pictures.take().filter(|p| o.bound.as_ref().is_some_and(|b| b.of == p.of)) else { return };
    show(tab, p.field, p.said, &came)
}
fn show(tab: &mut crate::Tab, field: Option<String>, said: Said, came: &HashMap<String, (String, Vec<u8>)>) {
    let files = &tab.files;
    let Some(o) = tab.site.as_deref() else { return };
    let (Some(b), Some(was)) = (&o.bound, &o.leaf.was) else { return };
    let back = field == b.shows;
    let e = &mut tab.edit;
    e.stop();
    e.doc.without_last(|d| {
        d.begin("Change the data");
        for (id, v) in said {
            if !d.has(id) {
                continue;
            }
            changes::as_it_was(d, was, id);
            if back {
                continue;
            }
            d.set_attr(id, name::KALKA_SHOW, field.as_deref().unwrap_or_default());
            match v {
                Some(Value::Picture(Some(p))) => {
                    let picture = d.walk(id).find(|i| d.node(*i).tag() == "img");
                    if let Some(i) = picture {
                        let file = came.get(&p.address).map(|(file, bytes)| {
                            files.add(file, bytes);
                            format!("../{file}")
                        });
                        d.set_attr(i, name::SRC, file.as_deref().unwrap_or(&p.address))
                    }
                }
                Some(Value::Picture(None)) | None => {}
                Some(v) => {
                    let words = short(&v);
                    // `<h2><a>The title</a></h2>`: the words are those of the link.
                    let mut at = id;
                    while let [only] = d.children(at).filter(|c| d.node(*c).kind() != Kind::Text || !d.node(*c).text().trim().is_empty()).collect::<Vec<_>>()[..]
                        && d.node(only).kind() == Kind::Element
                    {
                        at = only
                    }
                    d.set_words(at, &words)
                }
            }
        }
        d.commit()
    });
}
/// The contents, on the one the selected element speaks of.
pub fn source(k: &mut Kalka) {
    let Some(o) = k.site() else { return };
    let Some((item, part)) = o.bound.as_ref().and_then(|b| b.item.clone()).and_then(|i| Some((i.clone(), o.leaf.page.parts.get(&i)?))) else { return };
    // Shopify has a list for each blog.
    let kind = match part.list.as_str() {
        "article" => "gid://shopify/Blog/",
        "metaobject" => "metaobject:",
        l => l,
    };
    let Some(list) = kinds_of(&o.site).find(|l| l.id == part.list).or_else(|| kinds_of(&o.site).find(|l| l.id.starts_with(kind))).map(|l| l.id.clone()) else { return };
    contents::update(k, contents::Msg::List(list));
    contents::update(k, contents::Msg::Item(Some(item)))
}
/// The field of the selected element, above how it looks. Nothing for one that has nothing to do with the contents.
pub fn row(k: &Kalka, o: &Open, ui: &mut U) {
    let Some(b) = &o.bound else { return };
    let d = &k.now().edit.doc;
    if !d.has(b.of) {
        return;
    }
    let shows = now(b, d);
    let chooses = !b.fields.is_empty() || b.frees;
    if !chooses && b.item.is_none() {
        return;
    }
    let page = &o.leaf.page;
    let called = |id: &str| b.fields.iter().find(|f| f.id == id).or_else(|| b.item.iter().filter_map(|i| page.parts.get(i)).chain(page.parts.values()).flat_map(|p| &p.fields).find(|f| f.id == id)).map(|f| told(&f.name).to_string());
    let words = match shows {
        Some(f) => called(f).unwrap_or_else(|| f.into()),
        None if b.item.is_some() && !d.has_attr(b.of, name::KALKA_SHOW) => t("Text of the content").into(),
        None => t("None").into(),
    };
    ui.row("data", bx().fill_w().h(46.0).mid().gap(8.0).pads(14.0, 0.0, 10.0, 0.0), |ui| {
        ui.icon(Icon::Database, 14.0, if shows.is_some() || b.item.is_some() { ACCENT } else { INK_FAINT });
        ui.text(t("Data"), txt(13.0).color(INK_MUTED));
        if chooses {
            ui.stack("field", bx().fill_w(), |ui| {
                ui.choice("v", &words, view::on(super::Msg::Binds(!o.binds)));
                if o.binds {
                    let mut all: Vec<Item<crate::Msg>> = vec![];
                    if b.frees || b.shows.is_none() {
                        all.push(Item::new(t("None"), view::on(super::Msg::Bind(None))).on(shows.is_none()));
                        all.push(Item::LINE)
                    }
                    all.extend(b.fields.iter().map(|f| Item::new(told(&f.name), view::on(super::Msg::Bind(Some(f.id.clone())))).on(shows == Some(&*f.id))));
                    ui.menu("menu", Float::Under(4.0), 200.0, all, view::on(super::Msg::Binds(false)))
                }
            });
        } else {
            ui.text(words, txt(13.0).fill());
        }
        if b.item.is_some() {
            ui.small_button("source", Icon::External, false, view::on(super::Msg::Source)).tip(t("See the content"), "");
        }
    });
    ui.hline();
}
