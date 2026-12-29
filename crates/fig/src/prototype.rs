// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! How a file plays: what layers do when they are used, what scrolls, what opens over a screen, and where flows
//! start. It goes beside the layers in the words `kalka-proto` reads.
use crate::css::Color;
use crate::kiwi::{Key, Val, key};
use crate::library::Props;
use crate::record::Fields;
use serde_json::{Value, json};

/// Kalka's words, and Figma's.
pub type Words = [(&'static str, &'static str)];

/// Where Figma has several for the same thing, the first is the one it is given back.
pub const TRIGGERS: &Words = &[
    ("ON_CLICK", "ON_CLICK"),
    ("ON_DRAG", "DRAG"),
    ("ON_HOVER", "ON_HOVER"),
    ("ON_PRESS", "ON_PRESS"),
    ("ON_KEY_DOWN", "ON_KEY_DOWN"),
    ("MOUSE_ENTER", "MOUSE_IN"),
    ("MOUSE_ENTER", "MOUSE_ENTER"),
    ("MOUSE_LEAVE", "MOUSE_OUT"),
    ("MOUSE_LEAVE", "MOUSE_LEAVE"),
    ("MOUSE_DOWN", "MOUSE_DOWN"),
    ("MOUSE_UP", "MOUSE_UP"),
    ("AFTER_TIMEOUT", "AFTER_TIMEOUT"),
    ("ON_MEDIA_HIT", "ON_MEDIA_HIT"),
    ("ON_MEDIA_END", "ON_MEDIA_END"),
];
pub const GOES: &Words = &[("NAVIGATE", "NAVIGATE"), ("OVERLAY", "OVERLAY"), ("SWAP", "SWAP"), ("CHANGE_TO", "SWAP_STATE"), ("SCROLL_TO", "SCROLL_TO")];
pub const EASES: &Words = &[
    ("EASE_IN", "IN_CUBIC"),
    ("EASE_OUT", "OUT_CUBIC"),
    ("EASE_IN_AND_OUT", "INOUT_CUBIC"),
    ("LINEAR", "LINEAR"),
    ("LINEAR", "HOLD"),
    ("EASE_IN_BACK", "IN_BACK_CUBIC"),
    ("EASE_OUT_BACK", "OUT_BACK_CUBIC"),
    ("EASE_IN_AND_OUT_BACK", "INOUT_BACK_CUBIC"),
    ("CUSTOM_CUBIC_BEZIER", "CUSTOM_CUBIC"),
    ("GENTLE", "GENTLE_SPRING"),
    ("GENTLE", "SPRING"),
    ("QUICK", "SPRING_PRESET_ONE"),
    ("BOUNCY", "SPRING_PRESET_TWO"),
    ("SLOW", "SPRING_PRESET_THREE"),
    ("CUSTOM_SPRING", "CUSTOM_SPRING"),
];
/// Moves that have no side.
pub const STILL: &Words = &[("DISSOLVE", "DISSOLVE"), ("DISSOLVE", "FADE"), ("SMART_ANIMATE", "SMART_ANIMATE"), ("SMART_ANIMATE", "MAGIC_MOVE"), ("SMART_ANIMATE", "SCROLL_ANIMATE")];
/// The others, before the side the screen comes from or goes to.
pub const COMES: &Words = &[("SLIDE_IN", "SLIDE_FROM_"), ("PUSH", "PUSH_FROM_"), ("MOVE_IN", "MOVE_FROM_")];
pub const LEAVES: &Words = &[("SLIDE_OUT", "SLIDE_OUT_TO_"), ("MOVE_OUT", "MOVE_OUT_TO_")];
/// Each way with the one against it.
pub const AGAINST: &Words = &[("LEFT", "RIGHT"), ("RIGHT", "LEFT"), ("TOP", "BOTTOM"), ("BOTTOM", "TOP")];
/// What conditions and new values are made with; the mode of a variable is asked for in another way.
pub const OPERATORS: [&str; 16] = [
    "ADDITION",
    "SUBTRACTION",
    "MULTIPLY",
    "DIVIDE",
    "EQUALS",
    "NOT_EQUAL",
    "LESS_THAN",
    "LESS_THAN_OR_EQUAL",
    "GREATER_THAN",
    "GREATER_THAN_OR_EQUAL",
    "AND",
    "OR",
    "NOT",
    "STRINGIFY",
    "NEGATE",
    "IS_TRUTHY",
];
pub const MODE_OF: &str = "VAR_MODE_LOOKUP";
/// Conditions in conditions, and operations in operations: more than anyone makes.
const DEEPEST: usize = 64;
const DELAY: f64 = 0.8;

