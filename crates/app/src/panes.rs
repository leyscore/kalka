// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The canvas in up to four panes side by side, each on its page with its zoom and its selection. The editor is in one
//! of them; the others keep what it needs to come back.
use crate::{Kalka, Tab, stage, t};
use kalka_canvas::{Camera, Canvas, Look};
use kalka_doc::Doc;
use kalka_edit::{Marked, View};
use kalka_ui::theme::*;
use kalka_ui::{Act, Cursor, Float, Icon, Item, Pointer, Rect, Ui, bx, txt};

pub const MOST: usize = 4;
/// The least part of the room that a pane keeps when the line beside it moves.
const LEAST: f32 = 0.12;
const HEAD: f32 = 28.0;

/// What a pane without the editor keeps.
pub struct Pane {
    id: u32,
    pub view: View,
    pub canvas: Option<Canvas>,
    pub marked: Marked,
    /// Where the app itself put the view, as `Tab::placed`.
    placed: Option<Camera>,
}

enum Tree {
    One(u32),
    /// `down`: one over the other. The share is the first one's.
    Two { down: bool, share: f32, of: Box<[Tree; 2]> },
}

/// The panes of a tab.
pub struct Panes {
    tree: Tree,
    /// The one the editor is in.
    at: u32,
    next: u32,
    others: Vec<Pane>,
}
impl Default for Panes {
    fn default() -> Panes {
        Panes { tree: Tree::One(0), at: 0, next: 1, others: vec![] }
    }
}

#[derive(Clone, Debug)]
pub enum Msg {
    Close(u32),
    Split(u32, bool),
    /// The line between two panes: which, by the turns that lead to it, and how long both are.
    Line(Vec<bool>, f32, Pointer),
}

impl Pane {
    pub fn id(&self) -> u32 {
        self.id
    }
}

impl Tree {
    fn count(&self) -> usize {
        match self {
            Tree::One(_) => 1,
            Tree::Two { of, .. } => of[0].count() + of[1].count(),
        }
    }
    fn split(&mut self, at: u32, new: u32, down: bool) {
        match self {
            Tree::One(i) if *i == at => *self = Tree::Two { down, share: 0.5, of: Box::new([Tree::One(at), Tree::One(new)]) },
            Tree::One(_) => {}
            Tree::Two { of, .. } => of.iter_mut().for_each(|t| t.split(at, new, down)),
        }
    }
    /// Takes a pane out: the one beside it has its room. Gives a pane of what is there now.
    fn drop(&mut self, id: u32) -> Option<u32> {
        let Tree::Two { of, .. } = self else { return None };
        if let Some(i) = of.iter().position(|t| matches!(t, Tree::One(i) if *i == id)) {
            *self = std::mem::replace(&mut of[1 - i], Tree::One(id));
            return Some(self.first());
        }
        of.iter_mut().find_map(|t| t.drop(id))
    }
    fn first(&self) -> u32 {
        match self {
            Tree::One(i) => *i,
            Tree::Two { of, .. } => of[0].first(),
        }
    }
    fn share(&mut self, way: &[bool]) -> Option<&mut f32> {
        let Tree::Two { share, of, .. } = self else { return None };
        match way.split_first() {
            None => Some(share),
            Some((second, way)) => of[*second as usize].share(way),
        }
    }
    /// Each pane and its place.
    fn places(&self, r: Rect, to: &mut Vec<(u32, Rect)>) {
        match self {
            Tree::One(i) => to.push((*i, r)),
            Tree::Two { down, share, of } => {
                let [a, b] = halves(r, *down, *share);
                of[0].places(a, to);
                of[1].places(b, to)
            }
        }
    }
}
/// The two sides of a line one point thin.
fn halves(r: Rect, down: bool, share: f32) -> [Rect; 2] {
    let of = |long: f32| ((long - 1.0) * share).round().max(1.0);
    if down {
        let h = of(r.h);
        [Rect { h, ..r }, Rect { y: r.y + h + 1.0, h: (r.h - h - 1.0).max(1.0), ..r }]
    } else {
        let w = of(r.w);
        [Rect { w, ..r }, Rect { x: r.x + w + 1.0, w: (r.w - w - 1.0).max(1.0), ..r }]
    }
}
/// The canvas of a pane, under its head.
fn body(r: Rect) -> Rect {
    Rect { y: r.y + HEAD, h: (r.h - HEAD).max(1.0), ..r }
}

