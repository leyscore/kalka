// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The libraries of this computer: a folder each, with a file for each version.
use super::{Info, Version, file, is_id};
use kalka_files::Bad;
use std::path::{Path, PathBuf};

pub struct Shelf {
    dir: PathBuf,
}
impl Shelf {
    pub fn new(dir: impl Into<PathBuf>) -> Shelf {
        Shelf { dir: dir.into() }
    }
    fn place(&self, library: &str, id: &str) -> Option<PathBuf> {
        (is_id(library) && is_id(id)).then(|| self.dir.join(library).join(format!("{id}.kalka")))
    }

    /// The versions of each library, the newest first; libraries by their names.
    pub fn libraries(&self) -> Vec<Vec<Info>> {
        let mut out: Vec<Vec<Info>> = names(&self.dir).iter().map(|l| self.versions(l)).filter(|v| !v.is_empty()).collect();
        out.sort_by_key(|v| (v[0].name.to_lowercase(), v[0].library.clone()));
        out
    }
    /// The versions of a library, the newest first.
    pub fn versions(&self, library: &str) -> Vec<Info> {
        if !is_id(library) {
            return vec![];
        }
        let dir = self.dir.join(library);
        let mut all: Vec<Info> = names(&dir).iter().filter(|n| n.ends_with(".kalka")).filter_map(|n| file::info(&dir.join(n))).filter(|i| i.library == library).collect();
        // Two of the same second go by which one follows the other.
        all.sort_by_key(|i| std::cmp::Reverse(i.at));
        for i in 1..all.len() {
            let mut k = i;
            while k > 0 && all[k - 1].at == all[k].at && all[k].previous == all[k - 1].id {
                all.swap(k - 1, k);
                k -= 1
            }
        }
        all
    }
    pub fn get(&self, library: &str, id: &str) -> Result<Version, Bad> {
        file::read(&self.place(library, id).ok_or_else(|| Bad("This library has no such version.".into()))?)
    }
    /// Whether it has a version.
    pub fn has(&self, library: &str, id: &str) -> bool {
        self.place(library, id).is_some_and(|p| kalka_here::is_file(&p))
    }
    /// The file of a version, to send it as it is.
    pub fn bytes(&self, library: &str, id: &str) -> Result<Vec<u8>, Bad> {
        let from = self.place(library, id).ok_or_else(|| Bad("This library has no such version.".into()))?;
        kalka_here::fs::read(from).map_err(|e| Bad(format!("The library could not be read: {e}")))
    }
    /// Keeps a version, made here or received.
    pub fn put(&self, v: &Version) -> Result<(), Bad> {
        let to = self.place(&v.info.library, &v.info.id).ok_or_else(|| Bad("This library has a name that cannot be kept.".into()))?;
        // A version never changes.
        if kalka_here::exists(&to) {
            return Ok(());
        }
        kalka_here::fs::create_dir_all(to.parent().expect("a file in a folder")).map_err(|e| Bad(format!("The library could not be kept: {e}")))?;
        file::write(v, &to)
    }
}
fn names(dir: &Path) -> Vec<String> {
    kalka_here::fs::read_dir(dir).into_iter().flatten().flatten().filter_map(|e| e.file_name().into_string().ok()).collect()
}
