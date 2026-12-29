// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The picked layers in the clipboard as something else than layers.
use crate::bell::Tone;
use super::{excerpt, targets, work};
use crate::words::say;
use crate::{Kalka, t};
use kalka_doc::{Doc, Id, NONE, name};
use kalka_export::Failed;
use kalka_jsx::Document;
use kalka_ui::Cx;

#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug)]
pub enum As {
    Text,
    Css,
    Svg,
    Png,
    Jsx,
    Id,
    Path,
}
impl As {
    pub fn words(self) -> &'static str {
        match self {
            As::Text => "Copy as text",
            As::Css => "Copy as CSS",
            As::Svg => "Copy as SVG",
            As::Png => "Copy as PNG",
            As::Jsx => "Copy as JSX",
            As::Id => "Copy node ID",
            As::Path => "Copy XPath",
        }
    }
    fn name(self) -> &'static str {
        match self {
            As::Text => t("Text"),
            As::Css => "CSS",
            As::Svg => "SVG",
            As::Png => "PNG",
            As::Jsx => "JSX",
            As::Id => "ID",
            As::Path => "XPath",
        }
    }
}
/// What a thread made for the clipboard. A picture is there already.
pub enum Copied {
    Words(As, String),
    Picture(bool),
    /// A block for a site one cannot draw in.
    Block(String),
}
/// Design JSX is written on the window's thread: no more layers than it takes no time for.
const MOST: usize = 4000;
const SCALE: f32 = 2.0;
const WIDEST: f32 = 8192.0;

impl Kalka {
    /// A block that is made away from the window goes in the clipboard, or in a file one chooses.
    pub(crate) fn hand_block(&mut self, make: impl FnOnce() -> kalka_export::block::Block + Send + 'static, file: bool) {
        if file {
            self.export.making = self.apart_deep(move || {
                let b = make();
                Ok(kalka_export::File { path: format!("{}.js", b.tag), bytes: b.script.into_bytes() })
            })
        } else {
            self.export.copying = self.apart_deep(move || Ok(Copied::Block(make().html)))
        }
    }
    pub(crate) fn copy_as(&mut self, how: As, cx: &mut Cx) {
        let ids: Vec<Id> = targets(self);
        let t = self.now_mut();
        if t.edit.picked().is_empty() {
            return;
        }
        let d = &mut t.edit.doc;
        let lines = |f: &mut dyn FnMut(Id) -> String| ids.iter().map(|i| f(*i)).filter(|s| !s.is_empty()).collect::<Vec<_>>().join("\n");
        let words = match how {
            As::Text => lines(&mut |i| text_of(d, i)),
            As::Path => lines(&mut |i| path_of(d, i)),
            As::Id => {
                if ids.iter().any(|i| d.attr(*i, name::KALKA_ID).is_empty()) {
                    d.begin("Name layers")
                }
                let all = lines(&mut |i| kalka_proto::links::id_of(d, i));
                if d.is_editing() {
                    d.commit()
                }
                all
            }
            As::Jsx => {
                if ids.iter().map(|i| d.walk(*i).take(MOST + 1).count()).sum::<usize>() > MOST {
                    self.notice = Some(crate::t("Too many layers to show as Design JSX. Select fewer.").into());
                    return;
                }
                let Some(c) = &t.canvas else { return };
                let d = &t.edit.doc;
                kalka_jsx::write(d, &ids, &|i| c.rect_of(d, i).map(|r| [r.x, r.y, r.w, r.h]), &Document).text
            }
            As::Css | As::Svg | As::Png => {
                let Some(part) = excerpt(d, &ids) else { return };
                let load = self.load();
                self.export.copying = self.apart_deep(move || match how {
                    As::Css => work::css(&part, load).map(|s| Copied::Words(how, s)),
                    As::Svg => work::svg(&part, load).map(|s| Copied::Words(how, s)),
                    _ => work::shoot(&part, load, SCALE, WIDEST).map(|b| Copied::Picture(kalka_sys::copy_picture(b.w, b.h, b.straight()))),
                });
                return;
            }
        };
        self.copied(Ok(Copied::Words(how, words)), cx)
    }
    pub(super) fn copied(&mut self, r: Result<Copied, Failed>, cx: &mut Cx) {
        let (tone, words) = match r {
            Ok(Copied::Words(_, s)) if s.trim().is_empty() => (Tone::Hint, t("There is nothing to copy.").into()),
            Ok(Copied::Words(how, s)) => {
                cx.copy(&s);
                (Tone::Done, say("Copied: {0}", &[&how.name()]))
            }
            Ok(Copied::Block(s)) => {
                cx.copy(&s);
                (Tone::Done, t("The code is copied. Paste it in a code block of the site.").into())
            }
            Ok(Copied::Picture(true)) => (Tone::Done, say("Copied: {0}", &[&As::Png.name()])),
            Ok(Copied::Picture(false)) => (Tone::Wrong, t("This system does not take pictures from Kalka.").into()),
            Err(e) => (Tone::Wrong, t(e.0).into()),
        };
        self.say_so(tone, words)
    }
}

/// The words of the texts in a layer, a line each.
fn text_of(d: &Doc, id: Id) -> String {
    d.walk(id).filter(|i| d.is_text_layer(*i)).map(|i| d.text_of(i).trim().to_string()).filter(|s| !s.is_empty()).collect::<Vec<_>>().join("\n")
}

/// A layer's kind, as a path names it.
fn kind(d: &Doc, id: Id) -> String {
    match d.attr(id, name::KALKA_TYPE) {
        "" if d.is_text_layer(id) => "TEXT".into(),
        "" => "FRAME".into(),
        k => k.replace('-', "_").to_uppercase(),
    }
}
/// Where a layer is, from its page: by name, or by its place among its likes when others have the name.
fn path_of(d: &Doc, id: Id) -> String {
    let mut steps = vec![];
    for i in d.up(id) {
        let Some(up) = d.parent(i).filter(|p| *p != NONE) else { break };
        let (what, called) = (kind(d, i), d.layer_name(i));
        let like: Vec<Id> = d.layers(up).filter(|c| kind(d, *c) == what).collect();
        steps.push(match like.iter().filter(|c| d.layer_name(**c) == called).count() {
            1 => format!("{what}[@name={}]", quoted(&called)),
            _ => format!("{what}[{}]", like.iter().position(|c| *c == i).map_or(1, |n| n + 1)),
        })
    }
    steps.reverse();
    format!("//{}", steps.join("/"))
}
/// XPath has no escapes: words with both quotes are put together.
fn quoted(s: &str) -> String {
    match (s.contains('\''), s.contains('"')) {
        (false, _) => format!("'{s}'"),
        (true, false) => format!("\"{s}\""),
        _ => format!("concat('{}')", s.replace('\'', "', \"'\", '")),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_path_says_where_a_layer_is() {
        let mut d = kalka_files::blank();
        let body = d.pages()[0].body;
        d.read_nodes("<div data-kalka-name=\"It's a page\"><p>One</p><p>One</p><div data-kalka-type=\"rounded-rectangle\" data-kalka-name=\"a'b&quot;c\"></div></div>", body);
        let board = d.layers(body).next().unwrap();
        let all: Vec<String> = d.layers(board).map(|i| path_of(&d, i)).collect();
        let up = "//FRAME[@name=\"It's a page\"]";
        assert_eq!(all, [format!("{up}/TEXT[1]"), format!("{up}/TEXT[2]"), format!("{up}/ROUNDED_RECTANGLE[@name=concat('a', \"'\", 'b\"c')]")]);
        assert_eq!(text_of(&d, board), "One\nOne")
    }
}