impl Panes {
    pub fn count(&self) -> usize {
        self.tree.count()
    }
    /// Where the canvas the editor is in stands, in the room of all.
    pub fn sight(&self, room: Rect) -> Rect {
        self.place(room, self.at)
    }
    pub fn at(&self) -> u32 {
        self.at
    }
    fn place(&self, room: Rect, id: u32) -> Rect {
        let mut all = vec![];
        self.tree.places(room, &mut all);
        match all[..] {
            [_] => room,
            _ => all.iter().find(|p| p.0 == id).map_or(room, |p| body(p.1)),
        }
    }
    pub fn other(&mut self, id: u32) -> Option<&mut Pane> {
        self.others.iter_mut().find(|p| p.id == id)
    }
    /// Another document took the place of this one: the panes show the same pages of it.
    pub fn follow(&mut self, old: &Doc, new: &Doc) -> Vec<Canvas> {
        for p in &mut self.others {
            let id = &old.pages()[p.view.page(old)].id;
            let page = new.pages().iter().find(|q| q.id == *id).unwrap_or(&new.pages()[0]);
            p.view = View { body: page.body, camera: p.view.camera, picked: vec![] };
            p.marked = Marked::default()
        }
        self.canvases()
    }
    /// The canvases of the panes, to give back to the card.
    pub fn canvases(&mut self) -> Vec<Canvas> {
        self.others.iter_mut().filter_map(|p| p.canvas.take()).collect()
    }
}

impl Tab {
    /// The editor goes to a pane.
    pub(crate) fn go_to_pane(&mut self, id: u32) {
        let was = self.panes.at;
        let Some(i) = self.panes.others.iter().position(|p| p.id == id) else { return };
        let to = self.panes.others.swap_remove(i);
        let view = self.edit.go_to_view(self.canvas.as_ref(), to.view);
        self.panes.others.push(Pane { id: was, view, canvas: std::mem::replace(&mut self.canvas, to.canvas), marked: to.marked, placed: std::mem::replace(&mut self.placed, to.placed) });
        self.panes.at = id
    }
    fn split(&mut self, id: u32, down: bool) {
        if self.panes.count() == MOST {
            return;
        }
        self.go_to_pane(id);
        let new = self.panes.next;
        self.panes.next += 1;
        self.panes.tree.split(id, new, down);
        // The new one begins with what this one shows, and the person goes on in it.
        self.panes.others.push(Pane { id: new, view: self.edit.shown(), canvas: None, marked: Marked::default(), placed: self.placed });
        self.go_to_pane(new)
    }
    /// The canvas to give back to the card.
    fn close_pane(&mut self, id: u32) -> Option<Canvas> {
        let beside = self.panes.tree.drop(id)?;
        if self.panes.at == id {
            self.go_to_pane(beside)
        }
        let i = self.panes.others.iter().position(|p| p.id == id)?;
        self.panes.others.swap_remove(i).canvas
    }
    /// The canvases of the panes the editor is not in, for a frame. `true` when another should follow.
    pub(crate) fn prepare_panes(&mut self, room: Rect, look: &Look, scale: f32, gpu: &mut kalka_gfx::Gpu, wake: &kalka_canvas::Wake, mut again: impl FnMut(f32)) -> bool {
        let mut more = false;
        for i in 0..self.panes.others.len() {
            let at = self.panes.place(room, self.panes.others[i].id);
            let files = &self.files;
            let p = &mut self.panes.others[i];
            let d = &self.edit.doc;
            let page = d.pages()[p.view.page(d)].body;
            p.view.body = page;
            p.view.picked.retain(|l| d.up(*l).last() == Some(page));
            p.marked.find(d, page, d.is_editing());
            let c = p.canvas.get_or_insert_with(|| stage::canvas(files.clone(), wake.clone()));
            c.set_look(d, look);
            c.read(None);
            more |= c.prepare(d, page, &p.view.camera, (at.w, at.h), scale, gpu);
            if let Some(s) = c.again_in() {
                again(s)
            }
        }
        more
    }
}

pub fn update(k: &mut Kalka, m: Msg) {
    match m {
        Msg::Split(id, down) => k.now_mut().split(id, down),
        Msg::Close(id) => {
            let old = k.now_mut().close_pane(id);
            k.stage.gone.extend(old)
        }
        Msg::Line(way, long, p) => {
            let panes = &mut k.now_mut().panes;
            match p.act {
                Act::Drag => {
                    // `dx` and `dy` are since the line was taken; where it is now says how far it went.
                    let Some(share) = panes.tree.share(&way) else { return };
                    *share = (p.x / long).clamp(LEAST, 1.0 - LEAST)
                }
                Act::Down if p.clicks == 2 => {
                    if let Some(share) = panes.tree.share(&way) {
                        *share = 0.5
                    }
                }
                _ => {}
            }
        }
    }
}
/// Splits the pane the editor is in, or closes it.
pub fn split(k: &mut Kalka, down: bool) {
    let at = k.now().panes.at;
    k.now_mut().split(at, down)
}
pub fn close(k: &mut Kalka) {
    update(k, Msg::Close(k.now().panes.at))
}

