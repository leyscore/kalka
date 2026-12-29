// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The tools that only look. Their answers are text made to be short: an agent pays for each word again
//! at every step it takes after.
use crate::desk::{Args, Desk};
use crate::studio::{Shoot, Want};
use crate::{guide, id_of, variables};
use kalka_doc::{Doc, Id, Kind, name, px};
use kalka_gfx::Rect;
use std::fmt::Write;

pub fn guide(desk: &dyn Desk, a: &Args) -> Result<String, String> {
    match a.text_or("topic") {
        "" if desk.site().is_some() => Ok(format!("{}\n\n{}", guide::ON_A_SITE, desk.site().unwrap_or_default())),
        "" => Ok(format!("{}\n{}", guide::GUIDE, state(desk))),
        t => guide::topic(t).map(str::to_string).ok_or_else(|| format!("There is no topic {t}. There are {}.", guide::TOPICS.join(", "))),
    }
}

/// The document in a few lines: what an agent has to know before it draws.
pub fn state(desk: &dyn Desk) -> String {
    let d = desk.doc();
    let page = &d.pages()[desk.page()];
    let mut out = format!("## The document now\nPage {:?}", page.name);
    if d.pages().len() > 1 {
        let _ = write!(out, " of {}", d.pages().len());
    }
    let boards: Vec<Id> = d.layers(page.body).collect();
    if boards.is_empty() {
        out.push_str(", empty.")
    } else {
        let _ = write!(out, ", {} frames:", boards.len());
        for b in boards.iter().take(20) {
            let _ = write!(out, "\n- {} {:?}{}", id_of(d, *b), short(&d.layer_name(*b), 40), size(desk, *b));
        }
        if boards.len() > 20 {
            out.push_str("\n- … find_nodes finds the others")
        }
    }
    if !desk.picked().is_empty() {
        out.push_str("\nSelected by the person: ");
        out.push_str(&desk.picked().iter().take(10).map(|i| format!("{} {:?}", id_of(d, *i), short(&d.layer_name(*i), 40))).collect::<Vec<_>>().join(", "))
    }
    let vars = variables::all(d);
    if !vars.is_empty() {
        out.push_str("\nVariables: ");
        out.push_str(&vars.iter().take(40).map(|v| format!("{}: {}", v.0, short(&v.1, 40))).collect::<Vec<_>>().join("; "));
        if vars.len() > 40 {
            out.push_str("; … list_variables has them all")
        }
    }
    let parts = kalka_parts::own_components(d);
    if !parts.is_empty() {
        out.push_str("\nComponents, for use_component: ");
        out.push_str(&parts.iter().take(30).map(|c| short(&kalka_parts::component_name(d, *c), 40)).collect::<Vec<_>>().join(", "));
        if parts.len() > 30 {
            out.push_str("; … get_components has them all")
        }
    }
    let classes: Vec<String> = variables::rules_of(d).into_iter().filter(|r| r.0.starts_with('.')).map(|r| r.0).collect();
    if !classes.is_empty() {
        out.push_str("\nClasses: ");
        out.push_str(&classes.iter().take(40).cloned().collect::<Vec<_>>().join(" "));
        if classes.len() > 40 {
            out.push_str(" … get_css_classes has them all")
        }
    }
    out
}

