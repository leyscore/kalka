// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Runs an app without a window: tests click, type and look at pictures.
use crate::host::{App, Host};
use crate::input::{Button, Event, Key, Mods};
use kalka_gfx::{Gpu, Rect};

pub struct Harness<A: App> {
    pub app: A,
    pub host: Host<A::Msg>,
    pub size: (f32, f32),
    pub scale: f32,
    pub light: bool,
    now: f64,
    gpu: Option<Gpu>,
}

impl<A: App> Harness<A> {
    pub fn new(app: A, w: f32, h: f32) -> Harness<A> {
        let mut h = Harness { app, host: Host::new(), size: (w, h), scale: 1.0, light: false, now: 1.0, gpu: None };
        h.host.core.at_rest = true;
        h.frame();
        h
    }
    /// Things move from now on, as they do in a window: without it, a test finds them where they go.
    pub fn moves(&mut self) {
        self.host.core.at_rest = false
    }
    /// Lets time go by, and draws what changes meanwhile.
    pub fn wait(&mut self, seconds: f64) {
        self.now += seconds;
        self.frame()
    }
    /// The window is asked to close, as by its button. Says whether it does.
    pub fn close(&mut self) -> bool {
        self.app.closing(&mut self.host.cx())
    }
    pub fn frame(&mut self) {
        for _ in 0..8 {
            if let Some(g) = &mut self.gpu {
                self.host.at(self.now);
                self.app.before_frame(g, &mut self.host.cx());
            }
            let app = &self.app;
            self.host.frame(self.now, self.size, self.scale, app.is_light(self.light), |ui| app.view(ui));
            let mut out = vec![];
            self.host.settle(&mut out);
            if out.is_empty() && self.host.wake().is_none_or(|w| w > self.now) {
                break;
            }
            self.take(out)
        }
    }
    fn take(&mut self, out: Vec<A::Msg>) {
        for m in out {
            self.app.update(m, &mut self.host.cx())
        }
    }
    pub fn event(&mut self, e: Event) {
        self.now += 0.001;
        let (out, left, _) = self.host.event(self.now, &e);
        self.take(out);
        if let Some((k, repeat)) = left {
            let mut cx = self.host.cx();
            let mods = cx.mods();
            self.app.key(k, mods, repeat, &mut cx)
        }
        if let Event::KeyUp(k) = e {
            self.app.key_up(k, &mut self.host.cx())
        }
        self.frame()
    }
    /// Hands a message over, as a control not made yet would.
    pub fn send(&mut self, m: A::Msg) {
        self.take(vec![m]);
        self.frame()
    }
    pub fn move_to(&mut self, x: f32, y: f32) {
        self.event(Event::Move { x, y })
    }
    pub fn click(&mut self, x: f32, y: f32) {
        self.press(x, y, Button::Left)
    }
    pub fn press(&mut self, x: f32, y: f32, b: Button) {
        // Far enough from the last one not to be a double click.
        self.now += 1.0;
        self.move_to(x, y);
        self.event(Event::Down(b));
        self.event(Event::Up(b))
    }
    pub fn double_click(&mut self, x: f32, y: f32) {
        self.click(x, y);
        self.event(Event::Down(Button::Left));
        self.event(Event::Up(Button::Left))
    }
    pub fn drag(&mut self, from: (f32, f32), to: (f32, f32)) {
        self.now += 1.0;
        self.move_to(from.0, from.1);
        self.event(Event::Down(Button::Left));
        for i in 1..=4 {
            let t = i as f32 / 4.0;
            self.move_to(from.0 + (to.0 - from.0) * t, from.1 + (to.1 - from.1) * t)
        }
        self.event(Event::Up(Button::Left))
    }
    /// Where these words are shown, the last declared when there are several.
    pub fn find(&self, words: &str) -> Option<Rect> {
        self.host.words().filter(|w| w.0 == words && !w.1.is_empty()).last().map(|w| w.1)
    }
    /// Everywhere these words are shown, in the order they were declared.
    pub fn find_all(&self, words: &str) -> Vec<Rect> {
        self.host.words().filter(|w| w.0 == words && !w.1.is_empty()).map(|w| w.1).collect()
    }
    /// Where the control with this tip is.
    pub fn tipped(&self, words: &str) -> Option<Rect> {
        self.host.tips().filter(|t| t.0 == words && !t.1.is_empty()).last().map(|t| t.1)
    }
    /// Every control with this tip, in the order they were declared.
    pub fn rects_tipped(&self, words: &str) -> Vec<Rect> {
        self.host.tips().filter(|t| t.0 == words && !t.1.is_empty()).map(|t| t.1).collect()
    }
    pub fn sees(&self, words: &str) -> bool {
        self.find(words).is_some()
    }
    /// Clicks on the words shown.
    #[track_caller]
    pub fn click_text(&mut self, words: &str) {
        let Some(r) = self.find(words) else {
            let all: Vec<&str> = self.host.words().map(|w| w.0).collect();
            panic!("{words:?} is not shown; there is {all:?}")
        };
        self.click(r.center().0, r.center().1)
    }
    pub fn rect_of(&self, id: u64) -> Option<Rect> {
        self.host.rect_of(id)
    }
    pub fn type_text(&mut self, s: &str) {
        for c in s.chars() {
            self.event(Event::Text(c.into()))
        }
    }
    pub fn key(&mut self, key: Key, mods: Mods) {
        self.event(Event::Mods(mods));
        self.event(Event::Key { key, repeat: false });
        self.event(Event::KeyUp(key));
        self.event(Event::Mods(Mods::NONE))
    }

    /// Opens the graphics card without waiting for a picture: `before_frame` then runs as in the window.
    /// `false` where there is none.
    pub fn open_gpu(&mut self) -> bool {
        if self.gpu.is_none() {
            self.gpu = Gpu::plain(((self.size.0 * self.scale) as u32, (self.size.1 * self.scale) as u32)).ok()
        }
        self.frame();
        self.gpu.is_some()
    }
    /// Draws frames until `ready`, for what other threads make. Fails after 20 seconds.
    pub fn until(&mut self, mut ready: impl FnMut(&A) -> bool) {
        let start = kalka_here::Instant::now();
        while !ready(&self.app) {
            assert!(start.elapsed().as_secs() < 20, "it never came");
            kalka_here::thread::sleep(std::time::Duration::from_millis(2));
            self.app.woken(&mut self.host.cx());
            self.wait(0.002)
        }
    }

    /// The window as it is now, RGBA; `None` where there is no graphics card at all.
    pub fn pixels(&mut self) -> Option<(u32, u32, Vec<u8>)> {
        let (w, h) = ((self.size.0 * self.scale) as u32, (self.size.1 * self.scale) as u32);
        if self.gpu.is_none() {
            self.gpu = Some(Gpu::plain((w, h)).ok()?)
        }
        // What was asked of the card before it was there.
        self.frame();
        let g = self.gpu.as_mut()?;
        g.resize(w, h);
        for _ in 0..4 {
            let app = &self.app;
            let (scene, text) = self.host.frame(self.now, self.size, self.scale, app.is_light(self.light), |ui| app.view(ui));
            g.draw(scene, text, kalka_gfx::Color::BLACK);
            let emojis = self.host.core.text.emojis_came(true);
            if !self.host.next_frame() && !emojis {
                break;
            }
        }
        Some((w, h, g.read()?))
    }
    /// Saves a picture of the window, a PNG.
    pub fn shot(&mut self, path: &str) {
        if let Some((w, h, p)) = self.pixels() {
            image::save_buffer(path, &p, w, h, image::ColorType::Rgba8).expect("the picture is written")
        }
    }
}
