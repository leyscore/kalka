//! Kalka's document engine.
//!
//! Everything here is plain computing on bytes, with no rendering: Chromium keeps the layout
//! and the pixels. The crate builds to WebAssembly for the app, the web build and the demo
//! (`wasm` module), and stays a plain Rust library for tests and native tools.

pub mod compression;
pub mod fig;
pub mod graph;
pub mod hash;
pub mod json;
pub mod json_parse;
pub mod kiwi;
mod names;
pub mod page;
pub mod source;
pub mod spatial;

#[cfg(target_arch = "wasm32")]
mod memory;
#[cfg(target_arch = "wasm32")]
mod wasm;
