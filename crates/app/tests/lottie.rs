// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! A Lottie file let go on the canvas, and its pace in the timeline. With `KALKA_SEE=folder` it takes pictures, of
//! the file `KALKA_LOTTIE` when there is one.
use kalka_app::{Kalka, Msg, Tab};
use kalka_doc::{Id, name};
use kalka_ui::Harness;
use std::sync::Arc;
use std::time::Duration;

type H = Harness<Kalka>;

fn calm(h: &mut H) {
    h.wait(0.2);
    std::thread::sleep(Duration::from_millis(100));
    h.until(|k| k.now().canvas.as_ref().is_some_and(|c| !c.is_busy()));
    h.frame()
}
fn see(h: &mut H, name: &str) {
    if let Ok(to) = std::env::var("KALKA_SEE") {
        h.scale = 2.0;
        (0..4).for_each(|_| calm(h));
        h.shot(&format!("{to}/lottie-{name}.png"));
        h.scale = 1.0;
        h.frame()
    }
}
/// Waits for the film of a layer to be another one than this.
fn filmed(h: &mut H, id: Id, was: &str) -> String {
    let src = |k: &Kalka| k.now().edit.doc.attr(id, name::SRC).to_string();
    h.until(|k| src(k).ends_with(".webp") && src(k) != was);
    calm(h);
    src(&h.app)
}
fn long(h: &H, src: &str) -> u128 {
    kalka_canvas::long_of(&h.app.now().files.read(src.trim_start_matches("../")).unwrap()).unwrap().as_millis()
}

#[test]
fn a_lottie_file_is_placed_filmed_and_slowed_down() {
    let dir = std::env::temp_dir().join(format!("kalka-lottie-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let own = r#"{"w":120,"h":120,"fr":30,"ip":0,"op":60,"layers":[{"ty":4,"ip":0,"op":60,"ks":{"p":{"k":[{"t":0,"s":[20,60]},{"t":60,"s":[100,60]}]}},"shapes":[{"ty":"gr","it":[{"ty":"el","p":{"k":[0,0]},"s":{"k":[40,40]}},{"ty":"fl","c":{"k":[1,0,0,1]},"o":{"k":100}},{"ty":"tr"}]}]}]}"#;
    let file = std::env::var("KALKA_LOTTIE").map_or_else(
        |_| {
            std::fs::write(dir.join("ball.json"), own).unwrap();
            dir.join("ball.json")
        },
        Into::into,
    );
    std::fs::write(dir.join("other.json"), "{}").unwrap();
    let is_mine = std::env::var("KALKA_LOTTIE").is_err();
    let mut d = kalka_files::blank();
    kalka_files::add_artboard(&mut d, 0, "Home", (0.0, 0.0, 560.0, 480.0));
    d.start_history();
    let mut k = Kalka::new(Arc::new(|| {}));
    k.add(Tab::new(d, None));
    let mut h = Harness::new(k, 1440.0, 900.0);
    if !h.open_gpu() {
        return;
    }
    calm(&mut h);
    h.send(Msg::Dropped(if is_mine { vec![dir.join("other.json"), file.clone()] } else { vec![file.clone()] }, Some((280.0, 240.0))));
    h.until(|k| k.now().edit.one().is_some());
    h.wait(0.3);
    assert_eq!(h.find("This file is not a Lottie animation").is_some(), is_mine);
    let id = h.app.now().edit.one().unwrap();
    let steps = h.app.now().edit.doc.steps();
    let first = filmed(&mut h, id, "");
    assert_eq!(h.app.now().edit.doc.steps(), steps, "the film belongs to the step that brought it");
    let whole = long(&h, &first);
    h.click_text("Prototype");
    h.send(kalka_app::Msg::Do(kalka_app::Command::Timeline));
    calm(&mut h);
    see(&mut h, "bande");
    if !is_mine {
        h.click_text("Slide");
        see(&mut h, "deux");
        return;
    }
    assert_eq!(whole, 2000);
    // Pulled twice as long, it goes half as fast.
    let grip = h.find("Speed").or_else(|| h.tipped("Speed")).unwrap();
    let (x, y) = grip.center();
    h.drag((x, y), (x + 120.0, y));
    calm(&mut h);
    let d = &h.app.now().edit.doc;
    assert!(d.attr(id, name::KALKA_LOTTIE).contains("\"speed\":0."), "{}", d.attr(id, name::KALKA_LOTTIE));
    let slow = filmed(&mut h, id, &first);
    assert!(long(&h, &slow) > whole + 300);
    h.app.now_mut().edit.undo();
    calm(&mut h);
    assert_eq!(h.app.now().edit.doc.attr(id, name::SRC), first);
    std::fs::remove_dir_all(dir).ok();
}
