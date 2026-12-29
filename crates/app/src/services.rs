// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The MCP servers the person connected, ready to be given to an agent.
use crate::secrets::Secrets;
use crate::{Kalka, t};
pub use kalka_chat::Reach;
use kalka_gfx::Face;
use kalka_net::{End, Net, Pass, Refusal};
use kalka_prefs::{Auth, Link, command_words, slug, variables_of};
use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, Ordering};

/// A server an agent can call now.
pub struct Service {
    pub name: String,
    /// For the settings of an agent: a few plain signs, never `kalka` nor one given twice.
    pub key: String,
    pub reach: Reach,
    /// It only shows references: its tools can be called without asking.
    pub library: bool,
    /// To ask for its key again.
    pub link: Link,
}
/// A server that cannot be called, and why. Give it to [`Kalka::lost`].
pub struct Lost {
    id: String,
    pub name: String,
    pub why: String,
    /// It takes a new sign-in.
    pub(crate) over: bool,
}

/// The servers that are on, before their keys are read.
pub struct Services {
    links: Vec<Link>,
    secrets: Secrets,
}

impl Kalka {
    /// All the servers that are on, whatever a conversation leaves out.
    pub fn services(&self) -> Services {
        Services::of(self.own.prefs.links_on().into_iter().cloned().collect(), &self.secrets)
    }
    /// Says on the settings' page what was wrong with a server.
    pub fn lost(&mut self, l: Lost) {
        if l.over {
            let name = Link { id: l.id.clone(), ..Link::default() }.key_name();
            self.own.prefs.set(|p| p.keys.retain(|k| *k != name))
        }
        self.settings.links.wrong.insert(l.id, l.why);
    }
}
impl Lost {
    /// A server that no longer knows the person.
    pub(crate) fn over(l: &Link) -> Lost {
        Lost { id: l.id.clone(), name: l.name.clone(), why: why(Refusal::Over), over: true }
    }
}
impl Services {
    /// Only this one.
    pub(crate) fn one(l: &Link, secrets: &Secrets) -> Services {
        Services { links: vec![l.clone()], secrets: secrets.clone() }
    }
    pub(crate) fn of(links: Vec<Link>, secrets: &Secrets) -> Services {
        Services { links, secrets: secrets.clone() }
    }
    pub(crate) fn none(secrets: &Secrets) -> Services {
        Services { links: vec![], secrets: secrets.clone() }
    }
    pub fn is_empty(&self) -> bool {
        self.links.is_empty()
    }
    /// One takes a sign-in, which ends by itself.
    pub(crate) fn sign_in(&self) -> bool {
        self.links.iter().any(|l| l.auth == Auth::Browser)
    }
    /// Reads their keys, and renews those about to end. It waits: from a thread of your own.
    pub fn ready(self, net: &Net) -> (Vec<Service>, Vec<Lost>) {
        let (mut all, mut lost) = (Vec::<Service>::new(), vec![]);
        for l in self.links {
            match reach(&l, &self.secrets, net) {
                Ok(reach) => {
                    let of = |n| if n < 2 { bare(&l.name) } else { format!("{}-{n}", bare(&l.name)) };
                    let key = (1..).map(of).find(|k| k != "kalka" && !all.iter().any(|s| s.key == *k)).unwrap_or_default();
                    all.push(Service { key, reach, library: l.library().is_some(), name: l.name.clone(), link: l })
                }
                Err((over, why)) => lost.push(Lost { id: l.id, name: l.name, why, over }),
            }
        }
        (all, lost)
    }
}
fn bare(name: &str) -> String {
    let plain: String = slug(name).chars().filter(|c| c.is_ascii_alphanumeric() || *c == '-').take(40).collect();
    let plain = plain.trim_matches('-');
    if plain.is_empty() { "service".into() } else { plain.into() }
}

fn reach(l: &Link, secrets: &Secrets, net: &Net) -> Result<Reach, (bool, String)> {
    let name = l.key_name();
    let read = || secrets.read(&name).map_err(|e| (false, e.to_string()))?.ok_or_else(|| (true, t("Your computer no longer has the key of this service.").to_string()));
    let token = match l.auth {
        Auth::None | Auth::Env => None,
        Auth::Token => Some(read()?),
        Auth::Browser => {
            // Some servers take what renews a key once: two agents that start together must not both send it.
            static ONE: Mutex<()> = Mutex::new(());
            let _one = ONE.lock();
            let mut pass = Pass::read(&read()?).ok_or_else(|| (true, why(Refusal::Over)))?;
            if pass.is_late() {
                match pass.renewed(net) {
                    Ok(p) => {
                        secrets.write(&name, Some(&p.written())).map_err(|e| (false, e.to_string()))?;
                        pass = p
                    }
                    Err(e) => return Err((matches!(e, Refusal::Over), why(e))),
                }
            }
            Some(pass.token)
        }
    };
    if !l.url.is_empty() {
        return Ok(Reach::Web { url: l.url.clone(), token });
    }
    let variables = if l.auth == Auth::Env { variables_of(&read()?).unwrap_or_default() } else { vec![] };
    let words = command_words(&l.command).ok_or_else(|| (false, t("This command cannot be read.").to_string()))?;
    Ok(Reach::Program { words, variables })
}

