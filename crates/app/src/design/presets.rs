// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Frames of a known size, proposed while the frame tool waits for a gesture.
use super::Msg;
use super::bits::*;
use crate::{Kalka, t};
use kalka_edit::Tool;
use kalka_ui::theme::*;
use kalka_ui::{Enter, bx, title, txt};

type Size = (f32, f32, &'static str);
#[rustfmt::skip]
const PRESETS: &[(&str, &[Size])] = &[
    ("Phone", &[(402.0, 874.0, "iPhone 17"), (402.0, 874.0, "iPhone 16 & 17 Pro"), (393.0, 852.0, "iPhone 16"), (440.0, 956.0, "iPhone 16 & 17 Pro Max"), (430.0, 932.0, "iPhone 16 Plus"), (420.0, 912.0, "iPhone Air"), (430.0, 932.0, "iPhone 14 & 15 Pro Max"), (393.0, 852.0, "iPhone 14 & 15 Pro"), (390.0, 844.0, "iPhone 13 & 14"), (428.0, 926.0, "iPhone 14 Plus"), (412.0, 917.0, "Android Compact"), (700.0, 840.0, "Android Medium")]),
    ("Tablet", &[(744.0, 1133.0, "iPad mini 8.3"), (1440.0, 960.0, "Surface Pro 8"), (834.0, 1194.0, "iPad Pro 11\""), (1024.0, 1366.0, "iPad Pro 12.9\""), (1280.0, 800.0, "Android Expanded")]),
    ("Desktop", &[(1280.0, 832.0, "MacBook Air"), (1512.0, 982.0, "MacBook Pro 14\""), (1728.0, 1117.0, "MacBook Pro 16\""), (1440.0, 1024.0, "Desktop"), (1440.0, 1024.0, "Wireframe"), (1280.0, 720.0, "TV")]),
    ("Presentation", &[(1920.0, 1080.0, "Slide 16:9"), (1024.0, 768.0, "Slide 4:3")]),
    ("Watch", &[(187.0, 223.0, "Apple Watch Series 10 42mm"), (208.0, 248.0, "Apple Watch Series 10 46mm"), (176.0, 215.0, "Apple Watch 41mm"), (198.0, 242.0, "Apple Watch 45mm"), (184.0, 224.0, "Apple Watch 44mm"), (162.0, 197.0, "Apple Watch 40mm")]),
    ("Paper", &[(595.0, 842.0, "A4"), (420.0, 595.0, "A5"), (297.0, 420.0, "A6"), (612.0, 792.0, "Letter"), (792.0, 1224.0, "Tabloid")]),
    ("Social media", &[(1200.0, 675.0, "Twitter post"), (1500.0, 500.0, "Twitter header"), (1200.0, 630.0, "Facebook post"), (820.0, 312.0, "Facebook cover"), (1080.0, 1350.0, "Instagram post"), (1080.0, 1920.0, "Instagram story"), (400.0, 300.0, "Dribbble shot"), (800.0, 600.0, "Dribbble shot HD"), (1584.0, 396.0, "LinkedIn cover")]),
    ("Figma community", &[(128.0, 128.0, "Plugin icon"), (1680.0, 240.0, "Profile banner"), (1920.0, 1080.0, "Plugin / file cover")]),
    ("Archive", &[(375.0, 812.0, "iPhone 13 mini"), (320.0, 568.0, "iPhone SE"), (428.0, 926.0, "iPhone 13 Pro Max"), (390.0, 844.0, "iPhone 13 / 13 Pro"), (414.0, 896.0, "iPhone 11 Pro Max"), (375.0, 812.0, "iPhone 11 Pro / X"), (414.0, 736.0, "iPhone 8 Plus"), (375.0, 667.0, "iPhone 8"), (360.0, 640.0, "Android Small"), (360.0, 800.0, "Android Large"), (411.0, 731.0, "Google Pixel 2"), (411.0, 823.0, "Google Pixel 2 XL"), (768.0, 1024.0, "iPad mini 5"), (1368.0, 912.0, "Surface Pro 4"), (1152.0, 700.0, "MacBook"), (1440.0, 900.0, "MacBook Pro"), (1500.0, 1000.0, "Surface Book"), (156.0, 195.0, "Apple Watch 42mm"), (136.0, 170.0, "Apple Watch 38mm"), (1280.0, 720.0, "iMac"), (512.0, 342.0, "Macintosh 128k")]),
];

pub fn view(ui: &mut U, k: &Kalka) {
    ui.row("frame", bx().fill_w().h(36.0).mid(), |ui| {
        ui.text(t("Frame"), title());
    });
    for (i, (name, sizes)) in PRESETS.iter().enumerate() {
        let open = k.design.sizes == Some(i);
        ui.row(("group", i), bx().fill_w().h(32.0).settles().mid().gap(8.0), |ui| {
            ui.fold_mark(open, 12.0, INK_FAINT);
            ui.text(t(name), txt(13.0).color(if open || ui.hot() { INK } else { INK_MUTED }));
        })
        .on_click(msg(Msg::Sizes(i)));
        for (j, (w, h, name)) in sizes.iter().enumerate().take_while(|_| open) {
            ui.row(("size", j), bx().fill_w().h(30.0).enter(Enter::From(0.0, -8.0, 0.03 * j.min(8) as f32)).mid().gap(8.0).pads(20.0, 0.0, 8.0, 0.0).round(6.0).hover(FIELD), |ui| {
                ui.text(*name, txt(13.0).fill());
                ui.text(format!("{w} × {h}"), txt(12.0).color(INK_FAINT));
            })
            .on_click(msg(Msg::NewFrame(i, j)));
        }
    }
}

/// Room between the screens of a page.
const GAP: f32 = 80.0;
/// Puts a frame of that size after the ones there are, and shows it.
pub fn add(k: &mut Kalka, group: usize, at: usize) {
    let Some((w, h, name)) = PRESETS.get(group).and_then(|g| g.1.get(at)).copied() else { return };
    let page = k.now().edit.page;
    k.now_mut().with_sight(|e, c| {
        let here = c.boards().filter(|b| e.doc.page_of(b.0) == Some(page)).map(|b| b.1);
        let (x, y) = here.fold(None, |at: Option<(f32, f32)>, r| Some(at.map_or((r.right(), r.y), |a| (a.0.max(r.right()), a.1.min(r.y))))).map_or((0.0, 0.0), |a| (a.0 + GAP, a.1));
        e.doc.begin("Add a frame");
        let id = kalka_files::add_artboard(&mut e.doc, page, name, (x, y, w, h));
        e.doc.commit();
        e.pick([id]);
        e.tool = Tool::Move
    });
    k.design.show = true
}
