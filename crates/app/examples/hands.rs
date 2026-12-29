// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Hands for whoever plays a story, written in a Markdown file: the whole app without a window, that clicks, types and takes
//! pictures as it is told, one line at a time. Lines come by a port (`tools/hands`), or from the `play` blocks of a
//! story: `cargo run -p kalka-app --example hands -- drawing.md`.
use kalka_app::Kalka;
use kalka_ui::{Button, Event, Harness, Key, Mods, Rect};
use std::io::{BufRead, BufReader, Write};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{Duration, Instant};

const HELP: &str = "\
see [part]            words on screen, with their middle      tips [part]   controls named by a tip
click WHERE           also: right, double, middle, hover, down WHERE, up
drag WHERE > WHERE    WHERE is x,y or words, or tip:words; #2 after words for the second of them
with shift+alt LINE   holds keys during click, drag, wheel    key cmd+shift+z
type words            as a keyboard would                     put words     in one go, as a paste would
wheel WHERE dx dy     pinch WHERE 0.1                         drop WHERE path…
wait seconds          shot file.png [x y w h]                 size w h, scale 2, light, dark
open path             layers [part]                           doc           the page as it is written
expect words          gone words                              tip-expect words
stage x y             where the canvas starts, 356 45 at first";

struct Hands {
    h: Harness<Kalka>,
    held: Mods,
    stage: (f32, f32),
}

fn mods(s: &str) -> Result<Mods, String> {
    let mut m = Mods::NONE;
    for p in s.split('+').filter(|p| !p.is_empty()) {
        match p {
            "cmd" => m.cmd = true,
            "shift" => m.shift = true,
            "alt" => m.alt = true,
            "ctrl" => m.ctrl = true,
            _ => return Err(format!("no such key to hold: {p}")),
        }
    }
    Ok(m)
}

fn key(s: &str) -> Result<(Key, Mods), String> {
    // "cmd++" is the plus key with ⌘.
    let (held, last) = match s.strip_suffix("++") {
        Some(rest) => (rest, "+"),
        None if s == "+" => ("", "+"),
        None => s.rsplit_once('+').unwrap_or(("", s)),
    };
    let k = match last {
        "enter" => Key::Enter,
        "esc" => Key::Esc,
        "tab" => Key::Tab,
        "space" => Key::Space,
        "backspace" => Key::Backspace,
        "delete" => Key::Delete,
        "left" => Key::Left,
        "right" => Key::Right,
        "up" => Key::Up,
        "down" => Key::Down,
        "home" => Key::Home,
        "end" => Key::End,
        "pageup" => Key::PageUp,
        "pagedown" => Key::PageDown,
        c if c.chars().count() == 1 => Key::Char(c.chars().next().unwrap_or(' ')),
        f => Key::F(f.strip_prefix('f').and_then(|n| n.parse().ok()).ok_or(format!("no such key: {f}"))?),
    };
    Ok((k, mods(held)?))
}

fn numbers(s: &str) -> Vec<f32> {
    s.split(|c: char| c == ',' || c == ' ').filter_map(|n| n.trim().parse().ok()).collect()
}

