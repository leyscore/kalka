// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Pebble does what is said while it is said. The words are given as a voice would bring them: no microphone, no model.
use kalka_app::{Kalka, Tab};
use kalka_prefs::{Served, Speech};
use kalka_ui::Harness;
use std::sync::Arc;

const PAGE: &str = r#"<div data-kalka-name="Hero" style="display:flex;flex-direction:column;align-items:flex-start;gap:24px;padding:72px 64px 40px">
<h1 style="margin:0;font-size:56px;line-height:60px;font-weight:700;color:#1c1917">Letters worth keeping</h1>
<p style="margin:0;font-size:18px;line-height:28px;color:#57534e;width:520px">Rare stamps from small post offices, sent to your door each month.</p>
<div data-kalka-name="Actions" style="display:flex;gap:16px;align-items:center">
<button data-kalka-name="Buy button" style="padding:14px 22px;border:0;border-radius:8px;background-color:#1c1917;color:#ffffff;font-size:16px;font-weight:600">Buy the box</button>
<button data-kalka-name="Visit button" style="padding:14px 22px;border:0;border-radius:8px;background-color:#d6d3d1;color:#1c1917;font-size:16px;font-weight:600">See stamps</button>
</div></div>
<div data-kalka-name="Collection" style="display:flex;gap:20px;padding:24px 64px">
<div data-kalka-name="Card" style="width:270px;height:190px;border-radius:16px;background-color:#f3d9b1"></div>
<div data-kalka-name="Card" style="width:270px;height:190px;border-radius:16px;background-color:#bcd4c6"></div>
<div data-kalka-name="Card" style="width:270px;height:190px;border-radius:16px;background-color:#c9c5e8"></div>
</div>"#;

fn open(language: &str) -> Option<Harness<Kalka>> {
    let mut k = Kalka::new(Arc::new(|| {}));
    let mut tab = Tab::new(kalka_files::blank(), None);
    let e = &mut tab.edit;
    let board = kalka_files::add_artboard(&mut e.doc, 0, "Home", (0.0, 0.0, 960.0, 640.0));
    e.doc.read_inner(PAGE, board);
    e.doc.start_history();
    k.add(tab);
    k.panel = None;
    let model = Served { id: "a".into(), name: "Test model".into(), address: "http://127.0.0.1:9".into(), speech: Speech::Messages, model: "m".into(), ..Default::default() };
    k.own.prefs.set(|p| (p.served, p.design_model, p.language, p.voice_control) = (vec![model], "key:a".into(), language.into(), true));
    let mut h = Harness::new(k, 1280.0, 800.0);
    if !h.open_gpu() {
        return None;
    }
    h.until(|k| k.now().canvas.as_ref().is_some_and(|c| !c.is_busy()));
    h.moves();
    h.app.now_mut().with_sight(|e, c| e.zoom_to_fit(c));
    settle(&mut h);
    Some(h)
}
fn settle(h: &mut Harness<Kalka>) {
    h.until(|k| k.now().canvas.as_ref().is_some_and(|c| !c.is_busy()))
}
/// So long goes by, frame by frame.
fn lasts(h: &mut Harness<Kalka>, seconds: f64) {
    for _ in 0..(seconds * 60.0).ceil() as usize {
        h.wait(1.0 / 60.0);
        settle(h)
    }
}
fn id(h: &Harness<Kalka>, name: &str) -> u32 {
    let d = &h.app.now().edit.doc;
    d.walk(d.pages()[0].body).find(|i| d.is_layer(*i) && d.layer_name(*i) == name).unwrap_or_else(|| panic!("no {name}"))
}
fn look(h: &Harness<Kalka>, name: &str, prop: &str) -> String {
    h.app.now().edit.doc.look(id(h, name), prop).into_owned()
}
/// The person's own pointer is over this layer; gives where it is in the window.
fn over(h: &mut Harness<Kalka>, i: u32) -> (f32, f32) {
    let t = h.app.now();
    let r = t.canvas.as_ref().unwrap().rect_of(&t.edit.doc, i).unwrap();
    let (x, y) = t.edit.camera.to_view(r.x + r.w * 0.3, r.center().1);
    // The rail is at the left of the canvas, the bar over it.
    let at = (x + 52.0, y + 800.0 - t.edit.view.1);
    h.move_to(at.0, at.1);
    h.wait(0.02);
    at
}
fn is_near(h: &Harness<Kalka>, name: &str) -> bool {
    let t = h.app.now();
    let r = t.canvas.as_ref().unwrap().rect_of(&t.edit.doc, id(h, name)).unwrap();
    h.app.live_pointer().is_some_and(|(x, y)| r.grown(12.0).holds(x, y))
}

