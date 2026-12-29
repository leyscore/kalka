// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What a layer does when it is used: the `reactions` of its props, in the official app's words, so that a
//! file plays the same in both. Times are in seconds.
//!
//! What is not understood here is kept: each part remembers the members it was read from, and writes them
//! back under its own.
use crate::ease::Ease;
use crate::words;
use kalka_doc::{Doc, Id};
use kalka_style::props::{self, Members, num, num_of, text_of};
use serde_json::{Value, json};

words! {
    /// What starts an interaction.
    On {
        Click "ON_CLICK" "On click",
        Double "ON_DOUBLE_CLICK" "On double click",
        Long "ON_LONG_PRESS" "On long press",
        Drag "ON_DRAG" "On drag",
        Swipe "ON_SWIPE" "On swipe",
        Hover "ON_HOVER" "While hovering",
        Press "ON_PRESS" "While pressing",
        Key "ON_KEY_DOWN" "Key/Gamepad",
        Enter "MOUSE_ENTER" "Mouse enter",
        Leave "MOUSE_LEAVE" "Mouse leave",
        Down "MOUSE_DOWN" "Mouse down",
        Up "MOUSE_UP" "Mouse up",
        /// The layer goes with the pointer that is over it.
        Follow "MOUSE_FOLLOW" "Follows the mouse",
        Opens "SCREEN_OPENS" "Screen opens",
        InView "ENTERS_VIEW" "Enters the view",
        OutView "LEAVES_VIEW" "Leaves the view",
        /// An animation goes as far as the page is scrolled.
        Scroll "WHILE_SCROLLING" "While scrolling",
        Changed "VARIABLE_CHANGES" "Variable changes",
        Delay "AFTER_TIMEOUT" "After delay",
        MediaHit "ON_MEDIA_HIT" "Video hits",
        MediaEnd "ON_MEDIA_END" "Video ends",
    }
}
words! {
    /// What an action does, in the order its menu lists them.
    Do {
        Animate "ANIMATE" "Animate",
        Style "SET_STYLE" "Change style",
        Follow "FOLLOW_POINTER" "Go with the mouse",
        Wait "WAIT" "Wait",
        Navigate "NAVIGATE" "Navigate to",
        ChangeTo "CHANGE_TO" "Change to",
        Back "BACK" "Back",
        ScrollTo "SCROLL_TO" "Scroll to",
        Url "URL" "Open link",
        Overlay "OVERLAY" "Open overlay",
        Swap "SWAP" "Swap overlay",
        Close "CLOSE" "Close overlay",
        SetVariable "SET_VARIABLE" "Set variable",
        SetMode "SET_VARIABLE_MODE" "Set variable mode",
        If "CONDITIONAL" "Conditional",
        Media "UPDATE_MEDIA_RUNTIME" "Video",
    }
}
words! {
    Move {
        Dissolve "DISSOLVE" "Dissolve",
        Smart "SMART_ANIMATE" "Smart animate",
        MoveIn "MOVE_IN" "Move in",
        MoveOut "MOVE_OUT" "Move out",
        Push "PUSH" "Push",
        SlideIn "SLIDE_IN" "Slide in",
        SlideOut "SLIDE_OUT" "Slide out",
    }
}
words! {
    /// How an animation is played.
    Play {
        Forward "FORWARD" "Forward",
        Backward "BACKWARD" "Backward",
        /// One way, then the other the next time.
        Toggle "TOGGLE" "Back and forth",
        /// Over and over, for a film: an animation says that itself.
        Loop "LOOP" "Loop",
    }
}
words! {
    /// The way a screen goes: `Left` moves it leftwards.
    Way {
        Left "LEFT" "Left",
        Right "RIGHT" "Right",
        Top "TOP" "Up",
        Bottom "BOTTOM" "Down",
    }
}

impl Do {
    /// It is about a layer, its own when none is chosen.
    pub fn is_about_one(self) -> bool {
        matches!(self, Do::Animate | Do::Style | Do::Follow | Do::Media)
    }
    /// It goes to a layer.
    pub fn goes(self) -> bool {
        matches!(self, Do::Navigate | Do::ChangeTo | Do::ScrollTo | Do::Overlay | Do::Swap)
    }
}
impl Move {
    pub fn has_way(self) -> bool {
        !matches!(self, Move::Dissolve | Move::Smart)
    }
}
impl Way {
    pub fn against(self) -> Way {
        match self {
            Way::Left => Way::Right,
            Way::Right => Way::Left,
            Way::Top => Way::Bottom,
            Way::Bottom => Way::Top,
        }
    }
    /// One step that way: across, down.
    pub fn step(self) -> (f32, f32) {
        match self {
            Way::Left => (-1.0, 0.0),
            Way::Right => (1.0, 0.0),
            Way::Top => (0.0, -1.0),
            Way::Bottom => (0.0, 1.0),
        }
    }
}

