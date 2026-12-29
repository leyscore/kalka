// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Windows: WebView2, which comes with it. Its pages run in Chromium's own sandbox; its folder is the
//! run's, and a job ends every one of its programs with this one.
use super::{Ask, LOADING, OWN, Out, SCHEME, Show, WORLD, allowed, leave, reader, useful};
use kalka_live::{Why, wire};
use serde_json::{Value, json};
use std::cell::RefCell;
use std::fs::File;
use std::os::windows::io::FromRawHandle;
use webview2_com::Microsoft::Web::WebView2::Win32::*;
use webview2_com::*;
use windows::Win32::Foundation::*;
use windows::Win32::System::Com::{COINIT_APARTMENTTHREADED, CoInitializeEx};
use windows::Win32::System::Console::{GetStdHandle, STD_INPUT_HANDLE, STD_OUTPUT_HANDLE, SetStdHandle};
use windows::Win32::System::JobObjects::*;
use windows::Win32::System::LibraryLoader::GetModuleHandleW;
use windows::Win32::System::Threading::GetCurrentProcess;
use windows::Win32::UI::Shell::SHCreateMemStream;
use windows::Win32::UI::WindowsAndMessaging::*;
use windows::core::{BOOL, HSTRING, Interface, PWSTR, Result, w};

struct State {
    out: Out,
    view: ICoreWebView2,
    /// Dropped, it closes the view.
    controller: ICoreWebView2Controller,
    /// The prototype in the window, if this is one.
    /// To be read. Else it stays, in a window or for the app.
    reads: bool,
    show: Option<Show>,
    reading: bool,
    loading: bool,
    tries: u8,
    page: String,
    /// The page's files still to be asked for, last first: frame, address, type.
    files: Vec<(String, String, String)>,
}

thread_local!(static STATE: RefCell<Option<State>> = const { RefCell::new(None) });

/// Everything runs on the main thread. A call that comes from within another does nothing.
fn with<R>(f: impl FnOnce(&mut State) -> R) -> Option<R> {
    STATE.with(|s| s.try_borrow_mut().ok()?.as_mut().map(f))
}

/// The pipes with the app, kept from the programs the web view starts.
pub fn pipes() -> (File, File) {
    // SAFETY: the two handles are given by the app to this program alone.
    unsafe {
        let (Ok(from), Ok(to)) = (GetStdHandle(STD_INPUT_HANDLE), GetStdHandle(STD_OUTPUT_HANDLE)) else { leave() };
        for h in [from, to] {
            let _ = SetHandleInformation(h, HANDLE_FLAG_INHERIT.0, HANDLE_FLAGS(0));
        }
        let _ = SetStdHandle(STD_INPUT_HANDLE, HANDLE::default());
        let _ = SetStdHandle(STD_OUTPUT_HANDLE, HANDLE::default());
        (File::from_raw_handle(from.0), File::from_raw_handle(to.0))
    }
}

pub fn run(ask: Ask, out: Out) -> ! {
    // The view is made step by step, each in the answer to the one before: the pipe waits here.
    let waiting = std::rc::Rc::new(RefCell::new(Some(out)));
    // SAFETY: each function is called as its documentation says, on this thread, which runs messages.
    let started = unsafe { start(ask, waiting.clone()) };
    if started.is_err() {
        no_view(&waiting)
    }
    let mut m = MSG::default();
    // SAFETY: as above.
    unsafe {
        while GetMessageW(&mut m, None, 0, 0).0 > 0 {
            let _ = TranslateMessage(&m);
            DispatchMessageW(&m);
        }
    }
    leave()
}

type Waiting = std::rc::Rc<RefCell<Option<Out>>>;

fn no_view(waiting: &Waiting) {
    if let Some(mut out) = waiting.take() {
        out.failed(Why::NoWebView)
    }
}

