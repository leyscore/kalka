// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! macOS: WebKit. The program is signed with the App Sandbox and the network alone
//! (`mac/page.entitlements`), and does nothing when it is not: a page must not run outside of it.
use super::{Ask, LOADING, Out, SCHEME, Show, WORLD, allowed, leave, reader, useful};
use block2::{DynBlock, RcBlock};
use kalka_live::Why;
use objc2::rc::Retained;
use objc2::runtime::{AnyObject, NSObjectProtocol, ProtocolObject};
use objc2::{AnyThread, MainThreadMarker, MainThreadOnly, define_class, msg_send, sel};
use objc2_app_kit::{NSApplication, NSApplicationActivationPolicy, NSBackingStoreType, NSWindow, NSWindowDelegate, NSWindowStyleMask};
use objc2_foundation::{NSArray, NSData, NSDataBase64DecodingOptions, NSNotification, NSDictionary, NSError, NSObject, NSPoint, NSPropertyListMutabilityOptions, NSPropertyListSerialization, NSRect, NSSize, NSString, NSTimer, NSURL, NSURLRequest, NSURLResponse};
use objc2_web_kit::*;
use std::cell::RefCell;
use std::ffi::{CString, c_char, c_int, c_void};
use std::ptr::{NonNull, null};

/// Read by the system when the program starts: the sandbox needs a name for it.
#[used]
#[unsafe(link_section = "__TEXT,__info_plist")]
static INFO: [u8; include_bytes!("../../mac/Info.plist").len()] = *include_bytes!("../../mac/Info.plist");

#[link(name = "Network", kind = "framework")]
unsafe extern "C" {
    fn nw_endpoint_create_host(host: *const c_char, port: *const c_char) -> *mut AnyObject;
    fn nw_proxy_config_create_http_connect(proxy: *mut AnyObject, tls: *mut AnyObject) -> *mut AnyObject;
    fn nw_proxy_config_set_failover_allowed(config: *mut AnyObject, allowed: bool);
}

/// WebKit goes to this computer's own addresses around any proxy, seen on macOS 27: the gate, which
/// refuses them, is not even asked. So the view refuses them itself, wherever a page asks from.
const INWARD: &str = include_str!("inward.json");

/// Finds what the archive of a page left out.
const MORE: &str = include_str!("more.js");

/// [`INWARD`], open for the site of this computer the person has typed, if it is one.
fn rules(address: &str) -> String {
    let Some((host, port)) = super::OWN_SITE.get() else { return INWARD.into() };
    let safe = address.get(..5).is_some_and(|s| s.eq_ignore_ascii_case("https"));
    let host = if host.contains(':') { format!("[{host}]") } else { host.clone() };
    let host = host.replace('.', r"\.").replace('[', r"\[").replace(']', r"\]");
    let port = if *port == if safe { 443 } else { 80 } { String::new() } else { format!(":{port}") };
    let open = if safe { ["https", "wss"] } else { ["http", "ws"] }.map(|s| serde_json::json!({ "trigger": { "url-filter": format!("^{s}://{host}{port}/") }, "action": { "type": "ignore-previous-rules" } }).to_string());
    format!("{},{}]", INWARD.trim_end().trim_end_matches(']'), open.join(","))
}

struct State {
    out: Out,
    view: Retained<WKWebView>,
    /// To be read. Else it stays, in a window or for the app.
    reads: bool,
    /// The files the page is made of, when it is not a site.
    show: Option<Show>,
    reading: bool,
    tries: u8,
    page: Vec<u8>,
    /// What only has to stay alive.
    _held: (Retained<NSWindow>, Retained<Guide>),
}

thread_local!(static STATE: RefCell<Option<State>> = const { RefCell::new(None) });

/// Everything runs on the main thread. A call that comes from within another does nothing.
fn with<R>(f: impl FnOnce(&mut State) -> R) -> Option<R> {
    STATE.with(|s| s.try_borrow_mut().ok()?.as_mut().map(f))
}

