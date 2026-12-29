// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The Kalka server of a team: its card on the page Account, and the small window where a person signs in,
//! over whatever they were doing.
use crate::bell::Tone;
use super::bricks::{field, hint, icon_word, line_button};
use super::links;
use super::key_window::Hidden;
use super::msg;
use crate::{Kalka, t};
use kalka_net::{Company, Found, Member, Net, Refused, Server, server_address};
use kalka_prefs::Account;
use kalka_ui::theme::*;
use kalka_ui::{Icon, Key, Mods, Ui, bx, txt};
use std::sync::mpsc::Receiver;

const GUIDE: &str = "https://github.com/leyscore/kalka/tree/main/server#readme";

#[derive(Clone, Debug)]
pub enum Msg {
    Open,
    Close,
    Address(String),
    /// Looks for the server at the address.
    Find,
    /// Another one than the one that was found.
    Another,
    Email(String),
    Password(Hidden),
    Enter,
    /// Opens the page of the person's company.
    Company,
    Back(Hidden),
    CameBack,
    /// The page of the server.
    Page,
    /// The plan of the team, on Kalka Cloud.
    Plan,
    SignOut,
}
fn say(m: Msg) -> super::Msg {
    super::Msg::Server(m)
}
fn on(m: Msg) -> crate::Msg {
    msg(say(m))
}

#[derive(Default)]
pub struct State {
    window: Option<Window>,
    /// Who the server says is there, or that nobody is any more.
    seen: Option<(String, Receiver<Option<Option<Member>>>)>,
    leaving: Option<Receiver<Result<(), String>>>,
}
impl State {
    pub fn is_open(&self) -> bool {
        self.window.is_some()
    }
}

enum Told {
    Found(String, Result<Found, String>),
    In(Result<Account, String>),
}
#[derive(Default)]
struct Window {
    address: String,
    found: Option<(String, Found)>,
    email: String,
    password: Hidden,
    /// Goes on in the browser.
    company: Option<Company>,
    back: Hidden,
    busy: Option<(Net, Receiver<Told>)>,
    problem: Option<String>,
    /// What waits for the sign-in.
    then: Option<crate::Msg>,
}
impl Drop for Window {
    fn drop(&mut self) {
        if let Some((net, _)) = self.busy.take() {
            kalka_here::thread::spawn(move || net.stop());
        }
    }
}

/// Opens the window, on the server the person had if their session ended.
pub fn open(k: &mut Kalka, then: Option<crate::Msg>) {
    if crate::cloud::in_cloud() {
        return k.sign_in_again(then);
    }
    let a = &k.own.prefs.account;
    let known = !a.url.is_empty();
    k.pop = None;
    let mut w = Window::default();
    (w.address, w.email, w.then) = (a.url.clone(), a.email.clone(), then);
    k.settings.server.window = Some(w);
    if known {
        find(k)
    }
}

/// The same, on the server an address of ours names. The person does the rest.
pub fn open_at(k: &mut Kalka, url: String) {
    open(k, None);
    if let Some(w) = &mut k.settings.server.window {
        if w.address != url {
            w.email.clear()
        }
        w.address = url
    }
    find(k)
}

/// Asks the server who is signed in: it may have ended the session, or changed what they may do.
pub fn look(k: &mut Kalka) {
    let Some(place) = k.server() else { return };
    let url = place.url.clone();
    let told = k.apart(move || place.open().ok()?.me(&Net::new()).ok());
    k.settings.server.seen = Some((url, told))
}

