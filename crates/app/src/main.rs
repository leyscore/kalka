#![cfg_attr(windows, windows_subsystem = "windows")]
// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
use kalka_app::{Kalka, Player};
use std::path::Path;
use std::sync::Arc;

/// A page is made of small pieces by the thousand: the systems' own take a third of its time.
#[global_allocator]
static MEMORY: mimalloc::MiMalloc = mimalloc::MiMalloc;

fn main() {
    // The Kalka made with Electron, quit with an update that waits, puts this one in its place, runs it for it to settle
    // and waits for its end: there is nothing to settle, and a window would open where the person just closed one.
    #[cfg(target_os = "linux")]
    if std::env::var_os("APPIMAGE_EXIT_AFTER_INSTALL").is_some() {
        return;
    }
    // An agent started this one, to talk to the app that is open. Those that Kalka 0.3.2 was added to still ask for the
    // script it had there, now that this app is in its place.
    if std::env::args().nth(1).is_some_and(|a| a == "--mcp" || a.replace('\\', "/").ends_with("/dist/mcp/stdio.js")) {
        let done = kalka_sys::own_folder().map(|f| kalka_agent::bridge(&f, std::io::stdin().lock(), std::io::stdout()));
        std::process::exit(matches!(done, Some(Ok(()))).then_some(0).unwrap_or(1))
    }
    if let Some(done) = kalka_app::without_window(&std::env::args().skip(1).collect::<Vec<_>>()) {
        std::process::exit(done)
    }
    let files: Vec<String> = std::env::args().skip(1).filter(|a| !a.starts_with('-')).collect();
    let plays = std::env::args().nth(1).is_some_and(|a| a == kalka_app::PLAY);
    let options = kalka_ui::Options { size: (1440.0, 900.0), min: (900.0, 560.0), own_bar: !plays, clipboard: Box::new(kalka_sys::Board::new()) };
    // The preview in a window of its own: it plays what the app that started it sends.
    if plays {
        let done = kalka_ui::run(options, |wake| Player::new(std::io::stdin(), Arc::new(move || wake.wake())));
        std::process::exit(done.is_err().into())
    }
    let done = kalka_ui::run(options, move |wake| {
        let mut k = Kalka::new(Arc::new(move || wake.wake()));
        // An address wants the app as it will be, a document is shown from the start.
        let (links, files): (Vec<&String>, Vec<&String>) = files.iter().partition(|f| f.contains("://"));
        files.iter().for_each(|f| k.open(Path::new(f)));
        k.start();
        links.iter().for_each(|l| k.hand(l));
        k
    });
    if let Err(e) = done {
        kalka_app::cannot_open(&e);
        std::process::exit(1)
    }
}
