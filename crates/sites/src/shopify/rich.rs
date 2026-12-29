// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The formatted text of Shopify's added fields: a tree in JSON there, HTML for whoever edits it here.
use super::super::one_line;
use serde_json::{Value as Json, json};

/// Its HTML. What is no such tree gives nothing, and is then left alone.
pub fn html(raw: &str) -> Option<String> {
    let v: Json = serde_json::from_str(raw).ok()?;
    let mut out = String::new();
    (v["type"] == "root").then_some(())?;
    inner(&v, &mut out, 0)?;
    Some(out)
}
fn inner(v: &Json, out: &mut String, deep: usize) -> Option<()> {
    if deep > 50 {
        return None;
    }
    v["children"].as_array().into_iter().flatten().try_for_each(|c| node(c, out, deep + 1))
}
fn node(v: &Json, out: &mut String, deep: usize) -> Option<()> {
    let mut tag = |name: &str, more: &str| {
        out.push_str(&format!("<{name}{more}>"));
        inner(v, out, deep)?;
        out.push_str(&format!("</{name}>"));
        Some(())
    };
    match v["type"].as_str()? {
        "paragraph" => tag("p", ""),
        "heading" => tag(&format!("h{}", v["level"].as_u64().filter(|l| (1..=6).contains(l))?), ""),
        "list" => tag(if v["listType"] == "ordered" { "ol" } else { "ul" }, ""),
        "list-item" => tag("li", ""),
        "link" => {
            let more: String = [("href", "url"), ("title", "title"), ("target", "target")].iter().filter_map(|(a, k)| Some(format!(" {a}=\"{}\"", safe(v[k].as_str()?)))).collect();
            tag("a", &more)
        }
        "text" => {
            let (b, i) = (v["bold"] == true, v["italic"] == true);
            out.push_str(if b { "<strong>" } else { "" });
            out.push_str(if i { "<em>" } else { "" });
            out.push_str(&safe(v["value"].as_str()?).replace('\n', "<br>"));
            out.push_str(if i { "</em>" } else { "" });
            out.push_str(if b { "</strong>" } else { "" });
            Some(())
        }
        _ => None,
    }
}
fn safe(s: &str) -> String {
    s.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;").replace('"', "&quot;")
}