pub fn update(k: &mut Kalka, m: Msg) {
    match m {
        Msg::Open => return open(k, None),
        Msg::Close => return k.settings.server.window = None,
        Msg::SignOut => return sign_out(k),
        Msg::Page => {
            let there = k.settings.server.window.as_ref().and_then(|w| w.found.as_ref()).map(|f| f.0.clone());
            return go(k, &there.unwrap_or(k.own.prefs.account.url.clone()));
        }
        Msg::Plan => {
            if let Some(p) = plan_of(&k.own.prefs.account.url) {
                go(k, &p)
            }
            return;
        }
        _ => {}
    }
    let Some(w) = k.settings.server.window.as_mut().filter(|w| w.busy.is_none()) else { return };
    match m {
        Msg::Address(s) => (w.address, w.problem) = (s, None),
        Msg::Email(s) => (w.email, w.problem) = (s, None),
        Msg::Password(s) => (w.password, w.problem) = (s, None),
        Msg::Another => (w.found, w.company, w.problem, w.password, w.back) = (None, None, None, Hidden::default(), Hidden::default()),
        Msg::Find => find(k),
        Msg::Enter => {
            let (email, password) = (w.email.trim().to_string(), w.password.0.clone());
            if !email.is_empty() && !password.is_empty() {
                enter(k, move |net, url| Server::enter(net, url, &email, &password))
            }
        }
        Msg::Company => {
            let Some((url, Found { company: Some((_, start)), .. })) = &w.found else { return };
            match Company::new(url, start) {
                Ok(c) => {
                    let page = c.page.clone();
                    (w.company, w.back, w.problem) = (Some(c), Hidden::default(), None);
                    go(k, &page)
                }
                Err(e) => w.problem = Some(crate::services::why(e)),
            }
        }
        // Pasted whole, there is nothing more to ask. Typed, it goes on after the first sign of the code.
        Msg::Back(s) => {
            let whole = s.0.len() > w.back.0.len() + 8 && w.company.as_ref().is_some_and(|c| c.code(&s.0).is_some());
            (w.back, w.problem) = (s, None);
            if whole {
                come_back(k)
            }
        }
        Msg::CameBack => come_back(k),
        _ => {}
    }
}
fn go(k: &mut Kalka, page: &str) {
    if !(k.browse)(page) {
        k.say_so(Tone::Wrong, t("Your browser could not be opened.").into())
    }
}

fn find(k: &mut Kalka) {
    let Some(w) = &mut k.settings.server.window else { return };
    let Some(url) = server_address(&w.address) else {
        return w.problem = Some(t("This is not the address of a server. It looks like kalka.example.com.").into());
    };
    let net = Net::new();
    let of = net.clone();
    let told = k.apart(move || {
        let found = Server::look(&of, &url).map_err(why);
        Told::Found(url, found)
    });
    wait(k, net, told)
}

fn come_back(k: &mut Kalka) {
    let Some(w) = &mut k.settings.server.window else { return };
    if w.back.0.trim().is_empty() {
        return;
    }
    let Some(code) = w.company.as_ref().and_then(|c| c.code(&w.back.0)) else {
        return w.problem = Some(t("This is not the address this sign-in ended at. Copy it whole from your browser.").into());
    };
    // A code is worth one try.
    let Some(c) = w.company.take() else { return };
    w.back = Hidden::default();
    enter(k, move |net, _| c.enter(net, &code))
}

/// Signs in, and keeps the key of the session in the system's store.
fn enter(k: &mut Kalka, how: impl FnOnce(&Net, &str) -> Result<(Server, Member), Refused> + Send + 'static) {
    let Some(url) = k.settings.server.window.as_ref().and_then(|w| w.found.as_ref()).map(|f| f.0.clone()) else { return };
    let (net, secrets, last) = (Net::new(), k.secrets.clone(), k.own.prefs.account.clone());
    let of = net.clone();
    let told = k.apart(move || {
        Told::In((|| {
            let (server, me) = how(&of, &url).map_err(why)?;
            let a = Account { url, id: me.id, name: me.name, email: me.email, role: me.role, ..Account::default() };
            if let Err(e) = secrets.write(&a.key_name(), Some(&server.token)) {
                // Nobody would ever use it, nor end it.
                let _ = server.leave(&of);
                return Err(e.to_string());
            }
            if !last.url.is_empty() && last.url != a.url {
                let _ = secrets.write(&last.key_name(), None);
            }
            Ok(a)
        })())
    });
    wait(k, net, told)
}
fn wait(k: &mut Kalka, net: Net, told: Receiver<Told>) {
    if let Some(w) = &mut k.settings.server.window {
        (w.busy, w.problem) = (Some((net, told)), None)
    }
}

fn sign_out(k: &mut Kalka) {
    // Whoever signs in next is not the one these rooms know.
    k.leave_rooms();
    let a = k.own.prefs.account.clone();
    let (name, secrets) = (a.key_name(), k.secrets.clone());
    let key = name.clone();
    k.settings.server.leaving = Some(k.apart(move || {
        let token = secrets.read(&key).ok().flatten();
        let gone = secrets.write(&key, None).map_err(|e| e.to_string());
        // A server that does not answer ends it by itself, later.
        if let Some(token) = token {
            let _ = Server { url: a.url, token }.leave(&Net::new());
        }
        gone
    }));
    k.settings.server.seen = None;
    k.settings.team = Default::default();
    k.own.prefs.set(|p| {
        p.keys.retain(|k| *k != name);
        p.account = Account::default()
    })
}

