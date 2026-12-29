// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! A piece of design as a section of the theme: a file of its own, with a setting for each of its words, pictures and
//! links, so that it is changed afterwards as any other section, here or in the editor of Shopify.
use super::theme::{SHOP_IMAGE, clean};
use crate::model::{Dress, New, Picture, Size, State};
use crate::{plain, s};
use serde_json::{Map, Value as Json, json};

/// The longest name Shopify takes for a section.
const NAMED: usize = 25;

/// The file, and what its settings hold.
pub struct Made {
    pub liquid: String,
    pub settings: Json,
}
struct Making {
    rules: Vec<Json>,
    holds: Map<String, Json>,
    css: String,
    count: usize,
}
/// Nothing when a style could end the sheet it is in. The pictures are those of the library by now.
pub fn section(new: &[New]) -> Option<Made> {
    let mut m = Making { rules: vec![], holds: Map::new(), css: String::new(), count: 0 };
    let mut body = String::new();
    for n in new {
        m.one(n, &mut body)?
    }
    let name = new.iter().find_map(|n| match n {
        New::Box { name, .. } if !name.trim().is_empty() => Some(name.trim().chars().take(NAMED).collect::<String>()),
        _ => None,
    });
    let schema = json!({ "name": name.unwrap_or_else(|| "Kalka".into()), "settings": m.rules });
    let text = serde_json::to_string_pretty(&schema).unwrap_or_default().replace("{%", "{ %").replace("{{", "{ {");
    let css = m.css;
    Some(Made { liquid: format!("<style>\n{css}</style>\n{body}{{% schema %}}\n{text}\n{{% endschema %}}\n"), settings: Json::Object(m.holds) })
}
impl Making {
    /// A setting, as the code writes what it holds.
    fn holds(&mut self, kind: &str, label: &str, v: Json) -> String {
        let id = format!("{}_{}", label.to_lowercase(), 1 + self.rules.iter().filter(|r| r["label"] == label).count());
        self.rules.push(json!({ "type": kind, "id": id, "label": label }));
        self.holds.insert(id.clone(), v);
        format!("section.settings.{id}")
    }
    /// A class of its own, with this style.
    fn class(&mut self, style: &Dress) -> Option<String> {
        self.count += 1;
        let c = format!("k{}", self.count);
        let base = (Size::All, State::Always, style.base.clone());
        for (size, state, look) in std::iter::once(&base).chain(&style.looks) {
            let mut all = String::new();
            for (k, v) in look.iter().filter(|s| !s.1.is_empty()) {
                if !clean(k, v) || v.contains("%}") {
                    return None;
                }
                all += &format!("{k}: {v}; ")
            }
            if all.is_empty() && !std::ptr::eq(look, &base.2) {
                continue;
            }
            let (before, after) = super::theme::only(*size);
            self.css += &format!("{before}#shopify-section-{{{{ section.id }}}} .{c}{} {{ {all}}}{after}\n", super::theme::sign(*state));
        }
        Some(c)
    }
    fn one(&mut self, n: &New, out: &mut String) -> Option<()> {
        match n {
            New::Box { style, inner, link, .. } => {
                let c = self.class(style)?;
                let tag = if link.is_empty() { "div" } else { "a" };
                let to = if link.is_empty() { String::new() } else { format!(" href=\"{{{{ {} }}}}\"", self.holds("url", "Link", json!(link))) };
                out.push_str(&format!("<{tag} class=\"{c}\"{to}>\n"));
                for n in inner {
                    self.one(n, out)?
                }
                out.push_str(&format!("</{tag}>\n"))
            }
            New::Drawing { svg, style } => {
                let c = self.class(style)?;
                // Two braces are a sign of Shopify's.
                let svg = crate::drawing::written(svg, &format!(" class=\"{c}\""), false).filter(|s| !s.contains(['{', '}']))?;
                out.push_str(&svg);
                out.push('\n')
            }
            New::Words { level: 0, html, style } => {
                let c = self.class(style)?;
                let t = html.trim_start();
                let html = if ["<p", "<ul", "<ol"].iter().any(|b| t.starts_with(b)) { html.clone() } else { format!("<p>{html}</p>") };
                let at = self.holds("richtext", "Text", json!(html));
                out.push_str(&format!("<div class=\"{c}\">{{{{ {at} }}}}</div>\n"))
            }
            New::Words { level, html, style } => {
                let (c, h) = (self.class(style)?, (*level).min(6));
                let at = self.holds("inline_richtext", "Title", json!(html));
                out.push_str(&format!("<h{h} class=\"{c}\">{{{{ {at} }}}}</h{h}>\n"))
            }
            New::Picture { picture: Picture::There(p), style, .. } => {
                let c = self.class(style)?;
                let at = self.holds("image_picker", "Picture", json!(super::theme::filed(p)));
                out.push_str(&format!("<img class=\"{c}\" src=\"{{{{ {at} | image_url: width: 2400 }}}}\" alt=\"{{{{ {at}.alt | escape }}}}\" loading=\"lazy\">\n"))
            }
            New::Picture { .. } => return None,
            New::Button { html, link, style } => {
                let c = self.class(style)?;
                let words = self.holds("text", "Button", json!(plain(html)));
                let to = self.holds("url", "Link", json!(link));
                out.push_str(&format!("<a class=\"{c}\" href=\"{{{{ {to} }}}}\">{{{{ {words} }}}}</a>\n"))
            }
        }
        Some(())
    }
}
/// How such a file draws with these settings, as Shopify will: it only has the few signs written above. `site` is where
/// the pictures of the library are.
pub fn drawn(liquid: &str, id: &str, settings: &Json, site: &str) -> String {
    let body = liquid.split("{% schema %}").next().unwrap_or_default();
    let mut out = format!("<div id=\"shopify-section-{id}\" class=\"shopify-section\">");
    let mut rest = body;
    while let Some((a, b)) = rest.split_once("{{") {
        out += a;
        let Some((sign, after)) = b.split_once("}}") else { break };
        rest = after;
        let sign = sign.trim();
        if sign == "section.id" {
            out += id;
            continue;
        }
        let (at, filter) = sign.split_once('|').map_or((sign, ""), |(a, f)| (a.trim(), f.trim()));
        let key = at.trim_start_matches("section.settings.");
        let v = s(&settings[key]);
        if filter.starts_with("image_url") {
            out += &super::marks::quoted(&format!("{}/cdn/shop/files/{}", site.trim_end_matches('/'), v.trim_start_matches(SHOP_IMAGE)))
        } else if !key.ends_with(".alt") {
            out += &if key.starts_with("button") || key.starts_with("link") { super::marks::quoted(&v) } else { v }
        }
    }
    out + rest + "</div>"
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::model::There;

    #[test]
    fn a_design_becomes_a_section_with_its_settings() {
        let style = |k: &str, v: &str| vec![(k.to_string(), v.to_string())];
        let new = [New::Box {
            name: "A quite long name for a hero section".into(),
            link: String::new(), style: style("padding", "40px").into(),
            inner: vec![
                New::Words { level: 2, html: "Warm <strong>feet</strong>".into(), style: style("color", "#111").into() },
                New::Words { level: 0, html: "All winter.".into(), style: vec![].into() },
                New::Picture { picture: Picture::There(There { address: "https://a.b/cdn/shop/files/side.png?v=1".into(), ..There::default() }), alt: String::new(), style: vec![].into() },
                New::Button { html: "See <b>all</b>".into(), link: "/collections/all".into(), style: vec![].into() },
            ],
        }];
        let m = section(&new).unwrap();
        assert_eq!(m.settings, json!({ "title_1": "Warm <strong>feet</strong>", "text_1": "<p>All winter.</p>", "picture_1": "shopify://shop_images/side.png", "button_1": "See all", "link_1": "/collections/all" }));
        let html = drawn(&m.liquid, "template--0__x", &m.settings, "https://a.b");
        for has in ["#shopify-section-template--0__x .k2 { color: #111; }", "<h2 class=\"k2\">Warm <strong>feet</strong></h2>", "src=\"https://a.b/cdn/shop/files/side.png\"", "href=\"/collections/all\">See all</a>"] {
            assert!(html.contains(has), "{has}\n{html}")
        }
        assert!(!html.contains("{{") && !html.contains("schema"), "{html}");
        // What would write code in the theme is refused.
        for bad in ["red; } body { display: none", "url({{ shop.name }})", "</style>"] {
            assert!(section(&[New::Words { level: 1, html: String::new(), style: style("color", bad).into() }]).is_none(), "{bad}")
        }
    }
}
