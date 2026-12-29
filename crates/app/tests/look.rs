// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The editor with a real design in it, to judge how it looks, by hand:
//! `KALKA_DOC=folder KALKA_SHOTS=folder cargo test -p kalka-app --test look`
use kalka_app::{Kalka, Tab};
use kalka_prefs::Theme;
use kalka_ui::{Harness, Key, Mods};
use std::sync::Arc;
use std::time::Duration;

#[test]
fn the_editor_with_a_real_design() {
    let (Ok(doc), Ok(to)) = (std::env::var("KALKA_DOC"), std::env::var("KALKA_SHOTS")) else { return };
    for (name, theme) in [("light", Theme::Light), ("dark", Theme::Dark)] {
        let (d, f) = kalka_files::open(doc.as_ref()).unwrap();
        let mut k = Kalka::new(Arc::new(|| {}));
        k.add(Tab::new(d, Some(f)));
        k.own.prefs.set(|p| (p.theme, p.language) = (theme, std::env::var("KALKA_WORDS").unwrap_or("en".into())));
        let mut h = Harness::new(k, 1440.0, 900.0);
        assert!(h.open_gpu());
        h.scale = 2.0;
        h.wait(0.2);
        h.key(Key::Char('1'), Mods::SHIFT);
        for _ in 0..3 {
            std::thread::sleep(Duration::from_millis(400));
            h.until(|k| k.now().canvas.as_ref().is_some_and(|c| !c.is_busy()));
            h.frame()
        }
        h.shot(&format!("{to}/look-{name}.png"));
        h.app.panel = Some(kalka_app::Panel::Agent);
        h.wait(0.5);
        h.shot(&format!("{to}/agent-{name}.png"));
        h.app.panel = Some(kalka_app::Panel::Layers);
        h.wait(0.5);
        // The third colour, changed everywhere.
        let red = h.tipped("#DC2F1C");
        if let Some(r) = red {
            h.click(r.center().0, r.center().1);
            h.wait(0.3);
            h.shot(&format!("{to}/color-{name}.png"));
        }
    }
}

