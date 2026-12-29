// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Its icons: a node names one of a set, which pen.dev shows with the font of the set. Here they are
//! drawings that know which icon they are, as those one places in Kalka. One that could not be had stays
//! a text in its font.
use crate::{Pen, each, or};
use kalka_doc::{Id, Name};
use kalka_style::icon::{is_name, redraw};
use serde_json::Value;

/// The mark of an icon until it is drawn.
pub const WAITS: &str = "data-pen-icon";

/// What Iconify may call an icon of a set, the closest first.
fn names(set: &str, icon: &str) -> Vec<String> {
    let icon = icon.trim().replace(['_', ' '], "-").to_lowercase();
    let set = set.to_lowercase();
    let all = match &*set {
        "lucide" | "feather" => vec![format!("{set}:{icon}")],
        "phosphor" => vec![format!("ph:{icon}")],
        _ if set.starts_with("material symbols") => {
            let way = match set.rsplit(' ').next() {
                Some("rounded") => "-rounded",
                Some("sharp") => "-sharp",
                _ => "",
            };
            // Some have no other way to be drawn than filled.
            vec![format!("material-symbols:{icon}-outline{way}"), format!("material-symbols:{icon}{way}"), format!("material-symbols:{icon}")]
        }
        _ => vec![],
    };
    all.into_iter().filter(|n| is_name(n)).collect()
}

impl Pen {
    fn names_of(&self, n: &Value) -> Vec<String> {
        let said = |k: &str| self.plain(&n[k]).as_str().unwrap_or("").to_string();
        let icon = said("iconFontName");
        if icon.is_empty() { vec![] } else { names(or(&said("iconFontFamily"), "Material Symbols Sharp"), &icon) }
    }
    /// All the icons that nodes may show.
    pub fn icons_of(&self, mut todo: Vec<&Value>) -> Vec<String> {
        let mut out = vec![];
        while let Some(n) = todo.pop() {
            out.extend(self.names_of(n));
            todo.extend(each(&n["children"]));
            todo.extend(n["descendants"].as_object().into_iter().flatten().map(|d| d.1))
        }
        out.sort_unstable();
        out.dedup();
        out
    }
    /// The icon a node shows, or changes a layer to: its name, and its drawing.
    pub fn icon(&self, n: &Value) -> Option<(&String, &String)> {
        if n["iconFontName"].is_null() {
            return None;
        }
        self.names_of(n).iter().find_map(|i| self.icons.get_key_value(i))
    }
    /// Draws those among layers just read.
    pub fn draw_icons(&mut self, new: &[Id]) {
        if self.icons.is_empty() {
            return;
        }
        let mark = Name::of(WAITS);
        for top in new {
            for id in self.d.walk(*top).collect::<Vec<_>>() {
                let Some(icon) = self.d.node(id).attr(mark).map(String::from) else { continue };
                self.d.remove_attr(id, mark);
                if let Some(svg) = self.icons.get(&icon) {
                    redraw(&mut self.d, id, &icon, svg);
                }
            }
        }
    }
}