#[derive(Clone, Copy, PartialEq, Debug)]
pub struct Transition {
    pub kind: Move,
    pub way: Way,
    /// A move, a push or a slide that animates the layers both screens have too.
    pub matching: bool,
    pub seconds: f32,
    pub ease: Ease,
}
impl Default for Transition {
    fn default() -> Transition {
        Transition { kind: Move::Dissolve, way: Way::Left, matching: false, seconds: 0.3, ease: Ease::OUT }
    }
}

impl On {
    /// It lasts, and what it does goes as far as it does.
    pub fn is_followed(self) -> bool {
        matches!(self, On::Follow | On::Scroll)
    }
}

#[derive(Clone, PartialEq, Debug)]
pub struct Trigger {
    /// `None` for one this app does not know: it never starts.
    pub on: Option<On>,
    pub delay: f32,
    /// Keys pressed together, as browsers number them.
    pub keys: Vec<u32>,
    /// Where in its video a layer is, for `MediaHit`.
    pub at: f32,
    /// Where a swipe goes.
    pub way: Way,
    /// The variable whose change it is.
    pub variable: String,
    kept: Members,
}
impl Default for Trigger {
    fn default() -> Trigger {
        Trigger { on: None, delay: 0.0, keys: vec![], at: 0.0, way: Way::Left, variable: String::new(), kept: Members::new() }
    }
}

/// One branch of a conditional; the Else has no condition.
#[derive(Clone, PartialEq, Debug, Default)]
pub struct Block {
    pub condition: Option<Value>,
    pub actions: Vec<Action>,
}

/// One thing an interaction does. What its kind has no use for keeps its default.
#[derive(Clone, PartialEq, Debug)]
pub struct Action {
    /// `None` for one this app does not know: it does nothing.
    pub kind: Option<Do>,
    /// The `data-kalka-id` it goes to, or the variable or collection it sets; empty until it is chosen.
    pub to: String,
    pub mode: String,
    /// `None` changes at once.
    pub transition: Option<Transition>,
    pub keep_scroll: bool,
    pub reset_scroll: bool,
    /// Where an overlay opens from the layer's corner, when it is placed by hand.
    pub offset: Option<(f32, f32)>,
    pub url: String,
    pub new_tab: bool,
    /// What a variable takes, an expression.
    pub value: Option<Value>,
    pub blocks: Vec<Block>,
    /// `PLAY`, `PAUSE`… for a video, how far it skips, and where to.
    pub media: String,
    pub skip: f32,
    pub time: f32,
    pub play: Play,
    /// What a change of style sets: each property with its value.
    pub look: Vec<(String, String)>,
    /// How far a layer goes with the pointer: 1 is as far.
    pub by: f32,
    kept: Members,
}
impl Default for Action {
    fn default() -> Action {
        Action {
            kind: Some(Do::Navigate),
            to: String::new(),
            mode: String::new(),
            transition: None,
            keep_scroll: false,
            reset_scroll: false,
            offset: None,
            url: String::new(),
            new_tab: true,
            value: None,
            blocks: vec![],
            media: "TOGGLE_PLAY_PAUSE".into(),
            skip: 5.0,
            time: 0.0,
            play: Play::Forward,
            look: vec![],
            by: 0.2,
            kept: Members::new(),
        }
    }
}
impl Action {
    pub fn new(kind: Do) -> Action {
        Action { kind: Some(kind), ..Action::default() }
    }
    pub fn to(kind: Do, id: &str) -> Action {
        Action { to: id.into(), ..Action::new(kind) }
    }
    pub fn when(blocks: Vec<Block>) -> Action {
        Action { blocks, ..Action::new(Do::If) }
    }
    pub fn address(url: &str) -> Action {
        Action { url: url.into(), ..Action::new(Do::Url) }
    }
    /// The same as another kind: where it goes stays only when both go to the same sort of layer.
    pub fn become_a(&mut self, kind: Do) {
        if self.kind == Some(kind) {
            return;
        }
        let screen = |k| matches!(k, Some(Do::Navigate | Do::Overlay | Do::Swap));
        if !(screen(self.kind) && screen(Some(kind))) {
            self.to.clear()
        }
        self.kept.clear();
        self.kind = Some(kind);
        self.time = if kind == Do::Wait { 0.5 } else { 0.0 };
        self.transition = match kind {
            Do::Style => Some(Transition { kind: Move::Smart, ..Transition::default() }),
            _ => self.transition.filter(|_| kind.goes()),
        };
        if kind == Do::If && self.blocks.is_empty() {
            self.blocks = vec![Block::default(), Block::default()]
        }
    }
    pub fn is(&self, k: Do) -> bool {
        self.kind == Some(k)
    }
}

