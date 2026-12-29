// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
use kalka_ui::*;

struct Later;
impl App for Later {
    type Msg = ();
    fn view<'a>(&'a self, ui: &mut Ui<'a, ()>) {
        ui.rect("all", bx().fill());
    }
    fn update(&mut self, _: (), _: &mut Cx) {}
    fn before_frame(&mut self, _: &mut kalka_gfx::Gpu, cx: &mut Cx) -> bool {
        cx.again_in(0.1);
        false
    }
}

/// The canvas is drawn sharp a moment after the last zoom, with no event to wake the window.
#[test]
fn what_is_asked_before_a_frame_is_not_forgotten() {
    let mut h = Harness::new(Later, 200.0, 100.0);
    if !h.open_gpu() {
        return;
    }
    h.wait(50.0);
    let first = h.host.wake().expect("a frame is due");
    h.wait(1.0);
    assert!((h.host.wake().expect("a frame is due") - first - 1.0).abs() < 0.01);
}
