// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The clock, the threads and the disk. On a computer they are those of the standard library, under the same names and
//! with the same types. A browser gives a program one thread, another clock and no disk: there, [`thread`] does each
//! piece of work a little later, on the only thread there is, between two frames, and [`fs`] keeps files in memory.

#[cfg(not(target_arch = "wasm32"))]
pub use std::{
    fs, thread,
    time::{Instant, SystemTime, UNIX_EPOCH},
};

#[cfg(target_arch = "wasm32")]
pub use web_time::{Instant, SystemTime, UNIX_EPOCH};
#[cfg(target_arch = "wasm32")]
pub mod fs;
pub mod line;
#[cfg(target_arch = "wasm32")]
pub mod thread;
mod wait;
pub use wait::*;

use std::path::Path;

/// The app runs in a page of a browser: no folder, no other program, no thread.
pub const BROWSER: bool = cfg!(target_arch = "wasm32");

/// The folder of a page whose files are handed to the person, as downloads.
pub const GIVEN: &str = "/downloads";

// Those of `Path` only know the disk of a computer.
pub fn exists(p: impl AsRef<Path>) -> bool {
    fs::metadata(p).is_ok()
}
pub fn is_dir(p: impl AsRef<Path>) -> bool {
    fs::metadata(p).is_ok_and(|m| m.is_dir())
}
pub fn is_file(p: impl AsRef<Path>) -> bool {
    fs::metadata(p).is_ok_and(|m| m.is_file())
}

/// The person has the keys of a Mac.
pub fn is_mac() -> bool {
    #[cfg(not(target_arch = "wasm32"))]
    return cfg!(target_os = "macos");
    #[cfg(target_arch = "wasm32")]
    {
        use wasm_bindgen::prelude::*;
        #[wasm_bindgen]
        extern "C" {
            #[wasm_bindgen(thread_local_v2, js_namespace = navigator, js_name = platform)]
            static PLATFORM: Option<String>;
        }
        static MAC: std::sync::OnceLock<bool> = std::sync::OnceLock::new();
        *MAC.get_or_init(|| PLATFORM.with(|p| p.as_ref().is_some_and(|p| p.starts_with("Mac") || p.starts_with("iP"))))
    }
}

/// The number of this run among those of the computer. A page has only one, on a disk of its own.
pub fn run_number() -> u32 {
    if BROWSER { 1 } else { std::process::id() }
}
