// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The whole way: the real `kalka-page`, the system's web view, a site made for the test. The site is
//! reached as through a company's proxy, which here answers for every name. Needs a screen and
//! WebKitGTK: without them the test says so and passes, `xvfb-run` gives the first. `KALKA_PAGE` names
//! another `kalka-page`, as one signed for a Mac.
use kalka_live::{Answer, Ask, Event, File, Page, Request, Run, Show, Why, read, read_own, show, stay};
use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::PathBuf;
use std::sync::mpsc::{Sender, channel};
use std::sync::{Arc, Mutex};
use std::time::Duration;

const SITE: &str = r##"<!doctype html><html lang="en"><head><title>A &amp; B</title><link rel="stylesheet" href="/a.css"><link rel="preconnect" href="http://127.0.0.1:PORT">
<style>.late{opacity:0}.late.seen{opacity:1}@keyframes in{from{opacity:0}to{opacity:1}}.in{opacity:0;animation:in .1s forwards}</style></head>
<body><div id="app"></div><x-card><b>Given</b></x-card><canvas id="c" width="4" height="4"></canvas><input id="i">
<div style="height:3000px"></div><p class="late">Below</p><p class="in">Ended</p>
<a href="javascript:alert(1)" onclick="steal()">Link</a><iframe src="http://127.0.0.1:1/"></iframe>
<div style="position:fixed;bottom:0">We use cookies. <button>Accept</button></div>
<script>
 alert("no box"); open("http://shop.example/other"); steal = 1;
 app.innerHTML = "<h1>Made by a script &lt;3</h1>";
 customElements.define("x-card", class extends HTMLElement { constructor() { super(); this.attachShadow({ mode: "closed" }).innerHTML = "<style>:host{display:block}p{color:red}::slotted(b){color:blue}</style><p>Inside <slot></slot></p>"; } });
 c.getContext("2d").fillRect(0, 0, 4, 4); i.value = 'typed "here"';
 new IntersectionObserver((es) => es.forEach((e) => e.target.classList.toggle("seen", e.isIntersecting))).observe(document.querySelector(".late"));
 document.styleSheets[1].insertRule(".added{color:green}");
 for (const a of ["http://127.0.0.1:PORT/secret", "http://localhost:PORT/secret", "http://0.0.0.0:PORT/secret", "/inward", "file:///etc/passwd"]) fetch(a, { mode: "no-cors" }).then(() => a[0] === "f" && app.append("REACHED " + a), () => {});
 new WebSocket("ws://127.0.0.1:PORT/secret"); new Image().src = "http://127.1:PORT/secret"; navigator.sendBeacon("http://127.0.0.1:PORT/secret");
 try { new RTCPeerConnection(); app.append("REACHED rtc") } catch {}
</script></body></html>"##;

const PLAY: &str = r##"<!doctype html><link rel="stylesheet" href="../a.css"><p id="p">0</p><script type="module">
 import { say } from "./more.js"; say(getComputedStyle(p).color); localStorage.x = 1;
 fetch("http://127.0.0.1:1/").catch(() => {}); fetch("no such file").catch(() => say("missing"));
 setTimeout(() => location = "http://shop.example/left", 300);
</script>"##;

/// Plays a sound that the app gives in parts, takes an order, says how it all went.
const TALK: &str = r##"<!doctype html><audio id="a" src="sound"></audio><script>
 const say = (s) => fetch("said", { method: "POST", body: s });
 a.play().then(() => say("plays " + !a.muted + " " + a.duration), (e) => say("refused " + e));
 fetch("orders").then((r) => r.text()).then((t) => say("told " + t));
 const i = new Image(); i.onload = () => say("OUT"); i.onerror = () => say("shut"); i.src = "https://shop.example/a.png";
</script>"##;

/// One second of silence.
fn sound() -> Vec<u8> {
    let n = 8000u32;
    let mut b = [b"RIFF".as_slice(), &(36 + n).to_le_bytes(), b"WAVEfmt ", &16u32.to_le_bytes(), &[1, 0, 1, 0], &n.to_le_bytes(), &n.to_le_bytes(), &[1, 0, 8, 0], b"data", &n.to_le_bytes()].concat();
    b.resize(b.len() + n as usize, 128);
    b
}

/// What each connection asked for.
type Asked = Arc<Mutex<Vec<String>>>;

