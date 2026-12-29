// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
use kalka_net::{Ask, Error, Net};
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::mpsc::{Receiver, channel};
use std::thread;
use std::time::{Duration, Instant};

/// A server on this computer for one connection. Gives back its address and, later, the head of what it
/// was asked.
fn serve(f: impl FnOnce(&mut TcpStream) + Send + 'static) -> (String, Receiver<String>) {
    let l = TcpListener::bind("127.0.0.1:0").unwrap();
    let address = format!("http://{}", l.local_addr().unwrap());
    let (tell, told) = channel();
    thread::spawn(move || {
        let (mut s, _) = l.accept().unwrap();
        let mut head = String::new();
        let mut r = BufReader::new(s.try_clone().unwrap());
        while !head.ends_with("\r\n\r\n") {
            r.read_line(&mut head).unwrap();
        }
        let size = head.lines().find_map(|l| l.to_ascii_lowercase().strip_prefix("content-length: ")?.parse().ok()).unwrap_or(0);
        let mut body = vec![0; size];
        r.read_exact(&mut body).unwrap();
        tell.send(head + &String::from_utf8(body).unwrap()).unwrap();
        f(&mut s)
    });
    (address, told)
}
fn say(s: &mut TcpStream, words: &str) {
    let _ = s.write_all(words.as_bytes());
}
const STREAM: &str = "HTTP/1.1 200 OK\r\ncontent-type: text/event-stream\r\ntransfer-encoding: chunked\r\n\r\n";

#[test]
fn an_address_of_a_stranger_does_not_lead_here() {
    let (a, _told) = serve(|s| say(s, "HTTP/1.1 200 OK\r\ncontent-length: 2\r\n\r\nno"));
    let net = Net::only(|ip| !ip.is_loopback());
    for a in [a.replace("127.0.0.1", "localhost"), a.clone()] {
        let r = net.send(Ask::get(a)).err();
        assert!(matches!(r, Some(Error::Away(_))), "{r:?}")
    }
    // A redirect ends where it leads, and says so.
    let (b, _told) = serve(move |s| say(s, &format!("HTTP/1.1 302 Found\r\nlocation: {a}/there\r\ncontent-length: 0\r\n\r\n")));
    let r = Net::only(|_| true).send(Ask::get(b)).unwrap();
    assert!(r.address().ends_with("/there"), "{}", r.address());
}

#[test]
fn json_goes_and_comes_back() {
    let (a, told) = serve(|s| say(s, "HTTP/1.1 200 OK\r\ncontent-length: 11\r\nx-left: 3\r\n\r\n{\"ok\":true}"));
    let r = Net::new().send(Ask::post(a).secret("authorization", "Bearer k").json(&serde_json::json!({ "q": 1 }))).unwrap().good().unwrap();
    assert_eq!((r.status(), r.header("X-Left"), r.header("none"), r.size()), (200, "3", "", Some(11)));
    assert_eq!(r.json(100).unwrap()["ok"], true);
    let asked = told.recv().unwrap();
    assert!(asked.starts_with("POST / ") && asked.contains("authorization: Bearer k") && asked.ends_with("{\"q\":1}"), "{asked}");
}

#[test]
fn an_answer_is_read_as_it_comes() {
    let (go, wait) = channel();
    let (a, _told) = serve(move |s| {
        say(s, STREAM);
        say(s, "4\r\none\n\r\n");
        wait.recv().unwrap();
        say(s, "4\r\ntwo\n\r\n0\r\n\r\n")
    });
    let mut lines = BufReader::new(Net::new().send(Ask::get(a)).unwrap()).lines();
    assert_eq!(lines.next().unwrap().unwrap(), "one");
    // The second is only sent now.
    go.send(()).unwrap();
    assert_eq!(lines.next().unwrap().unwrap(), "two");
    assert!(lines.next().is_none());
}

#[test]
fn stopping_ends_a_wait_at_once() {
    // Before the answer, and in the middle of it.
    for head in ["", STREAM] {
        let (a, _told) = serve(move |s| {
            say(s, head);
            thread::sleep(Duration::from_secs(20))
        });
        let net = Net::new();
        let other = net.clone();
        let t = thread::spawn(move || {
            thread::sleep(Duration::from_millis(200));
            other.stop()
        });
        let start = Instant::now();
        let e = net.send(Ask::get(a)).and_then(|r| r.bytes(100)).unwrap_err();
        assert!(matches!(e, Error::Stopped), "{e:?}");
        assert!(start.elapsed() < Duration::from_secs(3));
        t.join().unwrap();
        assert!(matches!(net.send(Ask::get("http://127.0.0.1:1/")), Err(Error::Stopped)));
    }
}

