// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Waiting for something another thread does. On a computer, a [`Condvar`]. In a browser, the work that waits is put
//! aside with its stack and the page goes on: frames are drawn, other work is done. `browser/app/page/tasks.js` does it,
//! where the browser can, and only for what [`crate::thread`] runs: whoever draws a frame or answers a click never waits.
#[cfg(target_arch = "wasm32")]
use std::sync::mpsc::TryRecvError;
use std::sync::mpsc::{Receiver, RecvTimeoutError};
use std::sync::{Condvar, Mutex, MutexGuard};
use std::time::Duration;

/// Waits until [`ring`], `most` at most. It may come back sooner: look again at what is waited for.
pub fn wait<'a, T>(bell: &Condvar, m: &'a Mutex<T>, held: MutexGuard<'a, T>, most: Duration) -> MutexGuard<'a, T> {
    #[cfg(not(target_arch = "wasm32"))]
    {
        let _ = m;
        bell.wait_timeout(held, most).unwrap_or_else(|p| p.into_inner()).0
    }
    #[cfg(target_arch = "wasm32")]
    {
        drop(held);
        nap(&[key(bell)], Some(most));
        m.lock().unwrap_or_else(|p| p.into_inner())
    }
}
pub fn ring(bell: &Condvar) {
    #[cfg(not(target_arch = "wasm32"))]
    bell.notify_all();
    #[cfg(target_arch = "wasm32")]
    wake(key(bell))
}
/// The next thing said on a line, `most` at most.
pub fn hear<T>(line: &Receiver<T>, most: Duration) -> Result<T, RecvTimeoutError> {
    #[cfg(not(target_arch = "wasm32"))]
    return line.recv_timeout(most);
    #[cfg(target_arch = "wasm32")]
    {
        // Who says something does not ring.
        const LOOKS: Duration = Duration::from_millis(12);
        let from = crate::Instant::now();
        loop {
            match line.try_recv() {
                Ok(t) => return Ok(t),
                Err(TryRecvError::Disconnected) => return Err(RecvTimeoutError::Disconnected),
                Err(TryRecvError::Empty) => {}
            }
            let left = most.saturating_sub(from.elapsed());
            if left.is_zero() || !MAY.get() {
                return Err(RecvTimeoutError::Timeout);
            }
            nap(&[], Some(left.min(LOOKS)))
        }
    }
}
/// The next thing said on a line, whenever it comes; `None` once nobody can say more. Who speaks calls [`said`] with the
/// same bell, and once more as it leaves.
pub fn next<T, B>(line: &Receiver<T>, bell: &B) -> Option<T> {
    #[cfg(not(target_arch = "wasm32"))]
    {
        let _ = bell;
        line.recv().ok()
    }
    #[cfg(target_arch = "wasm32")]
    loop {
        match line.try_recv() {
            Ok(t) => return Some(t),
            Err(TryRecvError::Empty) if MAY.get() => nap(&[key(bell)], None),
            Err(_) => return None,
        }
    }
}
pub fn said<B>(bell: &B) {
    #[cfg(not(target_arch = "wasm32"))]
    let _ = bell;
    #[cfg(target_arch = "wasm32")]
    wake(key(bell))
}
/// Work of its own can wait here: older browsers cannot put it aside.
pub fn can_wait() -> bool {
    #[cfg(not(target_arch = "wasm32"))]
    return true;
    #[cfg(target_arch = "wasm32")]
    return page::can();
}
/// Who calls may wait: in a browser, only a piece of work of its own.
pub fn may_wait() -> bool {
    #[cfg(not(target_arch = "wasm32"))]
    return true;
    #[cfg(target_arch = "wasm32")]
    MAY.get()
}

#[cfg(target_arch = "wasm32")]
pub use page::*;
#[cfg(target_arch = "wasm32")]
mod page {
    use super::*;
    use std::cell::{Cell, RefCell};

    // They are not of `wasm_bindgen`: its own functions of JavaScript would stand between the work and the page, and
    // work cannot be put aside over them.
    #[link(wasm_import_module = "./tasks.js")]
    unsafe extern "C" {
        safe fn kalka_can() -> u32;
        safe fn kalka_ask();
        safe fn kalka_ring(id: u32);
        safe fn kalka_nap(id: u32, ms: f64);
        safe fn kalka_back(id: u32);
    }

    thread_local! {
        pub(super) static MAY: Cell<bool> = const { Cell::new(false) };
        static LAST: Cell<u32> = const { Cell::new(0) };
        /// Who waits, and for what.
        static BELLS: RefCell<Vec<(usize, u32)>> = const { RefCell::new(Vec::new()) };
    }

    /// A thing others can ring for, by where it is.
    pub fn key<T>(of: &T) -> usize {
        std::ptr::from_ref(of) as usize
    }
    /// Puts this work aside until one of these is rung, or for so long. Comes back at once where nobody can wait.
    pub fn nap(keys: &[usize], most: Option<Duration>) {
        if !MAY.get() {
            return;
        }
        let id = LAST.get().wrapping_add(1);
        LAST.set(id);
        BELLS.with_borrow_mut(|b| b.extend(keys.iter().map(|k| (*k, id))));
        // The others go on.
        crate::thread::ask();
        MAY.set(false);
        aside(id, most.map_or(-1.0, |m| m.as_secs_f64() * 1000.0));
        MAY.set(true);
        BELLS.with_borrow_mut(|b| b.retain(|b| b.1 != id))
    }
    pub fn wake(key: usize) {
        let all: Vec<u32> = BELLS.with_borrow(|b| b.iter().filter(|b| b.0 == key).map(|b| b.1).collect());
        all.into_iter().for_each(|id| kalka_ring(id))
    }
    /// Nothing of its own is on the stack in memory, which is not there between the two.
    #[inline(never)]
    extern "C" fn aside(id: u32, ms: f64) {
        kalka_nap(id, ms);
        kalka_back(id)
    }

    pub(super) fn can() -> bool {
        kalka_can() != 0
    }
    pub(crate) fn later() {
        kalka_ask()
    }
    /// The page gives a moment.
    #[unsafe(no_mangle)]
    pub extern "C" fn kalka_turn(may: u32) {
        MAY.set(may != 0);
        crate::thread::turn();
        MAY.set(false)
    }
}
