// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
use kalka_doc::Doc;
use kalka_gfx::Pattern;
use kalka_shade::{Preset, Shade, presets};

/// As the official app writes one.
const WRITTEN: &str = r#"{"preset":"swirl","colors":[{"r":0.043137,"g":0.05098,"b":0.101961,"a":1},{"r":1,"g":0.5,"b":0,"a":0.4}],"speed":0.5,"params":{"bands":0.3,"twist":0.1,"softness":0.2,"noise":0.2}}"#;

#[test]
fn what_is_read_is_written_the_same() {
    assert_eq!(Shade::read(WRITTEN).unwrap().write(), WRITTEN);
    for p in presets() {
        let s = p.shade();
        assert_eq!(Shade::read(&s.write()).unwrap().write(), s.write());
        assert!((p.least_colors()..=p.most_colors()).contains(&s.colors.len()));
    }
}

#[test]
fn what_cannot_be_drawn_is_none() {
    for bad in ["", "{}", "[1]", r#"{"preset":"fire","colors":[],"speed":1}"#, r#"{"preset":"warp","colors":[],"speed":1}"#, r#"{"preset":"warp","colors":[{"r":1}],"speed":1}"#] {
        assert_eq!(Shade::read(bad), None, "{bad}")
    }
}

#[test]
fn another_preset_keeps_what_it_can() {
    let swirl = Shade { speed: 1.5, ..Shade::read(WRITTEN).unwrap() };
    let balls = swirl.turned(Preset::named("metaballs").unwrap());
    assert_eq!((balls.colors, balls.speed), (swirl.colors.clone(), 1.5));
    // Rays want three colours, and a mesh is drawn on nothing.
    for other in ["god-rays", "mesh-gradient"] {
        let p = Preset::named(other).unwrap();
        assert_eq!(swirl.turned(p).colors, p.shade().colors)
    }
}

#[test]
fn a_count_is_a_whole_number() {
    let mut s = Shade::read(WRITTEN).unwrap();
    let bands = &s.preset.params()[0];
    assert_eq!(s.shown(bands), 4.0);
    s.set_shown(bands, 11.0);
    assert_eq!((s.param("bands"), s.shown(bands)), (1.0, 11.0));
    let g = s.ground((10.0, 10.0), 0.0);
    assert_eq!((g.pattern, g.settings[0], g.back[3], g.colors.len()), (Pattern::Swirl, 11.0, 1.0, 1));
    assert_eq!(s.stand_in(), "linear-gradient(135deg, rgb(11, 13, 26), rgba(255, 128, 0, 0.4))");
}

#[test]
fn a_layer_takes_one_and_gives_it_back() {
    let mut d = Doc::new();
    let id = d.read_layers("<div data-shader='{\"preset\":\"waves\",\"colors\":[{\"r\":0,\"g\":0,\"b\":0,\"a\":1},{\"r\":1,\"g\":1,\"b\":1,\"a\":1}],\"speed\":1,\"params\":{}}'></div>")[0];
    let was = Shade::of(&d, id).expect("one from an exported page");
    assert_eq!(was.preset.name(), "waves");
    assert!(!was.moves());
    Shade::give(Some(&was), &mut d, id);
    assert_eq!(Shade::of(&d, id), Some(was));
    Shade::give(None, &mut d, id);
    assert_eq!(d.node(id).attrs().len(), 1, "only its id stays")
}
