// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The real window: turns the system's events into ours, and draws when something changed.
use crate::host::{App, Asks, Clipboard, Host, Opens};
use crate::Frame;
use crate::input::{Button, Cursor, Event, Key, Mods};
use kalka_gfx::Gpu;
use std::sync::Arc;
use kalka_here::Instant;
use std::time::Duration;
use winit::application::ApplicationHandler;
use winit::dpi::{LogicalPosition, LogicalSize, PhysicalPosition, Position, Size};
use winit::event::{ElementState, Ime, MouseButton, MouseScrollDelta, StartCause, WindowEvent};
use winit::event_loop::{ActiveEventLoop, ControlFlow, EventLoop, EventLoopProxy};
use winit::keyboard::{Key as WKey, KeyCode, NamedKey, PhysicalKey};
use winit::window::{CursorIcon, ResizeDirection, Theme, Window, WindowAttributes, WindowId, WindowLevel};

#[cfg(target_os = "macos")]
mod mac;
#[cfg(target_os = "windows")]
mod windows;
#[cfg(target_arch = "wasm32")]
mod page;
#[cfg(target_arch = "wasm32")]
pub use page::{give_files, give_words, run_page, wake_page};

/// How often one looks where the pointer is while files are held over the window, in seconds.
const LOOK: f64 = 1.0 / 60.0;
/// How long a window that nobody sees waits between two frames, in seconds. No screen holds it back: it would draw as
/// fast as it can.
const UNSEEN: f64 = 0.1;

pub struct Options {
    pub size: (f32, f32),
    pub min: (f32, f32),
    /// The app draws the window's bar itself: the system gives none.
    pub own_bar: bool,
    /// Where fields copy to and paste from.
    pub clipboard: Box<dyn Clipboard>,
}

/// Wakes the window from another thread: work is done, there is something to show.
#[derive(Clone)]
pub struct Wake(EventLoopProxy<()>);
impl Wake {
    pub fn wake(&self) {
        // The window is gone: nobody to wake.
        let _ = self.0.send_event(());
    }
}

/// How near an edge of the window is taken by it.
const EDGE: f32 = 5.0;
/// The three buttons of a window without a frame, on Windows and Linux.
pub(crate) const BUTTONS: f32 = 138.0;

/// One window, with all that is its own.
struct Pane<M> {
    id: u32,
    host: Host<M>,
    window: Arc<Window>,
    /// The edge under the pointer, where the system draws none to take.
    edge: Option<ResizeDirection>,
    cursor: Cursor,
    title: String,
    dirty: bool,
    /// Not seen the last time it was drawn: no other frame by itself before then.
    rest: Option<f64>,
    files: Vec<std::path::PathBuf>,
    /// Files are held over the window: the system says nothing of where, so one looks.
    held: bool,
    /// Where they were seen last.
    seen: Option<(f32, f32)>,
    /// When it was last in front, the later the greater.
    front: u64,
    /// The buttons of a Mac were elsewhere the last time.
    #[cfg(target_os = "macos")]
    moved: bool,
}

/// A window on its way.
#[derive(Clone, Copy)]
struct Carried {
    id: u32,
    /// Where it is held.
    by: (f32, f32),
    /// The one that hears the pointer meanwhile.
    from: WindowId,
    /// Another window shows what is in it: it is out of sight.
    taken: bool,
    /// Where its top left was last asked to be, on the desktop: a system may leave it where it was.
    to: Option<(f64, f64)>,
}

struct Run<A: App, F> {
    make: Option<F>,
    app: Option<A>,
    size: (f32, f32),
    min: (f32, f32),
    own_bar: bool,
    clipboard: Option<Box<dyn Clipboard>>,
    wake: Wake,
    panes: Vec<Pane<A::Msg>>,
    /// The one things are about now.
    at: usize,
    gpu: Option<Gpu>,
    start: Instant,
    fronts: u64,
    /// The window that follows the pointer.
    carried: Option<Carried>,
    failed: Option<String>,
}

/// Opens the window and stays until the last one closes. `make` gives the app, with what wakes it up.
pub fn run<A: App, F: FnOnce(Wake) -> A>(options: Options, make: F) -> Result<(), String> {
    let Options { size, min, own_bar, clipboard } = options;
    let events = EventLoop::<()>::with_user_event().build().map_err(|e| e.to_string())?;
    let wake = Wake(events.create_proxy());
    let mut run = Run { make: Some(make), app: None, size, min, own_bar, clipboard: Some(clipboard), wake, panes: vec![], at: 0, gpu: None, start: Instant::now(), fronts: 0, carried: None, failed: None };
    #[cfg(target_os = "macos")]
    mac::take_asks(run.wake.clone());
    events.run_app(&mut run).map_err(|e| e.to_string())?;
    run.failed.map_or(Ok(()), Err)
}

