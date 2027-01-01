// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
use kalka_app::services::{Reach, Service};
use kalka_app::{Kalka, Tab};
use kalka_prefs::{Animations, Event, Reply, Served, Theme};
use kalka_ui::{Harness, Key, Mods};
use std::path::PathBuf;
use std::sync::Arc;

const PAGES: [&str; 6] = ["Account", "Preferences", "Agent", "Models", "MCP connections", "Activity"];

/// In a window that shows the whole of a page.
fn open(folder: Option<PathBuf>) -> Harness<Kalka> {
    window(folder, 3000.0)
}
fn window(folder: Option<PathBuf>, height: f32) -> Harness<Kalka> {
    let mut k = Kalka::new(Arc::new(|| {}));
    if let Some(f) = folder {
        k.remember(f)
    }
    k.add(Tab::new(kalka_files::blank(), None));
    let mut h = Harness::new(k, 1440.0, height);
    h.key(Key::Char(','), Mods::CMD);
    assert!(h.sees("On this computer") || h.sees("Sur cet ordinateur"));
    h.until(|k| k.looked());
    h
}
fn folder(name: &str) -> PathBuf {
    let f = std::env::temp_dir().join(format!("kalka-settings-{name}-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&f);
    f
}

/// Whether a file of the app's folder, or of one inside it, has these words.
fn anything_says(folder: &std::path::Path, words: &str) -> bool {
    std::fs::read_dir(folder).unwrap().flatten().any(|e| match e.path() {
        p if p.is_dir() => anything_says(&p, words),
        p => String::from_utf8_lossy(&std::fs::read(p).unwrap()).contains(words),
    })
}

#[test]
fn every_page_opens_by_its_name_and_one_goes_back() {
    let mut h = open(None);
    for words in &PAGES[1..] {
        h.click_text(words);
        assert!(h.sees("On this computer"), "{words}")
    }
    h.click_text("Preferences");
    assert!(h.sees("For the app only: a design keeps its own colors."));
    assert!(h.sees("Animations"));
    h.key(Key::Esc, Mods::NONE);
    assert!(!h.sees("On this computer"));
    // They come back where they were left.
    h.key(Key::Char(','), Mods::CMD);
    assert!(h.sees("Animations"));
    let r = h.tipped("Back to design").unwrap();
    h.click(r.x + 5.0, r.y + 5.0);
    assert!(!h.sees("On this computer"));
}

#[test]
fn what_is_set_is_there_at_the_next_launch() {
    let f = folder("kept");
    let mut h = open(Some(f.clone()));
    let seed = h.app.own.prefs.seed.clone();
    assert!(!seed.is_empty());
    let guest = h.app.my_name();
    h.click(560.0, 232.0);
    h.type_text(" Ada ");
    h.key(Key::Enter, Mods::NONE);
    assert_eq!((h.app.own.prefs.name.as_str(), h.app.my_name().as_str()), ("Ada", "Ada"));
    h.click_text("Preferences");
    h.click_text("Light");
    h.click_text("Follow system");
    h.click_text("Off");
    h.click_text("Same as the computer");
    h.click_text("Français");
    // The rest is asked for by its English words.
    assert_eq!(h.app.own.prefs.language, "fr");
    h.app.own.prefs.set(|p| p.language = "en".into());
    h.frame();
    h.click_text("Snap to objects");
    h.click_text("Keep tool selected after use");
    h.app.own.prefs.set(|p| p.language = "fr".into());
    h.app.own.disk.finish();

    let mut h = open(Some(f.clone()));
    let p = &h.app.own.prefs;
    assert_eq!((p.theme, p.language.as_str(), p.animations, p.seed.as_str()), (Theme::Light, "fr", Animations::Off, seed.as_str()));
    assert!(!p.snap_objects && p.keep_tool && p.snap_points);
    h.app.own.prefs.set(|p| p.language = "en".into());
    h.frame();
    h.click_text("Account");
    h.click_text("New pixel avatar");
    assert_ne!(h.app.own.prefs.seed, seed);
    // Without a name, the one a guest has.
    h.app.own.prefs.set(|p| (p.name, p.seed) = (String::new(), seed));
    assert_eq!(h.app.my_name(), guest);
    h.app.own.disk.finish();
    let _ = std::fs::remove_dir_all(f);
}

#[test]
fn the_arrows_move_by_the_amount_set() {
    let mut h = open(None);
    h.click_text("Preferences");
    h.click_text("10");
    h.key(Key::Char('a'), Mods::CMD);
    h.type_text("8");
    h.key(Key::Enter, Mods::NONE);
    assert_eq!(h.app.own.prefs.big_nudge, 8.0);
    h.click_text("8");
    h.key(Key::Char('a'), Mods::CMD);
    h.type_text("nothing");
    h.key(Key::Enter, Mods::NONE);
    assert_eq!(h.app.own.prefs.big_nudge, 8.0);
}

#[test]
fn keys_pressed_are_found_in_the_shortcuts() {
    let mut h = open(None);
    h.click_text("Preferences");
    h.click_text("Keyboard shortcuts");
    assert!(h.sees("Press a key or click one to see what it does."));
    h.key(Key::Char('d'), Mods::CMD);
    assert!(h.sees("Duplicate") && h.sees("1 shortcut") && !h.sees("Rulers"));
    // The first Esc shows them all again, the second leaves.
    h.key(Key::Esc, Mods::NONE);
    assert!(h.sees("Rulers"));
    h.click_text("Filter shortcuts");
    h.type_text("zoom to f");
    assert!(h.sees("Zoom to fit") && !h.sees("Rulers"));
    h.click_text("Tools");
    assert!(h.sees("No shortcut matches this search."));
}

#[test]
fn a_shortcut_that_was_used_is_ticked() {
    let mut h = open(None);
    h.key(Key::Esc, Mods::NONE);
    h.key(Key::Char('r'), Mods::NONE);
    assert_eq!(h.app.own.prefs.used_keys, ["Settings…", "Rectangle"]);
}

#[test]
fn diagnostics_are_filtered_and_cleared() {
    let f = folder("diary");
    let mut h = open(Some(f.clone()));
    h.click_text("Activity");
    for i in 0..30 {
        h.app.own.log(Event { at: 1_798_000_000 + i, kind: "Files".into(), label: format!("Saved {i}"), detail: "in 3 ms".into(), bad: i == 4 })
    }
    h.frame();
    // The last problem is said without opening anything.
    assert!(h.sees("1 problem noted") && h.sees("Saved 4") && !h.sees("Saved 29"));
    h.click_text("See the diary");
    assert!(h.sees("Saved 29") && !h.sees("Saved 4") && h.sees("20 / 31"));
    h.click_text("Errors and warnings");
    assert!(h.sees("Saved 4") && !h.sees("Saved 29"));
    h.click_text("Saved 4");
    assert!(h.sees("in 3 ms"));
    h.click_text("Advanced settings");
    h.click_text("Clear all");
    h.click_text("Cancel");
    assert_eq!(h.app.own.diary.list().len(), 31);
    h.click_text("Clear all");
    h.click_text("Delete");
    assert!(h.app.own.diary.list().is_empty() && h.sees("0 events, 0 KB"));
    h.app.own.disk.finish();
    let _ = std::fs::remove_dir_all(f);
}

#[test]
fn a_key_is_typed_where_it_is_asked_and_never_kept_in_the_settings() {
    let f = folder("keys");
    let mut h = open(Some(f.clone()));
    h.click_text("Models");
    h.click_text("Unsplash");
    assert!(h.sees("Paste your key") && h.sees("Who does what"));
    // It takes the keyboard at once; Esc closes the window, not the settings.
    h.type_text("a key");
    h.key(Key::Enter, Mods::NONE);
    assert!(h.sees("A key has no space and no line break.") && !h.sees("a key"));
    h.key(Key::Esc, Mods::NONE);
    assert!(!h.sees("Get a key") && h.sees("On this computer"));

    h.click_text("Unsplash");
    h.type_text("sk-secret");
    h.key(Key::Enter, Mods::NONE);
    h.until(|k| k.has_key("unsplash"));
    assert!(!h.sees("Get a key"));
    assert_eq!(h.app.secrets.read("unsplash").unwrap().as_deref(), Some("sk-secret"));
    h.app.own.disk.finish();
    assert!(!anything_says(&f, "sk-secret"));

    h.click_text("Unsplash");
    assert!(h.sees("There is a key already. What you type here replaces it."));
    h.click_text("Remove");
    h.until(|k| !k.has_key("unsplash"));
    assert_eq!(h.app.secrets.read("unsplash"), Ok(None));
    h.app.own.disk.finish();
    let _ = std::fs::remove_dir_all(f);
}

#[test]
fn what_draws_is_chosen() {
    let mut h = open(None);
    h.click_text("Models");
    h.click_text("Nano Banana 3");
    h.click_text("Seedream 5.5");
    assert_eq!(h.app.own.prefs.draw_image, "seedream-5.5");
    assert!(h.sees("Seedream 5.5") && !h.sees("Nano Banana 3"));
    // The marks of their makers, on both grounds.
    h.app.own.prefs.set(|p| p.draw_image.clear());
    shots(&mut h, "first");
    h.app.own.prefs.set(|p| (p.draw_image, p.draw_svg, p.draw_vector) = ("seedream-5.5".into(), "ideogram-vector".into(), "quiver".into()));
    shots(&mut h, "second");
    h.app.own.prefs.set(|p| (p.draw_image, p.draw_svg, p.draw_vector) = ("flux-3-klein".into(), "recraft-v4.1-vector".into(), "fal".into()));
    shots(&mut h, "third");
}

#[test]
fn a_model_is_connected_given_a_job_and_removed() {
    let f = folder("brains");
    let mut h = open(Some(f.clone()));
    h.click_text("Models");
    h.click_text("Anthropic");
    // The key is what the window waits for first.
    h.click_text("Save");
    assert!(h.sees("Paste the key of this provider."));
    h.click_text("sk-ant-…");
    h.type_text("sk-ant-secret");
    h.key(Key::Enter, Mods::NONE);
    h.until(|k| k.own.prefs.served.len() == 1);
    assert!(!h.sees("Test connection") && h.sees("Claude Sonnet 5.6"));
    let s = h.app.own.prefs.served[0].clone();
    assert_eq!((s.maker.as_str(), s.model.as_str(), s.sees), ("anthropic", "claude-sonnet-5-6", true));
    assert_eq!(h.app.secrets.read("model-anthropic").unwrap().as_deref(), Some("sk-ant-secret"));

    // Another of the same maker has its key already. It is picked from a list, over the window.
    h.click_text("Another model");
    assert!(h.sees("There is a key already. What you type here replaces it."));
    h.click(1300.0, h.find("Model").unwrap().center().1 + 32.0);
    h.click_text("Claude Opus 5.6");
    h.click_text("Save");
    h.until(|k| k.own.prefs.served.len() == 2);
    assert_eq!(h.app.own.prefs.served[1].model, "claude-opus-5-6");
    h.app.own.disk.finish();
    assert!(!anything_says(&f, "sk-ant-secret"));

    h.click_text("Advanced settings");
    h.click(h.find("Same as the agent").unwrap().center().0, h.find("Review").unwrap().center().1);
    h.click_text("Claude Opus 5.6");
    let opus = h.app.own.prefs.served[1].id.clone();
    assert_eq!(h.app.own.prefs.review_model, format!("key:{opus}"));

    // The key goes with the last that needs it, and the job with the model.
    // The programs of the computer the test runs on come first in the list.
    let programs = ["claude", "codex", "gemini", "pi"].iter().filter(|p| kalka_sys::programs::find(p).is_some()).count();
    if programs > 0 {
        shows(&mut h, "Connected")
    }
    for left in [1, 0] {
        let title = h.find("Connected").unwrap();
        h.click(title.x + 200.0, title.center().1 + 48.0 + 60.0 * (programs + left) as f32);
        assert!(h.sees("Edit model"));
        h.click_text("Remove");
        h.until(|k| k.own.prefs.served.len() == left);
        assert_eq!(h.app.secrets.read("model-anthropic").unwrap().is_some(), left == 1);
    }
    assert!(h.app.own.prefs.review_model.is_empty() && !h.app.has_key("model-anthropic"));
    h.app.own.disk.finish();
    let _ = std::fs::remove_dir_all(f);
}

/// A service that answers once with this, and says what it was asked.
fn service(status: &'static str, body: &'static str) -> (String, std::thread::JoinHandle<String>) {
    use std::io::{Read, Write};
    let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let at = l.local_addr().unwrap().to_string();
    let t = std::thread::spawn(move || {
        let (mut s, _) = l.accept().unwrap();
        let mut all = vec![];
        let mut some = [0; 4096];
        while !String::from_utf8_lossy(&all).contains("Reply with OK.") {
            let n = s.read(&mut some).unwrap();
            assert!(n > 0);
            all.extend(&some[..n])
        }
        write!(s, "HTTP/1.1 {status}\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}", body.len()).unwrap();
        String::from_utf8_lossy(&all).to_lowercase()
    });
    (at, t)
}

#[test]
fn a_server_of_ones_own_is_tried_then_kept() {
    let mut h = open(None);
    h.click_text("Models");
    h.click_text("Your server");
    h.type_text("not an address");
    h.click_text("Test connection");
    assert!(h.sees("A whole address is needed here, such as https://api.example.com/v1."));
    h.click_text("not an address");
    h.key(Key::Char('a'), Mods::CMD);
    let (first, asked) = service("200 OK", "{\"choices\":[]}");
    h.type_text(&first);
    h.click_text("Test connection");
    assert!(h.sees("Something goes here."));
    h.click_text("Its ID, as the provider writes it");
    h.type_text("llama");
    h.click_text("Leave empty if it asks for none");
    h.type_text("sk-own");
    h.click_text("Test connection");
    shows(&mut h, "An answer came back: you can use it.");
    let asked = asked.join().unwrap();
    assert!(asked.starts_with("post /v1/chat/completions ") && asked.contains("authorization: bearer sk-own") && asked.contains("\"model\":\"llama\""), "{asked}");

    // One that refuses says why, and what was said goes as soon as something changes.
    let (at, _asked) = service("401 Unauthorized", "{}");
    h.click_text("Responses");
    assert!(!h.sees("An answer came back: you can use it."));
    h.click_text(&first);
    h.key(Key::Char('a'), Mods::CMD);
    h.type_text(&at);
    h.click_text("Test connection");
    shows(&mut h, "This key was turned down. It may have been cut when you copied it, or be the key of another service.");
    h.click_text("Save");
    h.until(|k| k.own.prefs.served.len() == 1);
    assert_eq!(h.app.own.prefs.served[0].address, format!("http://{at}/v1"));
    assert!(h.sees("Your own server") && h.sees("llama") && h.app.has_key(&format!("model-server-http://{at}/v1")));
}
#[test]
fn a_storage_is_tried_kept_and_forgotten() {
    let f = folder("storage");
    let mut h = open(Some(f.clone()));
    h.click_text("Shared storage");
    let (at, asked) = storage();
    h.type_text(&format!("http://{at}"));
    h.click_text("Test connection");
    assert!(h.sees("This field can’t be empty."));
    for (name, value) in [("Bucket", "team"), ("Access key ID", "AKID"), ("Secret access key", "s3cr3t")] {
        let r = h.find(name).unwrap();
        h.click(r.x + 20.0, r.center().1 + 32.0);
        h.type_text(value)
    }
    h.click_text("Test connection");
    shows(&mut h, "Connected. Files can be read and written there.");
    let asked = asked.join().unwrap();
    assert!(asked[0].starts_with("GET /team/kalka_storage/.kalka-namespace ") && asked[1].starts_with("PUT /team/kalka_storage/.kalka-namespace "), "{asked:?}");
    assert!(asked[2].starts_with("GET /team?list-type=2&max-keys=1&prefix=kalka_storage%2Fcanvases%2F "), "{asked:?}");
    assert!(asked.iter().all(|a| a.contains("Credential=AKID/") && !a.contains("s3cr3t")));

    h.click_text("Save");
    h.until(|k| k.has_key("storage"));
    assert!(h.sees("team") && !h.sees("Test connection"));
    h.app.own.disk.finish();
    assert!(!anything_says(&f, "s3cr3t"));
    h.click_text("S3 storage");
    h.click_text("Forget this storage");
    h.until(|k| !k.has_key("storage"));
    assert!(h.app.own.prefs.storage.is_empty() && h.sees("Connect"));
    h.app.own.disk.finish();
    let _ = std::fs::remove_dir_all(f);
}
/// An empty bucket, for the three questions of a try.
fn storage() -> (String, std::thread::JoinHandle<Vec<String>>) {
    use std::io::{Read, Write};
    let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let at = l.local_addr().unwrap().to_string();
    let t = std::thread::spawn(move || {
        let answers = [("404 Not Found", "<Error><Code>NoSuchKey</Code></Error>"), ("200 OK", ""), ("200 OK", "<ListBucketResult/>")];
        answers
            .map(|(status, body)| {
                let (mut s, _) = l.accept().unwrap();
                let mut some = [0; 4096];
                let n = s.read(&mut some).unwrap();
                write!(s, "HTTP/1.1 {status}\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}", body.len()).unwrap();
                // Its body may come after its head.
                s.set_read_timeout(Some(std::time::Duration::from_millis(50))).unwrap();
                let _ = s.read(&mut [0; 4096]);
                String::from_utf8_lossy(&some[..n]).replace("authorization", "Authorization")
            })
            .into()
    });
    (at, t)
}

#[test]
fn a_press_beside_keeps_a_typed_key() {
    let mut h = open(None);
    h.click_text("Models");
    h.click_text("Groq");
    h.type_text("gsk");
    h.click(5.0, 500.0);
    assert!(h.sees("Get a key"));
    h.click_text("Save");
    h.until(|k| k.has_key("groq"));
    h.click_text("Automatic");
    h.wait(0.1);
    h.click_text("Groq");
    assert_eq!(h.app.own.prefs.dictation, "groq");
}

/// Waits for words another thread brings.
#[track_caller]
#[test]
fn the_control_by_voice_is_off_until_it_is_pressed() {
    let mut h = open(None);
    assert!(!h.app.own.prefs.voice_control);
    h.click_text("Agent");
    down(&mut h);
    assert!(h.sees("Control by voice") && h.sees("Beta"));
    h.click_text("Talk to Pebble");
    assert!(h.app.own.prefs.voice_control);
    h.click_text("Talk to Pebble");
    assert!(!h.app.own.prefs.voice_control)
}

fn shows(h: &mut Harness<Kalka>, words: &str) {
    let start = std::time::Instant::now();
    while !h.sees(words) {
        assert!(start.elapsed().as_secs() < 20, "{words:?} never came");
        let mut once = false;
        h.until(|_| std::mem::replace(&mut once, true))
    }
}

/// Scrolls to the end of the page.
fn down(h: &mut Harness<Kalka>) {
    h.move_to(700.0, 600.0);
    h.event(kalka_ui::Event::Wheel { dx: 0.0, dy: -4000.0, smooth: false });
    h.wait(0.4)
}

/// `KALKA_SHOTS=folder cargo test -p kalka-app --test settings pictures`: every page, in both themes.
#[test]
fn pictures() {
    let Ok(to) = std::env::var("KALKA_SHOTS") else {
        return;
    };
    let mut h = window(None, 1400.0);
    assert!(h.open_gpu());
    h.app.serve_agents(&std::env::temp_dir()).unwrap();
    for page in ["Agent", "MCP connections"] {
        h.click_text(page);
        h.wait(0.3);
        h.shot(&format!("{to}/dark-{page}-whole.png"))
    }
    for (code, page) in [("fr", "Activity"), ("de", "Agent"), ("ja", "Models"), ("ru", "Account")] {
        h.app.own.prefs.set(|p| p.language = "en".into());
        h.frame();
        h.click_text(page);
        h.app.own.prefs.set(|p| p.language = code.into());
        h.wait(0.3);
        h.shot(&format!("{to}/in-{code}.png"))
    }
    let mut h = window(None, 900.0);
    assert!(h.open_gpu());
    h.scale = 2.0;
    let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_secs() as i64;
    h.app.own.prefs.set(|p| (p.seed, p.color, p.used_keys, p.keys) = ("ada".into(), 1, vec!["Undo".into(), "Frame".into()], vec!["pexels".into()]));
    for (theme, name) in [(Theme::Dark, "dark"), (Theme::Light, "light")] {
        h.app.own.prefs.set(|p| p.theme = theme);
        for words in PAGES {
            h.click_text(words);
            h.wait(0.3);
            h.shot(&format!("{to}/{name}-{}.png", words.to_lowercase().replace(' ', "-")))
        }
        h.click_text("Agent");
        h.click_text("All skills");
        h.click_text("New skill");
        h.type_text("pricing-page");
        let r = h.find("Instruction").unwrap();
        h.click(r.x + 100.0, r.y + 100.0);
        h.type_text("Draw three plans side by side, the middle one first in the eye.");
        h.key(Key::Enter, Mods::NONE);
        h.type_text("Never invent a price: ask for it.");
        h.wait(0.3);
        h.shot(&format!("{to}/{name}-skill.png"));
        h.click_text("Cancel");
        h.click_text("Models");
        down(&mut h);
        h.click_text("Your server");
        h.click_text("More options");
        h.wait(0.3);
        h.shot(&format!("{to}/{name}-server.png"));
        h.key(Key::Esc, Mods::NONE);
        down(&mut h);
        h.click_text("Another model");
        h.wait(0.3);
        h.shot(&format!("{to}/{name}-model.png"));
        h.key(Key::Esc, Mods::NONE);
        h.click_text("Agent");
        down(&mut h);
        h.click_text("Advanced settings");
        down(&mut h);
        h.click_text("Choose");
        h.wait(0.3);
        h.shot(&format!("{to}/{name}-tools.png"));
        h.key(Key::Esc, Mods::NONE);
        h.click_text("MCP connections");
        h.click_text("Another service");
        h.type_text("Notion");
        h.click_text("Token");
        h.wait(0.3);
        h.shot(&format!("{to}/{name}-link.png"));
        h.click_text("Local (command)");
        h.click_text("Environment");
        h.wait(0.3);
        h.shot(&format!("{to}/{name}-program.png"));
        h.key(Key::Esc, Mods::NONE);
        h.click_text("Account");
        h.click_text("Shared storage");
        h.wait(0.3);
        h.shot(&format!("{to}/{name}-bucket.png"));
        h.key(Key::Esc, Mods::NONE);
        h.click_text("Models");
        down(&mut h);
        h.click_text("Unsplash");
        h.wait(0.3);
        h.shot(&format!("{to}/{name}-key.png"));
        h.key(Key::Esc, Mods::NONE);
        for d in 0..20 {
            h.app.own.count(Reply {
                at: now - d * 100_000,
                agent: if d % 3 == 0 { "Codex" } else { "Claude Code" }.into(),
                tokens: 90_000 + d * d * 1300,
                cached: 60_000,
                cost: if d % 3 > 0 { 0.21 } else { -1.0 },
            });
            h.app.own.log(Event { at: now - (20 - d) * 9000, kind: "Agent".into(), label: "Reply finished".into(), detail: "claude, 12 s".into(), bad: d == 15 })
        }
    }
}

#[test]
fn what_agents_may_do_is_kept() {
    use kalka_prefs::{Access, Pictures, Web, WithAi};
    let mut h = open(None);
    h.click_text("Agent");
    h.click_text("Ask first");
    h.click_text("Full access");
    assert!(h.sees("Does everything by itself, your files and the commands of this computer included."));
    // The sixth face, for six of them.
    let r = h.find("Counting the one you talk to. More of them cost more.").unwrap();
    h.click(r.x + 5.0 * 52.0 + 18.0, r.y + 44.0);
    assert!(h.sees("6 agents"));
    h.click_text("Advanced settings");
    h.click_text("Ask");
    h.click_text("Blocked");
    h.click_text("No limit");
    h.click_text("Stop after 10 min");
    h.click_text("Medium (640 px)");
    h.click_text("Off, structure only");
    h.click_text("Tablet and phone versions");
    h.click_text("50");
    h.click_text("Custom…");
    h.click_text("50");
    h.key(Key::Char('a'), Mods::CMD);
    h.type_text("75");
    h.key(Key::Enter, Mods::NONE);
    let p = &h.app.own.prefs;
    assert_eq!((p.access, p.web, p.agents_at_once, p.agent_minutes, p.agent_steps, p.change_pictures), (Access::Full, Web::Off, 6, 10, 75, Pictures::Off));
    assert!(p.add_small_screens && p.add_links);
    h.click_text("Custom…");
    h.click_text("200");
    assert!(h.app.own.prefs.agent_steps == 200 && !h.sees("Custom…"));
    h.click_text("Preferences");
    h.click_text("AI-centered");
    assert_eq!(h.app.own.prefs.with_ai, WithAi::First);
    h.click_text("Design without AI");
    assert_eq!(h.app.own.prefs.with_ai, WithAi::Without)
}

#[test]
fn a_skill_is_written_changed_and_deleted() {
    let mut h = open(None);
    h.click_text("Agent");
    h.click_text("All skills");
    h.click_text("New skill");
    // The caret is in the name.
    h.type_text("Pricing Page");
    h.click_text("Save");
    assert!(h.sees("This field can’t be empty.") && h.app.own.prefs.own_skills.is_empty());
    let r = h.find("Instruction").unwrap();
    h.click(r.x + 100.0, r.y + 200.0);
    h.type_text("Three plans");
    h.key(Key::Enter, Mods::NONE);
    h.type_text("Never a fourth");
    // Neither Esc nor another page loses it.
    h.key(Key::Esc, Mods::NONE);
    h.key(Key::Esc, Mods::NONE);
    h.click_text("Agent");
    h.click_text("All skills");
    h.click_text("Save");
    let own = &h.app.own.prefs.own_skills;
    assert_eq!((own[0].name.as_str(), own[0].text.as_str()), ("pricing-page", "Three plans\nNever a fourth"));
    assert!(h.sees("/pricing-page") && h.sees("Three plans"));

    // One of Kalka's gives its place to theirs, another is turned off.
    h.click_text("New skill");
    h.type_text("copy");
    h.click(r.x + 100.0, r.y + 200.0);
    h.type_text("Short words");
    h.click_text("Save");
    assert!(h.sees("One of yours has the same name and takes its place."));
    h.click_text("/polish");
    let on = h.app.own.prefs.skills();
    assert!(!on.iter().any(|s| s.name == "polish") && on.iter().filter(|s| s.name == "copy").count() == 1);

    h.click_text("New skill");
    h.type_text("Copy");
    h.click_text("Save");
    assert!(h.sees("Another of your skills has this name."));
    h.click_text("Cancel");
    // The first of the two is Copy.
    let mine = h.find("/pricing-page").unwrap();
    h.click(mine.x + 4.0, mine.y - 40.0);
    h.click_text("Delete this skill");
    h.click_text("Keep it");
    assert_eq!(h.app.own.prefs.own_skills.len(), 2);
    h.click_text("Delete this skill");
    h.click_text("Delete");
    assert_eq!(h.app.own.prefs.own_skills.len(), 1)
}

#[test]
fn a_long_text_keeps_its_caret_in_sight() {
    let mut h = window(None, 900.0);
    h.click_text("Agent");
    h.click_text("All skills");
    h.click_text("New skill");
    let r = h.find("Instruction").unwrap();
    h.click(r.x + 100.0, r.y + 100.0);
    for i in 0..40 {
        h.type_text(&format!("line {i}"));
        h.key(Key::Enter, Mods::NONE)
    }
    h.type_text("the end");
    h.frame();
    h.frame();
    // A press on the last line of the box is on the last line of the text.
    h.click(r.x + 400.0, r.y + 26.0 + 356.0 - 20.0);
    h.type_text(" of it");
    h.type_text(".");
    h.click_text("Save");
    assert!(h.sees("This field can’t be empty."));
    h.click(r.x + 100.0, r.y - 60.0);
    h.type_text("long");
    h.click_text("Save");
    let text = &h.app.own.prefs.own_skills[0].text;
    assert!(text.starts_with("line 0\nline 1\n") && text.ends_with("line 39\nthe end of it."), "{text}")
}

#[test]
fn a_project_shows_its_own_skills() {
    let f = folder("project");
    std::fs::create_dir_all(&f).unwrap();
    let mut h = open(None);
    let place = f.join("Shop");
    let doc = kalka_files::blank();
    kalka_files::Folder::default().save_as(&kalka_files::Copier::default().copy(&doc), &Default::default(), &place).unwrap();
    h.app.open(&place);
    h.until(|k| k.now().path.is_some());
    h.key(Key::Char(','), Mods::CMD);
    std::fs::create_dir_all(place.join("instructions/skills")).unwrap();
    for n in ["tone.md", "README.md", "photo.png", "product-page.md"] {
        std::fs::write(place.join("instructions/skills").join(n), "x").unwrap()
    }
    h.click_text("Agent");
    h.click_text("All skills");
    shows(&mut h, "/product-page, /tone");
    assert!(h.sees("Shop"));
    h.click_text("Open");
    assert!(!h.sees("On this computer") && h.app.panel == Some(kalka_app::Panel::Project));
    let _ = std::fs::remove_dir_all(f);
}

/// A server of the web that signs people in by itself. Its first key ends at once.
fn library() -> String {
    use std::io::{BufRead, BufReader, Read, Write};
    let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let at = format!("http://{}", l.local_addr().unwrap());
    let here = at.clone();
    std::thread::spawn(move || {
        for s in l.incoming() {
            let mut s = s.unwrap();
            let mut r = BufReader::new(s.try_clone().unwrap());
            let mut head = String::new();
            while !head.ends_with("\r\n\r\n") && r.read_line(&mut head).unwrap() > 0 {}
            let size = head.lines().find_map(|l| l.to_ascii_lowercase().strip_prefix("content-length: ")?.parse().ok()).unwrap_or(0);
            let mut body = vec![0; size];
            r.read_exact(&mut body).unwrap();
            let body = String::from_utf8(body).unwrap();
            let (status, answer) = match head.split(' ').nth(1).unwrap_or_default() {
                "/.well-known/oauth-authorization-server" => {
                    ("200 OK", format!(r#"{{"issuer":"{here}","authorization_endpoint":"{here}/door","token_endpoint":"{here}/token","registration_endpoint":"{here}/register"}}"#))
                }
                "/register" => ("201 Created", r#"{"client_id":"me"}"#.into()),
                "/token" if body.contains("refresh_token=over") => ("400 Bad Request", "{}".into()),
                "/token" if body.contains("refresh_token=again") => ("200 OK", r#"{"access_token":"s3cond","refresh_token":"over","expires_in":1}"#.into()),
                "/token" => ("200 OK", r#"{"access_token":"f1rst","refresh_token":"again","expires_in":1}"#.into()),
                "/open" if body.contains(r#""method":"initialize""#) => ("200 OK", "{}".into()),
                a if a.starts_with("/v0.1/servers?") && a.contains("search=down") => ("500 Oh", String::new()),
                a if a.starts_with("/v0.1/servers?") && a.ends_with("search=shop") => ("200 OK", directory(&here)),
                a if a.starts_with("/v0.1/servers?") => ("200 OK", r#"{"servers":[]}"#.into()),
                _ => ("404 Not Found", String::new()),
            };
            let _ = write!(s, "HTTP/1.1 {status}\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{answer}", answer.len());
        }
    });
    at
}
/// What the public directory of MCP servers says when it is asked for shops.
fn directory(at: &str) -> String {
    let one = |name: &str, title: &str, about: &str, to: &str| format!(r#"{{"server":{{"name":"{name}","title":"{title}","description":"{about}","remotes":[{{"type":"streamable-http","url":"{to}"}}]}}}}"#);
    let all = [
        one("com.acme/mcp", "Acme Shop", "Products, stock and orders of a shop made with Acme.", &format!("{at}/mcp")),
        one("io.github.ada/open-shop", "Open Shop", "A shop anyone may read.", &format!("{at}/open")),
        one("fr.boutique/mcp", "La boutique au très long nom qui vend de tout, du matin au soir et le dimanche", "Une description qui n’en finit pas, écrite par quelqu’un qui aime beaucoup son service et qui veut absolument que tout le monde le sache avant de le connecter.", "https://mcp.boutique.fr/"),
    ];
    format!(r#"{{"servers":[{}],"metadata":{{"count":3}}}}"#, all.join(","))
}
/// Types this in the field of the page, which has the keyboard.
fn look(h: &mut Harness<Kalka>, words: &str) {
    h.key(Key::Char('a'), Mods::CMD);
    h.type_text(words);
    h.frame()
}
#[test]
fn a_service_is_looked_for_and_connected_in_a_click() {
    let mut h = open(Some(folder("market")));
    h.app.browse = Arc::new(browser);
    h.app.services_are_in(library());
    h.click_text("MCP connections");
    h.click_text("Search for a service");
    // What Kalka knows comes at once, by what it is for too.
    h.type_text("contents of");
    assert!(h.sees("Sanity") && h.sees("Storyblok") && !h.sees("Notion") && !h.sees("Connected"));
    // One that wants a key asks for it, where it is.
    h.click_text("Storyblok");
    assert!(h.sees("Bearer token") && h.app.own.prefs.links.len() == 1);
    h.key(Key::Esc, Mods::NONE);
    h.app.own.prefs.set(|p| p.links.clear());
    h.wait(0.5);
    h.click_text("contents of");

    look(&mut h, "shop");
    assert!(h.sees("Other services"));
    h.until(|k| !k.is_asking_directory());
    h.frame();
    assert!(h.sees("Acme Shop") && h.sees("acme.com") && h.sees("github.com/ada"));
    // One that lets anyone in has no sign-in.
    h.click_text("Open Shop");
    h.until(|k| k.own.prefs.links_on().len() == 1);
    // The other opens the browser by itself.
    h.click_text("Acme Shop");
    h.until(|k| k.own.prefs.links_on().len() == 2);
    let all = &h.app.own.prefs.links;
    assert!(all[0].auth == kalka_prefs::Auth::None && all[1].auth == kalka_prefs::Auth::Browser && all[1].name == "Acme Shop");
    // They are where they were found, connected.
    assert!(h.sees("Acme Shop") && !h.sees("github.com/ada"));

    h.click_text("shop");
    look(&mut h, "zzz");
    h.until(|k| !k.is_asking_directory());
    h.frame();
    assert!(h.sees("No service has this name.") && h.sees("Another service"));
    look(&mut h, "down");
    h.until(|k| !k.is_asking_directory());
    h.frame();
    assert!(h.sees("The list of services did not answer.") && h.sees("Try again"));
    h.key(Key::Esc, Mods::NONE);
    h.frame();
    assert!(h.sees("Connected") && h.sees("Connect more"));
}

/// `KALKA_LOOK=folder`: the page, and a search as it goes.
#[test]
fn look_at_the_market() {
    let Ok(to) = std::env::var("KALKA_LOOK") else { return };
    let at = library();
    for (theme, name, size) in [(Theme::Light, "light", 900.0), (Theme::Dark, "dark", 900.0), (Theme::Dark, "small", 560.0)] {
        let mut h = window(None, size);
        assert!(h.open_gpu());
        h.scale = 2.0;
        h.app.services_are_in(at.clone());
        h.click_text("MCP connections");
        lived_in(&mut h.app, theme);
        h.wait(0.5);
        h.shot(&format!("{to}/market-{name}.png"));
        h.click_text("Chercher un service");
        for (words, stays) in [("s", 0.3), ("shop", 0.1), ("shop", 0.0), ("zzz", 0.0)] {
            look(&mut h, words);
            h.wait(0.05);
            if stays == 0.0 {
                h.until(|k| !k.is_asking_directory());
            }
            h.wait(0.3);
            h.shot(&format!("{to}/market-{name}-{words}-{stays}.png"))
        }
    }
}
/// A browser whose person says yes at once.
fn browser(page: &str) -> bool {
    use std::io::Write;
    let of = |name: &str| page.split(['?', '&']).find_map(|p| p.strip_prefix(name)).unwrap().replace("%3A", ":").replace("%2F", "/");
    let (back, state) = (of("redirect_uri=http"), of("state="));
    let at = back.trim_start_matches("://").split('/').next().unwrap().to_string();
    std::thread::spawn(move || {
        let mut s = std::net::TcpStream::connect(at).unwrap();
        write!(s, "GET /signed-in?code=c&state={state} HTTP/1.1\r\n\r\n").unwrap();
        let _ = std::io::Read::read_to_end(&mut s, &mut vec![]);
    });
    true
}

#[test]
fn a_service_is_added_signed_in_to_and_given_to_agents() {
    let f = folder("links");
    let mut h = open(Some(f.clone()));
    h.app.browse = Arc::new(browser);
    h.click_text("MCP connections");
    // One without an account works at once.
    h.click_text("Inspo");
    assert!(!h.sees("No account") && h.app.own.prefs.links[0].name == "Inspo");

    h.click_text("Another service");
    h.type_text("Kalka");
    h.click_text("Save");
    assert!(h.sees("Another service has this name, or it is too long: 80 characters at most, and not kalka."));
    let r = h.find("Connection name").unwrap();
    h.click(r.x + 300.0, r.center().1 + 32.0);
    h.type_text(" docs");
    h.click_text("https://example.com/mcp");
    h.type_text("http://a.b/mcp");
    h.click_text("Save");
    assert!(h.app.own.prefs.links.len() == 1);
    h.click_text("http://a.b/mcp");
    h.key(Key::Char('a'), Mods::CMD);
    h.type_text(&format!("{}/mcp", library()));
    h.click_text("Sign in");
    h.click_text("Save and sign in");
    h.until(|k| k.own.prefs.links.len() == 2 && k.own.prefs.links_on().len() == 2);
    assert!(!h.sees("Connection name") && h.sees("Kalka docs"));

    // An agent has both, the library first. The key was about to end: it has the one after.
    let net = kalka_net::Net::new();
    let (all, lost) = h.app.services().ready(&net);
    assert!(lost.is_empty());
    let of = |s: &Service| match &s.reach {
        Reach::Web { token, .. } => (s.key.clone(), s.library, token.clone()),
        _ => panic!(),
    };
    assert_eq!(all.iter().map(of).collect::<Vec<_>>(), [("inspo".into(), true, None), ("kalka-docs".into(), false, Some("s3cond".into()))]);
    h.app.own.disk.finish();
    assert!(!anything_says(&f, "f1rst") && !anything_says(&f, "s3cond") && !anything_says(&f, "again"));

    // The server then ends the session: agents go without it, and the page says so.
    let (all, lost) = h.app.services().ready(&net);
    assert_eq!((all.len(), lost.len()), (1, 1));
    lost.into_iter().for_each(|l| h.app.lost(l));
    h.frame();
    assert!(h.sees("Sign in again: this server ended your session.") && h.sees("Sign in"));

    h.click_text("Kalka docs");
    h.click_text("Delete");
    h.click_text("Delete connection");
    h.until(|k| k.own.prefs.links.len() == 1);
    h.app.own.disk.finish();
    let _ = std::fs::remove_dir_all(f);
}

#[test]
fn a_program_is_given_its_variables() {
    let mut h = open(None);
    h.click_text("MCP connections");
    h.click_text("Another service");
    h.type_text("Notes");
    h.click_text("Local (command)");
    h.click_text("npx -y @notionhq/notion-mcp-server");
    h.type_text("npx -y 'a b'");
    h.click_text("Environment");
    h.click_text("API_KEY=…");
    h.type_text("TOKEN");
    h.click_text("Save");
    assert!(h.sees("One of the lines is not KEY=value."));
    let r = h.find("TOKEN").unwrap();
    h.click(r.x + 100.0, r.center().1);
    h.type_text("=ntn_1");
    h.key(Key::Enter, Mods::NONE);
    h.type_text("B=2");
    h.click_text("Save");
    h.until(|k| k.own.prefs.links.len() == 1);
    let ready = |h: &Harness<Kalka>| h.app.services().ready(&kalka_net::Net::new()).0;
    let Reach::Program { words, variables } = &ready(&h)[0].reach else { panic!() };
    assert_eq!((words.join("|"), variables.len(), variables[0].1.as_str()), ("npx|-y|a b".into(), 2, "ntn_1"));

    // Another command is another program: it does not get what was given to the first.
    h.click_text("Notes");
    assert!(h.sees("There is one already. What you type here replaces it."));
    h.click_text("npx -y 'a b'");
    h.type_text("x");
    assert!(!h.sees("There is one already. What you type here replaces it."));
    h.click_text("None");
    h.click_text("Save");
    h.until(|k| k.own.prefs.keys.is_empty());
    assert_eq!(h.app.secrets.read(&h.app.own.prefs.links[0].key_name()), Ok(None));
    // Off, agents do not have it.
    let r = h.find("Notes").unwrap();
    h.click(1211.0, r.center().1 + 10.0);
    assert!(ready(&h).is_empty() && !h.app.own.prefs.links[0].on);
}

#[test]
fn kalka_is_given_to_the_agents_of_other_apps() {
    let f = folder("tools");
    std::fs::create_dir_all(&f).unwrap();
    let mut h = open(None);
    h.app.serve_agents(&f).unwrap();
    h.click_text("MCP connections");
    let how = kalka_agent::setup(&std::env::current_exe().unwrap());
    h.click_text("Claude Code");
    assert!(h.sees(how["claude"].as_str().unwrap()));
    h.click_text("Codex");
    assert!(h.sees(how["codex"].as_str().unwrap()));
    h.click_text("Another app");
    assert!(h.sees(&serde_json::to_string_pretty(&how["json"]).unwrap()));
    let a = h.app.agents_address().unwrap();
    let (url, key) = (a.url(), a.key.clone());
    assert!(h.sees(&url) && !h.sees(&key));
    h.click_text("Agent");
    h.click_text("Advanced settings");
    h.click_text("Choose");
    h.click_text("Delete layers");
    assert_eq!(h.app.own.prefs.tools_off, ["delete_node"]);
    h.click_text("Delete layers");
    assert!(h.app.own.prefs.tools_off.is_empty());
    // A family at once, then one of them on again.
    h.click_text("Change the document");
    let off = h.app.own.prefs.tools_off.clone();
    assert!(off.iter().any(|t| t == "write_html") && off.iter().all(|t| kalka_agent::tools().iter().any(|k| k.name == t && !k.step.is_empty())));
    h.click_text("Delete layers");
    assert_eq!(h.app.own.prefs.tools_off.len(), off.len() - 1);
    h.key(Key::Esc, Mods::NONE);
    assert!(!h.sees("Delete layers") && h.sees("Choose"));
    let _ = std::fs::remove_dir_all(f);
}

/// The settings of someone who uses the app every day.
fn lived_in(k: &mut Kalka, theme: Theme) {
    use kalka_prefs::{Auth, Link, OwnSkill, Served};
    let link = |id: &str, name: &str, url: &str, command: &str, auth| Link { id: id.into(), name: name.into(), url: url.into(), command: command.into(), auth, ..Default::default() };
    let words = std::env::var("KALKA_WORDS").unwrap_or("fr".into());
    k.own.prefs.set(|p| {
        (p.theme, p.language, p.name) = (theme, words, "Camille Roux".into());
        (p.seed, p.color) = ("ada".into(), 1);
        p.links = vec![
            link("1", "Mobbin", "https://api.mobbin.com/mcp", "", Auth::Browser),
            link("2", "Notion", "https://mcp.notion.com/mcp", "", Auth::Browser),
            link("3", "Inspo", "https://inspomcp.dev/api/mcp", "", Auth::None),
            link("4", "Base clients", "", "npx -y @modelcontextprotocol/server-postgres", Auth::Env),
        ];
        p.served = vec![Served { id: "7".into(), maker: "openai".into(), model: "gpt-6.1-sol".into(), sees: true, ..Default::default() }];
        p.keys = ["link-1", "link-2", "model-openai", "openrouter", "pexels"].map(String::from).into();
        p.own_skills = vec![OwnSkill { name: "fiche-produit".into(), text: "Une fiche produit de notre boutique, avec la photo en grand.".into() }, OwnSkill { name: "ton-escale".into(), text: "Le ton de la marque : court, marin, jamais de superlatif.".into() }];
        p.storage = "https://a1b2.r2.cloudflarestorage.com".into();
        p.storage_bucket = "escale-designs".into();
    });
    let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_secs() as i64;
    for d in 0..60i64 {
        k.own.count(Reply {
            at: now - d * 40_000,
            agent: if d % 4 == 0 { "Codex" } else { "Claude Code" }.into(),
            tokens: 60_000 + (d * 7919 % 23) * 9_000,
            cached: 40_000,
            cost: if d % 4 > 0 { 0.08 + (d % 5) as f32 * 0.06 } else { -1.0 },
        });
    }
    for d in 0..13i64 {
        k.own.log(Event { at: now - (13 - d) * 9000, kind: "Agent".into(), label: "Reply finished".into(), detail: "claude, 12 s".into(), bad: false })
    }
    k.own.log(Event { at: now - 5000, kind: "Agent".into(), label: "Reply failed".into(), detail: "codex: the connection was lost".into(), bad: true });
}

/// `KALKA_LOOK=folder cargo test -p kalka-app --test settings look`: each page, new and lived in, to judge
/// how it looks.
#[test]
fn look_with_real_things() {
    let Ok(to) = std::env::var("KALKA_LOOK") else { return };
    let pages: Vec<String> = std::env::var("KALKA_PAGES").map_or(PAGES.map(String::from).into(), |p| p.split(',').map(String::from).collect());
    for (theme, name) in [(Theme::Light, "light"), (Theme::Dark, "dark")] {
        for full in [false, true] {
            let mut h = window(None, 900.0);
            assert!(h.open_gpu());
            h.scale = 2.0;
            h.app.serve_agents(&std::env::temp_dir()).unwrap();
            h.app.own.prefs.set(|p| p.theme = theme);
            for page in &pages {
                h.app.own.prefs.set(|p| p.language = "en".into());
                h.frame();
                h.click_text(page);
                if full { lived_in(&mut h.app, theme) } else { h.app.own.prefs.set(|p| p.language = "fr".into()) }
                h.wait(0.4);
                let new = if full { "" } else { "new-" };
                h.shot(&format!("{to}/{new}{}-{name}.png", page.to_lowercase().replace(' ', "-")));
                down(&mut h);
                if full && h.sees("Réglages avancés") {
                    h.click_text("Réglages avancés");
                    down(&mut h);
                    h.shot(&format!("{to}/{}-more-{name}.png", page.to_lowercase()))
                }
            }
        }
    }
}

/// `KALKA_LOOK=folder` writes where a key is typed: against a tile, a line and a job.
#[test]
fn look_at_a_key() {
    let Ok(to) = std::env::var("KALKA_LOOK") else { return };
    for (theme, name) in [(Theme::Light, "light"), (Theme::Dark, "dark")] {
        let mut h = window(None, 900.0);
        assert!(h.open_gpu());
        h.scale = 2.0;
        h.click_text("Models");
        lived_in(&mut h.app, theme);
        h.wait(0.4);
        h.click_text("Connecter");
        h.wait(0.4);
        h.shot(&format!("{to}/key-job-{name}.png"));
        h.key(Key::Esc, Mods::NONE);
        down(&mut h);
        h.click_text("Unsplash");
        h.wait(0.4);
        h.shot(&format!("{to}/key-tile-{name}.png"))
    }
}

/// Dictation on this computer: each person chooses the language they speak, those that are there first.
#[test]
fn the_language_that_is_spoken_is_chosen_before_its_file_comes() {
    let at = folder("spoken");
    std::fs::create_dir_all(at.join("ears")).unwrap();
    let files = [("fr-de.tzf.gz", "", 33_000_000), ("en-ru-uk.tzf.gz", "", 9), ("silero_vad.onnx.gz", "", 9), ("tinylid.bin.gz", "", 9), ("parakeet-tdt-0.6b-v3-Q4_K_M.gguf", "", 9), ("whisper-small-Q4_K_M.gguf", "", 171_630_656)];
    files[1..6].iter().for_each(|f| std::fs::write(at.join("ears").join(f.0), [7; 9]).unwrap());
    let mut h = window(Some(at.clone()), 900.0);
    h.app.hear_with("blood-stt".into(), "http://127.0.0.1:9/".into(), &files);
    h.click_text("Models");
    h.click_text("English");
    h.frame();
    let (there, other) = (h.find_all("English")[1], h.find("Russian").unwrap());
    assert!(there.y < other.y && other.y < h.find("Afrikaans").unwrap().y);
    // The others are further down, or a few letters away.
    assert!(!h.sees("French"));
    h.type_text("fre");
    h.wait(0.3);
    assert!(h.sees("French") && !h.sees("Afrikaans"));
    (0..3).for_each(|_| h.key(Key::Backspace, Mods::NONE));
    h.wait(0.3);
    if let Ok(to) = std::env::var("KALKA_SHOTS")
        && h.open_gpu()
    {
        h.scale = 2.0;
        for (theme, code) in [(Theme::Dark, "fr"), (Theme::Light, "en")] {
            h.app.own.prefs.set(|p| (p.theme, p.language) = (theme, code.into()));
            h.wait(0.3);
            h.shot(&format!("{to}/spoken-{code}.png"))
        }
    }
    h.click_text("Russian");
    h.wait(0.3);
    assert_eq!(h.app.own.prefs.spoken, "ru");
    assert_eq!(["Russian", "Afrikaans", "Download, 33 MB"].map(|w| h.sees(w)), [true, false, false]);
    // The larger models of that language: one that is there writes at once, and goes back to the light ones.
    h.click_text("TinyASR");
    h.wait(0.3);
    assert_eq!(["Parakeet v3", "Parakeet v2", "Whisper small", "172 MB"].map(|w| h.sees(w)), [true, false, true, true]);
    if let Ok(to) = std::env::var("KALKA_SHOTS")
        && h.open_gpu()
    {
        h.wait(0.3);
        h.shot(&format!("{to}/model.png"))
    }
    h.click_text("Parakeet v3");
    h.wait(0.3);
    assert!(h.app.own.prefs.hears == "Parakeet v3" && h.sees("Parakeet v3") && !h.sees("TinyASR"));
    // It does not have this one: the light ones hear it.
    h.app.own.prefs.set(|p| p.spoken = "af".into());
    h.wait(0.3);
    assert!(h.sees("TinyASR"));
    h.app.own.prefs.set(|p| p.spoken = "ru".into());
    h.wait(0.3);
    h.click_text("Parakeet v3");
    h.click_text("TinyASR");
    h.wait(0.3);
    assert!(h.app.own.prefs.hears.is_empty() && h.sees("TinyASR"));
    let _ = std::fs::remove_dir_all(at);
}

/// Each job of a model is given with the choice the chat has: by who serves them, with what each is good at.
#[test]
fn who_does_a_job_is_chosen_as_in_the_chat() {
    let mut h = window(None, 1500.0);
    let one = |id: &str, maker: &str, model: &str, name: &str| Served { id: id.into(), maker: maker.into(), model: model.into(), name: name.into(), ..Default::default() };
    h.app.own.prefs.set(|p| {
        p.served = (0..8).map(|i| one(&format!("m{i}"), "", &format!("mine-{i}"), &format!("Mine {i}"))).collect();
        (p.design_model, p.review_model) = ("key:m2".into(), String::new());
    });
    h.click_text("Models");
    h.wait(0.3);
    let line = |h: &Harness<Kalka>, title: &str| h.find(title).unwrap().center().1;
    let y = line(&h, "Design agent") + 9.0;
    let x = h.find_all("Mine 2").last().unwrap().center().0;
    h.click(x, y);
    h.wait(0.3);
    // With the agent, how much to think is there when the model can be told; nobody in particular is no choice.
    assert!(h.sees("Search models…") && !h.sees("Same as the agent") && h.find_all("Mine 2").len() == 3);
    shots(&mut h, "agent");
    h.type_text("mine 5");
    h.wait(0.3);
    h.key(Key::Enter, Mods::NONE);
    h.wait(0.3);
    assert!(h.app.own.prefs.design_model == "key:m5" && !h.sees("Search models…"));

    h.click_text("Advanced settings");
    h.wait(0.3);
    let (x, y) = (h.find("Same as the agent").unwrap().center().0, line(&h, "Review") + 9.0);
    h.click(x, y);
    h.wait(0.3);
    assert!(h.sees("Search models…") && !h.sees("Thinks"));
    shots(&mut h, "review");
    h.type_text("mine 7");
    h.key(Key::Enter, Mods::NONE);
    h.wait(0.3);
    assert_eq!(h.app.own.prefs.review_model, "key:m7");
    // Back to nobody in particular.
    h.click(h.find_all("Mine 7").last().unwrap().center().0, y);
    h.wait(0.3);
    h.type_text("same");
    h.key(Key::Enter, Mods::NONE);
    assert!(h.app.own.prefs.review_model.is_empty());
    // Where the computer that runs this has a program, the agent also says how much it thinks.
    h.app.own.prefs.set(|p| (p.design_model = "claude:opus".into(), p.served.truncate(2)).1);
    h.wait(0.3);
    if let Some(r) = h.find_all("Claude Opus").last().copied() {
        h.click(r.center().0, r.center().1);
        h.wait(0.3);
        assert!(h.sees("Thinks") && h.sees("xHigh"));
        shots(&mut h, "thinks");
        h.click_text("High");
        h.wait(0.3);
        assert!(h.app.own.prefs.effort == "high" && h.sees("Thinks"))
    }
}
/// Pictures of what is open, in `KALKA_SHOTS`.
fn shots(h: &mut Harness<Kalka>, name: &str) {
    if let Ok(to) = std::env::var("KALKA_SHOTS")
        && h.open_gpu()
    {
        h.scale = 2.0;
        for (theme, code) in [(Theme::Dark, "fr"), (Theme::Light, "en")] {
            h.app.own.prefs.set(|p| (p.theme, p.language) = (theme, code.into()));
            h.wait(0.3);
            h.shot(&format!("{to}/minds-{name}-{code}.png"))
        }
    }
}
