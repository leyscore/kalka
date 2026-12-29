// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Icons and other small drawings in SVG: only their shapes go to a site, never code, and each tool has its way to write them.
use crate::code::css;
use crate::model::{Edit, New, Picture, What};
use crate::tree::{Tree, attributes};

/// For a tool that has no place for one but its library: each drawing as a picture, in the colour of the words around it.
pub fn as_pictures(edits: &[Edit]) -> Vec<Edit> {
    fn all(new: Vec<New>, color: &str) -> Vec<New> {
        new.into_iter()
            .map(|n| match n {
                New::Box { name, link, style, inner } => {
                    let color = style.get("color").unwrap_or(color).to_string();
                    New::Box { name, link, inner: all(inner, &color), style }
                }
                New::Drawing { svg, style } => match written(&svg, "", false) {
                    Some(svg) => {
                        let color = style.get("color").unwrap_or(color);
                        let mut svg = svg.replace("currentColor", color).replace("currentcolor", color);
                        if !svg.contains("xmlns=") {
                            svg = svg.replacen("<svg", "<svg xmlns=\"http://www.w3.org/2000/svg\"", 1)
                        }
                        New::Picture { picture: Picture::New { name: "icon.svg".into(), bytes: svg.into_bytes() }, alt: String::new(), style }
                    }
                    None => New::Drawing { svg, style },
                },
                n => n,
            })
            .collect()
    }
    let one = |e: &Edit| match &e.what {
        What::Add { new, side } => Edit { what: What::Add { new: all(new.clone(), "#000000"), side: *side }, ..e.clone() },
        _ => e.clone(),
    };
    edits.iter().map(one).collect()
}

const SHAPES: &[&str] = &["svg", "g", "path", "circle", "ellipse", "rect", "line", "polyline", "polygon", "text", "tspan", "defs", "use", "symbol", "clipPath", "mask", "pattern", "linearGradient", "radialGradient", "stop", "title", "desc", "filter", "feGaussianBlur", "feOffset", "feBlend", "feFlood", "feComposite", "feColorMatrix", "feMerge", "feMergeNode"];
/// Names that HTML reads in small letters, and that React wants as they are.
const TALL: &[&str] = &["viewBox", "preserveAspectRatio", "gradientUnits", "gradientTransform", "clipPathUnits", "maskUnits", "maskContentUnits", "patternUnits", "patternTransform", "patternContentUnits", "stdDeviation", "textLength", "lengthAdjust", "spreadMethod", "primitiveUnits", "startOffset", "pathLength"];

