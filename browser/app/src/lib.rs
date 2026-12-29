// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Kalka in a page of a browser. `browser/app/page/kalka.js` calls what is here, and does what `kalka_sys::page` asks.
#![cfg(target_arch = "wasm32")]
use kalka_app::Kalka;
use kalka_app::cloud::Tells;
use kalka_here::{fs, line, thread};
use kalka_sys::page;
use kalka_ui::late;
use std::collections::BTreeMap;
use std::path::PathBuf;
use std::sync::Arc;
use wasm_bindgen::prelude::*;
use web_sys::HtmlCanvasElement;

/// Where what the person gives to the page is put.
const TAKEN: &str = "/files";

/// Keeps a file of the person on the app's disk, and says where. Each time in a folder of its own: two may have one name.
#[wasm_bindgen]
pub fn keep(turn: u32, name: &str, bytes: &[u8]) -> Option<String> {
    let folder = PathBuf::from(TAKEN).join(turn.to_string());
    let name = name.rsplit(['/', '\\']).next().filter(|n| !matches!(*n, "" | "." | ".."))?;
    let to = folder.join(name);
    fs::create_dir_all(&folder).and_then(|()| fs::write(&to, bytes)).ok()?;
    Some(to.to_string_lossy().into_owned())
}
fn places(of: Vec<String>) -> Vec<PathBuf> {
    of.into_iter().map(PathBuf::from).collect()
}
/// The files the app asked for, none when the person gave up.
#[wasm_bindgen]
pub fn picked(number: u32, files: Vec<String>) {
    kalka_sys::picked(number, places(files))
}
/// Files let go over the page.
#[wasm_bindgen]
pub fn dropped(files: Vec<String>) {
    kalka_ui::give_files(places(files))
}
/// What the person pastes, before the app hears of the keys.
#[wasm_bindgen]
pub fn pasted(words: Option<String>, html: Option<String>, w: u32, h: u32, pixels: Vec<u8>) {
    kalka_sys::pasted(words, html, (w > 0 && pixels.len() == w as usize * h as usize * 4).then_some((w, h, pixels)))
}

/// What the person wrote with an accent key or a method of input: `done`, or still on its way.
#[wasm_bindgen]
pub fn typed(words: String, done: bool) {
    kalka_ui::give_words(words, done)
}

/// The page that runs the scripts of a Claude Design project, when this file is one.
#[wasm_bindgen]
pub fn scripts(file: &str, logic: bool) -> Option<String> {
    kalka_web::scripts_of(file.as_ref(), logic)
}
/// The page of a site in this file is for a window this wide.
#[wasm_bindgen]
pub fn wide(file: &str, width: f32) {
    kalka_web::opens_wide(file.as_ref(), width)
}
/// What that page answered.
#[wasm_bindgen]
pub fn ran(file: &str, answer: String) {
    kalka_web::scripts_ran(file.as_ref(), answer)
}

/// Fonts the page fetched for letters that were missing, each for a language, and all the letters that were asked.
#[wasm_bindgen]
pub fn letters(fonts: Vec<js_sys::Uint8Array>, tongues: Vec<String>, asked: &str) {
    for (f, tongue) in fonts.iter().zip(&tongues) {
        if let Some(f) = moteur::late::came(f.to_vec(), tongue) {
            late::came(f)
        }
    }
    moteur::late::answered(asked.chars());
    late::answered(asked.chars());
    kalka_ui::wake_page()
}
/// Asks the page for what no font has.
fn ask_letters() -> bool {
    let mut all: BTreeMap<String, String> = BTreeMap::new();
    for (c, tongue) in moteur::late::wanted() {
        all.entry(tongue).or_default().push(c)
    }
    for c in late::wanted() {
        all.entry(kalka_app::tongue().into()).or_default().push(c)
    }
    all.iter().for_each(|(tongue, letters)| page::wants(letters, tongue));
    !all.is_empty()
}

fn writes(r: Option<kalka_ui::Rect>) {
    let r = r.unwrap_or_default();
    page::writes(r.x, r.y, r.w, r.h)
}

/// Another session of the workspace, which the app asked for.
#[wasm_bindgen]
pub fn signed_in(session: String) {
    kalka_app::cloud::signed_in(session);
    kalka_ui::wake_page()
}
fn tells(t: Tells) {
    match t {
        Tells::Unsaved(some) => page::unsaved(some),
        Tells::Shows(d) => {
            let (id, name) = d.unzip();
            page::shows(id, name)
        }
        Tells::SignIn => page::sign_in(),
        Tells::Console => page::to_console(),
    }
}
/// Where the app writes the person's settings.
const SETTINGS: &str = "/kalka/settings.json";
/// Gives them to the page each time they change.
fn keep_settings() {
    let mut last = fs::metadata(SETTINGS).and_then(|m| m.modified()).ok();
    let _ = line::turns(thread::Builder::new(), move || {
        move || {
            let now = fs::metadata(SETTINGS).and_then(|m| m.modified()).ok();
            if now == last {
                return line::Turn::Idle;
            }
            last = now;
            if let Ok(s) = fs::read_to_string(SETTINGS) {
                page::keeps(&s)
            }
            line::Turn::Did
        }
    });
}

/// Opens the app in this canvas, on this document, which the site around the page may have handed over.
#[wasm_bindgen]
pub async fn open(canvas: HtmlCanvasElement, document: Option<String>, handed: bool, cloud: Option<String>, settings: Option<String>) -> Result<(), JsValue> {
    std::panic::set_hook(Box::new(|p| page::fails(&p.to_string())));
    // What the app saves for the person is handed to them.
    let give = || {
        let all = fs::given();
        all.iter().for_each(|(name, bytes)| page::give(name, bytes));
        if all.is_empty() { line::Turn::Idle } else { line::Turn::Did }
    };
    let _ = line::turns(thread::Builder::new(), move || give);
    moteur::late::may_come();
    late::may_come();
    let _ = line::turns(thread::Builder::new(), || || if ask_letters() { line::Turn::Did } else { line::Turn::Idle });
    let options = kalka_ui::Options { size: (1440.0, 900.0), min: (900.0, 560.0), own_bar: false, clipboard: Box::new(kalka_sys::Board::new()) };
    let wide = canvas.client_width() as f32;
    if let Some(s) = settings.filter(|_| cloud.is_some()) {
        let _ = fs::create_dir_all("/kalka").and_then(|()| fs::write(SETTINGS, s));
    }
    let made = kalka_ui::run_page(canvas, options, Box::new(writes), move |wake| {
        let mut k = Kalka::new(Arc::new(move || wake.wake()));
        k.start_in_page(wide, handed);
        if let Some(how) = cloud {
            k.start_in_cloud(&how, Arc::new(tells));
            keep_settings()
        }
        k.came = Arc::new(page::came);
        if let Some(d) = document {
            k.open(d.as_ref())
        }
        k
    });
    made.await.map_err(|e| JsValue::from_str(&e))
}