unsafe fn start(ask: Ask, waiting: Waiting) -> Result<()> {
    unsafe {
        CoInitializeEx(None, COINIT_APARTMENTTHREADED).ok()?;
        together()?;
        let module = GetModuleHandleW(None)?;
        let window = match ask.title() {
            Some(t) => {
                let class = WNDCLASSW { lpfnWndProc: Some(window_says), hInstance: module.into(), lpszClassName: w!("KalkaPage"), hCursor: LoadCursorW(None, IDC_ARROW)?, ..Default::default() };
                RegisterClassW(&class);
                let mut r = RECT { left: 0, top: 0, right: ask.width, bottom: ask.height };
                AdjustWindowRectEx(&mut r, WS_OVERLAPPEDWINDOW, false, WINDOW_EX_STYLE(0))?;
                CreateWindowExW(WINDOW_EX_STYLE(0), w!("KalkaPage"), &HSTRING::from(t), WS_OVERLAPPEDWINDOW | WS_VISIBLE, CW_USEDEFAULT, CW_USEDEFAULT, r.right - r.left, r.bottom - r.top, None, None, Some(module.into()), None)?
            }
            None => {
                // Out of every screen, but shown: a page nobody could see stops moving.
                let w = CreateWindowExW(WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE, w!("STATIC"), w!(""), WS_POPUP, -32000, -32000, ask.width, ask.height, None, None, Some(module.into()), None)?;
                let _ = ShowWindow(w, SW_SHOWNOACTIVATE);
                w
            }
        };

        let options = CoreWebView2EnvironmentOptions::default();
        // `<-loopback>`: this computer's own addresses go through the gate too, which refuses them.
        options.set_additional_browser_arguments(format!(
            "--proxy-server=http://127.0.0.1:{} --proxy-bypass-list=<-loopback> --disable-quic --force-webrtc-ip-handling-policy=disable_non_proxied_udp --no-first-run --disable-background-networking --disable-backgrounding-occluded-windows --disable-renderer-backgrounding \
             --disable-features=CalculateNativeWinOcclusion{}",
            ask.gate,
            if ask.reads() {
                " --mute-audio --autoplay-policy=no-user-gesture-required"
            } else if ask.stays {
                // The app speaks plain `http` with it.
                ",HttpsUpgrades --autoplay-policy=no-user-gesture-required"
            } else {
                ""
            }
        ));
        if ask.show.is_some() {
            // As a site over https: modules, storage and the like work.
            let own = CoreWebView2CustomSchemeRegistration::new(SCHEME.into());
            own.set_treat_as_secure(true);
            own.set_has_authority_component(true);
            options.set_scheme_registrations(vec![Some(own.into())]);
        }
        let options: ICoreWebView2EnvironmentOptions = options.into();
        let folder = std::env::current_dir().map(|d| d.join("view")).unwrap_or_default();
        CreateCoreWebView2EnvironmentWithOptions(
            None,
            &HSTRING::from(folder.as_path()),
            &options,
            &CreateCoreWebView2EnvironmentCompletedHandler::create(Box::new(move |_, environment| {
                let Some(environment) = environment else {
                    no_view(&waiting);
                    return Ok(());
                };
                let e = environment.clone();
                environment.CreateCoreWebView2Controller(
                    window,
                    &CreateCoreWebView2ControllerCompletedHandler::create(Box::new(move |_, controller| {
                        let done = controller.ok_or(E_FAIL.into()).and_then(|c| have_view(ask, c, window, &e, &waiting));
                        if done.is_err() {
                            no_view(&waiting)
                        }
                        Ok(())
                    })),
                )
            })),
        )
    }
}

/// The programs of the web view end with this one, however it ends.
unsafe fn together() -> Result<()> {
    unsafe {
        let job = CreateJobObjectW(None, None)?;
        let mut limits = JOBOBJECT_EXTENDED_LIMIT_INFORMATION::default();
        limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
        SetInformationJobObject(job, JobObjectExtendedLimitInformation, (&raw const limits).cast(), size_of_val(&limits) as u32)?;
        // The handle stays open as long as the program.
        AssignProcessToJobObject(job, GetCurrentProcess())
    }
}

