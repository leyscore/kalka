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

// The graph store: one key table, and the stores of the documents open in this context, by
// handle. Strings and values come in through the scratch buffer, so the many small calls a
// graph makes allocate nothing.

use crate::graph::{value, Keys, Store, NONE};

thread_local! {
    static SCRATCH: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
    static KEYS: RefCell<Keys> = RefCell::new(Keys::default());
    static STORES: RefCell<Vec<Option<Store>>> = const { RefCell::new(Vec::new()) };
}

/// A buffer of at least `len` bytes for the next call's input, valid until the next call here.
#[no_mangle]
pub extern "C" fn engine_scratch(len: usize) -> *mut u8 {
    SCRATCH.with(|scratch| {
        let mut scratch = scratch.borrow_mut();
        if scratch.len() < len {
            scratch.resize(len, 0);
        }
        scratch.as_mut_ptr()
    })
}

fn scratch<T>(len: usize, read: impl FnOnce(&[u8]) -> T) -> T {
    SCRATCH.with(|scratch| read(&scratch.borrow()[..len]))
}

fn scratch_text<T>(len: usize, read: impl FnOnce(&str) -> Result<T, String>) -> Result<T, String> {
    scratch(len, |bytes| {
        let text = std::str::from_utf8(bytes).map_err(|_| "The text is not UTF-8".to_string())?;
        read(text)
    })
}

fn with_store<T>(
    handle: u32,
    run: impl FnOnce(&mut Store) -> Result<T, String>,
) -> Result<T, String> {
    STORES.with(|stores| {
        let mut stores = stores.borrow_mut();
        let store = stores
            .get_mut(handle as usize)
            .and_then(Option::as_mut)
            .ok_or_else(|| format!("No graph store {handle}"))?;
        run(store)
    })
}

fn status(result: Result<(), String>) -> u32 {
    finish(result.map(|()| Vec::new()))
}

/// The number of the key named by the scratch buffer's `len` bytes, added if new; `NONE` when
/// they are not UTF-8.
#[no_mangle]
pub extern "C" fn engine_graph_key(len: usize) -> u32 {
    scratch_text(len, |name| Ok(KEYS.with(|keys| keys.borrow_mut().id(name)))).unwrap_or(NONE)
}

/// How many keys the table holds: the ones JavaScript has not learned yet come after its own.
#[no_mangle]
pub extern "C" fn engine_graph_key_count() -> u32 {
    KEYS.with(|keys| keys.borrow().len() as u32)
}

/// A key's name, in the result.
#[no_mangle]
pub extern "C" fn engine_graph_key_name(key: u32) -> u32 {
    finish(KEYS.with(|keys| {
        keys.borrow()
            .name(key)
            .map(|name| name.as_bytes().to_vec())
            .ok_or_else(|| format!("No key {key}"))
    }))
}

#[no_mangle]
pub extern "C" fn engine_graph_new() -> u32 {
    let store = KEYS.with(|keys| Store::new(&mut keys.borrow_mut()));
    STORES.with(|stores| {
        let mut stores = stores.borrow_mut();
        match stores.iter().position(Option::is_none) {
            Some(handle) => {
                stores[handle] = Some(store);
                handle as u32
            }
            None => {
                stores.push(Some(store));
                (stores.len() - 1) as u32
            }
        }
    })
}

#[no_mangle]
pub extern "C" fn engine_graph_drop(handle: u32) {
    STORES.with(|stores| {
        if let Some(store) = stores.borrow_mut().get_mut(handle as usize) {
            *store = None;
        }
    });
}

#[no_mangle]
pub extern "C" fn engine_graph_set_default(handle: u32, key: u32, len: usize) -> u32 {
    status(scratch(len, |bytes| {
        with_store(handle, |store| store.set_default(key, bytes))
    }))
}

/// A new layer's slot, its id in the scratch buffer; `NONE` with the reason in the result when
/// the id is taken.
#[no_mangle]
pub extern "C" fn engine_graph_create(handle: u32, len: usize) -> u32 {
    match scratch_text(len, |id| with_store(handle, |store| store.create(id))) {
        Ok(slot) => slot,
        Err(message) => {
            finish(Err(message));
            NONE
        }
    }
}