#[test]
fn silence_is_an_error_but_a_slow_answer_is_not() {
    let (a, _told) = serve(|s| {
        say(s, STREAM);
        for _ in 0..4 {
            thread::sleep(Duration::from_millis(150));
            say(s, "1\r\n.\r\n")
        }
        thread::sleep(Duration::from_secs(20))
    });
    let mut r = Net::new().send(Ask::get(a).silence(Duration::from_millis(400))).unwrap();
    let mut got = [0; 4];
    r.read_exact(&mut got).unwrap();
    assert_eq!(&got, b"....");
    let e = r.read(&mut got).unwrap_err().downcast::<Error>().unwrap();
    assert!(matches!(e, Error::Late(_)), "{e:?}");
}

#[test]
fn a_key_is_never_sent_elsewhere() {
    let elsewhere = TcpListener::bind("127.0.0.1:0").unwrap();
    let there = format!("HTTP/1.1 302 Found\r\nlocation: http://{}/\r\ncontent-length: 0\r\n\r\n", elsewhere.local_addr().unwrap());
    let (a, _told) = serve(move |s| say(s, &there));
    let e = Net::new().send(Ask::get(a).secret("x-api-key", "k")).err().unwrap();
    assert!(matches!(e, Error::Moved(_)), "{e:?}");
    elsewhere.set_nonblocking(true).unwrap();
    assert!(elsewhere.accept().is_err());
}

#[test]
fn a_redirection_is_followed_without_a_key() {
    let (there, _t) = serve(|s| say(s, "HTTP/1.1 200 OK\r\ncontent-length: 4\r\n\r\nhere"));
    let (a, _told) = serve(move |s| say(s, &format!("HTTP/1.1 302 Found\r\nlocation: {there}/\r\ncontent-length: 0\r\n\r\n")));
    assert_eq!(Net::new().send(Ask::get(a)).unwrap().bytes(10).unwrap(), b"here");
}

#[test]
fn what_goes_wrong_is_said() {
    let (a, _t) = serve(|s| say(s, "HTTP/1.1 401 No\r\ncontent-length: 41\r\n\r\n{\"error\":{\"message\":\"Wrong key\",\"n\":100}}"));
    let e = Net::new().send(Ask::get(a)).unwrap().good().err().unwrap();
    assert_eq!(e.to_string(), "The service answered 401: Wrong key");

    let (a, _t) = serve(|s| say(s, "HTTP/1.1 200 OK\r\ncontent-length: 50\r\n\r\n0123456789"));
    let e = Net::new().send(Ask::get(a.clone())).unwrap().bytes(5).unwrap_err();
    assert!(matches!(e, Error::TooBig(_)), "{e:?}");

    let (a, _t) = serve(|s| say(s, "HTTP/1.1 200 OK\r\ncontent-length: 50\r\n\r\n0123456789"));
    let e = Net::new().send(Ask::get(a)).unwrap().bytes(500).unwrap_err();
    assert!(matches!(e, Error::Broken(..)), "{e:?}");

    let e = Net::new().send(Ask::get("http://127.0.0.1:1/secret?key=k")).err().unwrap();
    assert_eq!(e.to_string(), "127.0.0.1 cannot be reached.");
    let e = Net::new().send(Ask::get("https://a.b/").secret("authorization", "Bearer k\n")).err().unwrap();
    assert!(matches!(e, Error::Header));
}

/// `KALKA_NET=https://example.com/ cargo test -p kalka-net --test net web`: a real certificate, and one
/// that must be refused.
#[test]
fn web() {
    let Ok(a) = std::env::var("KALKA_NET") else { return };
    let r = Net::new().send(Ask::get(&a)).unwrap();
    println!("{a} answered {} {:?}", r.status(), r.good().err());
    if let Ok(bad) = std::env::var("KALKA_NET_BAD") {
        let e = Net::new().send(Ask::get(&bad)).err().unwrap();
        println!("{e}");
        assert!(matches!(e, Error::Unsure(..)), "{e:?}")
    }
}
