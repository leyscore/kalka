// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The interface's words. They are written in English where they are shown, `t("Pages")`, and found in
//! the person's language here. What a person wrote (a layer's name, a file's) never goes through `t`.
//!
//! Each part has a file of its own in `words/`: a line for each words, in the order of [`LANGUAGES`],
//! with ` | ` between two. Adding a file is adding it to `FILES`.
use std::cell::Cell;
use std::collections::HashMap;
use std::sync::OnceLock;

/// Each named in its own language, which someone lost in another one can read.
pub const LANGUAGES: [(&str, &str); 9] =
    [("en", "English"), ("de", "Deutsch"), ("es", "Español"), ("fr", "Français"), ("it", "Italiano"), ("ja", "日本語"), ("pl", "Polski"), ("ru", "Русский"), ("zh", "中文")];

const FILES: &[&str] = &[
    include_str!("../words/interface.txt"),
    include_str!("../words/files.txt"),
    include_str!("../words/folder.txt"),
    include_str!("../words/fill.txt"),
    include_str!("../words/design.txt"),
    include_str!("../words/space.txt"),
    include_str!("../words/settings.txt"),
    include_str!("../words/prototype.txt"),
    include_str!("../words/people.txt"),
    include_str!("../words/code.txt"),
    include_str!("../words/products.txt"),
    include_str!("../words/parts.txt"),
    include_str!("../words/home.txt"),
    include_str!("../words/welcome.txt"),
    include_str!("../words/agent.txt"),
    include_str!("../words/draw.txt"),
    include_str!("../words/voice.txt"),
    include_str!("../words/build.txt"),
    include_str!("../words/why.txt"),
];

thread_local! {
    /// The place in `LANGUAGES` of the one spoken. Words are only asked for on the window's thread.
    static NOW: Cell<usize> = const { Cell::new(0) };
}

#[cfg(test)]
thread_local! {
    /// What was asked for in another language than English and is not there.
    pub(crate) static MISSED: std::cell::RefCell<std::collections::BTreeSet<&'static str>> = Default::default();
}

/// The language a code like `fr`, `fr-CA` or `fr_FR.UTF-8` asks for; English for one that is not there.
fn place(code: &str) -> usize {
    let code = code.split(['-', '_', '.', '@']).next().unwrap_or_default().to_lowercase();
    LANGUAGES.iter().position(|l| l.0 == code).unwrap_or(0)
}
/// Says every word in this language from now on. `true` when it was another one.
pub(crate) fn speak(code: &str) -> bool {
    let to = place(code);
    NOW.replace(to) != to
}

/// The code of the one spoken.
pub fn tongue() -> &'static str {
    LANGUAGES[NOW.get()].0
}
/// The place in [`LANGUAGES`] of the one spoken.
pub(crate) fn now() -> usize {
    NOW.get()
}

fn lines() -> impl Iterator<Item = &'static str> {
    FILES.iter().flat_map(|f| f.lines()).filter(|l| !l.is_empty() && !l.starts_with('#'))
}
fn table() -> &'static HashMap<&'static str, [&'static str; 8]> {
    static TABLE: OnceLock<HashMap<&'static str, [&'static str; 8]>> = OnceLock::new();
    TABLE.get_or_init(|| {
        let read = |l: &'static str| {
            let (english, rest) = l.split_once(" | ")?;
            let mut all = [english; 8];
            all.iter_mut().zip(rest.split(" | ")).for_each(|(a, b)| *a = b);
            Some((english, all))
        };
        lines().filter_map(read).collect()
    })
}