#[no_mangle]
pub extern "C" fn engine_graph_slot(handle: u32, len: usize) -> u32 {
    scratch_text(len, |id| {
        with_store(handle, |store| Ok(store.slot(id).unwrap_or(NONE)))
    })
    .unwrap_or(NONE)
}

#[no_mangle]
pub extern "C" fn engine_graph_id(handle: u32, slot: u32) -> u32 {
    finish(with_store(handle, |store| {
        store
            .id(slot)
            .map(|id| id.as_bytes().to_vec())
            .ok_or_else(|| format!("No layer in slot {slot}"))
    }))
}

#[no_mangle]
pub extern "C" fn engine_graph_delete(handle: u32, slot: u32) -> u32 {
    status(with_store(handle, |store| store.delete(slot)))
}

/// A number column's value; NaN for a slot or column the store does not have, which callers
/// avoid by asking only for layers they hold.
#[no_mangle]
pub extern "C" fn engine_graph_number(handle: u32, slot: u32, column: u32) -> f64 {
    with_store(handle, |store| store.number(slot, column as usize)).unwrap_or(f64::NAN)
}

#[no_mangle]
pub extern "C" fn engine_graph_set_number(handle: u32, slot: u32, column: u32, number: f64) -> u32 {
    status(with_store(handle, |store| {
        store.set_number(slot, column as usize, number)
    }))
}

/// A field's value in the result: 0 when the layer or its default has one, 2 when neither does,
/// 1 with the reason when the slot is free.
#[no_mangle]
pub extern "C" fn engine_graph_get(handle: u32, slot: u32, key: u32) -> u32 {
    let mut out = Vec::new();
    match with_store(handle, |store| store.get(slot, key, &mut out)) {
        Ok(true) => finish(Ok(out)),
        Ok(false) => {
            finish(Ok(Vec::new()));
            2
        }
        Err(message) => finish(Err(message)),
    }
}

#[no_mangle]
pub extern "C" fn engine_graph_set(handle: u32, slot: u32, key: u32, len: usize) -> u32 {
    status(scratch(len, |bytes| {
        with_store(handle, |store| store.set(slot, key, bytes))
    }))
}

/// Sets the fields the scratch buffer's `len` bytes hold as `[varint key][value]…`.
#[no_mangle]
pub extern "C" fn engine_graph_set_many(handle: u32, slot: u32, len: usize) -> u32 {
    status(scratch(len, |bytes| {
        with_store(handle, |store| store.set_many(slot, bytes))
    }))
}

#[no_mangle]
pub extern "C" fn engine_graph_clear(handle: u32, slot: u32, key: u32) -> u32 {
    status(with_store(handle, |store| store.clear(slot, key)))
}

/// Every field the layer sets itself, as `[varint key][value]…`, in the result.
#[no_mangle]
pub extern "C" fn engine_graph_own_fields(handle: u32, slot: u32) -> u32 {
    finish(with_store(handle, |store| store.own_fields(slot)))
}

#[no_mangle]
pub extern "C" fn engine_graph_parent(handle: u32, slot: u32) -> u32 {
    with_store(handle, |store| store.parent(slot)).unwrap_or(NONE)
}

fn slot_list(slots: impl Iterator<Item = u32>) -> Vec<u8> {
    slots.flat_map(u32::to_le_bytes).collect()
}

/// A list of u32s written as varints, one after the other.
fn varints(bytes: &[u8]) -> Result<Vec<u32>, String> {
    let mut numbers = Vec::new();
    let mut at = 0;
    while at < bytes.len() {
        let (number, next) =
            value::read_varint(bytes, at).ok_or("The numbers end in the middle of one")?;
        numbers.push(u32::try_from(number).map_err(|_| "A key or slot is too large")?);
        at = next;
    }
    Ok(numbers)
}