/// The document in a line or two, for the end of the instructions.
pub fn brief(desk: &dyn Desk, most: usize) -> String {
    if let Some(s) = desk.site() {
        return short(&s, most);
    }
    let d = desk.doc();
    let page = &d.pages()[desk.page()];
    let boards: Vec<Id> = d.layers(page.body).collect();
    // An agent of another app hears this once, with little room: it is told where the rest is.
    let mut out = String::new();
    if most < 1000 && !kalka_notes::memory::told(d).is_empty() {
        out.push_str("The person wrote a brief and rules: run get_project_memory first. ")
    }
    out.push_str(&format!("Now: page {:?}", short(&page.name, 40)));
    if boards.is_empty() {
        out.push_str(", empty")
    }
    for (i, b) in boards.iter().enumerate() {
        let one = format!("{} {} {:?}{}", if i == 0 { ", frames" } else { "," }, id_of(d, *b), short(&d.layer_name(*b), 30), size(desk, *b));
        if out.len() + one.len() > most * 2 / 3 {
            let _ = write!(out, ", … {} in all", boards.len());
            break;
        }
        out.push_str(&one)
    }
    out.push('.');
    for (what, list) in [("Variables", variables::all(d).into_iter().map(|v| format!("{} {}", v.0, short(&v.1, 24))).collect::<Vec<_>>()), ("Classes", variables::rules_of(d).into_iter().filter(|r| r.0.starts_with('.')).map(|r| r.0).collect())] {
        for (i, one) in list.iter().enumerate() {
            if out.len() + one.len() + 20 > most {
                out.push_str(", …");
                break;
            }
            out.push_str(&if i == 0 { format!(" {what}: {one}") } else { format!(", {one}") })
        }
    }
    out
}

fn short(s: &str, n: usize) -> String {
    if s.chars().count() <= n { s.into() } else { s.chars().take(n - 1).chain(['…']).collect() }
}
fn size(desk: &dyn Desk, id: Id) -> String {
    match desk.rect_of(id) {
        Some(r) => format!(" {}×{}", r.w.round(), r.h.round()),
        None => px(desk.doc().style(id, "width")).map(|w| format!(" {w} wide")).unwrap_or_default(),
    }
}

/// A page with more frames than this is not listed whole: an agent that looks for one pays for them all.
const MANY: usize = 40;
/// How many of them it shows then.
const SOME: usize = 20;
/// The lines of a list, unless more frames than that are asked for.
const LINES: usize = 400;

