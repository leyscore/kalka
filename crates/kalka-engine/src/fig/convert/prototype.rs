//! A layer's prototype: its interactions, scrolling, overlay and flow fields, and a page's
//! device and background, as `importPrototypeFields` reads them. Figma stores times in seconds
//! and a directional transition by the side the incoming screen comes from (`SLIDE_FROM_LEFT`
//! moves it rightwards).
//!
//! Most records have no interactions: those cost one field lookup each. An interaction is read
//! into a small tree first, as one whose actions all turn out unplayable is left out whole.

use super::record::Record;
use super::variables::{import_data, js_round, named_guid, reference, Expression};
use crate::json::Json;
use crate::kiwi::{Object, Value};

/// A number field, or `fallback` when it is unset or not finite (`num`).
fn finite_or(value: Option<Value>, fallback: f64) -> f64 {
    value
        .and_then(|value| value.number())
        .filter(|number| number.is_finite())
        .unwrap_or(fallback)
}

/// Seconds stored as 32-bit floats, back to the milliseconds they were set in.
fn seconds(value: Option<Value>, fallback: f64) -> f64 {
    js_round(finite_or(value, fallback) * 1000.0) / 1000.0
}

fn text<'a>(object: &Object<'a>, name: &'static str) -> Option<&'a str> {
    object.get(name)?.text()
}

fn flag(object: &Object, name: &'static str) -> Option<bool> {
    object.get(name)?.boolean()
}

/// `vector`: a struct's `x` and `y`, unset or non-finite ones as zero.
fn vector(value: Option<Value>) -> Option<[f64; 2]> {
    let vector = value?.object()?;
    Some([
        finite_or(vector.get("x"), 0.0),
        finite_or(vector.get("y"), 0.0),
    ])
}

/// `color`: a struct's channels, unset or non-finite ones as black and opaque.
fn color(value: Option<Value>) -> Option<[f64; 4]> {
    let color = value?.object()?;
    Some([
        finite_or(color.get("r"), 0.0),
        finite_or(color.get("g"), 0.0),
        finite_or(color.get("b"), 0.0),
        finite_or(color.get("a"), 1.0),
    ])
}

fn write_color(json: &mut Json, key: &str, color: Option<[f64; 4]>) {
    json.key(key);
    match color {
        Some([r, g, b, a]) => {
            json.begin_object();
            json.key("r").number(r).key("g").number(g);
            json.key("b").number(b).key("a").number(a);
            json.end_object();
        }
        None => {
            json.null();
        }
    }
}

fn write_vector(json: &mut Json, [x, y]: [f64; 2]) {
    json.begin_object()
        .key("x")
        .number(x)
        .key("y")
        .number(y)
        .end_object();
}

/// `TRIGGERS`: Figma's interaction types as Kalka's triggers.
fn trigger_type(name: &str) -> Option<&'static str> {
    Some(match name {
        "ON_CLICK" => "ON_CLICK",
        "DRAG" => "ON_DRAG",
        "ON_HOVER" => "ON_HOVER",
        "ON_PRESS" => "ON_PRESS",
        "ON_KEY_DOWN" => "ON_KEY_DOWN",
        "MOUSE_IN" | "MOUSE_ENTER" => "MOUSE_ENTER",
        "MOUSE_OUT" | "MOUSE_LEAVE" => "MOUSE_LEAVE",
        "MOUSE_DOWN" => "MOUSE_DOWN",
        "MOUSE_UP" => "MOUSE_UP",
        "AFTER_TIMEOUT" => "AFTER_TIMEOUT",
        "ON_MEDIA_HIT" => "ON_MEDIA_HIT",
        "ON_MEDIA_END" => "ON_MEDIA_END",
        _ => return None,
    })
}

/// `NAVIGATIONS`.
fn navigation(name: &str) -> Option<&'static str> {
    Some(match name {
        "NAVIGATE" => "NAVIGATE",
        "OVERLAY" => "OVERLAY",
        "SWAP" => "SWAP",
        "SWAP_STATE" => "CHANGE_TO",
        "SCROLL_TO" => "SCROLL_TO",
        _ => return None,
    })
}