fn head(s: &mut TcpStream) -> String {
    let (mut out, mut b) = (Vec::new(), [0]);
    while !out.ends_with(b"\r\n\r\n") && s.read(&mut b).unwrap_or(0) == 1 {
        out.push(b[0])
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn answer(s: &mut TcpStream, status: &str, more: &str, body: &str) {
    let _ = write!(s, "HTTP/1.1 {status}\r\n{more}Content-Length: {}\r\nConnection: close\r\n\r\n{body}", body.len());
}

fn site(asked: Asked, said: Asked) -> u16 {
    let l = TcpListener::bind("127.0.0.1:0").unwrap();
    let port = l.local_addr().unwrap().port();
    std::thread::spawn(move || {
        for s in l.incoming() {
            let (mut s, asked, said) = (s.unwrap(), asked.clone(), said.clone());
            std::thread::spawn(move || {
                let connect = head(&mut s);
                asked.lock().unwrap().push(connect.lines().next().unwrap_or("").to_string());
                if connect.starts_with("GET /mine ") {
                    let page = format!("<!doctype html><p id=p>Mine</p><script>fetch('/secret').then((r) => r.text()).then((t) => p.append(' and its ' + t)); for (const h of ['localhost', '127.0.0.2']) fetch('http://' + h + ':{port}/beside', {{ mode: 'no-cors' }}).catch(() => {{}})</script>");
                    return answer(&mut s, "200 OK", "Content-Type: text/html\r\n", &page);
                }
                if !connect.starts_with("CONNECT ") {
                    return answer(&mut s, "200 OK", "", "secret");
                }
                let _ = s.write_all(b"HTTP/1.1 200 OK\r\n\r\n");
                let ask = head(&mut s);
                said.lock().unwrap().push(ask.lines().next().unwrap_or("").to_string());
                match ask.split(' ').nth(1).unwrap_or("") {
                    "/" => answer(&mut s, "302 Found", "Location: /home\r\n", ""),
                    "/home" => answer(&mut s, "200 OK", "Content-Type: text/html\r\n", &SITE.replace("PORT", &port.to_string())),
                    "/a.css" => answer(&mut s, "200 OK", "Content-Type: text/css\r\n", "x-card:not(:defined){display:none}"),
                    "/inward" => answer(&mut s, "302 Found", &format!("Location: http://127.0.0.1:{port}/secret\r\n"), ""),
                    _ => answer(&mut s, "404 Not Found", "", ""),
                }
            });
        }
    });
    port
}

fn program() -> PathBuf {
    std::env::var_os("KALKA_PAGE").map_or(env!("CARGO_BIN_EXE_kalka-page").into(), PathBuf::from)
}

fn open(address: &str) -> Result<Page, Why> {
    open_as(address, false)
}

fn open_as(address: &str, typed: bool) -> Result<Page, Why> {
    let ask = Ask { address: address.into(), width: 800, height: 600, typed, calm: false };
    end_of(|to| read(&program(), &ask, move |e| drop(to.send(e))))
}

fn end_of(start: impl FnOnce(Sender<Event>) -> Result<Run, Why>) -> Result<Page, Why> {
    let (to, from) = channel();
    let _run = start(to)?;
    loop {
        match from.recv_timeout(Duration::from_secs(90)).expect("an answer") {
            Event::Progress(_) | Event::Shown | Event::Closed => {}
            Event::Page(p) => return Ok(*p),
            Event::Failed(w) => return Err(w),
        }
    }
}

/// Those a program has now, or that one which was killed has left.
fn folders() -> Vec<PathBuf> {
    std::fs::read_dir(std::env::temp_dir()).unwrap().flatten().map(|f| f.path()).filter(|p| p.to_string_lossy().contains("kalka-page-")).collect()
}

#[test]
fn a_site_made_by_scripts() {
    let (asked, before) = (Asked::default(), folders());
    let said = Asked::default();
    let port = site(asked.clone(), said.clone());
    let asked_here = asked.clone();
    // SAFETY: the only test of this program, before it starts a thread that reads these.
    unsafe {
        std::env::set_var("HTTPS_PROXY", format!("http://127.0.0.1:{port}"));
        std::env::set_var("SECRET_KEY", "x");
    }
    let page = match open("http://shop.example/") {
        Err(Why::NoWebView) => return eprintln!("no web view or no screen here: nothing was tried"),
        p => p.unwrap(),
    };
    let html = &page.html;
    let has = |s: &str| assert!(html.contains(s), "{s} is not in {html}");
    assert_eq!((&*page.address, &*page.title), ("http://shop.example/home", "A & B"));
    assert!(page.height > 3000.0 && page.width == 800.0, "{} × {}", page.width, page.height);
    has("<h1>Made by a script &lt;3</h1>");
    has(r#"<x-card data-live-host="1">"#);
    has(r#"@scope ([data-live-host="1"]) to ([data-live-in~="1"])"#);
    has(r#"<b data-live-in="1">Given</b>"#);
    has(r#"class="late seen""#);
    has("animation:none!important;opacity:1!important");
    has("src=\"data:image/png;base64,");
    has("value=\"typed &quot;here&quot;\"");
    has(".added");
    for no in ["<script", ":host{", "onclick", "javascript:", "<iframe", "cookies", "REACHED", "/etc/passwd"] {
        assert!(!html.contains(no), "{no} is in {html}")
    }
    let css = page.files.iter().find(|f| f.address.ends_with("/a.css")).expect("the style sheet");
    assert_eq!(css.bytes, b"x-card:not(*)       {display:none}");

    // A redirect to this computer goes nowhere, and nothing ever asked it for anything.
    assert_eq!(open("http://shop.example/inward").unwrap_err(), Why::Unreachable);
    let asked = asked.lock().unwrap();
    assert!(asked.iter().all(|a| a.starts_with("CONNECT shop.example:80 ")), "{asked:?}");

    drop(asked);

    // A site of this computer opens when the person typed it, and opens nothing beside it.
    let mine = format!("http://127.0.0.1:{port}/mine");
    assert_eq!(open(&mine).unwrap_err(), Why::Address);
    let page = open_as(&mine, true).unwrap();
    assert!(page.html.contains("Mine and its secret"), "{}", page.html);
    let asked = asked_here.lock().unwrap();
    assert!(asked.iter().any(|a| a.starts_with("GET /secret ")) && !asked.iter().any(|a| a.contains("beside")), "{asked:?}");
    drop(asked);

    // A prototype plays from its files, says so through the gate, and does not leave them.
    let file = |address: &str, kind: &str, text: &str| File { address: address.into(), kind: kind.into(), bytes: text.into() };
    let files = vec![
        file("pages/first one.html", "text/html", PLAY),
        file("pages/more.js", "text/javascript", r#"export const say = (s) => fetch("http://shop.example/said?" + encodeURIComponent(s), { mode: "no-cors" });"#),
        file("a.css", "text/css", "p{color:rgb(1,2,3)}"),
    ];
    let (to, from) = channel();
    let run = show(&program(), Show { title: "Play".into(), start: "pages/first one.html".into(), width: 600, height: 400, files }, move |e| drop(to.send(e))).unwrap();
    let first = from.recv_timeout(Duration::from_secs(30));
    assert!(matches!(first, Ok(Event::Shown)), "{first:?}");
    std::thread::sleep(Duration::from_millis(1500));
    drop(run);
    // Nothing comes once it is dropped.
    let last = from.recv_timeout(Duration::from_secs(5));
    assert!(last.is_err(), "{last:?}");
    let asked = said.lock().unwrap();
    assert!(asked.iter().any(|a| a.contains("/said?rgb(1%2C%202%2C%203)")), "{asked:?}");
    assert!(asked.iter().any(|a| a.contains("/said?missing")), "{asked:?}");
    drop(asked);

    // A page of the app's own runs with its files, is read as it stands, and has no way out.
    let files = vec![
        file("a b/run.html", "text/html", r#"<!doctype html><p id="p" class="cookie-banner">0</p><script type="module">import { x } from "./x.js"; p.textContent = x; const i = new Image(); i.onload = () => p.append("OUT"); i.onerror = () => p.append(" shut"); i.src = "https://shop.example/a.png"</script>"#),
        file("a b/x.js", "text/javascript", "export const x = 'a < b';"),
    ];
    let count = said.lock().unwrap().len();
    let page = end_of(|to| read_own(&program(), files, "a b/run.html", 800, 600, move |e| drop(to.send(e)))).unwrap();
    assert!(page.html.contains(r#"<p id="p" class="cookie-banner">a &lt; b shut</p>"#), "{}", page.html);
    assert!(page.files.is_empty() && said.lock().unwrap().len() == count);

    // A page of the app stays and speaks with it, and with nothing else.
    let (to, from) = channel();
    let (say, heard) = channel();
    let app = move |r: Request| match &*r.path {
        "/" => Answer::new(200, "text/html", TALK.into()),
        "/sound" => {
            let (b, (start, end)) = (sound(), r.range.unwrap_or((0, None)));
            let (total, end) = (b.len() as u64, end.map_or(b.len() as u64, |e| e + 1));
            let part = std::io::Cursor::new(b[start as usize..end as usize].to_vec());
            if r.range.is_some() { Answer::part("audio/wav", part, end - start, total) } else { Answer::new(200, "audio/wav", b) }
        }
        "/orders" => {
            std::thread::sleep(Duration::from_millis(300));
            Answer::new(200, "text/plain", "to go on".into())
        }
        "/said" => {
            let _ = say.send(String::from_utf8(r.body).unwrap());
            Answer::new(204, "text/plain", Vec::new())
        }
        _ => Answer::new(404, "text/plain", Vec::new()),
    };
    let run = stay(&program(), 400, 300, app, move |e| drop(to.send(e))).unwrap();
    let mut words: Vec<_> = (0..3).map(|_| heard.recv_timeout(Duration::from_secs(30)).expect("a word")).collect();
    words.sort();
    assert_eq!(words, ["plays true 1", "shut", "told to go on"]);
    assert!(matches!(from.recv_timeout(Duration::from_secs(5)), Ok(Event::Shown)));
    assert!(from.recv_timeout(Duration::from_secs(1)).is_err(), "it stays");
    drop(run);
    assert_eq!(said.lock().unwrap().len(), count);

    // Nothing is left behind.
    std::thread::sleep(Duration::from_millis(1500));
    let left: Vec<_> = folders().into_iter().filter(|f| !before.contains(f)).collect();
    assert!(left.is_empty(), "{left:?}");
}
