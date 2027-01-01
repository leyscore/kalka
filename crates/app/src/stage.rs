// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The canvas: what the pointer does on it, and what is drawn over the pages.
use crate::shell::Pop;
use crate::{Kalka, agent, design, layout, marks, names, panes, parts, people, proto, screens, tool_bar};
use crate::files::Files;
use crate::marks::Seen;
use kalka_canvas::{Camera, Canvas, Wake};
use kalka_doc::{Id, name};
use kalka_edit::{Editor, Frame, Go, Grip, Guide, Habits, Press, Reach, Shape, Sight, Tool};
use kalka_ui::theme::*;
use kalka_vector::Pt;
use std::sync::Arc;
use kalka_here::Instant;
use std::time::Duration;
use kalka_ui::{Act, Button, Cursor, Cx, Key, Mods, Painter, Pointer, Rect, Typed, Ui, bx, txt};

#[derive(Clone, Debug)]
pub enum Msg {
    /// In a pane the editor may not be in yet.
    Pointer(Option<u32>, Pointer),
    /// Work goes on in this pane.
    Pane(u32),
    Type(Typed),
}

#[derive(Default)]
pub struct State {
    /// Space is held: the hand, until it is let go.
    space: bool,
    /// Where the other button was pressed, on the canvas.
    pub(crate) asked: (f32, f32),
    /// When the caret last moved: it does not blink at once.
    typed: f64,
    names: names::State,
    /// The digit last typed for the opacity, and when: the next one can be its second.
    digit: Option<(Instant, f32)>,
    /// Canvases of closed tabs, to give back to the card.
    pub(crate) gone: Vec<Canvas>,
}

pub const RULER: f32 = 20.0;

pub fn update(k: &mut Kalka, m: Msg, cx: &mut Cx) {
    let p = match m {
        Msg::Pointer(None, p) => p,
        Msg::Pointer(Some(id), p) => match p.act {
            Act::Down => {
                k.now_mut().go_to_pane(id);
                p
            }
            _ => {
                if let Some(o) = k.now_mut().panes.other(id) {
                    turn(&mut o.view.camera, &p);
                    return;
                }
                p
            }
        },
        Msg::Pane(id) => return k.now_mut().go_to_pane(id),
        Msg::Type(t) => {
            k.stage.typed = cx.time();
            return write(k, t);
        }
    };
    if matches!(p.act, Act::Down | Act::Drag) {
        k.stage.typed = cx.time()
    }
    agent::live::point(k, &p);
    let space = k.stage.space;
    let mods = p.mods;
    let press = Press { x: p.x, y: p.y, shift: mods.shift, alt: mods.alt, cmd: mods.cmd, clicks: p.clicks, pan: space || p.button == Button::Middle };
    if p.act == Act::Down {
        cx.blur();
        k.pop = None
    }
    if !press.pan && (agent::point::pointer(k, &p) || people::pointer(k, &p, cx) || screens::pointer(k, &p) || proto::pointer(k, &p, cx) || parts::mark_pointer(k, &p)) {
        return;
    }
    if !press.pan && (design::retouch::pointer(k, &p) || design::crop::pointer(k, &p) || design::space::pointer(k, &p)) {
        return;
    }
    if p.act == Act::Down && p.button == Button::Left && !press.pan && k.now().edit.tool.picks() && agent::finished::press(k, p.x, p.y) {
        return;
    }
    if p.act == Act::Down && p.clicks == 2 && !press.pan && p.button == Button::Left && design::space::press_twice(k, p.x, p.y) {
        return;
    }
    // Twice on a padding or a gap, its value is typed.
    if p.act == Act::Down && p.clicks == 2 && !press.pan && p.button == Button::Left {
        let t = k.now();
        let on = t.canvas.as_ref().and_then(|c| t.edit.knob_at(c, p.x, p.y));
        if let Some(n @ (kalka_edit::Knob::Padding(_) | kalka_edit::Knob::Gap)) = on {
            k.knob = crate::knob::State::new(k, n, (p.rect.x + p.x, p.rect.y + p.y));
            k.pop = Some(Pop::Knob(n));
            return;
        }
    }
    if p.act == Act::Down && p.button == Button::Right {
        k.stage.asked = k.now().edit.camera.to_canvas(p.x, p.y);
        // The name of a screen is a handle of it for this button too.
        let (at, name) = (k.stage.asked, k.stage.names.at(p.x, p.y));
        k.now_mut().with_sight(|e, s| e.pick_for_menu(s, name.filter(|n| e.doc.is_layer(*n)), at, mods.cmd));
        k.pop = Some(Pop::Context(p.rect.x + p.x, p.rect.y + p.y));
        return;
    }
    // The notches of a wheel are steps: the view goes from one to the next.
    if let Act::Wheel { smooth: false, .. } = p.act {
        let calm = k.moves_nothing();
        return k.now_mut().fly(cx, calm, crate::fly::NOTCH, |t| turn(&mut t.edit.camera, &p));
    }
    let ruled = k.has_rulers();
    let habits = habits(k);
    k.now_mut().edit.habits = habits;
    let on_ruler = ruled && (p.x < RULER || p.y < RULER);
    let kept = std::mem::take(&mut k.stage.names);
    let names = &kept;
    k.now_mut().with_sight(|e, s| match p.act {
        // The left ruler gives those that stand; the corner, none.
        Act::Down if on_ruler && !press.pan => {
            if (p.x < RULER) != (p.y < RULER) {
                e.pull_new_guide(p.x < RULER)
            }
        }
        Act::Down if ruled && !press.pan && let Some(g) = guide_under(e, s, p.x, p.y) => e.pull_guide(g),
        Act::Drag if e.is_pulling().is_some() => e.drag_guide(s, press, on_ruler),
        Act::Up if e.is_pulling().is_some() => e.drop_guide(mods.alt),
        Act::Hover if on_ruler => e.hover = None,
        Act::Down if names::press(e, names, press) => {}
        Act::Down => e.press(s, press),
        Act::Drag => e.drag(s, press),
        Act::Up => e.release(s, press),
        Act::Hover => {
            e.point(s, p.x, p.y, mods.cmd, mods.shift, mods.alt);
            if let Some(id) = names.at(p.x, p.y).filter(|_| e.tool.picks() && e.points().is_none()) {
                e.hover = Some(id)
            }
        }
        Act::Leave => e.hover = None,
        _ => {
            turn(&mut e.camera, &p);
        }
    });
    k.stage.names = kept;
    if p.act == Act::Down && p.clicks == 2 && !press.pan && p.button == Button::Left && k.now().edit.tool == kalka_edit::Tool::Move {
        crate::over_field::open(k, (p.x, p.y), (p.rect.x, p.rect.y))
    }
}