/// The values of some fields on some layers, in the result: the scratch buffer's `len` bytes
/// hold varints, `count` keys and then the slots. Layer by layer as `Store::read` gives them.
#[no_mangle]
pub extern "C" fn engine_graph_read(handle: u32, count: usize, len: usize) -> u32 {
    finish(scratch(len, |bytes| {
        let numbers = varints(bytes)?;
        let (keys, slots) = numbers
            .split_at_checked(count)
            .ok_or("There are fewer keys than said")?;
        let mut out = Vec::new();
        with_store(handle, |store| {
            slots
                .iter()
                .try_for_each(|&slot| store.read(slot, keys, &mut out))
        })?;
        Ok(out)
    }))
}

/// The slots of the layers that set one of the fields whose keys the scratch buffer's `len` bytes
/// hold as varints, as little-endian u32s in the result.
#[no_mangle]
pub extern "C" fn engine_graph_slots_setting(handle: u32, len: usize) -> u32 {
    finish(scratch(len, |bytes| {
        let keys = varints(bytes)?;
        with_store(handle, |store| {
            Ok(slot_list(store.slots_setting(&keys).into_iter()))
        })
    }))
}

/// The slots of the layers whose field `key` is one of the values the scratch buffer's `len`
/// bytes hold one after the other, as little-endian u32s in the result.
#[no_mangle]
pub extern "C" fn engine_graph_slots_equal(handle: u32, key: u32, len: usize) -> u32 {
    finish(scratch(len, |bytes| {
        let mut values = Vec::new();
        let mut at = 0;
        while at < bytes.len() {
            let end = value::skip(bytes, at).ok_or("A value to look for is not one")?;
            values.push(&bytes[at..end]);
            at = end;
        }
        with_store(handle, |store| {
            Ok(slot_list(store.slots_equal(key, &values)?.into_iter()))
        })
    }))
}

/// The slots of the layers whose field `key` is a text starting with the scratch buffer's `len`
/// bytes, as little-endian u32s in the result.
#[no_mangle]
pub extern "C" fn engine_graph_slots_starting(handle: u32, key: u32, len: usize) -> u32 {
    finish(scratch_text(len, |prefix| {
        with_store(handle, |store| {
            Ok(slot_list(store.slots_starting(key, prefix).into_iter()))
        })
    }))
}

/// The slots of the layers with the text of the scratch buffer's `len` bytes somewhere in field
/// `key`, as little-endian u32s in the result.
#[no_mangle]
pub extern "C" fn engine_graph_slots_holding(handle: u32, key: u32, len: usize) -> u32 {
    finish(scratch_text(len, |text| {
        with_store(handle, |store| {
            Ok(slot_list(store.slots_holding(key, text).into_iter()))
        })
    }))
}

/// The layer's children's slots, in order, as little-endian u32s in the result.
#[no_mangle]
pub extern "C" fn engine_graph_children(handle: u32, slot: u32) -> u32 {
    finish(with_store(handle, |store| {
        store
            .children(slot)
            .map(|children| slot_list(children.iter().copied()))
    }))
}

#[no_mangle]
pub extern "C" fn engine_graph_insert_child(
    handle: u32,
    parent: u32,
    slot: u32,
    position: u32,
) -> u32 {
    status(with_store(handle, |store| {
        store.insert_child(parent, slot, position as usize)
    }))
}

#[no_mangle]
pub extern "C" fn engine_graph_detach(handle: u32, slot: u32) -> u32 {
    status(with_store(handle, |store| store.detach(slot)))
}

#[no_mangle]
pub extern "C" fn engine_graph_len(handle: u32) -> u32 {
    with_store(handle, |store| Ok(store.len() as u32)).unwrap_or(0)
}

/// Every live slot, as little-endian u32s in the result.
#[no_mangle]
pub extern "C" fn engine_graph_slots(handle: u32) -> u32 {
    finish(with_store(handle, |store| Ok(slot_list(store.slots()))))
}

#[no_mangle]
pub extern "C" fn engine_graph_byte_size(handle: u32) -> u32 {
    with_store(handle, |store| Ok(store.byte_size() as u32)).unwrap_or(0)
}

