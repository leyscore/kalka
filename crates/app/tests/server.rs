// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Signing in to a Kalka server, with one that answers as it does, and with a real one when there is one.
use kalka_app::{Command, Kalka, Msg, Tab};
use kalka_net::{Net, encoded};
use kalka_prefs::Theme;
use kalka_ui::{Event, Harness, Key, Mods};
use std::io::{BufRead, BufReader, Read, Write};
use std::sync::{Arc, Mutex};

fn window() -> Harness<Kalka> {
    let mut k = Kalka::new(Arc::new(|| {}));
    k.add(Tab::new(kalka_files::blank(), None));
    let mut h = Harness::new(k, 1440.0, 900.0);
    h.key(Key::Char(','), Mods::CMD);
    h
}

/// Gives back its address and what it was asked.
fn server(company: bool) -> (String, Arc<Mutex<Vec<String>>>) {
    let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let at = format!("http://{}", l.local_addr().unwrap());
    let asked = Arc::new(Mutex::new(vec![]));
    let all = asked.clone();
    std::thread::spawn(move || {
        let mut over = false;
        for s in l.incoming() {
            let mut s = s.unwrap();
            let mut r = BufReader::new(s.try_clone().unwrap());
            let mut head = String::new();
            while !head.ends_with("\r\n\r\n") && r.read_line(&mut head).unwrap() > 0 {}
            let size = head.lines().find_map(|l| l.to_ascii_lowercase().strip_prefix("content-length: ")?.parse().ok()).unwrap_or(0);
            let mut body = vec![0; size];
            r.read_exact(&mut body).unwrap();
            let body = String::from_utf8(body).unwrap();
            let line = head.lines().next().unwrap_or_default().trim_end_matches(" HTTP/1.1").to_string();
            let is_in = head.contains("Bearer s3ssion") && !over;
            let sso = if company { r#"{"label":"Authentik","startPath":"/auth/oidc/start"}"# } else { "null" };
            const ME: &str = r#"{"id":"u1","email":"ada@example.com","name":"Ada","role":"editor"}"#;
            let (status, answer) = match line.as_str() {
                "GET /api/server" => ("200 OK", format!(r#"{{"kalkaServer":true,"name":"Studio North","setupRequired":false,"auth":{{"password":{},"sso":{sso}}}}}"#, !company)),
                "POST /api/auth/login" if body.contains("right one") => {
                    over = false;
                    ("200 OK", format!(r#"{{"token":"s3ssion","user":{ME}}}"#))
                }
                "POST /api/auth/login" => ("401 Unauthorized", r#"{"error":"Wrong email or password."}"#.into()),
                "POST /api/auth/exchange" => ("200 OK", format!(r#"{{"token":"s3ssion","user":{ME}}}"#)),
                "GET /api/me" if is_in => ("200 OK", ME.replace("editor", "admin")),
                "POST /api/auth/logout" => {
                    over = true;
                    ("200 OK", "{}".into())
                }
                "GET /api/users" if is_in => {
                    let bob = r#"{"id":"u2","email":"bob@example.com","name":"Bob","role":"ROLE","source":"local","disabled":false}"#;
                    let did = |what: &str| all.lock().unwrap().iter().any(|a: &String| a.starts_with(what));
                    let bob = if did("DELETE /api/users/u2") { String::new() } else { format!(",{}", bob.replace("ROLE", if did("PATCH /api/users/u2") { "viewer" } else { "editor" })) };
                    ("200 OK", format!("[{}{bob}]", ME.replace("editor", "admin")))
                }
                "GET /api/invites" if is_in => ("200 OK", r#"[{"id":"abc123","role":"viewer","email":null,"expiresAt":4000000000000},{"id":"../me","role":"viewer","email":"no@example.com","expiresAt":0}]"#.into()),
                "GET /api/settings" if is_in => ("200 OK", r#"{"values":{"KALKA_SERVER_NAME":"Studio North"},"locked":[],"emailReady":false,"ssoReady":false}"#.into()),
                "POST /api/invites" if is_in => ("200 OK", format!(r#"{{"url":"https://a.b/#invite={}","emailed":false}}"#, body.len())),
                "PATCH /api/users/u2" | "DELETE /api/users/u2" | "PUT /api/settings" if is_in => ("200 OK", "{}".into()),
                "DELETE /api/invites/abc123" if is_in => ("404 Not Found", r#"{"error":"No such invitation."}"#.into()),
                "GET /api/me" | "DELETE /api/invites/abc123" => ("401 Unauthorized", "{}".into()),
                _ => ("404 Not Found", String::new()),
            };
            all.lock().unwrap().push(format!("{line} {body}"));
            let _ = write!(s, "HTTP/1.1 {status}\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{answer}", answer.len());
        }
    });
    (at, asked)
}

/// Waits for words another thread brings.
#[track_caller]
fn shows(h: &mut Harness<Kalka>, words: &str) {
    let start = std::time::Instant::now();
    while !h.sees(words) {
        assert!(start.elapsed().as_secs() < 20, "{words:?} never came");
        let mut once = false;
        h.until(|_| std::mem::replace(&mut once, true))
    }
}

/// What the settings say below the name of the server.
fn role(of: &str, at: &str) -> String {
    format!("{of}, {}", at.split_once("://").unwrap().1)
}
fn find(h: &mut Harness<Kalka>, at: &str) {
    h.click_text("Sign in");
    h.type_text(at);
    h.click_text("Continue");
}

#[test]
fn a_person_signs_in_with_a_password() {
    let (at, asked) = server(false);
    let mut h = window();
    h.click_text("Sign in");
    h.type_text("a b");
    h.key(Key::Enter, Mods::NONE);
    assert!(h.sees("This is not the address of a server. It looks like kalka.example.com."));
    // A press beside keeps what is typed, and the canvas below takes no key.
    h.click(5.0, 600.0);
    assert!(h.sees("Server address"));
    h.click_text("a b");
    h.key(Key::Char('a'), Mods::CMD);
    h.type_text(&at);
    h.key(Key::Enter, Mods::NONE);
    shows(&mut h, "Password");
    assert!(h.sees("Studio North"));
    h.type_text("ada@example.com");
    h.key(Key::Tab, Mods::NONE);
    h.type_text("wrong");
    h.key(Key::Enter, Mods::NONE);
    shows(&mut h, "Wrong email or password.");
    assert!(h.app.server().is_none());
    let r = h.find("Password").unwrap();
    h.click(r.x + 100.0, r.bottom() + 20.0);
    h.type_text("the right one");
    h.key(Key::Enter, Mods::NONE);
    h.until(|k| k.server().is_some());
    h.frame();
    assert!(!h.sees("Password") && h.sees("Signed in to Studio North as Ada") && h.sees(&role("Editor", &at)));
    let server = h.app.server().unwrap().open().unwrap();
    assert_eq!((server.url.as_str(), server.token.as_str()), (at.as_str(), "s3ssion"));

    // What it says when the page opens again: another role, then a session that ended.
    h.key(Key::Esc, Mods::NONE);
    h.key(Key::Char(','), Mods::CMD);
    shows(&mut h, &role("Administrator", &at));
    server.leave(&Net::new()).unwrap();
    h.key(Key::Esc, Mods::NONE);
    h.key(Key::Char(','), Mods::CMD);
    shows(&mut h, "Your session on this server ended. Sign in again.");
    // Its address and the email are there: the password is all there is to type.
    h.click_text("Sign in");
    shows(&mut h, "Password");
    h.type_text("the right one");
    h.key(Key::Enter, Mods::NONE);
    h.until(|k| k.server().is_some());

    let place = h.app.server().unwrap();
    h.frame();
    h.click_text("Sign out");
    assert!(h.app.server().is_none() && h.app.own.prefs.account.url.is_empty() && h.app.own.prefs.keys.is_empty());
    for _ in 0..200 {
        if place.open().is_err() && asked.lock().unwrap().iter().filter(|a| a.starts_with("POST /api/auth/logout")).count() == 2 {
            return;
        }
        std::thread::sleep(std::time::Duration::from_millis(20));
    }
    panic!("the session goes on")
}

#[test]
fn a_company_signs_its_people_in() {
    let (at, asked) = server(true);
    let mut h = window();
    let shown = Arc::new(Mutex::new(String::new()));
    let page = shown.clone();
    h.app.browse = Arc::new(move |p| {
        *page.lock().unwrap() = p.into();
        true
    });
    find(&mut h, &at);
    shows(&mut h, "Sign in with Authentik");
    assert!(!h.sees("Password"));
    h.click_text("Sign in with Authentik");
    let page = shown.lock().unwrap().clone();
    let back = page.strip_prefix(&format!("{at}/auth/oidc/start?return=")).unwrap().split('&').next().unwrap().to_string();
    assert!(page.contains("&code_challenge_method=S256") && back.starts_with(&encoded(&format!("{at}/healthz?state="))));
    h.type_text("https://example.com/?code=c0de");
    h.click_text("Continue");
    assert!(h.sees("This is not the address this sign-in ended at. Copy it whole from your browser."));
    h.click_text("https://example.com/?code=c0de");
    h.key(Key::Char('a'), Mods::CMD);
    // Pasted, it needs no press.
    h.event(Event::Text(format!("{}&code=c0de", back.replace("%3A", ":").replace("%2F", "/").replace("%3F", "?").replace("%3D", "="))));
    h.until(|k| k.server().is_some());
    assert!(asked.lock().unwrap().iter().any(|a| a.starts_with("POST /api/auth/exchange") && a.contains("c0de") && a.contains("verifier")));
}

#[test]
fn what_waited_for_the_sign_in_is_done_then() {
    let (at, _) = server(false);
    let mut h = window();
    h.key(Key::Esc, Mods::NONE);
    let then = Msg::SignedIn(Box::new(Msg::Do(Command::Settings)));
    h.send(then.clone());
    assert!(h.sees("Server address") && !h.sees("On this computer"));
    // Closed, it is forgotten.
    h.key(Key::Esc, Mods::NONE);
    assert!(!h.sees("Server address") && !h.sees("On this computer"));
    h.send(then);
    h.type_text(&at);
    h.key(Key::Enter, Mods::NONE);
    shows(&mut h, "Password");
    h.type_text("ada@example.com");
    h.key(Key::Tab, Mods::NONE);
    h.type_text("the right one");
    h.key(Key::Enter, Mods::NONE);
    shows(&mut h, "Signed in to Studio North as Ada");
}

/// Signed in, on the page of the team.
fn on_the_team(h: &mut Harness<Kalka>, at: &str, email: &str, password: &str) {
    find(h, at);
    shows(h, "Password");
    h.type_text(email);
    h.key(Key::Tab, Mods::NONE);
    h.type_text(password);
    h.key(Key::Enter, Mods::NONE);
    shows(h, &role("Administrator", at));
    h.click_text("Team");
    shows(h, "Server name");
}
#[track_caller]
fn goes(h: &mut Harness<Kalka>, words: &str) {
    let start = std::time::Instant::now();
    while h.sees(words) {
        assert!(start.elapsed().as_secs() < 20, "{words:?} is still there");
        let mut once = false;
        h.until(|_| std::mem::replace(&mut once, true))
    }
}
fn press_menu(h: &mut Harness<Kalka>, role: &str, line: &str) {
    h.click_text(role);
    h.frame();
    h.click_text(line);
}

#[test]
fn an_administrator_runs_the_team() {
    let (at, asked) = server(false);
    let mut h = window();
    assert!(!h.sees("Team"));
    on_the_team(&mut h, &at, "ada@example.com", "the right one");
    let did = |what: &str| asked.lock().unwrap().iter().any(|a| a == what);
    // Nobody changes their own role, and an id that is no id is left out.
    assert!(h.sees("Ada (you)") && h.sees("Bob") && h.sees("Whoever has the link") && !h.sees("no@example.com"));
    assert!(h.sees("The only way in for now. Single sign-on is set up on the server’s page."));
    press_menu(&mut h, "Editor", "Viewer");
    shows(&mut h, "Viewer");
    h.until(|_| did(r#"PATCH /api/users/u2 {"role":"viewer"}"#));
    goes(&mut h, "Editor");

    h.click_text("Invite");
    h.type_text("carl@example.com, nobody");
    h.key(Key::Enter, Mods::NONE);
    assert!(h.sees("nobody is not an email address."));
    // What is typed is not lost to a press beside.
    h.click(5.0, 600.0);
    h.click_text("carl@example.com, nobody");
    h.key(Key::Char('a'), Mods::CMD);
    h.type_text("carl@example.com");
    // Bob is a viewer too, on the page behind.
    let (x, y) = h.find("Editor").unwrap().center();
    h.click(x + 104.0, y);
    h.click_text("Make a link");
    shows(&mut h, "Links to hand over");
    assert!(did(r#"POST /api/invites {"role":"viewer","email":"carl@example.com"}"#) && h.sees("carl@example.com"));
    h.click_text("Copy");
    assert!(h.sees("Copied"));
    h.click_text("Done");

    press_menu(&mut h, "Viewer", "Remove from the server…");
    assert!(h.sees("Remove Bob?"));
    h.click_text("Remove");
    goes(&mut h, "Bob");
    assert!(!h.sees("Remove Bob?"));
    assert!(did("DELETE /api/users/u2 "));

    // Someone else took it back first: that is no problem of the person's.
    let before = asked.lock().unwrap().len();
    h.click_text("Take back");
    h.until(|_| asked.lock().unwrap().len() >= before + 4);
    assert!(h.app.notice.is_none());
    // The session ends elsewhere.
    h.app.server().unwrap().open().unwrap().leave(&Net::new()).unwrap();
    // A press before the last answer is read does nothing: it is made again once that one has long come.
    let over = "Your session on this server ended. Sign in again.";
    for _ in 0..5 {
        h.click_text("Take back");
        let start = std::time::Instant::now();
        while !h.sees(over) && start.elapsed().as_secs() < 3 {
            let mut once = false;
            h.until(|_| std::mem::replace(&mut once, true))
        }
        if h.sees(over) {
            break;
        }
    }
    assert!(h.sees(over));
    assert!(!h.sees("Ada (you)"));
}

/// The same with the server of the official app.
#[test]
fn a_real_team() {
    let (Ok(at), Ok(who)) = (std::env::var("KALKA_SERVER"), std::env::var("KALKA_WHO")) else { return };
    let (email, password) = who.split_once(':').unwrap();
    let mut h = window();
    on_the_team(&mut h, &at, email, password);
    let (server, net) = (h.app.server().unwrap().open().unwrap(), Net::new());
    for i in server.team(&net).unwrap().invites {
        server.take_back(&net, &i.id).unwrap()
    }
    h.click_text("Invite");
    h.type_text("carl@example.com; dora@example.com");
    h.key(Key::Enter, Mods::NONE);
    shows(&mut h, "Links to hand over");
    assert!(h.sees("dora@example.com"));
    h.click_text("Done");
    let team = server.team(&net).unwrap();
    assert!(team.invites.len() == 2 && team.invites.iter().all(|i| i.role == "editor" && i.until > 1_700_000_000) && team.password && !team.company);
    let name = h.find("Server name").unwrap();
    h.click(name.x + 420.0, name.y + 10.0);
    h.key(Key::Char('a'), Mods::CMD);
    h.type_text("Studio South");
    h.key(Key::Enter, Mods::NONE);
    h.until(|k| k.own.prefs.account.server == "Studio South");
    server.rename(&net, &team.name).unwrap();
    for i in team.invites {
        server.take_back(&net, &i.id).unwrap()
    }
    // Someone else, when there is one: another role, off, on, a new password.
    if let Some(p) = team.people.iter().find(|p| p.email != email) {
        server.set_role(&net, &p.id, "viewer").unwrap();
        server.turn_off(&net, &p.id, true).unwrap();
        let now = server.team(&net).unwrap().people.into_iter().find(|q| q.id == p.id).unwrap();
        assert!(now.off && now.role == "viewer");
        server.turn_off(&net, &p.id, false).unwrap();
        assert!(server.new_password(&net, &p.id).unwrap().url.contains("#reset="));
        server.remove(&net, &p.id).unwrap();
        assert!(server.team(&net).unwrap().people.iter().all(|q| q.id != p.id))
    }
}

/// `KALKA_SERVER=http://localhost:8787` with the server of the official app, `KALKA_WHO=email:password`.
#[test]
fn a_real_server() {
    let (Ok(at), Ok(who)) = (std::env::var("KALKA_SERVER"), std::env::var("KALKA_WHO")) else { return };
    let (email, password) = who.split_once(':').unwrap();
    let mut h = window();
    find(&mut h, &at);
    shows(&mut h, "Password");
    h.type_text(email);
    h.key(Key::Tab, Mods::NONE);
    h.type_text("not this");
    h.key(Key::Enter, Mods::NONE);
    shows(&mut h, "Wrong email or password.");
    let r = h.find("Password").unwrap();
    h.click(r.x + 100.0, r.bottom() + 20.0);
    h.type_text(password);
    h.key(Key::Enter, Mods::NONE);
    h.until(|k| k.server().is_some());
    let server = h.app.server().unwrap().open().unwrap();
    let net = Net::new();
    assert_eq!(server.me(&net).unwrap().unwrap().email, email);
    assert_eq!(net.send(server.ask("GET".parse().unwrap(), "/api/documents")).unwrap().status(), 200);
    h.frame();
    h.click_text("Sign out");
    for _ in 0..200 {
        if server.me(&net).unwrap().is_none() {
            return;
        }
        std::thread::sleep(std::time::Duration::from_millis(20));
    }
    panic!("the session goes on")
}

/// `KALKA_SHOTS=folder`: the card and the window, in both themes.
#[test]
fn pictures() {
    let Ok(to) = std::env::var("KALKA_SHOTS") else { return };
    for (theme, name) in [(Theme::Dark, "dark"), (Theme::Light, "light")] {
        let mut h = window();
        assert!(h.open_gpu());
        h.app.own.prefs.set(|p| (p.theme, p.seed) = (theme, "ada".into()));
        h.scale = 2.0;
        let shot = |h: &mut Harness<Kalka>, what: &str| {
            h.wait(0.3);
            h.shot(&format!("{to}/{name}-{what}.png"))
        };
        shot(&mut h, "card");
        h.click_text("Sign in");
        shot(&mut h, "address");
        h.type_text(&server(true).0);
        h.click_text("Continue");
        shows(&mut h, "Sign in with Authentik");
        shot(&mut h, "company");
        h.app.browse = Arc::new(|_| true);
        h.click_text("Sign in with Authentik");
        shot(&mut h, "back");
        h.key(Key::Esc, Mods::NONE);
        find(&mut h, &server(false).0);
        shows(&mut h, "Password");
        h.type_text("ada@example.com");
        h.key(Key::Tab, Mods::NONE);
        h.type_text("wrong");
        h.key(Key::Enter, Mods::NONE);
        shows(&mut h, "Wrong email or password.");
        shot(&mut h, "password");
        h.key(Key::Esc, Mods::NONE);
        let at = server(false).0;
        find(&mut h, &at);
        shows(&mut h, "Password");
        h.type_text("ada@example.com");
        h.key(Key::Tab, Mods::NONE);
        h.type_text("the right one");
        h.key(Key::Enter, Mods::NONE);
        shows(&mut h, "Signed in to Studio North as Ada");
        shot(&mut h, "in");
        shows(&mut h, &role("Administrator", &at));
        h.click_text("Team");
        shows(&mut h, "Server name");
        shot(&mut h, "team");
        h.click_text("Editor");
        shot(&mut h, "member");
        h.key(Key::Esc, Mods::NONE);
        h.click_text("Invite");
        h.type_text("carl@example.com, dora@example.com");
        shot(&mut h, "invite");
        h.key(Key::Enter, Mods::NONE);
        shows(&mut h, "Links to hand over");
        shot(&mut h, "links");
    }
}
