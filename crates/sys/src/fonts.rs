// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Where a system keeps its fonts.
use std::path::PathBuf;

/// The folders of fonts, those of everyone and those of the person: the same as the engine's, so that
/// what the panel proposes is what the canvas can show.
pub fn font_folders() -> Vec<PathBuf> {
    let home = |v: &str, rest: &str| std::env::var_os(v).map(|h| PathBuf::from(h).join(rest));
    let mut all: Vec<Option<PathBuf>> = vec![];
    if cfg!(target_os = "macos") {
        all.extend(["/System/Library/Fonts", "/Library/Fonts"].map(|p| Some(p.into())));
        all.push(home("HOME", "Library/Fonts"))
    } else if cfg!(windows) {
        all.push(home("WINDIR", "Fonts"));
        all.push(home("LOCALAPPDATA", "Microsoft/Windows/Fonts"))
    } else {
        all.extend(["/usr/share/fonts", "/usr/local/share/fonts"].map(|p| Some(p.into())));
        all.push(home("HOME", ".fonts"));
        all.push(home("HOME", ".local/share/fonts"))
    }
    all.into_iter().flatten().collect()
}
