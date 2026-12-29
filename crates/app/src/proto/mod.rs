// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The prototype while it is made: the Prototype tab of the right panel, the arrows over the canvas and
//! the map of the flows. What it all means is in `kalka_proto`.
//!
//! - `present`: what plays it, over the whole window.
//! - `timeline`, `timeline_view`: the keys of the layers, under the canvas.
//! - `scenes`, `scenes_view`: the frames that follow one another there as a film, and `thumbs`, their small pictures.
//! - `sounds`, `sounds_view`: the sounds of that film.
//! - `lottie`: the animations of other tools, as layers.
//! - `panel`: the tab. `edits`: what its controls change. `wires`: the canvas. `flow_map`: the map.
use crate::{Kalka, t};
use kalka_parts::variables::Variables;
use kalka_proto::links::Web;
use kalka_proto::ready::Part;
use kalka_ui::{Cx, Edit};

mod apart;
mod curve;
mod edits;
mod flow_map;
pub(crate) mod lottie;
mod panel;
mod present;
mod scenes;
mod scenes_view;
pub(crate) mod sounds;
mod sounds_view;
mod thumbs;
pub(crate) mod timeline;
mod timeline_view;
mod wires;

pub use edits::{At, Change, Num, Pick, set_look};
pub use apart::{FLAG, Player};
pub(crate) use flow_map::view as flow_map;
pub(crate) use panel::view;
pub(crate) use timeline::key_color;
pub(crate) use present::{backdrop, before_frame, view as present};
pub(crate) use timeline_view::view as timeline;
pub(crate) use wires::{over, paint, paint_links};

#[derive(Clone, Debug)]
pub enum Msg {
    Change(Change),
    /// A property of a change of style, typed.
    Look(At, String, Edit),
    Number(Num, Edit),
    /// One of the two handles of a curve made by hand, pulled to a share of the time and of the way.
    Bend(At, kalka_ui::Act, (f32, f32)),
    /// An expression being typed.
    Formula(edits::At, Edit),
    Stagger(Edit),
    /// Which kind of animation the panel offers.
    Offers(Part),
    /// Letters of a field, not kept before they are all there.
    Typing,
    /// Opens the card of an interaction, or closes it.
    Card(usize),
    /// The same for a look the layer has while it is used.
    Use(String),
    /// The keys of an interaction are asked for.
    Keying(usize),
    LinkScreens,
    Present(present::Msg),
    Line(timeline::Msg),
    Scenes(scenes::Msg),
    Sounds(sounds::Msg),
    /// Shows a screen on the canvas.
    Show(kalka_doc::Id),
}

#[derive(Default)]
pub struct State {
    pub(crate) web: Web,
    /// The tab the web was read from: ids say nothing of another document's.
    tab: usize,
    /// The interaction whose card is open, and its layer. By itself, an only one is.
    card: Option<(kalka_doc::Id, Option<usize>)>,
    /// The interaction whose keys are being pressed.
    keying: Option<usize>,
    wiring: Option<wires::Wiring>,
    /// The handle of a curve being pulled, 0 or 1.
    handle: Option<u8>,
    /// What a number was when its label began to be dragged.
    from: Option<f32>,
    /// How the last link that was changed moves: a new one does the same.
    last: Option<kalka_proto::model::Transition>,
    /// The variables of the document while its links are followed.
    vars: Variables,
    draft: Option<edits::Draft>,
    /// The kind of animation chosen in the panel, before that of the layer.
    offers: Option<Part>,
    play: Option<present::Present>,
    /// Another window that plays.
    apart: Option<apart::Apart>,
    /// Previews left, whose pictures are to be given back to the card.
    over: Vec<kalka_film::Show>,
    /// The timeline, of one document at a time.
    line: Option<timeline::Line>,
    lottie: lottie::State,
    sounds: sounds::State,
    /// Screens it held, to give back too.
    held: Vec<kalka_film::Reel>,
    thumbs: thumbs::Thumbs,
}

