// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What the page around the app does for it: the functions of `window.kalka`, in `kalka.js`.
use wasm_bindgen::prelude::*;

#[wasm_bindgen]
extern "C" {
    /// Opens an address beside this page; false when the browser did not let it.
    #[wasm_bindgen(js_namespace = kalka)]
    pub fn visit(address: &str) -> bool;
    /// A document is open, or could not be read.
    #[wasm_bindgen(js_namespace = kalka)]
    pub fn came(read: bool);
    /// Says that the app cannot go on.
    #[wasm_bindgen(js_namespace = kalka)]
    pub fn fails(words: &str);
    /// Asks for fonts that have these letters, of a text in this language when it is known: they come later.
    #[wasm_bindgen(js_namespace = kalka)]
    pub fn wants(letters: &str, tongue: &str);
    #[wasm_bindgen(js_namespace = kalka)]
    pub fn copy(words: &str);
    #[wasm_bindgen(js_namespace = kalka, js_name = copyPicture)]
    pub fn copy_picture(w: u32, h: u32, pixels: &[u8]);
    #[wasm_bindgen(js_namespace = kalka)]
    pub fn language() -> String;
    #[wasm_bindgen(js_namespace = kalka, js_name = wantsCalm)]
    pub fn wants_calm() -> bool;
    /// Asks for files of the person: their names end with one of `ends`. The page hands them over later, with this
    /// number.
    #[wasm_bindgen(js_namespace = kalka)]
    pub fn pick(number: u32, ends: &str, many: bool);
    /// The person writes there in the canvas; nowhere when it has no size.
    #[wasm_bindgen(js_namespace = kalka)]
    pub fn writes(x: f32, y: f32, w: f32, h: f32);
    /// Gives a file to the person, as a download.
    #[wasm_bindgen(js_namespace = kalka)]
    pub fn give(name: &str, bytes: &[u8]);
    /// What follows is only for the page of a Kalka Cloud. Something is not in the workspace yet.
    #[wasm_bindgen(js_namespace = kalka)]
    pub fn unsaved(some: bool);
    /// The document in front, none on Home.
    #[wasm_bindgen(js_namespace = kalka)]
    pub fn shows(id: Option<String>, name: Option<String>);
    /// Asks for another session.
    #[wasm_bindgen(js_namespace = kalka, js_name = signIn)]
    pub fn sign_in();
    #[wasm_bindgen(js_namespace = kalka, js_name = toConsole)]
    pub fn to_console();
    /// The person's settings, to be kept by this browser.
    #[wasm_bindgen(js_namespace = kalka)]
    pub fn keeps(settings: &str);
}