/// The wheel and two fingers move the view, or zoom it.
fn turn(c: &mut Camera, p: &Pointer) {
    match p.act {
        // The wheel of a mouse with ⌘ zooms, and so do two fingers.
        Act::Wheel { dy, smooth, .. } if p.mods.cmd || p.mods.ctrl => {
            let by = (dy * if smooth { 0.01 } else { 0.004 }).exp();
            c.zoom_at(p.x, p.y, c.zoom * by)
        }
        Act::Wheel { dx, dy, smooth } => {
            // A mouse has one wheel: Shift turns it on its side.
            let (dx, dy) = if p.mods.shift && !smooth && dx == 0.0 { (dy, 0.0) } else { (dx, dy) };
            c.pan(dx, dy)
        }
        Act::Pinch(by) => c.zoom_at(p.x, p.y, c.zoom * (1.0 + by)),
        _ => {}
    }
}

/// The canvas of a tab: pages are read from its files.
pub(crate) fn canvas(files: Arc<Files>, wake: Wake) -> Canvas {
    Canvas::new(Arc::new(move |f| files.data(f)), wake)
}

/// The keys that go to the words; the others are shortcuts, as everywhere.
fn is_for_words(t: &Typed) -> bool {
    let Typed::Key(key, m) = t else { return true };
    match key {
        Key::Char(_) | Key::Space => !m.cmd && !m.ctrl,
        Key::PageUp | Key::PageDown | Key::F(_) => false,
        _ => true,
    }
}
fn write(k: &mut Kalka, t: Typed) {
    let (key, m) = match t {
        Typed::Text(s) => return k.now_mut().edit.type_words(&s),
        Typed::Compose(s) => return k.now_mut().edit.compose(&s),
        Typed::Key(key, mods) => (key, mods),
    };
    // A word at a time: ⌥ on a Mac, Ctrl elsewhere. To the end of the line: ⌘ on a Mac.
    let mut reach = match (kalka_here::is_mac(), m.cmd, m.alt) {
        (true, true, _) => Reach::All,
        (true, _, true) | (false, true, _) => Reach::Word,
        _ => Reach::One,
    };
    let to = match key {
        Key::Left => Go::Left,
        Key::Right => Go::Right,
        Key::Up => Go::Up,
        Key::Down => Go::Down,
        // On a PC, Ctrl goes to the ends of the text.
        Key::Home if m.cmd => {
            reach = Reach::All;
            Go::Up
        }
        Key::End if m.cmd => {
            reach = Reach::All;
            Go::Down
        }
        Key::Home => Go::Start,
        Key::End => Go::End,
        Key::Backspace | Key::Delete => {
            k.now_mut().with_sight(|e, s| e.erase(key == Key::Backspace, reach, s));
            return;
        }
        Key::Tab => {
            // Outside a list and a table it goes nowhere: the text is kept from losing the keyboard by surprise.
            let e = &mut k.now_mut().edit;
            let _ = e.nest_items(!m.shift) || e.write_next_cell(m.shift);
            return;
        }
        Key::Enter if !m.cmd => return k.now_mut().edit.type_words("\n"),
        Key::Enter | Key::Esc => return k.now_mut().edit.end_typing(),
        _ => return,
    };
    k.now_mut().with_sight(|e, s| e.go(s, to, reach, m.shift));
}

