// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Linux: WebKitGTK, from the system, looked up when the program starts. Built without its headers, so
//! that a computer that has none gets an answer rather than a program that does not start.
use super::{Ask, LOADING, Out, SCHEME, Show, WORLD, allowed, leave, reader, useful};
use kalka_live::Why;
use std::cell::RefCell;
use std::ffi::{CStr, CString, c_char, c_int, c_uint, c_void};
use std::ptr::{null, null_mut};

/// A GObject, a GError, anything the libraries hold.
type Any = *mut c_void;
type Done = extern "C" fn(Any, Any, Any);

macro_rules! library {
    ($(fn $name:ident($($t:ty),*) $(-> $r:ty)?;)*) => {
        #[allow(non_snake_case)]
        struct Library { $($name: unsafe extern "C" fn($($t),*) $(-> $r)?,)* }
        impl Library {
            /// The functions used here, or None when one is missing.
            fn open() -> Option<Library> {
                // SAFETY: the names are those of the libraries' documentation, with their types.
                unsafe {
                    if libc::dlopen(c"libwebkit2gtk-4.1.so.0".as_ptr(), libc::RTLD_NOW | libc::RTLD_GLOBAL).is_null() {
                        return None;
                    }
                    Some(Library { $($name: {
                        let f = libc::dlsym(libc::RTLD_DEFAULT, concat!(stringify!($name), "\0").as_ptr().cast());
                        if f.is_null() { return None; }
                        std::mem::transmute::<Any, unsafe extern "C" fn($($t),*) $(-> $r)?>(f)
                    },)* })
                }
            }
        }
    };
}