/// `EASINGS`.
fn easing_type(name: &str) -> Option<&'static str> {
    Some(match name {
        "IN_CUBIC" => "EASE_IN",
        "OUT_CUBIC" => "EASE_OUT",
        "INOUT_CUBIC" => "EASE_IN_AND_OUT",
        "LINEAR" | "HOLD" => "LINEAR",
        "IN_BACK_CUBIC" => "EASE_IN_BACK",
        "OUT_BACK_CUBIC" => "EASE_OUT_BACK",
        "INOUT_BACK_CUBIC" => "EASE_IN_AND_OUT_BACK",
        "CUSTOM_CUBIC" => "CUSTOM_CUBIC_BEZIER",
        "SPRING" | "GENTLE_SPRING" => "GENTLE",
        "SPRING_PRESET_ONE" => "QUICK",
        "SPRING_PRESET_TWO" => "BOUNCY",
        "SPRING_PRESET_THREE" => "SLOW",
        "CUSTOM_SPRING" => "CUSTOM_SPRING",
        _ => return None,
    })
}

/// `TRANSITIONS`: each of Figma's transition types as a transition and the way it moves.
fn transition_type(name: &str) -> Option<(&'static str, &'static str)> {
    Some(match name {
        "DISSOLVE" | "FADE" => ("DISSOLVE", "LEFT"),
        "SMART_ANIMATE" | "MAGIC_MOVE" | "SCROLL_ANIMATE" => ("SMART_ANIMATE", "LEFT"),
        "SLIDE_FROM_LEFT" => ("SLIDE_IN", "RIGHT"),
        "SLIDE_FROM_RIGHT" => ("SLIDE_IN", "LEFT"),
        "SLIDE_FROM_TOP" => ("SLIDE_IN", "BOTTOM"),
        "SLIDE_FROM_BOTTOM" => ("SLIDE_IN", "TOP"),
        "PUSH_FROM_LEFT" => ("PUSH", "RIGHT"),
        "PUSH_FROM_RIGHT" => ("PUSH", "LEFT"),
        "PUSH_FROM_TOP" => ("PUSH", "BOTTOM"),
        "PUSH_FROM_BOTTOM" => ("PUSH", "TOP"),
        "MOVE_FROM_LEFT" => ("MOVE_IN", "RIGHT"),
        "MOVE_FROM_RIGHT" => ("MOVE_IN", "LEFT"),
        "MOVE_FROM_TOP" => ("MOVE_IN", "BOTTOM"),
        "MOVE_FROM_BOTTOM" => ("MOVE_IN", "TOP"),
        "SLIDE_OUT_TO_LEFT" => ("SLIDE_OUT", "LEFT"),
        "SLIDE_OUT_TO_RIGHT" => ("SLIDE_OUT", "RIGHT"),
        "SLIDE_OUT_TO_TOP" => ("SLIDE_OUT", "TOP"),
        "SLIDE_OUT_TO_BOTTOM" => ("SLIDE_OUT", "BOTTOM"),
        "MOVE_OUT_TO_LEFT" => ("MOVE_OUT", "LEFT"),
        "MOVE_OUT_TO_RIGHT" => ("MOVE_OUT", "RIGHT"),
        "MOVE_OUT_TO_TOP" => ("MOVE_OUT", "TOP"),
        "MOVE_OUT_TO_BOTTOM" => ("MOVE_OUT", "BOTTOM"),
        _ => return None,
    })
}

/// `PROTOTYPE_MEDIA_ACTIONS`.
fn is_media_action(name: &str) -> bool {
    matches!(
        name,
        "PLAY"
            | "PAUSE"
            | "TOGGLE_PLAY_PAUSE"
            | "MUTE"
            | "UNMUTE"
            | "TOGGLE_MUTE_UNMUTE"
            | "SKIP_FORWARD"
            | "SKIP_BACKWARD"
            | "SKIP_TO"
    )
}

/// An interaction's trigger (`importTrigger`).
struct Trigger {
    kind: &'static str,
    delay: f64,
    key_codes: Vec<f64>,
}

impl Trigger {
    fn read(event: Option<&Object>) -> Option<Self> {
        let event_field = |name: &'static str| event.and_then(|event| event.get(name));
        let kind = trigger_type(event_field("interactionType")?.text()?)?;
        let key_codes = event_field("keyTrigger")
            .and_then(|trigger| trigger.get("keyCodes"))
            .and_then(|codes| codes.items())
            .into_iter()
            .flatten()
            .filter_map(|code| code.number())
            .collect();
        let delay_fallback = if kind == "AFTER_TIMEOUT" { 0.8 } else { 0.0 };
        Some(Trigger {
            kind,
            delay: seconds(event_field("transitionTimeout"), delay_fallback),
            key_codes,
        })
    }
}

/// An interaction's transition and its easing (`importTransition`, `importEasing`).
struct Transition {
    kind: &'static str,
    direction: &'static str,
    match_layers: bool,
    duration: f64,
    easing: &'static str,
    bezier: Option<[f64; 4]>,
    spring: Option<[f64; 4]>,
}