/// The guide a press would take: the handles of the selection come first.
fn guide_under(e: &Editor, c: &Canvas, x: f32, y: f32) -> Option<Guide> {
    if e.grip_at(c, x, y).is_some() { None } else { e.guide_at(c, x, y) }
}

/// What the settings say of the tools. Nothing lines up with what is not shown.
fn habits(k: &Kalka) -> Habits {
    let p = &k.own.prefs;
    Habits { objects: p.snap_objects, guides: k.has_rulers(), grids: p.layout_grids, points: p.snap_points, pixels: p.snap_pixels, keep_tool: p.keep_tool, number_copies: p.number_copies }
}

/// Two digits typed this close are one number.
const TWO_DIGITS: Duration = Duration::from_millis(700);

/// A digit is the opacity of what is picked: 5 is half, 0 is all of it, 2 then 5 a quarter, 0 twice nothing.
pub fn digit(k: &mut Kalka, key: Key, mods: Mods, cx: &mut Cx) -> bool {
    let Key::Char(c @ '0'..='9') = key else { return false };
    let e = &k.now().edit;
    if mods != Mods::NONE || e.picked().is_empty() || e.is_busy() || e.typing().is_some() {
        return false;
    }
    let n = c.to_digit(10).unwrap_or(0) as f32;
    let first = k.stage.digit.take().filter(|d| d.0.elapsed() < TWO_DIGITS);
    let to = match first {
        Some((_, was)) => was * 10.0 + n,
        None => {
            k.stage.digit = Some((Instant::now(), n));
            if n == 0.0 { 100.0 } else { n * 10.0 }
        }
    };
    crate::design::update(k, crate::design::Msg::Set(crate::design::write::Prop::Opacity, kalka_ui::Edit::Done(to.to_string())), cx);
    true
}
/// Keys that are not commands. `true` when it was one.
pub fn key(k: &mut Kalka, key: Key, mods: Mods) -> bool {
    match key {
        Key::Esc if k.design.dropper.is_some() => crate::design::dropper::stop(k),
        Key::Space if mods == Mods::NONE => k.stage.space = true,
        _ if design::retouch::key(k, key, mods) || design::crop::key(k, key, mods) || design::space::key(k, key, mods) => {}
        Key::Esc => {
            if k.now().edit.trace().is_some() {
                k.now_mut().with_sight(|e, s| e.end_pen(s, false));
                return true;
            }
            let e = &mut k.now_mut().edit;
            if e.is_busy() {
                e.stop()
            } else if e.tool != Tool::Move {
                e.tool = Tool::Move
            } else if e.points().is_some() {
                e.leave_points()
            } else if e.picked_guide().is_some() {
                e.unpick_guide()
            } else {
                e.unpick()
            }
        }
        Key::Left | Key::Right | Key::Up | Key::Down if !mods.cmd && !mods.alt => {
            let by = if mods.shift { k.own.prefs.big_nudge } else { k.own.prefs.nudge };
            let (dx, dy) = match key {
                Key::Left => (-by, 0.0),
                Key::Right => (by, 0.0),
                Key::Up => (0.0, -by),
                _ => (0.0, by),
            };
            k.now_mut().with_sight(|e, s| e.nudge(s, dx, dy));
        }
        _ => return false,
    }
    true
}
pub fn key_up(k: &mut Kalka, key: Key) {
    if key == Key::Space {
        k.stage.space = false
    }
}

