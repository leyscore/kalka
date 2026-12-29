// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! A page of the web, or a piece of HTML, as a document. It keeps its own HTML and CSS: the artboard is
//! the page as it was written, and what is read here is only made to stand in a design. Nothing runs, and
//! once here it asks the web for nothing.
//!
//! Pages come from strangers. Our engine runs no script; a page made by scripts goes through
//! `kalka-live` when this computer can, else what its HTML says without them is shown.
mod address;
mod css;
mod design;
mod far;
mod file;
mod get;
mod page;

use kalka_doc::Doc;
use kalka_files::{Added, Bad, Folder};
use kalka_net::Error;
pub use design::{Design, from_design, is_design, scripts_of, scripts_ran};
pub use far::{Brought, Font, Place, bring, covers, places, sites};
pub use file::{from_file, from_picture, is_picture, opens_wide};
use std::fmt;
use std::path::Path;
use std::sync::mpsc::channel;

/// What was at an address.
pub enum Found {
    Page(Doc, Folder, Added),
    /// A file for another reader, by its name.
    File(String, Vec<u8>),
}

/// Why nothing came. The words are shown, translated: they are whole sentences, and never the address.
#[derive(Debug)]
pub enum Why {
    Address,
    Net(Error),
    Empty,
    /// The pages of a design project are made by scripts, and this computer has nothing to run them.
    NoWebView,
    NoDesign,
    Bad(Bad),
}

impl Why {
    pub fn words(&self) -> &'static str {
        match self {
            Why::Address => "Enter a full link that starts with https:// or http://.",
            Why::Net(Error::Status(..)) => "The site has no page at this link, or keeps it closed.",
            Why::Net(Error::Late(_)) => "The site took too long to answer.",
            Why::Net(Error::TooBig(_)) => "This page is too large.",
            Why::Net(Error::Unsure(..)) => "This site cannot prove that it is the one it says.",
            Why::Net(_) => "Kalka could not reach this link. Check the address and your connection.",
            Why::Empty => "This page has nothing to show.",
            Why::NoWebView => "Its screens are made by scripts, and Kalka could not use this computer’s web view to run them.",
            Why::NoDesign => "There is no Claude Design project in it: no canvas.json and no .dc.html file.",
            Why::Bad(_) => "This page could not be read.",
        }
    }
}
impl fmt::Display for Why {
    fn fmt(&self, f: &mut fmt::Formatter) -> fmt::Result {
        f.write_str(self.words())
    }
}

/// What is at an address a person typed. It waits for the site: call it from a thread of its own.
/// `live` is the program that runs the scripts of a page, when there is one.
pub fn from_address(typed: &str, live: Option<&Path>) -> Result<Found, Why> {
    at(typed, live, false)
}
/// The same for a page of a site the person connected, whose elements say where they come from
/// (`kalka_sites::model::FROM`): that stays on the layers. A stranger's page is never read this way.
pub fn from_site(address: &str, live: Option<&Path>) -> Result<Found, Why> {
    at(address, live, true)
}
/// A page of such a site that came another way, already marked: `address` is where what it names is found.
pub fn from_marked(html: &str, address: &str) -> Result<(Doc, Folder, Added), Why> {
    let url = address::typed(address).ok_or(Why::Address)?;
    let site = get::Site::new(address::is_here(address::host(&url)));
    let name = address::name_of(&url);
    open(html.into(), url, name, css::Came::new(), web(site), true, page::WINDOW)
}
/// Whether what a person or a program typed is of this computer itself.
pub fn is_of_here(typed: &str) -> bool {
    address::typed(typed).is_some_and(|u| address::is_here(address::host(&u)))
}
fn at(typed: &str, live: Option<&Path>, marks: bool) -> Result<Found, Why> {
    let url = address::typed(typed).ok_or(Why::Address)?;
    let here = address::is_here(address::host(&url));
    let site = get::Site::new(here);
    let got = site.page(&url).map_err(Why::Net)?;
    if !is_page(&got.kind, &got.bytes) {
        return Ok(Found::File(address::file_name(&got.address), got.bytes));
    }
    let name = address::name_of(&got.address);
    if let Some(p) = live.and_then(|l| run(l, &got.address, here)) {
        let came = p.files.into_iter().filter_map(|f| Some((address::join(&f.address, &f.address)?, f.bytes))).collect();
        let base = if p.base.is_empty() { p.address } else { p.base };
        if let Ok((d, f, a)) = open(p.html, base, name.clone(), came, web(get::Site::new(here)), marks, page::WINDOW) {
            return Ok(Found::Page(d, f, a));
        }
    }
    let html = words(&got.bytes, &got.kind);
    open(html, got.address, name, css::Came::new(), web(site), marks, page::WINDOW).map(|(d, f, a)| Found::Page(d, f, a))
}