impl Transition {
    fn read(action: &Object) -> Option<Self> {
        let (kind, direction) = transition_type(text(action, "transitionType")?)?;
        let easing = text(action, "easingType")
            .and_then(easing_type)
            .unwrap_or("EASE_OUT");
        let values: Vec<f64> = action
            .get("easingFunction")
            .and_then(|values| values.items())
            .into_iter()
            .flatten()
            .filter_map(|value| value.number())
            .collect();
        Some(Transition {
            kind,
            direction,
            match_layers: kind != "SMART_ANIMATE"
                && flag(action, "transitionShouldSmartAnimate") == Some(true),
            duration: seconds(action.get("transitionDuration"), 0.3),
            easing,
            bezier: match values.as_slice() {
                [x1, y1, x2, y2, ..] if easing == "CUSTOM_CUBIC_BEZIER" => {
                    Some([*x1, *y1, *x2, *y2])
                }
                _ => None,
            },
            // The fourth value, the spring's start speed, counts only when set and not zero.
            spring: match values.as_slice() {
                [mass, stiffness, damping, rest @ ..] if easing == "CUSTOM_SPRING" => Some([
                    *mass,
                    *stiffness,
                    *damping,
                    rest.first().copied().unwrap_or(0.0),
                ]),
                _ => None,
            },
        })
    }

    fn write(&self, json: &mut Json) {
        json.begin_object();
        json.key("type").string(self.kind);
        json.key("direction").string(self.direction);
        json.key("matchLayers").bool(self.match_layers);
        json.key("duration").number(self.duration);
        json.key("easing").begin_object();
        json.key("type").string(self.easing);
        json.key("bezier");
        match self.bezier {
            Some([x1, y1, x2, y2]) => {
                json.begin_object();
                json.key("x1").number(x1).key("y1").number(y1);
                json.key("x2").number(x2).key("y2").number(y2);
                json.end_object();
            }
            None => {
                json.null();
            }
        }
        json.key("spring");
        match self.spring {
            Some([mass, stiffness, damping, velocity]) => {
                json.begin_object();
                json.key("mass").number(mass);
                json.key("stiffness").number(stiffness);
                json.key("damping").number(damping);
                // JavaScript tests the value for truth: zero and NaN leave it out.
                if velocity != 0.0 && !velocity.is_nan() {
                    json.key("initialVelocity").number(velocity);
                }
                json.end_object();
            }
            None => {
                json.null();
            }
        }
        json.end_object();
        json.end_object();
    }
}

/// One action of an interaction (`PrototypeAction`).
enum Action<'a> {
    /// `BACK` or `CLOSE`.
    Plain(&'static str),
    Url {
        url: &'a str,
        new_tab: bool,
    },
    Media {
        destination: Option<String>,
        action: &'a str,
        skip_by: f64,
        skip_to: f64,
    },
    Node {
        destination: Option<String>,
        navigation: &'static str,
        transition: Option<Transition>,
        preserve_scroll: bool,
        reset_scroll: bool,
        overlay_position: Option<[f64; 2]>,
    },
    SetVariable {
        variable: Option<String>,
        value: Option<Expression<'a>>,
    },
    SetMode {
        collection: Option<String>,
        mode: Option<String>,
    },
    Conditional(Vec<(Option<Expression<'a>>, Vec<Action<'a>>)>),
}

/// A number field kept as is, NaN included, or zero when unset.
fn raw_number(object: &Object, name: &'static str) -> f64 {
    object
        .get(name)
        .and_then(|value| value.number())
        .unwrap_or(0.0)
}

/// The playable actions of a list, in order.
fn read_actions<'a>(list: Option<Value<'a>>) -> Vec<Action<'a>> {
    list.and_then(|list| list.items())
        .into_iter()
        .flatten()
        .filter_map(|action| Action::read(&action.object()?))
        .collect()
}