/// Every panel, for the review of the style: `KALKA_DOC`, `KALKA_SHOTS`, `KALKA_WORDS` as above.
#[test]
fn every_panel() {
    use kalka_app::Panel::*;
    let (Ok(doc), Ok(to)) = (std::env::var("KALKA_DOC"), std::env::var("KALKA_SHOTS")) else { return };
    let (d, f) = kalka_files::open(doc.as_ref()).unwrap();
    let mut k = Kalka::new(Arc::new(|| {}));
    let home = std::env::temp_dir().join(format!("kalka-look-{}", std::process::id()));
    k.remember(home.clone());
    let mut tab = Tab::new(d, Some(f));
    tab.path = Some(doc.clone().into());
    k.add(tab);
    let theme = if std::env::var("KALKA_DARK").is_ok() { Theme::Dark } else { Theme::Light };
    k.own.prefs.set(|p| (p.theme, p.language) = (theme, std::env::var("KALKA_WORDS").unwrap_or("en".into())));
    let mut h = Harness::new(k, 1440.0, 900.0);
    assert!(h.open_gpu());
    h.scale = 2.0;
    h.wait(0.2);
    h.key(Key::Char('1'), Mods::SHIFT);
    for (i, p) in [Project, Assets, Variables, Code, Folder, History, Comments, Lint].into_iter().enumerate() {
        h.app.panel = Some(p);
        for _ in 0..3 {
            std::thread::sleep(Duration::from_millis(100));
            h.wait(0.3);
        }
        h.shot(&format!("{to}/panel-{i}-{p:?}.png"));
    }
    // Nothing picked: the panel of issues has nothing to list.
    let none = h.find(kalka_app::t("Selection")).unwrap().center();
    h.click(none.0, none.1);
    h.wait(0.5);
    h.shot(&format!("{to}/issues-none.png"));
    // A project agents know something of.
    {
        use kalka_notes::memory::{self, Decision};
        let d = &mut h.app.now_mut().edit.doc;
        memory::set_brief(d, memory::BRIEF[0].0, "Des gens qui offrent des conserves, et ceux qui les mangent");
        memory::set_brief(d, memory::BRIEF[1].0, "On ne voit pas ce qu'il y a dans une boîte avant de l'ouvrir");
        memory::add_rule(d, "Jamais de photo : que des dessins à plat", 1);
        memory::add_rule(d, "Les prix toujours avec deux chiffres après la virgule", 2);
        memory::decide(d, &Decision { id: "a".into(), title: "Couleur de l'accueil".into(), chosen: "Jaune vif".into(), rejected: vec!["Bleu nuit".into()], by: "Camille".into(), source: "versions".into(), at: 1_766_700_000_000, ..Default::default() });
        memory::add_link(d, "Fishwife", "https://eatfishwife.com", 3);
        h.app.panel = Some(Project);
        h.wait(0.5);
        h.shot(&format!("{to}/project-some.png"));
    }
    // Versions, once there are some.
    h.app.panel = Some(History);
    let first = { let e = &h.app.now().edit; e.doc.layers(e.body()).next().unwrap() };
    for (i, name) in ["Avant la couleur", "Titre plus grand", ""].iter().enumerate() {
        let e = &mut h.app.now_mut().edit;
        e.doc.set_style(first, "opacity", ["0.9", "0.5", "1"][i]);
        h.wait(0.2);
        if !name.is_empty() {
            h.send(kalka_app::Msg::Do(kalka_app::Command::Part(kalka_app::Deed::NameVersion)));
            h.wait(0.2);
            h.type_text(name);
            h.wait(0.2);
            h.shot(&format!("{to}/versions-naming.png"));
            h.key(Key::Enter, Mods::NONE);
        }
        for _ in 0..10 {
            std::thread::sleep(Duration::from_millis(100));
            h.wait(0.1)
        }
    }
    h.shot(&format!("{to}/versions-some.png"));
    drop(h);
    let _ = std::fs::remove_dir_all(home);
}

