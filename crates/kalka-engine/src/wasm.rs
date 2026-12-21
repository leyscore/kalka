//! The WebAssembly interface: plain exports over linear memory, so no generated glue is needed.
//!
//! JavaScript copies its input into a buffer from `engine_alloc`, calls an operation, then reads
//! the result through `engine_result_ptr` and `engine_result_len` and frees it with
//! `engine_result_free`. An operation returns 0 on success; on failure the result holds the
//! error message in UTF-8.

use std::cell::RefCell;

thread_local! {
    static RESULT: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
}

fn finish(result: Result<Vec<u8>, String>) -> u32 {
    let (status, bytes) = match result {
        Ok(bytes) => (0, bytes),
        Err(message) => (1, message.into_bytes()),
    };
    RESULT.with(|slot| *slot.borrow_mut() = bytes);
    status
}

/// # Safety
/// `ptr` and `len` must describe a buffer that `engine_alloc` returned and JavaScript filled.
unsafe fn input<'a>(ptr: *const u8, len: usize) -> &'a [u8] {
    if len == 0 {
        &[]
    } else {
        std::slice::from_raw_parts(ptr, len)
    }
}

#[no_mangle]
pub extern "C" fn engine_alloc(len: usize) -> *mut u8 {
    let mut buffer = Vec::<u8>::with_capacity(len.max(1));
    let ptr = buffer.as_mut_ptr();
    std::mem::forget(buffer);
    ptr
}

/// # Safety
/// `ptr` and `len` must come from one `engine_alloc` call, freed once.
#[no_mangle]
pub unsafe extern "C" fn engine_free(ptr: *mut u8, len: usize) {
    drop(Vec::from_raw_parts(ptr, 0, len.max(1)));
}

#[no_mangle]
pub extern "C" fn engine_result_ptr() -> *const u8 {
    RESULT.with(|slot| slot.borrow().as_ptr())
}

#[no_mangle]
pub extern "C" fn engine_result_len() -> usize {
    RESULT.with(|slot| slot.borrow().len())
}

#[no_mangle]
pub extern "C" fn engine_result_free() {
    RESULT.with(|slot| *slot.borrow_mut() = Vec::new());
}

/// # Safety
/// See `input`.
#[no_mangle]
pub unsafe extern "C" fn engine_inflate_raw(ptr: *const u8, len: usize) -> u32 {
    finish(crate::compression::inflate_raw(input(ptr, len)))
}

/// # Safety
/// See `input`.
#[no_mangle]
pub unsafe extern "C" fn engine_deflate_raw(ptr: *const u8, len: usize, level: u32) -> u32 {
    finish(Ok(crate::compression::deflate_raw(
        input(ptr, len),
        level as u8,
    )))
}

/// # Safety
/// See `input`.
#[no_mangle]
pub unsafe extern "C" fn engine_sha1(ptr: *const u8, len: usize) -> u32 {
    finish(Ok(crate::hash::sha1(input(ptr, len)).to_vec()))
}

/// # Safety
/// See `input`. The request and answer are laid out as `kiwi::compact_packed` describes.
#[no_mangle]
pub unsafe extern "C" fn engine_kiwi_compact(ptr: *const u8, len: usize) -> u32 {
    finish(crate::kiwi::compact_packed(input(ptr, len)))
}

/// # Safety
/// See `input`. The request and answer are laid out as `fig::convert_packed` describes.
#[no_mangle]
pub unsafe extern "C" fn engine_fig_convert(ptr: *const u8, len: usize) -> u32 {
    finish(crate::fig::convert_packed(input(ptr, len)))
}

/// # Safety
/// See `input`. The request and answer are laid out as `page::parse_packed` describes.
#[no_mangle]
pub unsafe extern "C" fn engine_page_parse(ptr: *const u8, len: usize) -> u32 {
    finish(crate::page::parse_packed(input(ptr, len)))
}