/// These words in the language of the interface.
pub fn t(english: &'static str) -> &'static str {
    match NOW.get() {
        0 => english,
        n => match table().get(english) {
            Some(all) => all[n - 1],
            None => {
                #[cfg(test)]
                MISSED.with_borrow_mut(|m| m.insert(english));
                english
            }
        },
    }
}
/// A sentence another crate made, in the language of the interface when it is one of ours.
pub fn told(english: &str) -> &str {
    let n = NOW.get();
    table().get(english).filter(|_| n > 0).map_or(english, |all| all[n - 1])
}
/// The same for a sentence that says why something failed, and may have a name or a number in it: "a.b cannot be
/// reached." is found under "{0} cannot be reached.", and what is in the place of `{0}` is told too.
pub fn why(english: &str) -> String {
    let n = NOW.get();
    if n == 0 || table().contains_key(english) {
        return told(english).into();
    }
    let best = holed().iter().filter_map(|(key, long)| Some((*long, *key, filled(key, english)?))).max_by_key(|(long, _, with)| (*long, with.len()));
    let Some((_, key, with)) = best else { return english.into() };
    let with: Vec<String> = with.into_iter().map(why).collect();
    let with: Vec<&dyn std::fmt::Display> = with.iter().map(|w| w as _).collect();
    say(key, &with)
}
/// The sentences with a place for something, and how much of each is its own: too little would be found anywhere.
fn holed() -> &'static [(&'static str, usize)] {
    static ALL: OnceLock<Vec<(&'static str, usize)>> = OnceLock::new();
    ALL.get_or_init(|| {
        let own = |k: &str| k.split(['{', '}']).step_by(2).flat_map(str::chars).filter(|c| c.is_alphabetic()).count();
        table().keys().filter(|k| k.contains('{')).map(|k| (*k, own(k))).filter(|k| k.1 >= 10).collect()
    })
}
/// What stands in the places of `key` for it to say `words`, the place of `{0}` first.
fn filled<'a>(key: &str, words: &'a str) -> Option<Vec<&'a str>> {
    let mut parts = key.split(['{', '}']);
    let mut rest = words.strip_prefix(parts.next()?)?;
    let mut with = vec![];
    while let (Some(n), Some(after)) = (parts.next(), parts.next()) {
        // The last piece ends the sentence; the others are where they are first met.
        let last = parts.clone().next().is_none();
        let at = if after.is_empty() || last { rest.ends_with(after).then(|| rest.len() - after.len()) } else { rest.find(after) }?;
        with.push((n.parse::<usize>().ok()?, &rest[..at]));
        rest = &rest[at + after.len()..]
    }
    with.sort_by_key(|w| w.0);
    (rest.is_empty() && with.iter().enumerate().all(|(i, w)| w.0 == i && !w.1.is_empty())).then(|| with.into_iter().map(|w| w.1).collect())
}
/// Words with something in them: `say("{0} of {1}", &[&3, &5])`. Each language puts it where it goes.
pub fn say(english: &'static str, with: &[&dyn std::fmt::Display]) -> String {
    let mut out = String::new();
    let mut rest = t(english);
    while let Some(i) = rest.find('{') {
        out.push_str(&rest[..i]);
        let end = rest[i..].find('}').map_or(rest.len(), |e| i + e + 1);
        match rest[i + 1..end].trim_end_matches('}').parse::<usize>().ok().and_then(|n| with.get(n)) {
            Some(w) => out.push_str(&w.to_string()),
            None => out.push_str(&rest[i..end]),
        }
        rest = &rest[end..]
    }
    out + rest
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::commands::{Entry, MENUS, TOOLS};

    #[test]
    fn a_reason_is_told_whatever_is_in_it() {
        speak("fr");
        assert_eq!(why("a.b takes too long to answer."), say("{0} takes too long to answer.", &[&"a.b"]));
        assert_ne!(why("a.b takes too long to answer."), "a.b takes too long to answer.");
        assert_eq!(why("Nobody wrote this."), "Nobody wrote this.");
        assert_eq!(filled("{1} of {0}!", "a of b!"), Some(vec!["b", "a"]));
        assert_eq!((filled("{0} of {1}", "a of "), filled("{0} of {1}", "a on b")), (None, None));
        speak("en");
    }

    #[test]
    fn every_line_has_every_language() {
        let mut seen = std::collections::HashSet::new();
        for l in lines() {
            let all: Vec<&str> = l.split(" | ").collect();
            assert_eq!(all.len(), LANGUAGES.len(), "{l}");
            assert!(seen.insert(all[0]), "{} is there twice", all[0]);
            for w in &all {
                assert!(!w.is_empty() && w.trim() == *w && !w.contains('·'), "{l}");
                assert_eq!(w.ends_with('…'), all[0].ends_with('…'), "{l}");
                (0..3).for_each(|n| assert_eq!(w.matches(&format!("{{{n}}}")).count(), all[0].matches(&format!("{{{n}}}")).count(), "{l}"))
            }
        }
    }

    #[test]
    fn a_language_is_spoken_until_another_one_is() {
        assert_eq!((place("fr-CA"), place("zh_CN.UTF-8"), place("C"), place("")), (3, 8, 0, 0));
        assert!(speak("fr") && !speak("fr"));
        assert_eq!((t("Pages"), t("Layers"), t("Never written")), ("Pages", "Calques", "Never written"));
        assert_eq!(say("{0} of {1}", &[&"{1}", &5]), "{1} sur 5");
        speak("ja");
        assert_eq!(say("{0} of {1}", &[&3, &5]), "5 件中 3");
        speak("en");
        assert_eq!(t("Layers"), "Layers")
    }

    /// What the crates below this one say to the person when something fails. What they say to an agent stays in
    /// English: it is not in these files, or it is in `TO_AGENTS` or `MAKES`.
    #[test]
    fn why_it_failed_is_told_in_every_language() {
        const FROM: &[&str] = &["net/src/error", "sys/src/keys", "files/src/lib", "files/src/place", "files/src/rescue", "files/src/zip", "chat/src/claude", "chat/src/codex", "chat/src/gemini", "chat/src/pi", "chat/src/speech/mod", "chat/src/speech/messages", "fig/src/lib", "fig/src/kiwi", "fig/src/record", "pen/src/lib", "sketch/src/lib", "xd/src/lib", "penpot/src/lib", "web/src/lib", "export/src/lib", "export/src/shot", "parts/src/library/file", "parts/src/library/shelf", "versions/src/git", "versions/src/kept", "live/src/run", "renew/src/lib"];
        const TO_AGENTS: &[&str] = &["Go on.", "Not here."];
        let mut left = vec![];
        speak("fr");
        for from in FROM {
            let all = kalka_here::fs::read_to_string(std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join(format!("../{from}.rs"))).unwrap();
            for line in all.split("#[cfg(test)]").next().unwrap().lines().filter(|l| !l.trim_start().starts_with("//") && !l.starts_with("const MAKES")) {
                for w in line.split('"').skip(1).step_by(2) {
                    // A sentence, with something in its places.
                    let mut filled = String::new();
                    for (i, part) in w.split(['{', '}']).enumerate() {
                        filled.push_str(if i % 2 == 0 { part } else { "x" })
                    }
                    let is_one = w.starts_with(|c: char| c.is_uppercase() || c == '{') && w.contains(' ') && (w.ends_with('.') || w.ends_with(": {e}") || w.ends_with(": {why}"));
                    if is_one && !TO_AGENTS.contains(&w) && why(&filled) == filled {
                        left.push(format!("{from}: {w}"))
                    }
                }
            }
        }
        speak("en");
        assert!(left.is_empty(), "no translation in crates/app/words/why.txt for {left:#?}")
    }

    /// Every strip of segments with words, and the narrowest place it is shown in.
    const STRIPS: &[(f32, &[&str])] = &[
        (238.0, &["Entrance", "Loop", "Exit"]),
        (230.0, &["Whole text", "Words", "Letters"]),
        (274.0, &["This page", "All pages"]),
        (292.0, &["Miter", "Round", "Bevel"]),
        (255.0, &["This button", "All the buttons"]),
        (255.0, &["This title", "All the titles"]),
        (255.0, &["This text", "All the texts"]),
        (255.0, &["This image", "All the images"]),
        (255.0, &["This one", "All like it"]),
        (255.0, &["On a copy", "Online"]),
        (255.0, &["Not yet online", "Online"]),
        (172.0, &["Light", "Dark"]),
        (230.0, &["Look only", "Draw"]),
        (416.0, &["When a frame is ready", "Every day", "On request"]),
        (356.0, &["Take the new values", "Keep mine"]),
        (356.0, &["Remote (URL)", "Local (command)"]),
        (356.0, &["None", "Token", "Sign in"]),
        (356.0, &["None", "Environment"]),
        (308.0, &["Administrator", "Editor", "Viewer"]),
        (312.0, &["Can edit", "Can view"]),
        (255.0, &["Google", "Shared link", "Tab"]),
        (255.0, &["File", "Clipboard"]),
        (255.0, &["Light file", "Sharp", "Highest"]),
        // As wide as their words.
        (0.0, &["Today", "7 days", "30 days"]),
        (0.0, &["All", "Errors and warnings"]),
        (0.0, &["Side by side", "Stacked"]),
    ];
    struct Strip(f32, &'static [&'static str]);
    impl kalka_ui::App for Strip {
        type Msg = ();
        fn view<'a>(&'a self, ui: &mut kalka_ui::Ui<'a, ()>) {
            let place = if self.0 > 0.0 { kalka_ui::bx().w(self.0 + 4.0) } else { kalka_ui::bx() };
            ui.row("place", place, |ui| _ = ui.segments("strip", |ui| self.1.iter().for_each(|w| _ = ui.segment(w, t(w), false, ()).tip(*w, ""))));
        }
        fn update(&mut self, _: (), _: &mut kalka_ui::Cx) {}
    }

    /// No word is cut nor touches the side of its segment, and all have the same margin.
    #[test]
    fn segments_keep_their_margin_in_every_language() {
        let mut tight = vec![];
        for (code, _) in LANGUAGES {
            speak(code);
            for (wide, all) in STRIPS {
                let mut h = kalka_ui::Harness::new(Strip(*wide, all), 600.0, 100.0);
                h.frame();
                let airs: Vec<f32> = all.iter().map(|w| h.tipped(w).unwrap().w - h.find(t(w)).unwrap().w).collect();
                assert!(airs.iter().all(|a| (a - airs[0]).abs() < 0.1), "{code} {all:?} {airs:?}");
                if airs[0] < 16.0 {
                    tight.push((code, all, airs[0]))
                }
            }
        }
        speak("en");
        assert!(tight.is_empty(), "{tight:#?}")
    }

    /// The parts whose words are only in English for now. Each part takes its files away from here.
    const NOT_YET: &[&str] = &["stage.rs"];

    /// Every command, and every `t("…")` and `say("…")` of the sources.
    #[test]
    fn nothing_is_left_in_english() {
        fn menu(entries: &'static [Entry], out: &mut Vec<String>) {
            for e in entries {
                match e {
                    Entry::Do(l) => out.push(l.words.into()),
                    Entry::Rule => {}
                    Entry::Sub(words, v) => {
                        out.push((*words).into());
                        menu(v, out)
                    }
                }
            }
        }
        fn read(folder: &std::path::Path, out: &mut Vec<String>) {
            for f in kalka_here::fs::read_dir(folder).unwrap().map(|f| f.unwrap()) {
                let name = f.file_name().to_string_lossy().into_owned();
                if NOT_YET.contains(&name.as_str()) || name == "words.rs" {
                    continue;
                }
                if kalka_here::is_dir(&f.path()) {
                    read(&f.path(), out);
                    continue;
                }
                if !name.ends_with(".rs") || name == "tests.rs" {
                    continue;
                }
                let all = kalka_here::fs::read_to_string(f.path()).unwrap();
                let code = all.split("#[cfg(test)]").next().unwrap();
                for start in ["t(\"", "say(\""] {
                    for (i, _) in code.match_indices(start) {
                        let before = code[..i].chars().next_back().unwrap_or(' ');
                        if !before.is_alphanumeric() && before != '_' && before != '.' {
                            out.push(code[i + start.len()..].split('"').next().unwrap().into())
                        }
                    }
                }
            }
        }
        let mut all = vec![];
        for (words, v) in MENUS {
            all.push((*words).into());
            menu(v, &mut all)
        }
        all.extend(TOOLS.iter().flat_map(|g| *g).map(|t| t.1.words.to_string()));
        read(&std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("src"), &mut all);
        let own = |w: &str| LANGUAGES.iter().any(|l| l.1 == w) || ["PNG", "SVG", "PDF", "PPTX", ".fig", "1x", "2x", "Astro", "React", "Shopify", "WordPress"].contains(&w);
        all.retain(|w| !own(w) && !table().contains_key(w.as_str()));
        all.sort();
        all.dedup();
        assert!(all.is_empty(), "no translation in crates/app/words for {all:#?}")
    }
}