pub fn run(ask: Ask, mut out: Out) -> ! {
    // Built for a trial, it may be tried unsigned.
    if !in_sandbox() && !cfg!(debug_assertions) {
        out.failed(Why::NoWebView)
    }
    let Some(main) = MainThreadMarker::new() else { out.failed(Why::Broken) };
    let app = NSApplication::sharedApplication(main);
    let (shows, reads, own) = (ask.title().is_some(), ask.reads(), ask.show.is_some());
    // A site is read neither in the Dock nor in front; a prototype has a window, still without an icon.
    app.setActivationPolicy(if shows { NSApplicationActivationPolicy::Accessory } else { NSApplicationActivationPolicy::Prohibited });

    // SAFETY: each method is called as its documentation says, on the main thread.
    unsafe {
        let settings = WKWebViewConfiguration::new(main);
        // Cookies and storage in memory, for this run.
        let data = WKWebsiteDataStore::nonPersistentDataStore(main);
        if !through_gate(&data, ask.gate) {
            out.failed(Why::NoWebView)
        }
        settings.setWebsiteDataStore(&data);
        settings.preferences().setJavaScriptCanOpenWindowsAutomatically(false);
        // A video may play, a sound may not until the person has clicked. A page of the app does as the app says.
        settings.setMediaTypesRequiringUserActionForPlayback(if ask.stays { WKAudiovisualMediaTypes::None } else { WKAudiovisualMediaTypes::Audio });
        let guide: Retained<Guide> = msg_send![Guide::alloc(main), init];
        if own {
            settings.setURLSchemeHandler_forURLScheme(Some(ProtocolObject::from_ref(&*guide)), &NSString::from_str(SCHEME))
        }
        // As Safari does: without it, some sites take this for an app and show something else.
        settings.setApplicationNameForUserAgent(Some(&NSString::from_str("Version/26.0 Safari/605.1.15")));
        let before = ask.before();
        let before = WKUserScript::initWithSource_injectionTime_forMainFrameOnly(WKUserScript::alloc(main), &NSString::from_str(&before), WKUserScriptInjectionTime::AtDocumentStart, false);
        settings.userContentController().addUserScript(&before);

        let size = NSRect::new(NSPoint::new(0.0, 0.0), NSSize::new(f64::from(ask.width), f64::from(ask.height)));
        let view = WKWebView::initWithFrame_configuration(WKWebView::alloc(main), size, &settings);
        let style = if shows { NSWindowStyleMask::Titled | NSWindowStyleMask::Closable | NSWindowStyleMask::Resizable | NSWindowStyleMask::Miniaturizable } else { NSWindowStyleMask::Borderless };
        let window = NSWindow::initWithContentRect_styleMask_backing_defer(NSWindow::alloc(main), size, style, NSBackingStoreType::Buffered, false);
        window.setReleasedWhenClosed(false);
        window.setContentView(Some(&view));
        if let Some(t) = ask.title() {
            window.setTitle(&NSString::from_str(t));
            window.setDelegate(Some(ProtocolObject::from_ref(&*guide)));
            window.center();
            window.makeKeyAndOrderFront(None);
            app.activate()
        } else {
            // Behind everything, under the desktop's own picture. A page nobody sees stops moving, so the
            // view is told not to look.
            if view.respondsToSelector(sel!(_setWindowOcclusionDetectionEnabled:)) {
                let _: () = msg_send![&view, _setWindowOcclusionDetectionEnabled: false];
            }
            window.setIgnoresMouseEvents(true);
            // Lower than `kCGDesktopWindowLevel`.
            window.setLevel(i32::MIN as isize + 10);
            window.orderFrontRegardless()
        }

        view.setNavigationDelegate(Some(ProtocolObject::from_ref(&*guide)));
        STATE.with(|s| *s.borrow_mut() = Some(State { out, view: view.clone(), reads, show: ask.show, reading: false, tries: 0, page: Vec::new(), _held: (window, guide) }));

        every(0.2, true, || {
            with(|s| {
                if !s.reading && s.reads {
                    s.out.progress((s.view.estimatedProgress() * 60.0) as u8)
                }
            });
        });
        if reads {
            every(LOADING.as_secs_f64(), false, read)
        }
        let Some(url) = NSURL::URLWithString(&NSString::from_str(&ask.address)) else {
            with(|s| s.out.failed(Why::Address));
            leave()
        };
        // Nothing is opened before the rules are there, nor without them.
        let ruled = RcBlock::new(move |rules: *mut WKContentRuleList, _: *mut NSError| match rules.as_ref() {
            Some(rules) => {
                settings.userContentController().addContentRuleList(rules);
                view.loadRequest(&NSURLRequest::requestWithURL(&url));
            }
            None => drop(with(|s| s.out.failed(Why::NoWebView))),
        });
        // Kept by the system from one run to the next, so the usual ones keep their own name.
        let name = if super::OWN_SITE.get().is_some() { "own" } else { "inward" };
        match WKContentRuleListStore::defaultStore(main) {
            Some(store) => store.compileContentRuleListForIdentifier_encodedContentRuleList_completionHandler(Some(&NSString::from_str(name)), Some(&NSString::from_str(&rules(&ask.address))), Some(&ruled)),
            None => drop(with(|s| s.out.failed(Why::NoWebView))),
        }
    }
    app.run();
    leave()
}