fn cursor(k: &Kalka, e: &Editor, at: Option<(f32, f32)>) -> Cursor {
    if e.is_panning() {
        return Cursor::Grabbing;
    }
    if let Some(upright) = e.is_pulling() {
        return if upright { Cursor::SizeX } else { Cursor::SizeY };
    }
    if k.stage.space || e.tool == Tool::Hand {
        return Cursor::Grab;
    }
    if agent::point::is_placing(k) {
        return Cursor::Cross;
    }
    if let Some(c) = at.and_then(|(x, y)| people::cursor(k, x, y)) {
        return c;
    }
    if let Some(c) = at.and_then(|(x, y)| screens::cursor(k, x, y)) {
        return c;
    }
    if at.is_some_and(|(x, y)| parts::is_on_mark(k, x, y) || e.tool.picks() && agent::finished::tag_at(k, x, y).is_some()) {
        return Cursor::Hand;
    }
    if let Some(((x, y), c)) = at.zip(k.now().canvas.as_ref()).filter(|_| e.typing().is_some()) {
        return if e.is_on_words(c, e.camera.to_canvas(x, y)) { Cursor::Text } else { Cursor::Arrow };
    }
    if !e.tool.picks() {
        return Cursor::Cross;
    }
    if matches!(e.shape(), Some(Shape::Turn(_))) {
        return Cursor::Grabbing;
    }
    if e.points().is_some() {
        return Cursor::Arrow;
    }
    if let Some(c) = e.is_tugging().and_then(|n| marks::knob_cursor(e, n)) {
        return if c == Cursor::Grab { Cursor::Grabbing } else { c };
    }
    if let Some((x, y)) = at.filter(|_| k.has_rulers()) {
        if x < RULER || y < RULER {
            return match (x < RULER, y < RULER) {
                (true, true) => Cursor::Arrow,
                (true, _) => Cursor::SizeX,
                _ => Cursor::SizeY,
            };
        }
        if let Some(g) = k.now().canvas.as_ref().and_then(|c| guide_under(e, c, x, y)) {
            return if g.upright { Cursor::SizeX } else { Cursor::SizeY };
        }
    }
    if let Some(c) = at.and_then(|(x, y)| design::retouch::cursor(k, x, y).or_else(|| design::crop::cursor(k, x, y)).or_else(|| design::space::cursor(k, x, y))) {
        return c;
    }
    if at.is_some_and(|(x, y)| proto::over(k, x, y)) {
        return Cursor::Cross;
    }
    if let Some(c) = at.zip(k.now().canvas.as_ref()).filter(|_| !e.is_busy()).and_then(|((x, y), c)| e.knob_at(c, x, y)).and_then(|n| marks::knob_cursor(e, n)) {
        return c;
    }
    let grip = at.zip(k.now().canvas.as_ref()).and_then(|((x, y), c)| e.grip_at(c, x, y));
    match grip {
        Some(Grip(0, _)) => Cursor::SizeY,
        Some(Grip(_, 0)) => Cursor::SizeX,
        Some(Grip(x, y)) if x == y => Cursor::SizeNwSe,
        Some(_) => Cursor::SizeNeSw,
        None if at.zip(k.now().canvas.as_ref()).is_some_and(|((x, y), c)| e.turns_at(c, x, y)) => Cursor::Grab,
        None => Cursor::Arrow,
    }
}

