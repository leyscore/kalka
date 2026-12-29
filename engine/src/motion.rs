//! Motion path (offset-path): where it places an element, and at which angle.
use crate::maths::Maths;
use crate::geom::*;
use crate::paint::shape_path;
use crate::fonts::Seg;
use crate::raster::Path;
use crate::stroke::{path_len, point_at, RRect};
use crate::style::*;
use std::rc::Rc;

/// Containing block seen by the path: its reference box, its outline, and the place of the element inside.
pub struct Room {
    pub size: (f32, f32),
    pub outline: Path,
    /// Corner of the element from that of the reference box
    pub off: (f32, f32),
}

/// Displacement from the transform point `o`; `own`: box of the element.
/// The result applies in the space of the transform point.
pub fn place(st: &Style, own: (f32, f32), o: (f32, f32), room: &Room, svg: bool, url: impl Fn(&str) -> Option<Path>) -> Option<M4> {
    let p = st.offset_path.as_ref()?;
    let (w, h) = room.size;
    let r = Rect::new(0.0, 0.0, w, h);
    let start = match &st.offset_pos {
        OffPos::Normal => (w / 2.0, h / 2.0),
        OffPos::Auto => room.off,
        OffPos::At(x, y) => (x.raw(w), y.raw(h)),
    };
    let here = Some((LP::Px(start.0), LP::Px(start.1)));
    let along = |p: &Path, off: (f32, f32)| {
        let len = path_len(p);
        let d = st.offset_dist.raw(len);
        let d = if matches!(p.last(), Some(Seg::Z)) && len > 0.0 && d != len { d.rem_euclid(len) } else { d.clamp(0.0, len) };
        let (x, y, a) = point_at(p, d).or_else(|| match p.first() {
            // Without a length, the element stays at the start
            Some(Seg::M(x, y)) => Some((*x, *y, 0.0)),
            _ => None,
        })?;
        Some((x - off.0, y - off.1, a.to_degrees()))
    };
    let (x, y, a) = match &p.0 {
        // Outside an SVG drawing, path() starts from the corner of the element itself
        Way::Shape(s @ Shape::Path(..)) => along(&shape_path(s, &r, &r), if svg { room.off } else { (0.0, 0.0) })?,
        Way::Shape(Shape::Circle(e, None)) => along(&shape_path(&Shape::Circle(e.clone(), here), &r, &r), room.off)?,
        Way::Shape(Shape::Ellipse(a, b, None)) => along(&shape_path(&Shape::Ellipse(a.clone(), b.clone(), here), &r, &r), room.off)?,
        Way::Shape(s) => along(&shape_path(s, &r, &r), room.off)?,
        Way::Box => along(&room.outline, room.off)?,
        Way::Url(u) => match url(u) {
            Some(p) => along(&p, room.off)?,
            None => (0.0, 0.0, 0.0),
        },
        Way::Ray(ray) => {
            let (cx, cy) = ray.at.as_ref().map_or(start, |p| (p.0.raw(w), p.1.raw(h)));
            let (s, c) = ray.angle.to_radians().sin_cos_();
            let corner = |far: bool| {
                let d = [(0.0, 0.0), (w, 0.0), (0.0, h), (w, h)].map(|p: (f32, f32)| (p.0 - cx).hypot_(p.1 - cy));
                d.into_iter().reduce(|a, b| if (a > b) == far { a } else { b }).unwrap()
            };
            let sides = [cx.abs(), (w - cx).abs(), cy.abs(), (h - cy).abs()];
            let len = match ray.size {
                Reach::ClosestSide => sides.into_iter().fold(f32::MAX, f32::min),
                Reach::FarthestSide => sides.into_iter().fold(0.0, f32::max),
                Reach::ClosestCorner => corner(false),
                Reach::FarthestCorner => corner(true),
                // Up to the edge of the box, in the direction of the ray
                Reach::Sides => {
                    if cx < 0.0 || cy < 0.0 || cx > w || cy > h {
                        0.0
                    } else {
                        let to = |d: f32, p: f32, l: f32| if d.abs() < 1e-6 { f32::MAX } else if d > 0.0 { (l - p) / d } else { -p / d };
                        to(s, cx, w).min(to(-c, cy, h))
                    }
                }
            };
            let len = if ray.contain { (len - own.0.max(own.1) / 2.0).max(0.0) } else { len };
            let d = st.offset_dist.raw(len);
            (cx + s * d - room.off.0, cy - c * d - room.off.1, ray.angle - 90.0)
        }
    };
    let a = if st.offset_rot.0 { a } else { 0.0 } + st.offset_rot.1;
    let (ax, ay) = st.offset_anchor.as_ref().map_or(o, |z| (z.0.raw(own.0), z.1.raw(own.1)));
    Some(M4::translate(x - o.0, y - o.1, 0.0).mul(&M4::rotate(0.0, 0.0, 1.0, a)).mul(&M4::translate(o.0 - ax, o.1 - ay, 0.0)))
}

/// Reference box for want of a known containing block.
pub fn page(w: f32, h: f32, off: (f32, f32)) -> Room {
    Room { size: (w, h), outline: RRect::rect(Rect::new(0.0, 0.0, w, h)).path(), off }
}
#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Reach {
    ClosestSide,
    FarthestSide,
    ClosestCorner,
    FarthestCorner,
    Sides,
}
#[derive(Clone, PartialEq, Debug)]
pub struct Ray {
    pub angle: f32,
    pub size: Reach,
    pub contain: bool,
    pub at: Option<(LP, LP)>,
}
#[derive(Clone, PartialEq, Debug)]
pub enum Way {
    Shape(Shape),
    Ray(Ray),
    Url(Rc<str>),
    /// The outline of the reference box
    Box,
}
/// Starting point of rays, and of circles without a centre.
#[derive(Clone, PartialEq, Debug)]
pub enum OffPos {
    Normal,
    Auto,
    At(LP, LP),
}
