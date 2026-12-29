// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The right panel: what the selection is, and all that can be changed of it.
//!
//! - `seen` reads the picked layers together, `write` changes them: neither knows the interface.
//! - `place`, `look`, `text`, `paints`: the sections, from top to bottom; `picker` opens beside them.
//! - `bits`: what they are made of.
use crate::{Kalka, left::icon_of, shell, t};
use kalka_doc::Id;
use kalka_edit::{Holder, holder_of};
use kalka_style::color::{Format, Hsv};
use kalka_style::{Flow, flow, value};
use kalka_ui::theme::*;
use kalka_ui::{Cx, Edit, Float, Icon, Ink, Item, bx, title, txt};
use seen::{Places, Reader, Seen};
use kalka_parts::styles::StyleUse;
use picker::Slide;
pub(crate) use write::Spot;
use std::path::{Path, PathBuf};
pub(crate) use write::{Act, List};
use write::{Pen, Prop};

pub(crate) mod bind;
pub(crate) mod bits;
pub(crate) use bits::Cards;
pub(crate) mod dropper;
pub(crate) mod element;
mod alt;
mod far;
pub(crate) mod catalogue;
pub(crate) mod crop;
pub(crate) mod fonts;
mod guides;
pub(crate) mod iconify;
pub(crate) mod icons;
pub(crate) mod lacks;
mod look;
pub(crate) mod made;
mod markup;
mod modes;
mod own;
mod paints;
pub(crate) use paints::hair;
pub(crate) mod picker;
pub(crate) use own::go as go_to_screen;
pub(crate) mod pictures;
mod place;
pub(crate) use place::nothing_yet;
pub(crate) mod reel;
mod presets;
pub(crate) mod retouch;
mod rows;
pub(crate) mod seen;
pub(crate) mod shade;
pub(crate) mod shop;
pub(crate) mod space;
pub(crate) mod states;
pub(crate) mod swatch;
mod swell;
mod text;
mod tweaks;
pub(crate) mod write;

/// What a button of the panel opens.
#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug)]
pub enum Pop {
    /// What the frame can become.
    Holder,
    More,
    /// The ways to have more pixels in a picture.
    Larger,
    Tag,
    Arrange,
    Pin(bool),
    Size(bool),
    Gap,
    Unit(bool, usize),
    Blend,
    /// The modes of every collection, and those of one.
    Modes,
    Mode(usize),
    Paint(Spot),
    StrokeAlign,
    StrokeSettings,
    EffectKind(usize),
    EffectBlend(usize),
    EffectWord(usize),
    EffectSide(usize),
    /// What a layout guide is made of, and where it gathers.
    Guide(usize),
    Gather(usize),
    /// All the live backgrounds.
    Shades,
    /// What an object in space is made of.
    Finish,
    /// What an object in space does by itself.
    Motion,
    /// A colour of the page, changed wherever it is.
    Made,
    Fonts,
    /// The same list, for a font to stand in for one that is missing.
    Instead,
    FontSettings,
    /// The variables a field can be.
    Bind(bind::Slot),
    /// What can be done with the tweaks of an artboard, their fonts, and one of their presets.
    Tweaks,
    TweakFont,
    TweakPreset,
    /// The type of a form field.
    FieldKind,
    /// The states a layer can be given, and the properties one can set.
    States,
    StateMore,
    /// The picker of icons, to place one or to put it in place of the one selected.
    Icons,
    SwapIcon,
    /// The sets that all the icons in hand can change to.
    IconSets,
    Weight,
    /// What the layer has of its own at the size of its screen, in a section.
    Own(own::Part),
    Line,
    Spacing,
    Case,
    Text,
}
impl Pop {
    /// A menu closes once something is picked in it.
    fn is_menu(self) -> bool {
        !matches!(self, Pop::Paint(_) | Pop::Made | Pop::StrokeSettings | Pop::Text | Pop::FontSettings | Pop::Icons | Pop::SwapIcon | Pop::IconSets | Pop::Bind(_))
    }
}
/// What is open in a popover.
#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug)]
pub enum Inner {
    Blend,
    Format,
    Kind,
    Scale,
    Direction,
    Truncation,
    IconSets,
}