pub fn view<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>, spot: Rect) {
    panes::view(k, ui, spot);
    people::notes(k, ui, spot);
    crate::vision::view(k, ui, spot);
    crate::build::versus(k, ui, spot);
    crate::build::send::view(k, ui, spot);
    if !k.bare && k.site().is_some_and(|o| o.shows_page()) && !k.sees_contents() {
        // The notes of a review are on the pages of a site as they are on a design.
        agent::look::view(k, ui, spot)
    }
    // A site brings its own tools.
    if !k.bare && k.site().is_none() {
        design::lacks::view(k, ui, spot);
        layout::tools(k, ui, spot, |ui| tool_bar::view(k, ui, spot));
        if !k.has_brief() {
            agent::look::view(k, ui, spot);
            agent::takes::view(k, ui, spot);
            agent::here::view(k, ui, spot);
            agent::live::view(k, ui, spot);
            agent::under::view(k, ui, spot);
            design::retouch::view(k, ui, spot)
        }
    }
    people::view(k, ui, spot)
}

/// One canvas: the editor's, or that of a pane the editor is not in, which a press makes its own.
pub(crate) fn sheet<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>, spot: Rect, aside: Option<&'a panes::Pane>) {
    let id = (k.now().panes.count() > 1).then(|| aside.map_or(k.now().panes.at(), panes::Pane::id));
    if let Some(pane) = aside {
        ui.paint("canvas", bx().fill(), move |p, r| paint_aside(k, pane, p, r)).on_pointer(move |p| Some(crate::Msg::Stage(Msg::Pointer(id, p))));
        return;
    }
    let e = &k.now().edit;
    let (px, py) = ui.pointer();
    let at = spot.holds(px, py).then_some((px - spot.x, py - spot.y));
    let c = cursor(k, e, at);
    let mods = ui.mods();
    if agent::seen::glide(k, ui.time()) {
        ui.again_in(0.0)
    }
    let blink = (ui.time() - k.stage.typed) % (2.0 * BLINK);
    let typing = e.typing().and(k.now().canvas.as_ref()).filter(|_| k.pop.is_none());
    if typing.is_some() {
        ui.again_in((BLINK - blink % BLINK) as f32 + 0.001)
    }
    let mut on = ui.paint("canvas", bx().fill(), move |p, r| paint(k, p, r, mods, at, blink < BLINK)).on_pointer(move |p| Some(crate::Msg::Stage(Msg::Pointer(id, p)))).cursor(c);
    if let Some(c) = typing {
        let caret = e.caret(c).map_or(spot, |(a, b)| {
            let (a, b) = (seen(e, spot, a), seen(e, spot, b));
            Rect::between(a, b)
        });
        on = on.on_type(caret, |t| is_for_words(&t).then_some(crate::Msg::Stage(Msg::Type(t))))
    }
    let point = at.map(|(x, y)| e.camera.to_canvas(x, y));
    let _ = on.on_files(move |f| crate::Msg::Dropped(f, point));
}

/// What a pane without the editor shows: its page, what is selected there, and the rulers.
fn paint_aside(k: &Kalka, pane: &panes::Pane, p: &mut Painter, r: Rect) {
    let Some(c) = &pane.canvas else { return };
    let e = Seen { doc: &k.now().edit.doc, camera: pane.view.camera, picked: &pane.view.picked, hover: None, marked: &pane.marked };
    p.scene.push_clip(r);
    crate::vision::through(k, p, |p| c.draw(p.scene, r.x, r.y, PAGE_SOON.of(p.light)));
    if k.design.dropper.is_none() {
        marks::under(k, &e, c, p, r);
        names::draw(&e, c, p, r, None);
        screens::paint(k, &e, pane.view.page(e.doc), c, p, r, None);
        if k.has_rulers() {
            marks::guides_aside(&e, c, p, r)
        }
        for id in e.picked.iter().take(500) {
            if let Some(b) = c.frame_of(e.doc, *id) {
                around(p, &e.camera, r, &b, 1.0, ACCENT)
            }
        }
        if k.has_rulers() {
            rulers(&e.camera, p, r, None)
        }
    }
    p.scene.pop_clip()
}