fn known(list: &[&'static str], name: &str) -> Option<&'static str> {
    list.iter().copied().find(|t| t.eq_ignore_ascii_case(name))
}
/// The drawing with only its shapes, each name as SVG writes it. Nothing when it holds something else: a script, a page,
/// a picture from elsewhere. `more` is written in its first element, `react` as its code says attributes.
pub fn written(svg: &str, more: &str, react: bool) -> Option<String> {
    let t = Tree::read(svg);
    let [top] = t.all[0].below[..] else { return None };
    if t.all[top].tag != "svg" {
        return None;
    }
    let mut out = String::new();
    one(&t, top, more, react, 0, &mut out)?;
    Some(out)
}
fn one(t: &Tree, n: usize, more: &str, react: bool, deep: usize, out: &mut String) -> Option<()> {
    if deep > 40 {
        return None;
    }
    let node = &t.all[n];
    let tag = known(SHAPES, &node.tag)?;
    out.push('<');
    out.push_str(tag);
    let open = &t.html[node.open.clone()];
    for (name, at) in attributes(open) {
        let low = name.to_ascii_lowercase();
        let value = open[at].trim();
        let words = crate::code::down::plain(value);
        if low.starts_with("on") || low.starts_with("xmlns:") || low == "id" && value.is_empty() {
            continue;
        }
        if low == "href" || low == "xlink:href" {
            if !words.starts_with('#') {
                return None;
            }
            write(out, "href", &words);
            continue;
        }
        if low.starts_with("data-") || low == "class" || !low.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') || low == "style" && n == t.all[0].below[0] {
            continue;
        }
        if words.contains("url(") && !words.replace(['"', '\'', ' '], "").contains("url(#") || words.to_ascii_lowercase().contains("javascript:") {
            return None;
        }
        if low == "style" {
            let all: Vec<css::Said> = css::said(&words, 0..words.len()).into_iter().filter(|d| css::sound(&d.name, &d.value)).collect();
            if react {
                let all: Vec<String> = all.iter().filter(|d| !d.value.contains(['"', '\\'])).map(|d| format!("{}: \"{}\"", camel(&d.name), d.value)).collect();
                out.push_str(&format!(" style={{{{ {} }}}}", all.join(", ")))
            } else {
                write(out, "style", &all.iter().map(|d| format!("{}: {}", d.name, d.value)).collect::<Vec<_>>().join("; "))
            }
            continue;
        }
        let name = known(TALL, &low).map_or(low.clone(), String::from);
        write(out, &if react && !low.starts_with("aria-") { camel(&name) } else { name }, &words)
    }
    if deep == 0 {
        out.push_str(more)
    }
    if node.below.is_empty() && !matches!(tag, "text" | "tspan" | "title" | "desc") {
        out.push_str(&if react { " />".to_string() } else { format!("></{tag}>") });
        return Some(());
    }
    out.push('>');
    let mut at = node.inner.start;
    let say = |out: &mut String, words: &str| {
        let words = crate::code::down::plain(words);
        if matches!(tag, "text" | "tspan" | "title" | "desc") && !words.trim().is_empty() {
            out.push_str(&words.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;").replace('{', "&#123;").replace('}', "&#125;"))
        }
    };
    for b in &node.below {
        say(out, t.html.get(at..t.all[*b].open.start).unwrap_or_default());
        one(t, *b, "", react, deep + 1, out)?;
        at = t.all[*b].end
    }
    say(out, t.html.get(at..node.inner.end).unwrap_or_default());
    out.push_str(&format!("</{tag}>"));
    Some(())
}
fn write(out: &mut String, name: &str, value: &str) {
    out.push_str(&format!(" {name}=\"{}\"", value.replace('&', "&amp;").replace('"', "&quot;").replace('<', "&lt;").replace('{', "&#123;")))
}
fn camel(name: &str) -> String {
    let mut parts = name.split('-');
    let first = parts.next().unwrap_or_default().to_string();
    parts.fold(first, |a, p| a + &p[..1.min(p.len())].to_uppercase() + p.get(1..).unwrap_or_default())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_shapes_of_a_drawing_are_written() {
        let svg = "<svg xmlns=\"http://www.w3.org/2000/svg\" viewbox=\"0 0 2 2\" style=\"width: 20px\" class=\"a\" onload=\"x()\"><path d=\"M0 0h2\" stroke-width=\"2\" style=\"fill: red\"/><lineargradient id=\"g\" gradientunits=\"userSpaceOnUse\"></lineargradient><title>A {b}</title></svg>";
        assert_eq!(written(svg, " class=\"k\"", false).unwrap(), "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 2 2\" class=\"k\"><path d=\"M0 0h2\" stroke-width=\"2\" style=\"fill: red\"></path><linearGradient id=\"g\" gradientUnits=\"userSpaceOnUse\"></linearGradient><title>A &#123;b&#125;</title></svg>");
        assert_eq!(written(svg, "", true).unwrap(), "<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 2 2\"><path d=\"M0 0h2\" strokeWidth=\"2\" style={{ fill: \"red\" }} /><linearGradient id=\"g\" gradientUnits=\"userSpaceOnUse\" /><title>A &#123;b&#125;</title></svg>");
        for no in ["<svg><script>x</script></svg>", "<svg><image href=\"https://a.b/c.png\"/></svg>", "<svg><use href=\"https://a.b/c.svg#x\"/></svg>", "<svg><foreignObject><p>x</p></foreignObject></svg>", "<p>x</p>", "<svg></svg><svg></svg>", "<svg><path fill=\"url(https://a.b)\"/></svg>"] {
            assert!(written(no, "", false).is_none(), "{no}")
        }
    }
}
