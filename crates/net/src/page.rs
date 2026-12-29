// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What a page of a browser can ask of the web. Work that may wait does, and the page goes on ([`kalka_here::may_wait`]);
//! for whoever may not, the page waits too.
use kalka_here::{Instant, may_wait, nap, wake};
use std::cell::RefCell;
use std::io::{self, Read};
use std::rc::Rc;
use std::sync::{Arc, Mutex, PoisonError};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;
use wasm_bindgen::{JsCast, JsValue};
use wasm_bindgen_futures::{JsFuture, spawn_local};
use web_sys::js_sys::{Array, Reflect, Uint8Array};
use web_sys::{AbortController, Headers, ReadableStreamDefaultReader, RequestCredentials, RequestInit, RequestRedirect, Response, XmlHttpRequest};

pub struct Wanted<'a> {
    pub method: &'a str,
    pub address: &'a str,
    pub headers: &'a [(String, String)],
    pub body: &'a [u8],
    /// It goes nowhere but there.
    pub stays: bool,
    pub silence: Duration,
}
pub struct Got {
    pub status: u16,
    pub headers: Vec<(String, String)>,
    pub body: Flow,
}
pub enum Why {
    Away,
    Late,
    Stopped,
}

/// Whether an address is of the machine this page comes from.
pub fn is_home(address: &str) -> bool {
    let Some(home) = web_sys::window().and_then(|w| w.location().origin().ok()) else { return false };
    let web = address.strip_prefix("ws").map_or_else(|| address.to_string(), |r| format!("http{r}"));
    web.strip_prefix(&home).is_some_and(|r| r.is_empty() || r.starts_with(['/', '?', '#']))
}

static RELAY: Mutex<Option<String>> = Mutex::new(None);
/// What asks the sites in the place of the page: an address of the machine it comes from, which knows the person by
/// their session. Nothing when there is none.
pub fn relay_by(address: Option<String>) {
    *RELAY.lock().unwrap_or_else(PoisonError::into_inner) = address
}
pub(crate) fn relay() -> Option<String> {
    RELAY.lock().unwrap_or_else(PoisonError::into_inner).clone()
}

#[derive(Default)]
struct Slot {
    head: Option<(u16, Vec<(String, String)>)>,
    came: Vec<u8>,
    over: Option<Result<(), ()>>,
}

/// What an answer holds, as it comes. Dropped, the rest does not come.
pub struct Flow {
    slot: Rc<RefCell<Slot>>,
    control: Option<AbortController>,
    stopped: Arc<AtomicBool>,
    silence: Duration,
    now: Vec<u8>,
    at: usize,
}
impl Flow {
    /// Until there is what `found` looks for, or the end.
    fn until<T>(&self, most: Duration, mut found: impl FnMut(&mut Slot) -> Option<T>) -> Result<T, Why> {
        let from = Instant::now();
        loop {
            if self.stopped.load(Ordering::SeqCst) {
                return Err(Why::Stopped);
            }
            if let Some(t) = found(&mut self.slot.borrow_mut()) {
                return Ok(t);
            }
            if self.slot.borrow().over == Some(Err(())) {
                return Err(Why::Away);
            }
            let left = most.saturating_sub(from.elapsed());
            if left.is_zero() {
                return Err(Why::Late);
            }
            nap(&[Rc::as_ptr(&self.slot) as usize, kalka_here::key(&*self.stopped)], Some(left))
        }
    }
}
impl Read for Flow {
    fn read(&mut self, to: &mut [u8]) -> io::Result<usize> {
        if self.at == self.now.len() {
            let more = self.until(self.silence, |s| (!s.came.is_empty() || s.over == Some(Ok(()))).then(|| std::mem::take(&mut s.came)));
            self.now = more.map_err(|w| match w {
                Why::Late => io::Error::from(io::ErrorKind::TimedOut),
                Why::Stopped => io::Error::from(io::ErrorKind::Interrupted),
                Why::Away => io::Error::from(io::ErrorKind::ConnectionReset),
            })?;
            self.at = 0
        }
        let n = to.len().min(self.now.len() - self.at);
        to[..n].copy_from_slice(&self.now[self.at..self.at + n]);
        self.at += n;
        Ok(n)
    }
}
impl Drop for Flow {
    fn drop(&mut self) {
        if let Some(c) = self.control.take().filter(|_| self.slot.borrow().over.is_none()) {
            c.abort()
        }
    }
}