fn paint(k: &Kalka, p: &mut Painter, r: Rect, mods: Mods, at: Option<(f32, f32)>, lit: bool) {
    let tab = k.now();
    let (Some(c), e) = (&tab.canvas, &tab.edit) else { return };
    p.scene.push_clip(r);
    crate::vision::through(k, p, |p| {
        c.draw(p.scene, r.x, r.y, PAGE_SOON.of(p.light));
        crate::build::paint_was(k, p, r, PAGE_SOON.of(p.light));
        proto::timeline::paint(k, p, r);
        agent::fade::paint(k, c, p, r)
    });
    if k.design.dropper.is_some() || k.timeline().is_some_and(|l| l.hides_page()) {
        // Only the design has colours to take, and a film plays alone.
        return p.scene.pop_clip();
    }
    let to = |b: Rect| e.camera.rect_to_view(b).moved(r.x, r.y);
    marks::under(k, &Seen::of(e), c, p, r);
    names::draw(&Seen::of(e), c, p, r, Some(&k.stage.names));
    crate::design::states::sign(k, c, p, r);
    let ruled = k.has_rulers();
    let guide = at.filter(|_| ruled && !e.is_busy()).and_then(|(x, y)| guide_under(e, c, x, y));
    if ruled {
        marks::guides(e, c, p, r, guide)
    }
    let measured = marks::measured(e, c, mods);
    if measured.is_none() && guide.is_none() && (!e.is_busy() || matches!(e.shape(), Some(Shape::Marquee(_)))) {
        if let Some((h, b)) = e.hover.filter(|h| !e.is_picked(*h)).and_then(|h| Some((h, c.frame_of(&e.doc, h)?))) {
            around(p, &e.camera, r, &b, 1.5, ink_of(e, [h]))
        }
    }
    if let Some(b) = k.pointed_by_code().and_then(|i| c.frame_of(&e.doc, i)) {
        around(p, &e.camera, r, &b, 1.5, ACCENT)
    }
    for (id, ink) in parts::pointed_issues(k) {
        if let Some(b) = c.frame_of(&e.doc, id) {
            around(p, &e.camera, r, &b, 1.5, ink)
        }
    }
    for id in e.picked().iter().take(500).filter(|_| e.points().is_none() && e.regions().is_none_or(|r| r.all.is_empty())) {
        if let Some(b) = c.frame_of(&e.doc, *id) {
            around(p, &e.camera, r, &b, 1.0, ink_of(e, [*id]))
        }
    }
    proto::paint_links(k, p, r);
    let bounds = e.bounds(c);
    if e.typing().is_some() {
        words(e, c, p, r, lit)
    } else if e.points().is_some() || e.trace().is_some() || !e.sketch().is_empty() {
        marks::points(e, p, r)
    } else if e.tool == Tool::Width {
        marks::widths(e, c, p, r)
    } else if e.tool == Tool::Builder {
        marks::regions(e, p, r)
    } else if design::retouch::draw(k, p, r, at) || design::crop::draw(k, p, r) || design::space::is_on(k) {
    } else if let Some(f) = e.frame(c) {
        if let Some((top, foot)) = e.stalk(c).filter(|_| !matches!(e.shape(), Some(Shape::Landing(_)))) {
            let ink = ink_of(e, e.picked().iter().copied());
            p.line(seen(e, r, foot), seen(e, r, top), 1.0, ink);
            let (x, y) = seen(e, r, top);
            p.round(Rect::new(x - 4.5, y - 4.5, 9.0, 9.0), 4.5, ink);
            p.round(Rect::new(x - 3.5, y - 3.5, 7.0, 7.0), 3.5, Ink::WHITE)
        }
        held(p, e, r, &f);
        if measured.is_none() && guide.is_none() {
            marks::knobs(e, c, p, r, at.filter(|_| k.pop.is_none()))
        }
    }
    match e.shape() {
        Some(Shape::Marquee(b)) => {
            p.fill(to(b), ACCENT.fade(0.12));
            p.outline(to(b), 1.0, ACCENT)
        }
        Some(Shape::Line(a, b)) => p.line(seen(e, r, a), seen(e, r, b), 1.0, ACCENT),
        Some(Shape::Draw(b)) => p.outline(to(b), 1.0, ACCENT),
        Some(Shape::Landing(l)) => {
            if let Some(f) = c.frame_of(&e.doc, l.parent) {
                around(p, &e.camera, r, &f, 1.5, ACCENT)
            }
            p.line(seen(e, r, l.line.0), seen(e, r, l.line.1), 2.0, ACCENT)
        }
        Some(Shape::Turn(_)) | None => {}
    }
    for g in e.lined_up() {
        let v = e.camera.rect_to_view(Rect::between(g.from, g.to)).moved(r.x, r.y);
        p.line((v.x, v.y), (v.right(), v.bottom()), 1.0, LINED)
    }
    if let Some(m) = measured {
        marks::draw_distances(e, p, r, m)
    }
    screens::paint(k, &Seen::of(e), e.page, c, p, r, at);
    proto::paint(k, p, r);
    if ruled {
        rulers(&e.camera, p, r, bounds);
        marks::guide_places(e, c, p, r, guide)
    }
    parts::paint_marks(k, p, r);
    agent::seen::paint(k, p, r);
    people::paint(k, p, r);
    p.scene.pop_clip()
}

