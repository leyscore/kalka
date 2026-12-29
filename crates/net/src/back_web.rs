// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Where the person comes back at the end of a sign-in, in a page: another page of the same place, `signed-in.html`. It
//! hands over what it was given, and shows what it is told.
use crate::signin::MOST;
use crate::{Error, Net, Refusal, decoded};
use kalka_here::Instant;
use std::cell::RefCell;
use std::rc::Rc;
use std::time::Duration;
use wasm_bindgen::prelude::*;
use web_sys::js_sys::{Object, Reflect};
use web_sys::{BroadcastChannel, MessageEvent};

const CHANNEL: &str = "kalka-signed-in";
type Back = (Browser, Vec<(String, String)>);

pub struct Desk {
    channel: BroadcastChannel,
    came: Rc<RefCell<Vec<String>>>,
    _hears: Closure<dyn FnMut(MessageEvent)>,
}
impl Desk {
    pub fn open() -> Result<Desk, Refusal> {
        let channel = BroadcastChannel::new(CHANNEL).map_err(|_| Refusal::NoReturn)?;
        let came: Rc<RefCell<Vec<String>>> = Rc::default();
        let to = came.clone();
        let hears = Closure::<dyn FnMut(MessageEvent)>::new(move |e: MessageEvent| {
            if let Some(s) = Reflect::get(&e.data(), &"came".into()).ok().and_then(|v| v.as_string()) {
                to.borrow_mut().push(s)
            }
        });
        channel.set_onmessage(Some(hears.as_ref().unchecked_ref()));
        Ok(Desk { channel, came, _hears: hears })
    }
    pub fn address(&self) -> Result<String, Refusal> {
        let home = web_sys::window().and_then(|w| w.location().origin().ok()).ok_or(Refusal::NoReturn)?;
        Ok(format!("{home}/signed-in"))
    }
    pub fn wait(self, net: &Net, state: &str) -> Result<Back, Refusal> {
        let start = Instant::now();
        while start.elapsed() < MOST {
            if net.is_stopped() {
                return Err(Error::Stopped.into());
            }
            // Several windows of the app may be waiting, each for its own.
            let said = std::mem::take(&mut *self.came.borrow_mut());
            for said in said {
                let all: Vec<_> = said.trim_start_matches('?').split('&').filter_map(|p| p.split_once('=')).map(|(n, v)| (decoded(n), decoded(v))).collect();
                if all.iter().any(|p| p.0 == "state" && p.1 == state) {
                    return Ok((Browser(self, state.into()), all));
                }
            }
            kalka_here::thread::sleep(Duration::from_millis(80))
        }
        Err(Refusal::Late)
    }
}
impl Drop for Desk {
    fn drop(&mut self) {
        self.channel.set_onmessage(None);
        self.channel.close()
    }
}
pub struct Browser(Desk, String);
impl Browser {
    pub fn leave(self, page: &str) {
        let told = Object::new();
        for (name, v) in [("state", &*self.1), ("page", page)] {
            let _ = Reflect::set(&told, &name.into(), &v.into());
        }
        let _ = self.0.channel.post_message(&told);
    }
}
