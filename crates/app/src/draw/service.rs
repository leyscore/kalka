// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The services that draw from words, with the person's own key: what each is asked and how it answers.
use kalka_agent::base64;
use kalka_net::{Ask, Net};
use serde_json::{Value, json};
use std::time::Duration;

/// The largest drawing taken, and the largest picture given.
const MOST: usize = 40 << 20;
const MOST_GIVEN: usize = 5 << 20;
/// The same for a picture that is worked on.
pub(super) const MOST_WORKED: usize = 10 << 20;
/// Some think for minutes before a word.
const PATIENCE: Duration = Duration::from_secs(300);

#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug)]
pub enum Kind {
    Image,
    Svg,
}

/// The shapes a picture is asked in, with sides of about a megapixel that every service takes.
pub const SHAPES: [(&str, u32, u32); 5] = [("1:1", 1024, 1024), ("4:3", 1152, 864), ("3:4", 864, 1152), ("16:9", 1536, 864), ("9:16", 864, 1536)];
pub type Shape = (&'static str, u32, u32);

/// The one that loses the least when it covers a place.
pub fn nearest(w: f32, h: f32) -> Shape {
    let want = (w.max(1.0) / h.max(1.0)).ln();
    let far = |s: &Shape| ((s.1 as f32 / s.2 as f32).ln() - want).abs();
    SHAPES.into_iter().min_by(|a, b| far(a).total_cmp(&far(b))).unwrap_or(SHAPES[0])
}

/// What the request says beside the prompt.
#[derive(Clone, Copy, PartialEq, Debug)]
enum How {
    /// The proportions; and the size too, for one that would draw larger, for more.
    Ratio,
    RatioSmall,
    Pixels,
    Nothing,
}

/// A model at a service. A model can be at several: the first for which there is a key is asked.
#[derive(Clone, Copy, Debug)]
pub struct Offer {
    /// What the settings keep.
    pub id: &'static str,
    pub name: &'static str,
    /// The service, which is also the name of its key.
    pub by: &'static str,
    model: &'static str,
    how: How,
}
const fn o(id: &'static str, name: &'static str, by: &'static str, model: &'static str, how: How) -> Offer {
    Offer { id, name, by, model, how }
}
/// The one that takes no key: the person's own Codex draws, on their subscription.
pub const CODEX: &str = "codex";
pub const CHATGPT: &str = "chatgpt";
const IMAGES: &[Offer] = &[
    o("nano-banana-3", "Nano Banana 3", "openrouter", "google/gemini-nano-banana-3", How::Ratio),
    o("nano-banana-3", "Nano Banana 3", "fal", "google/nano-banana-3", How::Ratio),
    o("gpt-image-2.6-sunburst", "GPT Image 2.6 Sunburst", "openrouter", "openai/gpt-image-2.6-sunburst", How::Ratio),
    o("gpt-image-2.6-sunburst", "GPT Image 2.6 Sunburst", "fal", "openai/gpt-image-2.6/sunburst/text-to-image", How::Pixels),
    o("seedream-5.5", "Seedream 5.5", "openrouter", "bytedance-seed/seedream-5-5", How::RatioSmall),
    o("seedream-5.5", "Seedream 5.5", "fal", "bytedance/seedream/v5.5/text-to-image", How::Pixels),
    o("flux-3-klein", "FLUX.3 Klein", "openrouter", "black-forest-labs/flux-3-image-klein", How::Ratio),
    o("flux-3-klein", "FLUX.3 Klein", "fal", "blackforestlabs/flux-3/klein/text-to-image", How::Pixels),
    o("recraft-v4.1", "Recraft V4.1", "recraft", "recraftv4_1", How::Ratio),
    o("recraft-v4.1", "Recraft V4.1", "openrouter", "recraft/recraft-v4.1", How::Ratio),
    o("recraft-v4.1-flash-v2", "Recraft V4.1 Flash V2", "recraft", "recraftv4_1_flash_v2", How::Ratio),
    o("recraft-v4.1-flash-v2", "Recraft V4.1 Flash V2", "openrouter", "recraft/recraft-v4.1-flash-v2", How::Ratio),
    // The last: slower than the others, and it takes from what the person has left to chat with.
    o(CHATGPT, "ChatGPT", CODEX, "", How::Ratio),
];
const SVGS: &[Offer] = &[
    o("arrow-2.5", "Arrow 2.5", "quiver", "arrow-2.5", How::Nothing),
    o("arrow-2.5-telos", "Arrow 2.5 Telos", "quiver", "arrow-2.5-telos", How::Nothing),
    o("recraft-v4.1-vector", "Recraft V4.1 Vector", "recraft", "recraftv4_1_vector", How::Nothing),
    o("recraft-v4.1-vector", "Recraft V4.1 Vector", "openrouter", "recraft/recraft-v4.1-vector", How::Nothing),
    o("recraft-v4.1-pro-vector", "Recraft V4.1 Pro Vector", "recraft", "recraftv4_1_pro_vector", How::Nothing),
    o("recraft-v4.1-pro-vector", "Recraft V4.1 Pro Vector", "openrouter", "recraft/recraft-v4.1-pro-vector", How::Nothing),
    o("ideogram-vector", "Ideogram Vector", "fal", "ideogram/vector/text-to-vector", How::Nothing),
];
/// Those that turn a picture into shapes.
pub const TRACERS: [&str; 3] = ["recraft", "fal", "quiver"];

/// Who draws: the model the person chose when they have its service, else the first they have. `has` says it of a
/// key by its name, and of `CODEX`.
pub fn who(kind: Kind, chosen: &str, has: impl Fn(&str) -> bool) -> Option<Offer> {
    let all = if kind == Kind::Image { IMAGES } else { SVGS };
    let can = || all.iter().filter(|o| has(o.by));
    can().find(|o| o.id == chosen).or_else(|| can().next()).copied()
}
/// The same for a drawing that starts from pictures, which not all of them look at.
pub fn who_after(chosen: &str, has: impl Fn(&str) -> bool) -> Option<Offer> {
    let can = || IMAGES.iter().filter(|o| !o.id.starts_with("recraft") && has(o.by));
    can().find(|o| o.id == chosen).or_else(|| can().next()).copied()
}
/// All the services that can, the usual one first.
pub fn all(kind: Kind) -> Vec<&'static str> {
    if kind == Kind::Image { vec!["openrouter", "fal", "recraft"] } else { vec!["quiver", "recraft", "openrouter", "fal"] }
}
/// The services a model is at, the first asked first.
pub fn services_of(kind: Kind, model: &str) -> impl Iterator<Item = &'static str> {
    let all = if kind == Kind::Image { IMAGES } else { SVGS };
    all.iter().filter(move |o| o.id == model).map(|o| o.by)
}
pub fn who_traces(chosen: &str, has: impl Fn(&str) -> bool) -> Option<&'static str> {
    TRACERS.into_iter().find(|t| *t == chosen && has(t)).or_else(|| TRACERS.into_iter().find(|t| has(t)))
}
pub fn service_name(by: &str) -> &'static str {
    match by {
        "openrouter" => "OpenRouter",
        "fal" => "fal.ai",
        "recraft" => "Recraft",
        CODEX => "Codex",
        _ => "Quiver",
    }
}