impl Kalka {
    /// Which interaction of a layer shows all it does.
    fn open_card(&self, id: kalka_doc::Id) -> Option<usize> {
        match self.proto.card {
            Some((of, i)) if of == id => i,
            _ if self.design.states.is_use_open() => None,
            _ => (kalka_proto::model::read(&self.now().edit.doc, id).len() == 1).then_some(0),
        }
    }
    /// What the interaction that is open changes of a style, for the picker of colours.
    pub(crate) fn action_looks(&self) -> Option<crate::design::states::Opened> {
        let id = self.now().edit.one().filter(|_| self.design.prototype)?;
        let i = self.open_card(id)?;
        let all = kalka_proto::model::read(&self.now().edit.doc, id);
        let mut out = vec![];
        edits::looks(&all.get(i)?.actions, At::reaction(i), &mut out);
        crate::design::states::Opened::of_actions(out)
    }
    /// Follows the links of the document while they are on screen.
    pub(crate) fn follow_links(&mut self) {
        if !self.design.prototype || self.bare {
            return;
        }
        let e = &self.tabs[self.tab].edit;
        if self.proto.tab != self.tab {
            self.proto.web = Web::default();
            self.proto.tab = self.tab;
            self.proto.draft = None
        }
        if !self.proto.vars.is_of(&e.doc) {
            self.proto.vars = Variables::of(&e.doc)
        }
        if self.proto.draft.as_ref().is_some_and(|x| e.one() != Some(x.id)) {
            self.proto.draft = None
        }
        self.proto.web.follow(&e.doc, e.page);
        if self.proto.keying.is_some_and(|r| e.one().is_none_or(|i| kalka_proto::model::read(&e.doc, i).len() <= r)) {
            self.proto.keying = None
        }
    }
}

/// What the pointer does on the canvas for this part. `true` when it is nobody else's.
pub(crate) fn pointer(k: &mut Kalka, p: &kalka_ui::Pointer, cx: &mut Cx) -> bool {
    if p.act == kalka_ui::Act::Down {
        timeline::leave_film(k)
    }
    timeline::record(k, p, cx.time()) || wires::pointer(k, p)
}
/// The command: from the picked screen, or from where the page starts.
pub(crate) fn play(k: &mut Kalka, cx: &mut Cx) {
    let m = if k.playing().is_some() { present::Msg::Leave } else { present::Msg::Open(None) };
    present::update(k, m, cx)
}

/// The command: the same in a window of its own.
pub(crate) fn play_apart(k: &mut Kalka) {
    apart::open(k, None)
}

pub fn update(k: &mut Kalka, m: Msg, cx: &mut Cx) {
    match m {
        Msg::Change(c) => {
            k.proto.keying = None;
            k.pop = None;
            k.proto.draft = None;
            edits::change(k, c)
        }
        Msg::Number(n, e) => edits::number(k, n, e),
        Msg::Bend(at, act, to) => edits::bend(k, at, act, to),
        Msg::Look(at, name, e) => {
            let Edit::Done(words) = e else { return };
            let to = crate::design::states::as_typed(&name, &words);
            let was = |k: &Kalka| Some(k.action_looks()?.values.iter().zip(&k.action_looks()?.actions).find(|x| *x.1 == at && x.0.0 == name)?.0.1.clone());
            if was(k).is_none_or(|w| w == to) {
                return;
            }
            if kalka_element::is_value(&to) { edits::change(k, Change::Look(at, name, Some(to))) } else { k.notice = Some(t("The code of the page does not take this value.").into()) }
        }
        Msg::Formula(at, e) => edits::formula(k, at, e),
        Msg::Stagger(e) => edits::stagger(k, e),
        Msg::Offers(p) => k.proto.offers = Some(p),
        Msg::Typing => {}
        Msg::Present(m) => present::update(k, m, cx),
        Msg::Line(m) => timeline::update(k, m, cx),
        Msg::Scenes(m) => scenes::update(k, m, cx),
        Msg::Sounds(m) => sounds::update(k, m),
        Msg::Card(i) => {
            let Some(id) = k.now().edit.one() else { return };
            k.pop = None;
            let to = (k.open_card(id) != Some(i)).then_some(i);
            k.proto.card = Some((id, to));
            k.design.states.close()
        }
        Msg::Use(key) => {
            k.proto.card = k.now().edit.one().map(|i| (i, None));
            crate::design::states::update(k, crate::design::states::Msg::Turn(key))
        }
        Msg::Keying(r) => k.proto.keying = Some(r),
        Msg::LinkScreens => edits::link_screens(k),
        Msg::Show(id) => {
            k.pop = None;
            let tab = k.now_mut();
            tab.edit.pick([id]);
            tab.with_sight(|e, c| e.zoom_to_picked(c));
        }
    }
}
/// Keys while the prototype plays, or while an interaction waits for its own. `true` when it took them.
pub fn key(k: &mut Kalka, key: kalka_ui::Key, mods: kalka_ui::Mods, cx: &mut kalka_ui::Cx) -> bool {
    if k.playing().is_some() {
        return present::key(k, key, mods, cx);
    }
    if k.proto.keying.is_none() && timeline::key(k, key, mods, cx) {
        return true;
    }
    let Some(r) = k.proto.keying.take() else { return false };
    let keys = codes(key, mods);
    if !keys.is_empty() {
        edits::change(k, Change::Keys(r, keys))
    }
    true
}

