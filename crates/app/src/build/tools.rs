// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The tools a site can be made with, and the way in to each. All of it waits: from a thread of its own.
use crate::secrets::Secrets;
use crate::services::{Reach, Services, why as refusal};
use crate::t;
use crate::files::Files;
use kalka_doc::{Doc, Id};
use kalka_net::{End, Net, Refusal, sign_in};
use kalka_prefs::Website;
use kalka_sites::github::{self, Github};
use kalka_sites::far::{self, Far, Start};
use kalka_sites::headless::{self, Headless};
use kalka_sites::hub::Hub;
use kalka_sites::model::{Cannot, Page, Platform};
use kalka_sites::shopify::{self, Key, Shopify};
use kalka_sites::webflow::{self, Webflow};
use kalka_sites::wordpress::{Found, WordPress, find};
use kalka_sites::{Mcp, Trouble, code};
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

/// A site that is open: several threads ask it something, one after the other.
pub type Shared = Arc<Mutex<Box<dyn Platform>>>;

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Tool {
    WordPress,
    Shopify,
    Webflow,
    Wix,
    Squarespace,
    Storyblok,
    Contentful,
    Sanity,
    /// A project whose code is there, as those of Lovable, v0 and Bolt can be.
    Github,
    Folder,
}
impl Tool {
    pub const ALL: [Tool; 10] = [Tool::WordPress, Tool::Shopify, Tool::Webflow, Tool::Wix, Tool::Squarespace, Tool::Storyblok, Tool::Contentful, Tool::Sanity, Tool::Github, Tool::Folder];
    /// Those one can connect now. The others are kept: a site that was opened with one still opens, and a word here
    /// brings it back once it was tried for real.
    pub const OFFERED: [Tool; 4] = [Tool::WordPress, Tool::Webflow, Tool::Shopify, Tool::Github];
    /// It can be opened from here: a page of a browser sees no folder of the computer.
    pub fn opens(self) -> bool {
        !(kalka_here::BROWSER && self == Tool::Folder)
    }
    pub fn word(self) -> &'static str {
        match self {
            Tool::WordPress => "wordpress",
            Tool::Shopify => "shopify",
            Tool::Webflow => "webflow",
            Tool::Wix => "wix",
            Tool::Squarespace => "squarespace",
            Tool::Storyblok => "storyblok",
            Tool::Contentful => "contentful",
            Tool::Sanity => "sanity",
            Tool::Github => "github",
            Tool::Folder => "folder",
        }
    }
    pub fn of(word: &str) -> Option<Tool> {
        Tool::ALL.into_iter().find(|t| t.word() == word)
    }
    /// As its makers write it.
    pub fn name(self) -> &'static str {
        match self {
            Tool::WordPress => "WordPress",
            Tool::Shopify => "Shopify",
            Tool::Webflow => "Webflow",
            Tool::Wix => "Wix",
            Tool::Squarespace => "Squarespace",
            Tool::Storyblok => "Storyblok",
            Tool::Contentful => "Contentful",
            Tool::Sanity => "Sanity",
            Tool::Github => "GitHub",
            Tool::Folder => t("A folder"),
        }
    }
    /// One opens it by signing in, in the browser.
    pub fn signs_in(self) -> bool {
        matches!(self, Tool::WordPress | Tool::Webflow)
    }
    /// Its code is on this computer.
    pub fn is_code(self) -> bool {
        matches!(self, Tool::Github | Tool::Folder)
    }
    /// The page where a person makes the key it takes.
    pub fn keys_at(self) -> &'static str {
        match self {
            Tool::Shopify => "https://dev.shopify.com/dashboard",
            Tool::Wix => "https://manage.wix.com/account/api-keys",
            Tool::Squarespace => "https://account.squarespace.com",
            Tool::Storyblok => "https://app.storyblok.com/#/me/account?tab=token",
            Tool::Contentful => "https://app.contentful.com/account/profile/cma_tokens",
            Tool::Sanity => "https://www.sanity.io/manage",
            Tool::Github => "https://github.com/settings/personal-access-tokens/new?name=Kalka&description=Kalka",
            Tool::WordPress | Tool::Webflow | Tool::Folder => "",
        }
    }
}