#[test]
fn nothing_of_it_is_there_until_it_is_switched_on() {
    use kalka_app::commands::{Command, can};
    assert!(!kalka_prefs::Prefs::default().voice_control);
    let Some(mut h) = open("en") else { return };
    let has = |h: &Harness<Kalka>| h.tipped("Talk to Pebble").is_some();
    assert!(has(&h) && can(&h.app, Command::Live));
    h.app.say_live("The buy button, in");
    lasts(&mut h, 0.3);
    assert!(h.app.live_pointer().is_some());
    // Switched off while it listens, it stops.
    h.app.own.prefs.set(|p| p.voice_control = false);
    h.app.say_live("The buy button, in red");
    lasts(&mut h, 1.5);
    assert!(!has(&h) && !can(&h.app, Command::Live));
    assert!(!look(&h, "Buy button", "background-color").contains("dc2626"));
    h.key(kalka_ui::Key::Char('j'), kalka_ui::Mods { shift: true, ..kalka_ui::Mods::NONE });
    lasts(&mut h, 0.3);
    assert!(!h.sees("Say what to change"));
    assert_eq!(h.app.lived().0, 0)
}

#[test]
fn it_goes_there_before_the_sentence_ends_and_does_each_thing_once_said() {
    let Some(mut h) = open("fr") else { return };
    let i = id(&h, "Visit button");
    over(&mut h, i);
    h.app.say_live("Ce");
    lasts(&mut h, 0.2);
    h.app.say_live("Ce bouton,");
    lasts(&mut h, 0.4);
    assert!(is_near(&h, "Visit button"), "{:?}", h.app.live_pointer());
    assert_eq!(look(&h, "Visit button", "font-size"), "16px");
    h.app.say_live("Ce bouton, plus");
    lasts(&mut h, 0.2);
    h.app.say_live("Ce bouton, plus grand,");
    lasts(&mut h, 0.3);
    let half: f32 = look(&h, "Visit button", "font-size").trim_end_matches("px").parse().unwrap();
    assert!(half > 16.0, "it has begun");
    lasts(&mut h, 0.3);
    assert_eq!((look(&h, "Visit button", "font-size").as_str(), look(&h, "Visit button", "background-color").as_str()), ("20px", "#d6d3d1"));
    h.app.say_live("Ce bouton, plus grand, en bleu.");
    lasts(&mut h, 0.6);
    let blue = look(&h, "Visit button", "background-color");
    assert!(blue.to_lowercase().contains("2563eb") || blue.contains("37, 99, 235") || blue.contains("37 99 235"), "{blue}");
    // Each is one step to take back.
    assert_eq!(h.app.now().edit.doc.steps(), 2);

    // The other one gets both, and this one is as it was.
    lasts(&mut h, 1.2);
    h.app.say_live("Ce bouton, plus grand, en bleu. Non, l'autre.");
    lasts(&mut h, 1.8);
    assert_eq!((look(&h, "Visit button", "font-size").as_str(), look(&h, "Visit button", "background-color").as_str()), ("16px", "#d6d3d1"));
    assert_eq!((look(&h, "Buy button", "font-size"), look(&h, "Buy button", "background-color")), ("20px".into(), blue));
    let (given, took) = h.app.lived();
    assert!(took.iter().all(|t| *t < 0.25), "{took:?}");
    assert_eq!(given, 0);
    println!("from the words to the gesture: {took:?}");
}

