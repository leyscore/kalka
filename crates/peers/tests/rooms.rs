// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Several places of a room on this computer, introduced by a small server of the tests.
use kalka_peers::{Code, Heard, Relay, Room, Ways};
use std::collections::BTreeSet;
use std::sync::mpsc::{Receiver, channel};
use std::time::{Duration, Instant};

mod desk;
mod round;

struct One {
    room: Room,
    heard: Receiver<Heard>,
    who: BTreeSet<String>,
    said: Vec<Vec<u8>>,
}
impl One {
    fn new(code: &Code, post: &str) -> One {
        One::by(code, Ways { posts: vec![post.into()], near: true, ..Ways::default() })
    }
    fn by(code: &Code, ways: Ways) -> One {
        let (tell, heard) = channel();
        let room = Room::open(code, ways, move |h| _ = tell.send(h));
        One { room, heard, who: BTreeSet::new(), said: vec![] }
    }
    fn hear(&mut self) {
        for h in self.heard.try_iter() {
            match h {
                Heard::Came(p) => assert!(self.who.insert(p)),
                Heard::Left(p) => assert!(self.who.remove(&p)),
                Heard::Said(_, b) => self.said.push(b),
                Heard::Meets(_) => {}
            }
        }
    }
}
fn until(all: &mut [&mut One], what: &str, f: impl Fn(&[&mut One]) -> bool) {
    let start = Instant::now();
    loop {
        all.iter_mut().for_each(|a| a.hear());
        if f(all) {
            return;
        }
        assert!(start.elapsed() < Duration::from_secs(30), "{what}");
        std::thread::sleep(Duration::from_millis(5))
    }
}

#[test]
fn three_meet_and_one_leaves() {
    let post = desk::open();
    let code = Code::new();
    let (mut a, mut b) = (One::new(&code, &post), One::new(&code, &post));
    let mut other = One::new(&Code::new(), &post);
    until(&mut [&mut a, &mut b], "two meet", |all| all.iter().all(|a| a.who.len() == 1));
    let mut c = One::new(&code, &post);
    until(&mut [&mut a, &mut b, &mut c], "a third comes", |all| all.iter().all(|a| a.who.len() == 2));

    // Large enough for many pieces, and in order.
    let large: Vec<u8> = (0..5_000_000u32).map(|i| (i * 7 % 251) as u8).collect();
    a.room.say(None, large.clone());
    a.room.say(None, b"after".to_vec());
    until(&mut [&mut a, &mut b, &mut c], "all of it comes", |all| all[1..].iter().all(|a| a.said.len() == 2));
    assert!(b.said[0] == large && c.said[0] == large && b.said[1] == b"after");
    let only = b.who.iter().find(|p| !a.who.contains(*p)).unwrap().clone();
    b.room.say(Some(&only), vec![]);
    until(&mut [&mut a, &mut b, &mut c], "to one alone", |all| all[0].said.len() == 1);
    assert_eq!(c.said.len(), 2);

    // What is said last arrives.
    a.room.say(None, large[..3_000_000].to_vec());
    drop(a);
    until(&mut [&mut b, &mut c], "one leaves", |all| all.iter().all(|a| a.who.len() == 1 && a.said.len() == 3));
    other.hear();
    assert!(other.who.is_empty())
}

#[test]
fn what_is_broken_stops_nobody() {
    use std::net::UdpSocket;
    let post = desk::open();
    let code = Code::new();
    let (mut a, mut b) = (One::new(&code, &post), One::new(&code, &post));
    until(&mut [&mut a, &mut b], "two meet", |all| all.iter().all(|a| a.who.len() == 1));
    // Somebody at the same table without the code, and packets for whoever listens on this computer.
    let s = UdpSocket::bind("127.0.0.1:0").unwrap();
    let mut seed = 7u32;
    let mut any = || {
        seed = seed.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
        (seed >> 24) as u8
    };
    for port in desk::ports() {
        for n in 0..400 {
            // STUN, DTLS and RTP begin with these.
            let mut p: Vec<u8> = (0..n % 200).map(|_| any()).collect();
            if let Some(f) = p.first_mut() {
                *f = [0, 20, 22, 23, 128, 255][n % 6]
            }
            let _ = s.send_to(&p, ("127.0.0.1", port));
        }
    }
    desk::tell_all(&[b"".to_vec(), vec![0; 11], vec![9; 5000], b"{\"is\":\"gone\"}".to_vec()]);
    a.room.say(None, b"still here".to_vec());
    until(&mut [&mut a, &mut b], "it still arrives", |all| all[1].said.len() == 1);
    assert!(a.who.len() == 1 && b.said[0] == b"still here")
}

/// Two that find no straight way, by a relay of the tests; by a true one with `KALKA_TURN="host:port user word"`.
#[test]
fn two_meet_by_a_relay() {
    let post = desk::open();
    let real = std::env::var("KALKA_TURN").ok();
    let relay = match &real {
        Some(r) => {
            let mut r = r.split(' ').map(String::from);
            Relay { at: r.next().unwrap(), user: r.next().unwrap(), word: r.next().unwrap() }
        }
        None => Relay { at: round::open(), user: "ada".into(), word: "secret".into() },
    };
    let ways = Ways { posts: vec![post], relays: vec![relay], near: true, round: true, ..Ways::default() };
    let code = Code::new();
    let (mut a, mut b) = (One::by(&code, ways.clone()), One::by(&code, ways));
    until(&mut [&mut a, &mut b], "two meet", |all| all.iter().all(|a| a.who.len() == 1));
    let large: Vec<u8> = (0..3_000_000u32).map(|i| (i * 7 % 251) as u8).collect();
    a.room.say(None, large.clone());
    b.room.say(None, b"back".to_vec());
    until(&mut [&mut a, &mut b], "all of it comes", |all| all.iter().all(|a| a.said.len() == 1));
    assert!(b.said[0] == large && a.said[0] == b"back");
    assert!(real.is_some() || round::passed() > 3_000_000);
    drop(a);
    until(&mut [&mut b], "one leaves", |all| all[0].who.is_empty())
}