/// Why a site did not open.
pub enum Fail {
    /// Words of ours: they are put in the person's language on the window's thread.
    Said(&'static str),
    Trouble(Trouble),
    SignIn(Refusal),
    /// What the computer says.
    Computer(String),
    /// A WordPress without the plugin: the page of the site that adds one.
    NoPlugin(String),
    /// The session is over: one signs in again.
    Over,
    /// The libraries of the project are not installed.
    Install,
    /// The tool does not take this key.
    Keys(Tool),
}
impl From<Trouble> for Fail {
    fn from(e: Trouble) -> Fail {
        match e {
            Trouble::Over => Fail::Over,
            Trouble::Refused(c, _) if c == "install" => Fail::Install,
            e => Fail::Trouble(e),
        }
    }
}
/// The words for one that takes nothing of the person but to read them.
pub fn said(f: Fail) -> String {
    match f {
        Fail::Said(w) => t(w).into(),
        Fail::Trouble(e) => why(e),
        Fail::SignIn(r) => refusal(r),
        Fail::Computer(s) => crate::words::why(&s),
        Fail::NoPlugin(_) => t("This WordPress has no Kalka plugin yet.").into(),
        Fail::Over => why(Trouble::Over),
        Fail::Keys(Tool::Shopify) => t("Shopify does not take these keys. See that the app is installed on this shop, and that both belong to the same organization.").into(),
        Fail::Keys(tool) => crate::words::say("{0} does not take this key. See that it was copied whole, and that it is still good.", &[&tool.name()]),
        Fail::Install => t("The libraries of this project are not installed yet.").into(),
    }
}

/// What went wrong, in words that say what to do.
pub fn why(e: Trouble) -> String {
    match e {
        Trouble::NoShop => t("There is no site Kalka knows here.").into(),
        Trouble::Over => t("Sign in again: this server ended your session.").into(),
        Trouble::Net(kalka_net::Error::Away(host)) => crate::words::say("{0} cannot be reached. Check the address and your connection.", &[&host]),
        Trouble::Net(kalka_net::Error::Late(host)) => crate::words::say("{0} takes too long to answer.", &[&host]),
        Trouble::Net(e) => crate::words::why(&e.to_string()),
        Trouble::Said(s) if s.is_empty() => t("The service gave no answer. Try again in a moment.").into(),
        Trouble::Said(s) => s,
        Trouble::Refused(code, words) => match code.as_str() {
            "version" | "conflict" => t("Someone changed this on the site meanwhile. Open the page again to start from what is there.").into(),
            "rights" => t("Your account on this site may not do this.").into(),
            "locked" => t("This is locked on the site.").into(),
            "hidden" => t("An administrator of the site has hidden this from Kalka.").into(),
            "busy" => t("Someone is working on this page on the site. Try again when they are done.").into(),
            "gone" => t("This is no longer on the site.").into(),
            "closed" => t("This shop is closed at Shopify.").into(),
            "password" => t("Your site is behind a password: Kalka cannot see its pages.").into(),
            "later" => t("The service asks to wait. Try again in a minute.").into(),
            "beside" => t("Someone left other changes on the site, which would go online with yours.").into(),
            "both" => t("The same words were changed at GitHub meanwhile. Settle it there, then come back.").into(),
            "checks" => t("This project asks for something more before it takes a change. See it at GitHub.").into(),
            "large" => t("This project is too large for Kalka.").into(),
            "hours" => t("The hours of your plan for projects of code are used up this month. They open without limit in the desktop app.").into(),
            "machine" => t("The machine that opens this project does not answer. Try again in a moment.").into(),
            "cut" => t("The files did not come whole. Try again.").into(),
            _ if words.is_empty() => t("The site refused this change.").into(),
            _ => words,
        },
    }
}
/// Why a change cannot be, before anything is sent.
pub fn cannot(c: Cannot) -> &'static str {
    t(match c {
        Cannot::Unknown => "Nothing says where this comes from on your site",
        Cannot::Rights => "The site does not let you change this here",
        Cannot::Locked => "Locked on your site",
        Cannot::Shared => "It shares its look with the others: change it on one that was there",
        Cannot::Kind => "Your site has no such thing here",
        Cannot::Variants => "This is set on each variant",
        Cannot::Given => "Your site works this out by itself",
        Cannot::Written => "This is written in your contents",
        Cannot::Value => "This value does not fit here",
        Cannot::Old => "The site changed meanwhile",
        Cannot::Dated => "Made with an older version of the tool",
    })
}

/// What a door takes besides itself.
pub struct Keys {
    pub secrets: Secrets,
    pub browse: Arc<dyn Fn(&str) -> bool + Send + Sync>,
    /// The page a sign-in leaves in the browser, in the language of the window: made on its thread.
    pub last: Arc<dyn Fn(End) -> String + Send + Sync>,
    /// Where what waits for the folders of this computer is kept.
    pub room: Option<PathBuf>,
    /// Has the window look again.
    pub wake: Arc<dyn Fn() + Send + Sync>,
}

