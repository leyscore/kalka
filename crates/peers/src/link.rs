// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The line to one other computer: WebRTC with a single channel, on which all arrives and in order.
use crate::code::some;
use crate::turn::Lent;
use std::collections::VecDeque;
use std::net::{SocketAddr, UdpSocket};
use std::sync::Arc;
use kalka_here::Instant;
use std::time::Duration;
use str0m::change::{SdpAnswer, SdpOffer, SdpPendingOffer};
use str0m::channel::ChannelId;
use str0m::net::{Protocol, Receive};
use str0m::{Candidate, Event, IceConnectionState, Input, Output, Rtc};

/// A message goes in pieces of this size, each with whether it is the last.
const PIECE: usize = 16 << 10;
/// What may be on its way at once.
const FLIGHT: usize = 1 << 20;
/// More than any document in a room: whoever says more is cut.
const MOST: usize = 128 << 20;

/// Each socket, where it is in this network, and from outside. `None` where the computer has no such address.
pub(crate) type Locals = Vec<Option<(Way, SocketAddr, Option<SocketAddr>)>>;
/// What packets go out by.
#[derive(Clone)]
pub(crate) enum Way {
    Socket(Arc<UdpSocket>),
    /// An address lent by a server.
    Lent(Arc<Lent>),
}

pub(crate) enum Did {
    Open,
    Said(Vec<u8>),
    Ended,
}

pub(crate) struct Link {
    /// The same for both, so that a word that comes twice is known.
    pub id: u64,
    pub since: Instant,
    /// When it next wants to look at the clock.
    pub until: Instant,
    /// No sign of life since then.
    pub lost: Option<Instant>,
    rtc: Rtc,
    locals: Locals,
    called: Option<SdpPendingOffer>,
    channel: Option<ChannelId>,
    out: VecDeque<Vec<u8>>,
    come: Vec<u8>,
}

fn begin(locals: &Locals) -> Rtc {
    let mut rtc = Rtc::builder().set_sctp_max_buffered_amount(FLIGHT).build(Instant::now());
    for (way, at, outside) in locals.iter().flatten() {
        let c = match way {
            Way::Socket(_) => Candidate::host(*at, "udp"),
            Way::Lent(_) => Candidate::relayed(*at, *at, "udp"),
        };
        if let Ok(c) = c {
            rtc.add_local_candidate(c);
        }
        if let Some(c) = outside.filter(|o| o != at).and_then(|o| Candidate::server_reflexive(o, *at, "udp").ok()) {
            rtc.add_local_candidate(c);
        }
    }
    rtc
}

impl Link {
    fn new(id: u64, rtc: Rtc, locals: Locals, called: Option<SdpPendingOffer>) -> Link {
        let now = Instant::now();
        Link { id, since: now, until: now, lost: None, rtc, locals, called, channel: None, out: VecDeque::new(), come: vec![] }
    }
    /// Calls, with the words the other needs to answer.
    pub fn call(locals: Locals) -> Option<(Link, String)> {
        let mut rtc = begin(&locals);
        let mut change = rtc.sdp_api();
        change.add_channel("kalka".into());
        let (offer, pending) = change.apply()?;
        // A whole number for every reader of JSON.
        let id = u64::from_be_bytes(some()) >> 11;
        Some((Link::new(id, rtc, locals, Some(pending)), offer.to_sdp_string()))
    }
    pub fn answer(locals: Locals, id: u64, words: &str) -> Option<(Link, String)> {
        let mut rtc = begin(&locals);
        let answer = rtc.sdp_api().accept_offer(SdpOffer::from_sdp_string(words).ok()?).ok()?;
        Some((Link::new(id, rtc, locals, None), answer.to_sdp_string()))
    }
    pub fn answered(&mut self, words: &str) -> Vec<Did> {
        let Some(p) = self.called.take() else { return vec![] };
        let ok = SdpAnswer::from_sdp_string(words).is_ok_and(|a| self.rtc.sdp_api().accept_answer(p, a).is_ok());
        if ok { self.tick(Instant::now()) } else { vec![Did::Ended] }
    }
    pub fn is_open(&self) -> bool {
        self.channel.is_some()
    }
    pub fn has_said_all(&mut self) -> bool {
        self.out.is_empty() && self.channel.and_then(|c| self.rtc.channel(c)).is_none_or(|mut c| c.buffered_amount() == 0)
    }