/// Reads what the server said. Gives back what waited for the sign-in.
pub fn woken(k: &mut Kalka) -> Option<crate::Msg> {
    if let Some(Err(e)) = k.settings.server.leaving.as_ref().and_then(|l| l.try_recv().ok()) {
        k.say_so(Tone::Wrong, e)
    }
    let s = &mut k.settings.server;
    if let Some((url, seen)) = s.seen.as_ref().and_then(|(url, l)| Some((url.clone(), l.try_recv().ok()?))) {
        s.seen = None;
        match seen {
            Some(None) => k.session_over(&url),
            Some(Some(me)) if k.own.prefs.account.url == url => k.own.prefs.set(|p| (p.account.name, p.account.email, p.account.role) = (me.name, me.email, me.role)),
            _ => {}
        }
    }
    let w = k.settings.server.window.as_mut()?;
    let told = w.busy.as_ref()?.1.try_recv().ok()?;
    w.busy = None;
    match told {
        Told::Found(url, Ok(f)) => w.found = Some((url, f)),
        Told::Found(_, Err(e)) => w.problem = Some(crate::words::why(&e)),
        Told::In(Err(e)) => (w.problem, w.password) = (Some(e), Hidden::default()),
        Told::In(Ok(mut a)) => {
            let then = w.then.take();
            a.server = w.found.take().map(|f| f.1.name).unwrap_or_default();
            k.settings.server.window = None;
            k.own.prefs.set(|p| {
                let last = p.account.key_name();
                p.keys.retain(|k| *k != last);
                p.keys.push(a.key_name());
                p.account = a
            });
            k.settings.team = Default::default();
            super::arrive(k);
            return then;
        }
    }
    None
}

pub(crate) fn why(r: Refused) -> String {
    let words = match r {
        Refused::NotThere => "No Kalka server answers at this address.",
        Refused::Wrong => "Wrong email or password.",
        Refused::Often => "Too many attempts. Wait a few minutes and try again.",
        Refused::Off => "This account is turned off on the server. Ask an administrator.",
        Refused::ByCompany => "This server signs people in with single sign-on.",
        Refused::Over => "This sign-in is over or was not started here. Try again.",
        Refused::Ended => "Your session on this server ended. Sign in again.",
        Refused::NotAllowed => "Only an administrator of the server can do this.",
        Refused::Large => "This file is too large for the server.",
        Refused::Plan(words) if !words.is_empty() => return words,
        Refused::Plan(_) | Refused::Failed => "The server could not do this. Try again in a moment.",
        Refused::Net(kalka_net::Error::Away(_) | kalka_net::Error::Late(_)) => "Can’t reach this server. Check the address and your connection.",
        Refused::Net(e) => return crate::words::why(&e.to_string()),
    };
    t(words).into()
}

// ---- the page Account