/// Looks for the site at an address, and has the person sign in: it is then known, and open.
pub fn meet(net: &Net, keys: &Keys, typed: &str, id: String) -> Result<(Website, Box<dyn Platform>), Fail> {
    let typed = typed.trim();
    // A site of this computer seldom has a certificate.
    let door = match find(net, &if is_here(typed) { format!("http://{typed}") } else { typed.into() })? {
        Found::Plugin(url) => url,
        Found::Without(page) => return Err(Fail::NoPlugin(page)),
        Found::None => return Err(Fail::Said("No WordPress answers at this address.")),
    };
    let mut site = Website { id, tool: Tool::WordPress.word().into(), door, ..Website::default() };
    enter(net, keys, &site)?;
    let mut p = open(net, keys, &site)?;
    let s = p.site()?;
    (site.name, site.address) = (s.name, s.address);
    Ok((site, p))
}
/// What an app of the shop may do: read what its pages show, write its pages and their pictures, and no more. Products,
/// articles and the rest are written in Shopify.
pub const RIGHTS: &str = "read_products,read_inventory,read_content,write_online_store_pages,read_files,write_files,read_metaobject_definitions,read_metaobjects,read_locales,read_markets,read_translations,read_themes";
/// The two keys of an app, or the one of an older one, as the system keeps them.
fn shop_key(kept: &str) -> Option<Key> {
    Some(match kept.split_once('\n') {
        Some((id, secret)) => Key::App { id: id.into(), secret: secret.into() },
        None if kept.starts_with("shpat_") => Key::Token(kept.into()),
        None => return None,
    })
}
/// A shop, by its address and the keys of an app its owner made. They are kept once the shop took them.
pub fn meet_shop(net: &Net, keys: &Keys, typed: &str, app: (&str, &str), id: String) -> Result<(Website, Box<dyn Platform>), Fail> {
    let typed = typed.trim();
    let door = if is_here(typed) { format!("http://{typed}") } else { shopify::home(net, typed).map_err(|e| if matches!(e, Trouble::NoShop) { Fail::Said("No Shopify shop answers at this address.") } else { e.into() })? };
    let (one, two) = (app.0.trim(), app.1.trim());
    let kept = if one.is_empty() { two.to_string() } else { format!("{one}\n{two}") };
    let mut way = Website { id, tool: Tool::Shopify.word().into(), door, ..Website::default() };
    let mut p = shop(net, keys, &way, &kept)?;
    let s = p.site().map_err(|e| known(e, Tool::Shopify))?;
    keep(keys, &way, &kept)?;
    (way.name, way.address) = (s.name, s.address);
    Ok((way, Box::new(p)))
}
fn known(e: Trouble, tool: Tool) -> Fail {
    if matches!(e, Trouble::Over) { Fail::Keys(tool) } else { e.into() }
}
fn keep(keys: &Keys, way: &Website, key: &str) -> Result<(), Fail> {
    keys.secrets.write(&way.link().key_name(), Some(key)).map_err(|e| Fail::Computer(e.to_string()))
}
pub fn kept(keys: &Keys, name: &str, tool: Tool) -> Result<String, Fail> {
    keys.secrets.read(name).map_err(|e| Fail::Computer(e.to_string()))?.ok_or(Fail::Keys(tool))
}
/// What a site was called here goes to another one of the same door.
pub fn hand(keys: &Keys, from: &str, to: &Website) -> Result<(), Fail> {
    keep(keys, to, &kept(keys, from, Tool::Github)?)
}
fn shop(net: &Net, keys: &Keys, way: &Website, kept: &str) -> Result<Shopify, Fail> {
    Ok(Shopify::new(net, &way.door, shop_key(kept).ok_or(Fail::Keys(Tool::Shopify))?, book(keys, &way.id))?)
}
/// Where what waits for a site is kept, when the site itself has no place for it.
fn book(keys: &Keys, id: &str) -> Option<PathBuf> {
    Some(keys.room.as_ref()?.join("sites").join(format!("{id}.json")))
}
/// The server of a site, once the person signed in there. Whatever ended the session, signing in again makes it whole.
fn served(net: &Net, keys: &Keys, way: &Website) -> Result<Mcp, Fail> {
    let (mut all, lost) = Services::one(&way.link(), &keys.secrets).ready(net);
    match all.pop().map(|s| s.reach) {
        Some(Reach::Web { url, token }) => Ok(Mcp::open(net, &url, token)?),
        _ => Err(lost.into_iter().next().map_or(Fail::Over, |l| if l.over { Fail::Over } else { Fail::Computer(l.why) })),
    }
}
/// The sites the person sees at Webflow, once they signed in.
pub fn webflow_sites(net: &Net, keys: &Keys, way: &Website) -> Result<Vec<(String, String)>, Fail> {
    let all = webflow::sites(&mut served(net, keys, way)?)?;
    if all.is_empty() { Err(Fail::Said("Webflow shows no site to Kalka. Sign in again, and choose the sites it may open.")) } else { Ok(all) }
}
pub fn webflow_way(id: String) -> Website {
    Website { id, tool: Tool::Webflow.word().into(), name: "Webflow".into(), door: WEBFLOW.into(), ..Website::default() }
}
const WEBFLOW: &str = "https://mcp.webflow.com/mcp";

// ---- a key for each