/// What is chosen in the text being typed in, and the caret.
fn words(e: &Editor, c: &Canvas, p: &mut Painter, r: Rect, lit: bool) {
    for (a, b, thick) in e.chosen_lines(c) {
        p.line(seen(e, r, a), seen(e, r, b), thick as f32 * e.camera.zoom, ACCENT.fade(0.3))
    }
    for (a, b) in e.composing_lines(c) {
        p.line(seen(e, r, a), seen(e, r, b), 1.0, ACCENT)
    }
    if let Some((a, b)) = e.caret(c).filter(|_| lit) {
        p.line(seen(e, r, a), seen(e, r, b), 1.5, ACCENT)
    }
}

/// A point of the canvas in the window.
pub(crate) fn seen(e: &Editor, r: Rect, p: Pt) -> (f32, f32) {
    at(&e.camera, r, p)
}
fn at(cam: &Camera, r: Rect, p: Pt) -> (f32, f32) {
    let v = cam.rect_to_view(Rect::new(p.x as f32, p.y as f32, 0.0, 0.0));
    (v.x + r.x, v.y + r.y)
}
/// The outline of a layer, turned as it is.
fn around(p: &mut Painter, cam: &Camera, r: Rect, f: &Frame, wide: f32, ink: Ink) {
    if f.m.is_same() {
        return p.outline(cam.rect_to_view(f.r).moved(r.x, r.y), wide, ink);
    }
    let c = f.corners().map(|c| at(cam, r, c));
    for i in 0..4 {
        p.line(c[i], c[(i + 1) % 4], wide, ink)
    }
}

/// Around a component on the canvas, white words over it.
const COMPONENT_LINE: Ink = Ink::new(0x9747ff, 0x9747ff);
/// Components and instances are held in their own colour.
fn ink_of(e: &Editor, all: impl IntoIterator<Item = Id>) -> Ink {
    let mut all = all.into_iter().peekable();
    let ours = all.peek().is_some() && all.take(50).all(|i| matches!(e.doc.attr(i, name::KALKA_TYPE), "component" | "component-set" | "instance"));
    if ours { COMPONENT_LINE } else { ACCENT }
}

/// The handles of the selection and its size.
fn held(p: &mut Painter, e: &Editor, r: Rect, f: &Frame) {
    let ink = ink_of(e, e.picked().iter().copied());
    around(p, &e.camera, r, f, 1.0, ink);
    let pulls = !e.picked().iter().any(|i| e.fills(*i));
    for (x, y) in f.corners().map(|c| seen(e, r, c)).into_iter().filter(|_| pulls) {
        let h = Rect::new(x - 3.5, y - 3.5, 7.0, 7.0);
        p.fill(h, Ink::WHITE);
        p.outline(h.grown(-0.5), 1.0, ink)
    }
    let v = e.camera.rect_to_view(f.cover()).moved(r.x, r.y);
    let s = match e.shape() {
        Some(Shape::Turn(by)) => format!("{}°", by.round()),
        _ => format!("{} × {}", (f.r.w * 100.0).round() / 100.0, (f.r.h * 100.0).round() / 100.0),
    };
    let t = txt(11.0).medium().color(Ink::WHITE).line(18.0);
    let w = p.width(&s, t) + 12.0;
    let x = v.x + (v.w - w) / 2.0;
    p.round(Rect::new(x, v.bottom() + 6.0, w, 18.0), 4.0, ink);
    p.words(&s, t, x + 6.0, v.bottom() + 6.0);
}