pub fn ask(w: &Wanted, stopped: Arc<AtomicBool>) -> Result<Got, Why> {
    if !may_wait() {
        return at_once(w, stopped).ok().filter(|g| g.status != 0).ok_or(Why::Away);
    }
    let control = AbortController::new().map_err(|_| Why::Away)?;
    let init = init(w, &control).map_err(|_| Why::Away)?;
    let slot = Rc::new(RefCell::new(Slot::default()));
    let (to, address) = (slot.clone(), w.address.to_string());
    let bell = Rc::as_ptr(&slot) as usize;
    let body = Flow { slot, control: Some(control), stopped, silence: w.silence, now: vec![], at: 0 };
    spawn_local(async move {
        let over = fetched(&address, &init, &to, bell).await.map_err(|_| ());
        to.borrow_mut().over = Some(over);
        wake(bell)
    });
    let (status, headers) = body.until(w.silence + Duration::from_secs(w.body.len() as u64 / 50_000), |s| s.head.take())?;
    Ok(Got { status, headers, body })
}
fn init(w: &Wanted, control: &AbortController) -> Result<RequestInit, JsValue> {
    let headers = Headers::new()?;
    for (name, value) in w.headers {
        headers.append(name, value)?
    }
    let init = RequestInit::new();
    init.set_method(w.method);
    // What is asked says who asks, or nobody does. Only what is of the account and not of a workspace goes by the
    // session of the page.
    let account = is_home(w.address) && w.address.contains("/api/cloud/");
    if account {
        // No form of another site can send it: the Cloud takes the session of the page only with this.
        headers.set("x-kalka-app", "1")?
    }
    init.set_headers(&headers);
    init.set_credentials(if account { RequestCredentials::SameOrigin } else { RequestCredentials::Omit });
    init.set_redirect(if w.stays { RequestRedirect::Error } else { RequestRedirect::Follow });
    init.set_signal(Some(&control.signal()));
    if !w.body.is_empty() {
        init.set_body(&Uint8Array::from(w.body))
    }
    Ok(init)
}
async fn fetched(address: &str, init: &RequestInit, to: &RefCell<Slot>, bell: usize) -> Result<(), JsValue> {
    let window = web_sys::window().ok_or(JsValue::NULL)?;
    let r: Response = JsFuture::from(window.fetch_with_str_and_init(address, init)).await?.dyn_into()?;
    let headers = r.headers().entries().into_iter().flatten().map(|e| {
        let e = Array::from(&e);
        (e.get(0).as_string().unwrap_or_default(), e.get(1).as_string().unwrap_or_default())
    });
    let headers = headers.collect();
    to.borrow_mut().head = Some((r.status(), headers));
    wake(bell);
    let Some(body) = r.body() else { return Ok(()) };
    let body: ReadableStreamDefaultReader = body.get_reader().dyn_into()?;
    loop {
        let piece = JsFuture::from(body.read()).await?;
        if Reflect::get(&piece, &"done".into())?.is_truthy() {
            return Ok(());
        }
        let bytes: Uint8Array = Reflect::get(&piece, &"value".into())?.dyn_into()?;
        let mut to = to.borrow_mut();
        let had = to.came.len();
        to.came.resize(had + bytes.length() as usize, 0);
        bytes.copy_to(&mut to.came[had..]);
        drop(to);
        wake(bell)
    }
}
/// The page stands still until the answer is there.
fn at_once(w: &Wanted, stopped: Arc<AtomicBool>) -> Result<Got, JsValue> {
    let r = XmlHttpRequest::new()?;
    r.open_with_async(w.method, w.address, false)?;
    for (name, value) in w.headers {
        r.set_request_header(name, value)?
    }
    // One that waits only gives text: each byte comes as a character.
    r.override_mime_type("text/plain; charset=x-user-defined")?;
    if w.body.is_empty() { r.send()? } else { r.send_with_opt_js_u8_array(Some(&Uint8Array::from(w.body)))? }
    let text = r.response_text()?.unwrap_or_default();
    let headers = r.get_all_response_headers()?;
    let headers = headers.lines().filter_map(|l| l.split_once(':')).map(|(n, v)| (n.trim().into(), v.trim().into())).collect();
    let now = text.chars().map(|c| c as u32 as u8).collect();
    let slot = Slot { over: Some(Ok(())), ..Slot::default() };
    Ok(Got { status: r.status()?, headers, body: Flow { slot: Rc::new(RefCell::new(slot)), control: None, stopped, silence: Duration::ZERO, now, at: 0 } })
}