/// What is typed for a tool that is opened with a key: where the site is, then what the tool wants beside.
pub struct Typed<'a> {
    pub at: &'a str,
    /// The dataset, at Sanity.
    pub part: &'a str,
    /// The site that shows the contents.
    pub shown: &'a str,
}
/// The part of an address after one of these, up to the next `/`.
fn after<'a>(address: &'a str, name: &str) -> Option<&'a str> {
    let rest = address.split_once(name)?.1;
    rest.split(['/', '?', '#', '&']).next().filter(|p| !p.is_empty())
}
/// The way in to a site, as what was typed says it; nothing when it says none.
pub fn way_of(tool: Tool, typed: &Typed) -> Option<Website> {
    let at = typed.at.trim().trim_end_matches('/');
    let here = is_here(at.strip_prefix("http://").unwrap_or(at));
    let bare = at.split_once("://").map_or(at, |a| a.1);
    let (host, rest) = bare.split_once('/').unwrap_or((bare, ""));
    let is_word = |s: &str| !matches!(s, "" | "." | "..") && s.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.'));
    let mut shown = typed.shown.trim().to_string();
    let own = |door: &str| if here { format!("http://{host}") } else { door.to_string() };
    let (door, place) = match tool {
        Tool::Storyblok => {
            let space = after(bare, "spaces/").unwrap_or(bare);
            space.parse::<u64>().ok()?;
            (own("https://app.storyblok.com"), space.to_string())
        }
        Tool::Contentful => {
            let space = after(bare, "spaces/").unwrap_or(bare);
            let part = after(bare, "environments/").unwrap_or("master");
            if !is_word(space) || !is_word(part) {
                return None;
            }
            (own(if host == "app.eu.contentful.com" { "https://app.eu.contentful.com" } else { "https://app.contentful.com" }), format!("{space}/{part}"))
        }
        Tool::Sanity => {
            let project = after(bare, "project/").unwrap_or(bare);
            let part = match typed.part.trim() {
                "" => "production",
                p => p,
            };
            // The address of a studio is another thing.
            if !is_word(project) || project.contains('.') || !is_word(part) {
                return None;
            }
            (own("https://www.sanity.io"), format!("{project}/{part}"))
        }
        Tool::Wix => {
            // Its number, as in the address of the dashboard.
            let number = bare.split(['/', '?', '#']).find(|p| p.len() == 36 && p.split('-').map(str::len).eq([8, 4, 4, 4, 12]) && p.bytes().all(|b| b.is_ascii_hexdigit() || b == b'-'))?;
            (own("https://manage.wix.com"), number.to_string())
        }
        Tool::Squarespace => {
            if !here && !host.contains('.') {
                return None;
            }
            shown = if here { format!("http://{host}") } else { format!("https://{host}") };
            (own("https://www.squarespace.com"), host.trim_start_matches("www.").to_lowercase())
        }
        Tool::Github => {
            let rest = match host {
                _ if here => rest,
                "github.com" | "www.github.com" => rest,
                // `owner/name` alone.
                _ if !host.contains('.') && !at.contains("://") => bare,
                _ => return None,
            };
            let mut parts = rest.split(['?', '#']).next()?.split('/');
            let (owner, name) = (parts.next()?, parts.next()?);
            let name = name.strip_suffix(".git").unwrap_or(name);
            if !is_word(owner) || !is_word(name) {
                return None;
            }
            // A branch can have `/` in its name.
            let branch = if parts.next() == Some("tree") { parts.collect::<Vec<_>>().join("/") } else { String::new() };
            let door = format!("{}/{owner}/{name}", own("https://github.com"));
            (if branch.is_empty() { door } else { format!("{door}/tree/{branch}") }, String::new())
        }
        Tool::WordPress | Tool::Shopify | Tool::Webflow | Tool::Folder => return None,
    };
    Some(Website { tool: tool.word().into(), door, place, address: shown, ..Website::default() })
}
/// What one would type for a site that is known, and what its tool wants beside.
pub fn typed_for(way: &Website) -> (String, String) {
    let door = bare(&way.door);
    let (one, two) = way.place.split_once('/').unwrap_or((&way.place, ""));
    match Tool::of(&way.tool) {
        Some(Tool::Storyblok) => (format!("{door}/#/me/spaces/{one}"), String::new()),
        Some(Tool::Contentful) => (format!("{door}/spaces/{one}/environments/{two}"), String::new()),
        Some(Tool::Sanity) => (format!("{door}/manage/project/{one}"), two.into()),
        Some(Tool::Wix) => (format!("{door}/dashboard/{one}"), String::new()),
        Some(Tool::Squarespace) => (one.into(), String::new()),
        _ => (door.into(), String::new()),
    }
}
/// Where a tool of this computer is asked, for the trials.
fn home(way: &Website) -> Option<&str> {
    way.door.starts_with("http://").then_some(&*way.door)
}
/// The contents of a site that are in a tool of their own.
fn contents(net: &Net, keys: &Keys, way: &Website, tool: Tool, token: &str) -> Result<Headless, Fail> {
    let token = token.to_string();
    let (one, two) = way.place.split_once('/').unwrap_or((&way.place, ""));
    let (one, two) = (one.to_string(), two.to_string());
    let which = match tool {
        Tool::Storyblok => headless::Tool::Storyblok { space: one, token },
        Tool::Contentful => headless::Tool::Contentful { space: one, environment: two, token, europe: way.door.contains(".eu.") },
        Tool::Sanity => headless::Tool::Sanity { project: one, dataset: two, token },
        Tool::Wix => headless::Tool::Wix { site: one, key: token },
        Tool::Squarespace => headless::Tool::Squarespace { key: token },
        _ => return Err(Fail::Said("There is no site Kalka knows here.")),
    };
    let mut p = Headless::at(net, which, home(way), Some(&way.address), book(keys, &way.id))?;
    p.site().map_err(|e| known(e, tool))?;
    Ok(p)
}
/// The key goes to its tool, and is kept once the tool took it. A project of GitHub is brought here.
pub fn meet_key(net: &Net, keys: &Keys, mut way: Website, token: &str) -> Result<Website, Fail> {
    let token = token.trim();
    let Some(tool) = Tool::of(&way.tool) else { return Err(Fail::Said("There is no site Kalka knows here.")) };
    if tool == Tool::Github {
        if kalka_here::BROWSER {
            // The machine brings it, in its own time.
            find_repo(net, &way, token)?;
        } else {
            project(net, keys, &way, token)?;
        }
        way.name = repo_of(&way).0.rsplit('/').next().unwrap_or_default().into()
    } else {
        let s = contents(net, keys, &way, tool, token)?.site()?;
        (way.name, way.address) = (s.name, s.address)
    }
    keep(keys, &way, token)?;
    Ok(way)
}
/// `owner/name`, and the branch when it is not the usual one.
fn repo_of(way: &Website) -> (String, Option<String>) {
    let all = way.door.split_once("://").map_or("", |a| a.1).split_once('/').map_or("", |a| a.1);
    match all.split_once("/tree/") {
        Some((name, branch)) => (name.into(), Some(branch.into())),
        None => (all.into(), None),
    }
}
/// The room of a site whose code is on this computer.
fn room(keys: &Keys, id: &str) -> PathBuf {
    room_in(keys.room.as_deref(), id)
}
fn room_in(all: Option<&Path>, id: &str) -> PathBuf {
    all.map_or_else(|| std::env::temp_dir().join("kalka-sites"), |r| r.join("sites")).join(id)
}
fn hub(net: &Net, way: &Website, token: &str) -> Github {
    match home_of(way) {
        Some(api) => Github::at(net, &api, token),
        None => Github::new(net, token),
    }
}
/// Another GitHub than the public one, without the project.
fn home_of(way: &Website) -> Option<String> {
    Some(home(way)?.splitn(4, '/').take(3).collect::<Vec<_>>().join("/"))
}
fn lost(e: Trouble) -> Fail {
    match e {
        Trouble::Refused(c, _) if c == "gone" || c == "rights" => Fail::Said("Kalka does not find this project at GitHub. Check its address, and that your key is allowed to open it."),
        e => known(e, Tool::Github),
    }
}
fn find_repo(net: &Net, way: &Website, token: &str) -> Result<(), Fail> {
    hub(net, way, token).repo(&repo_of(way).0).map(drop).map_err(lost)
}
/// What a machine is called, for the app alone.
fn door_of(id: &str) -> String {
    format!("https://{id}.machine.kalka")
}
/// Has a machine hold a project that Kalka made of a design: its code is kept in Kalka Cloud.
pub fn hold(net: &Net, way: &mut Website, files: Vec<kalka_export::File>) -> Result<(), Fail> {
    way.door = door_of(&way.id);
    Ok(far::put(net, &way.door, files.into_iter().map(|f| (f.path, f.bytes)))?)
}
/// The whole project such a machine holds, as one file for the person's computer.
pub fn take_out(net: &Net, way: &Website) -> Result<PathBuf, Fail> {
    let (door, how) = start(way, String::new());
    let files = far::take(net, &door, &how)?;
    let bad = |e: std::io::Error| Fail::Computer(e.to_string());
    let name = kalka_export::site::folder_name(&way.name);
    let mut zip = kalka_files::Writer::new(vec![]);
    for (at, bytes) in &files {
        zip.add(&format!("{name}/{at}"), bytes).map_err(bad)?
    }
    let to = PathBuf::from(kalka_here::GIVEN).join(format!("{name}.zip"));
    kalka_here::fs::write(&to, zip.end().map_err(bad)?.0).map_err(bad)?;
    Ok(to)
}
/// What a machine is told of a project, and where it is asked.
fn start(way: &Website, token: String) -> (String, Start) {
    let (repo, branch) = repo_of(way);
    let made = way.tool == Tool::Folder.word();
    (door_of(&way.id), Start { repo, branch, api: home_of(way).filter(|_| !made), place: way.place.clone(), token, made })
}
/// The files of a project of GitHub, as they are there now.
fn project(net: &Net, keys: &Keys, way: &Website, token: &str) -> Result<(github::Shared, bool), Fail> {
    let hub = hub(net, way, token);
    let (name, branch) = repo_of(way);
    let r = hub.repo(&name).map_err(lost)?;
    let mut p = github::Shared::open(hub, &r.name, &branch.unwrap_or(r.branch), &room(keys, &way.id)).map_err(lost)?;
    match p.bring(false) {
        // What is here still opens: it is said when one sends.
        Err(Trouble::Refused(c, _)) if c == "conflict" => {}
        b => b?,
    }
    Ok((p, r.writes))
}
/// Where the code of a site is on this computer, without the part of it that is the site.
fn whole(all: Option<&Path>, way: &Website) -> PathBuf {
    if way.tool == Tool::Github.word() { room_in(all, &way.id).join("site") } else { PathBuf::from(&way.door) }
}
/// Which part of it is the site: a folder can hold several, as those of Replit do. The first is the one a person most
/// likely means.
fn inside(whole: &Path, way: &Website) -> String {
    if !way.place.is_empty() {
        return way.place.clone();
    }
    code::sites(whole).ok().and_then(|all| all.into_iter().next()).map(|s| s.at).unwrap_or_default()
}
/// The folder of a site whose code is on this computer.
pub fn folder_of(all: Option<&Path>, way: &Website) -> PathBuf {
    let top = whole(all, way);
    let part = inside(&top, way);
    if part.is_empty() { top } else { top.join(part) }
}
/// The sites of a folder, when one has to choose.
pub fn several(net: &Net, keys: &Keys, way: &Website) -> Option<Vec<(String, String)>> {
    if !Tool::of(&way.tool)?.is_code() || !way.place.is_empty() {
        return None;
    }
    if kalka_here::BROWSER {
        // What went wrong is said when it is opened.
        if way.tool == Tool::Folder.word() {
            return None;
        }
        let (door, how) = start(way, kept(keys, &way.link().key_name(), Tool::Github).ok()?);
        let Ok(far::Started::Several(all)) = far::start(net, &door, &how) else { return None };
        return Some(all);
    }
    let all = code::sites(&whole(keys.room.as_deref(), way)).ok()?;
    (all.len() > 1).then(|| all.into_iter().map(|s| (s.at, s.name)).collect())
}
/// What Kalka brought of a project goes with it.
pub fn clear(all: Option<&Path>, way: &Website) {
    if way.tool == Tool::Github.word() && !way.id.is_empty() && !way.id.contains(['/', '\\', '.']) {
        let _ = kalka_here::fs::remove_dir_all(room_in(all, &way.id));
    }
}