/// Layers of a piece of HTML that a person pasted. What it names on the web comes with it.
pub fn from_html(html: &str, name: &str) -> Result<(Doc, Folder, Added), Why> {
    open(html.into(), "about:blank".into(), name.into(), css::Came::new(), web(get::Site::new(false)), false, page::WINDOW)
}

/// The pictures at these addresses, each with its own. Only what is out on the web is asked, and what a
/// site answers in the place of a picture, a page to sign in for one, is left out.
pub fn pictures(want: Vec<String>) -> Vec<(String, Vec<u8>)> {
    let mut came = get::Site::new(false).all(want);
    came.retain(|(_, b)| !is_page("", b) && (b.starts_with(b"\x89PNG") || !kalka_files::asset_path(b).ends_with(".png")));
    came
}

/// What gives the files a page asks for, by their addresses.
type Get = Box<dyn FnMut(Vec<String>) -> Vec<(String, Vec<u8>)> + Send>;
fn web(mut site: get::Site) -> Get {
    Box::new(move |want| site.all(want))
}

fn open(html: String, base: String, name: String, came: css::Came, mut get: Get, marks: bool, window: (f32, f32)) -> Result<(Doc, Folder, Added), Why> {
    deep(move || page::document(page::Source { html: &html, base: &base, name: &name, came, size: None, window, mark: String::new(), look: String::new(), marks }, &mut *get).ok_or(Why::Empty)?.map_err(Why::Bad))
}

/// The engine goes down a page as deep as it is: it needs a thread made for it.
fn deep<T: Send + 'static>(read: impl FnOnce() -> Result<T, Why> + Send + 'static) -> Result<T, Why> {
    let done = kalka_here::thread::Builder::new().name("web page".into()).stack_size(moteur::STACK).spawn(read).ok().and_then(|t| t.join().ok());
    done.unwrap_or_else(|| Err(Why::Bad(Bad("The page could not be laid out.".into()))))
}

/// The page as its scripts made it. `None` when it could not be: the HTML alone is still there.
fn run(program: &Path, address: &str, here: bool) -> Option<kalka_live::Page> {
    let (tell, told) = channel();
    let ask = kalka_live::Ask { address: address.into(), width: page::WINDOW.0 as u32, height: page::WINDOW.1 as u32, typed: here, calm: false };
    let _run = kalka_live::read(program, &ask, move |e| {
        let _ = tell.send(e);
    })
    .ok()?;
    told.into_iter().find_map(|e| match e {
        kalka_live::Event::Page(p) => Some(Some(*p)),
        kalka_live::Event::Failed(_) => Some(None),
        _ => None,
    })?
}

fn is_page(kind: &str, bytes: &[u8]) -> bool {
    let head = String::from_utf8_lossy(&bytes[..bytes.len().min(512)]).trim_start_matches('\u{feff}').trim_start().to_ascii_lowercase();
    kind.contains("html") || head.starts_with("<!doctype html") || head.starts_with("<html")
}

/// The words of a page in the letters it says it is written in.
fn words(bytes: &[u8], kind: &str) -> String {
    let named = |s: &str| {
        let at = s.find("charset=")? + 8;
        let n = s[at..].trim_start_matches(['"', '\'']);
        encoding_rs::Encoding::for_label(n[..n.find(|c: char| !c.is_ascii_alphanumeric() && !matches!(c, '-' | '_' | ':')).unwrap_or(n.len())].as_bytes())
    };
    let head = String::from_utf8_lossy(&bytes[..bytes.len().min(2048)]).to_ascii_lowercase();
    let letters = named(kind).or_else(|| named(&head)).unwrap_or(encoding_rs::UTF_8);
    letters.decode(bytes).0.into_owned()
}

#[cfg(test)]
mod tests;