library! {
    fn gdk_set_allowed_backends(*const c_char);
    fn gtk_window_move(Any, c_int, c_int);
    fn gtk_init_check(*mut c_int, *mut c_void) -> c_int;
    fn gtk_main();
    fn gtk_offscreen_window_new() -> Any;
    fn gtk_window_new(c_int) -> Any;
    fn gtk_window_set_title(Any, *const c_char);
    fn gtk_window_present(Any);
    fn gtk_window_set_default_size(Any, c_int, c_int);
    fn gtk_container_add(Any, Any);
    fn gtk_widget_set_size_request(Any, c_int, c_int);
    fn gtk_widget_show_all(Any);
    fn g_signal_connect_data(Any, *const c_char, *const c_void, Any, Any, c_int) -> u64;
    fn g_timeout_add(c_uint, extern "C" fn(Any) -> c_int, Any) -> c_uint;
    fn g_object_ref(Any) -> Any;
    fn g_object_unref(Any);
    fn g_free(Any);
    fn webkit_website_data_manager_new_ephemeral() -> Any;
    fn webkit_website_data_manager_set_network_proxy_settings(Any, c_int, Any);
    fn webkit_network_proxy_settings_new(*const c_char, *const *const c_char) -> Any;
    fn webkit_web_context_new_with_website_data_manager(Any) -> Any;
    fn webkit_web_context_set_sandbox_enabled(Any, c_int);
    fn webkit_web_context_add_path_to_sandbox(Any, *const c_char, c_int);
    fn webkit_web_context_register_uri_scheme(Any, *const c_char, extern "C" fn(Any, Any), Any, Any);
    fn webkit_web_context_get_security_manager(Any) -> Any;
    fn webkit_security_manager_register_uri_scheme_as_secure(Any, *const c_char);
    fn webkit_security_manager_register_uri_scheme_as_cors_enabled(Any, *const c_char);
    fn webkit_uri_scheme_request_get_uri(Any) -> *const c_char;
    fn webkit_uri_scheme_request_finish(Any, Any, i64, *const c_char);
    fn webkit_uri_scheme_request_finish_error(Any, Any);
    fn g_error_new_literal(c_uint, c_int, *const c_char) -> Any;
    fn g_error_free(Any);
    fn g_quark_from_static_string(*const c_char) -> c_uint;
    fn g_bytes_new(*const u8, usize) -> Any;
    fn g_bytes_unref(Any);
    fn g_memory_input_stream_new_from_bytes(Any) -> Any;
    fn webkit_web_view_new_with_context(Any) -> Any;
    fn webkit_web_view_get_settings(Any) -> Any;
    fn webkit_settings_set_enable_webrtc(Any, c_int);
    fn webkit_settings_set_enable_media_stream(Any, c_int);
    fn webkit_settings_set_enable_webgl(Any, c_int);
    fn webkit_settings_set_enable_page_cache(Any, c_int);
    fn webkit_settings_set_allow_modal_dialogs(Any, c_int);
    fn webkit_settings_set_allow_file_access_from_file_urls(Any, c_int);
    fn webkit_settings_set_javascript_can_open_windows_automatically(Any, c_int);
    fn webkit_settings_set_media_playback_requires_user_gesture(Any, c_int);
    fn webkit_settings_set_enable_smooth_scrolling(Any, c_int);
    fn webkit_web_view_get_user_content_manager(Any) -> Any;
    fn webkit_web_view_set_is_muted(Any, c_int);
    fn webkit_user_content_manager_add_script(Any, Any);
    fn webkit_user_script_new(*const c_char, c_int, c_int, *const *const c_char, *const *const c_char) -> Any;
    fn webkit_web_view_load_uri(Any, *const c_char);
    fn webkit_web_view_get_estimated_load_progress(Any) -> f64;
    fn webkit_web_view_call_async_javascript_function(Any, *const c_char, isize, Any, *const c_char, *const c_char, Any, Option<Done>, Any);
    fn webkit_web_view_call_async_javascript_function_finish(Any, Any, *mut Any) -> Any;
    fn webkit_web_resource_get_uri(Any) -> *const c_char;
    fn webkit_web_resource_get_response(Any) -> Any;
    fn webkit_web_resource_get_data(Any, Any, Option<Done>, Any);
    fn webkit_web_resource_get_data_finish(Any, Any, *mut usize, *mut Any) -> *mut u8;
    fn webkit_uri_response_get_mime_type(Any) -> *const c_char;
    fn webkit_uri_request_get_uri(Any) -> *const c_char;
    fn webkit_navigation_action_get_request(Any) -> Any;
    fn webkit_navigation_policy_decision_get_navigation_action(Any) -> Any;
    fn webkit_response_policy_decision_is_main_frame_main_resource(Any) -> c_int;
    fn webkit_response_policy_decision_get_request(Any) -> Any;
    fn webkit_response_policy_decision_is_mime_type_supported(Any) -> c_int;
    fn webkit_policy_decision_ignore(Any);
    fn webkit_policy_decision_use(Any);
    fn webkit_policy_decision_use_with_policies(Any, Any);
    fn webkit_website_policies_new_with_policies() -> Any;
    fn webkit_permission_request_deny(Any);
    fn webkit_authentication_request_cancel(Any);
    fn webkit_download_cancel(Any);
    fn jsc_value_is_string(Any) -> c_int;
    fn jsc_value_to_string_as_bytes(Any) -> Any;
    fn g_bytes_get_data(Any, *mut usize) -> *const u8;
}

struct State {
    g: &'static Library,
    out: Out,
    view: Any,
    /// The prototype in the window, if this is one.
    /// To be read. Else it stays, in a window or for the app.
    reads: bool,
    show: Option<Show>,
    /// The page is being read: later loads are of its frames, or of scripts that go elsewhere.
    reading: bool,
    tries: u8,
    files: Vec<Any>,
    page: Vec<u8>,
}

thread_local!(static STATE: RefCell<Option<State>> = const { RefCell::new(None) });

/// Everything runs on the thread of `gtk_main`, one call at a time. A call that comes from within
/// another, as when the web view answers at once, finds the state taken and does nothing.
fn with<R>(f: impl FnOnce(&mut State) -> R) -> Option<R> {
    STATE.with(|s| s.try_borrow_mut().ok()?.as_mut().map(f))
}