#[derive(Clone, PartialEq, Debug, Default)]
pub struct Reaction {
    pub trigger: Trigger,
    pub actions: Vec<Action>,
    kept: Members,
}
impl Reaction {
    pub fn new(on: On, actions: Vec<Action>) -> Reaction {
        Reaction { trigger: Trigger { on: Some(on), ..Trigger::default() }, actions, kept: Members::new() }
    }
    /// A click that leads to a layer, or nowhere yet.
    pub fn to(id: &str) -> Reaction {
        Reaction::new(On::Click, vec![Action::to(Do::Navigate, id)])
    }
}

/// The actions and those inside their conditionals, in the order they are read.
pub fn every(list: &[Action]) -> Vec<&Action> {
    let mut out = vec![];
    for a in list {
        out.push(a);
        for b in &a.blocks {
            out.extend(every(&b.actions))
        }
    }
    out
}

/// What a layer does. Most do nothing, which costs one search in its props.
pub fn read(d: &Doc, id: Id) -> Vec<Reaction> {
    match props::member(d, id, "reactions") {
        Some(Value::Array(all)) => all.iter().filter_map(Value::as_object).map(reaction).collect(),
        _ => vec![],
    }
}
pub fn write(d: &mut Doc, id: Id, list: &[Reaction]) {
    let to = (!list.is_empty()).then(|| Value::Array(list.iter().map(Reaction::json).collect()));
    props::set(d, id, [("reactions", to)])
}

// ---- reading

fn flag(m: &Members, k: &str) -> bool {
    m.get(k).and_then(Value::as_bool).unwrap_or(false)
}
fn some(m: &Members, k: &str) -> Option<Value> {
    m.get(k).filter(|v| !v.is_null()).cloned()
}
fn reaction(m: &Members) -> Reaction {
    let t = m.get("trigger").and_then(Value::as_object).cloned().unwrap_or_default();
    let keys = t.get("keyCodes").and_then(Value::as_array).map(|a| a.iter().filter_map(|k| Some(k.as_u64()? as u32)).collect());
    let trigger = Trigger { on: On::of(text_of(&t, "type")), delay: num_of(t.get("delay"), 0.0), keys: keys.unwrap_or_default(), at: num_of(t.get("mediaHitTime"), 0.0), way: Way::of(text_of(&t, "direction")).unwrap_or(Way::Left), variable: text_of(&t, "variableId").into(), kept: t };
    Reaction { trigger, actions: actions(m), kept: m.clone() }
}
fn actions(m: &Members) -> Vec<Action> {
    m.get("actions").and_then(Value::as_array).map(|a| a.iter().filter_map(Value::as_object).map(action).collect()).unwrap_or_default()
}
fn action(m: &Members) -> Action {
    let kind = match text_of(m, "type") {
        "NODE" => Do::of(text_of(m, "navigation")).filter(|k| k.goes()),
        w => Do::of(w).filter(|k| !k.goes()),
    };
    let text = |k| text_of(m, k).to_string();
    let mut a = Action { kind, kept: m.clone(), ..Action::default() };
    match kind {
        Some(Do::Url) => (a.url, a.new_tab) = (text("url"), flag(m, "openInNewTab")),
        Some(Do::SetVariable) => (a.to, a.value) = (text("variableId"), some(m, "value")),
        Some(Do::SetMode) => (a.to, a.mode) = (text("collectionId"), text("modeId")),
        Some(Do::Media) => (a.to, a.media, a.skip, a.time) = (text("destinationId"), text("mediaAction"), num_of(m.get("amountToSkip"), 5.0), num_of(m.get("newTimestamp"), 0.0)),
        Some(Do::Animate) => (a.to, a.play) = (text("destinationId"), Play::of(text_of(m, "play")).unwrap_or(Play::Forward)),
        Some(Do::Follow) => (a.to, a.by) = (text("destinationId"), num_of(m.get("strength"), 0.2).clamp(-10.0, 10.0)),
        Some(Do::Wait) => a.time = num_of(m.get("seconds"), 0.5).clamp(0.0, 600.0),
        Some(Do::Style) => {
            a.to = text("destinationId");
            a.play = Play::of(text_of(m, "play")).unwrap_or(Play::Forward);
            a.transition = m.get("transition").and_then(Value::as_object).map(transition);
            let one = |v: &Value| Some((v.get(0)?.as_str()?.to_string(), v.get(1)?.as_str()?.to_string()));
            a.look = m.get("style").and_then(Value::as_array).into_iter().flatten().filter_map(one).collect()
        }
        Some(Do::If) => {
            let blocks = m.get("blocks").and_then(Value::as_array).into_iter().flatten().filter_map(Value::as_object);
            a.blocks = blocks.map(|b| Block { condition: some(b, "condition"), actions: actions(b) }).collect()
        }
        Some(k) if k.goes() => {
            a.to = text("destinationId");
            (a.keep_scroll, a.reset_scroll) = (flag(m, "preserveScrollPosition"), flag(m, "resetScrollPosition"));
            a.transition = m.get("transition").and_then(Value::as_object).map(transition);
            a.offset = m.get("overlayRelativePosition").and_then(Value::as_object).map(|p| (num_of(p.get("x"), 0.0), num_of(p.get("y"), 0.0)))
        }
        _ => {}
    }
    a
}
fn transition(m: &Members) -> Transition {
    Transition {
        kind: Move::of(text_of(m, "type")).unwrap_or(Move::Dissolve),
        way: Way::of(text_of(m, "direction")).unwrap_or(Way::Left),
        matching: flag(m, "matchLayers"),
        seconds: num_of(m.get("duration"), 0.3).clamp(0.0, 60.0),
        ease: m.get("easing").and_then(Value::as_object).map_or(Ease::OUT, Ease::read),
    }
}

