// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The three round buttons of a Mac's window, in the middle of our bar rather than of the system's, where the pointer
//! is when no event says it, and what the Finder and the browser hand to the app.
use objc2::rc::Retained;
use objc2::runtime::{AnyObject, NSObject};
use objc2::{AnyThread, MainThreadMarker, class, define_class, msg_send, sel};
use objc2_app_kit::{NSApplication, NSView, NSWindowButton, NSWindowOcclusionState};
use objc2_foundation::{NSPoint, NSString};
use std::sync::{Mutex, OnceLock};
use crate::Wake;
use winit::raw_window_handle::{HasWindowHandle, RawWindowHandle};
use winit::window::Window;

/// From the window's first edge, then the middle of our bar from its top.
const FROM: f64 = 14.0;
const MIDDLE: f64 = 22.0;
const BETWEEN: f64 = 20.0;

fn view(w: &Window) -> Option<Retained<NSView>> {
    let RawWindowHandle::AppKit(handle) = w.window_handle().ok()?.as_raw() else { return None };
    // SAFETY: the view is the one of `w`, which outlives this call, and the event loop that calls it runs on
    // the main thread.
    unsafe { Retained::retain(handle.ns_view.as_ptr().cast::<NSView>()) }
}

/// From the top left of the window.
pub fn pointer(w: &Window) -> Option<(f32, f32)> {
    let view = view(w)?;
    let at = view.convertPoint_fromView(view.window()?.mouseLocationOutsideOfEventStream(), None);
    let y = if view.isFlipped() { at.y } else { view.frame().size.height - at.y };
    Some((at.x as f32, y as f32))
}

/// Behind others, on another desktop, or the screen is off. One just opened is said to be for a moment.
pub fn is_covered(w: &Window) -> bool {
    view(w).and_then(|v| v.window()).is_some_and(|w| !w.occlusionState().contains(NSWindowOcclusionState::Visible))
}

/// Whether the system moves the window when it is pulled by its top. Not while the pointer is on something of ours
/// there: a tab pulled out of the bar took the whole window along.
pub fn let_move(w: &Window, on: bool) {
    if let Some(window) = view(w).and_then(|v| v.window())
        && window.isMovable() != on
    {
        window.setMovable(on)
    }
}

/// Puts them there, and says whether they were elsewhere: the system puts them back when it likes, after a new title,
/// another size, or the window coming in front.
pub fn place_buttons(w: &Window) -> bool {
    let Some(view) = view(w) else { return false };
    let Some(window) = view.window() else { return false };
    let all = [NSWindowButton::CloseButton, NSWindowButton::MiniaturizeButton, NSWindowButton::ZoomButton];
    let buttons: Vec<_> = all.into_iter().filter_map(|b| window.standardWindowButton(b)).collect();
    // SAFETY: asked and used on the main thread, while the window holds them.
    let Some(bar) = buttons.first().and_then(|b| unsafe { b.superview() }) else { return false };
    let Some(around) = (unsafe { bar.superview() }) else { return false };
    let near = |a: f64, b: f64| (a - b).abs() < 0.25;
    let mut moved = false;
    // The part of the window that holds them, as high as our bar; it counts from the bottom.
    let high = window.frame().size.height;
    let mut r = around.frame();
    if !near(r.size.height, MIDDLE * 2.0) || !near(r.origin.y, high - MIDDLE * 2.0) {
        r.size.height = MIDDLE * 2.0;
        r.origin.y = high - r.size.height;
        around.setFrame(r);
        moved = true
    }
    for (i, b) in buttons.iter().enumerate() {
        // Said from the window, whatever the height the system gives to what is between.
        let size = b.frame().size;
        let middle = bar.convertPoint_fromView(NSPoint::new(FROM + 7.0 + i as f64 * BETWEEN, high - MIDDLE), None);
        let to = NSPoint::new(middle.x - size.width / 2.0, middle.y - size.height / 2.0);
        let at = b.frame().origin;
        if !near(at.x, to.x) || !near(at.y, to.y) {
            b.setFrameOrigin(to);
            moved = true
        }
    }
    moved
}

/// What was asked and not yet given to the app, and what wakes it.
static ASKS: Mutex<Vec<String>> = Mutex::new(vec![]);
static WAKE: OnceLock<Wake> = OnceLock::new();