unsafe fn have_view(ask: Ask, controller: ICoreWebView2Controller, window: HWND, environment: &ICoreWebView2Environment, waiting: &Waiting) -> Result<()> {
    unsafe {
        let view = controller.CoreWebView2()?;
        let (shows, reads, own) = (ask.title().is_some(), ask.reads(), ask.show.is_some());
        let before = ask.before();
        if !shows {
            // CSS pixels, whatever the screen.
            let c: ICoreWebView2Controller3 = controller.cast()?;
            c.SetShouldDetectMonitorScaleChanges(false)?;
            c.SetRasterizationScale(1.0)?
        }
        let mut all = RECT { left: 0, top: 0, right: ask.width, bottom: ask.height };
        if shows {
            // In the pixels of the screen, which may be denser.
            GetClientRect(window, &mut all)?
        }
        controller.SetBounds(all)?;
        controller.SetIsVisible(true)?;

        let s = view.Settings()?;
        s.SetAreDefaultScriptDialogsEnabled(false)?;
        s.SetAreDefaultContextMenusEnabled(false)?;
        s.SetAreHostObjectsAllowed(false)?;
        s.SetIsWebMessageEnabled(false)?;
        s.SetAreDevToolsEnabled(false)?;

        let mut token = 0;
        let goes = |frame: bool| {
            NavigationStartingEventHandler::create(Box::new(move |_, args| {
                let Some(args) = args else { return Ok(()) };
                let mut to = PWSTR::null();
                args.Uri(&mut to)?;
                args.SetCancel(!allowed(&take_pwstr(to), own, frame))
            }))
        };
        view.add_NavigationStarting(&goes(false), &mut token)?;
        view.add_FrameNavigationStarting(&goes(true), &mut token)?;
        view.add_NavigationStarting(
            &NavigationStartingEventHandler::create(Box::new(|_, _| {
                with(|s| s.loading = true);
                Ok(())
            })),
            &mut token,
        )?;
        view.add_NavigationCompleted(
            &NavigationCompletedEventHandler::create(Box::new(|_, args| {
                let Some(args) = args else { return Ok(()) };
                if with(|s| {
                    s.loading = false;
                    (!s.reads).then(|| s.out.shown())
                }) != Some(None)
                {
                    return Ok(());
                }
                let mut good = BOOL(0);
                args.IsSuccess(&mut good)?;
                // A page that comes with an error of its own, as "not found", is still a page.
                let mut status = 0;
                if let Ok(a) = args.cast::<ICoreWebView2NavigationCompletedEventArgs2>() {
                    a.HttpStatusCode(&mut status)?
                }
                if good.as_bool() || status > 0 { read() } else { after(1500, gave_up) }
                Ok(())
            })),
            &mut token,
        )?;
        view.add_NewWindowRequested(&NewWindowRequestedEventHandler::create(Box::new(|_, args| args.map_or(Ok(()), |a| a.SetHandled(true)))), &mut token)?;
        view.add_PermissionRequested(&PermissionRequestedEventHandler::create(Box::new(|_, args| args.map_or(Ok(()), |a| a.SetState(COREWEBVIEW2_PERMISSION_STATE_DENY)))), &mut token)?;
        view.add_ProcessFailed(
            &ProcessFailedEventHandler::create(Box::new(|_, args| {
                let mut kind = COREWEBVIEW2_PROCESS_FAILED_KIND::default();
                if let Some(a) = args {
                    a.ProcessFailedKind(&mut kind)?
                }
                // The others, as the one that draws, are started again.
                if matches!(kind, COREWEBVIEW2_PROCESS_FAILED_KIND_BROWSER_PROCESS_EXITED | COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_EXITED) {
                    with(|s| s.out.failed(Why::Broken));
                }
                Ok(())
            })),
            &mut token,
        )?;
        view.cast::<ICoreWebView2_4>()?.add_DownloadStarting(
            &DownloadStartingEventHandler::create(Box::new(|_, args| {
                args.map_or(Ok(()), |a| {
                    a.SetCancel(true)?;
                    a.SetHandled(true)
                })
            })),
            &mut token,
        )?;
        view.cast::<ICoreWebView2_10>()?.add_BasicAuthenticationRequested(&BasicAuthenticationRequestedEventHandler::create(Box::new(|_, args| args.map_or(Ok(()), |a| a.SetCancel(true)))), &mut token)?;
        // `mailto:` and the like would start another program.
        view.cast::<ICoreWebView2_18>()?.add_LaunchingExternalUriScheme(&LaunchingExternalUriSchemeEventHandler::create(Box::new(|_, args| args.map_or(Ok(()), |a| a.SetCancel(true)))), &mut token)?;

        if own {
            view.AddWebResourceRequestedFilter(&HSTRING::from(format!("{OWN}*")), COREWEBVIEW2_WEB_RESOURCE_CONTEXT_ALL)?;
            let e = environment.clone();
            view.add_WebResourceRequested(&WebResourceRequestedEventHandler::create(Box::new(move |_, args| args.map_or(Ok(()), |a| own_file(&e, &a)))), &mut token)?
        }

        let Some(out) = waiting.take() else { return Ok(()) };
        STATE.with(|s| *s.borrow_mut() = Some(State { out, view: view.clone(), controller, reads, show: ask.show, reading: false, loading: true, tries: 0, page: String::new(), files: Vec::new() }));
        // The page is only asked for once the script that comes before it is in place.
        let address = HSTRING::from(&ask.address);
        let v = view.clone();
        let ready = AddScriptToExecuteOnDocumentCreatedCompletedHandler::create(Box::new(move |added, _| {
            added?;
            call("Page.enable", json!({}), move |_| {
                if v.Navigate(&address).is_err() {
                    with(|s| s.out.failed(Why::Address));
                }
            });
            Ok(())
        }));
        if view.AddScriptToExecuteOnDocumentCreated(&HSTRING::from(before), &ready).is_err() {
            with(|s| s.out.failed(Why::Broken));
        }
    }
    if with(|s| s.reads) == Some(true) {
        after(LOADING.as_millis() as u32, read)
    }
    Ok(())
}