/// # Safety
/// See `input`. Converts `.fig` records into store `handle`, the request laid out as
/// `fig::convert_into_store` describes; the result holds each record's slot.
#[no_mangle]
pub unsafe extern "C" fn engine_graph_load_fig(handle: u32, ptr: *const u8, len: usize) -> u32 {
    let request = input(ptr, len);
    finish(KEYS.with(|keys| {
        let mut keys = keys.borrow_mut();
        with_store(handle, |store| {
            crate::fig::convert_into_store(request, store, &mut keys)
        })
    }))
}

/// # Safety
/// See `input`. Adds the layers of a batch laid out as `graph::batch` describes to store
/// `handle`; the result holds their slots, in batch order.
#[no_mangle]
pub unsafe extern "C" fn engine_graph_load_batch(handle: u32, ptr: *const u8, len: usize) -> u32 {
    let batch = input(ptr, len);
    finish(with_store(handle, |store| {
        Ok(slot_list(store.load_batch(batch)?.into_iter()))
    }))
}

thread_local! {
    /// Spatial indexes by handle; a dropped one leaves a hole that the next one fills.
    static SPATIAL: RefCell<Vec<Option<crate::spatial::SpatialIndex>>> =
        const { RefCell::new(Vec::new()) };
}

/// A new, empty spatial index, named by the handle the other `engine_spatial_` calls take.
#[no_mangle]
pub extern "C" fn engine_spatial_new() -> u32 {
    SPATIAL.with(|indexes| {
        let mut indexes = indexes.borrow_mut();
        let index = Some(crate::spatial::SpatialIndex::new());
        match indexes.iter().position(Option::is_none) {
            Some(free) => {
                indexes[free] = index;
                free as u32
            }
            None => {
                indexes.push(index);
                (indexes.len() - 1) as u32
            }
        }
    })
}

#[no_mangle]
pub extern "C" fn engine_spatial_drop(handle: u32) {
    SPATIAL.with(|indexes| {
        if let Some(slot) = indexes.borrow_mut().get_mut(handle as usize) {
            *slot = None;
        }
    });
}

fn with_spatial<T>(
    handle: u32,
    run: impl FnOnce(&mut crate::spatial::SpatialIndex) -> Result<T, String>,
) -> Result<T, String> {
    SPATIAL.with(|indexes| {
        match indexes
            .borrow_mut()
            .get_mut(handle as usize)
            .and_then(Option::as_mut)
        {
            Some(index) => run(index),
            None => Err(format!("No spatial index has handle {handle}")),
        }
    })
}

/// The little-endian `f64`s of a batch; the buffer has no alignment, so they are copied out.
fn numbers(bytes: &[u8]) -> Result<Vec<f64>, String> {
    if !bytes.len().is_multiple_of(8) {
        return Err("A batch of layer boxes is not a whole number of f64s".into());
    }
    Ok(bytes
        .chunks_exact(8)
        .map(|chunk| f64::from_le_bytes(chunk.try_into().unwrap_or_default()))
        .collect())
}

/// # Safety
/// See `input`. The batch is `f64` records as `spatial` describes; it replaces the index.
#[no_mangle]
pub unsafe extern "C" fn engine_spatial_load(handle: u32, ptr: *const u8, len: usize) -> u32 {
    let batch = numbers(input(ptr, len));
    finish(
        batch.and_then(|batch| with_spatial(handle, |index| index.load(&batch).map(|()| vec![]))),
    )
}

/// # Safety
/// See `input`. The batch is `f64` records as `spatial` describes; it sets or removes slots.
#[no_mangle]
pub unsafe extern "C" fn engine_spatial_update(handle: u32, ptr: *const u8, len: usize) -> u32 {
    let batch = numbers(input(ptr, len));
    finish(
        batch.and_then(|batch| with_spatial(handle, |index| index.update(&batch).map(|()| vec![]))),
    )
}

/// The slots whose boxes touch the rectangle, as little-endian `u32`s in the result.
#[no_mangle]
pub extern "C" fn engine_spatial_query(
    handle: u32,
    min_x: f64,
    min_y: f64,
    max_x: f64,
    max_y: f64,
) -> u32 {
    let mut found = Vec::new();
    finish(with_spatial(handle, |index| {
        index.query(min_x, min_y, max_x, max_y, &mut found);
        Ok(found.iter().flat_map(|slot| slot.to_le_bytes()).collect())
    }))
}