#[derive(Clone, Debug)]
pub enum Msg {
    Tab(bool),
    Inner(Option<Inner>),
    Set(Prop, Edit),
    Do(Act),
    /// Makes a section, a frame or a group of the layer.
    Become(kalka_doc::Id, Holder),
    /// A collection, and the mode the canvas shows.
    ShowMode(usize, usize),
    /// The same on the picked layers; none is the one around them.
    Mode(usize, Option<usize>),
    OpenTheme,
    /// Shows the section of the tag and the classes.
    AskMarkup,
    Tag(&'static str),
    Classes(kalka_doc::Id, Edit),
    ResetLook,
    UpdateClass,
    /// Makes items of the lines of a text, or lines again.
    Lines(Option<kalka_edit::List>),
    ToggleLayout,
    FourPads,
    FourCorners,
    /// Shows the settings of an effect, or puts them away.
    OpenEffect(usize),
    OpenGuide(usize),
    /// Takes the eyedropper, for a paint or one of its stops.
    Dropper(Option<(Spot, Option<usize>)>),
    /// The pointer, while the eyedropper is held.
    Drop(kalka_ui::Pointer),
    /// Something dragged in the picker: from 0 to 1 across and down, and whether it is let go.
    Slide(Spot, Slide, (f32, f32), bool),
    /// A colour typed, for a paint or one of its stops.
    Color(Spot, Option<usize>, String),
    /// A number of the colour in the format shown; its hue when there is none.
    Part(Spot, Option<usize>, Edit),
    Format(Format),
    PickStop(usize),
    NewStop(Spot, f32),
    /// A stop pressed, then dragged: places are along the window, one for the bar's width.
    HoldStop(usize, f32),
    MoveStop(Spot, f32, bool),
    ChooseImage(Spot),
    Reel(reel::Msg),
    /// Takes the picture of a paint in hand, on the canvas.
    Crop(Spot),
    Lacks(lacks::Msg),
    Made(made::Msg),
    Icons(icons::Msg),
    Bind(bind::Msg),
    Tweaks(tweaks::Msg),
    Element(element::Msg),
    Alt(alt::Msg),
    Retouch(retouch::Msg),
    /// Brings the files of other sites into the document.
    LoadFar,
    States(states::Msg),
    Own(own::Msg),
    Space(space::Msg),
    FindFont(String),
    FontAt(usize),
    /// The pointer is over a font of the list, or no longer.
    TryFont(shop::Trying, bool),
    ChooseFonts,
    DropFonts(Vec<PathBuf>),
    /// In the list of fonts: shows those that can be added, or goes back.
    AddFonts(bool),
    Sampling(bool),
    FindFree(String),
    FreeSample(String),
    /// Takes a family of the catalogue, by its id, for the picked texts or only for the document.
    Free(String, bool),
    TryAgain,
    FontSource(shop::Source),
    ClearFonts,
    /// Opens a group of sizes.
    Sizes(usize),
    NewFrame(usize, usize),
    /// A paint carried up or down its list: how far, and whether it is let go.
    Carry(List, usize, f32, bool),
    /// The pointer comes on a live background of the list, or leaves it.
    TryShade(kalka_shade::Preset, bool),
}

#[derive(Default)]
pub struct State {
    /// The Prototype tab is on.
    pub(crate) prototype: bool,
    reader: Reader,
    modes: modes::Modes,
    markup: markup::Markup,
    inner: Option<Inner>,
    /// What the number was when its label began to be dragged.
    from: Option<f32>,
    /// How many steps there were before the words being typed took a look a slider still changes.
    typed: Option<usize>,
    four_pads: bool,
    four_corners: bool,
    /// The effect whose settings show.
    effect: Option<usize>,
    /// The live background the canvas shows meanwhile.
    trying: Option<kalka_shade::Preset>,
    /// The font under the pointer in a list, on the canvas meanwhile.
    trying_font: Option<shop::Trying>,
    guide: Option<usize>,
    pub(crate) dropper: Option<dropper::Dropper>,
    pub(crate) crop: Option<crop::Crop>,
    /// The colour as the person made it: grey keeps the hue it came from.
    hsv: Hsv,
    format: Format,
    stop: usize,
    /// How far the stop held is from the pointer.
    held: f32,
    pictures: pictures::Pictures,
    reel: reel::Reel,
    pub(crate) fonts: fonts::Fonts,
    lacks: lacks::Lacks,
    made: made::Made,
    pub(crate) icons: icons::Icons,
    pub(crate) bind: bind::State,
    tweaks: tweaks::State,
    element: element::State,
    /// The picked picture, and what is said of it.
    picture: Option<(Id, Option<String>)>,
    retouch: retouch::State,
    far: far::Far,
    pub(crate) states: states::State,
    own: own::State,
    pub(crate) space: space::State,
    /// What is typed to find a font, and the one the arrows are on.
    query: String,
    font_at: Option<usize>,
    /// The same in the window that adds fonts, and the words shown in each.
    /// The list of fonts gave its place to those that can be added.
    adding: bool,
    free_query: String,
    /// The words the samples show are being typed.
    sampling: bool,
    free_sample: String,
    sizes: Option<usize>,
    /// The paint carried, and where it would go.
    carried: Option<(List, usize, usize)>,
    rows: rows::Rows,
    /// The document, the layers and the style the panel was about in the last frame, and whether this one
    /// is about others: nothing moves in it then.
    about: (u64, Vec<Id>, Option<Id>),
    turned: bool,
    /// The page the panel is about, and when it turned to it: its colours and its fonts are read a few frames after.
    page: Option<(u64, Id)>,
    paged: Option<kalka_here::Instant>,
    /// Something new has to be brought in sight.
    show: bool,
    /// The style whose card is open: the controls change it, not the selection.
    style: Option<(Id, Reader)>,
}

impl State {
    /// What is known of what the controls change.
    fn hand(&self) -> &Reader {
        self.style.as_ref().map_or(&self.reader, |s| &s.1)
    }
    /// What is known of the layers picked, never of a style.
    pub(crate) fn picked(&self) -> Option<&Seen> {
        self.reader.seen.as_ref()
    }
    /// The style that the controls change in place of the selection.
    pub(crate) fn style(&self) -> Option<Id> {
        self.style.as_ref().map(|s| s.0)
    }
    pub(crate) fn style_seen(&self) -> Option<&Seen> {
        self.style.as_ref()?.1.seen.as_ref()
    }
    pub(crate) fn set_style(&mut self, id: Option<Id>) {
        if self.style() != id {
            self.style = id.map(|i| (i, Reader::default()));
            (self.effect, self.guide, self.stop, self.carried) = (None, None, 0, None)
        }
    }
    /// Where the fonts downloaded to show their names are kept.
    pub(crate) fn remember(&mut self, folder: &Path) {
        self.fonts.web.folder = Some(folder.join("font-names"))
    }
}

impl Kalka {
    /// The layers that the controls of the panel change.
    fn in_hand(&self) -> Vec<Id> {
        self.design.style().map_or_else(|| self.now().edit.picked().to_vec(), |s| vec![s])
    }
    /// Takes what came from the web for the document.
    pub(crate) fn take_far(&mut self) {
        far::woken(self)
    }
    /// Before each frame.
    pub(crate) fn frame_design(&mut self) -> bool {
        let more = own::arrive(self) | self.follow_design();
        let (d, tab) = (&mut self.design, &self.tabs[self.tab]);
        d.turned = d.about.0 != tab.care.id || d.about.1 != tab.edit.picked() || d.about.2 != d.style.as_ref().map(|s| s.0);
        let page = Some((tab.care.id, tab.edit.body()));
        if d.page != page {
            (d.page, d.paged) = (page, Some(kalka_here::Instant::now()))
        }
        if d.turned {
            d.about = (tab.care.id, tab.edit.picked().to_vec(), d.style.as_ref().map(|s| s.0))
        }
        d.turned |= tab.edit.picked().is_empty() && d.paged.is_some_and(|t| t.elapsed() < PAGE_READ);
        let seen = d.style.as_ref().map_or(&d.reader, |s| &s.1).seen.as_ref();
        d.rows.follow(|l| seen.and_then(|s| s.len_of(l)).unwrap_or(0));
        more
    }
    /// Reads the selection for the panel, once the canvas knows where layers are.
    pub(crate) fn follow_design(&mut self) -> bool {
        if !matches!(self.pop, Some(shell::Pop::Design(_))) {
            self.design.inner = None
        }
        if self.pop != Some(shell::Pop::Design(Pop::Shades)) {
            self.design.trying = None
        }
        if self.pop != Some(shell::Pop::Design(Pop::Instead)) {
            self.design.lacks.replacing = None
        }
        if !matches!(self.pop, Some(shell::Pop::Design(Pop::Fonts | Pop::Instead))) {
            self.design.query.clear();
            self.design.font_at = None;
            self.design.adding = false;
            self.design.sampling = false;
            self.design.free_query.clear();
            self.design.free_sample.clear()
        }
        let shows = matches!(self.pop, Some(shell::Pop::Design(Pop::Fonts | Pop::Instead)));
        // One that was chosen stays until it has come: the text would go back to its font for a moment.
        if (!shows || self.design.adding) && self.design.fonts.wanted.is_none() {
            self.design.trying_font = None
        }
        self.design.fonts.browse(shows, self.own.prefs.online_fonts, &self.wake);
        if self.design.hand().seen.as_ref().is_some_and(|s| s.is_text()) {
            self.design.fonts.start(&self.wake)
        }
        if std::mem::take(&mut self.design.show) {
            self.now_mut().with_sight(|e, c| e.zoom_to_picked(c));
        }
        far::follow(self);
        let tab = &self.tabs[self.tab];
        if !tab.edit.doc.is_editing() {
            self.design.lacks.tend(tab.care.id, &tab.edit, &mut self.design.fonts, self.own.prefs.online_fonts, &self.wake)
        }
        let reads = self.follow_made();
        let tab = &self.tabs[self.tab];
        self.design.modes.follow(self.tab, &tab.edit);
        self.design.tweaks.follow(self.tab, &tab.edit, &self.design.modes.vars);
        self.design.markup.follow(self.tab, &tab.edit);
        self.design.element.follow(self.tab, &tab.edit);
        self.design.states.follow(self.tab, &tab.edit);
        self.design.own.follow(tab.care.id, &tab.edit, tab.site.is_some());
        let hidden = self.design.prototype && !self.design.states.is_use_open();
        let shown = states::show_on(&mut self.tabs[self.tab], &mut self.design.states, hidden);
        let tab = &self.tabs[self.tab];
        let Some(c) = &tab.canvas else { return false };
        let mut readers = vec![];
        if let Some((id, r)) = &mut self.design.style {
            r.follow(self.tab, &tab.edit, &[*id], c);
            readers.push(r)
        }
        let again = self.design.reader.follow(self.tab, &tab.edit, tab.edit.picked(), c);
        let read = self.design.reader.fresh;
        if read {
            let said = kalka_style::Said { doc: &tab.edit.doc, rules: &self.design.reader.rules };
            self.design.picture = alt::look(said, tab.edit.picked())
        }
        readers.push(&mut self.design.reader);
        for r in readers {
            if std::mem::take(&mut r.fresh)
                && let Some(s) = &mut r.seen
            {
                let lines = s.strokes.iter_mut().flat_map(|s| &mut s.list).map(|s| &mut s.paint);
                s.fills.iter_mut().chain(&mut s.behind).flatten().chain(lines).for_each(|f| pictures::find(f, &tab.files))
            }
        }
        if read {
            self.follow_retouch()
        }
        let keyed = self.keyed_color();
        let looks = self.action_looks();
        if let Some(s) = &mut self.design.reader.seen {
            s.state = self.design.states.opened().or(looks);
            s.keyed = keyed
        }
        again || shown || reads
    }
    /// Changes the picked layers. `held` leaves the step of undo open: the gesture goes on.
    fn redesign(&mut self, label: &str, held: bool, f: impl FnOnce(&mut Pen)) {
        self.follow_design();
        let at = self.tab;
        let ids = self.in_hand();
        let r = self.design.hand();
        let (Some(seen), rules) = (&r.seen, &r.rules) else { return };
        let files = self.tabs[at].files.clone();
        let ink = |k: &Kalka| seen::page_ink(&k.tabs[at].edit.doc, k.tabs[at].edit.body());
        let was = ink(self);
        let mut typed = self.design.typed;
        let copies = self.tabs[at].with_sight(|e, c| {
            let typing = e.typing().is_some();
            let gone_on = typed.filter(|_| typing && e.doc.is_editing());
            if typing && gone_on.is_none() {
                // The words typed before are a step of their own.
                e.doc.commit()
            }
            let before = gone_on.unwrap_or_else(|| e.doc.steps());
            if !e.doc.is_editing() {
                e.doc.begin(label)
            }
            let places = Places::new(e, c);
            let mut p = Pen { e, ids, at: &places, rules, seen, files: &files, quick: held, copies: vec![], solids: vec![] };
            f(&mut p);
            let (copies, solids) = (p.copies, p.solids);
            // What a slider changes is drawn as it goes.
            e.doc.tend();
            if typing {
                // Each look given to words is a step: a slider makes one of them all.
                e.doc.reopen(before)
            }
            typed = (typing && held).then_some(before);
            if !held && copies.is_empty() && solids.is_empty() {
                e.doc.commit()
            }
            (copies, solids)
        });
        let (copies, solids) = copies.unwrap_or_default();
        self.design.typed = typed;
        // Who picks a colour for the page wants to see it.
        if ink(self) != was && !self.own.prefs.page_background {
            self.own.prefs.set(|p| p.page_background = true)
        }
        self.design.pictures.held = held;
        self.design.pictures.waiting = !copies.is_empty();
        self.make_copies(copies);
        self.draw_solids(solids, held)
    }
}

pub fn update(k: &mut Kalka, m: Msg, _: &mut Cx) {
    match m {
        Msg::Tab(p) => k.design.prototype = p,
        Msg::Inner(i) => k.design.inner = i,
        Msg::FourPads => k.design.four_pads = !k.design.four_pads,
        Msg::FourCorners => k.design.four_corners = !k.design.four_corners,
        Msg::Set(p, edit) => set(k, p, edit),
        Msg::Become(id, to) => {
            k.pop = None;
            k.now_mut().with_sight(|e, c| e.turn_into(c, id, to));
        }
        Msg::ShowMode(c, m) => modes::show(k, c, m),
        Msg::Mode(c, m) => modes::set(k, c, m),
        Msg::OpenTheme => modes::open_theme(k),
        Msg::AskMarkup => markup::ask(k),
        Msg::Tag(tag) => markup::choose_tag(k, tag),
        Msg::Classes(id, Edit::Done(words)) => markup::type_classes(k, id, &words),
        Msg::Classes(..) => {}
        Msg::ResetLook => markup::with_class(k, "Reset", kalka_style::classes::reset_look),
        Msg::UpdateClass => markup::with_class(k, "Update class", kalka_style::classes::update_class),
        Msg::Lines(to) => {
            let e = &mut k.now_mut().edit;
            let now = [kalka_edit::List::Bullets, kalka_edit::List::Numbers].into_iter().find(|l| e.is_list(*l));
            if now != to && let Some(l) = to.or(now) {
                e.flip_list(l)
            }
        }
        Msg::ToggleLayout => k.redesign("Auto layout", false, |p| {
            let on = p.seen.flow == Some(Flow::Free);
            for id in p.ids.clone() {
                let at = p.at;
                let place = |d: &kalka_doc::Doc, i| at.of(d, i);
                let to = if on { flow::best(kalka_style::Said { doc: &p.e.doc, rules: p.rules }, id, &place) } else { Flow::Free };
                flow::set_flow(&mut p.e.doc, p.rules, id, to, &place)
            }
        }),
        Msg::OpenEffect(i) => k.design.effect = (k.design.effect != Some(i)).then_some(i),
        Msg::Dropper(to) => dropper::start(k, to),
        Msg::Drop(p) => dropper::point(k, p),
        Msg::OpenGuide(i) => k.design.guide = (k.design.guide != Some(i)).then_some(i),
        Msg::Slide(x, what, at, last) => picker::slide(k, x, what, at, last),
        Msg::Color(x, stop, words) => picker::type_color(k, x, stop, &words),
        Msg::Part(x, i, edit) => picker::type_part(k, x, i, &edit),
        Msg::Format(f) => (k.design.format, k.design.inner) = (f, None),
        Msg::PickStop(i) => k.design.stop = i,
        Msg::NewStop(x, at) => {
            k.redesign("Add a stop", false, |p| p.act(Act::AddStop(x, at)));
            k.follow_design();
            // It is the one to colour now.
            let f = k.design.hand().seen.as_ref().and_then(|s| s.paint(x));
            k.design.stop = f.and_then(|f| f.stops.iter().rposition(|s| s.at <= at)).unwrap_or(0)
        }
        Msg::HoldStop(i, at) => {
            k.design.stop = i;
            k.design.held = at
        }
        Msg::MoveStop(x, at, last) => {
            let (by, i) = (at - k.design.held, k.design.stop);
            let was = k.design.hand().seen.as_ref().and_then(|s| Some(s.paint(x)?.stops.get(i)?.at));
            let Some(from) = k.design.from.or(was) else { return };
            k.design.from = (!last).then_some(from);
            if by != 0.0 || !last {
                picker::slide(k, x, Slide::Stop(i), ((from + by).clamp(0.0, 1.0), 0.0), last)
            }
        }
        Msg::TryShade(p, true) => k.design.trying = Some(p),
        // The pointer may be on another already.
        Msg::TryShade(p, false) => k.design.trying = k.design.trying.filter(|t| *t != p),
        Msg::Lacks(m) => lacks::update(k, m),
        Msg::Made(m) => made::update(k, m),
        Msg::Icons(m) => icons::update(k, m),
        Msg::Bind(m) => bind::update(k, m),
        Msg::Tweaks(m) => tweaks::update(k, m),
        Msg::LoadFar => far::load(k),
        Msg::Element(m) => element::update(k, m),
        Msg::Alt(m) => alt::update(k, m),
        Msg::Retouch(m) => retouch::update(k, m),
        Msg::States(m) => states::update(k, m),
        Msg::Own(m) => own::update(k, m),
        Msg::Space(m) => space::update(k, m),
        Msg::FindFont(q) => (k.design.query, k.design.font_at) = (q, Some(0)),
        Msg::FontAt(i) => {
            k.design.trying_font = shop::at(k, i);
            k.design.font_at = Some(i)
        }
        Msg::TryFont(f, true) => k.design.trying_font = Some(f),
        // The pointer may be on another already.
        Msg::TryFont(f, false) => {
            k.design.trying_font.take_if(|t| *t == f);
        }
        Msg::ChooseFonts => k.ask_fonts(),
        Msg::DropFonts(files) => k.read_fonts(k.now().care.id, files),
        Msg::AddFonts(on) => k.design.adding = on,
        Msg::Sampling(on) => {
            k.design.sampling = on;
            k.design.free_sample.clear()
        }
        Msg::FindFree(q) => k.design.free_query = q,
        Msg::FreeSample(s) => k.design.free_sample = s,
        Msg::Free(id, uses) => {
            if uses {
                k.pop = None
            }
            k.add_free(&id, uses)
        }
        Msg::TryAgain => k.design.fonts.web.ask_list(),
        Msg::FontSource(s) => k.own.prefs.set(|p| {
            let one = s.of_mut(p);
            *one = !*one
        }),
        Msg::ClearFonts => {
            let wake = k.wake.clone();
            k.design.fonts.web.open(&wake);
            k.design.fonts.web.clear();
            k.pop = None
        }
        Msg::Sizes(i) => k.design.sizes = (k.design.sizes != Some(i)).then_some(i),
        Msg::NewFrame(g, i) => presets::add(k, g, i),
        Msg::Carry(list, i, by, last) => {
            let many = k.design.hand().seen.as_ref().and_then(|s| s.len_of(list)).unwrap_or(0);
            let to = (i as f32 + (by / paints::ROW).round()).clamp(0.0, many.saturating_sub(1) as f32) as usize;
            k.design.carried = (!last).then_some((list, i, to));
            k.design.effect = None;
            if last && to != i {
                k.design.rows.go(list, i, to);
                k.redesign("Reorder", false, |p| p.act(Act::Move(list, i, to)))
            }
        }
        Msg::ChooseImage(x) => k.ask_picture(x),
        Msg::Crop(x) => crop::start(k, x),
        Msg::Reel(m) => reel::update(k, m),
        Msg::Do(a) => {
            if matches!(a, Act::Family(_)) {
                // One still on its way would take the place of this one.
                k.design.fonts.wanted = None
            }
            if k.design.inner.take().is_none()
                && let Some(shell::Pop::Design(p)) = k.pop
                && p.is_menu()
            {
                k.pop = None
            }
            // Showing the settings of one that is gone would open another's.
            if let Act::Remove(List::Guides, i) = a && k.design.guide.is_some_and(|g| g >= i) {
                k.design.guide = None
            }
            if let Act::Remove(list, i) = a {
                k.design.rows.cut(list, i)
            }
            // A new shadow is there to be set.
            if a == Act::Add(List::Effects) {
                k.design.effect = k.design.hand().seen.as_ref().and_then(|s| s.len_of(List::Effects))
            }
            let crops = if let Act::Scale(x, kalka_style::Scale::Crop) = a { Some(x) } else { None };
            k.redesign("Change the design", false, |p| p.act(a));
            if let Some(x) = crops {
                crop::start(k, x)
            }
        }
    }
}

fn set(k: &mut Kalka, p: Prop, edit: Edit) {
    k.follow_design();
    let now = k.design.hand().seen.as_ref().and_then(|s| p.of(s));
    let bound = k.design.hand().seen.as_ref().is_some_and(|s| bind::Slot::Number(p).follows(s) != bind::Follows::Nothing);
    if let (true, Edit::Done(s)) = (bound, &edit) && bind::is_name(k, bind::Slot::Number(p), s) {
        return;
    }
    let (to, held) = match edit {
        Edit::Typing(_) => return,
        Edit::Done(s) => match value::typed(&s).filter(|n| n.is_finite() && (bound || now.is_none_or(|is| value::show(is, 2) != value::show(*n, 2)))) {
            Some(n) => (n, false),
            // As many columns as there is room for.
            None if s.trim().eq_ignore_ascii_case("auto") && let Prop::Guide(i, write::GuidePart::Count) = p => return k.redesign("Change a value", false, |p| p.act(Act::GuideFits(i))),
            None => return,
        },
        Edit::Step(by) => (now.unwrap_or(0.0) + by * p.step(), false),
        Edit::Scrub(by, last) => {
            let from = *k.design.from.get_or_insert(now.unwrap_or(0.0));
            if last {
                k.design.from = None
            }
            (from + (by * p.step() * 10.0).round() / 10.0, !last)
        }
    };
    k.redesign("Change a value", held, |pen| pen.set(p, to))
}

/// What the canvas shows behind the artboards: the app's own, or what the page says when the person
/// wants it.
pub fn ground(k: &Kalka) -> Ink {
    ground_of(k, None)
}
/// The ground of the page with this body, of the one shown without.
pub fn ground_of(k: &Kalka, body: Option<kalka_doc::Id>) -> Ink {
    let own = || {
        let e = &k.tabs.get(k.tab)?.edit;
        seen::page_ink(&e.doc, body.unwrap_or(e.body()))
    };
    if k.own.prefs.page_background && let Some(c) = own() { swatch::over(CANVAS, c) } else { CANVAS }
}

/// How long what a page is made of takes to be read, at most: until then nothing in the panel moves by itself.
const PAGE_READ: std::time::Duration = std::time::Duration::from_millis(600);

pub fn view<'a>(k: &'a Kalka, ui: &mut bits::U<'a>) {
    let was = ui.at_once(k.design.turned);
    panel(k, ui);
    ui.at_once(was);
}
fn panel<'a>(k: &'a Kalka, ui: &mut bits::U<'a>) {
    use bits::msg;
    if k.shows_launch() && k.now().canvas.is_some() {
        return crate::export::launch::view(ui, k);
    }
    if k.shows_export() && k.now().canvas.is_some() {
        return crate::export::view(ui, k);
    }
    if crate::build::panel(k, ui) {
        return;
    }
    let site = k.site().is_some();
    if site {
        crate::build::pick_head(k, ui)
    }
    if !site {
    ui.row("tabs", bx().fill_w().h(46.0).mid().gap(4.0).pad_xy(8.0, 0.0), |ui| {
        for (words, p) in [("Design", false), ("Prototype", true)] {
            let on = k.design.prototype == p;
            ui.row(words, bx().h(30.0).center().pad_xy(10.0, 0.0).round(6.0).bg(if on { PILL } else { Ink::CLEAR }).hover(if on { PILL } else { FIELD }), |ui| {
                ui.text(t(words), if on { title() } else { txt(13.0).color(INK_MUTED) });
            })
            .on_click(msg(Msg::Tab(p)));
        }
    });
    ui.hline();
    }
    let tab = k.now();
    if k.design.prototype && !site {
        return crate::proto::view(k, ui);
    }
    if tab.canvas.is_none() {
        return;
    }
    let e = &tab.edit;
    if e.picked().is_empty() && e.tool != kalka_edit::Tool::Frame {
        return place::page(ui, k);
    }
    ui.show_end("body", k.design.markup.times);
    ui.col("body", bx().fill().pads(14.0, 4.0, 14.0, 20.0).scroll(), |ui| {
        let (Some(first), Some(s)) = (e.picked().first().copied(), k.design.reader.seen.as_ref()) else { return presets::view(ui, k) };
        let c = bits::Cards::new(k, s);
        let many = e.picked().len();
        if many > 1 || !crate::parts::head(k, ui, first) {
            ui.row("layer", bx().fill_w().h(44.0).mid().gap(9.0), |ui| {
                let icon = if many > 1 { Icon::Layers } else { icon_of(&e.doc, first) };
                match holder_of(&e.doc, first).filter(|_| many == 1) {
                    Some(now) => becomes(ui, c, first, icon, now),
                    None => {
                        ui.icon(icon, 14.0, INK_MUTED);
                    }
                }
                ui.text(if many > 1 { format!("{many} {}", t("layers")) } else { e.doc.layer_name(first) }, txt(14.0).semibold().fill());
                markup::more(ui, c)
            });
        }
        if many == 1 {
            own::strip(ui, c);
            crate::parts::sections(k, ui, first)
        }
        tweaks::section(ui, c);
        far::section(ui, c);
        element::sections(ui, c);
        icons::section(ui, c);
        space::object(ui, c);
        place::position(ui, c);
        place::constraints(ui, c);
        place::layout(ui, c);
        look::appearance(ui, c);
        if s.is_text() {
            text::typography(ui, c)
        }
        icons::all_here(ui, k);
        alt::section(ui, c);
        let lined = paints::lists(ui, c);
        let lined = shade::view(ui, c, lined);
        let lined = guides::view(ui, c, lined);
        let lined = markup::section(ui, c, lined);
        let lined = states::section(ui, c, lined);
        let lined = modes::of_frame(ui, c, lined);
        crate::export::section(ui, k, lined)
    });
}