pub fn run(ask: Ask, mut out: Out) -> ! {
    let Some(g) = Library::open() else { out.failed(Why::NoWebView) };
    let g: &'static Library = Box::leak(Box::new(g));
    let (shows, reads) = (ask.title().is_some(), ask.reads());
    let Ok(address) = CString::new(ask.address.as_str()) else { out.failed(Why::Address) };
    let (before, gate) = (c(&ask.before()), c(&format!("http://127.0.0.1:{}", ask.gate)));
    // SAFETY: each function is called as its documentation says, on this thread alone, and objects live
    // until the program ends.
    unsafe {
        if ask.stays {
            // Wayland has no place out of the screens, X11 has: through its stand-in when there is one.
            (g.gdk_set_allowed_backends)(c"x11,*".as_ptr())
        }
        if (g.gtk_init_check)(null_mut(), null_mut()) == 0 {
            out.failed(Why::NoWebView)
        }
        let data = (g.webkit_website_data_manager_new_ephemeral)();
        // 2: this proxy, and no host that goes around it.
        (g.webkit_website_data_manager_set_network_proxy_settings)(data, 2, (g.webkit_network_proxy_settings_new)(gate.as_ptr(), null()));
        let context = (g.webkit_web_context_new_with_website_data_manager)(data);
        // Without the sandbox a page does not open at all: the web view ends its program, see `crashed`.
        (g.webkit_web_context_set_sandbox_enabled)(context, 1);
        if ask.stays {
            // Only links: on Debian and Ubuntu, a library the decoder of H.264 needs is found through them.
            (g.webkit_web_context_add_path_to_sandbox)(context, c"/etc/alternatives".as_ptr(), 1)
        }
        let scheme = c(SCHEME);
        if ask.show.is_some() {
            (g.webkit_web_context_register_uri_scheme)(context, scheme.as_ptr(), own_file, null_mut(), null_mut());
            // As a site over https: modules, storage and the like work.
            let rules = (g.webkit_web_context_get_security_manager)(context);
            (g.webkit_security_manager_register_uri_scheme_as_secure)(rules, scheme.as_ptr());
            (g.webkit_security_manager_register_uri_scheme_as_cors_enabled)(rules, scheme.as_ptr());
        }
        let view = (g.webkit_web_view_new_with_context)(context);
        let settings = (g.webkit_web_view_get_settings)(view);
        (g.webkit_settings_set_enable_webrtc)(settings, 0);
        (g.webkit_settings_set_enable_media_stream)(settings, 0);
        (g.webkit_settings_set_enable_webgl)(settings, 1);
        (g.webkit_settings_set_enable_page_cache)(settings, 0);
        (g.webkit_settings_set_allow_modal_dialogs)(settings, 0);
        (g.webkit_settings_set_allow_file_access_from_file_urls)(settings, 0);
        (g.webkit_settings_set_javascript_can_open_windows_automatically)(settings, 0);
        (g.webkit_settings_set_media_playback_requires_user_gesture)(settings, 0);
        (g.webkit_settings_set_enable_smooth_scrolling)(settings, 0);
        (g.webkit_web_view_set_is_muted)(view, reads.into());
        // In every frame, before anything else.
        (g.webkit_user_content_manager_add_script)((g.webkit_web_view_get_user_content_manager)(view), (g.webkit_user_script_new)(before.as_ptr(), 0, 0, null(), null()));

        let on = |what: Any, name: &CStr, f: *const c_void| {
            (g.g_signal_connect_data)(what, name.as_ptr(), f, null_mut(), null_mut(), 0);
        };
        on(view, c"load-changed", loaded as *const c_void);
        on(view, c"load-failed", failed as *const c_void);
        on(view, c"load-failed-with-tls-errors", failed_tls as *const c_void);
        if reads {
            on(view, c"notify::estimated-load-progress", progress as *const c_void);
        }
        on(view, c"web-process-terminated", crashed as *const c_void);
        on(view, c"resource-load-started", resource as *const c_void);
        on(view, c"decide-policy", decide as *const c_void);
        on(view, c"permission-request", permission as *const c_void);
        on(view, c"authenticate", authenticate as *const c_void);
        on(context, c"download-started", download as *const c_void);
        // Boxes and windows a page may ask for. Saying it is done is enough for none to show.
        for name in [c"script-dialog", c"run-file-chooser", c"print", c"enter-fullscreen", c"context-menu"] {
            on(view, name, nothing_shows as *const c_void)
        }

        let window = match (shows, reads) {
            (true, _) => (g.gtk_window_new)(0),
            (_, true) => (g.gtk_offscreen_window_new)(),
            // No video loads in a view that is in no real window. 1: one the desktop does not manage.
            _ => {
                let w = (g.gtk_window_new)(1);
                (g.gtk_window_move)(w, -32000, -32000);
                w
            }
        };
        (g.gtk_window_set_default_size)(window, ask.width, ask.height);
        (g.gtk_container_add)(window, view);
        match ask.title() {
            Some(t) => {
                (g.gtk_window_set_title)(window, c(t).as_ptr());
                on(window, c"destroy", closed as *const c_void)
            }
            None => {
                (g.gtk_widget_set_size_request)(view, ask.width, ask.height);
                if reads {
                    (g.g_timeout_add)(LOADING.as_millis() as c_uint, late, null_mut());
                }
            }
        }
        (g.gtk_widget_show_all)(window);
        if shows {
            (g.gtk_window_present)(window)
        }

        STATE.with(|s| *s.borrow_mut() = Some(State { g, out, view, reads, show: ask.show, reading: false, tries: 0, files: Vec::new(), page: Vec::new() }));
        (g.webkit_web_view_load_uri)(view, address.as_ptr());
        (g.gtk_main)();
    }
    leave()
}

