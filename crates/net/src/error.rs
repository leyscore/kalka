// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
use std::fmt;

/// Why there is no answer. The words can be shown and written in the diary: the machine's name, never
/// the rest of the address nor a header.
#[derive(Debug)]
pub enum Error {
    /// Not an address of the web.
    Address,
    /// A header that cannot be sent: a key pasted with a line break, most often.
    Header,
    /// A key would have crossed the internet in clear.
    Clear(String),
    /// [`crate::Net::stop`] was called.
    Stopped,
    /// The machine cannot be reached: no network, or no such name.
    Away(String),
    /// It said nothing for too long.
    Late(String),
    /// It is not known to be the one it says.
    Unsure(String, String),
    /// It sends elsewhere, more than is followed.
    Moved(String),
    /// The answer is not a good one: its status, and the start of what it says.
    Status(u16, String),
    /// More than was accepted.
    TooBig(String),
    Broken(String, String),
}

impl Error {
    pub(crate) fn of(e: ureq::Error, host: &str) -> Error {
        let host = host.to_string();
        match e {
            ureq::Error::HostNotFound | ureq::Error::ConnectionFailed => Error::Away(host),
            ureq::Error::Timeout(ureq::Timeout::Resolve | ureq::Timeout::Connect) => Error::Away(host),
            ureq::Error::Timeout(_) => Error::Late(host),
            ureq::Error::BodyExceedsLimit(_) => Error::TooBig(host),
            ureq::Error::RedirectFailed | ureq::Error::TooManyRedirects => Error::Moved(host),
            ureq::Error::BadUri(_) => Error::Address,
            #[cfg(not(target_arch = "wasm32"))]
            ureq::Error::Rustls(e) => Error::Unsure(host, e.to_string()),
            ureq::Error::Tls(e) => Error::Unsure(host, e.into()),
            ureq::Error::Io(e) => Error::of_io(e, &host),
            e => Error::Broken(host, e.to_string()),
        }
    }
    pub(crate) fn of_io(e: std::io::Error, host: &str) -> Error {
        use std::io::ErrorKind::*;
        // Errors of the layers above travel inside those of the system.
        if e.get_ref().is_some_and(|i| i.is::<ureq::Error>()) {
            if let Some(Ok(e)) = e.into_inner().map(|i| i.downcast::<ureq::Error>()) {
                return Error::of(*e, host);
            }
            return Error::Broken(host.into(), String::new());
        }
        #[cfg(not(target_arch = "wasm32"))]
        if let Some(t) = e.get_ref().and_then(|i| i.downcast_ref::<rustls::Error>()) {
            return Error::Unsure(host.into(), t.to_string());
        }
        match e.kind() {
            ConnectionRefused | HostUnreachable | NetworkUnreachable | NetworkDown | AddrNotAvailable => Error::Away(host.into()),
            TimedOut | WouldBlock => Error::Late(host.into()),
            _ => Error::Broken(host.into(), e.to_string()),
        }
    }
}

impl fmt::Display for Error {
    fn fmt(&self, f: &mut fmt::Formatter) -> fmt::Result {
        match self {
            Error::Address => write!(f, "This is not an address of the web."),
            Error::Header => write!(f, "The key or a header has a character that cannot be sent."),
            Error::Clear(h) => write!(f, "{h} has no secure address (https), so the key was not sent."),
            Error::Stopped => write!(f, "Stopped."),
            Error::Away(h) => write!(f, "{h} cannot be reached."),
            Error::Late(h) => write!(f, "{h} takes too long to answer."),
            Error::Unsure(h, why) => write!(f, "The connection to {h} is not secure: {why}"),
            Error::Moved(h) => write!(f, "{h} sends to another address."),
            Error::Status(s, words) if words.is_empty() => write!(f, "The service answered {s}."),
            Error::Status(s, words) => write!(f, "The service answered {s}: {words}"),
            Error::TooBig(h) => write!(f, "{h} sent more than expected."),
            Error::Broken(h, why) => write!(f, "The connection to {h} was cut: {why}"),
        }
    }
}
impl std::error::Error for Error {}