const NAMED: &[(kalka_ui::Key, u32, &str)] = &[
    (kalka_ui::Key::Backspace, 8, "Backspace"),
    (kalka_ui::Key::Tab, 9, "Tab"),
    (kalka_ui::Key::Enter, 13, "Enter"),
    (kalka_ui::Key::Esc, 27, "Esc"),
    (kalka_ui::Key::Space, 32, "Space"),
    (kalka_ui::Key::PageUp, 33, "Page up"),
    (kalka_ui::Key::PageDown, 34, "Page down"),
    (kalka_ui::Key::End, 35, "End"),
    (kalka_ui::Key::Home, 36, "Home"),
    (kalka_ui::Key::Left, 37, "←"),
    (kalka_ui::Key::Up, 38, "↑"),
    (kalka_ui::Key::Right, 39, "→"),
    (kalka_ui::Key::Down, 40, "↓"),
    (kalka_ui::Key::Delete, 46, "Delete"),
];
/// What a key of a number row or a sign is on browsers, which count keys and not letters.
const SIGNS: &[(char, u32)] = &[(';', 186), ('=', 187), (',', 188), ('-', 189), ('.', 190), ('/', 191), ('`', 192), ('[', 219), ('\\', 220), (']', 221), ('\'', 222)];

/// A key with what is held, as browsers number them.
pub(crate) fn codes(key: kalka_ui::Key, mods: kalka_ui::Mods) -> Vec<u32> {
    use kalka_ui::Key;
    let code = match key {
        Key::Char(c) if c.is_ascii_alphanumeric() => c.to_ascii_uppercase() as u32,
        Key::Char(c) => match SIGNS.iter().find(|s| s.0 == c) {
            Some(s) => s.1,
            None => return vec![],
        },
        Key::F(n) => 111 + n as u32,
        k => match NAMED.iter().find(|n| n.0 == k) {
            Some(n) => n.1,
            None => return vec![],
        },
    };
    // ⌘ is Ctrl where there is no ⌘.
    let cmd = if kalka_here::is_mac() { 91 } else { 17 };
    let held = [(mods.shift, 16), (mods.ctrl, 17), (mods.alt, 18), (mods.cmd, cmd)];
    held.into_iter().filter(|h| h.0).map(|h| h.1).chain([code]).collect()
}
pub(crate) fn words_of(codes: &[u32]) -> String {
    let one = |c: &u32| match *c {
        16 => "Shift".to_string(),
        17 => "Ctrl".into(),
        18 => "Alt".into(),
        91 | 93 => "Cmd".into(),
        c @ 112..=135 => format!("F{}", c - 111),
        c => match (NAMED.iter().find(|n| n.1 == c), SIGNS.iter().find(|s| s.1 == c)) {
            (Some(n), _) => n.2.into(),
            (_, Some(s)) => s.0.into(),
            _ => char::from_u32(c).filter(|c| c.is_ascii_alphanumeric()).map_or_else(|| format!("#{c}"), String::from),
        },
    };
    codes.iter().map(one).collect::<Vec<_>>().join("+")
}
