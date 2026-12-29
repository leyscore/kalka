// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What an agent may do outside the design, by the settings: the files of the project's folder, commands, sites.
//! Claude Code asks before each; what the settings leave open is put to the person in the chat.
use super::moods::Choice;
use super::chat::{Asker, Chat};
use crate::words::say;
use crate::{Kalka, Tab, t};
use kalka_chat::{Acts, Hands};
use kalka_prefs::{Access, Prefs, Web};
use serde_json::Value;
use std::path::{Component, Path, PathBuf};
use std::sync::mpsc::{Receiver, Sender, channel};

/// What the person said: yes, or why not.
pub(crate) type Said = Result<(), String>;

/// What the person let a conversation do until it ends.
#[derive(Default)]
pub(crate) struct Given {
    sites: Vec<String>,
    /// Changes of files in the project's folder.
    files: bool,
    /// Exports of the design.
    exports: bool,
    /// The servers they connected, by their keys.
    services: Vec<String>,
}
impl Given {
    /// The person named this site themselves.
    pub fn name(&mut self, site: String) {
        if !site.is_empty() && !self.sites.contains(&site) {
            self.sites.push(site)
        }
    }
}
/// A question about a right, and the two answers that give it.
pub(crate) struct Waits {
    to: Sender<Said>,
    yes: String,
    /// Gives it for the rest of the conversation too.
    always: Option<(String, Right)>,
}
#[derive(Clone)]
enum Right {
    Site(String),
    Files,
    Exports,
    Service(String),
}

/// The tools of a program that go with the settings. Only a document in a folder has files beside it.
pub(super) fn hands(p: &Prefs, tab: Option<&Tab>, judges: bool) -> Hands {
    if judges {
        return Hands::default();
    }
    let acts = match p.access {
        Access::Look => Acts::Reads,
        Access::Ask => Acts::Asks,
        Access::Auto => Acts::Safe,
        Access::Full => Acts::All,
    };
    Hands { folder: tab.and_then(|t| t.path.clone()).filter(|p| kalka_here::is_dir(&p)), acts, web: p.web != Web::Off, web_free: p.web == Web::On }
}
/// What it is told of them.
pub(super) fn told(h: &Hands) -> String {
    let Some(f) = &h.folder else { return String::new() };
    format!("\n\nThe project's folder is {}. The design is changed with the tools of Kalka only: never write the files that hold it (project.json, pages, design-system). The other files there are the person's: touch them only when what they ask needs it.", f.display())
}

/// Where a path leads, when all of it but its end is there.
fn real(p: &Path) -> Option<PathBuf> {
    if p.components().any(|c| c == Component::ParentDir) {
        return None;
    }
    let there = p.ancestors().find(|a| kalka_here::exists(&a))?;
    Some(kalka_here::fs::canonicalize(&there).ok()?.join(p.strip_prefix(there).ok()?))
}
/// A file of the project that is neither the design nor hidden: a hidden one can hold a key, or run by itself.
fn plain(folder: Option<&Path>, file: &str) -> bool {
    let Some(root) = folder.and_then(|f| kalka_here::fs::canonicalize(&f).ok()) else { return false };
    let Some(at) = real(Path::new(file)) else { return false };
    let Ok(inside) = at.strip_prefix(&root) else { return false };
    let first = inside.components().next().map(|c| c.as_os_str().to_string_lossy().into_owned()).unwrap_or_default();
    !matches!(first.as_str(), "" | "project.json" | "pages" | "design-system") && inside.components().all(|c| !c.as_os_str().to_string_lossy().starts_with('.'))
}
fn short(folder: Option<&Path>, file: &str) -> String {
    folder.and_then(|f| Path::new(file).strip_prefix(f).ok()).map_or(file.into(), |p| p.to_string_lossy().into_owned())
}
/// The site of an address, as the person knows it.
pub(super) fn site(address: &str) -> Option<String> {
    let rest = address.trim().strip_prefix("https://").or_else(|| address.trim().strip_prefix("http://"))?;
    // What comes before an @ is a name, made to look like a site.
    let host = rest.split(['/', '?', '#', '\\']).next()?.rsplit('@').next()?.split(':').next()?.to_lowercase();
    (!host.is_empty()).then(|| host.strip_prefix("www.").map(String::from).unwrap_or(host))
}