/// The server among the places files are shared from.
pub fn entry_of_it<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>) {
    let a = &k.own.prefs.account;
    let logo = |ui: &mut Ui<'a, crate::Msg>| links::sign(ui, Icon::Server, 40.0);
    if a.url.is_empty() {
        let about = "One place for your team’s files, where you can work on them together at any hour.";
        let end = |ui: &mut Ui<'a, crate::Msg>| _ = line_button(ui, "in", "Sign in", say(Msg::Open));
        return links::entry(ui, "server", logo, t("Kalka server"), t(about), None, false, end, None);
    }
    let is_in = k.server().is_some();
    let name = if is_in { crate::words::say("Signed in to {0} as {1}", &[&a.server, &a.name]) } else { t("Your session on this server ended. Sign in again.").into() };
    let place = a.url.split_once("://").map_or(a.url.as_str(), |u| u.1);
    let about = if is_in { format!("{}, {place}", role(&a.role)) } else { place.into() };
    let end = |ui: &mut Ui<'a, crate::Msg>| {
        if is_in {
            line_button(ui, "page", "Open server page", say(Msg::Page));
        } else {
            line_button(ui, "again", "Sign in", say(Msg::Open));
        }
        line_button(ui, "out", "Sign out", say(Msg::SignOut));
    };
    links::entry(ui, "server", logo, &name, &about, None, false, end, None)
}
/// What there is to read about it.
pub fn more_of_it<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>) {
    ui.row("links", bx().fill_w().gap(20.0).pads(super::bricks::HANGS, 8.0, 0.0, 0.0), |ui| {
        icon_word(ui, Icon::External, "What is a Kalka server?", INK_MUTED, msg(super::Msg::Web(GUIDE)));
        if plan_of(&k.own.prefs.account.url).is_some() {
            icon_word(ui, Icon::External, "Plan and billing", INK_MUTED, msg(say(Msg::Plan)))
        }
    });
}
/// The page of a Kalka Cloud workspace's plan: its server is `/w/` and sixteen signs. Other servers have none.
fn plan_of(url: &str) -> Option<String> {
    let (cloud, id) = url.trim_end_matches('/').split_once("/w/")?;
    let host = cloud.split_once("://")?.1;
    let is_id = id.len() == 16 && id.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit());
    (is_id && !host.is_empty() && !host.contains('/')).then(|| format!("{cloud}/billing/{id}"))
}
pub(super) fn role(r: &str) -> &'static str {
    t(match r {
        "admin" => "Administrator",
        "editor" => "Editor",
        _ => "Viewer",
    })
}

// ---- the window

pub fn window<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>) {
    let Some(w) = &k.settings.server.window else { return };
    let typed = !w.password.0.is_empty() || w.company.is_some() || w.found.is_none() && w.address != k.own.prefs.account.url;
    ui.dialog_held("sign-in", 384.0, on(Msg::Close), typed, |ui| {
        let (name, at) = w.found.as_ref().map_or((t("Kalka server"), ""), |(url, f)| (f.name.as_str(), url.split_once("://").map_or("", |u| u.1)));
        ui.dialog_head(name, at, on(Msg::Close));
        ui.col("in", bx().fill_w().gap(8.0).pads(20.0, 0.0, 20.0, 20.0), |ui| match &w.found {
            None => address(w, ui),
            Some((_, f)) if f.empty => {
                said(ui, "This server isn’t set up yet. Open its page to create the first administrator.");
                buttons(ui, w, "Open server page", Msg::Page)
            }
            Some(_) if w.company.is_some() => {
                said(ui, "Once signed in, the browser shows a page of your server. Copy its address, and paste it here.");
                put(ui, "back", "The address of the page", &w.back.0, hint("").auto(), |s| Msg::Back(Hidden(s)), Msg::CameBack);
                problem(ui, w);
                icon_word(ui, Icon::External, "Open the browser again", INK_MUTED, on(Msg::Company));
                buttons(ui, w, "Continue", Msg::CameBack)
            }
            Some((_, f)) => door(w, f, ui),
        });
    })
}

fn address<'a>(w: &'a Window, ui: &mut Ui<'a, crate::Msg>) {
    said(ui, "Sign in to the server your team keeps its files on.");
    put(ui, "address", "Server address", &w.address, hint("kalka.example.com").auto(), Msg::Address, Msg::Find);
    problem(ui, w);
    buttons(ui, w, "Continue", Msg::Find)
}

fn door<'a>(w: &'a Window, f: &'a Found, ui: &mut Ui<'a, crate::Msg>) {
    if let Some((label, _)) = &f.company {
        let words = if label.is_empty() { t("Sign in with your company").to_string() } else { crate::words::say("Sign in with {0}", &[label]) };
        ui.row("company", bx().fill_w().h(32.0).center().round(8.0).bg(if f.password { FIELD } else { ACCENT }).hover(if f.password { FIELD_HOVER } else { ACCENT_HOVER }), |ui| {
            ui.text(words, txt(13.0).medium().color(if f.password { INK } else { kalka_ui::Ink::WHITE }));
        })
        .on_click(on(Msg::Company));
    }
    if f.password {
        let (first, second) = (hint(""), hint("").secret());
        // Known from the last time, the email is not what is left to type.
        let (first, second) = if w.email.is_empty() { (first.auto(), second) } else { (first, second.auto()) };
        put(ui, "email", "Email", &w.email, first, Msg::Email, Msg::Enter);
        put(ui, "password", "Password", &w.password.0, second, |s| Msg::Password(Hidden(s)), Msg::Enter);
    }
    problem(ui, w);
    ui.row("other", bx().h(24.0).mid(), |ui| {
        let ink = if ui.hot() { INK } else { INK_MUTED };
        ui.text(t("Use another server"), txt(13.0).color(ink));
    })
    .on_click(on(Msg::Another));
    if f.password {
        buttons(ui, w, "Sign in", Msg::Enter)
    } else if f.company.is_none() {
        said(ui, "This server lets nobody sign in for now. Ask an administrator.")
    }
}