    /// `None` when it is not for this line.
    pub fn packet(&mut self, socket: usize, from: SocketAddr, b: &[u8]) -> Option<Vec<Did>> {
        let (_, at, _) = self.locals.get(socket)?.as_ref()?;
        let r = Receive::new(Protocol::Udp, from, *at, b).ok()?;
        let input = Input::Receive(Instant::now(), r);
        if !self.rtc.accepts(&input) {
            return None;
        }
        Some(if self.rtc.handle_input(input).is_ok() || self.rtc.is_alive() { self.go_on() } else { vec![Did::Ended] })
    }
    pub fn tick(&mut self, now: Instant) -> Vec<Did> {
        if self.rtc.handle_input(Input::Timeout(now)).is_ok() { self.go_on() } else { vec![Did::Ended] }
    }
    /// What is not `kept` goes only when nothing else waits.
    pub fn say(&mut self, what: &[u8], kept: bool) -> Vec<Did> {
        if !kept && !self.out.is_empty() {
            return vec![];
        }
        let n = what.len().div_ceil(PIECE).max(1);
        for i in 0..n {
            let piece = &what[i * PIECE..what.len().min((i + 1) * PIECE)];
            self.out.push_back([&[u8::from(i + 1 == n)], piece].concat())
        }
        self.go_on()
    }

    /// Sends what can go, and tells what happened.
    fn go_on(&mut self) -> Vec<Did> {
        let mut all = vec![];
        loop {
            while let (Some(id), Some(next)) = (self.channel, self.out.front()) {
                match self.rtc.channel(id).map(|mut c| c.write(true, next)) {
                    Some(Ok(true)) => _ = self.out.pop_front(),
                    Some(Ok(false)) => break,
                    _ => {
                        all.push(Did::Ended);
                        return all;
                    }
                }
            }
            match self.rtc.poll_output() {
                Ok(Output::Timeout(t)) => {
                    // One that asks for now again and again must not hold the others.
                    self.until = t.max(Instant::now() + Duration::from_millis(1));
                    if !self.rtc.is_alive() {
                        all.push(Did::Ended)
                    }
                    return all;
                }
                Ok(Output::Transmit(t)) => {
                    if let Some((s, ..)) = self.locals.iter().flatten().find(|(_, at, _)| *at == t.source) {
                        // One that is lost on the way is sent again.
                        match s {
                            Way::Socket(s) => _ = s.send_to(&t.contents, t.destination),
                            Way::Lent(l) => l.send(t.destination, &t.contents),
                        }
                    }
                }
                Ok(Output::Event(e)) => match e {
                    Event::ChannelOpen(id, _) if self.channel.is_none() => {
                        self.channel = Some(id);
                        all.push(Did::Open)
                    }
                    Event::ChannelData(d) => {
                        let Some((last, piece)) = d.data.split_first() else { continue };
                        if self.come.len() + piece.len() > MOST {
                            all.push(Did::Ended);
                            return all;
                        }
                        self.come.extend_from_slice(piece);
                        if *last == 1 {
                            all.push(Did::Said(std::mem::take(&mut self.come)))
                        }
                    }
                    Event::ChannelClose(_) => {
                        all.push(Did::Ended);
                        return all;
                    }
                    Event::IceConnectionStateChange(s) => {
                        self.lost = (s == IceConnectionState::Disconnected).then(|| self.lost.unwrap_or_else(Instant::now))
                    }
                    _ => {}
                },
                Err(_) => {
                    all.push(Did::Ended);
                    return all;
                }
            }
        }
    }
}
