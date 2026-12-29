// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
use kalka_net::{Ask, End, Error, Net, Pass, Refusal, sign_in};
use serde_json::json;
use std::io::{BufRead, BufReader, Read, Write};
use std::net::TcpListener;
use std::sync::{Arc, Mutex};

/// An MCP server that signs people in by itself, on this computer. Gives back its address and what it was
/// asked. `odd` changes what it says of itself.
fn server(odd: &'static str) -> (String, Arc<Mutex<Vec<String>>>) {
    let l = TcpListener::bind("127.0.0.1:0").unwrap();
    let at = format!("http://{}", l.local_addr().unwrap());
    let (here, asked) = (at.clone(), Arc::new(Mutex::new(vec![])));
    let all = asked.clone();
    std::thread::spawn(move || {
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
            let (status, more, answer) = match line.as_str() {
                "POST /mcp" => ("401 Unauthorized", format!("www-authenticate: Bearer resource_metadata=\"{here}/about\"\r\n"), json!({})),
                "GET /about" => (
                    "200 OK",
                    String::new(),
                    json!({ "resource": if odd == "resource" { "https://other.example/mcp".into() } else { format!("{here}/mcp") }, "authorization_servers": [here], "scopes_supported": ["read", "draw"] }),
                ),
                "GET /.well-known/oauth-authorization-server" => {
                    let mut v = json!({ "issuer": here, "authorization_endpoint": format!("{here}/door?x=1"), "token_endpoint": format!("{here}/token"), "registration_endpoint": format!("{here}/register"), "code_challenge_methods_supported": ["S256"] });
                    match odd {
                        "issuer" => v["issuer"] = "https://other.example".into(),
                        "clear" => v["token_endpoint"] = "http://other.example/token".into(),
                        "plain" => v["code_challenge_methods_supported"] = json!(["plain"]),
                        "closed" => v["registration_endpoint"] = json!(null),
                        _ => {}
                    }
                    ("200 OK", String::new(), v)
                }
                "POST /register" => ("201 Created", String::new(), json!({ "client_id": "me", "client_secret": "s&s" })),
                "POST /token" if body.contains("code=c%2B1") => ("200 OK", String::new(), json!({ "access_token": "first", "refresh_token": "again", "expires_in": 60 })),
                "POST /token" if body.contains("refresh_token=again") => ("200 OK", String::new(), json!({ "access_token": "second", "expires_in": 3600 })),
                "POST /token" => ("400 Bad Request", String::new(), json!({ "error": "invalid_grant" })),
                _ => ("404 Not Found", String::new(), json!({})),
            };
            all.lock().unwrap().push(format!("{line}\n{body}"));
            let answer = answer.to_string();
            let _ = write!(s, "HTTP/1.1 {status}\r\n{more}content-type: application/json\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{answer}", answer.len());
        }
    });
    (at, asked)
}
fn part(page: &str, name: &str) -> String {
    page.split(['?', '&']).find_map(|p| p.strip_prefix(&format!("{name}="))).unwrap_or_default().to_string()
}
/// What a browser does once the person said yes: `with` is what it brings back.
fn come_back(page: String, with: impl Fn(&str) -> String + Send + 'static) {
    told(page, with);
}
fn page(how: End) -> String {
    format!("{how:?}: go back to Kalka")
}
/// The same; the page it is left on is given back.
fn told(page: String, with: impl Fn(&str) -> String + Send + 'static) -> std::thread::JoinHandle<String> {
    std::thread::spawn(move || {
        let back = part(&page, "redirect_uri").replace("%3A", ":").replace("%2F", "/");
        // A connection that says nothing, and a page that knows nothing, are not the return.
        let _idle = std::net::TcpStream::connect(back.trim_start_matches("http://").split('/').next().unwrap()).unwrap();
        assert_eq!(Net::new().send(Ask::get(format!("{back}?code=bad&state=no"))).unwrap().status(), 404);
        let a = Net::new().send(Ask::get(format!("{back}?{}", with(&part(&page, "state"))))).unwrap();
        let said = String::from_utf8(a.bytes(4096).unwrap()).unwrap();
        assert!(said.contains("go back to Kalka"));
        said
    })
}
fn refused(odd: &'static str) -> Refusal {
    let (at, _) = server(odd);
    match sign_in(&Net::new(), &format!("{at}/mcp"), page, |_| panic!("{odd}: no page should open")) {
        Err(e) => e,
        Ok(_) => panic!("{odd}: signed in"),
    }
}

#[test]
fn one_signs_in_and_the_key_is_renewed() {
    let (at, asked) = server("");
    let net = Net::new();
    let seen = Arc::new(Mutex::new(String::new()));
    let kept = seen.clone();
    let pass = sign_in(&net, &format!("{at}/mcp"), page, move |page| {
        *kept.lock().unwrap() = page.clone();
        come_back(page, |state| format!("code=c%2B1&state={state}"))
    })
    .map_err(|e| format!("{e:?}"))
    .unwrap();
    let page = seen.lock().unwrap().clone();
    assert!(page.starts_with(&format!("{at}/door?x=1&response_type=code&client_id=me&")), "{page}");
    assert_eq!((part(&page, "scope").as_str(), part(&page, "code_challenge_method").as_str(), part(&page, "code_challenge").len()), ("read%20draw", "S256", 43));
    assert!(pass.token == "first" && pass.is_late());

    let next = Pass::read(&pass.written()).unwrap().renewed(&net).ok().unwrap();
    assert!(next.token == "second" && !next.is_late());
    // The same words renew it again.
    assert!(next.renewed(&net).is_ok());
    let asked = asked.lock().unwrap();
    let token = asked.iter().find(|a| a.contains("authorization_code") && a.starts_with("POST /token")).unwrap();
    assert!(token.contains("client_secret=s%26s") && part(&token.replace('\n', "&"), "code_verifier").len() == 43, "{token}");
}

#[test]
fn a_server_that_is_not_safe_or_not_open_is_refused() {
    for odd in ["issuer", "clear", "plain"] {
        assert!(matches!(refused(odd), Refusal::NoWay), "{odd}")
    }
    assert!(matches!(refused("closed"), Refusal::Stranger));
}

#[test]
fn what_another_server_says_is_not_believed() {
    // The page says it is about another one: the server itself is asked instead.
    let (at, _) = server("resource");
    let r = sign_in(&Net::new(), &format!("{at}/mcp"), page, |page| {
        assert_eq!(part(&page, "scope"), "");
        come_back(page, |state| format!("code=c%2B1&state={state}&iss=https%3A%2F%2Fother.example"))
    });
    assert!(matches!(r, Err(Refusal::No)));
}

/// The browser is told how it went, not only that it came back.
#[test]
fn a_person_says_no_or_gives_up() {
    let (at, _) = server("");
    for (with, how) in [("code=c%2B1", "Done"), ("error=access_denied", "Declined"), ("error=server_error", "Failed"), ("code=stale", "Failed")] {
        let mut left = None;
        let r = sign_in(&Net::new(), &format!("{at}/mcp"), page, |page| left = Some(told(page, move |state| format!("{with}&state={state}"))));
        assert!(left.unwrap().join().unwrap().starts_with(how), "{with}");
        assert!(matches!((r, how), (Ok(_), "Done") | (Err(Refusal::Declined), "Declined") | (Err(Refusal::No), "Failed")), "{with}")
    }
    let net = Net::new();
    let other = net.clone();
    let r = sign_in(&net, &format!("{at}/mcp"), page, move |_| other.stop());
    assert!(matches!(r, Err(Refusal::Net(Error::Stopped))));
}