/// The window of a prototype: the view fills it, and the program ends with it.
unsafe extern "system" fn window_says(window: HWND, what: u32, w: WPARAM, l: LPARAM) -> LRESULT {
    match what {
        WM_SIZE => {
            let mut r = RECT::default();
            // SAFETY: a window of this thread.
            if unsafe { GetClientRect(window, &mut r) }.is_ok()
                && let Some(c) = with(|s| s.controller.clone())
            {
                // SAFETY: on the main thread.
                let _ = unsafe { c.SetBounds(r) };
            }
        }
        WM_DESTROY => leave(),
        _ => {}
    }
    // SAFETY: what the system gave, given back.
    unsafe { DefWindowProcW(window, what, w, l) }
}

/// A file of the prototype.
fn own_file(environment: &ICoreWebView2Environment, args: &ICoreWebView2WebResourceRequestedEventArgs) -> Result<()> {
    // SAFETY: on the main thread; the bytes are copied by `SHCreateMemStream`.
    unsafe {
        let mut address = PWSTR::null();
        args.Request()?.Uri(&mut address)?;
        let address = take_pwstr(address);
        let file = with(|s| s.show.as_ref()?.file(&address).map(|f| (format!("Content-Type: {}", f.1), SHCreateMemStream(Some(&f.2))))).flatten();
        let response = match file {
            Some((head, bytes)) => environment.CreateWebResourceResponse(bytes.as_ref(), 200, w!("OK"), &HSTRING::from(head))?,
            None => environment.CreateWebResourceResponse(None, 404, w!("Not Found"), w!(""))?,
        };
        args.SetResponse(&response)
    }
}

/// Asks something of the browser with its tools' protocol. An answer that is an error is `Null`.
fn call(what: &str, with_what: Value, then: impl FnOnce(Value) + 'static) {
    let Some(view) = with(|s| s.view.clone()) else { return };
    let done = CallDevToolsProtocolMethodCompletedHandler::create(Box::new(move |good, answer| {
        then(if good.is_ok() { serde_json::from_str(&answer).unwrap_or(Value::Null) } else { Value::Null });
        Ok(())
    }));
    // SAFETY: on the main thread; the texts are copied before the call returns.
    if unsafe { view.CallDevToolsProtocolMethod(&HSTRING::from(what), &HSTRING::from(with_what.to_string()), &done) }.is_err() {
        with(|s| s.out.failed(Why::Broken));
    }
}

type Timers = Vec<(usize, fn())>;
thread_local!(static LATER: RefCell<Timers> = const { RefCell::new(Vec::new()) });

