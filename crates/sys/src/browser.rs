// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What pages of the web put in the clipboard for one another, in a kind of their own such as `application/json`. Browsers
//! keep it apart from what other programs read: Chrome, and those made from it, in one packet under a name of theirs.
/// What Chrome calls it: on a Mac, on Windows, elsewhere.
const NAME: &str = if cfg!(target_os = "macos") {
    "org.chromium.web-custom-data"
} else if cfg!(windows) {
    "Chromium Web Custom MIME Data Format"
} else {
    "chromium/x-web-custom-data"
};

/// Puts words in the clipboard, for pages under this kind and for the others as text. `false` where that cannot be.
pub fn copy_for_pages(kind: &str, words: &str) -> bool {
    system::write(NAME, packed(&[(kind, words)]), words)
}
/// What a page copied under this kind.
pub fn copied_by_page(kind: &str) -> Option<String> {
    let all = system::read(NAME)?;
    unpacked(&all)?.into_iter().find(|p| p.0 == kind).map(|p| p.1)
}

/// The size of the rest, how many there are, then each kind and its words: their length, two bytes a letter, filled up to
/// four.
fn packed(all: &[(&str, &str)]) -> Vec<u8> {
    let mut out = (all.len() as u32).to_le_bytes().to_vec();
    for t in all.iter().flat_map(|a| [a.0, a.1]) {
        let t: Vec<u16> = t.encode_utf16().collect();
        out.extend((t.len() as u32).to_le_bytes());
        out.extend(t.iter().flat_map(|c| c.to_le_bytes()));
        out.resize(out.len().next_multiple_of(4), 0)
    }
    (out.len() as u32).to_le_bytes().into_iter().chain(out).collect()
}
fn unpacked(b: &[u8]) -> Option<Vec<(String, String)>> {
    let mut at = 4;
    let number = |at: &mut usize| {
        let n = u32::from_le_bytes(b.get(*at..at.checked_add(4)?)?.try_into().ok()?);
        *at += 4;
        Some(n as usize)
    };
    let count = number(&mut at)?;
    let mut word = || {
        let long = number(&mut at)?.checked_mul(2)?;
        let t: Vec<u16> = b.get(at..at.checked_add(long)?)?.chunks_exact(2).map(|c| u16::from_le_bytes([c[0], c[1]])).collect();
        at += long.next_multiple_of(4);
        Some(String::from_utf16_lossy(&t))
    };
    (0..count.min(1000)).map(|_| Some((word()?, word()?))).collect()
}

#[cfg(target_os = "macos")]
mod system {
    use objc2_app_kit::{NSPasteboard, NSPasteboardTypeString};
    use objc2_foundation::{NSData, NSString};

    pub fn write(name: &str, all: Vec<u8>, words: &str) -> bool {
        let board = NSPasteboard::generalPasteboard();
        board.clearContents();
        // SAFETY: a name the system gives, there as long as the program is.
        let text = unsafe { NSPasteboardTypeString };
        board.setData_forType(Some(&NSData::with_bytes(&all)), &NSString::from_str(name)) && board.setString_forType(&NSString::from_str(words), text)
    }
    pub fn read(name: &str) -> Option<Vec<u8>> {
        Some(NSPasteboard::generalPasteboard().dataForType(&NSString::from_str(name))?.to_vec())
    }
}

#[cfg(windows)]
mod system {
    use clipboard_win::{Clipboard, raw};

    pub fn write(name: &str, all: Vec<u8>, words: &str) -> bool {
        let Some(kind) = raw::register_format(name) else { return false };
        let Ok(_open) = Clipboard::new_attempts(10) else { return false };
        raw::set_string(words).is_ok() && raw::set_without_clear(kind.get(), &all).is_ok()
    }
    pub fn read(name: &str) -> Option<Vec<u8>> {
        let kind = raw::register_format(name)?;
        let _open = Clipboard::new_attempts(10).ok()?;
        let mut out = vec![];
        raw::get_vec(kind.get(), &mut out).ok()?;
        Some(out)
    }
}

/// There, the program that copies is asked for it each time someone pastes, until another one copies.
#[cfg(not(any(target_os = "macos", windows)))]
mod system {
    use kalka_here::Instant;
    use std::time::Duration;
    use x11rb::connection::{Connection, RequestConnection};
    use x11rb::protocol::Event;
    use x11rb::protocol::xproto::{Atom, AtomEnum, ConnectionExt, CreateWindowAux, EventMask, PropMode, Property, SELECTION_NOTIFY_EVENT, SelectionNotifyEvent, Window, WindowClass};
    use x11rb::rust_connection::RustConnection;
    use x11rb::wrapper::ConnectionExt as _;
    type Failed = Box<dyn std::error::Error>;

    fn open() -> Result<(RustConnection, Window), Failed> {
        let (c, n) = x11rb::connect(None)?;
        let window = c.generate_id()?;
        let up = c.setup().roots[n].root;
        c.create_window(0, window, up, 0, 0, 1, 1, 0, WindowClass::INPUT_ONLY, 0, &CreateWindowAux::new().event_mask(EventMask::PROPERTY_CHANGE))?.check()?;
        Ok((c, window))
    }
    fn atom(c: &RustConnection, name: &str) -> Result<Atom, Failed> {
        Ok(c.intern_atom(false, name.as_bytes())?.reply()?.atom)
    }

