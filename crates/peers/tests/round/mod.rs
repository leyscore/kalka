// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! A TURN server as small as can be, for this computer only: it wants a name, lends an address of UDP, and passes on
//! what comes from those it was told to let in. It does not check the proof; a true server does.
use std::collections::HashSet;
use std::io::{Read, Write};
use std::net::{Ipv4Addr, SocketAddrV4, TcpListener, TcpStream, UdpSocket};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};

const COOKIE: [u8; 4] = [0x21, 0x12, 0xa4, 0x42];
static PASSED: AtomicUsize = AtomicUsize::new(0);

/// How much was passed on.
pub fn passed() -> usize {
    PASSED.load(Ordering::SeqCst)
}
pub fn open() -> String {
    let l = TcpListener::bind("127.0.0.1:0").unwrap();
    let at = l.local_addr().unwrap().to_string();
    std::thread::spawn(move || {
        for s in l.incoming() {
            std::thread::spawn(move || serve(s.unwrap()));
        }
    });
    at
}
fn message(kind: u16, id: &[u8], parts: &[(u16, Vec<u8>)]) -> Vec<u8> {
    let mut b = vec![];
    for (k, v) in parts {
        b.extend(k.to_be_bytes());
        b.extend((v.len() as u16).to_be_bytes());
        b.extend(v);
        b.resize(b.len().next_multiple_of(4), 0)
    }
    [&kind.to_be_bytes()[..], &(b.len() as u16).to_be_bytes(), &COOKIE, id, &b].concat()
}
fn written(a: SocketAddrV4) -> Vec<u8> {
    let (p, i) = (a.port().to_be_bytes(), a.ip().octets());
    [vec![0, 1, p[0] ^ COOKIE[0], p[1] ^ COOKIE[1]], (0..4).map(|n| i[n] ^ COOKIE[n]).collect()].concat()
}
fn address(b: &[u8]) -> SocketAddrV4 {
    let ip: [u8; 4] = std::array::from_fn(|i| b[4 + i] ^ COOKIE[i]);
    SocketAddrV4::new(Ipv4Addr::from(ip), u16::from_be_bytes([b[2] ^ COOKIE[0], b[3] ^ COOKIE[1]]))
}
fn serve(mut s: TcpStream) -> Option<()> {
    let out = UdpSocket::bind("127.0.0.1:0").unwrap();
    let std::net::SocketAddr::V4(at) = out.local_addr().unwrap() else { return None };
    let line = Arc::new(Mutex::new(s.try_clone().unwrap()));
    let let_in = Arc::new(Mutex::new(HashSet::new()));
    let (o, l, all) = (out.try_clone().unwrap(), line.clone(), let_in.clone());
    std::thread::spawn(move || {
        let mut b = [0; 2048];
        while let Ok((n, std::net::SocketAddr::V4(from))) = o.recv_from(&mut b) {
            if all.lock().unwrap().contains(from.ip()) {
                PASSED.fetch_add(n, Ordering::SeqCst);
                if l.lock().unwrap().write_all(&message(0x17, &[1; 12], &[(0x12, written(from)), (0x13, b[..n].to_vec())])).is_err() {
                    return;
                }
            }
        }
    });
    loop {
        let mut head = [0; 20];
        s.read_exact(&mut head).ok()?;
        let mut b = vec![0; usize::from(u16::from_be_bytes([head[2], head[3]]))];
        s.read_exact(&mut b).ok()?;
        let (mut parts, mut rest) = (vec![], &b[..]);
        while !rest.is_empty() {
            let n = usize::from(u16::from_be_bytes([rest[2], rest[3]]));
            parts.push((u16::from_be_bytes([rest[0], rest[1]]), rest[4..4 + n].to_vec()));
            rest = &rest[4 + n.next_multiple_of(4)..]
        }
        let part = |k: u16| parts.iter().find(|p| p.0 == k).map(|p| p.1.clone());
        let (kind, id) = (u16::from_be_bytes([head[0], head[1]]), &head[8..]);
        let answer = match kind {
            0x16 => {
                if let_in.lock().unwrap().contains(address(&part(0x12)?).ip()) {
                    let _ = out.send_to(&part(0x13)?, address(&part(0x12)?));
                }
                continue;
            }
            _ if part(6).as_deref() != Some(b"ada") || part(8).map(|p| p.len()) != Some(20) || part(0x15).as_deref() != Some(b"once") => {
                message(kind | 0x110, id, &[(9, vec![0, 0, 4, 1]), (0x14, b"here".to_vec()), (0x15, b"once".to_vec())])
            }
            3 => message(0x103, id, &[(0x16, written(at)), (0x0d, vec![0, 0, 2, 88])]),
            8 => {
                let_in.lock().unwrap().insert(*address(&part(0x12)?).ip());
                message(0x108, id, &[])
            }
            _ => message(kind | 0x100, id, &[]),
        };
        line.lock().unwrap().write_all(&answer).ok()?
    }
}
