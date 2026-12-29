// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The only crate that opens a connection. Everything here waits: call it from a thread of your own,
//! never from the window's.
//!
//! One [`Net`] for one piece of work, such as an agent's turn or a download. It keeps its connections
//! from one request to the next, and [`Net::stop`], from any thread, ends all it is doing.
//!
//! ```no_run
//! use kalka_net::{Ask, Net};
//! use std::io::{BufRead, BufReader};
//!
//! let net = Net::new();
//! let ask = Ask::post("https://api.example.com/v1/chat")
//!     .secret("authorization", "Bearer …")
//!     .json(&serde_json::json!({ "stream": true }));
//! let answer = net.send(ask)?.good()?;
//! for line in BufReader::new(answer).lines() {
//!     println!("{}", line?);
//! }
//! # Ok::<(), Box<dyn std::error::Error>>(())
//! ```
mod address;
pub use address::{is_here, is_named_here};
mod answer;
#[cfg(not(target_arch = "wasm32"))]
mod back;
#[cfg(target_arch = "wasm32")]
#[path = "back_web.rs"]
mod back;
mod books;
mod documents;
mod error;
#[cfg(not(target_arch = "wasm32"))]
mod line;
#[cfg(target_arch = "wasm32")]
#[path = "line_web.rs"]
mod line;
#[cfg(target_arch = "wasm32")]
mod page;
mod relay;
mod live;
mod s3;
mod server;
mod share;
mod signin;
mod store;
mod team;

pub use answer::Answer;
pub use documents::{Binned, Document};
pub use error::Error;
#[cfg(target_arch = "wasm32")]
pub use page::relay_by;
pub use line::{Heard, Line};
pub use live::Ticket;
pub use relay::{Device, Guest, Phone, Relay, Reply, Stand, Wanted, problem};
pub use s3::{Bucket, encoded};
pub use share::{PROTOTYPE_MOST, Public, Remark};
pub use server::{Company, Found, Member, Refused, Server, server_address};
pub use signin::{End, Pass, Refusal, decoded, sign_in, sign_in_by_code};
pub use store::{Names, Over, Stored};
pub use team::{Invite, Link, Person, Team};

use std::net::IpAddr;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;
use ureq::Agent;
use ureq::config::Config;
use ureq::http::{Method, Uri};
#[cfg(not(target_arch = "wasm32"))]
use ureq::http::{HeaderName, HeaderValue, Request};
#[cfg(not(target_arch = "wasm32"))]
use ureq::tls::{RootCerts, TlsConfig};
use ureq::unversioned::resolver::{DefaultResolver, ResolvedSocketAddrs, Resolver};
use ureq::unversioned::transport::{DefaultConnector, NextTimeout};

/// To find the machine and agree with it.
const CONNECT: Duration = Duration::from_secs(15);
/// Without a word from the other side. Models think for long before the first one.
const SILENCE: Duration = Duration::from_secs(120);
#[cfg(not(target_arch = "wasm32"))]
const REDIRECTS: u32 = 5;

/// What is asked. It has no `Debug`, so that no key ends in a log.
pub struct Ask {
    method: Method,
    address: String,
    headers: Vec<(String, String)>,
    secret: bool,
    stays: bool,
    silence: Duration,
    body: Vec<u8>,
}

impl Ask {
    pub fn new(method: Method, address: impl Into<String>) -> Ask {
        Ask { method, address: address.into(), headers: Vec::new(), secret: false, stays: false, silence: SILENCE, body: Vec::new() }
    }
    pub fn get(address: impl Into<String>) -> Ask {
        Ask::new(Method::GET, address)
    }
    pub fn post(address: impl Into<String>) -> Ask {
        Ask::new(Method::POST, address)
    }
    pub fn header(mut self, name: &str, value: impl Into<String>) -> Ask {
        self.headers.push((name.into(), value.into()));
        self
    }
    /// A header that holds a key. The request then goes nowhere but to its address: a redirection is an
    /// error, and so is `http://` out of this computer and its network.
    pub fn secret(mut self, name: &str, value: impl Into<String>) -> Ask {
        self.secret = true;
        self.header(name, value)
    }
    /// It comes back with a redirection as with any answer: `location` says where to.
    pub fn stays(mut self) -> Ask {
        self.stays = true;
        self
    }
    /// The body holds a key: the request is held to what [`Ask::secret`] says.
    pub(crate) fn sealed(mut self) -> Ask {
        self.secret = true;
        self
    }
    pub fn body(mut self, kind: &str, bytes: Vec<u8>) -> Ask {
        self.body = bytes;
        self.header("content-type", kind)
    }
    pub fn json(self, v: &serde_json::Value) -> Ask {
        self.body("application/json", v.to_string().into_bytes())
    }
    /// How long the other side may say nothing, when two minutes is not right.
    pub fn silence(mut self, most: Duration) -> Ask {
        self.silence = most;
        self
    }
}