impl<A: App, F: FnOnce(Wake) -> A> Run<A, F> {
    fn now(&self) -> f64 {
        self.start.elapsed().as_secs_f64()
    }
    /// What comes next is about this window.
    fn turn(&mut self, to: usize) {
        if to == self.at || to >= self.panes.len() {
            return;
        }
        if let Ok([a, b]) = self.panes.get_disjoint_mut([self.at, to]) {
            a.host.hand_to(&mut b.host)
        }
        self.at = to;
        let id = self.panes[to].id;
        if let Some(g) = &mut self.gpu {
            g.turn_to(id)
        }
        if let Some(a) = &mut self.app {
            a.turn_to(id)
        }
    }
    /// What the Finder or a browser asked, for the window in front.
    #[cfg(target_os = "macos")]
    fn give_asks(&mut self) {
        let front = self.panes.iter().enumerate().max_by_key(|(_, p)| p.front).map(|(i, _)| i);
        let Some(front) = front.filter(|_| self.app.is_some()) else { return };
        let what = mac::asks();
        if !what.is_empty() {
            self.turn(front);
            if let (Some(a), Some(p)) = (&mut self.app, self.panes.get_mut(self.at)) {
                a.asked(what, &mut p.host.cx())
            }
            self.all_dirty()
        }
    }
    fn dirty(&mut self) {
        if let Some(p) = self.panes.get_mut(self.at) {
            p.dirty = true;
            p.window.request_redraw()
        }
    }
    /// What happened in one window may show in another.
    fn all_dirty(&mut self) {
        for p in &mut self.panes {
            p.dirty = true;
            p.window.request_redraw()
        }
    }
    fn give(&mut self, out: Vec<A::Msg>) {
        let (Some(app), Some(p)) = (&mut self.app, self.panes.get_mut(self.at)) else { return };
        for m in out {
            app.update(m, &mut p.host.cx())
        }
    }
    /// The pointer, while files are held: no event of the system says that it moves.
    fn look(&mut self) {
        let Some(p) = self.panes.get_mut(self.at) else { return };
        let at = pointer(&p.window);
        if let Some((x, y)) = at.filter(|a| p.seen != Some(*a)) {
            p.seen = at;
            self.event(Event::Move { x, y })
        }
    }
    fn event(&mut self, e: Event) {
        let now = self.now();
        let Some(p) = self.panes.get_mut(self.at) else { return };
        let (out, left, again) = p.host.event(now, &e);
        let told = !out.is_empty() || left.is_some();
        self.give(out);
        let (Some(app), Some(p)) = (&mut self.app, self.panes.get_mut(self.at)) else { return };
        if let Some((k, repeat)) = left {
            let mut cx = p.host.cx();
            let mods = cx.mods();
            app.key(k, mods, repeat, &mut cx)
        }
        if let Event::KeyUp(k) = &e {
            app.key_up(*k, &mut p.host.cx());
            return self.dirty();
        }
        if told {
            self.all_dirty()
        } else if again {
            self.dirty()
        }
        self.frame()
    }

    /// What the app asked of the window itself. It is carried while the press is still the last event.
    fn frame(&mut self) {
        let Some(p) = self.panes.get_mut(self.at) else { return };
        let w = p.window.clone();
        for f in p.host.asked() {
            match f {
                // Where the system cannot, the window stays where it is.
                Frame::Move => _ = w.drag_window(),
                Frame::Zoom => w.set_maximized(!w.is_maximized()),
                Frame::Minimise => w.set_minimized(true),
                Frame::Close => self.close(),
            }
            self.dirty()
        }
    }
    /// The person closes the window at hand.
    fn close(&mut self) {
        let Some(p) = self.panes.get_mut(self.at) else { return };
        if self.app.as_mut().is_none_or(|a| a.closing(&mut p.host.cx())) {
            let id = p.id;
            p.host.cx().ask_window(Asks::Close(id))
        }
    }

    /// The edge of a window without a frame, a few points from it.
    fn edge_at(&self, x: f32, y: f32) -> Option<ResizeDirection> {
        use ResizeDirection::*;
        let w = self.panes.get(self.at).map(|p| &p.window).filter(|w| self.own_bar && !cfg!(target_os = "macos") && !w.is_maximized() && w.fullscreen().is_none())?;
        let s = w.inner_size().to_logical::<f32>(w.scale_factor());
        // A corner is easier to take than a side.
        let near = |by: f32| (y < by, y >= s.height - by, x < by, x >= s.width - by);
        let (n, so, we, e) = near(EDGE);
        if !(n || so || we || e) {
            return None;
        }
        let (n, so, we, e) = near(EDGE * 3.0);
        Some(match (n, so, we, e) {
            (true, _, true, _) => NorthWest,
            (true, _, _, true) => NorthEast,
            (_, true, true, _) => SouthWest,
            (_, true, _, true) => SouthEast,
            (true, ..) => North,
            (_, true, ..) => South,
            (_, _, true, _) => West,
            _ => East,
        })
    }