/// What several threads write.
pub(crate) fn held<T>(m: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    m.lock().unwrap_or_else(std::sync::PoisonError::into_inner)
}
fn is_here(typed: &str) -> bool {
    let host = typed.split(['/', ':']).next().unwrap_or("");
    !typed.contains("://") && kalka_net::is_named_here(host)
}
/// Has the person sign in, in their browser.
pub fn enter(net: &Net, keys: &Keys, site: &Website) -> Result<(), Fail> {
    let mut shown = true;
    let pass = sign_in(net, &site.door, |how| (keys.last)(how), |page| {
        shown = (keys.browse)(&page);
        if !shown {
            net.stop()
        }
    });
    if !shown {
        return Err(Fail::Said("Your browser could not be opened."));
    }
    let pass = pass.map_err(Fail::SignIn)?;
    keys.secrets.write(&site.link().key_name(), Some(&pass.written())).map_err(|e| Fail::Computer(e.to_string()))
}
/// Opens a site that is known.
pub fn open(net: &Net, keys: &Keys, site: &Website) -> Result<Box<dyn Platform>, Fail> {
    match Tool::of(&site.tool) {
        Some(Tool::WordPress) => Ok(Box::new(WordPress::new(net, served(net, keys, site)?))),
        Some(Tool::Webflow) => Ok(Box::new(Webflow::new(served(net, keys, site)?, &site.place, book(keys, &site.id)))),
        Some(Tool::Shopify) => {
            let mut p = shop(net, keys, site, &kept(keys, &site.link().key_name(), Tool::Shopify)?)?;
            p.site().map_err(|e| known(e, Tool::Shopify))?;
            Ok(Box::new(p))
        }
        Some(tool @ (Tool::Wix | Tool::Squarespace | Tool::Storyblok | Tool::Contentful | Tool::Sanity)) => Ok(Box::new(contents(net, keys, site, tool, &kept(keys, &site.link().key_name(), tool)?)?)),
        Some(Tool::Github) if kalka_here::BROWSER => {
            let (door, how) = start(site, kept(keys, &site.link().key_name(), Tool::Github)?);
            far::start(net, &door, &how).map_err(lost)?;
            Ok(Box::new(Far::new(net, &door, how, keys.wake.clone())))
        }
        Some(Tool::Github) => {
            let (shared, writes) = project(net, keys, site, &kept(keys, &site.link().key_name(), Tool::Github)?)?;
            let part = inside(&shared.folder(), site);
            Ok(Box::new(Hub::new(folder(net, keys, site)?, shared, &part, writes, room(keys, &site.id).join("offer.json"))))
        }
        Some(Tool::Folder) if kalka_here::BROWSER => {
            let (door, how) = start(site, String::new());
            far::start(net, &door, &how)?;
            Ok(Box::new(Far::new(net, &door, how, keys.wake.clone())))
        }
        Some(Tool::Folder) => folder(net, keys, site).map(|p| Box::new(p) as Box<dyn Platform>),
        None => Err(Fail::Said("There is no site Kalka knows here.")),
    }
}
fn folder(net: &Net, keys: &Keys, way: &Website) -> Result<code::Project, Fail> {
    let node = kalka_sys::programs::find("node").ok_or_else(|| Fail::Said("This site needs Node.js, which is not on this computer. Get it at nodejs.org, then try again."))?;
    let mut room = room(keys, &way.id);
    // That one holds the project too.
    if way.tool == Tool::Github.word() {
        room.push("room")
    }
    let at = folder_of(keys.room.as_deref(), way);
    let mut p = code::Project::new(net, &at, &room, &node).map_err(|e| match e {
        Trouble::NoShop => Fail::Said("Kalka does not know what this site is made with. It opens sites made with Astro, React, Vue or Svelte."),
        e => e.into(),
    })?;
    if p.needs_looks()
        && let Some(program) = kalka_live::program()
    {
        p.looks(Box::new(move |address, _| look(&program, address, false)))
    }
    Ok(p)
}
/// The page as its scripts make it. The page is left at once: it would load itself again later.
fn look(program: &Path, address: &str, calm: bool) -> Result<String, Trouble> {
    let (tell, told) = std::sync::mpsc::channel();
    let ask = kalka_live::Ask { address: address.into(), width: 1440, height: 900, typed: true, calm };
    let run = kalka_live::read(program, &ask, move |e| {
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
/// The page of an item with what its scripts put in it, once they have run out of sight. They are told to move little,
/// so that each thing is seen as it ends.
pub fn play(p: &Shared, item: Option<&str>, page: &Page) -> Option<Came> {
    // A machine looks by itself.
    let drawn = if kalka_here::BROWSER { String::new() } else { look(&kalka_live::program()?, &page.read, true).ok()? };
    lock(p).played(page, &drawn);
    self::page(p, item).ok()
}
/// Brings the libraries of a project of this computer.
pub fn install(net: &Net, keys: &Keys, site: &Website) -> Result<(), Fail> {
    folder(net, keys, site)?.install().map_err(Fail::Trouble)
}

/// A page, read whole.
pub struct Came {
    pub page: Page,
    pub doc: Doc,
    pub files: Arc<Files>,
    /// How often it says each colour.
    pub tones: HashMap<u32, usize>,
}
pub fn page(p: &Shared, item: Option<&str>) -> Result<Came, Fail> {
    let page = lock(p).open(item)?;
    let bad = |e: kalka_web::Why| Fail::Said(e.words());
    let (doc, folder, added) = match &page.html {
        Some(html) => kalka_web::from_marked(html, &page.read).map_err(bad)?,
        None => match kalka_web::from_site(&page.read, kalka_live::program().as_deref()).map_err(bad)? {
            kalka_web::Found::Page(d, f, a) => (d, f, a),
            kalka_web::Found::File(..) => return Err(Fail::Said("This page could not be read.")),
        },
    };
    let files = Arc::new(Files::new(Some(folder), added));
    let mut doc = doc;
    let looks = looks(&doc, &files);
    let tones = tones(&looks);
    doc.set_drawn(looks, &[]);
    Ok(Came { page, doc, files, tones })
}
/// The colours of the layers of a page, and how many say each.
fn tones(looks: &HashMap<Id, Vec<(&'static str, Arc<str>)>>) -> HashMap<u32, usize> {
    let mut all = HashMap::new();
    for (_, v) in looks.values().flatten().filter(|l| l.0.ends_with("color")) {
        if let Some(c) = kalka_style::Rgba::parse(v).filter(|c| c.a > 0.0) {
            *all.entry(c.bits()).or_default() += 1
        }
    }
    all
}
/// What the panel reads of a layer, and what it is when nobody says anything.
const LOOKS: [(&str, &str); 42] = [
    ("display", "block"), ("flex-direction", "row"), ("flex-wrap", "nowrap"), ("justify-content", "normal"), ("align-items", "normal"),
    ("row-gap", "normal"), ("column-gap", "normal"), ("padding-top", "0px"), ("padding-right", "0px"), ("padding-bottom", "0px"), ("padding-left", "0px"),
    ("background-color", "rgba(0, 0, 0, 0)"), ("background-image", "none"), ("opacity", "1"), ("box-shadow", "none"),
    ("border-top-left-radius", "0px"), ("border-top-right-radius", "0px"), ("border-bottom-right-radius", "0px"), ("border-bottom-left-radius", "0px"),
    ("border-top-width", "0px"), ("border-right-width", "0px"), ("border-bottom-width", "0px"), ("border-left-width", "0px"),
    ("border-top-style", "none"), ("border-right-style", "none"), ("border-bottom-style", "none"), ("border-left-style", "none"),
    ("border-top-color", ""), ("border-right-color", ""), ("border-bottom-color", ""), ("border-left-color", ""),
    ("text-decoration-line", "none"), ("text-transform", "none"),
    // From here on, words take them from what is around.
    ("color", ""), ("font-family", ""), ("font-size", ""), ("font-weight", ""), ("font-style", ""), ("line-height", ""), ("letter-spacing", ""), ("text-align", ""), ("font-feature-settings", "normal"),
];
/// Their names alone.
pub const READ: [&str; LOOKS.len()] = {
    let (mut out, mut i) = ([""; LOOKS.len()], 0);
    while i < LOOKS.len() {
        out[i] = LOOKS[i].0;
        i += 1
    }
    out
};
const TAKEN: usize = 33;
/// How the layers of a page look once all the sheets of its site had their say: this app reads the simplest only.
pub fn looks(d: &Doc, files: &Arc<Files>) -> HashMap<Id, Vec<(&'static str, Arc<str>)>> {
    let Some(body) = d.pages().first().map(|p| p.body) else { return HashMap::new() };
    let mut all: HashMap<Id, Vec<String>> = HashMap::new();
    for board in d.layers(body) {
        let files = files.clone();
        let shot = kalka_canvas::Shot::at(d, board, Arc::new(move |f: &str| files.data(f)));
        // Only a thread of its own goes as deep as a page does.
        let seen = kalka_here::thread::scope(|s| kalka_here::thread::Builder::new().stack_size(kalka_canvas::STACK).spawn_scoped(s, || shot.open().styles(&READ)).ok()?.join().ok());
        all.extend(seen.unwrap_or_default())
    }
    let mut same: HashSet<Arc<str>> = HashSet::new();
    let mut once = |v: &str| same.get(v).cloned().unwrap_or_else(|| {
        let v: Arc<str> = v.into();
        same.insert(v.clone());
        v
    });
    let of = |(id, v): (&Id, &Vec<String>)| {
        let above = d.parent(*id).and_then(|p| all.get(&p)).filter(|_| !d.is_text_layer(*id));
        let line = v[23..27].iter().any(|s| s != "none");
        let says = |i: usize| {
            let v = v[i].as_str();
            match i {
                _ if v.is_empty() || v == LOOKS[i].1 => false,
                0 => v.contains("flex") || v.contains("grid"),
                // Without a line, its colour is nothing.
                19..31 => line,
                TAKEN.. => above.is_none_or(|a| a[i] != v),
                _ => true,
            }
        };
        (*id, (0..LOOKS.len()).filter(|i| says(*i)).map(|i| (LOOKS[i].0, once(&v[i]))).collect::<Vec<_>>())
    };
    all.iter().map(of).collect()
}
pub fn lock(p: &Shared) -> std::sync::MutexGuard<'_, Box<dyn Platform>> {
    p.lock().unwrap_or_else(|e| e.into_inner())
}
/// What is left out of an address when one reads it.
pub fn bare(address: &str) -> &str {
    address.split_once("://").map_or(address, |a| a.1).trim_start_matches("www.").trim_end_matches('/')
}
/// `3 changes`, or `1 change`.
pub fn changes(n: usize) -> String {
    if n == 1 { t("1 change").into() } else { crate::words::say("{0} changes", &[&n]) }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_address_says_which_site_it_is() {
        let of = |tool, at, part| way_of(tool, &Typed { at, part, shown: "" }).map(|w| (w.door, w.place));
        let is = |tool, at, part, door: &str, place: &str| assert_eq!(of(tool, at, part), Some((door.into(), place.into())), "{at}");
        is(Tool::Storyblok, "https://app.storyblok.com/#/me/spaces/1234/dashboard", "", "https://app.storyblok.com", "1234");
        is(Tool::Storyblok, " 1234 ", "", "https://app.storyblok.com", "1234");
        is(Tool::Contentful, "https://app.contentful.com/spaces/ab12/environments/next/entries", "", "https://app.contentful.com", "ab12/next");
        is(Tool::Contentful, "app.eu.contentful.com/spaces/ab12/home", "", "https://app.eu.contentful.com", "ab12/master");
        is(Tool::Sanity, "https://www.sanity.io/organizations/o1/project/zp7mbokg/api?x=1", "", "https://www.sanity.io", "zp7mbokg/production");
        is(Tool::Sanity, "zp7mbokg", "staging", "https://www.sanity.io", "zp7mbokg/staging");
        is(Tool::Wix, "https://manage.wix.com/dashboard/11111111-2222-4333-8444-555555555555/home?x=1", "", "https://manage.wix.com", "11111111-2222-4333-8444-555555555555");
        is(Tool::Squarespace, "https://www.Shoes.example/store", "", "https://www.squarespace.com", "shoes.example");
        for at in ["https://github.com/acme/site", "github.com/acme/site.git", "acme/site", "https://github.com/acme/site/pulls?q=1"] {
            is(Tool::Github, at, "", "https://github.com/acme/site", "")
        }
        is(Tool::Github, "https://github.com/acme/site/tree/next/one", "", "https://github.com/acme/site/tree/next/one", "");
        for (tool, at) in [
            (Tool::Storyblok, "https://moulin.example"), (Tool::Contentful, "https://moulin.example/a"), (Tool::Sanity, "moulin.sanity.studio"), (Tool::Wix, "https://moulin.wixsite.com/home"),
            (Tool::Squarespace, "moulin"), (Tool::Github, "https://gitlab.com/acme/site"), (Tool::Github, "acme"), (Tool::Github, "moulin.example/site"), (Tool::Github, "https://github.com/acme/../x"),
        ] {
            assert_eq!(of(tool, at, ""), None, "{at}")
        }
        // What is known is typed again by itself.
        for (tool, at, part) in [(Tool::Storyblok, "1234", ""), (Tool::Contentful, "app.eu.contentful.com/spaces/ab12", ""), (Tool::Sanity, "zp7mbokg", "staging"), (Tool::Squarespace, "shoes.example", ""), (Tool::Github, "acme/site", "")] {
            let way = way_of(tool, &Typed { at, part, shown: "" }).unwrap();
            let (at, part) = typed_for(&way);
            assert_eq!(way_of(tool, &Typed { at: &at, part: &part, shown: "" }).unwrap(), way)
        }
    }
}