fn c(s: &str) -> CString {
    CString::new(s.replace('\0', "")).unwrap_or_default()
}

/// # Safety
/// `s` is null or ends with a zero.
unsafe fn text(s: *const c_char) -> String {
    if s.is_null() { String::new() } else { unsafe { CStr::from_ptr(s) }.to_string_lossy().into_owned() }
}

extern "C" fn progress(view: Any, _: Any, _: Any) {
    with(|s| {
        // SAFETY: `view` is the web view that calls.
        let p = unsafe { (s.g.webkit_web_view_get_estimated_load_progress)(view) };
        s.out.progress((p * 60.0) as u8)
    });
}

extern "C" fn loaded(_: Any, event: c_int, _: Any) {
    const FINISHED: c_int = 3;
    if event == FINISHED && with(|s| (!s.reads).then(|| s.out.shown())) == Some(None) {
        read()
    }
}

extern "C" fn closed(_: Any, _: Any) {
    leave()
}

/// A file of the prototype.
extern "C" fn own_file(request: Any, _: Any) {
    with(|s| {
        let g = s.g;
        // SAFETY: the request is alive during the call; the bytes are copied, and what is made is released.
        unsafe {
            let address = text((g.webkit_uri_scheme_request_get_uri)(request));
            match s.show.as_ref().and_then(|s| s.file(&address)) {
                Some((_, kind, bytes)) => {
                    let b = (g.g_bytes_new)(bytes.as_ptr(), bytes.len());
                    let stream = (g.g_memory_input_stream_new_from_bytes)(b);
                    (g.webkit_uri_scheme_request_finish)(request, stream, bytes.len() as i64, c(kind).as_ptr());
                    (g.g_object_unref)(stream);
                    (g.g_bytes_unref)(b)
                }
                None => {
                    let e = (g.g_error_new_literal)((g.g_quark_from_static_string)(c"kalka-page".as_ptr()), 404, c"no such file".as_ptr());
                    (g.webkit_uri_scheme_request_finish_error)(request, e);
                    (g.g_error_free)(e)
                }
            }
        }
    });
}

