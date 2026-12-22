//! When the rules in an `@media` apply, as far as the width of the window says it.

/// The widths of a window an `@media` is about, in pixels, both included.
#[derive(Debug, Clone, Copy, PartialEq, Default)]
pub struct Widths {
    pub min: Option<f64>,
    pub max: Option<f64>,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Media {
    /// Wherever a design is seen, such as `(hover: hover)`.
    Always,
    Widths(Widths),
    /// The widths of the container around the element, for an `@container`.
    Container(Widths),
    /// Something else than a width, such as `print` or `(prefers-color-scheme: dark)`.
    Other,
}

/// Less than a pixel's step, for `<` where `max-width` says `<=`.
const UNDER: f64 = 0.02;

fn pixels(text: &str) -> Option<f64> {
    let text = text.trim();
    let end = text
        .find(|character: char| !character.is_ascii_digit() && character != '.')
        .unwrap_or(text.len());
    let number: f64 = text[..end].parse().ok()?;
    match &text[end..] {
        "px" => Some(number),
        "em" | "rem" => Some(number * 16.0),
        "" if number == 0.0 => Some(0.0),
        _ => None,
    }
}

/// What `(…)` asks of the width; none for anything it asks of something else.
fn feature(text: &str) -> Option<Widths> {
    if let Some((name, value)) = text.split_once(':') {
        let value = pixels(value)?;
        return match name.trim() {
            "min-width" => Some(Widths {
                min: Some(value),
                max: None,
            }),
            "max-width" => Some(Widths {
                min: None,
                max: Some(value),
            }),
            _ => None,
        };
    }
    // `width < 600px`, `600px <= width`, `400px <= width <= 700px`.
    let mut sides = Vec::new();
    let mut signs = Vec::new();
    let mut rest = text;
    while let Some(at) = rest.find(['<', '>', '=']) {
        let equal = rest[at..].starts_with('=') || rest[at + 1..].starts_with('=');
        let sign = rest.as_bytes()[at];
        let after = at + if equal && sign != b'=' { 2 } else { 1 };
        sides.push(rest[..at].trim());
        signs.push((sign, equal));
        rest = &rest[after..];
    }
    sides.push(rest.trim());
    let place = sides.iter().position(|side| *side == "width")?;
    let mut widths = Widths::default();
    for (at, (sign, equal)) in signs.into_iter().enumerate() {
        let (value, width_first) = if at == place {
            (sides.get(at + 1)?, true)
        } else {
            (sides.get(at)?, false)
        };
        let value = pixels(value)?;
        let under = if equal { 0.0 } else { UNDER };
        match (sign, width_first) {
            (b'<', true) | (b'>', false) => widths.max = Some(value - under),
            (b'>', true) | (b'<', false) => widths.min = Some(value + under),
            _ => {
                widths = Widths {
                    min: Some(value),
                    max: Some(value),
                }
            }
        }
    }
    Some(widths)
}

/// Features every window a design is seen in has.
fn always(feature: &str) -> bool {
    let feature: String = feature.split_whitespace().collect();
    matches!(
        feature.as_str(),
        "hover" | "hover:hover" | "any-hover:hover" | "pointer:fine" | "any-pointer:fine"
    )
}

/// Reads the head of an `@media`, `query` being what follows the word.
pub fn media(query: &str) -> Media {
    let query = query.trim().to_ascii_lowercase();
    if query.contains(',') {
        return Media::Other;
    }
    let mut widths: Option<Widths> = None;
    for part in query.split(" and ") {
        let part = part.trim();
        let part = part.strip_prefix("only ").unwrap_or(part).trim();
        if matches!(part, "" | "all" | "screen") {
            continue;
        }
        let Some(inside) = part
            .strip_prefix('(')
            .and_then(|part| part.strip_suffix(')'))
        else {
            return Media::Other;
        };
        if always(inside) {
            continue;
        }
        let Some(asked) = feature(inside) else {
            return Media::Other;
        };
        let so_far = widths.unwrap_or_default();
        let either = |a: Option<f64>, b: Option<f64>, pick: fn(f64, f64) -> f64| match (a, b) {
            (Some(a), Some(b)) => Some(pick(a, b)),
            (a, b) => a.or(b),
        };
        widths = Some(Widths {
            min: either(so_far.min, asked.min, f64::max),
            max: either(so_far.max, asked.max, f64::min),
        });
    }
    widths.map_or(Media::Always, Media::Widths)
}

/// Reads the head of an `@container`, `query` being what follows the word: the name of the
/// container it asks for, if any, and when it applies.
pub fn container(query: &str) -> (Option<String>, Media) {
    let query = query.trim();
    let at = query.find('(').unwrap_or(query.len());
    let name = Some(query[..at].trim())
        .filter(|name| !name.is_empty() && !name.contains(char::is_whitespace))
        .map(str::to_string);
    let asked = if name.is_some() { &query[at..] } else { query };
    let widths = match media(&asked.to_ascii_lowercase().replace("inline-size", "width")) {
        Media::Widths(widths) => Media::Container(widths),
        _ => Media::Other,
    };
    (name, widths)
}

impl Widths {
    pub fn hold(&self, width: f64) -> bool {
        self.min.is_none_or(|min| min <= width) && self.max.is_none_or(|max| width <= max)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn widths(min: Option<f64>, max: Option<f64>) -> Media {
        Media::Widths(Widths { min, max })
    }

    #[test]
    fn widths_are_read_in_every_form() {
        assert_eq!(media("(max-width: 600px)"), widths(None, Some(600.0)));
        assert_eq!(
            media("only screen and (min-width:40em) and (max-width: 900px)"),
            widths(Some(640.0), Some(900.0))
        );
        assert_eq!(media("(width <= 600px)"), widths(None, Some(600.0)));
        assert_eq!(media("(width < 600px)"), widths(None, Some(599.98)));
        assert_eq!(media("(600px <= width)"), widths(Some(600.0), None));
        assert_eq!(
            media("(400px <= width <= 700px)"),
            widths(Some(400.0), Some(700.0))
        );
        assert_eq!(media("(hover: hover) and (pointer: fine)"), Media::Always);
        let asked = container("card (inline-size > 20rem)");
        assert_eq!(asked.0.as_deref(), Some("card"));
        assert_eq!(
            asked.1,
            Media::Container(Widths {
                min: Some(320.02),
                max: None
            })
        );
        assert_eq!(container("(height > 9px)"), (None, Media::Other));
        for other in ["print", "(prefers-color-scheme: dark)", "(max-width: 9vw)"] {
            assert_eq!(media(other), Media::Other);
        }
    }
}
