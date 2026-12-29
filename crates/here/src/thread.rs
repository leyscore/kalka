// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Threads, where there are none. What is given to [`spawn`] waits its turn and is then done whole, on the page's own
//! thread: it must end by itself. It may wait for an answer or for other work with [`crate::wait`], [`sleep`] and
//! [`JoinHandle::join`]. What does a small thing each time something comes goes through [`crate::line`].
use crate::Instant;
use crate::line::Turn;
use std::cell::{Cell, RefCell};
use std::collections::VecDeque;
use std::io;
use std::num::NonZeroUsize;
use std::sync::{Arc, Mutex, PoisonError};
use std::time::Duration;

pub type Result<T> = std::result::Result<T, Box<dyn std::any::Any + Send + 'static>>;

type Work = Box<dyn FnOnce()>;
type Again = Box<dyn FnMut() -> Turn>;

/// Work goes on for that long before the page has its turn.
const SLICE: Duration = Duration::from_millis(8);

thread_local! {
    static LINE: RefCell<VecDeque<(u64, Work)>> = const { RefCell::new(VecDeque::new()) };
    /// Those that wait for more. One that has its turn is not there meanwhile.
    static LOOPS: RefCell<Vec<(u64, Again)>> = const { RefCell::new(Vec::new()) };
    static LAST: Cell<u64> = const { Cell::new(0) };
    static ASKED: Cell<bool> = const { Cell::new(false) };
}

/// Asks the page for a moment, once. To call when there may be something new to do.
pub fn ask() {
    if !ASKED.replace(true) {
        crate::wait::later()
    }
}
/// Some work, then the page goes on: a frame may come in between.
pub(crate) fn turn() {
    ASKED.set(false);
    let from = Instant::now();
    while round() {
        if from.elapsed() >= SLICE {
            return ask();
        }
    }
}
/// Gives a turn to one piece of work: whether there was any.
pub(crate) fn round() -> bool {
    if let Some((_, work)) = LINE.with_borrow_mut(VecDeque::pop_front) {
        work();
        return true;
    }
    // The first that has something to do goes behind the others.
    for _ in 0..LOOPS.with_borrow(Vec::len) {
        if LOOPS.with_borrow(Vec::is_empty) {
            break;
        }
        let (id, mut again) = LOOPS.with_borrow_mut(|l| l.remove(0));
        let done = again();
        if done != Turn::Over {
            LOOPS.with_borrow_mut(|l| l.push((id, again)))
        }
        if done == Turn::Did {
            return true;
        }
    }
    false
}
pub(crate) fn turns<F: FnMut() -> Turn + 'static>(make: impl FnOnce() -> F) -> JoinHandle<()> {
    let id = LAST.get() + 1;
    LAST.set(id);
    let f = make();
    LOOPS.with_borrow_mut(|l| l.push((id, Box::new(f))));
    ask();
    JoinHandle { id, out: Arc::default(), whole: false }
}

pub struct JoinHandle<T> {
    id: u64,
    out: Arc<Mutex<Option<T>>>,
    /// It gives something at its end.
    whole: bool,
}
impl<T> JoinHandle<T> {
    /// Its answer: what is not begun is done now.
    pub fn join(self) -> Result<T> {
        let work = LINE.with_borrow_mut(|l| {
            l.iter()
                .position(|w| w.0 == self.id)
                .and_then(|i| l.remove(i))
        });
        if let Some((_, work)) = work {
            work()
        }
        // One that waits for more does what it was given.
        while let Some((id, mut again)) = LOOPS.with_borrow_mut(|l| l.iter().position(|l| l.0 == self.id).map(|i| l.remove(i))) {
            if again() == Turn::Did {
                LOOPS.with_borrow_mut(|l| l.push((id, again)))
            }
        }
        // One that is begun waits for something itself.
        while self.whole && self.out.lock().is_ok_and(|o| o.is_none()) && crate::may_wait() {
            crate::nap(&[crate::key(&*self.out)], None)
        }
        let out = self
            .out
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .take();
        out.ok_or_else(|| Box::new("it waits for itself") as _)
    }
    pub fn is_finished(&self) -> bool {
        self.out.lock().is_ok_and(|o| o.is_some())
    }
}

pub fn spawn<T: 'static>(f: impl FnOnce() -> T + 'static) -> JoinHandle<T> {
    let id = LAST.get() + 1;
    LAST.set(id);
    let out = Arc::new(Mutex::new(None));
    let to = out.clone();
    let work = Box::new(move || {
        let v = f();
        *to.lock().unwrap_or_else(PoisonError::into_inner) = Some(v);
        crate::wake(crate::key(&*to))
    });
    LINE.with_borrow_mut(|l| l.push_back((id, work)));
    ask();
    JoinHandle { id, out, whole: true }
}

/// The names and the stacks of threads mean nothing here.
#[derive(Default)]
pub struct Builder;
impl Builder {
    pub fn new() -> Builder {
        Builder
    }
    pub fn name(self, _: String) -> Builder {
        self
    }
    pub fn stack_size(self, _: usize) -> Builder {
        self
    }
    pub fn spawn<T: 'static>(self, f: impl FnOnce() -> T + 'static) -> io::Result<JoinHandle<T>> {
        Ok(spawn(f))
    }
    pub fn spawn_scoped<'scope, T>(self, s: &'scope Scope<'scope, '_>, f: impl FnOnce() -> T) -> io::Result<ScopedJoinHandle<'scope, T>> {
        Ok(s.spawn(f))
    }
}

/// Answers at once to whoever cannot wait.
pub fn sleep(long: Duration) {
    crate::nap(&[], Some(long))
}

pub fn available_parallelism() -> io::Result<NonZeroUsize> {
    Ok(NonZeroUsize::MIN)
}

/// Work that ends before the scope does: each piece is done as it is given.
pub struct Scope<'scope, 'env: 'scope>(
    std::marker::PhantomData<(&'scope mut &'scope (), &'env mut &'env ())>,
);
pub struct ScopedJoinHandle<'scope, T>(T, std::marker::PhantomData<&'scope ()>);
impl<'scope> Scope<'scope, '_> {
    pub fn spawn<T>(&'scope self, f: impl FnOnce() -> T) -> ScopedJoinHandle<'scope, T> {
        ScopedJoinHandle(f(), std::marker::PhantomData)
    }
}
impl<T> ScopedJoinHandle<'_, T> {
    pub fn join(self) -> Result<T> {
        Ok(self.0)
    }
}
pub fn scope<'env, T>(f: impl for<'scope> FnOnce(&'scope Scope<'scope, 'env>) -> T) -> T {
    f(&Scope(std::marker::PhantomData))
}
