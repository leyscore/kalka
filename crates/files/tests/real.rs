// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! A folder of the official app goes through this one without a change. `KALKA_DOCS` lists folders,
//! separated by `:`; without it there is nothing to look at.
#[test]
fn official_documents_come_back_the_same() {
    for dir in std::env::var("KALKA_DOCS").unwrap_or_default().split(':').filter(|s| !s.is_empty()) {
        let dir = std::path::Path::new(dir);
        let (d, _) = kalka_files::open(dir).unwrap();
        for (i, p) in d.pages().iter().enumerate() {
            let (old, new) = (std::fs::read_to_string(dir.join(&p.file)).unwrap(), d.write_page(i));
            if let Some((n, (a, b))) = old.lines().zip(new.lines()).enumerate().find(|(_, (a, b))| a != b) {
                let at = a.bytes().zip(b.bytes()).position(|(x, y)| x != y).unwrap_or(0).saturating_sub(40);
                panic!("{} line {}:\n{}\n{}", p.file, n + 1, a.get(at..(at + 160).min(a.len())).unwrap_or(a), b.get(at..(at + 160).min(b.len())).unwrap_or(b))
            }
            assert_eq!(old.lines().count(), new.lines().count());
        }
    }
}
