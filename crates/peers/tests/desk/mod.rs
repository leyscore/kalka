// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! A small MQTT server over a WebSocket, for the tests of rooms: it passes on what it is told.
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::{Arc, Mutex};
use std::thread;

/// Those who listen on this computer, by the program that runs: its rooms.
pub fn ports() -> Vec<u16> {
    let all = std::fs::read_to_string("/proc/self/net/udp").unwrap_or_default();
    all.lines().skip(1).filter_map(|l| u16::from_str_radix(l.split_whitespace().nth(1)?.strip_prefix("0100007F:")?, 16).ok()).collect()
}
static TOLD: Mutex<Vec<(String, TcpStream)>> = Mutex::new(vec![]);
/// Says something in all rooms, as someone who has no code can.
pub fn tell_all(what: &[Vec<u8>]) {
    for (topic, s) in TOLD.lock().unwrap().iter_mut() {
        for w in what {
            let mut b = (topic.len() as u16).to_be_bytes().to_vec();
            b.extend(topic.as_bytes());
            b.extend(w);
            let n = b.len();
            let size = if n < 128 { vec![n as u8] } else { vec![(n % 128) as u8 | 128, (n / 128) as u8] };
            let _ = s.write_all(&frame(&[&[0x30][..], &size, &b].concat()));
        }
    }
}

/// Opens one, which lives as long as the program. Gives its address.
pub fn open() -> String {
    let l = TcpListener::bind("127.0.0.1:0").unwrap();
    let address = format!("ws://{}/mqtt", l.local_addr().unwrap());
    let all: Arc<Mutex<Vec<(String, TcpStream)>>> = Arc::default();
    thread::spawn(move || {
        for s in l.incoming().flatten() {
            let all = all.clone();
            thread::spawn(move || serve(s, &all));
        }
    });
    address
}
fn frame(b: &[u8]) -> Vec<u8> {
    let mut out = vec![0x82];
    if b.len() < 126 {
        out.push(b.len() as u8)
    } else {
        out.push(126);
        out.extend((b.len() as u16).to_be_bytes())
    }
    out.extend(b);
    out
}
fn serve(mut s: TcpStream, all: &Mutex<Vec<(String, TcpStream)>>) -> Option<()> {
    let mut r = BufReader::new(s.try_clone().ok()?);
    let mut head = String::new();
    while !head.ends_with("\r\n\r\n") {
        if r.read_line(&mut head).ok()? == 0 {
            return None;
        }
    }
    assert!(head.contains("Sec-WebSocket-Protocol: mqtt"));
    let key = head.lines().find_map(|l| l.strip_prefix("Sec-WebSocket-Key: "))?;
    let sum = aws_lc_rs::digest::digest(&aws_lc_rs::digest::SHA1_FOR_LEGACY_USE_ONLY, format!("{key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11").as_bytes());
    write!(s, "HTTP/1.1 101 x\r\nUpgrade: websocket\r\nSec-WebSocket-Protocol: mqtt\r\nSec-WebSocket-Accept: {}\r\n\r\n", base64(sum.as_ref())).ok()?;
    loop {
        let mut two = [0; 2];
        r.read_exact(&mut two).ok()?;
        let mut n = u64::from(two[1] & 127);
        if n > 125 {
            let mut more = vec![0; if n == 126 { 2 } else { 8 }];
            r.read_exact(&mut more).ok()?;
            n = more.iter().fold(0, |n, b| n << 8 | u64::from(*b))
        }
        let (mut mask, mut b) = ([0; 4], vec![0; n as usize]);
        r.read_exact(&mut mask).ok()?;
        r.read_exact(&mut b).ok()?;
        b.iter_mut().zip(mask.iter().cycle()).for_each(|(b, m)| *b ^= m);
        if two[0] & 15 != 2 {
            continue;
        }
        // One packet for each message, as this app says them.
        let body = 1 + b[1..].iter().position(|b| *b < 128)? + 1;
        let text = |at: usize| String::from_utf8_lossy(&b[at + 2..at + 2 + usize::from(u16::from_be_bytes([b[at], b[at + 1]]))]).into_owned();
        match b[0] >> 4 {
            1 => s.write_all(&frame(&[0x20, 2, 0, 0])).ok()?,
            8 => {
                all.lock().unwrap().push((text(body + 2), s.try_clone().ok()?));
                TOLD.lock().unwrap().push((text(body + 2), s.try_clone().ok()?));
                s.write_all(&frame(&[0x90, 3, 0, 1, 0])).ok()?
            }
            3 => {
                let topic = text(body);
                all.lock().unwrap().retain_mut(|(t, s)| *t != topic || s.write_all(&frame(&b)).is_ok())
            }
            12 => s.write_all(&frame(&[0xd0, 0])).ok()?,
            _ => return None,
        }
    }
}
fn base64(b: &[u8]) -> String {
    const L: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let one = |c: &[u8]| {
        let n = c.iter().fold(0u32, |n, b| n << 8 | u32::from(*b)) << (8 * (3 - c.len()));
        (0..4).map(|i| if i <= c.len() { char::from(L[(n >> (18 - 6 * i) & 63) as usize]) } else { '=' }).collect::<String>()
    };
    b.chunks(3).map(one).collect()
}