/// How things move, as a film: `KALKA_DOC` as above, and `KALKA_FILM`, a file of frames of 1440 by 900 points, RGBA, 60 a
/// second, for `ffmpeg -f rawvideo`. With `KALKA_ISLAND`, the rail of the wide canvas alone, at twice the size. A ring shows the pointer.
#[test]
fn how_it_moves() {
    use kalka_app::Panel::*;
    use kalka_ui::{Button, Event};
    use std::io::Write;
    let (Ok(doc), Ok(to)) = (std::env::var("KALKA_DOC"), std::env::var("KALKA_FILM")) else { return };
    let (d, f) = kalka_files::open(doc.as_ref()).unwrap();
    let mut k = Kalka::new(Arc::new(|| {}));
    let home = std::env::temp_dir().join(format!("kalka-film-{}", std::process::id()));
    k.remember(home.clone());
    let mut tab = Tab::new(d, Some(f));
    tab.path = Some(doc.clone().into());
    k.add(tab);
    let theme = if std::env::var("KALKA_DARK").is_ok() { Theme::Dark } else { Theme::Light };
    k.own.prefs.set(|p| (p.theme, p.language) = (theme, std::env::var("KALKA_WORDS").unwrap_or("en".into())));
    // Something to see at Home.
    std::fs::create_dir_all(&home).unwrap();
    for (i, n) in ["Escale", "Conserverie", "Vaelund", "Atelier Nord", "Quai 12", "Pomelo"].iter().enumerate() {
        let to = home.join(format!("{n}.kalka"));
        assert!(std::process::Command::new("cp").arg("-r").args([std::path::Path::new(&doc), &to]).status().unwrap().success());
        k.own.prefs.set(|p| p.recent.push(kalka_prefs::Recent { path: to.to_string_lossy().into(), at: 1_798_270_000 - i as i64 * 40_000 }))
    }
    let mut h = Harness::new(k, 1440.0, 900.0);
    assert!(h.open_gpu());
    h.wait(0.2);
    h.key(Key::Char('1'), Mods::SHIFT);
    for _ in 0..5 {
        std::thread::sleep(Duration::from_millis(100));
        h.wait(0.3)
    }
    h.moves();
    let mut out = std::io::BufWriter::new(std::fs::File::create(to).unwrap());
    let mut hand = (300.0, 500.0);
    let mut film = |h: &mut Harness<Kalka>, seconds: f32, to: (f32, f32)| {
        let (from, n) = (hand, (seconds * 60.0).round().max(1.0) as u32);
        for i in 1..=n {
            if from != to {
                let t = i as f32 / n as f32;
                let t = t * t * (3.0 - 2.0 * t);
                hand = (from.0 + (to.0 - from.0) * t, from.1 + (to.1 - from.1) * t);
                h.event(Event::Move { x: hand.0, y: hand.1 })
            }
            h.wait(1.0 / 60.0);
            let (w, _, mut p) = h.pixels().unwrap();
            let (s, big) = (h.scale, 9 * h.scale as i32);
            for y in -big..=big {
                for x in -big..=big {
                    let far = ((x * x + y * y) as f32).sqrt() / s;
                    let at = ((hand.1 * s) as i32 + y) * w as i32 + (hand.0 * s) as i32 + x;
                    if far < 9.0 && at >= 0 && let Some(c) = p.get_mut(at as usize * 4..at as usize * 4 + 3) {
                        c.iter_mut().for_each(|c| *c = if far > 6.5 { 255 } else { (*c as u32 * 4 / 10) as u8 })
                    }
                }
            }
            out.write_all(&p).unwrap()
        }
    };
    // The rail alone, as an island: at twice the size.
    if std::env::var("KALKA_ISLAND").is_ok() {
        h.scale = 2.0;
        h.app.panel = Some(Layers);
        h.send(kalka_app::Msg::Do(kalka_app::Command::Wide));
        h.wait(1.0);
        for (words, stays) in [("Layers", 1.0), ("Assets", 0.9), ("Code", 1.0), ("Agent", 1.2), ("Comments", 1.2), ("Comments", 0.9), ("Project", 1.0), ("Layers", 1.2), ("Help", 1.4)] {
            let r = h.tipped(kalka_app::t(words)).unwrap();
            // Beside the icon, for it to be seen.
            let at = (r.center().0 + 11.0, r.center().1 + 11.0);
            film(&mut h, 0.45, at);
            if words != "Layers" || stays > 1.0 {
                h.event(Event::Down(Button::Left));
                h.event(Event::Up(Button::Left));
            }
            film(&mut h, stays, at);
        }
        return;
    }
    // The buttons of the rail, from the top.
    let at = |i: usize| (22.0, 74.0 + 16.0 + i as f32 * 36.0);
    // The second part alone, once the first is known.
    let short = std::env::var("KALKA_PART").is_ok();
    for (i, s) in [(3, 3.6), (7, 3.0), (5, 3.0), (6, 3.2), (1, 0.7), (4, 0.9), (2, 0.6)].into_iter().skip(if short { 7 } else { 0 }) {
        film(&mut h, 0.4, at(i));
        h.event(Event::Down(Button::Left));
        film(&mut h, 0.08, at(i));
        h.event(Event::Up(Button::Left));
        film(&mut h, s, at(i))
    }
    assert!(h.app.panel == Some(Layers));
    if !short {
        // One is carried down.
        film(&mut h, 0.4, at(0));
        h.event(Event::Down(Button::Left));
        film(&mut h, 1.1, at(4));
        film(&mut h, 0.7, at(3));
        h.event(Event::Up(Button::Left));
        film(&mut h, 0.6, at(3));
        // The menu that says what is in the rail, then the one of the app.
        for at in [at(10), (20.0, 15.0)] {
        film(&mut h, 0.4, at);
        h.event(Event::Down(Button::Left));
        film(&mut h, 0.06, at);
        h.event(Event::Up(Button::Left));
        film(&mut h, 0.9, at);
        h.key(Key::Esc, Mods::NONE);
        film(&mut h, 0.4, at)
    }
    }
    // The canvas over the whole window, taken by the handle at its top.
    film(&mut h, 0.3, (700.0, 420.0));
    h.send(kalka_app::Msg::Do(kalka_app::Command::Wide));
    film(&mut h, 1.2, (700.0, 420.0));
    film(&mut h, 0.6, (720.0, 11.0));
    film(&mut h, 1.4, (720.0, 11.0));
    h.send(kalka_app::Msg::Do(kalka_app::Command::Wide));
    // Tools, tabs, then Home and its folders.
    for c in ["Rectangle", "Text", "Move"] {
        if let Some(r) = h.tipped(c) {
            film(&mut h, 0.4, r.center());
            h.event(Event::Down(Button::Left));
            film(&mut h, 0.06, r.center());
            h.event(Event::Up(Button::Left));
            film(&mut h, 0.5, r.center())
        }
    }
    h.send(kalka_app::Msg::Do(kalka_app::Command::New));
    film(&mut h, 0.8, (240.0, 22.0));
    for at in [(150.0, 22.0), (240.0, 22.0), (82.0, 22.0)] {
        film(&mut h, 0.4, at);
        h.event(Event::Down(Button::Left));
        film(&mut h, 0.06, at);
        h.event(Event::Up(Button::Left));
        film(&mut h, 0.7, at)
    }
    film(&mut h, 1.0, (600.0, 640.0));
    film(&mut h, 0.8, (900.0, 640.0));
    let _ = std::fs::remove_dir_all(home);
}