pub fn ours(words: &Words, theirs: &str) -> Option<&'static str> {
    words.iter().find(|w| w.1 == theirs).map(|w| w.0)
}
pub fn theirs(words: &Words, ours: &str) -> Option<&'static str> {
    words.iter().find(|w| w.0 == ours).map(|w| w.1)
}

/// A file has 32 bits for a number: 0.2 comes back as it was typed.
fn short(v: Val, other: f64) -> f64 {
    (v.num(other) * 1e4).round() / 1e4
}
fn id_of(v: Val) -> Value {
    let id = v.guid();
    if id.is() { json!(id.to_string()) } else { Value::Null }
}
fn point(v: Val) -> Value {
    if v.is() { json!({ "x": short(v.get(key::x), 0.0), "y": short(v.get(key::y), 0.0) }) } else { Value::Null }
}

fn trigger(event: Val) -> Option<Value> {
    let kind = ours(TRIGGERS, event.get(key::interactionType).word())?;
    let keys: Vec<u32> = event.get(key::keyTrigger).get(key::keyCodes).items().map(|k| k.num(0.0) as u32).collect();
    let delay = short(event.get(key::transitionTimeout), if kind == "AFTER_TIMEOUT" { DELAY } else { 0.0 });
    let mut out = json!({ "type": kind, "delay": delay, "keyCodes": keys });
    if kind == "ON_MEDIA_HIT" {
        out["mediaHitTime"] = json!(short(event.get(key::mediaHitTime), 0.0).max(0.0))
    }
    Some(out)
}

fn ease(a: Val) -> Value {
    let kind = ours(EASES, a.get(key::easingType).word()).unwrap_or("EASE_OUT");
    let by_hand: Vec<f64> = a.get(key::easingFunction).items().map(|x| short(x, 0.0)).collect();
    let (mut bezier, mut spring) = (Value::Null, Value::Null);
    match (kind, &by_hand[..]) {
        ("CUSTOM_CUBIC_BEZIER", [x1, y1, x2, y2, ..]) => bezier = json!({ "x1": x1, "y1": y1, "x2": x2, "y2": y2 }),
        ("CUSTOM_SPRING", [mass, stiffness, damping, more @ ..]) => {
            spring = json!({ "mass": mass, "stiffness": stiffness, "damping": damping });
            if let Some(v) = more.first().filter(|v| **v != 0.0) {
                spring["initialVelocity"] = json!(v)
            }
        }
        _ => {}
    }
    json!({ "type": kind, "bezier": bezier, "spring": spring })
}
/// Null changes at once.
fn transition(a: Val) -> Value {
    let word = a.get(key::transitionType).word();
    let sided = |list: &Words| list.iter().find_map(|w| Some((w.0, word.strip_prefix(w.1)?)));
    let known = ours(STILL, word).map(|k| (k, "LEFT"));
    // A screen that comes from the left moves to the right.
    let known = known.or_else(|| sided(COMES).and_then(|(k, side)| Some((k, theirs(AGAINST, side)?))));
    let Some((kind, way)) = known.or_else(|| sided(LEAVES)) else {
        return Value::Null;
    };
    let matching = kind != "SMART_ANIMATE" && a.get(key::transitionShouldSmartAnimate).yes(false);
    json!({ "type": kind, "direction": way, "matchLayers": matching, "duration": short(a.get(key::transitionDuration), 0.3), "easing": ease(a) })
}

