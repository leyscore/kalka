// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The languages this computer can write down, and the files that know them. The names come from the Unicode CLDR.
use std::sync::OnceLock;

#[derive(Debug)]
pub struct Language {
    /// As the program that hears calls it.
    pub code: &'static str,
    /// The files that have it, the one to fetch first.
    pub files: Vec<&'static str>,
    /// In the order of [`crate::words::LANGUAGES`].
    names: Vec<&'static str>,
}
impl Language {
    /// Its name as it is written in a sentence.
    pub fn name(&self) -> &'static str {
        self.names.get(crate::words::now()).or(self.names.first()).unwrap_or(&self.code)
    }
    /// The same, alone.
    pub fn title(&self) -> String {
        let mut rest = self.name().chars();
        rest.next().map_or(String::new(), |c| c.to_uppercase().chain(rest).collect())
    }
}
pub fn all() -> &'static [Language] {
    static ALL: OnceLock<Vec<Language>> = OnceLock::new();
    ALL.get_or_init(|| {
        let one = |l: &'static str| {
            let mut parts = l.split(" | ");
            let (code, files) = (parts.next()?, parts.next()?);
            Some(Language { code, files: files.split(' ').collect(), names: parts.collect() })
        };
        lines(include_str!("languages.txt")).filter_map(one).collect()
    })
}
pub fn find(code: &str) -> Option<&'static Language> {
    all().iter().find(|l| l.code == code)
}
pub fn lines(of: &'static str) -> impl Iterator<Item = &'static str> {
    of.lines().filter(|l| !l.is_empty() && !l.starts_with('#'))
}

#[test]
fn each_language_has_its_file_and_its_names() {
    let files: Vec<&str> = lines(include_str!("files.txt")).filter_map(|l| l.split('.').next()).collect();
    for l in all() {
        assert!(l.names.len() == crate::words::LANGUAGES.len() && l.files.iter().all(|f| files.contains(f)), "{}", l.code)
    }
    assert!(crate::words::LANGUAGES.iter().all(|l| find(l.0).is_some()));
    assert_eq!(find("es").map(|l| (l.name(), l.title())), Some(("Spanish", "Spanish".into())))
}