fn after(milliseconds: u32, f: fn()) {
    unsafe extern "system" fn ring(_: HWND, _: u32, id: usize, _: u32) {
        // SAFETY: a timer of this thread.
        let _ = unsafe { KillTimer(None, id) };
        let f = LATER.with(|l| {
            let mut l = l.borrow_mut();
            l.iter().position(|t| t.0 == id).map(|i| l.swap_remove(i).1)
        });
        if let Some(f) = f {
            f()
        }
    }
    // SAFETY: `ring` is called by the messages of this thread.
    let id = unsafe { SetTimer(None, 0, milliseconds, Some(ring)) };
    LATER.with(|l| l.borrow_mut().push((id, f)))
}

fn gave_up() {
    with(|s| {
        if !s.reading && !s.loading {
            s.out.failed(Why::Unreachable)
        }
    });
}

fn read() {
    if with(|s| std::mem::replace(&mut s.reading, true)) != Some(false) {
        return;
    }
    let own = with(|s| {
        s.out.progress(60);
        s.show.is_some()
    }) == Some(true);
    call("Page.getFrameTree", json!({}), move |tree| {
        let frame = tree["frameTree"]["frame"]["id"].clone();
        call("Page.createIsolatedWorld", json!({ "frameId": frame, "worldName": WORLD }), move |world| {
            let script = format!("(async () => {{{}\n}})()", reader(own));
            call("Runtime.evaluate", json!({ "expression": script, "contextId": world["executionContextId"], "awaitPromise": true, "returnByValue": true }), |answer| have_page(answer["result"]["value"].as_str().unwrap_or("")));
        });
    });
}

fn have_page(page: &str) {
    if page.is_empty() {
        // The page went elsewhere while it was read. What comes now is read instead.
        with(|s| {
            s.tries += 1;
            s.reading = false;
            if s.tries > 3 {
                s.out.failed(Why::Broken)
            }
        });
        return after(3000, read);
    }
    with(|s| {
        if s.show.is_some() {
            s.out.page(page.as_bytes())
        }
        s.page = page.to_string();
        s.out.progress(85)
    });
    call("Page.getResourceTree", json!({}), |tree| {
        let mut files = Vec::new();
        list(&tree["frameTree"], &mut files);
        files.truncate(wire::MOST_FILES);
        with(|s| s.files = files);
        next_file()
    });
}

fn list(tree: &Value, out: &mut Vec<(String, String, String)>) {
    let s = |v: &Value| v.as_str().unwrap_or("").to_string();
    for r in tree["resources"].as_array().into_iter().flatten() {
        let (address, kind) = (s(&r["url"]), s(&r["mimeType"]));
        if useful(&kind) && !address.starts_with("data:") && r["failed"] != true {
            out.push((s(&tree["frame"]["id"]), address, kind))
        }
    }
    for t in tree["childFrames"].as_array().into_iter().flatten() {
        list(t, out)
    }
}

fn next_file() {
    let Some(file) = with(|s| s.files.pop()) else { return };
    let Some((frame, address, kind)) = file else {
        with(|s| {
            let page = std::mem::take(&mut s.page);
            s.out.page(page.as_bytes())
        });
        return;
    };
    call("Page.getResourceContent", json!({ "frameId": frame, "url": address }), move |answer| {
        if let Some(content) = answer["content"].as_str() {
            let bytes = if answer["base64Encoded"] == true { from_base64(content) } else { content.as_bytes().to_vec() };
            with(|s| s.out.file(&address, &kind, &bytes));
        }
        next_file()
    })
}

fn from_base64(s: &str) -> Vec<u8> {
    let (mut out, mut held, mut bits) = (Vec::with_capacity(s.len() / 4 * 3), 0u32, 0);
    for c in s.bytes() {
        let n = match c {
            b'A'..=b'Z' => c - b'A',
            b'a'..=b'z' => c - b'a' + 26,
            b'0'..=b'9' => c - b'0' + 52,
            b'+' => 62,
            b'/' => 63,
            _ => continue,
        };
        held = held << 6 | u32::from(n);
        bits += 6;
        if bits >= 8 {
            bits -= 8;
            out.push((held >> bits) as u8)
        }
    }
    out
}