impl<'a> Action<'a> {
    /// `importAction`: `None` for an action Kalka does not play.
    fn read(action: &Object<'a>) -> Option<Self> {
        match text(action, "connectionType")? {
            "BACK" => Some(Action::Plain("BACK")),
            "CLOSE" => Some(Action::Plain("CLOSE")),
            "URL" => Some(Action::Url {
                url: text(action, "connectionURL").unwrap_or(""),
                new_tab: flag(action, "openUrlInNewTab") != Some(false),
            }),
            "UPDATE_MEDIA_RUNTIME" => {
                let media = text(action, "mediaAction").unwrap_or("PLAY");
                is_media_action(media).then(|| Action::Media {
                    destination: named_guid(action.get("transitionNodeID")),
                    action: media,
                    skip_by: raw_number(action, "mediaSkipByAmount"),
                    skip_to: raw_number(action, "mediaSkipToTime"),
                })
            }
            "INTERNAL_NODE" => Some(Action::Node {
                destination: named_guid(action.get("transitionNodeID")),
                navigation: navigation(text(action, "navigationType").unwrap_or("NAVIGATE"))?,
                transition: Transition::read(action),
                preserve_scroll: flag(action, "transitionPreserveScroll") == Some(true),
                reset_scroll: flag(action, "transitionResetScrollPosition") == Some(true),
                overlay_position: vector(action.get("overlayRelativePosition")),
            }),
            "SET_VARIABLE" => {
                let variable = action
                    .get("targetVariable")
                    .and_then(|target| reference(target.get("id")))
                    .or_else(|| named_guid(action.get("targetVariableID")));
                let data = action.get("targetVariableData");
                let value = match data {
                    Some(data) => Some(import_data(Some(data), 0)?),
                    None => None,
                };
                Some(Action::SetVariable { variable, value })
            }
            "SET_VARIABLE_MODE" => Some(Action::SetMode {
                collection: reference(action.get("targetVariableSetID")),
                mode: named_guid(action.get("targetVariableModeID")),
            }),
            "CONDITIONAL" => {
                let blocks = action
                    .get("conditionalActions")
                    .and_then(|blocks| blocks.items())
                    .into_iter()
                    .flatten()
                    .filter_map(|block| block.object())
                    .map(|block| {
                        // A condition Kalka cannot evaluate would turn its block into an Else.
                        let condition = match block.get("condition") {
                            Some(condition) => Some(import_data(Some(condition), 0)?),
                            None => None,
                        };
                        Some((condition, read_actions(block.get("actions"))))
                    })
                    .collect::<Option<Vec<_>>>()?;
                Some(Action::Conditional(blocks))
            }
            _ => None,
        }
    }

    fn write(&self, json: &mut Json) {
        json.begin_object();
        match self {
            Action::Plain(kind) => {
                json.key("type").string(kind);
            }
            Action::Url { url, new_tab } => {
                json.key("type").string("URL").key("url").string(url);
                json.key("openInNewTab").bool(*new_tab);
            }
            Action::Media {
                destination,
                action,
                skip_by,
                skip_to,
            } => {
                json.key("type").string("UPDATE_MEDIA_RUNTIME");
                write_id(json, "destinationId", destination);
                json.key("mediaAction").string(action);
                json.key("amountToSkip").number(*skip_by);
                json.key("newTimestamp").number(*skip_to);
            }
            Action::Node {
                destination,
                navigation,
                transition,
                preserve_scroll,
                reset_scroll,
                overlay_position,
            } => {
                json.key("type").string("NODE");
                write_id(json, "destinationId", destination);
                json.key("navigation").string(navigation);
                json.key("transition");
                match transition {
                    Some(transition) => transition.write(json),
                    None => {
                        json.null();
                    }
                }
                json.key("preserveScrollPosition").bool(*preserve_scroll);
                json.key("resetScrollPosition").bool(*reset_scroll);
                json.key("overlayRelativePosition");
                match overlay_position {
                    Some(position) => write_vector(json, *position),
                    None => {
                        json.null();
                    }
                }
            }
            Action::SetVariable { variable, value } => {
                json.key("type").string("SET_VARIABLE");
                write_id(json, "variableId", variable);
                json.key("value");
                match value {
                    Some(value) => value.write(json),
                    None => {
                        json.null();
                    }
                }
            }
            Action::SetMode { collection, mode } => {
                json.key("type").string("SET_VARIABLE_MODE");
                write_id(json, "collectionId", collection);
                write_id(json, "modeId", mode);
            }
            Action::Conditional(blocks) => {
                json.key("type").string("CONDITIONAL");
                json.key("blocks").begin_array();
                for (condition, actions) in blocks {
                    json.begin_object().key("condition");
                    match condition {
                        Some(condition) => condition.write(json),
                        None => {
                            json.null();
                        }
                    }
                    json.key("actions").begin_array();
                    for action in actions {
                        action.write(json);
                    }
                    json.end_array().end_object();
                }
                json.end_array();
            }
        }
        json.end_object();
    }
}

fn write_id(json: &mut Json, key: &str, id: &Option<String>) {
    match id {
        Some(id) => json.key(key).string(id),
        None => json.key(key).null(),
    };
}