// ---- writing

/// The members it was read from, under the ones it says now, in the order of their names.
fn over(kept: &Members, now: Value) -> Value {
    let mut m = kept.clone();
    if let Value::Object(now) = now {
        m.extend(now)
    }
    m.sort_keys();
    Value::Object(m)
}
fn or_null(id: &str) -> Value {
    if id.is_empty() { Value::Null } else { id.into() }
}
impl Reaction {
    fn json(&self) -> Value {
        let t = &self.trigger;
        let mut m = json!({"delay": num(t.delay), "keyCodes": t.keys});
        if let Some(on) = t.on {
            m["type"] = on.word().into();
            if on == On::MediaHit {
                m["mediaHitTime"] = num(t.at)
            }
            if on == On::Swipe {
                m["direction"] = t.way.word().into()
            }
            if on == On::Changed {
                m["variableId"] = or_null(&t.variable)
            }
        }
        over(&self.kept, json!({"actions": all(&self.actions), "trigger": over(&t.kept, m)}))
    }
}
fn all(list: &[Action]) -> Vec<Value> {
    list.iter().map(Action::json).collect()
}
impl Action {
    fn json(&self) -> Value {
        let Some(kind) = self.kind else { return over(&self.kept, Value::Null) };
        let mut m = match kind {
            Do::Back | Do::Close => json!({}),
            Do::Url => json!({"openInNewTab": self.new_tab, "url": self.url}),
            Do::Animate => json!({"destinationId": or_null(&self.to), "play": self.play.word()}),
            Do::Follow => json!({"destinationId": or_null(&self.to), "strength": num(self.by)}),
            Do::Wait => json!({"seconds": num(self.time)}),
            Do::Style => json!({"destinationId": or_null(&self.to), "play": self.play.word(), "style": self.look, "transition": self.transition.map(|t| t.json())}),
            Do::SetVariable => json!({"value": self.value, "variableId": or_null(&self.to)}),
            Do::SetMode => json!({"collectionId": or_null(&self.to), "modeId": or_null(&self.mode)}),
            Do::Media => json!({"amountToSkip": num(self.skip), "destinationId": or_null(&self.to), "mediaAction": self.media, "newTimestamp": num(self.time)}),
            Do::If => json!({"blocks": self.blocks.iter().map(|b| json!({"actions": all(&b.actions), "condition": b.condition})).collect::<Vec<_>>()}),
            _ => json!({
                "destinationId": or_null(&self.to),
                "navigation": kind.word(),
                "overlayRelativePosition": self.offset.map(|p| json!({"x": num(p.0), "y": num(p.1)})),
                "preserveScrollPosition": self.keep_scroll,
                "resetScrollPosition": self.reset_scroll,
                "transition": self.transition.map(|t| t.json()),
            }),
        };
        m["type"] = if kind.goes() { "NODE" } else { kind.word() }.into();
        over(&self.kept, m)
    }
}
impl Transition {
    fn json(self) -> Value {
        json!({"direction": self.way.word(), "duration": num(self.seconds), "easing": self.ease.json(), "matchLayers": self.matching, "type": self.kind.word()})
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn there_and_back(json: &str) -> (Vec<Reaction>, String) {
        let v: Value = serde_json::from_str(json).unwrap();
        let list: Vec<Reaction> = v.as_array().unwrap().iter().filter_map(Value::as_object).map(reaction).collect();
        let back = Value::Array(list.iter().map(Reaction::json).collect()).to_string();
        (list, back)
    }

    #[test]
    fn a_file_is_written_back_as_it_was() {
        let json = concat!(
            r#"[{"actions":[{"destinationId":"1:5","navigation":"NAVIGATE","overlayRelativePosition":null,"preserveScrollPosition":false,"resetScrollPosition":false,"#,
            r#""transition":{"direction":"LEFT","duration":0.3,"easing":{"bezier":null,"spring":null,"type":"EASE_OUT"},"matchLayers":true,"type":"PUSH"},"type":"NODE"},"#,
            r#"{"blocks":[{"actions":[{"type":"BACK"}],"condition":{"type":"VARIABLE","variableId":"v"}},{"actions":[{"openInNewTab":true,"type":"URL","url":"https://kalka.design"}],"condition":null}],"type":"CONDITIONAL"}],"#,
            r#""trigger":{"delay":0.125,"keyCodes":[16,65],"type":"ON_KEY_DOWN"}}]"#
        );
        let (list, back) = there_and_back(json);
        assert_eq!(back, json);
        assert_eq!(list[0].trigger.on, Some(On::Key));
        assert_eq!(every(&list[0].actions).len(), 4);
        assert_eq!(list[0].actions[0].transition.unwrap().kind, Move::Push)
    }

    #[test]
    fn what_a_later_version_wrote_is_kept() {
        let json = r#"[{"actions":[{"type":"SING","words":["la"]},{"sound":3,"type":"BACK"}],"mood":"glad","trigger":{"delay":0,"keyCodes":[],"type":"ON_BLINK"}}]"#;
        let (list, back) = there_and_back(json);
        assert_eq!(back, json);
        assert_eq!((list[0].trigger.on, list[0].actions[0].kind), (None, None))
    }

    #[test]
    fn what_the_official_app_has_no_word_for_is_read_back() {
        let json = concat!(
            r#"[{"actions":[{"destinationId":"1:5","play":"TOGGLE","type":"ANIMATE"},{"seconds":0.25,"type":"WAIT"},{"destinationId":null,"strength":0.5,"type":"FOLLOW_POINTER"},"#,
            r#"{"destinationId":"1:6","play":"FORWARD","style":[["color","red"],["opacity","0.5"]],"transition":null,"type":"SET_STYLE"}],"trigger":{"delay":0,"direction":"RIGHT","keyCodes":[],"type":"ON_SWIPE"}},"#,
            r#"{"actions":[],"trigger":{"delay":0,"keyCodes":[],"type":"VARIABLE_CHANGES","variableId":"v"}}]"#
        );
        let (list, back) = there_and_back(json);
        assert_eq!(back, json);
        assert_eq!((list[0].trigger.way, &*list[1].trigger.variable), (Way::Right, "v"));
        assert_eq!((list[0].actions[0].play, list[0].actions[3].look.len()), (Play::Toggle, 2))
    }

    #[test]
    fn a_kind_that_changes_leaves_nothing_behind() {
        let mut a = Action::to(Do::Navigate, "1:5");
        a.become_a(Do::Overlay);
        assert_eq!(a.to, "1:5");
        a.become_a(Do::Url);
        assert_eq!(a.json().to_string(), r#"{"openInNewTab":true,"type":"URL","url":""}"#);
        a.become_a(Do::ScrollTo);
        assert_eq!(a.to, "")
    }
}