thread_local! {
    /// Open `.fig` messages by handle; a closed one leaves a hole that the next one fills.
    static FIG_READERS: RefCell<Vec<Option<crate::fig::reader::Reader>>> =
        const { RefCell::new(Vec::new()) };
}

/// # Safety
/// See `input`. Opens a message, the request laid out as `fig::reader` describes; `NONE` with
/// the reason in the result when it cannot be read.
#[no_mangle]
pub unsafe extern "C" fn engine_fig_open(ptr: *const u8, len: usize) -> u32 {
    let reader = match crate::fig::reader::Reader::open(input(ptr, len)) {
        Ok(reader) => Some(reader),
        Err(message) => {
            finish(Err(message));
            return NONE;
        }
    };
    FIG_READERS.with(|readers| {
        let mut readers = readers.borrow_mut();
        match readers.iter().position(Option::is_none) {
            Some(free) => {
                readers[free] = reader;
                free as u32
            }
            None => {
                readers.push(reader);
                (readers.len() - 1) as u32
            }
        }
    })
}

#[no_mangle]
pub extern "C" fn engine_fig_close(handle: u32) {
    FIG_READERS.with(|readers| {
        if let Some(reader) = readers.borrow_mut().get_mut(handle as usize) {
            *reader = None;
        }
    });
}

/// # Safety
/// See `input`. The request and answer are laid out as `Reader::layers` describes.
#[no_mangle]
pub unsafe extern "C" fn engine_fig_layers(handle: u32, ptr: *const u8, len: usize) -> u32 {
    let request = input(ptr, len);
    finish(FIG_READERS.with(|readers| {
        readers
            .borrow_mut()
            .get_mut(handle as usize)
            .and_then(Option::as_mut)
            .ok_or_else(|| format!("No open .fig message {handle}"))?
            .layers(request)
    }))
}

thread_local! {
    /// Written pages by handle; a dropped one leaves a hole that the next one fills.
    static SOURCES: RefCell<Vec<Option<crate::source::Source>>> =
        const { RefCell::new(Vec::new()) };
}

fn utf8(bytes: &[u8]) -> Result<&str, String> {
    std::str::from_utf8(bytes).map_err(|_| "The text is not UTF-8".to_string())
}

fn with_source<T>(
    handle: u32,
    run: impl FnOnce(&mut crate::source::Source) -> Result<T, String>,
) -> Result<T, String> {
    SOURCES.with(|sources| {
        match sources
            .borrow_mut()
            .get_mut(handle as usize)
            .and_then(Option::as_mut)
        {
            Some(source) => run(source),
            None => Err(format!("No page has handle {handle}")),
        }
    })
}

/// Reads written HTML; the result holds the handle the other `engine_source_` calls take, a
/// little-endian `u32`.
///
/// # Safety
/// See `input`.
#[no_mangle]
pub unsafe extern "C" fn engine_source_new(ptr: *const u8, len: usize) -> u32 {
    finish(utf8(input(ptr, len)).map(|text| {
        let source = Some(crate::source::Source::new(text));
        SOURCES.with(|sources| {
            let mut sources = sources.borrow_mut();
            let handle = sources
                .iter()
                .position(Option::is_none)
                .unwrap_or(sources.len());
            if handle == sources.len() {
                sources.push(source);
            } else {
                sources[handle] = source;
            }
            (handle as u32).to_le_bytes().to_vec()
        })
    }))
}

/// `Source::outline`: for each node its id, its parent's and its kind, little-endian `u32`s.
#[no_mangle]
pub extern "C" fn engine_source_outline(handle: u32) -> u32 {
    finish(with_source(handle, |source| {
        Ok(source
            .outline()
            .flatten()
            .flat_map(u32::to_le_bytes)
            .collect())
    }))
}

