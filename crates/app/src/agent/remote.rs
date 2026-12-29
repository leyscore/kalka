// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Agents that are not on this computer, by the Kalka server the person is signed in to, once they switched it on.
//! What is asked is sorted by its path: agents ask at `/mcp`; something else that comes by the same line gets a
//! path of its own in [`reply`], as the person's phones do at `/remote/`.
use crate::Kalka;
use crate::state::now;
use kalka_agent::Far;
use super::phone;
use kalka_net::{Ask, Device, Guest, Net, Refused, Relay, Reply, Stand, Wanted, problem};
use serde_json::Value;
use std::collections::VecDeque;
use std::sync::atomic::Ordering;
use std::sync::mpsc::Receiver;
use std::sync::{Arc, Mutex, PoisonError};

/// Calls that are kept to be shown.
const LAST: usize = 20;

/// A tool one of them used.
#[derive(Clone)]
pub(crate) struct Used {
    pub tool: String,
    pub by: String,
    pub at: i64,
    pub failed: bool,
}
type Last = Arc<Mutex<VecDeque<Used>>>;

#[derive(Default)]
pub(crate) struct State {
    /// For which server and person, and the line.
    line: Option<(String, Relay)>,
    /// The stand that was looked at last.
    stood: Option<Stand>,
    last: Last,
    /// The address to give to agents, and those that are let in.
    pub guests: Option<Result<(String, Vec<Guest>), Refused>>,
    asked: Option<Receiver<Result<(String, Vec<Guest>), Refused>>>,
    /// The server has no page for phones, once it said so.
    pub no_page: bool,
    page: Option<Receiver<bool>>,
}
impl State {
    /// Nothing while no line is wanted.
    pub fn stand(&self) -> Option<Stand> {
        self.line.as_ref().map(|l| l.1.stand())
    }
    /// The last one first.
    pub fn last(&self) -> Vec<Used> {
        self.last.lock().unwrap_or_else(PoisonError::into_inner).iter().cloned().collect()
    }
    pub fn is_asking(&self) -> bool {
        self.asked.is_some()
    }
    /// Takes the line again: another Kalka had it, or it was given up.
    pub fn again(&mut self) {
        self.line = None
    }
}

/// Opens the line, or lets it go, as the settings and the sign-in want.
pub(super) fn follow(k: &mut Kalka) {
    let p = &k.own.prefs;
    // Without AI there is nobody to reach.
    let place = k.server().filter(|_| k.has_ai() && (p.remote_agents || p.remote_phone));
    // For phones, the server is told which computer this is. An agent needs none of that.
    let me = p.remote_phone.then(|| Device { id: p.device.clone(), name: Some(kalka_sys::computer_name()).filter(|n| !n.is_empty()).unwrap_or_else(|| "Kalka".into()) });
    let whose = format!("{} {}", p.account.key_name(), p.remote_phone);
    k.agents.phone.gate.agents.store(p.remote_agents, Ordering::Relaxed);
    let s = &mut k.agents.remote;
    if s.line.as_ref().is_some_and(|l| place.is_none() || l.0 != whose) {
        (s.line, s.guests, s.asked, s.stood, s.page, s.no_page) = (None, None, None, None, None, false);
    }
    if let Some(place) = place
        && s.line.is_none()
        && let Some(server) = &k.agents.server
    {
        let (far, last) = (server.far(), s.last.clone());
        let (way, gate) = (phone::way(k), k.agents.phone.gate.clone());
        let line = Relay::open(me, move || place.open().ok(), move |w| reply(&far, &last, &way, &gate, w), {
            let wake = k.waker();
            move || wake()
        });
        k.agents.remote.line = Some((whose, line));
        // A square that leads a phone nowhere is worse than none.
        if let Some(at) = k.own.prefs.remote_phone.then(|| page(&k.own.prefs.account.url)).flatten() {
            k.agents.remote.page = Some(k.apart(move || Net::new().send(Ask::get(at)).is_ok_and(|a| a.status() == 404)))
        }
    }
    let s = &mut k.agents.remote;
    let stand = s.stand();
    if stand != s.stood {
        s.stood = stand;
        match stand {
            Some(Stand::Ended) => {
                let url = k.own.prefs.account.url.clone();
                return k.session_over(&url);
            }
            Some(Stand::Connected) => ask(k),
            _ => {}
        }
    }
    let s = &mut k.agents.remote;
    if let Some(none) = s.page.as_ref().and_then(|p| p.try_recv().ok()) {
        (s.no_page, s.page) = (none, None)
    }
    if let Some(r) = &s.asked {
        match r.try_recv() {
            Ok(g) => (s.guests, s.asked) = (Some(g), None),
            Err(std::sync::mpsc::TryRecvError::Disconnected) => (s.guests, s.asked) = (Some(Err(Refused::Failed)), None),
            Err(_) => {}
        }
    }
}
/// The page of the phone: at the root of the server, whatever the workspace.
pub(crate) fn page(url: &str) -> Option<String> {
    let (how, rest) = url.split_once("://")?;
    let host = rest.split('/').next().filter(|h| !h.is_empty())?;
    Some(format!("{how}://{host}/phone"))
}
/// Asks the server whom it lets in.
pub(crate) fn ask(k: &mut Kalka) {
    after(k, |_, _| Ok(()))
}
/// One of them is not let in any more.
pub(crate) fn send_away(k: &mut Kalka, guest: String) {
    after(k, move |s, net| s.send_away(net, &guest))
}
fn after(k: &mut Kalka, first: impl FnOnce(&kalka_net::Server, &Net) -> Result<(), Refused> + Send + 'static) {
    let Some(place) = k.server() else { return };
    let told = k.apart(move || {
        let (server, net) = (place.open().map_err(|_| Refused::Failed)?, Net::new());
        first(&server, &net)?;
        server.guests(&net)
    });
    k.agents.remote.asked = Some(told)
}

/// Answers what came by the line, on a thread of its own.
fn reply(far: &Far, last: &Last, way: &phone::Way, gate: &phone::Gate, w: Wanted) -> Reply {
    match w.path.split('?').next().unwrap_or_default() {
        p if p.starts_with("/remote/") => phone::reply(way, w),
        "/mcp" if w.phone.is_none() && gate.agents.load(Ordering::Relaxed) => {
            let (status, session, body) = far.answer(&w.guest, &w.name, &w.method, w.header("mcp-session-id"), &w.body);
            if let Some(tool) = tool(&w.body) {
                let failed = status != 200 || serde_json::from_str::<Value>(&body).is_ok_and(|v| !v["error"].is_null() || v["result"]["isError"] == true);
                let mut l = last.lock().unwrap_or_else(PoisonError::into_inner);
                l.push_front(Used { tool, by: w.name, at: now(), failed });
                l.truncate(LAST)
            }
            let session = session.map(|s| ("mcp-session-id".to_string(), s));
            Reply { status, headers: std::iter::once(("content-type".to_string(), "application/json".to_string())).chain(session).collect(), body, coded: false }
        }
        _ => problem(404, "Kalka has nothing there."),
    }
}
/// The tool a message calls, by its own name when it goes through `run_tool`.
fn tool(body: &str) -> Option<String> {
    let v: Value = serde_json::from_str(body).ok()?;
    let p = &v["params"];
    let name = p["name"].as_str().filter(|_| v["method"] == "tools/call")?;
    let within = p["arguments"]["name"].as_str().filter(|_| name == "run_tool");
    Some(within.unwrap_or(name).chars().filter(|c| !c.is_control()).take(60).collect())
}
