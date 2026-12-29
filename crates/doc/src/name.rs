// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Names of tags and attributes, each written once in memory and compared as numbers.
use foldhash::fast::RandomState as Quick;
use std::collections::HashMap;
use std::sync::{LazyLock, RwLock};

#[derive(Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub struct Name(u32);

macro_rules! known {
    ($($id:ident $text:literal),* $(,)?) => {
        const KNOWN: &[&str] = &[$($text),*];
        known!(@ 0u32; $($id)*);
    };
    (@ $n:expr; $id:ident $($rest:ident)*) => {
        pub const $id: Name = Name($n);
        known!(@ $n + 1; $($rest)*);
    };
    (@ $n:expr;) => {};
}

known! {
    NOTHING "", STYLE "style", CLASS "class", ID "id", HIDDEN "hidden",
    KALKA_ID "data-kalka-id", KALKA_NAME "data-kalka-name", KALKA_PROPS "data-kalka-props", KALKA_TYPE "data-kalka-type",
    KALKA_PAGE "data-kalka-page", KALKA_LOCKED "data-kalka-locked", KALKA_GIVEN "data-kalka-given", KALKA_SHOW "data-kalka-show", KALKA_SWELL "data-kalka-swell",
    // A live background: as the app writes it, as exported pages have it, and the mark their script looks for.
    KALKA_SHADER "data-kalka-shader", KALKA_SOLID "data-kalka-solid", KALKA_LOTTIE "data-kalka-lottie", SHADER "data-shader", PAPER_SHADER "data-paper-shader",
    BODY "body", DIV "div", SPAN "span", P "p", A "a", IMG "img", SVG "svg", SRC "src", HREF "href", TEMPLATE "template", BR "br", PRE "pre",
    // The parts of a drawing, together: `is_ink` compares numbers.
    PATH "path", RECT "rect", CIRCLE "circle", ELLIPSE "ellipse", LINE "line", POLYGON "polygon", POLYLINE "polyline",
    G "g", DEFS "defs", USE "use", IMAGE "image", TEXT "text", TSPAN "tspan", TEXT_PATH "textpath", LINEAR "lineargradient", RADIAL "radialgradient", STOP "stop",
    CLIP_PATH "clippath", MASK "mask", PATTERN "pattern", SYMBOL "symbol", MARKER "marker", SWITCH "switch", VIEW "view", METADATA "metadata", TITLE "title", DESC "desc",
    ANIMATE "animate", ANIMATE_TRANSFORM "animatetransform", ANIMATE_MOTION "animatemotion", SET "set", MPATH "mpath", FILTER "filter",
    FE_BLEND "feblend", FE_COLOR_MATRIX "fecolormatrix", FE_COMPONENT "fecomponenttransfer", FE_COMPOSITE "fecomposite", FE_CONVOLVE "feconvolvematrix", FE_DIFFUSE "fediffuselighting",
    FE_DISPLACE "fedisplacementmap", FE_DISTANT "fedistantlight", FE_SHADOW "fedropshadow", FE_FLOOD "feflood", FE_FUNC_A "fefunca", FE_FUNC_B "fefuncb", FE_FUNC_G "fefuncg", FE_FUNC_R "fefuncr",
    FE_BLUR "fegaussianblur", FE_IMAGE "feimage", FE_MERGE "femerge", FE_MERGE_NODE "femergenode", FE_MORPHOLOGY "femorphology", FE_OFFSET "feoffset", FE_POINT "fepointlight",
    FE_SPECULAR "fespecularlighting", FE_SPOT "fespotlight", FE_TILE "fetile", FE_NOISE "feturbulence",
}

struct Table {
    names: Vec<&'static str>,
    by_text: HashMap<&'static str, u32, Quick>,
}

static TABLE: LazyLock<RwLock<Table>> = LazyLock::new(|| RwLock::new(Table { names: KNOWN.to_vec(), by_text: KNOWN.iter().enumerate().map(|(i, s)| (*s, i as u32)).collect() }));

impl Name {
    /// Whether it is the tag of a part of a drawing: HTML has none of these in a page.
    pub fn is_ink(self) -> bool {
        (PATH.0..=FE_NOISE.0).contains(&self.0)
    }
    /// The name written so. A new one is kept until the app ends: a document has few different ones.
    pub fn of(s: &str) -> Name {
        if let Some(i) = TABLE.read().expect("the table is whole").by_text.get(s) {
            return Name(*i);
        }
        let mut t = TABLE.write().expect("the table is whole");
        if let Some(i) = t.by_text.get(s) {
            return Name(*i);
        }
        let i = t.names.len() as u32;
        let s: &'static str = Box::leak(s.into());
        t.names.push(s);
        t.by_text.insert(s, i);
        Name(i)
    }
    /// The same for a tag, whatever its capitals.
    pub(crate) fn of_tag(s: &str) -> Name {
        if s.bytes().any(|b| b.is_ascii_uppercase()) { Name::of(&s.to_ascii_lowercase()) } else { Name::of(s) }
    }
    pub fn text(self) -> &'static str {
        match KNOWN.get(self.0 as usize) {
            Some(s) => s,
            None => TABLE.read().expect("the table is whole").names[self.0 as usize],
        }
    }
}

impl std::fmt::Debug for Name {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(self.text())
    }
}
