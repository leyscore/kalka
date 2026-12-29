// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! How a frame behaves while it is played: what scrolls in it, what stays, and where it opens over a
//! screen.
use crate::words;
use kalka_doc::{Doc, Id};
use kalka_style::Rgba;
use kalka_style::props::{self, color, color_of};
use serde_json::Value;

words! {
    /// Which way what a frame holds can be scrolled.
    Overflow {
        None "NONE" "No scrolling",
        Across "HORIZONTAL" "Horizontal",
        Down "VERTICAL" "Vertical",
        Both "BOTH" "Both directions",
    }
}
words! {
    /// What a layer does when what is around it scrolls.
    Stays {
        No "SCROLLS" "Scroll with parent",
        Fixed "FIXED" "Fixed",
        Sticky "STICKY_SCROLLS" "Sticky",
    }
}
words! {
    /// Where a frame opens over a screen.
    Place {
        Center "CENTER" "Center",
        TopLeft "TOP_LEFT" "Top left",
        Top "TOP_CENTER" "Top center",
        TopRight "TOP_RIGHT" "Top right",
        BottomLeft "BOTTOM_LEFT" "Bottom left",
        Bottom "BOTTOM_CENTER" "Bottom center",
        BottomRight "BOTTOM_RIGHT" "Bottom right",
        ByHand "MANUAL" "Manual",
    }
}

const OVERFLOW: &str = "overflowDirection";
const STAYS: &str = "scrollBehavior";
const PLACE: &str = "overlayPositionType";
const OUTSIDE: &str = "overlayBackgroundInteraction";
const VEIL: &str = "overlayBackground";

fn word<T>(d: &Doc, id: Id, key: &str, of: fn(&str) -> Option<T>) -> Option<T> {
    props::member(d, id, key)?.as_str().and_then(of)
}
/// The word files take for granted is not written.
fn say(d: &mut Doc, id: Id, key: &'static str, word: &'static str, granted: &str) {
    props::set(d, id, [(key, (word != granted).then(|| Value::from(word)))])
}

pub fn overflow(d: &Doc, id: Id) -> Overflow {
    word(d, id, OVERFLOW, Overflow::of).unwrap_or(Overflow::None)
}
pub fn set_overflow(d: &mut Doc, id: Id, to: Overflow) {
    say(d, id, OVERFLOW, to.word(), "NONE")
}
pub fn stays(d: &Doc, id: Id) -> Stays {
    word(d, id, STAYS, Stays::of).unwrap_or(Stays::No)
}
/// How far from the top the style of an element has it stay, as `position: sticky` does: only as long as
/// what holds it is there.
pub fn sticks(d: &Doc, id: Id) -> Option<f32> {
    if d.look(id, "position") != "sticky" {
        return None;
    }
    d.look(id, "top").trim().trim_end_matches("px").parse().ok()
}
pub fn set_stays(d: &mut Doc, id: Id, to: Stays) {
    say(d, id, STAYS, to.word(), "SCROLLS")
}
pub fn place(d: &Doc, id: Id) -> Place {
    word(d, id, PLACE, Place::of).unwrap_or(Place::Center)
}
pub fn set_place(d: &mut Doc, id: Id, to: Place) {
    say(d, id, PLACE, to.word(), "CENTER")
}
/// It closes on a click beside it.
pub fn closes_outside(d: &Doc, id: Id) -> bool {
    props::member(d, id, OUTSIDE).is_some_and(|v| v == "CLOSE_ON_CLICK_OUTSIDE")
}
pub fn set_closes_outside(d: &mut Doc, id: Id, to: bool) {
    props::set(d, id, [(OUTSIDE, to.then(|| Value::from("CLOSE_ON_CLICK_OUTSIDE")))])
}
/// The colour between it and the screen.
pub fn veil(d: &Doc, id: Id) -> Option<Rgba> {
    let v = props::member(d, id, VEIL).filter(Value::is_object)?;
    Some(color_of(Some(&v), QUARTER))
}
pub fn set_veil(d: &mut Doc, id: Id, to: bool) {
    props::set(d, id, [(VEIL, to.then(|| color(QUARTER)))])
}
const QUARTER: Rgba = Rgba { r: 0.0, g: 0.0, b: 0.0, a: 0.25 };

#[cfg(test)]
mod tests {
    use super::*;
    use crate::guess::tests::{at, site};
    use kalka_doc::name::KALKA_PROPS;

    #[test]
    fn what_is_taken_for_granted_is_not_written() {
        let mut d = site();
        let id = at(&d, "login");
        set_overflow(&mut d, id, Overflow::Down);
        set_stays(&mut d, id, Stays::Sticky);
        set_place(&mut d, id, Place::ByHand);
        set_closes_outside(&mut d, id, true);
        set_veil(&mut d, id, true);
        assert_eq!(
            d.attr(id, KALKA_PROPS),
            r#"{"overflowDirection":"VERTICAL","overlayBackground":{"a":0.25,"b":0,"g":0,"r":0},"overlayBackgroundInteraction":"CLOSE_ON_CLICK_OUTSIDE","overlayPositionType":"MANUAL","scrollBehavior":"STICKY_SCROLLS"}"#
        );
        assert_eq!((overflow(&d, id), stays(&d, id), place(&d, id), closes_outside(&d, id), veil(&d, id)), (Overflow::Down, Stays::Sticky, Place::ByHand, true, Some(QUARTER)));
        set_overflow(&mut d, id, Overflow::None);
        set_stays(&mut d, id, Stays::No);
        set_place(&mut d, id, Place::Center);
        set_closes_outside(&mut d, id, false);
        set_veil(&mut d, id, false);
        assert!(!d.has_attr(id, KALKA_PROPS))
    }
}