pub fn tree(desk: &dyn Desk, a: &Args) -> Result<String, String> {
    const HEAD: &str = "id name <tag> size\n";
    let d = desk.doc();
    let asked = a.number("depth").map(|n| n.clamp(0.0, 100.0) as usize);
    if a.has("root_id") {
        let mut out = String::from(HEAD);
        let mut left = LINES;
        line(desk, layer_to_read(desk, a.text("root_id")?)?, 0, asked.unwrap_or(3), &mut left, &mut out);
        if left == 0 {
            out.push_str("… and more. Ask for a part with root_id, or for less with depth.\n")
        }
        return Ok(out);
    }
    let boards: Vec<Id> = d.layers(d.pages()[desk.page()].body).collect();
    let many = boards.len() > MANY;
    let most = a.number("limit").map_or(if many { SOME } else { MANY }, |n| n.clamp(1.0, 5000.0) as usize);
    let shown = &boards[..boards.len().min(most)];
    let mut deep = asked.unwrap_or(if many { 0 } else { 3 });
    let mut out = String::new();
    loop {
        out.clear();
        out.push_str(HEAD);
        let mut left = LINES.max(shown.len()) + 1;
        for b in shown {
            line(desk, *b, 0, deep, &mut left, &mut out)
        }
        if left > 0 {
            break;
        }
        // Every frame with less in it, rather than the first ones whole and no word of the others.
        if asked.is_none() && deep > 0 {
            deep -= 1;
            continue;
        }
        out.push_str("… and more. Ask for a part with root_id, or for less with depth.\n");
        break;
    }
    if shown.len() < boards.len() {
        let _ = writeln!(out, "… {} frames in all. find_nodes finds one by name or text; limit lists more.", boards.len());
    }
    Ok(out)
}
/// The layer a tool that only looks is given: by its id, or by its name, on the open page first.
fn layer_to_read(desk: &dyn Desk, said: &str) -> Result<Id, String> {
    let why = match crate::desk::find_by_name(desk, said) {
        Ok(i) => return Ok(i),
        Err(why) => why,
    };
    let d = desk.doc();
    let named = |p: usize| d.walk(d.pages()[p].body).filter(|i| d.attr(*i, name::KALKA_NAME) == said).collect::<Vec<_>>();
    if !named(desk.page()).is_empty() {
        return Err(why);
    }
    let all: Vec<Id> = other_pages(desk).flat_map(named).collect();
    match all[..] {
        [] => Err(why),
        [one] => Ok(one),
        _ => Err(format!("{} layers of other pages are named {said:?}. Give an id: {}.", all.len(), all.iter().take(6).map(|i| id_of(d, *i)).collect::<Vec<_>>().join(", "))),
    }
}
/// The pages a person sees, without the open one.
fn other_pages(desk: &dyn Desk) -> impl Iterator<Item = usize> + '_ {
    desk.doc().pages().iter().enumerate().filter(|(i, p)| *i != desk.page() && !p.internal).map(|p| p.0)
}
/// All the layers of a frame.
pub fn layers(desk: &dyn Desk, frame: Id) -> String {
    let mut out = String::from("id name <tag> size\n");
    line(desk, frame, 0, 100, &mut 300, &mut out);
    out
}
fn line(desk: &dyn Desk, id: Id, level: usize, deep: usize, left: &mut usize, out: &mut String) {
    let d = desk.doc();
    if *left == 0 {
        return;
    }
    *left -= 1;
    out.extend(std::iter::repeat_n(' ', level * 2));
    let _ = write!(out, "{} ", id_of(d, id));
    if d.has_attr(id, name::KALKA_NAME) {
        let _ = write!(out, "{} ", short(d.attr(id, name::KALKA_NAME), 40));
    }
    let _ = write!(out, "<{}>{}", d.node(id).tag(), size(desk, id));
    if d.has_attr(id, name::HIDDEN) {
        out.push_str(" hidden")
    }
    if d.is_text_layer(id) {
        let words = d.text_of(id);
        let words = words.split_whitespace().collect::<Vec<_>>().join(" ");
        let _ = writeln!(out, " {:?}", short(&words, 60));
        return;
    }
    // A drawing is one thing.
    let inside = if d.node(id).tag_name() == name::SVG { 0 } else { d.layers(id).count() };
    if inside > 0 && deep == 0 {
        let _ = write!(out, " ({inside} inside)");
    }
    out.push('\n');
    if inside > 0 && deep > 0 {
        for c in d.layers(id) {
            line(desk, c, level + 1, deep - 1, left, out)
        }
    }
}

pub fn selection(desk: &dyn Desk) -> String {
    if desk.picked().is_empty() {
        return "Nothing is selected.".into();
    }
    let d = desk.doc();
    let mut out = String::new();
    for p in desk.picked().iter().take(20) {
        let board = d.artboard_of(*p).filter(|b| b != p).map(|b| format!(" in {} {:?}", id_of(d, b), short(&d.layer_name(b), 40))).unwrap_or_default();
        let _ = writeln!(out, "Selected{board}:");
        line(desk, *p, 0, 2, &mut 60, &mut out)
    }
    if desk.picked().len() > 20 {
        let _ = writeln!(out, "… {} in all", desk.picked().len());
    }
    out
}