impl Hands {
    fn at(&self, s: &str) -> Result<(f32, f32), String> {
        let s = s.trim();
        if let [x, y] = numbers(s)[..] {
            if s.chars().all(|c| c.is_ascii_digit() || ", .-".contains(c)) {
                return Ok((x, y));
            }
        }
        let (words, nth) = match s.rsplit_once('#') {
            Some((w, n)) if !w.is_empty() && n.parse::<usize>().is_ok() => (w, n.parse::<usize>().ok()),
            _ => (s, None),
        };
        let all = match words.strip_prefix("tip:") {
            Some(t) => self.h.rects_tipped(t),
            None => self.h.find_all(words),
        };
        // The last one is on top, as for a person.
        let r = nth.map_or(all.last(), |n| all.get(n.wrapping_sub(1))).ok_or(format!("{s:?} is not shown"))?;
        Ok(r.center())
    }
    /// Lets the threads of the app answer, and time go by as it does.
    fn rest(&mut self, seconds: f32) {
        let start = Instant::now();
        while start.elapsed().as_secs_f32() < seconds {
            let mut turns = 0;
            self.h.until(|_| {
                turns += 1;
                turns > 4
            });
        }
    }
    fn press(&mut self, at: (f32, f32), b: Button, times: u32) {
        self.h.event(Event::Move { x: at.0, y: at.1 });
        // Far enough from the last one not to be a double click.
        self.h.wait(1.0);
        for _ in 0..times {
            self.h.event(Event::Down(b));
            self.h.event(Event::Up(b))
        }
    }
    fn list(&self, tips: bool, part: &str) -> String {
        let of = |(w, r): (&str, Rect)| {
            let (x, y) = r.center();
            (!r.is_empty() && !w.trim().is_empty() && w.to_lowercase().contains(&part.to_lowercase())).then(|| format!("{x:.0},{y:.0}\t{w}\n"))
        };
        if tips { self.h.host.tips().filter_map(of).collect() } else { self.h.host.words().filter_map(of).collect() }
    }
    fn layers(&self, part: &str) -> String {
        if self.h.app.tabs.is_empty() {
            return "no document".into();
        }
        let t = self.h.app.now();
        let (Some(c), d) = (&t.canvas, &t.edit.doc) else { return "no canvas yet".into() };
        let mut out = String::new();
        let mut todo = vec![(t.edit.body(), 0)];
        while let Some((id, deep)) = todo.pop() {
            let mut inside: Vec<_> = d.layers(id).map(|i| (i, deep + 1)).collect();
            inside.reverse();
            todo.extend(inside);
            if deep == 0 {
                continue;
            }
            let name = d.attr(id, kalka_doc::name::KALKA_NAME);
            let name = if name.is_empty() { d.node(id).tag().to_string() } else { name.to_string() };
            if !name.to_lowercase().contains(&part.to_lowercase()) {
                continue;
            }
            let picked = if t.edit.picked().contains(&id) { "*" } else { " " };
            let place = c.rect_of(d, id).map(|r| (r, t.edit.camera.rect_to_view(r)));
            let place = place.map_or("nowhere".into(), |(r, v)| {
                format!("window {:.0},{:.0} {:.0}x{:.0}  page {:.1},{:.1} {:.1}x{:.1}", v.x + self.stage.0, v.y + self.stage.1, v.w, v.h, r.x, r.y, r.w, r.h)
            });
            out += &format!("{picked}{}{name}  {place}\n", "  ".repeat(deep - 1))
        }
        out
    }
    fn shot(&mut self, rest: &str) -> Result<String, String> {
        let (file, cut) = rest.split_once(' ').unwrap_or((rest, ""));
        let (w, h, p) = self.h.pixels().ok_or("no graphics card")?;
        let mut i = image::RgbaImage::from_raw(w, h, p).ok_or("no picture")?;
        if let [x, y, cw, ch] = numbers(cut)[..] {
            let s = self.h.scale;
            i = image::imageops::crop_imm(&i, (x * s) as u32, (y * s) as u32, (cw * s) as u32, (ch * s) as u32).to_image()
        }
        if let Some(f) = Path::new(file).parent() {
            std::fs::create_dir_all(f).map_err(|e| e.to_string())?
        }
        i.save(file).map_err(|e| e.to_string())?;
        Ok(file.into())
    }
    fn line(&mut self, line: &str) -> Result<String, String> {
        let line = line.trim();
        let (verb, rest) = line.split_once(' ').unwrap_or((line, ""));
        let rest = rest.trim();
        let mut settles = 0.15;
        let mut said = String::new();
        match verb {
            "" | "#" => return Ok(String::new()),
            "help" => return Ok(HELP.into()),
            "see" => return Ok(self.list(false, rest)),
            "tips" => return Ok(self.list(true, rest)),
            "layers" => return Ok(self.layers(rest)),
            "shot" => return self.shot(rest),
            "click" => self.press(self.at(rest)?, Button::Left, 1),
            "double" => self.press(self.at(rest)?, Button::Left, 2),
            "right" => self.press(self.at(rest)?, Button::Right, 1),
            "middle" => self.press(self.at(rest)?, Button::Middle, 1),
            "hover" => {
                let (x, y) = self.at(rest)?;
                self.h.move_to(x, y);
                settles = 0.7
            }
            "down" => {
                let (x, y) = self.at(rest)?;
                self.h.move_to(x, y);
                self.h.wait(1.0);
                self.h.event(Event::Down(Button::Left))
            }
            "up" => self.h.event(Event::Up(Button::Left)),
            "drag" => {
                let (a, b) = rest.split_once('>').ok_or("drag WHERE > WHERE")?;
                let (a, b) = (self.at(a)?, self.at(b)?);
                self.h.move_to(a.0, a.1);
                self.h.wait(1.0);
                self.h.event(Event::Down(Button::Left));
                // A hand passes by every place, and stays a little where it lets go.
                for i in 1..=12 {
                    let t = i as f32 / 12.0;
                    self.h.move_to(a.0 + (b.0 - a.0) * t, a.1 + (b.1 - a.1) * t);
                    self.rest(0.012)
                }
                self.rest(0.1);
                self.h.event(Event::Up(Button::Left))
            }
            "with" => {
                let (held, rest) = rest.split_once(' ').ok_or("with KEYS LINE")?;
                self.held = mods(held)?;
                self.h.event(Event::Mods(self.held));
                let done = self.line(rest);
                self.held = Mods::NONE;
                self.h.event(Event::Mods(Mods::NONE));
                return done;
            }
            "key" => {
                let (k, m) = key(rest)?;
                self.h.key(k, m)
            }
            "type" => {
                for c in rest.chars() {
                    let k = if c == ' ' { Key::Space } else { Key::Char(c.to_lowercase().next().unwrap_or(c)) };
                    let held = if c.is_uppercase() { Mods::SHIFT } else { Mods::NONE };
                    self.h.event(Event::Mods(held));
                    self.h.event(Event::Key { key: k, repeat: false });
                    self.h.event(Event::Text(c.into()));
                    self.h.event(Event::KeyUp(k));
                }
                self.h.event(Event::Mods(Mods::NONE))
            }
            "put" => self.h.event(Event::Text(rest.into())),
            "wheel" | "pinch" => {
                let mut parts: Vec<&str> = rest.split(' ').collect();
                let last = parts.pop().and_then(|n| n.parse::<f32>().ok()).ok_or("a number at the end")?;
                let e = if verb == "pinch" {
                    Event::Pinch(last)
                } else {
                    let dx = parts.pop().and_then(|n| n.parse().ok()).ok_or("dx dy at the end")?;
                    Event::Wheel { dx, dy: last, smooth: true }
                };
                let (x, y) = self.at(&parts.join(" "))?;
                self.h.move_to(x, y);
                self.h.event(e)
            }
            "drop" => {
                let (to, files) = rest.split_once(' ').ok_or("drop WHERE path")?;
                let (x, y) = self.at(to)?;
                let files: Vec<PathBuf> = files.split(' ').map(PathBuf::from).collect();
                self.h.move_to(x, y);
                self.h.event(Event::FilesOver(files.clone()));
                self.rest(0.1);
                self.h.event(Event::Files(files));
                settles = 1.0
            }
            "open" => {
                self.h.app.open(Path::new(rest));
                settles = 1.0
            }
            "wait" => settles = rest.parse().map_err(|_| "wait seconds")?,
            "size" => {
                let [w, h] = numbers(rest)[..] else { return Err("size w h".into()) };
                self.h.size = (w, h)
            }
            "scale" => self.h.scale = rest.parse().map_err(|_| "scale 2")?,
            "light" | "dark" => self.h.light = verb == "light",
            "stage" => {
                let [x, y] = numbers(rest)[..] else { return Err("stage x y".into()) };
                self.stage = (x, y)
            }
            "doc" => {
                let t = self.h.app.now();
                let d = &t.edit.doc;
                let of = |id| d.outer_html(id);
                return Ok(match t.edit.picked() {
                    [] => of(t.edit.body()),
                    many => many.iter().map(|&id| of(id)).collect::<Vec<_>>().join("\n"),
                });
            }
            // What a story waits for may take a while.
            "expect" | "tip-expect" | "gone" => {
                let start = Instant::now();
                loop {
                    let there = if verb == "tip-expect" { self.h.tipped(rest).is_some() } else { !self.list(false, rest).is_empty() };
                    if there != (verb == "gone") {
                        return Ok(String::new());
                    }
                    if start.elapsed() > Duration::from_secs(8) {
                        return Err(if there { "still shown".into() } else { "never shown".to_string() });
                    }
                    self.rest(0.05)
                }
            }
            _ => return Err(format!("{verb:?}? Say help.")),
        }
        self.rest(settles);
        if self.h.app.tabs.is_empty() {
            return Ok(said);
        }
        // The page is drawn by other threads: what is looked at next is what a person sees.
        let start = Instant::now();
        while self.h.app.now().canvas.as_ref().is_some_and(|c| c.is_busy()) && start.elapsed() < Duration::from_secs(10) {
            self.rest(0.02)
        }
        if start.elapsed() >= Duration::from_secs(10) {
            said = "the canvas is still busy".into()
        }
        Ok(said)
    }
    fn answer(&mut self, line: &str) -> (bool, String) {
        let mut hands = std::panic::AssertUnwindSafe(self);
        match std::panic::catch_unwind(move || hands.line(line)) {
            Ok(Ok(s)) => (true, s),
            Ok(Err(e)) => (false, format!("NO: {e}")),
            Err(_) => (false, "CRASH: the app panicked, see its log".into()),
        }
    }
}