/// Where the services are; a test has its own.
fn base(by: &str, stand_in: &str) -> String {
    match by {
        _ if !stand_in.is_empty() => stand_in.to_string(),
        "openrouter" => "https://openrouter.ai/api/v1".into(),
        "fal" => "https://fal.run".into(),
        "recraft" => "https://external.api.recraft.ai/v1".into(),
        _ => "https://api.quiver.ai/v1".into(),
    }
}
/// Its files come from there: an answer cannot send the app anywhere else.
fn is_from(by: &str, address: &str) -> bool {
    let of: &[&str] = match by {
        "fal" => &["fal.media", "fal.run", "fal.ai"],
        "recraft" => &["recraft.ai"],
        "quiver" => &["quiver.ai"],
        _ => &[],
    };
    let Some(rest) = address.strip_prefix("https://") else { return false };
    let host = rest.split(['/', '?', '#', '\\']).next().unwrap_or("").to_ascii_lowercase();
    of.iter().any(|d| host.strip_suffix(d).is_some_and(|before| before.is_empty() || before.ends_with('.') && !before.contains(['@', ':'])))
}

/// `after` are the pictures it starts from, as `data:` addresses.
fn body(o: &Offer, prompt: &str, shape: Shape, after: &[String]) -> (String, Value) {
    let mut b = json!({ "prompt": prompt });
    match o.how {
        How::Nothing => {}
        // Recraft takes the proportions for a size.
        _ if o.by == "recraft" => (b["size"], b["image_format"]) = (shape.0.into(), "png".into()),
        How::Pixels => b["image_size"] = json!({ "width": shape.1, "height": shape.2 }),
        How::Ratio => b["aspect_ratio"] = shape.0.into(),
        How::RatioSmall => (b["aspect_ratio"], b["resolution"]) = (shape.0.into(), "1K".into()),
    }
    let path = match o.by {
        "openrouter" => {
            if !after.is_empty() {
                b["input_references"] = references(after)
            }
            "images".into()
        }
        "recraft" if o.how == How::Nothing => "images/generations/vector".into(),
        "recraft" => "images/generations".into(),
        "quiver" => "svgs/generations".into(),
        _ => {
            if o.how != How::Nothing {
                b["output_format"] = "png".into()
            }
            if !after.is_empty() {
                b["image_urls"] = after.into();
                return (beside(o.model), b);
            }
            return (o.model.into(), b);
        }
    };
    b["model"] = o.model.into();
    (path, b)
}