/// What a condition or a new value says. None for one Kalka does not work out.
fn worth(v: Val, deep: usize) -> Option<Value> {
    if deep > DEEPEST {
        return None;
    }
    let what = v.get(key::value);
    let simple = |x: Value| Some(json!({ "type": "VALUE", "value": x }));
    let is = |k: Key| Some(what.get(k)).filter(|x| x.is());
    match v.get(key::dataType).or(|| v.get(key::resolvedDataType)).word() {
        "BOOLEAN" => simple(json!(is(key::boolValue)?.yes(false))),
        "FLOAT" => simple(json!((is(key::floatValue)?.num(0.0) * 1e6).round() / 1e6)),
        "STRING" => simple(json!(is(key::textValue)?.text())),
        "COLOR" => simple(Color::of(is(key::colorValue)?).json()),
        "ALIAS" => {
            let id = id_of(what.get(key::alias).get(key::guid));
            id.is_string().then(|| json!({ "type": "VARIABLE", "variableId": id }))
        }
        "EXPRESSION" => {
            let e = what.get(key::expressionValue);
            let of = e.get(key::expressionFunction).word();
            if of == MODE_OF {
                let [variable, mode] = e.get(key::expressionArguments).items().collect::<Vec<_>>()[..] else {
                    return None;
                };
                let mut out = worth(variable, deep + 1).filter(|v| v["type"] == "VARIABLE")?;
                out["modeId"] = json!(mode.get(key::value).get(key::textValue).text());
                return Some(out);
            }
            let operands: Option<Vec<Value>> = e.get(key::expressionArguments).items().map(|x| worth(x, deep + 1)).collect();
            OPERATORS
                .contains(&of)
                .then_some(json!({ "type": "EXPRESSION", "operator": of, "operands": operands? }))
        }
        _ => None,
    }
}

fn actions(list: Val, deep: usize) -> Vec<Value> {
    if deep > DEEPEST { vec![] } else { list.items().filter_map(|a| action(a, deep)).collect() }
}
/// None for one Kalka does not play.
fn action(a: Val, deep: usize) -> Option<Value> {
    Some(match a.get(key::connectionType).word() {
        w @ ("BACK" | "CLOSE") => json!({ "type": w }),
        "URL" => {
            json!({ "type": "URL", "url": a.get(key::connectionURL).text(), "openInNewTab": a.get(key::openUrlInNewTab).yes(true) })
        }
        "INTERNAL_NODE" => {
            let how = a.get(key::navigationType);
            goes(a, if how.is() { ours(GOES, how.word())? } else { "NAVIGATE" })
        }
        "UPDATE_MEDIA_RUNTIME" => json!({
            "type": "UPDATE_MEDIA_RUNTIME",
            "destinationId": id_of(a.get(key::transitionNodeID)),
            "mediaAction": Some(a.get(key::mediaAction).word()).filter(|w| !w.is_empty() && *w != "SET_PLAYBACK_RATE")?,
            "amountToSkip": short(a.get(key::mediaSkipByAmount), 0.0),
            "newTimestamp": short(a.get(key::mediaSkipToTime), 0.0),
        }),
        "SET_VARIABLE" => {
            let data = a.get(key::targetVariableData);
            let id = a.get(key::targetVariable).get(key::id).get(key::guid).or(|| a.get(key::targetVariableID));
            json!({ "type": "SET_VARIABLE", "variableId": id_of(id), "value": if data.is() { worth(data, 0)? } else { Value::Null } })
        }
        "SET_VARIABLE_MODE" => {
            json!({ "type": "SET_VARIABLE_MODE", "collectionId": id_of(a.get(key::targetVariableSetID).get(key::guid)), "modeId": id_of(a.get(key::targetVariableModeID)) })
        }
        "CONDITIONAL" => {
            let block = |b: Val| {
                let c = b.get(key::condition);
                // Without its condition, one that cannot be read would always be done.
                Some(json!({ "condition": if c.is() { worth(c, 0)? } else { Value::Null }, "actions": actions(b.get(key::actions), deep + 1) }))
            };
            let blocks: Option<Vec<Value>> = a.get(key::conditionalActions).items().map(block).collect();
            json!({ "type": "CONDITIONAL", "blocks": blocks? })
        }
        _ => return None,
    })
}
/// Going to a layer.
fn goes(a: Val, how: &str) -> Value {
    json!({
        "type": "NODE",
        "navigation": how,
        "destinationId": id_of(a.get(key::transitionNodeID)),
        "transition": transition(a),
        "preserveScrollPosition": a.get(key::transitionPreserveScroll).yes(false),
        "resetScrollPosition": a.get(key::transitionResetScrollPosition).yes(false),
        "overlayRelativePosition": point(a.get(key::overlayRelativePosition)),
    })
}