fn in_sandbox() -> bool {
    // SAFETY: `sandbox_check` takes a process, no operation and no filter: is it in a sandbox at all?
    unsafe {
        let f = libc::dlsym(libc::RTLD_DEFAULT, c"sandbox_check".as_ptr());
        if f.is_null() {
            return false;
        }
        let check: unsafe extern "C" fn(libc::pid_t, *const c_char, c_int, ...) -> c_int = std::mem::transmute::<*mut c_void, _>(f);
        check(libc::getpid(), null(), 0) != 0
    }
}

/// Sends all the view's traffic through the gate. False before macOS 14, which cannot.
unsafe fn through_gate(data: &WKWebsiteDataStore, port: u16) -> bool {
    if !data.respondsToSelector(sel!(setProxyConfigurations:)) {
        return false;
    }
    let port = CString::new(port.to_string()).unwrap_or_default();
    // SAFETY: the three objects are Objective-C ones, given to us to release.
    unsafe {
        let gate = nw_endpoint_create_host(c"127.0.0.1".as_ptr(), port.as_ptr());
        if gate.is_null() {
            return false;
        }
        let config = nw_proxy_config_create_http_connect(gate, std::ptr::null_mut());
        let Some(config) = Retained::from_raw(config) else { return false };
        // Closed, not around it, when the gate does not answer.
        nw_proxy_config_set_failover_allowed(Retained::as_ptr(&config).cast_mut(), false);
        let all = NSArray::from_retained_slice(&[config]);
        let _: () = msg_send![data, setProxyConfigurations: &*all];
    }
    true
}

fn every(seconds: f64, again: bool, f: impl Fn() + 'static) {
    let block = RcBlock::new(move |_: NonNull<NSTimer>| f());
    // SAFETY: the block runs on this thread, that of the run loop.
    unsafe { NSTimer::scheduledTimerWithTimeInterval_repeats_block(seconds, again, &block) };
}

fn read() {
    let Some(Some((view, own))) = with(|s| (!std::mem::replace(&mut s.reading, true)).then(|| (s.view.clone(), s.show.is_some()))) else { return };
    call(&view, &reader(own), |page| have_page(page.unwrap_or_default().into_bytes()))
}

/// Runs a script in our world, out of the page's sight, and gives the words it returns.
fn call(view: &WKWebView, script: &str, then: impl Fn(Option<String>) + 'static) {
    let done = RcBlock::new(move |value: *mut AnyObject, _: *mut NSError| {
        // SAFETY: null, or an object that lives during the call.
        then(unsafe { value.as_ref() }.and_then(|v| v.downcast_ref::<NSString>()).map(|s| s.to_string()))
    });
    // SAFETY: on the main thread, with no arguments for the script.
    unsafe {
        let world = WKContentWorld::worldWithName(&NSString::from_str(WORLD), view.mtm());
        view.callAsyncJavaScript_arguments_inFrame_inContentWorld_completionHandler(&NSString::from_str(script), None, None, &world, Some(&done))
    }
}