/// The lines of the `play` blocks of a story.
fn plays(story: &str) -> Vec<(usize, &str)> {
    let mut on = false;
    let mut out = vec![];
    for (i, l) in story.lines().enumerate() {
        match l.trim() {
            "```play" => on = true,
            "```" => on = false,
            l if on && !l.is_empty() => out.push((i + 1, l)),
            _ => {}
        }
    }
    out
}

fn main() {
    // An agent started this one, to talk to the app that is open.
    if std::env::args().nth(1).as_deref() == Some("--mcp") {
        let done = kalka_sys::own_folder().map(|f| kalka_agent::bridge(&f, std::io::stdin().lock(), std::io::stdout()));
        std::process::exit(matches!(done, Some(Ok(()))).then_some(0).unwrap_or(1))
    }
    let mut k = Kalka::new(Arc::new(|| {}));
    k.start();
    // A page of the browser is told, not opened.
    k.browse = Arc::new(|a: &str| {
        eprintln!("browser: {a}");
        true
    });
    let mut h = Harness::new(k, 1440.0, 900.0);
    assert!(h.open_gpu(), "a Vulkan driver is needed: mesa-vulkan-drivers");
    let mut hands = Hands { h, held: Mods::NONE, stage: (356.0, 45.0) };
    hands.rest(0.5);
    let files: Vec<String> = std::env::args().skip(1).collect();
    if !files.is_empty() {
        let mut wrong = 0;
        for f in &files {
            let story = std::fs::read_to_string(f).expect("the story is read");
            for (n, l) in plays(&story) {
                let (good, said) = hands.answer(l);
                if !good {
                    wrong += 1;
                    println!("{f}:{n}: {l}\n    {said}")
                }
            }
        }
        println!("{wrong} wrong");
        std::process::exit((wrong > 0).into())
    }
    let port = std::env::var("KALKA_HANDS").unwrap_or("4400".into());
    let l = std::net::TcpListener::bind(format!("127.0.0.1:{port}")).expect("the port is free");
    println!("ready on {port}");
    l.set_nonblocking(true).expect("the port answers later");
    loop {
        match l.accept() {
            Ok((s, _)) => {
                let _ = s.set_nonblocking(false);
                let Ok(mut to) = s.try_clone() else { continue };
                for line in BufReader::new(s).lines().map_while(Result::ok) {
                    if line == "quit" {
                        hands.h.close();
                        return;
                    }
                    let (_, said) = hands.answer(&line);
                    if to.write_all(format!("{}{}\0\n", said.trim_end(), if said.is_empty() { "" } else { "\n" }).as_bytes()).is_err() {
                        break;
                    }
                }
            }
            Err(_) => hands.rest(0.03),
        }
    }
}