impl Fields<'_> {
    fn reactions(self) -> Vec<Value> {
        let one = |i: Val| {
            let done = actions(i.get(key::actions), 0);
            (!i.get(key::isDeleted).yes(false) && !done.is_empty()).then_some(())?;
            Some(json!({ "trigger": trigger(i.get(key::event))?, "actions": done }))
        };
        self.get(key::prototypeInteractions).items().filter_map(one).collect()
    }

    /// What a layer does when it is used, how it scrolls and how it opens.
    pub fn prototype_props(self, out: &mut Props) {
        let reactions = self.reactions();
        if !reactions.is_empty() {
            out.insert("reactions".into(), reactions.into());
        }
        // What files take for granted is not written.
        let mut say = |name: &str, word: &str| {
            out.insert(name.into(), json!(word));
        };
        if let w @ ("HORIZONTAL" | "VERTICAL" | "BOTH") = self.word(key::scrollDirection) {
            say("overflowDirection", w)
        }
        match self.word(key::scrollBehavior) {
            "FIXED_WHEN_CHILD_OF_SCROLLING_FRAME" => say("scrollBehavior", "FIXED"),
            w @ "STICKY_SCROLLS" => say("scrollBehavior", w),
            _ => {}
        }
        let place = self.word(key::overlayPositionType);
        if !matches!(place, "" | "CENTER") {
            say("overlayPositionType", place)
        }
        if let w @ "CLOSE_ON_CLICK_OUTSIDE" = self.word(key::overlayBackgroundInteraction) {
            say("overlayBackgroundInteraction", w)
        }
        let veil = self.get(key::overlayBackgroundAppearance);
        if veil.get(key::backgroundType).word() == "SOLID_COLOR" {
            out.insert("overlayBackground".into(), Color::of(veil.get(key::backgroundColor)).json());
        }
    }

    /// The flow that starts at a frame, null for none.
    pub fn flow(self) -> Value {
        let f = self.get(key::prototypeStartingPoint);
        let text = |k: Key| f.get(k).text();
        if f.is() { json!({ "name": text(key::name), "description": text(key::description), "position": text(key::position) }) } else { Value::Null }
    }

    /// The device a page is played in, and the colour around it.
    pub fn device_props(self, out: &mut Props) {
        let d = self.get(key::prototypeDevice);
        let (kind, size) = (d.get(key::r#type).word(), d.get(key::size));
        let (w, h) = (short(size.get(key::x), 0.0), short(size.get(key::y), 0.0));
        if matches!(kind, "PRESET" | "CUSTOM") && w > 0.0 && h > 0.0 {
            let word = if kind == "PRESET" { d.get(key::presetIdentifier).text() } else { "".into() };
            let turned = if d.get(key::rotation).word() == "CCW_90" { "CCW_90" } else { "NONE" };
            out.insert("prototypeDevice".into(), json!({ "presetIdentifier": word, "size": { "x": w, "y": h }, "rotation": turned }));
        }
        let ground = self.get(key::prototypeBackgroundColor);
        if ground.is() {
            out.insert("prototypeBackground".into(), Color::of(ground).json());
        }
    }
}
