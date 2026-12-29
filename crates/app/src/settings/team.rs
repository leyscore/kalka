// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The people of the Kalka server someone runs: who they are, what they may do, and how others join.
//! Only an administrator has this page.
use crate::bell::Tone;
use super::bricks::{field, hint, icon_button, line_button, part, part_with, row, row_of};
use super::{msg, server};
use crate::shell::Pop;
use crate::words::say;
use crate::{Kalka, state::now, t};
use kalka_net::{Link, Net, Person, Refused, Server, Team};
use kalka_ui::theme::*;
use kalka_ui::{Cx, Float, Icon, Item, Key, Mods, Ui, bx, txt};
use std::sync::mpsc::Receiver;

const ROLES: [(&str, &str, &str); 3] = [
    ("admin", "Administrator", "Runs the server: its people, its settings and its files."),
    ("editor", "Editor", "Creates files and changes them."),
    ("viewer", "Viewer", "Opens files, without changing them."),
];

#[derive(Clone, Debug)]
pub enum Msg {
    Again,
    /// The menu of a person, by their id.
    Menu(String),
    Role(String, &'static str),
    Off(String, bool),
    NewPassword(String, String),
    /// Asks to be sure first.
    Remove(String, String),
    Removed,
    Invite,
    Emails(String),
    As(&'static str),
    Send,
    TakeBack(String),
    Copy(usize),
    Close,
    /// A press beside: addresses that were typed stay, and links that were made.
    Beside,
    Name(String),
    Passwords(bool),
}
fn say_so(m: Msg) -> super::Msg {
    super::Msg::Team(m)
}
fn on(m: Msg) -> crate::Msg {
    msg(say_so(m))
}

/// Who a link is for, and the link.
type Links = Vec<(String, Link)>;
type Told = Result<(Links, Team), Refused>;

#[derive(Default)]
pub struct State {
    team: Option<Team>,
    /// What the server is asked: one thing at a time, then how the team is after it.
    busy: Option<(String, Receiver<Told>)>,
    /// Why there is no team to show.
    problem: Option<String>,
    /// Whose menu is open.
    menu: String,
    window: Option<Window>,
}
impl State {
    pub fn close(&mut self) {
        self.window = None
    }
}
enum Window {
    Invite { emails: String, role: &'static str, problem: Option<String> },
    /// To hand over by oneself, as the server sent no email. The last one that was copied.
    /// `at`: the person they are for, or nobody when they invite.
    Links { of: &'static str, at: String, links: Links, copied: Option<usize> },
    Remove { id: String, name: String },
}

/// Whether the person runs the server they are signed in to.
pub fn is_for(k: &Kalka) -> bool {
    k.own.prefs.account.role == "admin" && k.server().is_some()
}

pub fn look(k: &mut Kalka) {
    k.settings.team.problem = None;
    ask(k, |_, _| Ok(vec![]))
}
/// Does something there, then looks at the team again.
fn ask(k: &mut Kalka, what: impl FnOnce(&Net, &Server) -> Result<Links, Refused> + Send + 'static) {
    if k.settings.team.busy.is_some() {
        return;
    }
    let Some(place) = k.server() else { return };
    let url = place.url.clone();
    let told = k.apart(move || {
        // Without its key, the session is over for this computer.
        let server = place.open().map_err(|_| Refused::Ended)?;
        let net = Net::new();
        let links = what(&net, &server)?;
        Ok((links, server.team(&net)?))
    });
    k.settings.team.busy = Some((url, told))
}

pub fn update(k: &mut Kalka, m: Msg, cx: &mut Cx) {
    let s = &mut k.settings.team;
    match m {
        Msg::Again => look(k),
        Msg::Menu(id) => {
            let again = k.pop == Some(Pop::Setting(MENU)) && s.menu == id;
            s.menu = id;
            k.pop = (!again).then_some(Pop::Setting(MENU))
        }
        Msg::Role(id, role) => {
            k.pop = None;
            ask(k, move |net, s| s.set_role(net, &id, role).map(|_| vec![]))
        }
        Msg::Off(id, off) => {
            k.pop = None;
            ask(k, move |net, s| s.turn_off(net, &id, off).map(|_| vec![]))
        }
        Msg::NewPassword(id, name) => {
            k.pop = None;
            ask(k, move |net, s| Ok(vec![(name, s.new_password(net, &id)?)]))
        }
        Msg::Remove(id, name) => {
            k.pop = None;
            s.window = Some(Window::Remove { id, name })
        }
        Msg::Removed => {
            if let Some(Window::Remove { id, .. }) = &s.window {
                let id = id.clone();
                ask(k, move |net, s| s.remove(net, &id).map(|_| vec![]))
            }
        }
        Msg::Invite => s.window = Some(Window::Invite { emails: String::new(), role: "editor", problem: None }),
        Msg::Emails(to) => {
            if let Some(Window::Invite { emails, problem, .. }) = &mut s.window {
                (*emails, *problem) = (to, None)
            }
        }
        Msg::As(to) => {
            if let Some(Window::Invite { role, .. }) = &mut s.window {
                *role = to
            }
        }
        Msg::Send => send(k),
        Msg::TakeBack(id) => ask(k, move |net, s| s.take_back(net, &id).map(|_| vec![])),
        Msg::Copy(i) => {
            if let Some(Window::Links { links, copied, .. }) = &mut s.window
                && let Some((_, l)) = links.get(i)
            {
                cx.copy(&l.url);
                *copied = Some(i)
            }
        }
        Msg::Close => s.window = None,
        Msg::Beside => {
            if matches!(&s.window, Some(Window::Invite { emails, .. }) if emails.is_empty()) {
                s.window = None
            }
        }
        Msg::Name(n) => {
            let n: String = n.trim().chars().take(80).collect();
            if !n.is_empty() && s.team.as_ref().is_some_and(|t| t.name != n) {
                ask(k, move |net, s| s.rename(net, &n).map(|_| vec![]))
            }
        }
        Msg::Passwords(yes) => ask(k, move |net, s| s.take_passwords(net, yes).map(|_| vec![])),
    }
}

/// The addresses in what was typed, or the first piece of it that is not one.
fn addresses(typed: &str) -> Result<Vec<String>, String> {
    let mut all: Vec<String> = vec![];
    for a in typed.split(|c: char| c.is_whitespace() || matches!(c, ',' | ';')).filter(|a| !a.is_empty()) {
        if !a.split_once('@').is_some_and(|(who, at)| !who.is_empty() && !at.is_empty() && !at.contains('@')) || a.len() > 254 {
            return Err(a.into());
        }
        if !all.iter().any(|b| b.eq_ignore_ascii_case(a)) {
            all.push(a.into())
        }
    }
    Ok(all)
}
fn send(k: &mut Kalka) {
    let Some(Window::Invite { emails, role, problem }) = &mut k.settings.team.window else { return };
    let role = *role;
    let to = match addresses(emails) {
        Ok(to) => to,
        Err(a) => return *problem = Some(say("{0} is not an email address.", &[&a])),
    };
    ask(k, move |net, s| {
        if to.is_empty() {
            return Ok(vec![(String::new(), s.invite(net, "", role)?)]);
        }
        to.into_iter().map(|a| s.invite(net, &a, role).map(|l| (a, l))).collect()
    })
}

pub fn woken(k: &mut Kalka) {
    let s = &mut k.settings.team;
    let Some((url, told)) = s.busy.as_ref().and_then(|(url, b)| Some((url.clone(), b.try_recv().ok()?))) else { return };
    s.busy = None;
    match told {
        Ok((links, team)) => {
            let was = s.window.take();
            // Those that were sent need nothing more from the person.
            let sent = links.iter().any(|l| l.1.sent);
            let links: Links = links.into_iter().filter(|l| !l.1.sent).collect();
            let invites = matches!(was, Some(Window::Invite { .. }));
            let (of, at) = if invites { ("Links to hand over", String::new()) } else { ("Link for a new password", s.menu.clone()) };
            let all_sent = links.is_empty() && sent;
            if !links.is_empty() {
                s.window = Some(Window::Links { of, at, links, copied: None })
            }
            let name = team.name.clone();
            s.team = Some(team);
            if all_sent {
                k.say_so(Tone::Done, t("The server sent the email.").into())
            }
            if k.own.prefs.account.url == url && k.own.prefs.account.server != name {
                k.own.prefs.set(|p| p.account.server = name)
            }
        }
        Err(e) => {
            if matches!(e, Refused::Ended) {
                (s.window, s.team) = (None, None);
                return k.session_over(&url);
            }
            // The role may have changed since.
            let denied = matches!(e, Refused::NotAllowed);
            let e = server::why(e);
            match (&mut s.window, &s.team) {
                (Some(Window::Invite { problem, .. }), _) => *problem = Some(e),
                (_, None) => s.problem = Some(e),
                _ => k.say_so(Tone::Wrong, e),
            }
            if denied {
                server::look(k)
            }
        }
    }
}

const MENU: &str = "member";

pub fn view<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>) {
    let s = &k.settings.team;
    let Some(team) = s.team.as_ref().filter(|_| k.server().is_some()) else {
        return part(ui, "People", "", |ui| {
            if k.server().is_none() {
                row(ui, "Your session on this server ended. Sign in again.", "", |ui| {
                    line_button(ui, "in", "Sign in", super::Msg::Server(server::Msg::Open));
                });
            } else if let Some(p) = &s.problem {
                row_of(ui, p, "", |ui| {
                    line_button(ui, "again", "Try again", say_so(Msg::Again));
                });
            } else {
                row(ui, "Looking…", "", |_| {});
            }
        });
    };
    let invite = |ui: &mut Ui<'a, crate::Msg>| {
        ui.stack("invite", bx(), |ui| {
            icon_button(ui, Icon::Plus, "Invite", say_so(Msg::Invite));
            under(k, ui, "")
        });
    };
    part_with(ui, "People", "What each one may do with the files of the team.", invite, |ui| {
        for p in &team.people {
            let me = p.id == k.own.prefs.account.id;
            let name = if me { say("{0} (you)", &[&p.name]) } else { p.name.clone() };
            ui.col(p.id.as_str(), bx().fill_w(), |ui| {
                row_of(ui, &name, &p.email, |ui| {
                    if p.off {
                        ui.text(t("Turned off"), txt(13.0).color(INK_MUTED));
                    }
                    // Nobody shuts themselves out.
                    if me { _ = ui.text(server::role(&p.role), txt(13.0).color(INK_MUTED)) } else { menu(k, p, ui) }
                });
            });
        }
    });
    if !team.invites.is_empty() {
        part(ui, "Invitations", "Each one lets one person in, once.", |ui| {
            for v in &team.invites {
                ui.col(v.id.as_str(), bx().fill_w(), |ui| {
                    let who = if v.email.is_empty() { t("Whoever has the link") } else { &v.email };
                    let days = (v.until - now()).max(0) / 86_400 + 1;
                    row_of(ui, who, &say("{0}. Days left: {1}", &[&server::role(&v.role), &days]), |ui| {
                        line_button(ui, "back", "Take back", say_so(Msg::TakeBack(v.id.clone())));
                    });
                });
            }
        })
    }
    part(ui, "Server", "What everyone on it finds.", |ui| {
        const HELD: &str = "Decided on the machine that runs the server.";
        row(ui, "Server name", if team.name_held { HELD } else { "On the sign-in page and in the emails." }, |ui| {
            if team.name_held {
                ui.text(&team.name, txt(13.0).color(INK_MUTED));
            } else {
                field(ui, "name", &team.name, hint("Kalka"), 200.0, |n| say_so(Msg::Name(n)), false);
            }
        });
        // Without the company's, no other way in would be left.
        let last = team.password && !team.company;
        let about = match () {
            () if team.password_held => HELD,
            () if last => "The only way in for now. Single sign-on is set up on the server’s page.",
            () => "Without it, only your company signs people in.",
        };
        if team.password_held || last {
            row(ui, "Sign in with a password", about, |ui| {
                ui.text(t(if team.password { "On" } else { "Off" }), txt(13.0).color(INK_MUTED));
            });
        } else {
            super::bricks::switch(ui, "Sign in with a password", about, team.password, say_so(Msg::Passwords(!team.password)));
        }
        row(ui, "Emails", if team.email { "The server sends invitations and links for a new password by itself." } else { "The server sends none yet: Kalka gives you links to hand over." }, |_| {});
        row(ui, "Everything else", "Backups, single sign-on, emails and GitHub are on the server’s page.", |ui| {
            line_button(ui, "page", "Open server page", super::Msg::Server(server::Msg::Page));
        });
    });
}

/// What someone may do, and what can be done about them.
fn menu<'a>(k: &'a Kalka, p: &'a Person, ui: &mut Ui<'a, crate::Msg>) {
    ui.row("role", bx().h(28.0).mid().gap(6.0).pad_xy(10.0, 0.0).round(6.0).bg(FIELD).hover(FIELD_HOVER), |ui| {
        ui.text(server::role(&p.role), txt(13.0));
        ui.icon(Icon::ChevronDown, 12.0, INK_FAINT);
        if k.pop == Some(Pop::Setting(MENU)) && k.settings.team.menu == p.id {
            let (id, name) = (&p.id, &p.name);
            let mut items: Vec<_> = ROLES.iter().map(|r| Item::new(t(r.1), on(Msg::Role(id.clone(), r.0))).tick(p.role == r.0)).collect();
            items.push(Item::LINE);
            if !p.by_company && !p.off {
                items.push(Item::new(t("Link for a new password"), on(Msg::NewPassword(id.clone(), name.clone()))).tick(false))
            }
            items.push(Item::new(t(if p.off { "Let in again" } else { "Turn the account off" }), on(Msg::Off(id.clone(), !p.off))).tick(false));
            items.push(Item::new(t("Remove from the server…"), on(Msg::Remove(id.clone(), name.clone()))).tick(false).danger());
            ui.menu("menu", Float::UnderRight(4.0), 200.0, items, crate::Msg::Pop(None))
        }
        under(k, ui, &p.id)
    })
    .on_click(on(Msg::Menu(p.id.clone())));
}

/// Asks before someone is removed: nothing brings them back.
pub fn window<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>) {
    let s = &k.settings.team;
    let Some(Window::Remove { name, .. }) = &s.window else { return };
    ui.dialog("team", 384.0, on(Msg::Close), |ui| {
        ui.dialog_head(&say("Remove {0}?", &[name]), "", on(Msg::Close));
        ui.col("in", bx().fill_w().gap(12.0).pads(20.0, 0.0, 20.0, 20.0), |ui| {
            said(ui, t("Their account goes away for good. The files they made stay on the server."));
            buttons(ui, if s.busy.is_some() { "One moment…" } else { "Remove" }, Msg::Removed)
        });
    })
}
/// Who to invite, and the links to hand over: a small sheet against the button or the person it is about.
fn under<'a>(k: &'a Kalka, ui: &mut Ui<'a, crate::Msg>, who: &str) {
    let s = &k.settings.team;
    let name = match &s.window {
        Some(Window::Invite { .. }) if who.is_empty() => "Invite to the team",
        Some(Window::Links { of, at, .. }) if at == who => of,
        _ => return,
    };
    ui.popover("sheet", Float::UnderRight(6.0), bx().w(340.0).pad(14.0).gap(12.0), on(Msg::Beside), |ui| {
        ui.text(t(name), txt(14.0).medium().line(20.0));
        match &s.window {
            Some(Window::Invite { emails, role, problem }) => {
                let by_email = s.team.as_ref().is_some_and(|t| t.email);
                ui.col("to", bx().fill_w().gap(6.0), |ui| {
                    field(ui, "emails", emails, hint("ada@example.com").auto(), 0.0, |s| say_so(Msg::Emails(s)), true).on_key(Key::Enter, Mods::NONE, on(Msg::Send));
                    said(ui, t("Several, with a comma between them. With none, you get a link that lets one person in."));
                });
                ui.segments("as", |ui| {
                    for (id, name, _) in ROLES {
                        ui.segment(id, t(name), *role == id, on(Msg::As(id)));
                    }
                });
                said(ui, t(ROLES.iter().find(|r| r.0 == *role).map_or("", |r| r.2)));
                if let Some(p) = problem {
                    ui.text(p, txt(13.0).color(DANGER).line(18.0).wrap().fill());
                }
                let go = if by_email && !emails.trim().is_empty() { "Send" } else { "Make a link" };
                buttons(ui, if s.busy.is_some() { "One moment…" } else { go }, Msg::Send)
            }
            Some(Window::Links { links, copied, .. }) => {
                said(ui, t("Send it yourself. It works once, and whoever has it can use it."));
                for (i, (who, l)) in links.iter().enumerate() {
                    ui.row(i, bx().fill_w().mid().gap(12.0), |ui| {
                        ui.col("words", bx().fill_w().gap(2.0), |ui| {
                            ui.text(if who.is_empty() { t("Whoever has the link") } else { who }, txt(14.0).medium().line(20.0).fill());
                            ui.text(&l.url, txt(12.0).color(INK_MUTED).line(17.0).fill());
                        });
                        line_button(ui, "copy", if *copied == Some(i) { "Copied" } else { "Copy" }, say_so(Msg::Copy(i)));
                    });
                }
                ui.row("buttons", bx().fill_w().h(30.0).mid(), |ui| {
                    ui.push();
                    ui.text_button("done", t("Done"), true, on(Msg::Close));
                });
            }
            _ => {}
        }
    })
    .on_key(Key::Esc, Mods::NONE, on(Msg::Close));
}
fn said(ui: &mut Ui<'_, crate::Msg>, words: &str) {
    ui.text(words, txt(13.0).color(INK_MUTED).line(18.0).wrap().fill());
}
fn buttons(ui: &mut Ui<'_, crate::Msg>, go: &'static str, m: Msg) {
    ui.row("buttons", bx().fill_w().h(30.0).mid().gap(8.0), |ui| {
        ui.push();
        ui.text_button("no", t("Cancel"), false, on(Msg::Close));
        ui.text_button("go", t(go), true, on(m));
    });
}

