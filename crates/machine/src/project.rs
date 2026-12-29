// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Brings a project of GitHub in the room, with what it is made with, and opens it; or one that Kalka made of a design.
use kalka_net::Net;
use kalka_sites::far::{Bundle, Bytes, LOAD, Start};
use kalka_sites::github::{Github, Shared};
use kalka_sites::hub::Hub;
use kalka_sites::model::Platform;
use kalka_sites::{Trouble, code};
use std::path::{Component, Path, PathBuf};

/// Where a project is that Kalka made: the room has nothing else of it.
const MADE: &str = "made";

pub enum Opened {
    /// With the folder of the site.
    Ready(Box<dyn Platform>, PathBuf),
    Several(Vec<(String, String)>),
}

pub fn open(room: &Path, how: &Start) -> Result<Opened, Trouble> {
    let net = Net::new();
    if how.made {
        let at = room.join(MADE);
        if !at.is_dir() {
            return Err(Trouble::Refused("gone".into(), String::new()));
        }
        return Ok(Opened::Ready(Box::new(site(&net, &at, room)?), at));
    }
    let hub = match &how.api {
        Some(api) => Github::at(&net, api, &how.token),
        None => Github::new(&net, &how.token),
    };
    let r = hub.repo(&how.repo)?;
    let mut shared = Shared::open(hub, &r.name, how.branch.as_deref().unwrap_or(&r.branch), room)?;
    match shared.bring(false) {
        // What is here still opens: it is said when one sends.
        Err(Trouble::Refused(c, _)) if c == "conflict" => {}
        b => drop(b?),
    }
    let whole = shared.folder();
    let all = code::sites(&whole)?;
    if how.place.is_empty() && all.len() > 1 {
        return Ok(Opened::Several(all.into_iter().map(|s| (s.at, s.name)).collect()));
    }
    let part = if how.place.is_empty() { all.into_iter().next().map(|s| s.at).unwrap_or_default() } else { how.place.clone() };
    let at = if part.is_empty() { whole } else { whole.join(&part) };
    let p = site(&net, &at, room)?;
    Ok(Opened::Ready(Box::new(Hub::new(p, shared, &part, r.writes, room.join("offer.json"))), at))
}
/// The site of a folder, with what it is made with.
fn site(net: &Net, at: &Path, room: &Path) -> Result<code::Project, Trouble> {
    let node = kalka_sys::programs::find("node").ok_or(Trouble::Refused("node".into(), String::new()))?;
    let mut p = code::Project::new(net, at, &room.join("room"), &node)?;
    if p.needs_looks() {
        p.looks(Box::new(|address, _| look(address, false)))
    }
    // Nobody else would bring what it is made with. A first page says whether something lacks.
    if let Err(e) = p.open(None) {
        match e {
            Trouble::Refused(c, _) if c == "install" => p.install()?,
            // The site has a trouble of its own: that is said when one opens a page.
            _ => {}
        }
    }
    Ok(p)
}
/// Files of a project that Kalka makes, in a folder of the room. One that started takes no more of them.
pub fn put(room: &Path, files: Bundle) -> std::io::Result<()> {
    for (name, bytes) in files.0 {
        let part = Path::new(&name);
        if name.is_empty() || !part.components().all(|c| matches!(c, Component::Normal(_))) {
            return Err(std::io::ErrorKind::InvalidInput.into());
        }
        let to = room.join(MADE).join(part);
        to.parent().map_or(Ok(()), std::fs::create_dir_all)?;
        std::fs::write(to, bytes.0)?
    }
    Ok(())
}
/// The files of a project from the one of this number on, without what is brought or made again.
pub fn take(at: &Path, from: usize) -> std::io::Result<(Bundle, Option<usize>)> {
    let mut names = vec![];
    let mut left = vec![at.to_path_buf()];
    while let Some(folder) = left.pop() {
        for f in std::fs::read_dir(folder)?.flatten() {
            let kind = f.file_type()?;
            if kind.is_dir() && !crate::LEFT.iter().any(|l| f.file_name() == **l) {
                left.push(f.path())
            } else if kind.is_file() {
                names.push(f.path())
            }
        }
    }
    names.sort();
    let (mut out, mut size) = (Bundle::default(), 0);
    for (i, f) in names.iter().enumerate().skip(from) {
        let n = std::fs::metadata(f)?.len() as usize;
        if size > 0 && size + n > LOAD {
            return Ok((out, Some(i)));
        }
        size += n;
        let name = f.strip_prefix(at).unwrap_or(f).to_string_lossy().into_owned();
        out.0.push((name, Bytes(std::fs::read(f)?)))
    }
    Ok((out, None))
}
/// The page as its scripts make it.
pub fn look(address: &str, calm: bool) -> Result<String, Trouble> {
    let program = kalka_live::program().ok_or(Trouble::Said(String::new()))?;
    let (tell, told) = std::sync::mpsc::channel();
    let ask = kalka_live::Ask { address: address.into(), width: 1440, height: 900, typed: true, calm };
    let run = kalka_live::read(&program, &ask, move |e| {
        let _ = tell.send(e);
    });
    let _run = run.map_err(|_| Trouble::Said(String::new()))?;
    let page = told.into_iter().find_map(|e| match e {
        kalka_live::Event::Page(p) => Some(Some(p.html)),
        kalka_live::Event::Failed(_) => Some(None),
        _ => None,
    });
    page.flatten().ok_or(Trouble::Said(String::new()))
}