fn references(all: &[String]) -> Value {
    all.iter().map(|u| json!({ "type": "image_url", "image_url": { "url": u } })).collect()
}
/// At fal, a model that also starts from pictures does it at another address.
fn beside(model: &str) -> String {
    match model.strip_suffix("/text-to-image") {
        Some(m) if m.starts_with("blackforestlabs/") => format!("{m}/edit-image"),
        m => format!("{}/edit", m.unwrap_or(model)),
    }
}
fn data(bytes: &[u8]) -> String {
    let kind = image::guess_format(bytes).map_or("image/png", |f| f.to_mime_type());
    format!("data:{kind};base64,{}", base64(bytes))
}

/// The work of a thread: a drawing from words, and from pictures. The error is for the person.
#[allow(clippy::too_many_arguments)]
pub fn draw(net: &Net, o: &Offer, key: &str, prompt: &str, shape: Shape, after: &[impl AsRef<[u8]>], stand_in: &str) -> Result<Vec<u8>, String> {
    let after: Vec<String> = after.iter().map(|b| data(b.as_ref())).collect();
    let (path, b) = body(o, prompt, shape, &after);
    fetch(net, o.by, key, Ask::post(format!("{}/{path}", base(o.by, stand_in))).json(&b), stand_in)
}
/// A PNG drawn again as SVG.
pub fn trace(net: &Net, by: &str, key: &str, png: &[u8], stand_in: &str) -> Result<Vec<u8>, String> {
    if png.len() > MOST_GIVEN {
        return Err(crate::t("This image is too large").into());
    }
    let at = base(by, stand_in);
    let ask = match by {
        "recraft" => {
            let (kind, body) = crate::form::form(&[], "image.png", "image/png", png);
            Ask::post(format!("{at}/images/vectorize")).body(&kind, body)
        }
        "fal" => Ask::post(format!("{at}/fal-ai/recraft/vectorize")).json(&json!({ "image_url": format!("data:image/png;base64,{}", base64(png)) })),
        _ => Ask::post(format!("{at}/svgs/vectorizations")).json(&json!({ "model": "arrow-2.5", "image": { "base64": base64(png) } })),
    };
    fetch(net, by, key, ask, stand_in)
}