pub use ureq::http::Method as Verb;

/// The connections of one piece of work.
#[derive(Clone)]
pub struct Net {
    agent: Agent,
    stopped: Arc<AtomicBool>,
}

impl Default for Net {
    fn default() -> Net {
        Net::new()
    }
}

impl Net {
    pub fn new() -> Net {
        Net::made(config().into())
    }
    /// For addresses that a stranger wrote, as those of a web page: it connects only where `may` says
    /// yes, asked with what each name resolves to, after a redirect too.
    pub fn only(may: fn(IpAddr) -> bool) -> Net {
        Net::made(Agent::with_parts(config(), DefaultConnector::default(), Chosen(may, DefaultResolver::default())))
    }
    fn made(agent: Agent) -> Net {
        Net { agent, stopped: Default::default() }
    }
    /// Ends what is being asked and read, on whatever thread, with [`Error::Stopped`]. It is for good.
    pub fn stop(&self) {
        self.stopped.store(true, Ordering::SeqCst);
        #[cfg(target_arch = "wasm32")]
        kalka_here::wake(kalka_here::key(&*self.stopped));
        self.agent.clone().shutdown()
    }
    /// For work that is done here and not asked elsewhere: true once it was stopped.
    pub fn stopped(&self) -> Arc<AtomicBool> {
        self.stopped.clone()
    }
    pub fn is_stopped(&self) -> bool {
        self.stopped.load(Ordering::SeqCst)
    }