/// `importReactions`: the interactions Kalka plays, each written as it is read.
fn write_reactions(json: &mut Json, record: &Record) {
    json.key("reactions").begin_array();
    let interactions = record
        .get("prototypeInteractions")
        .and_then(|list| list.items());
    for interaction in interactions.into_iter().flatten() {
        let Some(interaction) = interaction.object() else {
            continue;
        };
        if flag(&interaction, "isDeleted") == Some(true) {
            continue;
        }
        let event = interaction.get("event").and_then(|event| event.object());
        let Some(trigger) = Trigger::read(event.as_ref()) else {
            continue;
        };
        let actions = read_actions(interaction.get("actions"));
        if actions.is_empty() {
            continue;
        }
        json.begin_object().key("trigger").begin_object();
        json.key("type").string(trigger.kind);
        json.key("delay").number(trigger.delay);
        json.key("keyCodes").begin_array();
        for code in &trigger.key_codes {
            json.number(*code);
        }
        json.end_array();
        if trigger.kind == "ON_MEDIA_HIT" {
            let hit = seconds(
                event.as_ref().and_then(|event| event.get("mediaHitTime")),
                0.0,
            );
            json.key("mediaHitTime").number(hit.max(0.0));
        }
        json.end_object();
        json.key("actions").begin_array();
        for action in &actions {
            action.write(json);
        }
        json.end_array().end_object();
    }
    json.end_array();
}

/// `startingPoint`: a flow that starts at this frame.
fn write_starting_point(json: &mut Json, record: &Record) {
    json.key("prototypeStartingPoint");
    let Some(point) = record
        .get("prototypeStartingPoint")
        .and_then(|point| point.object())
    else {
        json.null();
        return;
    };
    json.begin_object();
    for name in ["name", "description", "position"] {
        json.key(name).string(text(&point, name).unwrap_or(""));
    }
    json.end_object();
}

/// `device`: the device a page's prototype plays on; none without a type or a size.
fn write_device(json: &mut Json, record: &Record) {
    json.key("prototypeDevice");
    let device = record
        .get("prototypeDevice")
        .and_then(|device| device.object())
        .and_then(|device| {
            let kind = text(&device, "type").filter(|kind| matches!(*kind, "PRESET" | "CUSTOM"))?;
            let size = vector(device.get("size")).filter(|[x, y]| *x > 0.0 && *y > 0.0)?;
            Some((device, kind, size))
        });
    let Some((device, kind, size)) = device else {
        json.null();
        return;
    };
    json.begin_object();
    let preset = if kind == "PRESET" {
        text(&device, "presetIdentifier").unwrap_or("")
    } else {
        ""
    };
    json.key("presetIdentifier").string(preset);
    json.key("size");
    write_vector(json, size);
    let rotation = match text(&device, "rotation") {
        Some("CCW_90") => "CCW_90",
        _ => "NONE",
    };
    json.key("rotation").string(rotation);
    json.end_object();
}

pub fn write(json: &mut Json, record: &Record) {
    write_reactions(json, record);
    json.key("overflowDirection")
        .string(match record.text("scrollDirection") {
            Some(direction @ ("HORIZONTAL" | "VERTICAL" | "BOTH")) => direction,
            _ => "NONE",
        });
    json.key("scrollBehavior")
        .string(match record.text("scrollBehavior") {
            Some("FIXED_WHEN_CHILD_OF_SCROLLING_FRAME") => "FIXED",
            Some("STICKY_SCROLLS") => "STICKY_SCROLLS",
            _ => "SCROLLS",
        });
    json.key("overlayPositionType")
        .string(match record.text("overlayPositionType") {
            Some(
                position @ ("CENTER" | "TOP_LEFT" | "TOP_CENTER" | "TOP_RIGHT" | "BOTTOM_LEFT"
                | "BOTTOM_CENTER" | "BOTTOM_RIGHT" | "MANUAL"),
            ) => position,
            _ => "CENTER",
        });
    let background = record
        .get("overlayBackgroundAppearance")
        .and_then(|appearance| appearance.object())
        .filter(|appearance| text(appearance, "backgroundType") == Some("SOLID_COLOR"))
        .and_then(|appearance| color(appearance.get("backgroundColor")));
    write_color(json, "overlayBackground", background);
    json.key("overlayBackgroundInteraction").string(
        match record.text("overlayBackgroundInteraction") {
            Some("CLOSE_ON_CLICK_OUTSIDE") => "CLOSE_ON_CLICK_OUTSIDE",
            _ => "NONE",
        },
    );
    write_starting_point(json, record);
    write_device(json, record);
    write_color(
        json,
        "prototypeBackground",
        color(record.get("prototypeBackgroundColor")),
    );
}