fn have_page(page: Vec<u8>) {
    if page.is_empty() {
        // The page went elsewhere while it was read. What comes now is read instead.
        with(|s| {
            s.tries += 1;
            s.reading = false;
            if s.tries > 3 {
                s.out.failed(Why::Broken)
            }
        });
        return every(3.0, false, read);
    }
    let view = with(|s| {
        if s.show.is_some() {
            s.out.page(&page)
        }
        s.page = page;
        s.out.progress(85);
        s.view.clone()
    });
    let done = RcBlock::new(|archive: *mut NSData, _: *mut NSError| {
        let next = with(|s| {
            // SAFETY: null, or an archive that lives during the call.
            let have = unsafe { archive.as_ref() }.map(|a| files(a, &mut s.out)).unwrap_or_default();
            s.out.progress(95);
            (s.view.clone(), have)
        });
        let Some((view, have)) = next else { return };
        let script = format!("const have = new Set({});\n{MORE}", serde_json::Value::from(have));
        call(&view, &script, |more| {
            with(|s| {
                for (address, kind, bytes) in more.iter().flat_map(|m| serde_json::from_str::<Vec<(String, String, String)>>(m)).flatten() {
                    let bytes = NSData::initWithBase64EncodedString_options(NSData::alloc(), &NSString::from_str(&bytes), NSDataBase64DecodingOptions(0));
                    if let Some(b) = bytes
                        && useful(&kind)
                    {
                        s.out.file(&address, &kind, &b.to_vec())
                    }
                }
                let page = std::mem::take(&mut s.page);
                s.out.page(&page)
            });
        })
    });
    if let Some(view) = view {
        // SAFETY: on the main thread.
        unsafe { view.createWebArchiveDataWithCompletionHandler(&done) }
    }
}

/// The files of a web archive, a property list: `WebSubresources`, each with its address, type, bytes.
/// Gives the addresses of those it held.
fn files(archive: &NSData, out: &mut Out) -> Vec<String> {
    // SAFETY: read as a property list, whose objects are looked at with their class checked.
    let list = unsafe { NSPropertyListSerialization::propertyListWithData_options_format_error(archive, NSPropertyListMutabilityOptions(0), std::ptr::null_mut()) };
    let mut had = Vec::new();
    let Ok(list) = list else { return had };
    let get = |d: &AnyObject, key: &str| -> Option<Retained<AnyObject>> { d.downcast_ref::<NSDictionary>()?.objectForKey(NSString::from_str(key).as_ref()) };
    let Some(all) = get(&list, "WebSubresources") else { return had };
    let Some(all) = all.downcast_ref::<NSArray>() else { return had };
    for f in all.iter().take(kalka_live::wire::MOST_FILES) {
        let word = |key| get(&f, key).and_then(|v| v.downcast_ref::<NSString>().map(|s| s.to_string()));
        let (Some(address), Some(kind), Some(bytes)) = (word("WebResourceURL"), word("WebResourceMIMEType"), get(&f, "WebResourceData")) else { continue };
        if let Some(b) = bytes.downcast_ref::<NSData>()
            && useful(&kind)
            && !address.starts_with("data:")
        {
            out.file(&address, &kind, &b.to_vec())
        }
        had.push(address)
    }
    had
}

fn failed() {
    // A page that goes elsewhere before it is there fails too, and the next one follows at once.
    every(1.5, false, || {
        with(|s| {
            // SAFETY: on the main thread.
            if !s.reading && !unsafe { s.view.isLoading() } {
                s.out.failed(Why::Unreachable)
            }
        });
    })
}

