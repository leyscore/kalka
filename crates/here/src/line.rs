// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Work that waits for more of it, over and over, written a piece at a time. On a computer it has a thread of its own,
//! which sleeps while there is nothing to do; in a browser each piece takes its turn between two frames.
use crate::thread::{Builder, JoinHandle};
use std::io;
use std::sync::mpsc::{Receiver, RecvError};

/// What came of a turn.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Turn {
    Did,
    /// There was nothing to do: only in a browser, where nobody can wait.
    Idle,
    /// There will not be anything more to do.
    Over,
}
/// Nothing was there to take.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Nothing {
    /// Only in a browser.
    Yet,
    Ever,
}
impl From<Nothing> for Turn {
    fn from(n: Nothing) -> Turn {
        match n {
            Nothing::Yet => Turn::Idle,
            Nothing::Ever => Turn::Over,
        }
    }
}

/// The next thing to do. Waits for it, where one can.
pub fn next<J>(jobs: &Receiver<J>) -> Result<J, Nothing> {
    #[cfg(not(target_arch = "wasm32"))]
    return jobs.recv().map_err(|_| Nothing::Ever);
    #[cfg(target_arch = "wasm32")]
    jobs.try_recv().map_err(|e| match e {
        std::sync::mpsc::TryRecvError::Empty => Nothing::Yet,
        std::sync::mpsc::TryRecvError::Disconnected => Nothing::Ever,
    })
}

/// Does what `make` gives, again and again until it is over. Both stay on the thread they are made on.
pub fn turns<F: FnMut() -> Turn + 'static>(b: Builder, make: impl FnOnce() -> F + Send + 'static) -> io::Result<JoinHandle<()>> {
    #[cfg(not(target_arch = "wasm32"))]
    return b.spawn(move || {
        let mut f = make();
        while f() != Turn::Over {}
    });
    #[cfg(target_arch = "wasm32")]
    {
        let _ = b;
        Ok(crate::thread::turns(make))
    }
}

/// Does each job as it comes, until nobody can give any more or `make`'s own says no. It may take those behind the first
/// one with it.
pub fn each<J: Send + 'static, F: FnMut(J, &Receiver<J>) -> bool + 'static>(b: Builder, jobs: Receiver<J>, make: impl FnOnce() -> F + Send + 'static) -> io::Result<JoinHandle<()>> {
    turns(b, move || {
        let mut f = make();
        move || match next(&jobs) {
            Ok(j) => if f(j, &jobs) { Turn::Did } else { Turn::Over },
            Err(n) => n.into(),
        }
    })
}

/// Waits for an answer. In a browser, the work that is waiting is done until it comes.
pub fn answer<T>(told: &Receiver<T>) -> Result<T, RecvError> {
    #[cfg(not(target_arch = "wasm32"))]
    return told.recv();
    #[cfg(target_arch = "wasm32")]
    loop {
        match told.try_recv() {
            Ok(v) => return Ok(v),
            Err(std::sync::mpsc::TryRecvError::Empty) if crate::thread::round() => {}
            Err(_) => return Err(RecvError),
        }
    }
}