/// Only the subject of a picture is left: a PNG or a WebP that lets through the rest.
pub fn cut(net: &Net, by: &str, key: &str, picture: &[u8], stand_in: &str) -> Result<Vec<u8>, String> {
    let at = base(by, stand_in);
    let ask = match by {
        "recraft" => {
            let kind = image::guess_format(picture).unwrap_or(image::ImageFormat::Png);
            let name = format!("image.{}", kind.extensions_str().first().unwrap_or(&"png"));
            let (kind, body) = crate::form::form(&[], &name, kind.to_mime_type(), picture);
            Ask::post(format!("{at}/images/removeBackground")).body(&kind, body)
        }
        _ => Ask::post(format!("{at}/fal-ai/bria/background/remove")).json(&json!({ "image_url": data(picture) })),
    };
    fetch(net, by, key, ask, stand_in)
}
/// More pixels: `by` times wider and higher.
pub fn enlarge(net: &Net, key: &str, picture: &[u8], by: u8, png: bool, stand_in: &str) -> Result<Vec<u8>, String> {
    let ask = json!({ "image_url": data(picture), "upscale_mode": "factor", "upscale_factor": by, "output_format": if png { "png" } else { "jpg" } });
    fetch(net, "fal", key, Ask::post(format!("{}/fal-ai/seedvr/upscale/image", base("fal", stand_in))).json(&ask), stand_in)
}
/// What is white in `mask` becomes what the words say; without words, what is around it. The rest of what comes
/// is not to be trusted: some models draw the whole picture again.
#[allow(clippy::too_many_arguments)]
pub fn repaint(net: &Net, by: &str, key: &str, picture: &[u8], mask: &[u8], ratio: &str, words: &str, stand_in: &str) -> Result<Vec<u8>, String> {
    let (at, picture, mask) = (base(by, stand_in), data(picture), data(mask));
    let into = |only: &str| if words.is_empty() {
        format!("{only} Take away what is there, with its shadow and its reflection, and carry on what is around it, as if it had never been there.")
    } else {
        format!("{only} Put this there, in the light, the perspective and the grain of the picture: {words}")
    };
    let ask = match by {
        "openrouter" => {
            let words = into("Edit the first picture. The second one is its mask: change only what is under the white part. All the rest stays as it is, in the same place and the same framing.");
            Ask::post(format!("{at}/images")).json(&json!({ "model": "google/gemini-nano-banana-3", "prompt": words, "aspect_ratio": ratio, "input_references": references(&[picture, mask]) }))
        }
        _ if words.is_empty() => Ask::post(format!("{at}/fal-ai/bria/eraser")).json(&json!({ "image_url": picture, "mask_url": mask, "mask_type": "manual" })),
        _ => Ask::post(format!("{at}/google/nano-banana-3/edit")).json(&json!({ "prompt": into("Change only the masked part."), "image_urls": [picture], "mask_url": mask, "output_format": "png" })),
    };
    fetch(net, by, key, ask, stand_in)
}

fn fetch(net: &Net, by: &str, key: &str, ask: Ask, stand_in: &str) -> Result<Vec<u8>, String> {
    let word = if by == "fal" { "Key" } else { "Bearer" };
    let said = |e: kalka_net::Error| e.to_string();
    let answer = net.send(ask.secret("authorization", format!("{word} {key}")).silence(PATIENCE)).and_then(|a| a.good()).and_then(|a| a.bytes(MOST * 2)).map_err(said)?;
    let v: Value = serde_json::from_slice(&answer).unwrap_or_default();
    let not = || crate::words::say("{0} answered without a drawing.", &[&service_name(by)]);
    match found(&v).ok_or_else(not)? {
        Drawing::File(b) => Ok(b),
        Drawing::At(u) if is_from(by, &u) || !stand_in.is_empty() && u.starts_with(stand_in) => net.send(Ask::get(u)).and_then(|a| a.good()).and_then(|a| a.bytes(MOST)).map_err(said),
        Drawing::At(_) => Err(not()),
    }
}