    fn draw(&mut self) {
        let now = self.now();
        let (Some(p), Some(g), Some(app)) = (self.panes.get_mut(self.at), &mut self.gpu, &mut self.app) else { return };
        let w = &p.window;
        let mut settled = vec![];
        p.host.settle(&mut settled);
        for m in settled {
            app.update(m, &mut p.host.cx())
        }
        p.host.at(now);
        let more = app.before_frame(g, &mut p.host.cx());
        let light = app.is_light(w.theme() == Some(Theme::Light));
        let scale = w.scale_factor() as f32;
        if self.own_bar {
            let mac = cfg!(target_os = "macos");
            // In full screen, a Mac hides them.
            let first = if mac && w.fullscreen().is_none() { 72.0 } else { 0.0 };
            p.host.set_frame_buttons(first, if mac { 0.0 } else { BUTTONS })
        }
        let px = g.size();
        let (scene, text) = p.host.frame(now, (px.0 as f32 / scale, px.1 as f32 / scale), scale, light, |ui| app.view(ui));
        w.pre_present_notify();
        let seen = g.draw(scene, text, crate::theme::GROUND.of(light)) && !is_covered(w);
        p.rest = (!seen).then_some(now + UNSEEN);
        p.dirty = p.host.next_frame() || more;
        let title = app.title();
        if title != p.title {
            w.set_title(&title);
            p.title = title
        }
        let c = p.host.cursor();
        if c != p.cursor && p.edge.is_none() {
            p.cursor = c;
            w.set_cursor(icon_of(c))
        }
        let typing = p.host.typing();
        #[cfg(target_arch = "wasm32")]
        page::writes_in(typing);
        w.set_ime_allowed(typing.is_some());
        if let Some(r) = typing {
            w.set_ime_cursor_area(LogicalPosition::new(r.x, r.y), LogicalSize::new(r.w, r.h))
        }
        if p.dirty {
            if seen {
                w.request_redraw()
            } else {
                p.dirty = false;
                p.host.wake_soon()
            }
        }
        // A frame may ask for work, and comes after all else in a page.
        #[cfg(target_arch = "wasm32")]
        kalka_here::thread::ask()
    }

