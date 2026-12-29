// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The window, when it is a canvas of a page.
use super::{Options, Run, Wake};
use crate::host::App;
use crate::{Event, Rect};
use kalka_gfx::Gpu;
use kalka_here::Instant;
use std::cell::RefCell;
use std::path::PathBuf;
use web_sys::HtmlCanvasElement;
use winit::event_loop::EventLoop;
use winit::platform::web::{EventLoopExtWebSys, WindowAttributesExtWebSys};
use winit::window::{Window, WindowAttributes};

/// Told where the person writes in the canvas, each time it changes, and `None` when they no longer do.
pub type Writes = Box<dyn Fn(Option<Rect>)>;

thread_local! {
    static WRITES: RefCell<(Option<Writes>, Option<Rect>)> = const { RefCell::new((None, None)) };
    static TYPED: RefCell<Vec<Event>> = const { RefCell::new(vec![]) };
    static CANVAS: RefCell<Option<HtmlCanvasElement>> = const { RefCell::new(None) };
    static WAKE: RefCell<Option<Wake>> = const { RefCell::new(None) };
    static FILES: RefCell<Vec<PathBuf>> = const { RefCell::new(vec![]) };
}

/// Draws the app in this canvas from now on, which the page keeps as large as it wants.
pub async fn run_page<A: App + 'static>(canvas: HtmlCanvasElement, options: Options, writes: Writes, make: impl FnOnce(Wake) -> A + 'static) -> Result<(), String> {
    let Options { size, min, clipboard, .. } = options;
    let gpu = Gpu::for_page(canvas.clone(), (canvas.width(), canvas.height())).await?;
    CANVAS.set(Some(canvas));
    WRITES.set((Some(writes), None));
    let events = EventLoop::<()>::with_user_event().build().map_err(|e| e.to_string())?;
    let wake = Wake(events.create_proxy());
    WAKE.set(Some(wake.clone()));
    events.spawn_app(Run { make: Some(make), app: None, size, min, own_bar: false, clipboard: Some(clipboard), wake, panes: vec![], at: 0, gpu: Some(gpu), start: Instant::now(), fronts: 0, carried: None, failed: None });
    Ok(())
}

/// Has a frame drawn: something came that the app does not hear of.
pub fn wake_page() {
    WAKE.with_borrow(|w| w.iter().for_each(Wake::wake))
}

/// Files the person let go over the page, that are on the disk by now.
pub fn give_files(files: Vec<PathBuf>) {
    FILES.with_borrow_mut(|f| f.extend(files));
    WAKE.with_borrow(|w| w.iter().for_each(Wake::wake))
}

/// Words the person wrote with more than one key, an accent or a method of input: done, or still on their way.
pub fn give_words(words: String, done: bool) {
    TYPED.with_borrow_mut(|t| t.push(if done { Event::Text(words) } else { Event::Compose(words) }));
    WAKE.with_borrow(|w| w.iter().for_each(Wake::wake))
}
pub(super) fn writes_in(r: Option<Rect>) {
    WRITES.with_borrow_mut(|(tell, last)| {
        if let (Some(tell), true) = (tell, *last != r) {
            *last = r;
            tell(r)
        }
    })
}

pub(super) fn on_canvas() -> WindowAttributes {
    // Its size is that of the page's own rules: none is asked.
    Window::default_attributes().with_canvas(CANVAS.take())
}

impl<A: App, F: FnOnce(Wake) -> A> Run<A, F> {
    /// The app may have asked for work just now.
    pub(super) fn turn_page(&mut self) {
        if let Some(p) = self.panes.first_mut() {
            p.files.append(&mut FILES.take())
        }
        for e in if self.panes.is_empty() { vec![] } else { TYPED.take() } {
            self.turn(0);
            self.event(e)
        }
        kalka_here::thread::ask()
    }
}