define_class!(
    // SAFETY: NSObject asks nothing of its subclasses, and this one holds nothing.
    #[unsafe(super(NSObject))]
    #[thread_kind = MainThreadOnly]
    #[name = "KalkaPageGuide"]
    struct Guide;

    unsafe impl NSObjectProtocol for Guide {}

    unsafe impl WKNavigationDelegate for Guide {
        #[unsafe(method(webView:decidePolicyForNavigationAction:decisionHandler:))]
        fn goes(&self, _: &WKWebView, action: &WKNavigationAction, answer: &DynBlock<dyn Fn(WKNavigationActionPolicy)>) {
            // SAFETY: both are read on the main thread, during the call.
            let good = unsafe {
                // Without a frame to go to, it is a new window.
                let show = with(|s| s.show.is_some()).unwrap_or(false);
                let to = action.request().URL().and_then(|u| u.absoluteString()).map(|a| a.to_string());
                action.targetFrame().is_some_and(|f| to.is_some_and(|to| allowed(&to, show, !f.isMainFrame())))
            };
            answer.call((if good { WKNavigationActionPolicy::Allow } else { WKNavigationActionPolicy::Cancel },))
        }

        #[unsafe(method(webView:decidePolicyForNavigationResponse:decisionHandler:))]
        fn answers(&self, _: &WKWebView, response: &WKNavigationResponse, answer: &DynBlock<dyn Fn(WKNavigationResponsePolicy)>) {
            // What cannot be shown would be downloaded.
            // SAFETY: read on the main thread, during the call.
            let good = unsafe { response.canShowMIMEType() };
            answer.call((if good { WKNavigationResponsePolicy::Allow } else { WKNavigationResponsePolicy::Cancel },))
        }

        #[unsafe(method(webView:didFinishNavigation:))]
        fn finished(&self, _: &WKWebView, _: Option<&WKNavigation>) {
            if with(|s| (!s.reads).then(|| s.out.shown())) == Some(None) {
                read()
            }
        }

        #[unsafe(method(webView:didFailProvisionalNavigation:withError:))]
        fn failed_early(&self, _: &WKWebView, _: Option<&WKNavigation>, _: &NSError) {
            failed()
        }

        #[unsafe(method(webView:didFailNavigation:withError:))]
        fn failed_late(&self, _: &WKWebView, _: Option<&WKNavigation>, _: &NSError) {
            failed()
        }

        #[unsafe(method(webViewWebContentProcessDidTerminate:))]
        fn crashed(&self, _: &WKWebView) {
            with(|s| s.out.failed(Why::Broken));
        }
    }

    unsafe impl WKURLSchemeHandler for Guide {
        /// A file of the prototype. It is given whole, at once, so there is never anything to stop.
        #[unsafe(method(webView:startURLSchemeTask:))]
        fn own_file(&self, _: &WKWebView, task: &ProtocolObject<dyn WKURLSchemeTask>) {
            // SAFETY: the task is alive during the call and told each thing once, in order.
            unsafe {
                let Some(url) = task.request().URL() else { return };
                let address = url.absoluteString().map(|a| a.to_string()).unwrap_or_default();
                let file = with(|s| s.show.as_ref()?.file(&address).map(|f| (f.1.clone(), NSData::with_bytes(&f.2)))).flatten();
                match file {
                    Some((kind, bytes)) => {
                        let text = kind.starts_with("text/").then(|| NSString::from_str("utf-8"));
                        let r = NSURLResponse::initWithURL_MIMEType_expectedContentLength_textEncodingName(NSURLResponse::alloc(), &url, Some(&NSString::from_str(&kind)), bytes.length() as isize, text.as_deref());
                        task.didReceiveResponse(&r);
                        task.didReceiveData(&bytes);
                        task.didFinish()
                    }
                    // -1100: `NSURLErrorFileDoesNotExist`.
                    None => task.didFailWithError(&NSError::errorWithDomain_code_userInfo(&NSString::from_str("NSURLErrorDomain"), -1100, None)),
                }
            }
        }

        #[unsafe(method(webView:stopURLSchemeTask:))]
        fn stop(&self, _: &WKWebView, _: &ProtocolObject<dyn WKURLSchemeTask>) {}
    }

    unsafe impl NSWindowDelegate for Guide {
        #[unsafe(method(windowWillClose:))]
        fn closed(&self, _: &NSNotification) {
            leave()
        }
    }
);