    /// Opens a window, shown once its first frame is ready, never empty.
    fn open(&mut self, events: &ActiveEventLoop, id: u32, at: Option<Position>) -> Result<(), String> {
        #[cfg(not(target_arch = "wasm32"))]
        let (size, min) = (self.size, self.min);
        #[cfg(target_arch = "wasm32")]
        let attributes = page::on_canvas();
        #[cfg(not(target_arch = "wasm32"))]
        let attributes = Window::default_attributes().with_title("Kalka").with_inner_size(LogicalSize::new(size.0, size.1)).with_min_inner_size(LogicalSize::new(min.0, min.1)).with_visible(false);
        let mut attributes = named(if self.own_bar { without_bar(attributes) } else { attributes });
        if let Some(p) = self.panes.get(self.at) {
            attributes = attributes.with_inner_size(size_of(&p.window))
        }
        if let Some(at) = at {
            attributes = attributes.with_position(at)
        }
        let w = Arc::new(events.create_window(attributes).map_err(|e| e.to_string())?);
        let s = w.inner_size();
        match &mut self.gpu {
            // The page asked for the card before the window.
            Some(g) if self.panes.is_empty() => g.resize(s.width, s.height),
            Some(g) => g.add_window(id, w.clone(), (s.width, s.height))?,
            None => self.gpu = Some(Gpu::for_window(w.clone(), (s.width, s.height))?),
        }
        if self.app.is_none() {
            self.app = self.make.take().map(|m| m(self.wake.clone()));
        }
        let mut host = Host::new();
        if let Some(c) = self.clipboard.take() {
            host.set_clipboard(c)
        }
        #[cfg(target_os = "macos")]
        if self.own_bar {
            mac::place_buttons(&w);
        }
        self.fronts += 1;
        self.panes.push(Pane { id, host, window: w.clone(), edge: None, cursor: Cursor::Arrow, title: String::new(), dirty: true, rest: None, files: vec![], held: false, seen: None, front: self.fronts, #[cfg(target_os = "macos")] moved: false });
        self.turn(self.panes.len() - 1);
        if let Some(a) = &mut self.app {
            a.fronted(id)
        }
        self.draw();
        w.set_visible(true);
        w.request_redraw();
        Ok(())
    }
    fn shut(&mut self, id: u32) {
        let Some(i) = self.panes.iter().position(|p| p.id == id) else { return };
        if self.at == i {
            // What the windows share goes to one that stays.
            self.turn(if i == 0 { 1 } else { 0 })
        }
        if let Some(g) = &mut self.gpu {
            g.drop_window(id)
        }
        self.carried = self.carried.filter(|c| c.id != id && c.from != self.panes[i].window.id());
        self.panes.remove(i);
        if self.at > i {
            self.at -= 1
        }
        if let Some(a) = &mut self.app {
            a.gone(id)
        }
    }
    /// What the app asked of its windows.
    fn windows(&mut self, events: &ActiveEventLoop) {
        while let Some((i, asks)) = self.panes.iter_mut().enumerate().map(|(i, p)| (i, p.host.windows_asked())).find(|a| !a.1.is_empty()) {
            let (from, pane) = (self.panes[i].window.clone(), self.panes[i].id);
            for a in asks {
                match a {
                    Asks::Open(id, how) => {
                        self.turn(self.panes.iter().position(|p| p.id == pane).unwrap_or(0));
                        let at = from.outer_position().ok().map(|p| {
                            let by = if matches!(how, Opens::Beside) { 32.0 * unit(&from) } else { 0.0 };
                            let s = unit(&from) / from.scale_factor();
                            on_desk(f64::from(p.x) * s + by, f64::from(p.y) * s + by)
                        });
                        if self.open(events, id, at).is_ok() {
                            if let Opens::Carried(by) = how {
                                self.carry(id, by, &from)
                            }
                        } else if let (Some(app), Some(p)) = (&mut self.app, self.panes.get_mut(self.at)) {
                            // It comes back where it was.
                            app.carried(id, Some((pane, (0.0, 0.0))), true, &mut p.host.cx());
                        }
                    }
                    Asks::Carry(id, by) => self.carry(id, by, &from),
                    // It could not be opened.
                    Asks::Close(id) if self.panes.iter().all(|p| p.id != id) => {
                        if let Some(a) = &mut self.app {
                            a.gone(id)
                        }
                    }
                    Asks::Close(_) if self.panes.len() < 2 => return events.exit(),
                    Asks::Close(id) => self.shut(id),
                    Asks::Front(id) => {
                        if let Some(p) = self.panes.iter().find(|p| p.id == id) {
                            p.window.set_minimized(false);
                            p.window.focus_window()
                        }
                    }
                }
            }
            self.all_dirty()
        }
    }
    fn carry(&mut self, id: u32, by: (f32, f32), from: &Window) {
        // Where a window does not know its place, it cannot be put anywhere.
        if from.inner_position().is_err() {
            return;
        }
        // Seen on macOS: a window just opened stopped on its way to another screen. One the system may not move
        // itself, as the one whose tab is held, goes all the way.
        #[cfg(target_os = "macos")]
        if let Some(p) = self.panes.iter().find(|p| self.own_bar && p.id == id) {
            mac::let_move(&p.window, false)
        }
        self.carried = Some(Carried { id, by, from: from.id(), taken: false, to: None });
        self.follow(false)
    }
    /// The window that is carried goes where the pointer is, unless another one takes what it shows.
    fn follow(&mut self, done: bool) {
        let Some(mut c) = self.carried else { return };
        let Some(i) = self.panes.iter().position(|p| p.window.id() == c.from) else { return };
        self.turn(i);
        let from = &mut self.panes[i];
        // Where it is now: an event may say where it was in the window before this one moved.
        let (x, y) = pointer(&from.window).unwrap_or(from.host.cx().pointer());
        let (Some(o), s) = (corner(&from.window), unit(&from.window)) else { return };
        let (x, y) = (o.0 + f64::from(x) * s, o.1 + f64::from(y) * s);
        let under = |p: &Pane<A::Msg>| {
            let (o, size, s) = (corner(&p.window)?, p.window.inner_size().to_logical::<f64>(p.window.scale_factor()), unit(&p.window));
            let (x, y) = ((x - o.0) / s, (y - o.1) / s);
            (x >= 0.0 && y >= 0.0 && x < size.width && y < size.height).then_some((p.front, (p.id, (x as f32, y as f32))))
        };
        let on = self.panes.iter().filter(|p| p.id != c.id && p.window.is_minimized() != Some(true)).filter_map(under).max_by_key(|u| u.0).map(|u| u.1);
        let (Some(app), Some(p)) = (&mut self.app, self.panes.get_mut(self.at)) else { return };
        let taken = app.carried(c.id, on, done, &mut p.host.cx());
        if let Some(p) = self.panes.iter().find(|p| p.id == c.id) {
            if taken != c.taken {
                // The one that hears the pointer has to stay on screen to hear it: it goes under the others.
                if p.window.id() == c.from { p.window.set_window_level(if taken { WindowLevel::AlwaysOnBottom } else { WindowLevel::Normal }) } else { p.window.set_visible(!taken) }
            }
            // Moved, the one that hears the pointer would say that the pointer moved in it.
            if !taken {
                let s = unit(&p.window);
                let to = (x - f64::from(c.by.0) * s, y - f64::from(c.by.1) * s);
                p.window.set_outer_position(on_desk(to.0, to.1));
                c.to = Some(to)
            }
        }
        if taken || c.taken {
            self.all_dirty()
        }
        self.carried = Some(Carried { taken, ..c })
    }
    /// The button is let go: the window stays there, or what it showed stays in the other one.
    fn land(&mut self) {
        self.follow(true);
        let Some(c) = self.carried.take() else { return };
        for p in &mut self.panes {
            if p.window.id() == c.from {
                p.host.let_go()
            }
            if p.id == c.id && !c.taken {
                stay(&p.window, c.to)
            }
        }
        self.all_dirty()
    }
}

/// How much of the desktop a point of a window covers. The one of macOS is in points on all its screens; that of the
/// others is in pixels, of which a point takes more where the screen is finer.
fn unit(w: &Window) -> f64 {
    if cfg!(target_os = "macos") { 1.0 } else { w.scale_factor() }
}
/// The top left of what a window shows, on the desktop.
fn corner(w: &Window) -> Option<(f64, f64)> {
    let (at, by) = (w.inner_position().ok()?, unit(w) / w.scale_factor());
    Some((f64::from(at.x) * by, f64::from(at.y) * by))
}
/// How big a window is, for another one that opens: macOS does not know yet on which screen, so how fine it is.
fn size_of(w: &Window) -> Size {
    if cfg!(target_os = "macos") { w.inner_size().to_logical::<f64>(w.scale_factor()).into() } else { w.inner_size().into() }
}
fn on_desk(x: f64, y: f64) -> Position {
    if cfg!(target_os = "macos") { LogicalPosition::new(x.round(), y.round()).into() } else { PhysicalPosition::new(x.round() as i32, y.round() as i32).into() }
}

/// Brings a window to the front where it was let go. macOS moves one that is over the edge of a screen, and
/// makes it smaller, when it is asked to come to the front: the window goes back where the hand left it.
fn stay(w: &Window, to: Option<(f64, f64)>) {
    let size = size_of(w);
    w.focus_window();
    if !cfg!(target_os = "macos") {
        return;
    }
    let is_there = |at: (f64, f64)| corner(w).is_some_and(|c| (c.0 - at.0).abs() < 1.0 && (c.1 - at.1).abs() < 1.0);
    if let Some((x, y)) = to.filter(|t| !is_there(*t) || size_of(w) != size) {
        _ = w.request_inner_size(size);
        w.set_outer_position(on_desk(x, y))
    }
}

impl<A: App, F: FnOnce(Wake) -> A> ApplicationHandler for Run<A, F> {
    fn resumed(&mut self, events: &ActiveEventLoop) {
        if self.panes.is_empty()
            && let Err(e) = self.open(events, 0, None)
        {
            self.failed = Some(e);
            events.exit()
        }
        #[cfg(target_os = "macos")]
        self.give_asks()
    }

    fn user_event(&mut self, _: &ActiveEventLoop, _: ()) {
        #[cfg(target_os = "macos")]
        self.give_asks();
        // Each window has things of its own on their way; those of all are for the one in front.
        let mut all: Vec<(u64, usize)> = self.panes.iter().enumerate().map(|(i, p)| (p.front, i)).collect();
        all.sort_by(|a, b| b.cmp(a));
        for (_, i) in all {
            self.turn(i);
            if let (Some(a), Some(p)) = (&mut self.app, self.panes.get_mut(self.at)) {
                a.woken(&mut p.host.cx())
            }
        }
        self.all_dirty()
    }

    fn new_events(&mut self, _: &ActiveEventLoop, cause: StartCause) {
        if let StartCause::ResumeTimeReached { .. } = cause {
            let now = self.now() + 0.001;
            for p in &mut self.panes {
                if next(p.host.wake(), p.rest).is_some_and(|t| t <= now) {
                    p.dirty = true;
                    p.window.request_redraw()
                }
            }
        }
    }

    fn window_event(&mut self, events: &ActiveEventLoop, id: WindowId, e: WindowEvent) {
        let Some(i) = self.panes.iter().position(|p| p.window.id() == id) else { return };
        if let Some(c) = self.carried {
            match e {
                WindowEvent::CursorMoved { position, .. } if c.from == id => {
                    let s = self.panes[i].window.scale_factor();
                    self.panes[i].host.cx().put_pointer(((position.x / s) as f32, (position.y / s) as f32));
                    self.follow(false);
                    return self.windows(events);
                }
                WindowEvent::MouseInput { state: ElementState::Released, button: MouseButton::Left, .. } => {
                    self.land();
                    return self.windows(events);
                }
                WindowEvent::CursorMoved { .. } | WindowEvent::CursorLeft { .. } => return,
                _ => {}
            }
        }
        self.turn(i);
        let window = self.panes[i].window.clone();
        let scale = window.scale_factor();
        match e {
            WindowEvent::CloseRequested => {
                self.close();
                self.dirty()
            }
            WindowEvent::Resized(s) => {
                if let Some(g) = &mut self.gpu {
                    g.resize(s.width, s.height)
                }
                // The system puts them back at each size.
                #[cfg(target_os = "macos")]
                if self.own_bar {
                    mac::place_buttons(&window);
                }
                self.dirty()
            }
            WindowEvent::ScaleFactorChanged { .. } | WindowEvent::ThemeChanged(_) => self.dirty(),
            WindowEvent::RedrawRequested => self.draw(),
            // It is seen again: at once.
            WindowEvent::Occluded(false) => self.dirty(),
            WindowEvent::Focused(f) => {
                if f {
                    self.fronts += 1;
                    self.panes[i].front = self.fronts;
                    if let Some(a) = &mut self.app {
                        a.fronted(self.panes[i].id)
                    }
                }
                self.event(Event::Front(f))
            }
            WindowEvent::CursorMoved { position: PhysicalPosition { x, y }, .. } => {
                let (x, y) = ((x / scale) as f32, (y / scale) as f32);
                let edge = self.edge_at(x, y);
                let p = &mut self.panes[i];
                if edge != p.edge {
                    p.edge = edge;
                    window.set_cursor(edge.map_or(icon_of(p.cursor), CursorIcon::from))
                }
                self.event(Event::Move { x, y });
                #[cfg(target_os = "macos")]
                if let Some(p) = self.panes.get(i).filter(|_| self.own_bar) {
                    // While something is held, it stays as it was when it was pressed.
                    if !p.host.is_pressed() {
                        mac::let_move(&window, !p.host.takes_presses())
                    }
                }
            }
            WindowEvent::CursorLeft { .. } => {
                self.event(Event::Leave);
                #[cfg(target_os = "macos")]
                if self.own_bar && !self.panes.get(i).is_some_and(|p| p.host.is_pressed()) {
                    mac::let_move(&window, true)
                }
            }
            WindowEvent::MouseInput { state, button, .. } => {
                let b = match button {
                    MouseButton::Left => Button::Left,
                    MouseButton::Right => Button::Right,
                    MouseButton::Middle => Button::Middle,
                    _ => return,
                };
                if let (Some(e), Button::Left, ElementState::Pressed) = (self.panes[i].edge, b, state) {
                    _ = window.drag_resize_window(e);
                    return;
                }
                self.event(if state == ElementState::Pressed { Event::Down(b) } else { Event::Up(b) })
            }
            WindowEvent::MouseWheel { delta, .. } => {
                let (dx, dy, smooth) = match delta {
                    MouseScrollDelta::LineDelta(x, y) => (x * 40.0, y * 40.0, false),
                    MouseScrollDelta::PixelDelta(p) => ((p.x / scale) as f32, (p.y / scale) as f32, true),
                };
                self.event(Event::Wheel { dx, dy, smooth })
            }
            WindowEvent::PinchGesture { delta, .. } if delta.is_finite() => self.event(Event::Pinch(delta as f32)),
            WindowEvent::ModifiersChanged(m) => {
                let s = m.state();
                let mac = kalka_here::is_mac();
                self.event(Event::Mods(Mods { cmd: if mac { s.super_key() } else { s.control_key() }, ctrl: mac && s.control_key(), shift: s.shift_key(), alt: s.alt_key() }))
            }
            WindowEvent::Ime(Ime::Commit(s)) => self.event(Event::Text(s)),
            WindowEvent::Ime(Ime::Preedit(s, _)) => self.event(Event::Compose(s)),
            WindowEvent::KeyboardInput { event: k, .. } => {
                let key = key_of(&k.logical_key, k.physical_key);
                if k.state == ElementState::Released {
                    if let Some(key) = key {
                        self.event(Event::KeyUp(key))
                    }
                    return;
                }
                if let Some(key) = key {
                    self.event(Event::Key { key, repeat: k.repeat })
                }
                if let Some(t) = k.text.as_ref().filter(|t| !t.chars().any(char::is_control)) {
                    self.event(Event::Text(t.to_string()))
                }
            }
            WindowEvent::HoveredFile(p) => {
                self.panes[i].held = true;
                self.look();
                self.event(Event::FilesOver(vec![p]))
            }
            WindowEvent::HoveredFileCancelled => {
                (self.panes[i].held, self.panes[i].seen) = (false, None);
                self.event(Event::FilesGone)
            }
            // One event for each file: they are given together once the system has said them all.
            WindowEvent::DroppedFile(p) => self.panes[i].files.push(p),
            _ => {}
        }
    }

    fn about_to_wait(&mut self, events: &ActiveEventLoop) {
        #[cfg(target_arch = "wasm32")]
        self.turn_page();
        for i in 0..self.panes.len() {
            // It does so for a new title too, once all is done: the last word is ours.
            #[cfg(target_os = "macos")]
            if self.own_bar && self.panes[i].window.fullscreen().is_none() {
                let p = &mut self.panes[i];
                let moved = mac::place_buttons(&p.window);
                // Shown at once; never twice in a row, were the system to insist.
                if moved && !p.moved {
                    p.window.request_redraw()
                }
                p.moved = moved
            }
            if self.panes[i].held {
                self.turn(i);
                self.look()
            }
            if !self.panes[i].files.is_empty() {
                self.turn(i);
                let p = &mut self.panes[i];
                (p.held, p.seen) = (false, None);
                let files = std::mem::take(&mut p.files);
                self.event(Event::Files(files))
            }
            let p = &mut self.panes[i];
            if p.host.quit() {
                return events.exit();
            }
            if p.host.take_front() {
                p.window.set_minimized(false);
                p.window.focus_window()
            }
            if p.host.take_call() && !self.panes.iter().any(|p| p.window.has_focus()) {
                self.panes[i].window.request_user_attention(Some(winit::window::UserAttentionType::Informational))
            }
        }
        self.windows(events);
        let now = self.now();
        // One that is to be drawn is woken by the system.
        let due = |p: &Pane<A::Msg>| [next(p.host.wake(), p.rest).filter(|_| !p.dirty), p.held.then_some(now + LOOK)].into_iter().flatten().reduce(f64::min);
        let flow = match self.panes.iter().filter_map(due).reduce(f64::min) {
            Some(t) => ControlFlow::WaitUntil((self.start + Duration::from_secs_f64(t.max(0.0))).max(Instant::now())),
            None => ControlFlow::Wait,
        };
        events.set_control_flow(flow)
    }
}

/// When a window draws its next frame by itself.
fn next(wake: Option<f64>, rest: Option<f64>) -> Option<f64> {
    wake.map(|w| rest.map_or(w, |r| w.max(r)))
}

/// Nothing of the window is on screen, where the system says so.
fn is_covered(_w: &Window) -> bool {
    #[cfg(target_os = "macos")]
    return mac::is_covered(_w);
    #[cfg(not(target_os = "macos"))]
    false
}

/// Where the pointer is in a window, where the system can be asked.
fn pointer(_w: &Window) -> Option<(f32, f32)> {
    #[cfg(target_os = "macos")]
    return mac::pointer(_w);
    #[cfg(target_os = "windows")]
    return windows::pointer(_w);
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    None
}

/// The app's bar goes up to the edge of the window.
#[cfg(target_os = "macos")]
fn without_bar(a: WindowAttributes) -> WindowAttributes {
    use winit::platform::macos::WindowAttributesExtMacOS;
    a.with_titlebar_transparent(true).with_title_hidden(true).with_fullsize_content_view(true)
}
#[cfg(target_os = "windows")]
fn without_bar(a: WindowAttributes) -> WindowAttributes {
    use winit::platform::windows::WindowAttributesExtWindows;
    a.with_decorations(false).with_undecorated_shadow(true)
}
#[cfg(not(any(target_os = "macos", target_os = "windows")))]
fn without_bar(a: WindowAttributes) -> WindowAttributes {
    a.with_decorations(false)
}

/// Windows takes the icon out of the program; Linux finds the app's own, with its icon, by this name.
#[cfg(target_os = "windows")]
fn named(a: WindowAttributes) -> WindowAttributes {
    use winit::platform::windows::{IconExtWindows, WindowAttributesExtWindows};
    let icon = |size| winit::window::Icon::from_resource(1, Some(winit::dpi::PhysicalSize::new(size, size))).ok();
    a.with_window_icon(icon(32)).with_taskbar_icon(icon(256))
}
#[cfg(target_os = "macos")]
fn named(a: WindowAttributes) -> WindowAttributes {
    a
}
#[cfg(target_arch = "wasm32")]
fn named(a: WindowAttributes) -> WindowAttributes {
    a
}
#[cfg(not(any(target_os = "macos", target_os = "windows", target_arch = "wasm32")))]
fn named(a: WindowAttributes) -> WindowAttributes {
    // The same words serve X11, whose own method writes them at the same place.
    winit::platform::wayland::WindowAttributesExtWayland::with_name(a, crate::ID, "kalka")
}

/// The key as its letter says, so that ⌘Z is where Z is written. A keyboard with other letters than
/// Latin ones gives the letter at that place on an American one.
fn key_of(k: &WKey, place: PhysicalKey) -> Option<Key> {
    Some(match k {
        WKey::Named(n) => match n {
            NamedKey::Enter => Key::Enter,
            NamedKey::Escape => Key::Esc,
            NamedKey::Tab => Key::Tab,
            NamedKey::Space => Key::Space,
            NamedKey::Backspace => Key::Backspace,
            NamedKey::Delete => Key::Delete,
            NamedKey::ArrowLeft => Key::Left,
            NamedKey::ArrowRight => Key::Right,
            NamedKey::ArrowUp => Key::Up,
            NamedKey::ArrowDown => Key::Down,
            NamedKey::Home => Key::Home,
            NamedKey::End => Key::End,
            NamedKey::PageUp => Key::PageUp,
            NamedKey::PageDown => Key::PageDown,
            NamedKey::F1 => Key::F(1),
            NamedKey::F2 => Key::F(2),
            NamedKey::F3 => Key::F(3),
            NamedKey::F4 => Key::F(4),
            NamedKey::F5 => Key::F(5),
            NamedKey::F11 => Key::F(11),
            NamedKey::F12 => Key::F(12),
            _ => return None,
        },
        WKey::Character(s) => {
            let c = s.chars().next()?.to_lowercase().next()?;
            if c == ' ' {
                Key::Space
            } else if c.is_ascii() || !c.is_alphabetic() || ('\u{c0}'..'\u{250}').contains(&c) {
                Key::Char(c)
            } else {
                letter_at(place)?
            }
        }
        _ => letter_at(place)?,
    })
}

fn letter_at(place: PhysicalKey) -> Option<Key> {
    let PhysicalKey::Code(c) = place else { return None };
    const LETTERS: [KeyCode; 26] = [
        KeyCode::KeyA, KeyCode::KeyB, KeyCode::KeyC, KeyCode::KeyD, KeyCode::KeyE, KeyCode::KeyF, KeyCode::KeyG, KeyCode::KeyH, KeyCode::KeyI, KeyCode::KeyJ, KeyCode::KeyK, KeyCode::KeyL, KeyCode::KeyM,
        KeyCode::KeyN, KeyCode::KeyO, KeyCode::KeyP, KeyCode::KeyQ, KeyCode::KeyR, KeyCode::KeyS, KeyCode::KeyT, KeyCode::KeyU, KeyCode::KeyV, KeyCode::KeyW, KeyCode::KeyX, KeyCode::KeyY, KeyCode::KeyZ,
    ];
    LETTERS.iter().position(|l| *l == c).map(|i| Key::Char((b'a' + i as u8) as char))
}

fn icon_of(c: Cursor) -> CursorIcon {
    match c {
        Cursor::Arrow => CursorIcon::Default,
        Cursor::Hand => CursorIcon::Pointer,
        Cursor::Text => CursorIcon::Text,
        Cursor::Grab => CursorIcon::Grab,
        Cursor::Grabbing => CursorIcon::Grabbing,
        Cursor::Cross => CursorIcon::Crosshair,
        Cursor::Move => CursorIcon::Move,
        Cursor::SizeX => CursorIcon::EwResize,
        Cursor::SizeY => CursorIcon::NsResize,
        Cursor::SizeNwSe => CursorIcon::NwseResize,
        Cursor::SizeNeSw => CursorIcon::NeswResize,
        Cursor::No => CursorIcon::NotAllowed,
        Cursor::Copy => CursorIcon::Copy,
        Cursor::ZoomIn => CursorIcon::ZoomIn,
        Cursor::ZoomOut => CursorIcon::ZoomOut,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_window_nobody_sees_rests_between_frames() {
        assert_eq!(next(Some(1.0), None), Some(1.0), "seen, the screen sets the pace");
        assert_eq!(next(Some(1.0), Some(1.0 + UNSEEN)), Some(1.0 + UNSEEN));
        assert_eq!(next(Some(5.0), Some(1.0)), Some(5.0));
        assert_eq!(next(None, Some(1.0)), None, "nothing moves: no frame at all");
    }
}