/// `Source::restore_ids`, given each as a little-endian `u32`; fails on those of another text.
///
/// # Safety
/// See `input`.
#[no_mangle]
pub unsafe extern "C" fn engine_source_restore_ids(handle: u32, ptr: *const u8, len: usize) -> u32 {
    let ids: Vec<u32> = input(ptr, len)
        .chunks_exact(4)
        .map(|id| u32::from_le_bytes([id[0], id[1], id[2], id[3]]))
        .collect();
    finish(with_source(handle, |source| {
        if source.restore_ids(&ids) {
            Ok(Vec::new())
        } else {
            Err("The ids are those of another page".into())
        }
    }))
}

#[no_mangle]
pub extern "C" fn engine_source_drop(handle: u32) {
    SOURCES.with(|sources| {
        if let Some(slot) = sources.borrow_mut().get_mut(handle as usize) {
            *slot = None;
        }
    });
}

#[no_mangle]
pub extern "C" fn engine_source_text(handle: u32) -> u32 {
    finish(with_source(handle, |source| {
        Ok(source.text().as_bytes().to_vec())
    }))
}

/// `Source::shown`, with the name of the attribute as input; a `width` or `rem` of 0 leaves
/// lengths in it as they are.
///
/// # Safety
/// See `input`.
#[no_mangle]
pub unsafe extern "C" fn engine_source_shown(
    handle: u32,
    ptr: *const u8,
    len: usize,
    height: f64,
    width: f64,
    rem: f64,
) -> u32 {
    let given = |value: f64| (value > 0.0).then_some(value);
    let window = crate::source::Window {
        height,
        width: given(width),
        rem: given(rem),
    };
    finish(
        utf8(input(ptr, len))
            .and_then(|mark| with_source(handle, |source| Ok(source.shown(mark, &window).into()))),
    )
}

/// `Source::marked`, with the name of the attribute as input; fails for what no text says.
///
/// # Safety
/// See `input`.
#[no_mangle]
pub unsafe extern "C" fn engine_source_marked(
    handle: u32,
    id: u32,
    ptr: *const u8,
    len: usize,
) -> u32 {
    finish(utf8(input(ptr, len)).and_then(|mark| {
        with_source(handle, |source| {
            source
                .marked(id, mark)
                .map(String::into_bytes)
                .ok_or_else(|| format!("No text of the page says element {id}"))
        })
    }))
}

/// `Source::tell`, as JSON; `alone` is a flag, 0 for an element with all in it.
#[no_mangle]
pub extern "C" fn engine_source_elements(handle: u32, id: u32, alone: u32) -> u32 {
    finish(with_source(handle, |source| {
        Ok(source.tell(id, alone != 0).into_bytes())
    }))
}

/// `Source::edit`; the result is empty, or names why the page refused the edit.
///
/// # Safety
/// See `input`.
#[no_mangle]
pub unsafe extern "C" fn engine_source_edit(handle: u32, ptr: *const u8, len: usize) -> u32 {
    finish(utf8(input(ptr, len)).and_then(|request| {
        with_source(handle, |source| {
            Ok(match source.edit(request)? {
                Ok(()) => Vec::new(),
                Err(refusal) => refusal.name().into(),
            })
        })
    }))
}

/// `Source::rest`, as JSON.
///
/// # Safety
/// See `input`.
#[no_mangle]
pub unsafe extern "C" fn engine_source_rest(handle: u32, ptr: *const u8, len: usize) -> u32 {
    finish(
        utf8(input(ptr, len)).and_then(|request| {
            with_source(handle, |source| Ok(source.rest(request)?.into_bytes()))
        }),
    )
}

/// `Source::states`, as JSON; `rest` is 1 for the rules at rest too.
#[no_mangle]
pub extern "C" fn engine_source_states(handle: u32, id: u32, rest: u32) -> u32 {
    finish(with_source(handle, |source| {
        source
            .states(id, rest == 1)
            .map(String::into_bytes)
            .ok_or_else(|| format!("The page has no element {id}"))
    }))
}

/// `Source::rules`, as JSON.
#[no_mangle]
pub extern "C" fn engine_source_rules(handle: u32) -> u32 {
    finish(with_source(handle, |source| {
        Ok(source.rules().into_bytes())
    }))
}