/// A layer's HTML as agents see it: without the properties the app keeps for itself.
pub fn html_of(d: &Doc, id: Id) -> String {
    const PROPS: &str = " data-kalka-props=";
    let html = d.outer_html(id);
    let mut out = String::with_capacity(html.len());
    let mut rest = html.as_str();
    while let Some(i) = rest.find(PROPS) {
        out.push_str(&rest[..i]);
        rest = &rest[i + PROPS.len()..];
        let Some(quote) = rest.chars().next().filter(|q| matches!(q, '"' | '\'')) else { continue };
        rest = rest[1..].split_once(quote).map_or("", |p| p.1)
    }
    out.push_str(rest);
    out.truncate(out.trim_end().len());
    out
}
pub fn html(desk: &dyn Desk, a: &Args) -> Result<String, String> {
    let d = desk.doc();
    let id = layer_to_read(desk, a.text("id")?)?;
    let out = html_of(d, id);
    if out.len() > 200_000 {
        return Err(format!("This layer is {} characters of HTML. Ask for a part of it: get_page_tree with root_id shows what it holds.", out.len()));
    }
    // The classes it uses, once each: what its look comes from.
    let mut used: Vec<&str> = d.walk(id).flat_map(|i| d.attr(i, name::CLASS).split_ascii_whitespace()).collect();
    used.sort_unstable();
    used.dedup();
    let rules: Vec<String> = variables::rules_of(d).into_iter().filter(|r| r.0.strip_prefix('.').is_some_and(|c| used.binary_search(&c).is_ok())).map(|r| format!("{} {{ {} }}", r.0, r.1)).collect();
    Ok(if rules.is_empty() { out } else { format!("{out}\n\nClasses of the document it uses:\n{}", rules.join("\n")) })
}

pub fn node(desk: &dyn Desk, a: &Args) -> Result<String, String> {
    let d = desk.doc();
    let id = a.layer(d, "id")?;
    let mut out = String::new();
    line(desk, id, 0, 1, &mut 60, &mut out);
    if let Some(r) = desk.rect_of(id) {
        let at = d.artboard_of(id).filter(|b| *b != id).and_then(|b| desk.rect_of(b)).unwrap_or_default();
        let _ = writeln!(out, "x {} y {} width {} height {}", (r.x - at.x).round(), (r.y - at.y).round(), r.w.round(), r.h.round());
    }
    if let Some(p) = d.parent(id).filter(|p| d.node(*p).kind() == Kind::Element) {
        let _ = writeln!(out, "parent {} {:?}", id_of(d, p), short(&d.layer_name(p), 40));
    }
    for x in d.node(id).attrs().iter().filter(|x| x.name != name::KALKA_PROPS && x.name != name::KALKA_ID && x.name != name::KALKA_NAME) {
        let _ = writeln!(out, "{}: {}", x.name.text(), short(&x.value, 2000));
    }
    Ok(out)
}