fn said(ui: &mut Ui<'_, crate::Msg>, words: &'static str) {
    ui.text(t(words), txt(13.0).color(INK_MUTED).line(18.0).wrap().fill());
}
fn put<'a>(ui: &mut Ui<'a, crate::Msg>, key: &str, name: &'static str, value: &str, f: kalka_ui::Field, typed: impl Fn(String) -> Msg + 'static, enter: Msg) {
    ui.col((key, "of"), bx().fill_w().gap(6.0).pads(0.0, 4.0, 0.0, 0.0), |ui| {
        ui.text(t(name), txt(13.0).medium().line(18.0));
        field(ui, key, value, f, 0.0, move |s| say(typed(s)), true).on_key(Key::Enter, Mods::NONE, on(enter));
    });
}
fn problem(ui: &mut Ui<'_, crate::Msg>, w: &Window) {
    if let Some(p) = &w.problem {
        ui.text(p.clone(), txt(13.0).color(DANGER).line(18.0).wrap().fill());
    }
}
fn buttons(ui: &mut Ui<'_, crate::Msg>, w: &Window, go: &'static str, m: Msg) {
    let words = match (w.busy.is_some(), w.found.is_some()) {
        (false, _) => go,
        (true, false) => "Looking…",
        (true, true) => "Signing in…",
    };
    ui.row("buttons", bx().fill_w().h(30.0).mid().gap(8.0).pads(0.0, 10.0, 0.0, 0.0), |ui| {
        ui.push();
        ui.text_button("no", t("Cancel"), false, on(Msg::Close));
        ui.text_button("go", t(words), w.found.is_some() || !w.address.trim().is_empty(), on(m));
    });
}

/// Every state of the card and of the window, for the test that reads them in another language.
#[cfg(test)]
pub fn show(k: &mut Kalka, n: usize) -> bool {
    let all = [Refused::NotThere, Refused::Wrong, Refused::Often, Refused::Off, Refused::ByCompany, Refused::Over, Refused::Failed, Refused::Net(kalka_net::Error::Away("a.b".into()))];
    let found = |empty, password, company: Option<&str>| Some(("https://a.b".to_string(), Found { name: "A".into(), empty, password, company: company.map(|l| (l.into(), "/in".into())) }));
    let mut w = Window::default();
    w.problem = Some(all.into_iter().map(why).nth(n % 8).unwrap_or_default());
    w.found = match n {
        0..8 => None,
        8 => found(true, true, None),
        9 => found(false, true, Some("SSO")),
        10 => found(false, false, Some("")),
        11 => found(false, false, None),
        _ => found(false, false, Some("SSO")),
    };
    w.company = (n == 12).then(|| Company::new("https://a.b", "/in").ok()).flatten();
    k.settings.server.window = (n < 13).then_some(w);
    let role = ["admin", "editor", "viewer", ""].get(n.saturating_sub(13)).copied().unwrap_or_default();
    let a = Account { url: "https://a.b".into(), server: "A".into(), name: "Ada".into(), role: role.into(), ..Account::default() };
    let key = a.key_name();
    k.own.prefs.set(|p| (p.account, p.keys) = (a, if role.is_empty() { vec![] } else { vec![key] }));
    n < 17
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_workspace_of_the_cloud_has_a_plan() {
        assert_eq!(plan_of("https://cloud.example/w/abcdefgh01234567/").as_deref(), Some("https://cloud.example/billing/abcdefgh01234567"));
        for a in ["https://kalka.example.com", "https://cloud.example/w/short", "https://cloud.example/x/w/abcdefgh01234567", "https://cloud.example/w/ABCDEFGH01234567", "/w/abcdefgh01234567", ""] {
            assert_eq!(plan_of(a), None, "{a}")
        }
    }
}