/// The drawing of what holds layers, which opens what it can become.
fn becomes<'a>(ui: &mut bits::U<'a>, c: bits::Cards, id: kalka_doc::Id, icon: Icon, now: Holder) {
    let e = &c.k.now().edit;
    let press = bits::open(c, Pop::Holder);
    // 6 over the edge: the drawing stays on the line of the fields.
    ui.stack("becomes", bx().size(32.0, 28.0), |ui| {
        let open = c.is_open(Pop::Holder);
        ui.row("open", bx().size(38.0, 28.0).mid().gap(4.0).pads(6.0, 0.0, 0.0, 0.0).round(6.0).bg(if open { FIELD } else { Ink::CLEAR }).hover(FIELD).float(Float::At(-6.0, 0.0)), |ui| {
            ui.icon(icon, 14.0, INK_MUTED);
            ui.icon(Icon::ChevronDown, 12.0, INK_FAINT);
        })
        .tip(t("Convert to"), "")
        .on_press(move |_| press.clone());
        if open {
            let items = Holder::ALL.map(|h| {
                let icon = [Icon::LayoutGrid, Icon::Frame, Icon::Group][h as usize];
                Item::new(t(h.name()), bits::msg(Msg::Become(id, h))).icon(icon).on(h == now).off(!e.can_turn_into(id, h))
            });
            ui.menu("menu", Float::Under(4.0), 160.0, items.into(), bits::CLOSE)
        }
    });
}

/// The values of a style, on its card.
pub(crate) fn one_list<'a>(ui: &mut bits::U<'a>, c: Cards<'a>, u: StyleUse) {
    match u {
        StyleUse::Fill | StyleUse::Stroke => paints::one(ui, c, write::List::Fills),
        StyleUse::Effect => paints::one(ui, c, write::List::Effects),
        StyleUse::Text => text::typography(ui, c),
        StyleUse::Grid => {
            guides::view(ui, c, true);
        }
    }
}