pub fn find(desk: &dyn Desk, a: &Args) -> Result<String, String> {
    let d = desk.doc();
    let within = if a.has("within") { Some(layer_to_read(desk, a.text("within")?)?) } else { None };
    let (named, text, tag, class) = (a.text_or("name").to_lowercase(), a.text_or("text").to_lowercase(), a.text_or("tag").to_lowercase(), a.text_or("class").trim_start_matches('.'));
    // `color`, or `color: #fff`.
    let css = a.text_or("css").split_once(':').map_or((a.text_or("css").trim(), ""), |p| (p.0.trim(), p.1.trim()));
    if named.is_empty() && text.is_empty() && tag.is_empty() && class.is_empty() && css.0.is_empty() {
        return Err("Say what to look for: name, text, tag, class or css.".into());
    }
    let rules = kalka_style::Rules::read(d.sheets());
    let said = kalka_style::Said { doc: d, rules: &rules };
    // As it was written, or with all its words in any order.
    let says = |all: &str, want: &str, loose: bool| {
        let all = all.to_lowercase();
        all.contains(want) || loose && want.split_whitespace().all(|w| all.contains(w))
    };
    let is = |i: Id, loose: bool| {
        d.is_layer(i)
            && (tag.is_empty() || d.node(i).tag() == tag)
            && (class.is_empty() || d.attr(i, name::CLASS).split_ascii_whitespace().any(|c| c == class))
            && (named.is_empty() || says(d.attr(i, name::KALKA_NAME), &named, loose))
            && (text.is_empty() || d.is_text_layer(i) && says(&d.text_of(i), &text, loose))
            && (css.0.is_empty() || {
                let (raw, v) = (said.raw(i, css.0), said.get(i, css.0));
                !raw.is_empty() && (css.1.is_empty() || raw == css.1 || v == css.1)
            })
    };
    let most = a.number("limit").map_or(50, |n| n.clamp(1.0, 500.0) as usize);
    let look = |top: Id, loose: bool| d.walk(top).filter(|i| is(*i, loose)).collect::<Vec<Id>>();
    // The open page, then the others; the words in any order only when nothing has them as they were given.
    let mut found: Vec<(Option<usize>, Vec<Id>)> = vec![];
    for loose in [false, true] {
        if loose && !named.trim().contains(' ') && !text.trim().contains(' ') {
            break;
        }
        match within {
            Some(top) => found.push((None, look(top, loose))),
            None => {
                found.push((None, look(d.pages()[desk.page()].body, loose)));
                found.extend(other_pages(desk).map(|p| (Some(p), look(d.pages()[p].body, loose))))
            }
        }
        found.retain(|f| !f.1.is_empty());
        if !found.is_empty() {
            break;
        }
    }
    if found.is_empty() {
        return Ok(if within.is_some() { "Nothing found in this layer." } else { "Nothing found, on any page." }.into());
    }
    let here = found[0].0.is_none();
    let (mut out, mut left) = (String::new(), most);
    for (page, ids) in &found {
        let on = page.map(|p| short(&d.pages()[p].name, 40));
        // What the open page has is what is meant: of the others, only that they have some.
        if let Some(on) = on.as_ref().filter(|_| here) {
            let _ = writeln!(out, "{} more on page {on:?}{}", ids.len(), if ids.len() == 1 { format!(": {}", id_of(d, ids[0])) } else { String::new() });
            continue;
        }
        if left == 0 {
            break;
        }
        if let Some(on) = on {
            let _ = writeln!(out, "On page {on:?}:");
        }
        for i in ids.iter().take(left) {
            line(desk, *i, 0, 0, &mut 1, &mut out)
        }
        left = left.saturating_sub(ids.len())
    }
    let n: usize = found.iter().filter(|f| !here || f.0.is_none()).map(|f| f.1.len()).sum();
    if n > most {
        let _ = writeln!(out, "… {n} in all. limit gives more.");
    }
    Ok(out)
}

pub fn pages(desk: &dyn Desk) -> String {
    let d = desk.doc();
    let one = |(i, p): (usize, &kalka_doc::Page)| format!("{} {:?}, {} frames{}", p.id, p.name, d.layers(p.body).count(), if i == desk.page() { ", open" } else { "" });
    d.pages().iter().enumerate().filter(|p| !p.1.internal).map(one).collect::<Vec<_>>().join("\n")
}

/// `get_screenshot`, or `check_design`, which only says what is wrong.
pub fn screenshot(desk: &dyn Desk, a: &Args, only_checks: bool) -> Result<Shoot, String> {
    let d = desk.doc();
    let what: Vec<(Id, Option<Id>)> = if a.has("id") {
        let id = crate::desk::find_by_name(desk, a.text("id")?)?;
        vec![(d.artboard_of(id).ok_or("This layer is in no frame.")?, Some(id))]
    } else {
        d.layers(d.pages()[desk.page()].body).map(|b| (b, None)).collect()
    };
    if what.is_empty() {
        return Err("The page is empty.".into());
    }
    let most = if only_checks { 40 } else { 4 };
    let more = what.len().saturating_sub(most);
    let note = if more > 0 { format!("The first {most} frames; {more} more are on the page. Give an id for one of them.") } else { String::new() };
    let zoom = if only_checks { Want::Check } else if a.yes("large") { Want::Large } else { Want::Picture };
    Ok(Shoot::new(desk, &what[..what.len().min(most)], zoom, note))
}

/// Where a layer is in its frame, for a picture of it alone.
pub fn part(all: &[kalka_canvas::Seen], id: Id) -> Option<Rect> {
    all.iter().filter(|s| s.id == id).map(|s| s.rect).reduce(|a, b| a.around(&b))
}