/// The space between two numbers of a ruler: a round one, at least 60 points wide.
fn ruler_step(zoom: f32) -> f32 {
    let least = 60.0 / zoom;
    let ten = 10f32.powf(least.log10().floor());
    [1.0, 2.0, 5.0, 10.0].into_iter().map(|k| k * ten).find(|s| *s >= least).unwrap_or(ten * 10.0).max(1.0)
}

fn rulers(cam: &Camera, p: &mut Painter, r: Rect, held: Option<Rect>) {
    let (zoom, step) = (cam.zoom, ruler_step(cam.zoom));
    let words = txt(10.0).color(INK_FAINT).line(14.0);
    let badge = txt(10.0).medium().color(Ink::WHITE).line(14.0);
    p.fill(Rect::new(r.x, r.y, r.w, RULER), RULER_BG);
    p.fill(Rect::new(r.x, r.y + RULER, RULER, r.h - RULER), RULER_BG);
    for across in [true, false] {
        let (from, long, start) = if across { (cam.x, r.w, r.x) } else { (cam.y, r.h, r.y) };
        p.scene.push_clip(if across { Rect::new(r.x + RULER, r.y, r.w - RULER, RULER) } else { Rect::new(r.x, r.y + RULER, RULER, r.h - RULER) });
        let ends = held.map(|h| if across { (h.x, h.right()) } else { (h.y, h.bottom()) });
        let at = |v: f32| (v - from) * zoom;
        if let Some((a, b)) = ends {
            let (a, b) = (at(a), at(b));
            p.fill(if across { Rect::new(start + a, r.y, b - a, RULER) } else { Rect::new(r.x, start + a, RULER, b - a) }, ACCENT_SOFT)
        }
        let mut n = (from / step).floor();
        while at(n * step) <= long {
            for part in 0..5 {
                let x = start + at((n + part as f32 / 5.0) * step);
                let size = if part == 0 { 9.0 } else { 5.0 };
                if across { p.line((x, r.y + RULER - size), (x, r.y + RULER), 1.0, EDGE) } else { p.line((r.x + RULER - size, x), (r.x + RULER, x), 1.0, EDGE) }
            }
            let x = start + at(n * step);
            let near = ends.is_some_and(|(a, b)| [a, b].iter().any(|v| (start + at(*v) - x).abs() < 34.0));
            if !near {
                let s = format!("{}", (n * step) as i64);
                if across { p.words(&s, words, x + 3.0, r.y + 3.0) } else { p.words_up(&s, words, r.x + 3.0, x - 3.0) };
            }
            n += 1.0
        }
        if let Some((a, b)) = ends {
            for v in [a, b] {
                let s = format!("{}", v.round() as i64);
                let w = p.width(&s, badge) + 6.0;
                let x = start + at(v) - w / 2.0;
                if across {
                    p.round(Rect::new(x, r.y + 3.0, w, 14.0), 2.0, ACCENT);
                    p.words(&s, badge, x + 3.0, r.y + 3.0);
                } else {
                    p.round(Rect::new(r.x + 3.0, x, 14.0, w), 2.0, ACCENT);
                    p.words_up(&s, badge, r.x + 3.0, x + w - 3.0);
                }
            }
        }
        p.scene.pop_clip()
    }
    p.fill(Rect::new(r.x, r.y, RULER, RULER), RULER_BG)
}

/// How long the caret is shown, then hidden, in seconds.
const BLINK: f64 = 0.53;
/// An artboard whose page is being made.
const PAGE_SOON: Ink = Ink::new(0x222224, 0xf8f8f7);
/// What shows that a layer lines up with another: it is on pages of any colour.
const LINED: Ink = Ink::new(0xff4d6d, 0xf0244e);
const RULER_BG: Ink = kalka_ui::theme::RULER;

#[cfg(test)]
mod tests {
    use super::ruler_step;

    #[test]
    fn rulers_count_in_round_numbers() {
        assert_eq!([1.0, 2.0, 0.65, 0.1, 40.0, 256.0].map(ruler_step), [100.0, 50.0, 100.0, 1000.0, 2.0, 1.0]);
    }
}