#[test]
fn words_that_change_take_back_what_they_did_and_the_rest_goes_to_the_agent() {
    let Some(mut h) = open("en") else { return };
    h.app.say_live("make the title blue");
    lasts(&mut h, 0.6);
    let was = "#1c1917";
    assert_ne!(look(&h, "Letters worth keeping", "color"), was);
    h.app.say_live("make the title red");
    lasts(&mut h, 0.7);
    assert_eq!(h.app.now().edit.doc.steps(), 1);
    h.app.say_live("make the title red like the stamps on the cards");
    lasts(&mut h, 0.1);
    assert_eq!(look(&h, "Letters worth keeping", "color"), was);
    assert_eq!((h.app.now().edit.doc.steps(), h.app.lived().0), (0, 0));
    lasts(&mut h, 1.3);
    assert_eq!((h.app.now().edit.doc.steps(), h.app.lived().0), (0, 1));
    // It went whole, once.
    h.app.panel = Some(kalka_app::rail::Panel::Agent);
    lasts(&mut h, 0.3);
    assert!(h.sees("make the title red like the stamps on the cards"));
    assert_eq!(h.app.lived().0, 1)
}

#[test]
fn what_the_person_did_since_is_not_taken_back() {
    let Some(mut h) = open("en") else { return };
    h.app.say_live("make the title blue");
    lasts(&mut h, 1.8);
    let blue = look(&h, "Letters worth keeping", "color");
    let card = id(&h, "Collection");
    let e = &mut h.app.now_mut().edit;
    e.doc.begin("Mine");
    e.doc.set_style(card, "opacity", "0.5");
    e.doc.commit();
    h.app.say_live("make the title blue no");
    lasts(&mut h, 2.2);
    assert_eq!((look(&h, "Letters worth keeping", "color"), look(&h, "Collection", "opacity")), (blue, "0.5".into()));
    // "Delete" waits for what it is about, and never takes what was not said.
    let n = h.app.now().edit.doc.steps();
    h.app.say_live("make the title blue no delete");
    lasts(&mut h, 0.5);
    assert_eq!(h.app.now().edit.doc.steps(), n);
    h.app.say_live("make the title blue no delete the Buy button");
    lasts(&mut h, 0.6);
    let d = &h.app.now().edit.doc;
    assert!(!d.walk(d.pages()[0].body).any(|i| d.is_layer(i) && d.layer_name(i) == "Buy button"));
    assert!(d.walk(d.pages()[0].body).any(|i| d.is_layer(i) && d.layer_name(i) == "Visit button"))
}

#[test]
fn it_writes_what_is_said_and_its_words_stay_readable() {
    let Some(mut h) = open("fr") else { return };
    h.app.say_live("Le bouton Visit, écris voir la collection");
    lasts(&mut h, 1.4);
    let d = &h.app.now().edit.doc;
    assert_eq!((d.text_of(id(&h, "Visit button")).trim(), d.steps()), ("Voir la collection", 1));
    // A pause, then something else about the same button.
    h.app.say_live("Le bouton Visit, écris voir la collection en bleu");
    lasts(&mut h, 0.6);
    assert_eq!(look(&h, "Visit button", "color").to_lowercase(), "#ffffff")
}

