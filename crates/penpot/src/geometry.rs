// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Where layers stand. Penpot has everything in the coordinates of the page: the box a layer would be
//! without its turn, and how it is turned about its middle, whatever it is in.
use crate::css::{Css, n4, percent, px};
use crate::{is_copy, num, on, shape};
use kalka_foreign::word;
use kalka_vector::{Matrix, Pt, pt};
use serde_json::Value;

/// Where a layer is on its page.
#[derive(Clone, Copy)]
pub struct Stand {
    /// Its middle.
    pub at: Pt,
    pub size: [f64; 2],
    /// Turned, or mirrored; never slanted nor stretched.
    pub turn: Matrix,
}
impl Stand {
    pub const PAGE: Stand = Stand { at: Pt { x: 0.0, y: 0.0 }, size: [0.0; 2], turn: Matrix::SAME };

    pub fn of(n: &Value) -> Stand {
        let r = &n["selrect"];
        let own = |k: &str| num(&r[k], num(&n[k], 0.0));
        let size = [own("width").max(0.0), own("height").max(0.0)];
        let at = pt(own("x") + size[0] / 2.0, own("y") + size[1] / 2.0);
        let t = &n["transform"];
        let m = Matrix { a: num(&t["a"], 1.0), b: num(&t["b"], 0.0), c: num(&t["c"], 0.0), d: num(&t["d"], 1.0), e: 0.0, f: 0.0 };
        let long = [m.a.hypot(m.b), m.c.hypot(m.d)];
        let square = long.iter().all(|x| (x - 1.0).abs() < 0.02) && (m.a * m.c + m.b * m.d).abs() < 0.02;
        if square {
            return Stand { at, size, turn: tidy(m) };
        }
        // A path pulled out of shape is what its points say.
        if matches!(word(n, "type"), "path" | "bool")
            && let Some(b) = shape::points(n).path.bounds()
        {
            let s = b.size();
            return Stand { at: b.min.mix(b.max, 0.5), size: [s.x, s.y], turn: Matrix::SAME };
        }
        let turned = if long[0] > 1e-6 { Matrix::turn(m.angle()) } else { Matrix::SAME };
        Stand { at, size, turn: turned }
    }
    fn half(&self) -> Pt {
        pt(self.size[0] / 2.0, self.size[1] / 2.0)
    }
    /// The corner of its box, before it is turned.
    pub fn corner(&self) -> [f64; 2] {
        let c = self.at - self.half();
        [c.x, c.y]
    }
    /// From its own corner to the page.
    fn out(&self) -> Matrix {
        let c = self.corner();
        Matrix::moved(c[0], c[1]) * self.turn.about(self.half())
    }
    /// From the page to its own corner.
    pub fn back(&self) -> Matrix {
        self.out().back().unwrap_or(Matrix::SAME)
    }
    /// From the corner of a layer to this one's.
    pub fn inside(&self, o: &Stand) -> Matrix {
        self.back() * o.out()
    }
    /// How another is to this one, as if this one was the page.
    fn see(&self, o: &Stand) -> Stand {
        Stand { at: self.back().on(o.at), size: o.size, turn: tidy(self.turn.back().unwrap_or(Matrix::SAME) * o.turn) }
    }
    /// How far it reaches past its box on each side when turned.
    fn reach(&self) -> [f64; 2] {
        let ([w, h], t) = (self.size, self.turn);
        [(t.a * w).abs() + (t.c * h).abs() - w, (t.b * w).abs() + (t.d * h).abs() - h].map(|x| x / 2.0)
    }
}
/// Quarter turns made exact.
fn tidy(m: Matrix) -> Matrix {
    let near = |x: f64| if (x - x.round()).abs() < 1e-5 { x.round() } else { x };
    Matrix { a: near(m.a), b: near(m.b), c: near(m.c), d: near(m.d), e: 0.0, f: 0.0 }
}

/// What is around a layer.
#[derive(Clone, Copy)]
pub struct Up<'f> {
    pub kind: Kind,
    pub stand: Stand,
    /// The layer itself; none on the page.
    pub of: Option<&'f Value>,
    /// It is a group, which has no place of its own to hold things by.
    pub group: bool,
    /// What is in it follows its size.
    pub grows: bool,
    /// It is in a copy of a component: the nearest copy.
    pub copied: bool,
    pub head: Option<&'f Value>,
    /// How far back from its place in the line the layer goes.
    pub shift: f64,
    /// The length that those filling a line start from.
    pub base: f64,
    /// Layers in it are over one another.
    pub over: bool,
}
#[derive(Clone, Copy, PartialEq)]
pub enum Kind {
    Page,
    /// It places what it holds by hand.
    Free,
    Row,
    Column,
    Grid,
}
impl Up<'_> {
    pub const PAGE: Up<'static> = Up { kind: Kind::Page, stand: Stand::PAGE, of: None, group: false, grows: false, copied: false, head: None, shift: 0.0, base: 0.0, over: false };

    /// How it holds this layer: one can be placed by hand among others that are laid out.
    pub fn holds(&self, n: &Value) -> Kind {
        if matches!(self.kind, Kind::Row | Kind::Column | Kind::Grid) && on(n, "layoutItemAbsolute") { Kind::Free } else { self.kind }
    }
}