/// The panel of each kind of layer, for the review of the style: `KALKA_SHOTS`, `KALKA_WORDS` and `KALKA_DARK` as above.
#[test]
fn every_kind_of_layer() {
    let (Ok(to), true) = (std::env::var("KALKA_SHOTS"), std::env::var("KALKA_KINDS").is_ok()) else { return };
    let mut d = kalka_files::blank();
    let board = kalka_files::add_artboard(&mut d, 0, "Accueil", (0.0, 0.0, 720.0, 900.0));
    let html = r##"<div data-kalka-name="Carte" style="position:absolute;left:60px;top:80px;width:360px;display:flex;flex-direction:column;gap:16px;padding:24px;border-radius:20px;background:#ffffff;border:1px solid #e4e4e0;box-shadow:0 12px 32px rgba(20,20,10,.12)"><h2 data-kalka-name="Titre" style="margin:0;font:600 28px/34px Geist;letter-spacing:-0.02em;color:#1a1a17">Un café à deux pas</h2><p data-kalka-name="Texte" style="margin:0;font:400 15px/24px Geist;color:#6a6a62">Des grains torréfiés le matin, servis tout le jour.</p><button data-kalka-name="Bouton" style="align-self:flex-start;padding:10px 18px;border:0;border-radius:10px;background:#c2570c;color:#fff;font:500 14px/20px Geist">Réserver</button></div>
<div data-kalka-name="Fond" style="position:absolute;left:460px;top:80px;width:200px;height:200px;border-radius:24px;background:linear-gradient(135deg,#f5a524,#c2570c)"></div>
<svg data-kalka-name="Icône" style="position:absolute;left:460px;top:320px" width="80" height="80" viewBox="0 0 24 24" fill="none" stroke="#1a1a17" stroke-width="2"><path d="M4 12h16M12 4v16"/></svg>
<div data-kalka-name="Grille" style="position:absolute;left:60px;top:420px;width:360px;display:grid;grid-template-columns:1fr 1fr;gap:12px"><div style="height:80px;background:#e4e4e0"></div><div style="height:80px;background:#e4e4e0"></div></div>
<img data-kalka-name="Photo" alt="" style="position:absolute;left:460px;top:440px;width:200px;height:140px;object-fit:cover" src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='20' height='14'%3E%3Crect width='20' height='14' fill='%23385'/%3E%3C/svg%3E">"##;
    d.read_nodes(html, board);
    d.start_history();
    let mut k = Kalka::new(Arc::new(|| {}));
    k.add(Tab::new(d, None));
    let theme = if std::env::var("KALKA_DARK").is_ok() { Theme::Dark } else { Theme::Light };
    k.own.prefs.set(|p| (p.theme, p.language) = (theme, std::env::var("KALKA_WORDS").unwrap_or("en".into())));
    let mut h = Harness::new(k, 1440.0, 1500.0);
    assert!(h.open_gpu());
    h.scale = 2.0;
    h.wait(0.2);
    for names in ["Accueil", "Carte", "Titre", "Bouton", "Fond", "Icône", "Grille", "Photo", "Titre+Texte"] {
        let e = &mut h.app.now_mut().edit;
        let ids: Vec<_> = e.doc.walk(e.body()).filter(|i| e.doc.is_layer(*i) && names.split('+').any(|n| e.doc.layer_name(*i) == n)).collect();
        e.pick(ids);
        h.wait(0.3);
        std::thread::sleep(Duration::from_millis(120));
        h.wait(0.3);
        h.shot(&format!("{to}/kind-{names}.png"))
    }
    // The other tab, then the menus.
    let proto = kalka_app::t("Prototype");
    h.click_text(proto);
    for name in ["", "Carte", "Bouton"] {
        let e = &mut h.app.now_mut().edit;
        let ids: Vec<_> = e.doc.walk(e.body()).filter(|i| e.doc.is_layer(*i) && e.doc.layer_name(*i) == name).collect();
        e.pick(ids);
        h.wait(0.6);
        h.shot(&format!("{to}/proto-{name}.png"))
    }
    h.click_text(kalka_app::t("Design"));
    h.press(700.0, 700.0, kalka_ui::Button::Right);
    h.wait(0.5);
    h.shot(&format!("{to}/menu-context.png"));
    h.key(Key::Esc, Mods::NONE);
    h.click(26.0, 22.0);
    h.wait(0.5);
    h.shot(&format!("{to}/menu-main.png"));
    if let Some(r) = h.find(kalka_app::t("View")) {
        h.move_to(r.x + 5.0, r.center().1);
        h.wait(0.6);
        h.shot(&format!("{to}/menu-view.png"))
    }
    h.key(Key::Esc, Mods::NONE);
    // What takes a place of its own, then the wide canvas.
    let pick = |h: &mut Harness<Kalka>, name: &str| {
        let e = &mut h.app.now_mut().edit;
        let ids: Vec<_> = e.doc.walk(e.body()).filter(|i| e.doc.is_layer(*i) && e.doc.layer_name(*i) == name).collect();
        e.pick(ids);
        h.wait(0.6)
    };
    pick(&mut h, "Carte");
    for (c, name) in [(kalka_app::Command::Timeline, "timeline"), (kalka_app::Command::Wide, "wide-timeline"), (kalka_app::Command::Timeline, "wide")] {
        h.send(kalka_app::Msg::Do(c));
        h.wait(0.8);
        std::thread::sleep(Duration::from_millis(150));
        h.wait(0.3);
        h.shot(&format!("{to}/{name}.png"))
    }
    h.send(kalka_app::Msg::Do(kalka_app::Command::Wide));
    pick(&mut h, "Photo");
    h.shot(&format!("{to}/photo.png"));
    h.send(kalka_app::Msg::Do(kalka_app::Command::Launch));
    h.wait(0.8);
    h.shot(&format!("{to}/launch.png"))
}