pub fn view<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>, room: Rect) {
    let panes = &k.now().panes;
    if panes.count() == 1 {
        stage::sheet(k, ui, room, None);
    } else {
        node(k, ui, &panes.tree, room, vec![])
    }
}

fn node<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>, tree: &'a Tree, r: Rect, way: Vec<bool>) {
    let panes = &k.now().panes;
    match tree {
        Tree::One(id) => {
            let (id, on) = (*id, *id == panes.at);
            let pane = panes.others.iter().find(|p| p.id == id);
            ui.col(("pane", id), bx().size(r.w, r.h), |ui| {
                head(k, ui, id, pane);
                ui.stack("body", bx().fill().bg(crate::design::ground_of(k, pane.map(|p| p.view.body))).clip(), |ui| stage::sheet(k, ui, body(r), if on { None } else { pane }));
            });
        }
        Tree::Two { down, share, of } => {
            let down = *down;
            let [a, b] = halves(r, down, *share);
            let turn = |second| way.iter().copied().chain([second]).collect::<Vec<bool>>();
            let all = |ui: &mut Ui<'a, crate::Msg>| {
                node(k, ui, &of[0], a, turn(false));
                line(ui, down, r, way.clone());
                node(k, ui, &of[1], b, turn(true))
            };
            if down { ui.col("two", bx().size(r.w, r.h), all) } else { ui.row("two", bx().size(r.w, r.h), all) };
        }
    }
}

/// The line between two panes: thin, and easy to take.
fn line(ui: &mut Ui<crate::Msg>, down: bool, r: Rect, way: Vec<bool>) {
    let long = if down { r.h } else { r.w };
    let thin = |by: f32| if down { bx().size(r.w, by) } else { bx().size(by, r.h) };
    let at = |by: f32| if down { Float::At(0.0, by) } else { Float::At(by, 0.0) };
    let from = if down { r.y } else { r.x };
    ui.stack("line", thin(1.0).bg(LINE), |ui| {
        ui.stack("take", thin(7.0).float(at(-3.0)), |ui| {
            if ui.hot() || ui.held() {
                ui.rect("lit", thin(1.0).bg(ACCENT).float(at(3.0)));
            }
        })
        .cursor(if down { Cursor::SizeY } else { Cursor::SizeX })
        .on_drag(move |p| {
            let mut p = p;
            // From where the two panes begin.
            p.x = if down { p.rect.y + p.y } else { p.rect.x + p.x } - from;
            Some(crate::Msg::Panes(Msg::Line(way.clone(), long, p)))
        });
    });
}