extern "C" fn late(_: Any) -> c_int {
    read();
    0
}

fn read() {
    let Some((g, view, own)) = with(|s| (!std::mem::replace(&mut s.reading, true)).then_some((s.g, s.view, s.show.is_some()))).flatten() else { return };
    let (script, world) = (c(&reader(own)), c(WORLD));
    // SAFETY: the texts are copied before the call returns.
    unsafe { (g.webkit_web_view_call_async_javascript_function)(view, script.as_ptr(), -1, null_mut(), world.as_ptr(), null(), null_mut(), Some(have_page), null_mut()) }
}

extern "C" fn have_page(view: Any, result: Any, _: Any) {
    let Some(g) = with(|s| s.g) else { return };
    let mut page = Vec::new();
    // SAFETY: the result is of the call this answers; the value and the bytes are ours until released.
    unsafe {
        let v = (g.webkit_web_view_call_async_javascript_function_finish)(view, result, null_mut());
        if !v.is_null() && (g.jsc_value_is_string)(v) != 0 {
            let mut len = 0;
            let bytes = (g.jsc_value_to_string_as_bytes)(v);
            let at = (g.g_bytes_get_data)(bytes, &mut len);
            if !at.is_null() {
                page = std::slice::from_raw_parts(at, len).to_vec()
            }
        }
    }
    let again = with(|s| {
        if !page.is_empty() {
            s.page = page;
            s.out.progress(85);
            return false;
        }
        // The page went elsewhere while it was read. What comes now is read instead.
        s.tries += 1;
        s.reading = false;
        if s.tries > 3 {
            s.out.failed(Why::Broken)
        }
        true
    });
    if again == Some(true) {
        // SAFETY: as in `run`.
        unsafe { (g.g_timeout_add)(3000, late, null_mut()) };
        return;
    }
    next_file()
}

extern "C" fn resource(_: Any, resource: Any, _: Any, _: Any) {
    with(|s| {
        if s.reads && s.show.is_none() && s.files.len() < kalka_live::wire::MOST_FILES {
            // SAFETY: held until it is read in `have_file`.
            s.files.push(unsafe { (s.g.g_object_ref)(resource) })
        }
    });
}

/// Asks for the bytes of a file the page used, one after the other, then sends the page.
fn next_file() {
    loop {
        let Some((g, file)) = with(|s| (s.g, s.files.pop())) else { return };
        let Some(file) = file else {
            with(|s| {
                let page = std::mem::take(&mut s.page);
                s.out.page(&page)
            });
            return;
        };
        // SAFETY: `file` is a resource held since `resource`.
        unsafe {
            let response = (g.webkit_web_resource_get_response)(file);
            let kind = if response.is_null() { String::new() } else { text((g.webkit_uri_response_get_mime_type)(response)) };
            if useful(&kind) && !text((g.webkit_web_resource_get_uri)(file)).starts_with("data:") {
                return (g.webkit_web_resource_get_data)(file, null_mut(), Some(have_file), null_mut());
            }
            (g.g_object_unref)(file)
        }
    }
}

extern "C" fn have_file(file: Any, result: Any, _: Any) {
    let Some(g) = with(|s| s.g) else { return };
    // SAFETY: the bytes are ours until freed, and `file` until released.
    unsafe {
        let mut len = 0;
        let bytes = (g.webkit_web_resource_get_data_finish)(file, result, &mut len, null_mut());
        if !bytes.is_null() {
            let (address, kind) = (text((g.webkit_web_resource_get_uri)(file)), text((g.webkit_uri_response_get_mime_type)((g.webkit_web_resource_get_response)(file))));
            with(|s| s.out.file(&address, &kind, std::slice::from_raw_parts(bytes, len)));
            (g.g_free)(bytes.cast())
        }
        (g.g_object_unref)(file)
    }
    next_file()
}