    /// Asks, and comes back with the head of the answer, whatever its status; the rest is read from it.
    #[cfg(target_arch = "wasm32")]
    pub fn send(&self, ask: Ask) -> Result<Answer, Error> {
        if self.is_stopped() {
            return Err(Error::Stopped);
        }
        let host = address::host_of(&ask.address, ask.secret)?;
        if let Some(to) = page::relay().filter(|_| !page::is_home(&ask.address)) {
            return self.relayed(ask, &to, host);
        }
        // A key goes only to the machine the page comes from; from the others, a page reads what is for everyone.
        if (ask.secret || ask.method != Method::GET) && !page::is_home(&ask.address) {
            return Err(Error::Away(host));
        }
        let wanted = page::Wanted { method: ask.method.as_str(), address: &ask.address, headers: &ask.headers, body: &ask.body, stays: ask.secret || ask.stays, silence: ask.silence };
        match page::ask(&wanted, self.stopped.clone()) {
            Ok(got) => Ok(Answer::of_page(got, ask.address, host, self.clone())),
            Err(page::Why::Away) => Err(Error::Away(host)),
            Err(page::Why::Late) => Err(Error::Late(host)),
            Err(page::Why::Stopped) => Err(Error::Stopped),
        }
    }
    /// By the machine the page comes from, which asks in its place: a page may not ask a site itself.
    #[cfg(target_arch = "wasm32")]
    fn relayed(&self, ask: Ask, to: &str, host: String) -> Result<Answer, Error> {
        let stays = ask.secret || ask.stays;
        let mut headers = ask.headers;
        if !headers.iter().any(|h| h.0.eq_ignore_ascii_case("user-agent")) {
            headers.push(("user-agent".into(), concat!("Kalka/", env!("CARGO_PKG_VERSION")).into()))
        }
        let head = serde_json::json!({ "method": ask.method.as_str(), "to": ask.address, "headers": headers, "stays": stays });
        let mut body = head.to_string().into_bytes();
        body.push(b'\n');
        body.extend(ask.body);
        let kind = [("content-type".to_string(), "application/octet-stream".to_string())];
        let wanted = page::Wanted { method: "POST", address: to, headers: &kind, body: &body, stays: true, silence: ask.silence };
        let got = page::ask(&wanted, self.stopped.clone()).map_err(|w| match w {
            page::Why::Away => Error::Away(host.clone()),
            page::Why::Late => Error::Late(host.clone()),
            page::Why::Stopped => Error::Stopped,
        })?;
        let said = |name: &str| got.headers.iter().find(|h| h.0 == name).map(|h| decoded(&h.1.replace('+', "%2B")));
        let Some(status) = said("x-kalka-status").and_then(|s| s.parse().ok()) else {
            // It did not go there: too many at once, or no way to it.
            return Err(if got.status == 429 { Error::Status(429, String::new()) } else { Error::Away(host) });
        };
        let headers: Vec<(String, String)> = said("x-kalka-head").and_then(|h| serde_json::from_str(&h).ok()).unwrap_or_default();
        let from = said("x-kalka-from").unwrap_or(ask.address);
        if !ask.stays && (300..400).contains(&status) && headers.iter().any(|h| h.0 == "location") {
            return Err(Error::Moved(host));
        }
        Ok(Answer::of_page(page::Got { status, headers, body: got.body }, from, host, self.clone()))
    }
    /// Asks, and comes back with the head of the answer, whatever its status; the rest is read from it.
    #[cfg(not(target_arch = "wasm32"))]
    pub fn send(&self, ask: Ask) -> Result<Answer, Error> {
        if self.is_stopped() {
            return Err(Error::Stopped);
        }
        let host = address::host_of(&ask.address, ask.secret)?;
        let mut r = Request::builder().method(ask.method).uri(&ask.address);
        for (name, value) in &ask.headers {
            let name = HeaderName::from_bytes(name.as_bytes()).map_err(|_| Error::Header)?;
            let mut value = HeaderValue::from_str(value).map_err(|_| Error::Header)?;
            value.set_sensitive(ask.secret);
            r = r.header(name, value)
        }
        let r = r.body(ask.body).map_err(|_| Error::Address)?;
        let r = self
            .agent
            .configure_request(r)
            .max_redirects(if ask.secret || ask.stays { 0 } else { REDIRECTS })
            .timeout_per_read(Some(ask.silence))
            .timeout_per_write(Some(ask.silence))
            .allow_non_standard_methods(true)
            .build();
        let answer = self.agent.run(r).map_err(|e| if self.is_stopped() { Error::Stopped } else { Error::of(e, &host) })?;
        if !ask.stays && answer.status().is_redirection() && answer.headers().contains_key("location") {
            return Err(Error::Moved(host));
        }
        Ok(Answer::new(answer, host, self.clone()))
    }
}

fn config() -> Config {
    // The certificates the computer trusts, those of a company included.
    #[cfg(not(target_arch = "wasm32"))]
    let tls = TlsConfig::builder().root_certs(RootCerts::PlatformVerifier).unversioned_rustls_crypto_provider(Arc::new(rustls::crypto::aws_lc_rs::default_provider())).build();
    let c = Agent::config_builder();
    #[cfg(not(target_arch = "wasm32"))]
    let c = c.tls_config(tls);
    c
        .user_agent(concat!("Kalka/", env!("CARGO_PKG_VERSION")))
        .http_status_as_error(false)
        .max_redirects_will_error(false)
        .timeout_resolve(Some(CONNECT))
        .timeout_connect(Some(CONNECT))
        .build()
}

/// Finds machines as usual, and keeps the places it may go to.
#[derive(Debug)]
struct Chosen(fn(IpAddr) -> bool, DefaultResolver);

impl Resolver for Chosen {
    fn resolve(&self, uri: &Uri, config: &Config, timeout: NextTimeout) -> Result<ResolvedSocketAddrs, ureq::Error> {
        let all = self.1.resolve(uri, config, timeout)?;
        // A company's way out is on its own network: the person set it, and it finds the machines itself.
        if config.proxy().is_some_and(|p| uri.host() == Some(p.host()) && uri.port_u16() == Some(p.port())) {
            return Ok(all);
        }
        let mut out = self.empty();
        for a in all.iter().filter(|a| self.0(a.ip())) {
            out.push(*a)
        }
        if out.is_empty() { Err(ureq::Error::HostNotFound) } else { Ok(out) }
    }
}