enum Drawing {
    File(Vec<u8>),
    At(String),
}
/// The first drawing of an answer: each service words it its own way.
fn found(v: &Value) -> Option<Drawing> {
    let one = |v: &Value| {
        let text = |k: &str| v[k].as_str().filter(|s| !s.is_empty());
        text("svg").map(|s| Drawing::File(s.into())).or_else(|| text("b64_json").and_then(plain).map(Drawing::File)).or_else(|| text("url").map(|u| Drawing::At(u.into())))
    };
    one(&v["image"]).or_else(|| one(&v["data"][0])).or_else(|| one(&v["images"][0])).or_else(|| one(&v["data"]["images"][0])).or_else(|| one(v))
}
/// The bytes of base64, with or without what a `data:` address begins with.
fn plain(s: &str) -> Option<Vec<u8>> {
    let s = if s.starts_with("data:") { s.split_once(',')?.1 } else { s };
    let (mut out, mut held, mut bits) = (Vec::with_capacity(s.len() / 4 * 3), 0u32, 0);
    for b in s.bytes() {
        let n = match b {
            b'A'..=b'Z' => b - b'A',
            b'a'..=b'z' => b - b'a' + 26,
            b'0'..=b'9' => b - b'0' + 52,
            b'+' | b'-' => 62,
            b'/' | b'_' => 63,
            b'=' | b'\n' | b'\r' => continue,
            _ => return None,
        };
        (held, bits) = (held << 6 | n as u32, bits + 6);
        if bits >= 8 {
            bits -= 8;
            out.push((held >> bits) as u8);
            held &= (1 << bits) - 1
        }
    }
    Some(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn each_service_is_asked_in_its_words() {
        let ask = |id: &str, by: &str, kind| {
            let o = who(kind, id, |k| k == by).unwrap();
            assert_eq!((o.id, o.by), (id, by));
            body(&o, "A \"red\" boat", SHAPES[3], &[])
        };
        let (path, b) = ask("nano-banana-3", "openrouter", Kind::Image);
        assert_eq!((path.as_str(), b), ("images", json!({ "model": "google/gemini-nano-banana-3", "prompt": "A \"red\" boat", "aspect_ratio": "16:9" })));
        let (path, b) = ask("flux-3-klein", "fal", Kind::Image);
        assert_eq!((path.as_str(), b), ("blackforestlabs/flux-3/klein/text-to-image", json!({ "prompt": "A \"red\" boat", "image_size": { "width": 1536, "height": 864 }, "output_format": "png" })));
        assert_eq!(ask("recraft-v4.1", "recraft", Kind::Image).1["size"], "16:9");
        assert_eq!(ask("recraft-v4.1-vector", "recraft", Kind::Svg).0, "images/generations/vector");
        // From pictures, each its own way; one that looks at none leaves it to another.
        let after = |id: &str, by: &str| body(&who_after(id, |k| k == by).unwrap(), "x", SHAPES[0], &["data:a".into()]);
        assert_eq!(after("recraft-v4.1", "openrouter").1["input_references"], json!([{ "type": "image_url", "image_url": { "url": "data:a" } }]));
        for (id, path) in [("nano-banana-3", "google/nano-banana-3/edit"), ("gpt-image-2.6-sunburst", "openai/gpt-image-2.6/sunburst/edit"), ("seedream-5.5", "bytedance/seedream/v5.5/edit"), ("flux-3-klein", "blackforestlabs/flux-3/klein/edit-image")] {
            let (p, b) = after(id, "fal");
            assert_eq!((p.as_str(), &b["image_urls"]), (path, &json!(["data:a"])))
        }
        assert!(who_after("recraft-v4.1", |k| k == "recraft").is_none());
        // Without a key for the one that was chosen, another draws.
        assert_eq!(who(Kind::Svg, "arrow-2.5", |k| k == "fal").unwrap().id, "ideogram-vector");
        assert!(who(Kind::Image, CHATGPT, |_| false).is_none());
        // The subscription draws when there is no key, or when it was chosen.
        let by = |chosen: &str, has: &[&str]| who(Kind::Image, chosen, |k| has.contains(&k)).unwrap().by;
        assert_eq!((by("", &[CODEX]), by("", &[CODEX, "fal"]), by(CHATGPT, &[CODEX, "fal"])), (CODEX, "fal", CODEX));
        assert_eq!((nearest(300.0, 290.0).0, nearest(1440.0, 700.0).0, nearest(10.0, 90.0).0), ("1:1", "16:9", "9:16"));
    }

    #[test]
    fn a_drawing_is_found_and_comes_from_its_service() {
        let read = |s: &str| match found(&serde_json::from_str(s).unwrap()) {
            Some(Drawing::File(b)) => String::from_utf8(b).unwrap(),
            Some(Drawing::At(u)) => u,
            None => "none".into(),
        };
        assert_eq!(read(r#"{"data":[{"b64_json":"aGkh"}]}"#), "hi!");
        assert_eq!(read(r#"{"data":[{"svg":"<svg/>"}]}"#), "<svg/>");
        assert_eq!(read(r#"{"images":[{"url":"https://v3b.fal.media/a.png"}]}"#), "https://v3b.fal.media/a.png");
        assert_eq!(read(r#"{"image":{"url":"https://img.recraft.ai/x"}}"#), "https://img.recraft.ai/x");
        assert_eq!(read("{}"), "none");
        assert!(is_from("fal", "https://v3b.fal.media/a.png") && is_from("recraft", "https://recraft.ai"));
        for u in ["http://fal.media/a", "https://evil.com/a", "https://fal.media.evil.com/a", "https://evilfal.media/a", "https://x@y.fal.media/a", "https://evil.com\\.fal.media/a", "https://fal.media:8080/a", "https://127.0.0.1/a"] {
            assert!(!is_from("fal", u), "{u}")
        }
    }
}