/// An address, `GURL` for its class and its name; documents, `odoc` of the class of the usual ones.
const ADDRESS: u32 = u32::from_be_bytes(*b"GURL");
const USUAL: u32 = u32::from_be_bytes(*b"aevt");
const DOCUMENTS: u32 = u32::from_be_bytes(*b"odoc");
/// What an event is about.
const ABOUT: u32 = u32::from_be_bytes(*b"----");

define_class!(
    // SAFETY: `NSObject` asks nothing of what is made from it, and this has no `Drop`.
    #[unsafe(super(NSObject))]
    #[name = "KalkaAsks"]
    struct Asks;

    impl Asks {
        /// Before the system hands over the document or the address the app was started for.
        #[unsafe(method(starts:))]
        fn starts(&self, _note: &AnyObject) {
            // SAFETY: the methods are those below, with the two arguments that the system gives.
            unsafe {
                let manager: Retained<AnyObject> = msg_send![class!(NSAppleEventManager), sharedAppleEventManager];
                let _: () = msg_send![&manager, setEventHandler: self, andSelector: sel!(address:answer:), forEventClass: ADDRESS, andEventID: ADDRESS];
                let _: () = msg_send![&manager, setEventHandler: self, andSelector: sel!(documents:answer:), forEventClass: USUAL, andEventID: DOCUMENTS];
            }
        }
        #[unsafe(method(address:answer:))]
        fn address(&self, event: &AnyObject, _answer: &AnyObject) {
            // SAFETY: methods of a descriptor, the event being one; each may give nothing.
            let it = unsafe {
                let about: Option<Retained<AnyObject>> = msg_send![event, paramDescriptorForKeyword: ABOUT];
                about.and_then(|a| -> Option<Retained<NSString>> { msg_send![&a, stringValue] })
            };
            take(it.map(|s| s.to_string()).into_iter().collect())
        }
        #[unsafe(method(documents:answer:))]
        fn documents(&self, event: &AnyObject, _answer: &AnyObject) {
            let mut all = vec![];
            // SAFETY: the same. The first of a list is 1; a file's address gives its path.
            unsafe {
                let about: Option<Retained<AnyObject>> = msg_send![event, paramDescriptorForKeyword: ABOUT];
                let Some(about) = about else { return };
                let n: isize = msg_send![&about, numberOfItems];
                for i in 1..=n {
                    let one: Option<Retained<AnyObject>> = msg_send![&about, descriptorAtIndex: i];
                    let url: Option<Retained<AnyObject>> = one.and_then(|o| msg_send![&o, fileURLValue]);
                    let path: Option<Retained<NSString>> = url.and_then(|u| msg_send![&u, path]);
                    all.extend(path.map(|p| p.to_string()))
                }
            }
            take(all)
        }
    }
);

/// The window comes back, and the app is told what was asked.
fn take(what: Vec<String>) {
    front();
    if let (Ok(mut all), Some(w)) = (ASKS.lock(), WAKE.get()) {
        all.extend(what);
        w.wake()
    }
}
/// What was asked since the last time.
pub fn asks() -> Vec<String> {
    ASKS.lock().map(|mut a| std::mem::take(&mut *a)).unwrap_or_default()
}

/// The app says in its `Info.plist` which addresses and which documents are its own. Called before it starts.
pub fn take_asks(wake: Wake) {
    let _ = WAKE.set(wake);
    // SAFETY: on the main thread. The center does not hold what it calls: it is left for as long as the app runs.
    unsafe {
        let me: Retained<Asks> = msg_send![Asks::alloc(), init];
        let center: Retained<AnyObject> = msg_send![class!(NSNotificationCenter), defaultCenter];
        let name = NSString::from_str("NSApplicationWillFinishLaunchingNotification");
        let _: () = msg_send![&center, addObserver: &*me, selector: sel!(starts:), name: &*name, object: None::<&AnyObject>];
        std::mem::forget(me)
    }
}
fn front() {
    let Some(main) = MainThreadMarker::new() else { return };
    let app = NSApplication::sharedApplication(main);
    for w in app.windows().iter().filter(|w| w.isMiniaturized()) {
        w.deminiaturize(None)
    }
    app.unhide(None);
    // SAFETY: a method of every Mac, which takes a yes or a no.
    let _: () = unsafe { msg_send![&app, activateIgnoringOtherApps: true] };
}
