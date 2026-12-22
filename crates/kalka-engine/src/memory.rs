//! The WebAssembly allocator, made to take memory from the browser in large steps.
//!
//! Rust's own takes 64 KB each time it runs out. Each step costs the browser about 2 ms, since
//! it replaces the buffer JavaScript sees and weighs its size for the garbage collector, so a
//! document of 100,000 layers spent more time growing the memory than filling it.

use std::alloc::{GlobalAlloc, Layout, System};
use std::arch::wasm32::memory_size;
use std::sync::atomic::{AtomicUsize, Ordering};

const PAGE: usize = 64 * 1024;
/// The least taken ahead. Pages nothing is written to cost address space, not memory.
const LEAST: usize = 1024 * 1024;
/// The part of the memory in use taken ahead, once that is more.
const PART: usize = 8;

struct GrowAhead {
    /// The memory's pages when the allocator last ran out.
    pages: AtomicUsize,
}

#[global_allocator]
static ALLOCATOR: GrowAhead = GrowAhead {
    pages: AtomicUsize::new(0),
};

impl GrowAhead {
    /// After an allocation that made the memory grow, makes it grow by a lot more: a block given
    /// back stays with the allocator, which cuts the next ones from it.
    #[inline]
    fn take_ahead(&self) {
        if memory_size(0) != self.pages.load(Ordering::Relaxed) {
            self.take();
        }
    }

    #[cold]
    fn take(&self) {
        let ahead = (memory_size(0) * PAGE / PART).max(LEAST);
        if let Ok(block) = Layout::from_size_align(ahead, 8) {
            // Without the room for it, the allocator goes on as it would have.
            unsafe {
                let start = System.alloc(block);
                if !start.is_null() {
                    System.dealloc(start, block);
                }
            }
        }
        self.pages.store(memory_size(0), Ordering::Relaxed);
    }
}

unsafe impl GlobalAlloc for GrowAhead {
    #[inline]
    unsafe fn alloc(&self, layout: Layout) -> *mut u8 {
        let start = System.alloc(layout);
        self.take_ahead();
        start
    }

    #[inline]
    unsafe fn alloc_zeroed(&self, layout: Layout) -> *mut u8 {
        let start = System.alloc_zeroed(layout);
        self.take_ahead();
        start
    }

    #[inline]
    unsafe fn dealloc(&self, start: *mut u8, layout: Layout) {
        System.dealloc(start, layout);
    }

    #[inline]
    unsafe fn realloc(&self, start: *mut u8, layout: Layout, size: usize) -> *mut u8 {
        let moved = System.realloc(start, layout, size);
        self.take_ahead();
        moved
    }
}