/// As a film, `KALKA_FILM`: frames of 2560 by 1600 pixels, RGBA, 60 a second. The words come at the pace of a voice.
#[test]
fn the_film() {
    use std::io::Write;
    let Ok(to) = std::env::var("KALKA_FILM") else { return };
    let Some(mut h) = open("fr") else { return };
    h.scale = 2.0;
    let mut out = std::io::BufWriter::new(std::fs::File::create(to).unwrap());
    let mut film = |h: &mut Harness<Kalka>, hand: (f32, f32), seconds: f64| {
        for _ in 0..(seconds * 60.0).round() as u32 {
            h.wait(1.0 / 60.0);
            settle(h);
            let (w, _, mut p) = h.pixels().unwrap();
            // The person's pointer, that the system draws: an arrow with a white edge.
            for y in 0..44 {
                for x in 0..32 {
                    let is_in = |x: i32, y: i32| x >= 0 && y >= x * 8 / 10 && y <= 34 - x * 4 / 10 && x <= 22;
                    let edge = is_in(x, y) && !(is_in(x - 3, y) && is_in(x + 3, y) && is_in(x, y - 4) && is_in(x, y + 3));
                    if is_in(x, y) {
                        let at = (((hand.1 * 2.0) as i32 + y) * w as i32 + (hand.0 * 2.0) as i32 + x) as usize * 4;
                        p[at..at + 3].fill(if edge { 255 } else { 0 })
                    }
                }
            }
            out.write_all(&p).unwrap()
        }
    };
    let i = id(&h, "Visit button");
    let mut hand = over(&mut h, i);
    film(&mut h, hand, 0.6);
    h.app.say_live("");
    film(&mut h, hand, 0.8);
    let mut said = String::new();
    for (words, pause) in [
        ("Ce bouton, plus grand, en bleu.", 1.5), ("Non, l'autre.", 1.9), ("Le titre en violet foncé.", 1.5), ("Un peu plus petit.", 1.5),
        ("Cette carte en rose, plus arrondie.", 1.8), ("Le bouton Buy, écris Recevoir la boîte.", 2.4),
    ] {
        if words.starts_with("Cette") {
            let i = { let d = &h.app.now().edit.doc; d.walk(d.pages()[0].body).filter(|i| d.is_layer(*i) && d.layer_name(*i) == "Card").nth(1).unwrap() };
            let to = over(&mut h, i);
            let from = hand;
            for n in 1..=20 {
                let part = 1.0 - (1.0 - n as f32 / 20.0).powi(3);
                hand = (from.0 + (to.0 - from.0) * part, from.1 + (to.1 - from.1) * part);
                h.move_to(hand.0, hand.1);
                film(&mut h, hand, 1.0 / 60.0)
            }
        }
        for w in words.split(' ') {
            if !said.is_empty() {
                said.push(' ')
            }
            said.push_str(w);
            h.app.say_live(&said);
            film(&mut h, hand, 0.13 + 0.035 * w.len() as f64)
        }
        film(&mut h, hand, pause)
    }
    assert!(h.app.now().edit.doc.outer_html(h.app.now().edit.body()).contains("Recevoir la boîte"))
}

/// The true program that hears and a true voice, on demand: `KALKA_EARS`, a folder that holds `blood-stt`, `said.wav`
/// (16,000 samples a second) and the files of its models for French. It says when each word and each gesture came.
#[test]
fn a_true_voice() {
    let Ok(from) = std::env::var("KALKA_EARS") else { return };
    let Some(mut h) = open("fr") else { return };
    let folder = std::env::temp_dir().join(format!("kalka-live-{}", std::process::id()));
    std::fs::create_dir_all(folder.join("ears")).unwrap();
    let files = ["fr-de.tzf.gz", "silero_vad.onnx.gz", "tinylid.bin.gz"].map(|f| (f, "", std::fs::copy(format!("{from}/{f}"), folder.join("ears").join(f)).unwrap()));
    let served = h.app.own.prefs.served.clone();
    h.app.own = kalka_prefs::Own::open(folder.clone(), 0, Arc::new(|| {}));
    h.app.own.prefs.set(|p| (p.served, p.design_model, p.language, p.dictation, p.spoken, p.voice_control) = (served, "key:a".into(), "fr".into(), "computer".into(), "fr".into(), true));
    h.app.hear_with(format!("{from}/blood-stt").into(), String::new(), &files);
    let sound: Vec<f32> = std::fs::read(format!("{from}/said.wav")).unwrap()[44..].as_chunks::<2>().0.iter().map(|b| i16::from_le_bytes(*b) as f32 / 32768.0).collect();
    let long = sound.len() as f64 / 16_000.0;
    h.app.speak_with(sound, String::new());
    let i = id(&h, "Visit button");
    let at = h.tipped("Parler à Pebble").unwrap().center();
    h.click(at.0, at.1);
    over(&mut h, i);
    let start = std::time::Instant::now();
    let (mut last, mut words, mut gestures) = (start, String::new(), 0);
    while start.elapsed().as_secs_f64() < long + 1.0 {
        std::thread::sleep(std::time::Duration::from_millis(8));
        let now = std::time::Instant::now();
        h.wait((now - last).as_secs_f64() as _);
        last = now;
        let at = start.elapsed().as_secs_f64();
        if h.app.heard_live() != words {
            words = h.app.heard_live().into();
            println!("{at:6.2}  {words}")
        }
        if h.app.lived().1.len() > gestures {
            gestures = h.app.lived().1.len();
            println!("{at:6.2}  = gesture {gestures}")
        }
    }
    println!("steps {}, given to the agent {}", h.app.now().edit.doc.steps(), h.app.lived().0);
    let _ = std::fs::remove_dir_all(folder);
}