/// The page and the zoom of a pane, and what splits or closes it.
fn head<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>, id: u32, pane: Option<&Pane>) {
    let e = &k.now().edit;
    let (page, camera) = pane.map_or((e.page, e.camera), |p| (p.view.page(&e.doc), p.view.camera));
    let on = pane.is_none();
    ui.row("head", bx().fill_w().h(HEAD).mid().gap(6.0).pads(10.0, 0.0, 4.0, 0.0).bg(PANEL), |ui| {
        ui.row("take", bx().fill().mid().gap(6.0), |ui| {
            ui.text(&e.doc.pages()[page].name, txt(12.0).medium().color(if on { INK } else { INK_MUTED }));
            ui.text(&format!("{}%", (camera.zoom * 100.0).round()), txt(11.0).color(INK_FAINT));
        })
        .on_press(move |_| crate::Msg::Stage(stage::Msg::Pane(id)));
        let open = k.pop == Some(crate::Pop::Pane(id));
        ui.row("split", bx().center(), |ui| {
            ui.small_button("open", Icon::RowLayout, open, crate::Msg::Pop(Some(crate::Pop::Pane(id)))).tip(t("Split view"), "");
            if open {
                let one = |icon, words, down| Item::new(t(words), crate::Msg::Panes(Msg::Split(id, down))).icon(icon).off(k.now().panes.count() == MOST);
                ui.menu("menu", Float::UnderRight(3.0), 160.0, vec![one(Icon::RowLayout, "Split right", false), one(Icon::ColumnLayout, "Split down", true)], crate::Msg::Pop(None))
            }
        });
        ui.small_button("close", Icon::Close, false, crate::Msg::Panes(Msg::Close(id))).tip(t("Close view"), "");
    });
    ui.hline()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{Command, Spots};
    use kalka_ui::Harness;
    use std::sync::Arc;

    fn calm(h: &mut Harness<Kalka>) {
        h.wait(0.2);
        kalka_here::thread::sleep(std::time::Duration::from_millis(130));
        h.until(|k| k.now().canvas.iter().chain(k.now().panes.others.iter().filter_map(|p| p.canvas.as_ref())).all(|c| !c.is_busy()));
        h.frame()
    }
    /// The canvases, by pane.
    fn places(h: &Harness<Kalka>) -> Vec<(u32, Rect)> {
        let (p, room) = (&h.app.now().panes, Spots::of(&h.app, (1440.0, 900.0)).stage);
        let mut all = vec![];
        p.tree.places(room, &mut all);
        all.into_iter().map(|(i, _)| (i, p.place(room, i))).collect()
    }
    fn middle(r: Rect) -> (f32, f32) {
        r.center()
    }

    #[test]
    fn a_canvas_splits_and_each_pane_has_its_own_view() {
        let mut d = kalka_files::blank();
        let a = kalka_files::add_artboard(&mut d, 0, "Home", (0.0, 0.0, 560.0, 620.0));
        kalka_files::add_artboard(&mut d, 0, "About", (700.0, 0.0, 560.0, 620.0));
        d.start_history();
        let mut k = Kalka::new(Arc::new(|| {}));
        k.add(Tab::new(d, None));
        let mut h = Harness::new(k, 1440.0, 900.0);
        if !h.open_gpu() {
            return;
        }
        calm(&mut h);
        let first = h.app.now().edit.camera;
        h.app.now_mut().edit.pick([a]);
        h.send(crate::Msg::Do(Command::SplitRight));
        h.send(crate::Msg::Do(Command::SplitDown));
        calm(&mut h);
        let all = places(&h);
        assert_eq!((all.len(), h.app.now().panes.at), (3, 2));
        assert_eq!((h.app.now().edit.camera, h.app.now().edit.picked()), (first, &[a][..]), "a new pane shows what the one it came from does");
        assert!(all[0].1.h > 700.0 && all[1].1.h < 420.0 && all[2].1.y > all[1].1.bottom());

        // The wheel moves the pane it turns over, without going to it.
        let (x, y) = middle(all[0].1);
        h.move_to(x, y);
        h.event(kalka_ui::Event::Wheel { dx: 0.0, dy: 40.0, smooth: true });
        assert_eq!((h.app.now().panes.at, h.app.now().edit.camera), (2, first));
        assert_ne!(h.app.now().panes.others.iter().find(|p| p.id == 0).unwrap().view.camera, first);
        // A press goes to it. What was selected in the others stays selected there.
        h.click(all[0].1.right() - 10.0, all[0].1.bottom() - 10.0);
        assert_eq!((h.app.now().panes.at, h.app.now().edit.picked().len()), (0, 0));
        assert!(h.app.now().panes.others.iter().all(|p| p.view.picked == [a]));
        calm(&mut h);
        if let Ok(to) = std::env::var("KALKA_SHOTS") {
            h.shot(&format!("{to}/panes.png"))
        }
        // The line between them, and a layer gone everywhere.
        let edge = all[0].1.right();
        h.drag((edge + 0.5, 500.0), (edge + 100.5, 500.0));
        assert!((places(&h)[0].1.w - all[0].1.w - 100.0).abs() < 3.0);
        h.app.now_mut().edit.pick([a]);
        h.send(crate::Msg::Do(Command::Delete));
        h.frame();
        assert!(h.app.now().panes.others.iter().all(|p| p.view.picked.is_empty()));
        // Four at most; one that closes gives its room to the one beside.
        h.send(crate::Msg::Do(Command::SplitDown));
        h.send(crate::Msg::Do(Command::SplitDown));
        assert_eq!(places(&h).len(), 4);
        for left in [3, 2, 1] {
            h.send(crate::Msg::Do(Command::CloseView));
            assert_eq!(places(&h).len(), left)
        }
        h.send(crate::Msg::Do(Command::CloseView));
        let room = Spots::of(&h.app, (1440.0, 900.0)).stage;
        assert_eq!(places(&h)[0].1, room);
        calm(&mut h)
    }
}
