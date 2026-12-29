// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! A line that stays open both ways, in a page of a browser: only to the machine the page comes from, and only where work
//! can wait. A page is not told of the answers to its pings: it says `ping` in words, and that machine answers `pong`,
//! once it has dealt with what came before.
use crate::address::host_of;
use crate::{CONNECT, Error, page};
use kalka_here::{Instant, may_wait, nap, wake};
use std::cell::{Cell, RefCell};
use std::collections::VecDeque;
use std::rc::Rc;
use std::time::Duration;
use wasm_bindgen::closure::Closure;
use wasm_bindgen::{JsCast, JsValue};
use web_sys::js_sys::{ArrayBuffer, Function, Uint8Array};
use web_sys::{BinaryType, CloseEvent, MessageEvent, WebSocket};

/// Without anything, not even an answer to a ping: the other side is gone. Ping more often.
const SILENCE: Duration = Duration::from_secs(45);
/// A page nobody looks at has its moments far apart: it asks later, and is told later.
const HIDDEN: Duration = Duration::from_secs(150);

#[derive(Debug, PartialEq)]
pub enum Heard {
    Bytes(Vec<u8>),
    Text(String),
    /// The answer to a ping: what was said before it has arrived.
    Pong,
    /// The other side ended it, with its reason as a number: 1005 without one.
    Closed(u16),
}

#[derive(Default)]
struct Came {
    all: RefCell<VecDeque<Heard>>,
    open: Cell<bool>,
    closed: Cell<bool>,
}
impl Came {
    fn bell(&self) -> usize {
        kalka_here::key(self)
    }
    fn add(&self, h: Heard) {
        self.all.borrow_mut().push_back(h);
        wake(self.bell())
    }
}

pub struct Line {
    host: String,
    socket: WebSocket,
    came: Rc<Came>,
    /// They hear as long as it is there.
    _ears: (Closure<dyn FnMut()>, Closure<dyn FnMut(MessageEvent)>, Closure<dyn FnMut(CloseEvent)>),
}

impl Line {
    pub fn open(address: &str) -> Result<Line, Error> {
        Line::open_for(address, None)
    }
    pub fn open_for(address: &str, speech: Option<&str>) -> Result<Line, Error> {
        let web = address.strip_prefix("ws").map(|r| format!("http{r}")).ok_or(Error::Address)?;
        let host = host_of(&web, true)?;
        let away = |_: JsValue| Error::Away(host.clone());
        if !page::is_home(address) || !may_wait() {
            return Err(away(JsValue::NULL));
        }
        let socket = match speech {
            Some(s) => WebSocket::new_with_str(address, s),
            None => WebSocket::new(address),
        };
        let socket = socket.map_err(away)?;
        socket.set_binary_type(BinaryType::Arraybuffer);
        let came = Rc::new(Came::default());
        let c = came.clone();
        let opened = Closure::<dyn FnMut()>::new(move || {
            c.open.set(true);
            wake(c.bell())
        });
        let c = came.clone();
        let said = Closure::<dyn FnMut(MessageEvent)>::new(move |e: MessageEvent| {
            let d = e.data();
            c.add(match d.dyn_ref::<ArrayBuffer>() {
                Some(b) => Heard::Bytes(Uint8Array::new(b).to_vec()),
                None => match d.as_string().unwrap_or_default() {
                    s if s == "pong" => Heard::Pong,
                    s => Heard::Text(s),
                },
            })
        });
        let c = came.clone();
        let ended = Closure::<dyn FnMut(CloseEvent)>::new(move |e: CloseEvent| c.add(Heard::Closed(e.code())));
        let f = |c: &JsValue| c.unchecked_ref::<Function>().clone();
        socket.set_onopen(Some(&f(opened.as_ref())));
        socket.set_onmessage(Some(&f(said.as_ref())));
        socket.set_onclose(Some(&f(ended.as_ref())));
        let line = Line { host, socket, came, _ears: (opened, said, ended) };
        let until = Instant::now() + CONNECT;
        while !line.came.open.get() {
            let left = until.saturating_duration_since(Instant::now());
            if left.is_zero() || !line.came.all.borrow().is_empty() {
                return Err(Error::Away(line.host.clone()));
            }
            nap(&[line.came.bell()], Some(left))
        }
        Ok(line)
    }
    fn is_open(&self) -> Result<(), Error> {
        if self.is_closed() {
            return Err(Error::Stopped);
        }
        if self.socket.ready_state() == WebSocket::OPEN { Ok(()) } else { Err(Error::Broken(self.host.clone(), String::new())) }
    }
    fn why(&self, _: JsValue) -> Error {
        Error::Broken(self.host.clone(), String::new())
    }
    pub fn say(&self, b: &[u8]) -> Result<(), Error> {
        self.is_open()?;
        self.socket.send_with_u8_array(b).map_err(|e| self.why(e))
    }
    /// The same with words, for who only reads those.
    pub fn tell(&self, words: &str) -> Result<(), Error> {
        self.is_open()?;
        self.socket.send_with_str(words).map_err(|e| self.why(e))
    }
    /// Asks whether the other side is still there.
    pub fn ping(&self) -> Result<(), Error> {
        self.tell("ping")
    }
    /// Ends it: `hear` comes back with [`Error::Stopped`].
    pub fn close(&self) {
        if !self.came.closed.replace(true) {
            let _ = self.socket.close_with_code(1000);
            wake(self.came.bell())
        }
    }
    pub fn is_closed(&self) -> bool {
        self.came.closed.get()
    }
    /// Waits for the next thing said.
    pub fn hear(&self) -> Result<Heard, Error> {
        let from = Instant::now();
        loop {
            if self.is_closed() {
                return Err(Error::Stopped);
            }
            if let Some(h) = self.came.all.borrow_mut().pop_front() {
                return Ok(h);
            }
            let hidden = web_sys::window().and_then(|w| w.document()).is_some_and(|d| d.hidden());
            let left = if hidden { HIDDEN } else { SILENCE }.saturating_sub(from.elapsed());
            if left.is_zero() {
                return Err(Error::Late(self.host.clone()));
            }
            nap(&[self.came.bell()], Some(left))
        }
    }
}
impl Drop for Line {
    fn drop(&mut self) {
        self.close();
        self.socket.set_onopen(None);
        self.socket.set_onmessage(None);
        self.socket.set_onclose(None)
    }
}