/// Every state of the page, for the test that reads them in another language.
#[cfg(test)]
pub fn show(k: &mut Kalka, n: usize) -> bool {
    let link = || vec![(String::new(), Link { url: "https://a.b".into(), sent: false })];
    let a = kalka_prefs::Account { url: "https://a.b".into(), role: "admin".into(), id: "a".into(), ..Default::default() };
    let key = a.key_name();
    k.own.prefs.set(|p| (p.account, p.keys) = (a, if n == 0 { vec![] } else { vec![key] }));
    let person = |id: &str, off| Person { id: id.into(), name: "Ada".into(), email: "a@b".into(), role: "editor".into(), off, by_company: false };
    let invite = kalka_net::Invite { id: "i".into(), role: "viewer".into(), email: String::new(), until: 0 };
    let flag = |b: usize| n & b != 0;
    let s = &mut k.settings.team;
    s.team = (n > 2).then(|| Team { name: "A".into(), people: vec![person("a", false), person("b", flag(1))], invites: vec![invite], password: true, company: flag(2), email: flag(4), name_held: flag(8), password_held: flag(8) });
    s.problem = (n == 2).then(|| server::why(if flag(1) { Refused::Ended } else { Refused::NotAllowed }));
    s.menu = "b".into();
    s.window = match n {
        10 => Some(Window::Links { of: "Links to hand over", at: String::new(), links: link(), copied: None }),
        11 => Some(Window::Links { of: "Link for a new password", at: "b".into(), links: link(), copied: Some(0) }),
        12 => Some(Window::Remove { id: "b".into(), name: "Ada".into() }),
        13..16 => Some(Window::Invite { emails: if flag(1) { "a@b".into() } else { String::new() }, role: ROLES[n - 13].0, problem: None }),
        _ => None,
    };
    k.pop = (n > 2 && n < 10).then_some(Pop::Setting(MENU));
    n < 16
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn addresses_as_people_paste_them() {
        assert_eq!(addresses(" ada@a.b, Ada@a.b;\nbob@c.d ").unwrap(), ["ada@a.b", "bob@c.d"]);
        assert_eq!(addresses(" , ").unwrap(), [""; 0]);
        assert_eq!(addresses("ada@a.b bob"), Err("bob".into()));
        assert!(addresses("@a.b").is_err() && addresses("a@b@c").is_err())
    }
}