/// What the browser opens to come back: an address of this app (`mac/Info.plist`). It says nothing: the sign-in itself
/// never goes that way.
const BACK: &str = if kalka_ui::TRIAL { "kalka-rust://back" } else { "kalka://back" };
/// A sign-in has ended in the browser: the window comes back by itself, where no address of its own brings it.
static ENDED: AtomicBool = AtomicBool::new(false);
/// Whether the system knows the address: only an app in its folder has one, on a Mac.
fn has_address() -> bool {
    cfg!(target_os = "macos") && std::env::current_exe().is_ok_and(|p| p.parent().is_some_and(|p| p.ends_with("Contents/MacOS")))
}
pub(crate) fn woken(cx: &mut kalka_ui::Cx) {
    if ENDED.swap(false, Ordering::Relaxed) && !has_address() {
        cx.front()
    }
}

/// The page a sign-in leaves in the browser. Its words are found now, on the window's thread; it is written on the
/// one that waits. It brings its own fonts, as it asks nothing of anyone.
pub(crate) fn last_page() -> impl Fn(End) -> String + Send + Sync + 'static {
    last_page_with(has_address())
}
fn last_page_with(address: bool) -> impl Fn(End) -> String + Send + Sync + 'static {
    let lang = crate::words::LANGUAGES[crate::words::now()].0;
    let again = t("Go back to Kalka to try again.");
    let words = [(t("You are signed in"), t("You can close this tab and go back to Kalka.")), (t("Sign-in cancelled"), again), (t("The sign-in did not work"), again)];
    let open = t("Open Kalka");
    move |how| {
        ENDED.store(true, Ordering::Relaxed);
        // The browser asks the person before it opens an app: the button is there for who said no, or closed that.
        let (go, button) = match address {
            true => (format!("<meta http-equiv=\"refresh\" content=\"0;url={BACK}\">"), format!("<a href=\"{BACK}\">{open}</a>")),
            false => Default::default(),
        };
        let (title, text) = match how {
            End::Done => words[0],
            End::Declined => words[1],
            End::Failed => words[2],
        };
        // Each part of an alphabet is a family of its own: a browser goes from one to the next by itself.
        let (mut fonts, mut lists) = (String::new(), [String::new(), String::new()]);
        for ((face, name), list) in [(Face::Display, "Title"), (Face::Regular, "Words")].into_iter().zip(&mut lists) {
            let names = face.files().iter().enumerate().map(|(i, b)| {
                fonts += &format!("@font-face{{font-family:{name}{i};font-weight:100 900;src:url(data:font/ttf;base64,{})}}\n", kalka_agent::base64(b));
                format!("{name}{i}")
            });
            *list = names.collect::<Vec<_>>().join(",");
        }
        let [titles, body] = &lists;
        let page = include_str!("signed_in.html").replace("{lang}", lang).replace("{titles}", titles).replace("{words}", body);
        page.replace("{title}", title).replace("{text}", text).replace("{fonts}", &fonts).replace("{go}", &go).replace("{button}", &button)
    }
}

pub(crate) fn why(r: Refusal) -> String {
    let words = match r {
        Refusal::NoWay => "This server does not say how to sign in.",
        Refusal::Stranger => "This server only signs in the apps it knows, and Kalka is not one of them.",
        Refusal::Declined => "You said no in your browser.",
        Refusal::No => "This server refused the sign-in.",
        Refusal::Late => "The sign-in timed out.",
        Refusal::NoReturn => "Your browser could not come back to Kalka.",
        Refusal::Over => "Sign in again: this server ended your session.",
        Refusal::Net(e) => return crate::words::why(&e.to_string()),
    };
    t(words).into()
}

#[cfg(test)]
#[test]
fn the_last_page_is_whole_and_in_the_language_of_the_app() {
    for l in crate::words::LANGUAGES {
        crate::words::speak(l.0);
        let page = last_page();
        for (how, words) in [(End::Done, "You are signed in"), (End::Declined, "Sign-in cancelled"), (End::Failed, "The sign-in did not work")] {
            let s = page(how);
            assert!(s.contains(&format!("<html lang=\"{}\">", l.0)) && s.contains(&format!("<h1>{}</h1>", t(words))));
            assert!(!s.contains("{go") && !s.contains("{button") && !s.contains(BACK));
            let with = last_page_with(true)(how);
            assert!(with.contains(&format!("0;url={BACK}\"")) && with.contains(&format!(">{}</a>", t("Open Kalka"))));
            assert!(!s.contains("{title") && !s.contains("{words") && !s.contains("{text") && !s.contains("http"), "{how:?}");
            if let Ok(to) = std::env::var("KALKA_SHOTS") {
                kalka_here::fs::write(format!("{to}/signed-{}-{how:?}.html", l.0), with).unwrap()
            }
        }
    }
    crate::words::speak("en");
}