    pub fn write(name: &str, all: Vec<u8>, words: &str) -> bool {
        let words = words.as_bytes().to_vec();
        let hold = || -> Result<_, Failed> {
            let (c, window) = open()?;
            // Given in one go: what is larger is refused before the clipboard loses what it has.
            if all.len().max(words.len()) + 100 > c.maximum_request_bytes() {
                return Err("too large".into());
            }
            let [board, targets, custom, utf8] = [atom(&c, "CLIPBOARD")?, atom(&c, "TARGETS")?, atom(&c, name)?, atom(&c, "UTF8_STRING")?];
            let plain = [utf8, atom(&c, "text/plain")?, atom(&c, "text/plain;charset=utf-8")?];
            c.set_selection_owner(window, board, x11rb::CURRENT_TIME)?.check()?;
            if c.get_selection_owner(board)?.reply()?.owner != window {
                return Err("refused".into());
            }
            Ok((c, board, targets, custom, plain))
        };
        let Ok((c, board, targets, custom, plain)) = hold() else { return false };
        let give = move || -> Result<(), Failed> {
            loop {
                match c.wait_for_event()? {
                    Event::SelectionClear(e) if e.selection == board => return Ok(()),
                    Event::SelectionRequest(e) => {
                        let to = if e.property == x11rb::NONE { e.target } else { e.property };
                        let done = if e.target == targets {
                            let all: Vec<Atom> = [targets, custom].into_iter().chain(plain).collect();
                            c.change_property32(PropMode::REPLACE, e.requestor, to, AtomEnum::ATOM, &all)?.check().is_ok()
                        } else if let Some(b) = if e.target == custom { Some(&all) } else { plain.contains(&e.target).then_some(&words) } {
                            // Whoever asked may be gone.
                            c.change_property8(PropMode::REPLACE, e.requestor, to, e.target, b)?.check().is_ok()
                        } else {
                            false
                        };
                        let say = SelectionNotifyEvent { response_type: SELECTION_NOTIFY_EVENT, sequence: 0, time: e.time, requestor: e.requestor, selection: e.selection, target: e.target, property: if done { to } else { x11rb::NONE } };
                        let _ = c.send_event(false, e.requestor, EventMask::NO_EVENT, say)?.check();
                    }
                    _ => {}
                }
            }
        };
        kalka_here::thread::Builder::new().name("clipboard for pages".into()).spawn(move || drop(give())).is_ok()
    }

    pub fn read(name: &str) -> Option<Vec<u8>> {
        ask(name).ok().flatten()
    }
    fn ask(name: &str) -> Result<Option<Vec<u8>>, Failed> {
        let (c, window) = open()?;
        let [board, kind, here, parts] = [atom(&c, "CLIPBOARD")?, atom(&c, name)?, atom(&c, "KALKA_PASTE")?, atom(&c, "INCR")?];
        c.convert_selection(window, board, kind, here, x11rb::CURRENT_TIME)?.check()?;
        let mut last = Instant::now();
        // One that is large comes in parts, each once the one before was taken away.
        let mut out: Option<Vec<u8>> = None;
        while last.elapsed() < Duration::from_secs(2) {
            let Some(e) = c.poll_for_event()? else {
                kalka_here::thread::sleep(Duration::from_millis(2));
                continue;
            };
            let come = match e {
                Event::SelectionNotify(e) if e.property == x11rb::NONE => return Ok(None),
                Event::SelectionNotify(_) => true,
                Event::PropertyNotify(e) => out.is_some() && e.atom == here && e.state == Property::NEW_VALUE,
                _ => false,
            };
            if !come {
                continue;
            }
            last = Instant::now();
            let p = c.get_property(true, window, here, AtomEnum::ANY, 0, u32::MAX / 4)?.reply()?;
            if p.type_ == parts {
                out = Some(vec![]);
                continue;
            }
            match &mut out {
                None => return Ok(Some(p.value)),
                Some(o) if p.value.is_empty() => return Ok(Some(std::mem::take(o))),
                Some(o) if o.len() > 1 << 28 => return Ok(None),
                Some(o) => o.extend(p.value),
            }
        }
        Ok(None)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_packet_is_read_as_it_was_made() {
        let all = [("application/json", "{\"a\":\"é😀\"}"), ("x", ""), ("odd", "abc")];
        let b = packed(&all);
        assert_eq!(b.len() % 4, 0);
        assert_eq!(b[..12], [(b.len() - 4) as u8, 0, 0, 0, 3, 0, 0, 0, 16, 0, 0, 0]);
        assert_eq!(unpacked(&b).unwrap(), all.map(|a| (a.0.to_string(), a.1.to_string())));
        // One that is cut or lies is nothing.
        for i in 0..b.len() {
            assert!(unpacked(&b[..i]).is_none() || i + 4 > b.len(), "{i}");
        }
        assert!(unpacked(&[255; 40]).is_none());
    }

    /// With a real browser on the other side: `tests/pages.js`.
    #[test]
    fn a_page_and_us() {
        match std::env::var("KALKA_PAGES").as_deref() {
            Ok("copy") => {
                assert!(copy_for_pages("application/json", &format!("{{\"é\":\"{}\"}}", "w".repeat(400_000))));
                kalka_here::thread::sleep(std::time::Duration::from_secs(20))
            }
            Ok("paste") => print!("\n[{}]", copied_by_page("application/json").map_or("nothing".into(), |t| format!("{} {}", t.len(), t.chars().take(20).collect::<String>()))),
            _ => {}
        }
    }
}