/// The tree of some HTML; nothing when it holds what such a field cannot: a picture, a table.
pub fn tree(html: &str) -> Option<String> {
    // What is open: its element, and what is in it so far.
    let mut open: Vec<(String, Json)> = vec![(String::new(), json!({ "type": "root", "children": [] }))];
    let (mut bold, mut italic) = (0usize, 0usize);
    let mut rest = html;
    while !rest.is_empty() {
        let (words, tag) = rest.split_at(rest.find('<').unwrap_or(rest.len()));
        say(&mut open, words, bold > 0, italic > 0);
        let Some(end) = tag.find('>') else {
            // A `<` that begins nothing is refused rather than lost.
            if tag.is_empty() { break } else { return None }
        };
        rest = &tag[end + 1..];
        let inside = tag[1..end].trim_end_matches('/').trim();
        let (closes, inside) = inside.strip_prefix('/').map_or((false, inside), |i| (true, i));
        let (name, more) = inside.split_once(char::is_whitespace).unwrap_or((inside, ""));
        let name = name.to_ascii_lowercase();
        let count = |n: usize| if closes { n.saturating_sub(1) } else { n + 1 };
        match name.as_str() {
            "b" | "strong" => bold = count(bold),
            "i" | "em" => italic = count(italic),
            "span" => {}
            "br" => say_raw(&mut open, "\n", bold > 0, italic > 0),
            "p" | "h1" | "h2" | "h3" | "h4" | "h5" | "h6" | "ul" | "ol" | "li" | "a" if closes => {
                if !open.iter().any(|o| o.0 == name) {
                    continue;
                }
                // Words outside of any paragraph were given one, which ends with what holds it.
                while open.len() > 1 && open.last().is_some_and(|o| o.0 != name) {
                    shut(&mut open)
                }
                shut(&mut open)
            }
            "a" => {
                let mut v = json!({ "type": "link", "url": attribute(more, "href")?, "children": [] });
                for k in ["title", "target"] {
                    if let Some(a) = attribute(more, k) {
                        v[k] = json!(a)
                    }
                }
                holds(&mut open);
                open.push((name, v))
            }
            "li" => {
                if !open.last().is_some_and(|o| o.1["type"] == "list") {
                    return None;
                }
                open.push((name, json!({ "type": "list-item", "children": [] })))
            }
            "p" | "h1" | "h2" | "h3" | "h4" | "h5" | "h6" | "ul" | "ol" => {
                // Editors put a paragraph in each line of a list: it is the line.
                if name == "p" && open.last().is_some_and(|o| o.0 == "li") {
                    continue;
                }
                // An open paragraph ends where another begins; a list can be inside another.
                while open.last().is_some_and(|o| matches!(o.1["type"].as_str(), Some("paragraph" | "heading" | "link"))) {
                    shut(&mut open)
                }
                let v = match name.as_str() {
                    "p" => json!({ "type": "paragraph", "children": [] }),
                    "ul" => json!({ "type": "list", "listType": "unordered", "children": [] }),
                    "ol" => json!({ "type": "list", "listType": "ordered", "children": [] }),
                    h => json!({ "type": "heading", "level": h[1..].parse::<u8>().ok()?, "children": [] }),
                };
                open.push((name, v))
            }
            _ => return None,
        }
    }
    while open.len() > 1 {
        shut(&mut open)
    }
    Some(open.pop()?.1.to_string())
}
fn attribute(all: &str, name: &str) -> Option<String> {
    let at = all.split(&format!("{name}=")).nth(1)?;
    let sign = at.chars().next().filter(|c| matches!(c, '"' | '\''))?;
    Some(one_line(at[1..].split(sign).next()?))
}
fn shut(open: &mut Vec<(String, Json)>) {
    if open.len() > 1
        && let Some((_, v)) = open.pop() {
            put(open, v)
        }
}
fn put(open: &mut [(String, Json)], v: Json) {
    if let Some(all) = open.last_mut().and_then(|o| o.1["children"].as_array_mut()) {
        all.push(v)
    }
}
/// Words and links are in a paragraph, a title or a line of a list, never straight in the text.
fn holds(open: &mut Vec<(String, Json)>) {
    if open.len() == 1 {
        open.push(("p".into(), json!({ "type": "paragraph", "children": [] })))
    }
}
fn say(open: &mut Vec<(String, Json)>, words: &str, bold: bool, italic: bool) {
    // Between two paragraphs, or two lines of a list, spaces are only how the HTML is laid out.
    if words.is_empty() || words.trim().is_empty() && (open.len() == 1 || open.last().is_some_and(|o| o.1["type"] == "list")) {
        return;
    }
    let around = |c: Option<char>| if c.is_some_and(char::is_whitespace) { " " } else { "" };
    let said = one_line(words);
    let said = if said.is_empty() { " ".into() } else { format!("{}{said}{}", around(words.chars().next()), around(words.chars().last())) };
    say_raw(open, &said, bold, italic)
}
fn say_raw(open: &mut Vec<(String, Json)>, words: &str, bold: bool, italic: bool) {
    holds(open);
    let mut v = json!({ "type": "text", "value": words });
    for (k, on) in [("bold", bold), ("italic", italic)] {
        if on {
            v[k] = json!(true)
        }
    }
    // One run of words is one piece.
    if let Some(last) = open.last_mut().and_then(|o| o.1["children"].as_array_mut()).and_then(|a| a.last_mut())
        && last["type"] == "text" && last["bold"] == v["bold"] && last["italic"] == v["italic"] {
            last["value"] = json!(format!("{}{words}", last["value"].as_str().unwrap_or_default()));
            return;
        }
    put(open, v)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_text_comes_back_as_it_went() {
        let all = "<h2>Care</h2><p>Wash <strong>cold</strong> &amp; <em>slow</em>, see <a href=\"/care?a=1&amp;b=2\" title=\"Care\">how</a>.<br>Dry flat</p><ul><li>No bleach</li><li><strong><em>Never</em></strong> iron</li></ul><ol><li>One</li></ol>";
        let raw = tree(all).unwrap();
        assert_eq!(html(&raw).unwrap(), all);
        assert_eq!(tree(&html(&raw).unwrap()).unwrap(), raw);
        assert_eq!(html(r#"{"type":"root","children":[]}"#).unwrap(), "");
    }
    #[test]
    fn what_an_editor_writes_is_understood() {
        let to = |h: &str| html(&tree(h).unwrap()).unwrap();
        assert_eq!(to("Hello <b>you</b>"), "<p>Hello <strong>you</strong></p>");
        assert_eq!(to("<p>One</p>\n  <p>Two</p>"), "<p>One</p><p>Two</p>");
        assert_eq!(to("<ul>\n<li><p>A</p></li>\n</ul>"), "<ul><li>A</li></ul>");
        assert_eq!(to("<p>1 &lt; 2</p>"), "<p>1 &lt; 2</p>");
        assert_eq!(to("<p>a<p>b"), "<p>a</p><p>b</p>");
        for no in ["<p>a<img src=x></p>", "<table></table>", "<li>a</li>", "<a>x</a>", "a <b", "<script>x</script>"] {
            assert!(tree(no).is_none(), "{no}")
        }
        assert!(html("words").is_none() && html(r#"{"type":"root","children":[{"type":"video"}]}"#).is_none());
    }
}