/// Which of a layer's sides keep their distance or their length, along one line.
#[derive(PartialEq)]
enum Hold {
    Start,
    End,
    Both,
    Middle,
    Scale,
}
fn hold(n: &Value, up: &Up, wide: bool) -> Hold {
    match word(n, if wide { "constraintsH" } else { "constraintsV" }) {
        _ if !up.grows => Hold::Start,
        "left" | "top" => Hold::Start,
        "right" | "bottom" => Hold::End,
        "leftright" | "topbottom" => Hold::Both,
        "center" => Hold::Middle,
        "scale" => Hold::Scale,
        _ if up.group => Hold::Scale,
        _ => Hold::Start,
    }
}
/// Whether a layer gets longer with what it is in.
pub fn stretches(n: &Value) -> bool {
    matches!(word(n, "constraintsH"), "leftright" | "scale") || matches!(word(n, "constraintsV"), "topbottom" | "scale")
}

/// Where a layer stands and how large it is. `hug`: the sides that what it holds gives. `drawn`: a picture
/// or a drawing, which two distances do not stretch.
pub fn place(n: &Value, up: Up, hug: [bool; 2], drawn: bool, css: &mut Css) {
    let is = up.stand.see(&Stand::of(n));
    let corner = is.corner();
    let kind = up.holds(n);
    // A drawing without any height would not show its line.
    let size = if drawn { is.size.map(|x| x.max(1.0)) } else { is.size };
    let mut at = Css::default();
    for (i, wide) in [(0, true), (1, false)] {
        let (long, start, room) = (size[i], corner[i], up.stand.size[i]);
        let (name, first, last) = if wide { ("width", "left", "right") } else { ("height", "top", "bottom") };
        if kind != Kind::Free {
            if !hug[i] && !fills(n, up, i) {
                css.put(name, px(long))
            }
            continue;
        }
        let end = room - start - long;
        let how = if room <= 0.0 { Hold::Start } else { hold(n, &up, wide) };
        if !hug[i] {
            css.put(name, match how {
                Hold::Scale => percent(long / room),
                Hold::Both if drawn => format!("calc(100% - {})", px(start + end)),
                Hold::Both => String::new(),
                _ => px(long),
            })
        }
        match how {
            Hold::Start => at.put(first, px(start)),
            Hold::End => at.put(last, px(end)),
            Hold::Both => {
                at.put(first, px(start));
                at.put(if hug[i] || drawn { "" } else { last }, px(end))
            }
            Hold::Middle => {
                let off = start - room / 2.0;
                at.put(first, format!("calc(50% {} {})", if off < 0.0 { "-" } else { "+" }, px(off.abs())))
            }
            Hold::Scale => at.put(first, percent(start / room)),
        }
    }
    if kind == Kind::Free {
        css.put("position", "absolute");
        css.add(&at)
    }
    let m = is.turn;
    if m.det() > 0.0 {
        css.put("transform", if m.is_same() { String::new() } else { format!("rotate({}deg)", n4(m.angle())) })
    } else {
        // Mirrored: from side to side, or from top to bottom, with what is left of its turn.
        let across = (-m.b).atan2(-m.a).to_degrees();
        let (turn, flip) = if across.abs() > 90.0 + 1e-6 { (m.angle(), "scale(1, -1)") } else { (across, "scale(-1, 1)") };
        css.put("transform", if turn.abs() < 1e-4 { flip.into() } else { format!("rotate({}deg) {flip}", n4(turn)) })
    }
    if matches!(kind, Kind::Row | Kind::Column | Kind::Grid) {
        // Penpot lays out the room a turned layer takes, CSS the box it was.
        let [x, y] = is.reach().map(|r| if r.abs() < 0.01 { 0.0 } else { r });
        let [mut t, r, b, mut l] = margins(n);
        *if kind == Kind::Row { &mut l } else { &mut t } += up.shift;
        let all = [t + y, r + x, b + y, l + x];
        if all.iter().any(|m| *m != 0.0) {
            css.put("margin", crate::css::sides(all))
        }
    }
}
/// Top, right, bottom, left.
pub fn margins(n: &Value) -> [f64; 4] {
    let m = &n["layoutItemMargin"];
    let [t, r, b, l] = ["m1", "m2", "m3", "m4"].map(|k| num(&m[k], 0.0));
    if word(n, "layoutItemMarginType") == "multiple" { [t, r, b, l] } else { [t, r, t, r] }
}
/// Whether a layer in a layout takes the room there is, along one line.
pub fn fills(n: &Value, up: Up, line: usize) -> bool {
    matches!(up.holds(n), Kind::Row | Kind::Column | Kind::Grid) && crate::layout::sizing(n)[line] == "fill"
}
/// The layer a layer is a copy of, when the file says one.
pub fn copied_from(n: &Value) -> &str {
    let from = word(n, "shapeRef");
    if from.is_empty() && is_copy(n) { word(n, "componentId") } else { from }
}