struct Question {
    text: String,
    /// What it is about, whole.
    about: String,
    always: Option<(String, String, Right)>,
}
enum Verdict {
    Yes,
    No(&'static str),
    Ask(Question),
}
fn at_site(p: &Prefs, given: &Given, site: String, text: String, about: String) -> Verdict {
    match p.web {
        Web::On => Verdict::Yes,
        Web::Off => Verdict::No("The person keeps you from the web."),
        Web::Ask if given.sites.contains(&site) => Verdict::Yes,
        Web::Ask => {
            let always = (t("Allow this site for this chat").to_string(), String::new(), Right::Site(site));
            Verdict::Ask(Question { text, about, always: Some(always) })
        }
    }
}
/// A tool of a server the person connected. Libraries only show things; what another does is not known.
fn at_service(p: &Prefs, given: &Given, s: &super::linked::Known, who: &str, args: &Value) -> Verdict {
    if s.library || p.access == Access::Full || given.services.contains(&s.key) {
        return Verdict::Yes;
    }
    if p.access == Access::Look {
        return Verdict::No("The person lets you look, not change.");
    }
    // As a person reads it: a thing a line, whole.
    let line = |(k, v): (&String, &Value)| format!("{k}: {}", v.as_str().map_or_else(|| v.to_string(), String::from));
    let about = args.as_object().into_iter().flatten().map(line).collect::<Vec<_>>().join("\n");
    let always = (say("Allow {0} for this chat", &[&s.name]), String::new(), Right::Service(s.key.clone()));
    Verdict::Ask(Question { text: say("Can {0} use {1}?", &[&who, &s.name]), about, always: Some(always) })
}
fn verdict(p: &Prefs, given: &Given, folder: Option<&Path>, who: &str, tool: &str, args: &Value) -> Verdict {
    let word = |n: &str| args[n].as_str().unwrap_or("").to_string();
    let file = ["file_path", "notebook_path", "path"].into_iter().map(word).find(|w| !w.is_empty()).unwrap_or_default();
    match tool {
        "WebFetch" => match site(&word("url")) {
            Some(s) => at_site(p, given, s.clone(), say("Can {0} look at {1}?", &[&who, &s]), word("url")),
            None => Verdict::No("Only http and https addresses can be looked at."),
        },
        "WebSearch" => at_site(p, given, "search".into(), say("Can {0} search the web?", &[&who]), word("query")),
        _ if p.access == Access::Look => Verdict::No("The person lets you look, not change."),
        _ if p.access == Access::Full => Verdict::Yes,
        "Read" | "Glob" | "Grep" => Verdict::Ask(Question { text: say("Can {0} read files outside the project?", &[&who]), about: file, always: None }),
        "Edit" | "Write" | "NotebookEdit" => {
            let is_plain = plain(folder, &file);
            if is_plain && (p.access == Access::Auto || given.files) {
                return Verdict::Yes;
            }
            let always = is_plain.then(|| (t("Allow changes to the project’s files for this chat").to_string(), String::new(), Right::Files));
            Verdict::Ask(Question { text: say("Can {0} change {1}?", &[&who, &short(folder, &file)]), about: if is_plain { String::new() } else { file }, always })
        }
        "Bash" => Verdict::Ask(Question { text: say("Can {0} run this command on your computer?", &[&who]), about: word("command"), always: None }),
        _ => Verdict::No("Only the tools you were given can be used here."),
    }
}

impl Chat {
    /// Puts it to the person. Nothing when something else is asked already.
    fn pose_right(&mut self, q: Question) -> Option<Receiver<Said>> {
        if self.is_asking() {
            return None;
        }
        let (to, said) = channel();
        let yes = t("Allow").to_string();
        let one = |label: String| Choice { label, about: String::new(), mood: None };
        let mut options = vec![one(yes.clone())];
        options.extend(q.always.iter().map(|a| Choice { about: a.1.clone(), ..one(a.0.clone()) }));
        options.push(one(t("Do not allow").into()));
        let text = if q.about.is_empty() { q.text } else { format!("{}\n{}", q.text, cut(&q.about)) };
        self.pose(text, options, Asker::Right(Waits { to, yes, always: q.always.map(|a| (a.0, a.2)) }));
        Some(said)
    }
}
/// A long command is not cut out of sight: its end can be what matters.
fn cut(s: &str) -> String {
    let n = s.chars().count();
    if n <= 700 { s.into() } else { format!("{} … {}", s.chars().take(400).collect::<String>(), s.chars().skip(n - 280).collect::<String>()) }
}
impl Waits {
    pub fn answer(self, said: Option<String>, given: &mut Given) {
        let yes = match said {
            Some(s) if s == self.yes => Ok(()),
            Some(s) => match self.always {
                Some((label, right)) if label == s => {
                    match right {
                        Right::Site(s) => given.sites.push(s),
                        Right::Files => given.files = true,
                        Right::Exports => given.exports = true,
                        Right::Service(s) => given.services.push(s),
                    }
                    Ok(())
                }
                _ if s == t("Do not allow") => Err("The person does not allow it. Do without, and do not try another way.".into()),
                // They wrote something instead.
                _ => Err(format!("The person did not allow it, and said: {s}")),
            },
            None => Err("The person did not answer.".into()),
        };
        let _ = self.to.send(yes);
    }
}

/// A program asks before it uses a tool. Gives back who waits when another question is open.
pub(super) fn may(k: &mut Kalka, i: usize, tool: &str, args: &Value, reply: Sender<Said>) -> Option<Sender<Said>> {
    let c = &k.agents.chats[i];
    let tab = k.tabs.iter().find(|t| c.is_of(t));
    let folder = tab.and_then(|t| t.path.as_deref()).filter(|p| kalka_here::is_dir(&p));
    let (p, who) = (c.prefs(&k.own.prefs), super::crew::name(c.who));
    let v = match c.linked.of(tool) {
        // It was told of it before the person said no.
        Some(s) if c.without.contains(&s.id) => Verdict::No("The person does not want this service in this conversation. Do without."),
        Some(s) => at_service(&p, &c.given, s, who, args),
        None => verdict(&p, &c.given, folder, who, tool, args),
    };
    let c = &mut k.agents.chats[i];
    match v {
        Verdict::Yes => drop(reply.send(Ok(()))),
        Verdict::No(why) => drop(reply.send(Err(why.into()))),
        Verdict::Ask(q) => {
            if c.is_asking() {
                return Some(reply);
            }
            // The person's answer goes straight to the program.
            c.pose_to(q, reply)
        }
    }
    None
}
impl Chat {
    fn pose_to(&mut self, q: Question, to: Sender<Said>) {
        if self.pose_right(q).is_some()
            && let Some(Asker::Right(w)) = self.asker()
        {
            w.to = to
        }
    }
}
/// The same for a site the app itself asks for a conversation. `None`: go on, or it is refused.
pub(crate) enum Site {
    Open,
    Asked(Receiver<Said>),
    /// Another question is open: later.
    Later,
}
pub(crate) fn look(k: &mut Kalka, chat: u64, name: &str) -> Site {
    let Some(i) = k.agents.chats.iter().position(|c| c.number == chat) else { return Site::Open };
    let c = &k.agents.chats[i];
    let who = super::crew::name(c.who);
    match at_site(&c.prefs(&k.own.prefs), &c.given, name.into(), say("Can {0} look at {1}?", &[&who, &name]), String::new()) {
        Verdict::Ask(q) => k.agents.chats[i].pose_right(q).map_or(Site::Later, Site::Asked),
        _ => Site::Open,
    }
}

/// The same before files of the design are written beside it.
pub(super) fn exports(k: &mut Kalka, chat: u64) -> Site {
    let Some(i) = k.agents.chats.iter().position(|c| c.number == chat) else { return Site::Open };
    let c = &k.agents.chats[i];
    if c.given.exports || !super::craft::asks(c.prefs(&k.own.prefs).access) {
        return Site::Open;
    }
    let always = (t("Allow exports for this chat").to_string(), String::new(), Right::Exports);
    let q = Question { text: super::craft::question(super::crew::name(c.who)), about: String::new(), always: Some(always) };
    k.agents.chats[i].pose_right(q).map_or(Site::Later, Site::Asked)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn a_site_is_the_one_that_is_reached() {
        assert_eq!(site("https://www.Example.com/a?b").as_deref(), Some("example.com"));
        assert_eq!(site("https://figma.com@evil.io:8080/x").as_deref(), Some("evil.io"));
        assert_eq!(site("https://evil.io\\@figma.com").as_deref(), Some("evil.io"));
        assert!(site("file:///etc/passwd").is_none() && site("https:///x").is_none());
    }

    #[test]
    fn the_settings_say_what_is_asked() {
        let root = std::env::temp_dir().join(format!("kalka-rights-{}", kalka_here::run_number()));
        kalka_here::fs::create_dir_all(root.join("site")).unwrap();
        let (dir, mut p, mut given) = (Some(root.as_path()), Prefs::default(), Given::default());
        let say = |p: &Prefs, g: &Given, tool: &str, args: Value| match verdict(p, g, dir, "Pebble", tool, &args) {
            Verdict::Yes => "yes",
            Verdict::No(_) => "no",
            Verdict::Ask(q) if q.always.is_some() => "ask, always",
            Verdict::Ask(_) => "ask",
        };
        let at = |f: &str| json!({ "file_path": root.join(f) });
        p.access = Access::Ask;
        assert_eq!((say(&p, &given, "Write", at("site/a.css")), say(&p, &given, "Bash", json!({ "command": "ls" }))), ("ask, always", "ask"));
        given.files = true;
        for (f, what) in [("site/new/a.css", "yes"), (".git/hooks/x", "ask"), ("pages/one.html", "ask"), ("../x", "ask"), ("site/.env", "ask")] {
            assert_eq!(say(&p, &given, "Edit", at(f)), what, "{f}")
        }
        #[cfg(unix)]
        {
            std::os::unix::fs::symlink("/etc", root.join("out")).unwrap();
            assert_eq!(say(&p, &given, "Edit", at("out/passwd")), "ask")
        }
        p.access = Access::Look;
        assert_eq!(say(&p, &given, "Edit", at("site/a.css")), "no");
        p.access = Access::Full;
        assert_eq!((say(&p, &given, "Bash", json!({})), say(&p, &given, "Edit", at("pages/one.html"))), ("yes", "yes"));
        for (web, what) in [(Web::Off, "no"), (Web::Ask, "ask, always"), (Web::On, "yes")] {
            p.web = web;
            assert_eq!(say(&p, &given, "WebFetch", json!({ "url": "https://a.org/x" })), what)
        }
        kalka_here::fs::remove_dir_all(root).unwrap()
    }

    #[test]
    fn a_library_is_free_and_another_server_is_asked_for() {
        let of = |library| super::super::linked::Known { id: "x".into(), key: "x".into(), name: "X".into(), library };
        let (mut p, mut given) = (Prefs::default(), Given::default());
        let say = |p: &Prefs, g: &Given, library| match at_service(p, g, &of(library), "Pebble", &json!({ "q": 1 })) {
            Verdict::Yes => "yes",
            Verdict::No(_) => "no",
            Verdict::Ask(q) => if q.about == "q: 1" && q.always.is_some() { "ask" } else { "?" },
        };
        for (a, what) in [(Access::Look, "no"), (Access::Ask, "ask"), (Access::Auto, "ask"), (Access::Full, "yes")] {
            p.access = a;
            assert_eq!((say(&p, &given, true), say(&p, &given, false)), ("yes", what), "{a:?}")
        }
        p.access = Access::Ask;
        given.services.push("x".into());
        assert_eq!(say(&p, &given, false), "yes")
    }
}
