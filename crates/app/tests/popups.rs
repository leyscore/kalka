// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! What opens over the rest, one after the other, to judge how it looks, by hand:
//! `KALKA_DOC=folder KALKA_SHOTS=folder cargo test -p kalka-app --test popups`, with `KALKA_WORDS=fr` for the language.
use kalka_app::{Command, Kalka, Msg, Pop, Tab};
use kalka_prefs::Theme;
use kalka_ui::{Harness, Key, Mods};
use std::sync::Arc;
use std::time::Duration;

fn calm(h: &mut Harness<Kalka>) {
    for _ in 0..3 {
        std::thread::sleep(Duration::from_millis(80));
        h.wait(0.3)
    }
}

#[test]
fn all_that_opens() {
    let (Ok(doc), Ok(to)) = (std::env::var("KALKA_DOC"), std::env::var("KALKA_SHOTS")) else { return };
    for (end, theme) in [("light", Theme::Light), ("dark", Theme::Dark)] {
        let home = std::env::temp_dir().join(format!("kalka-popups-{}-{end}", std::process::id()));
        let (d, f) = kalka_files::open(doc.as_ref()).unwrap();
        let mut k = Kalka::new(Arc::new(|| {}));
        k.remember(home.clone());
        let mut tab = Tab::new(d, Some(f));
        tab.path = Some(doc.clone().into());
        k.add(tab);
        k.own.prefs.set(|p| (p.theme, p.language) = (theme, std::env::var("KALKA_WORDS").unwrap_or("fr".into())));
        let mut h = Harness::new(k, 1440.0, 900.0);
        assert!(h.open_gpu());
        h.scale = 2.0;
        h.wait(0.2);
        h.key(Key::Char('1'), Mods::SHIFT);
        calm(&mut h);
        let shot = |h: &mut Harness<Kalka>, name: &str| {
            calm(h);
            h.shot(&format!("{to}/{name}-{end}.png"));
            h.send(Msg::Pop(None));
            h.key(Key::Esc, Mods::NONE);
            h.key(Key::Esc, Mods::NONE)
        };
        let first = { let e = &h.app.now().edit; e.doc.layers(e.body()).next().unwrap() };
        for (name, c) in [("about", Command::About), ("keys", Command::Keys), ("palette", Command::Palette)] {
            h.send(Msg::Do(c));
            shot(&mut h, name)
        }
        for (name, p) in [("menu-help", Pop::Help), ("menu-zoom", Pop::Zoom), ("menu-layout", Pop::Layout), ("menu-app", Pop::App), ("bell", Pop::Bell), ("people", Pop::People), ("share", Pop::Share), ("menu-context", Pop::Context(760.0, 300.0))] {
            h.send(Msg::Pop(Some(p)));
            shot(&mut h, name)
        }
        let boards: Vec<_> = { let e = &h.app.now().edit; e.doc.layers(e.body()).collect() };
        h.app.now_mut().edit.pick(boards);
        h.send(Msg::Do(Command::Rename));
        h.frame();
        h.type_text("Escale $n");
        shot(&mut h, "rename");
        for (name, c) in [("prepare", Command::Prepare), ("automations", Command::Automations), ("draw-image", Command::Draw(kalka_app::Drawn::Image)), ("products", Command::Products)] {
            h.app.now_mut().edit.pick([first]);
            h.send(Msg::Do(c));
            shot(&mut h, name)
        }
        let words = { let d = &h.app.now().edit.doc; d.walk(first).find(|i| d.is_layer(*i) && !d.text_of(*i).trim().is_empty() && d.layers(*i).next().is_none()) };
        if let Some(words) = words {
            h.app.now_mut().edit.pick([words]);
            h.key(Key::Char('k'), Mods::CMD);
            shot(&mut h, "link")
        }
        for (name, c) in [("simplify", Command::SimplifyVector), ("offset", Command::OffsetPath)] {
            h.app.now_mut().edit.pick([first]);
            h.send(Msg::Do(c));
            shot(&mut h, name)
        }
        // A change that is not saved, then the tab closed.
        h.app.now_mut().edit.doc.set_style(first, "opacity", "0.98");
        h.frame();
        h.send(Msg::Do(Command::Revert));
        shot(&mut h, "revert");
        h.app.now_mut().edit.doc.set_style(first, "opacity", "0.97");
        h.frame();
        h.send(Msg::Do(Command::CloseTab));
        shot(&mut h, "close");
        drop(h);
        let _ = std::fs::remove_dir_all(home);
    }
}