extern "C" fn failed(_: Any, _: c_int, _: *const c_char, _: Any, _: Any) -> c_int {
    // A page that goes elsewhere before it is there fails too, and the next one follows at once.
    let g = with(|s| (!s.reading).then_some(s.g)).flatten();
    if let Some(g) = g {
        // SAFETY: as in `run`.
        unsafe { (g.g_timeout_add)(1500, gave_up, null_mut()) };
    }
    1
}

extern "C" fn gave_up(_: Any) -> c_int {
    with(|s| {
        // SAFETY: the view lives as long as the program.
        let on = unsafe { (s.g.webkit_web_view_get_estimated_load_progress)(s.view) };
        if !s.reading && (on == 0.0 || on == 1.0) {
            s.out.failed(Why::Unreachable)
        }
    });
    0
}

extern "C" fn failed_tls(_: Any, _: *const c_char, _: Any, _: c_int, _: Any) -> c_int {
    with(|s| s.out.failed(Why::Unreachable));
    1
}

extern "C" fn crashed(_: Any, _: c_int, _: Any) {
    with(|s| s.out.failed(Why::Broken));
}

extern "C" fn decide(_: Any, decision: Any, kind: c_int, _: Any) -> c_int {
    let Some((g, show, stays)) = with(|s| (s.g, s.show.is_some(), !s.reads && s.show.is_none())) else { return 0 };
    // SAFETY: the kind says what the decision is about, and so its type.
    unsafe {
        let good = match kind {
            // 0: a page or a frame goes somewhere. Which of the two is only said with the answer.
            0 => {
                let action = (g.webkit_navigation_policy_decision_get_navigation_action)(decision);
                allowed(&text((g.webkit_uri_request_get_uri)((g.webkit_navigation_action_get_request)(action))), show, true)
            }
            // 1: a new window.
            1 => false,
            // 2: something the web view cannot show would be downloaded.
            _ => {
                let main = (g.webkit_response_policy_decision_is_main_frame_main_resource)(decision) != 0;
                let from = text((g.webkit_uri_request_get_uri)((g.webkit_response_policy_decision_get_request)(decision)));
                (g.webkit_response_policy_decision_is_mime_type_supported)(decision) != 0 && (!main || allowed(&from, show, false))
            }
        };
        if good && stays {
            // Its sound plays without a click, which is said page by page. 0: `WEBKIT_AUTOPLAY_ALLOW`.
            let with_words: unsafe extern "C" fn(*const c_char, ...) -> Any = std::mem::transmute(g.webkit_website_policies_new_with_policies);
            let free = with_words(c"autoplay".as_ptr(), 0 as c_int, null::<c_char>());
            (g.webkit_policy_decision_use_with_policies)(decision, free);
            (g.g_object_unref)(free)
        } else if good { (g.webkit_policy_decision_use)(decision) } else { (g.webkit_policy_decision_ignore)(decision) }
    }
    1
}

extern "C" fn permission(_: Any, request: Any, _: Any) -> c_int {
    if let Some(g) = with(|s| s.g) {
        // SAFETY: the request is alive during the call.
        unsafe { (g.webkit_permission_request_deny)(request) }
    }
    1
}

extern "C" fn authenticate(_: Any, request: Any, _: Any) -> c_int {
    if let Some(g) = with(|s| s.g) {
        // SAFETY: the request is alive during the call.
        unsafe { (g.webkit_authentication_request_cancel)(request) }
    }
    1
}

extern "C" fn download(_: Any, download: Any, _: Any) {
    if let Some(g) = with(|s| s.g) {
        // SAFETY: the download is alive during the call.
        unsafe { (g.webkit_download_cancel)(download) }
    }
}

extern "C" fn nothing_shows(_: Any, _: Any, _: Any) -> c_int {
    1
}
