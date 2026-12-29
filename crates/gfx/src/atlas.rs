// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Room in textures: rows that empty and join for pictures, shelves for letters.

/// Side of a layer of the pictures' texture.
pub(crate) const LAYER: u32 = 1024;

/// Where a picture is in the pictures' texture.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Slot {
    pub layer: u32,
    pub x: u32,
    pub y: u32,
    /// What it takes, a little more than the picture.
    w: u32,
    h: u32,
}

/// A band of a layer, as wide as it.
struct Row {
    y: u32,
    h: u32,
    /// Free from here, this wide; from left to right, never two that touch.
    free: Vec<(u32, u32)>,
}

impl Row {
    fn new(y: u32, h: u32) -> Row {
        Row { y, h, free: vec![(0, LAYER)] }
    }
    fn is_empty(&self) -> bool {
        self.free == [(0, LAYER)]
    }
}

/// Cuts layers in rows of about the height of what is in them. A row left empty joins its neighbours.
#[derive(Default)]
pub(crate) struct Room {
    /// The rows of each layer, from the top, that cover it whole.
    layers: Vec<Vec<Row>>,
    /// Texels taken.
    pub used: u64,
}

/// The height of the row for a picture: few different ones, so that rows serve again.
fn tall(h: u32) -> u32 {
    h.next_multiple_of(match h {
        0..=128 => 16,
        129..=256 => 32,
        _ => 64,
    })
}

impl Room {
    pub fn layers(&self) -> u32 {
        self.layers.len() as u32
    }
    /// Takes room for a picture of `w` × `h`; `None` when a layer has to be added first.
    pub fn take(&mut self, w: u32, h: u32) -> Option<Slot> {
        if w > LAYER || h > LAYER || w == 0 || h == 0 {
            return None;
        }
        let (w, h) = (w.next_multiple_of(4), tall(h));
        let fits = |r: &Row| r.h == h && !r.is_empty() && r.free.iter().any(|f| f.1 >= w);
        let (l, r) = self.find(fits).or_else(|| {
            let (l, r) = self.find(|r| r.is_empty() && r.h >= h)?;
            let rows = &mut self.layers[l];
            let (y, left) = (rows[r].y, rows[r].h - h);
            rows[r].h = h;
            if left > 0 {
                rows.insert(r + 1, Row::new(y + h, left))
            }
            Some((l, r))
        })?;
        let row = &mut self.layers[l][r];
        let i = row.free.iter().position(|f| f.1 >= w)?;
        let x = row.free[i].0;
        if row.free[i].1 == w {
            row.free.remove(i);
        } else {
            row.free[i].0 += w;
            row.free[i].1 -= w
        }
        self.used += (w * h) as u64;
        Some(Slot { layer: l as u32, x, y: row.y, w, h })
    }
    /// The first that will do: what is full stays at the front, and the last layers empty themselves.
    fn find(&self, good: impl Fn(&Row) -> bool) -> Option<(usize, usize)> {
        self.layers.iter().enumerate().find_map(|(l, rows)| Some((l, rows.iter().position(&good)?)))
    }
    pub fn add_layer(&mut self) {
        self.layers.push(vec![Row::new(0, LAYER)])
    }
    pub fn give_back(&mut self, s: Slot) {
        let rows = &mut self.layers[s.layer as usize];
        let Ok(mut r) = rows.binary_search_by_key(&s.y, |r| r.y) else { return };
        let free = &mut rows[r].free;
        let i = free.partition_point(|f| f.0 < s.x);
        free.insert(i, (s.x, s.w));
        if i + 1 < free.len() && s.x + s.w == free[i + 1].0 {
            free[i].1 += free.remove(i + 1).1
        }
        if i > 0 && free[i - 1].0 + free[i - 1].1 == s.x {
            free[i - 1].1 += free.remove(i).1
        }
        self.used -= (s.w * s.h) as u64;
        if !rows[r].is_empty() {
            return;
        }
        if r + 1 < rows.len() && rows[r + 1].is_empty() {
            rows[r].h += rows.remove(r + 1).h
        }
        if r > 0 && rows[r - 1].is_empty() {
            r -= 1;
            rows[r].h += rows.remove(r + 1).h
        }
    }
    /// Layers at the end with nothing in them.
    pub fn spare(&self) -> u32 {
        self.layers.iter().rev().take_while(|rows| rows.len() == 1 && rows[0].is_empty()).count() as u32
    }
    pub fn drop_layers(&mut self, n: u32) {
        self.layers.truncate(self.layers.len() - n as usize)
    }
}

/// Places small boxes in rows of about their height.
pub(crate) struct Shelves {
    side: u32,
    /// Top, height, and where the next box goes.
    rows: Vec<(u32, u32, u32)>,
    bottom: u32,
}

impl Shelves {
    pub fn new(side: u32) -> Shelves {
        Shelves { side, rows: vec![], bottom: 0 }
    }
    pub fn clear(&mut self) {
        self.rows.clear();
        self.bottom = 0
    }
    pub fn take(&mut self, w: u32, h: u32) -> Option<(u32, u32)> {
        // A texel between boxes, so none shows beside another.
        let (w, h) = (w + 1, h + 1);
        if w > self.side {
            return None;
        }
        let tall = h.next_multiple_of(4);
        if let Some(r) = self.rows.iter_mut().find(|r| r.1 == tall && r.2 + w <= self.side) {
            r.2 += w;
            return Some((r.2 - w, r.0));
        }
        if self.bottom + tall > self.side {
            return None;
        }
        self.rows.push((self.bottom, tall, w));
        self.bottom += tall;
        Some((0, self.bottom - tall))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pictures_never_overlap_and_their_room_comes_back_whole() {
        let mut a = Room::default();
        a.add_layer();
        a.add_layer();
        let mut got: Vec<Slot> = vec![];
        let mut n = 7u32;
        for i in 0..4000 {
            n = n.wrapping_mul(1_103_515_245).wrapping_add(12_345);
            let (w, h) = (1 + (n >> 8) % 300, 1 + (n >> 18) % 400);
            match a.take(w, h) {
                Some(s) => {
                    assert!(s.w >= w && s.h >= h && s.x + s.w <= LAYER && s.y + s.h <= LAYER);
                    for t in got.iter().filter(|t| t.layer == s.layer) {
                        assert!(s.x >= t.x + t.w || t.x >= s.x + s.w || s.y >= t.y + t.h || t.y >= s.y + s.h, "{i}")
                    }
                    got.push(s)
                }
                None => {
                    for _ in 0..1 + (n >> 5) % 8 {
                        if !got.is_empty() {
                            a.give_back(got.swap_remove((n >> 9) as usize % got.len()))
                        }
                    }
                }
            }
            assert_eq!(a.used, got.iter().map(|s| (s.w * s.h) as u64).sum::<u64>());
        }
        for s in got {
            a.give_back(s)
        }
        assert_eq!((a.used, a.spare()), (0, 2));
        assert!(a.take(1024, 1024).is_some());
        assert_eq!(a.spare(), 1);
        assert!(a.take(1025, 1).is_none())
    }

    #[test]
    fn small_pictures_fill_a_layer() {
        let mut a = Room::default();
        a.add_layer();
        let n = std::iter::from_fn(|| a.take(40, 70)).count();
        assert!(n as u32 * 40 * 70 > LAYER * LAYER * 8 / 10, "{n}")
    }

    #[test]
    fn a_full_shelf_says_so() {
        let mut s = Shelves::new(32);
        assert_eq!(s.take(20, 10), Some((0, 0)));
        assert_eq!(s.take(20, 10), Some((0, 12)));
        assert_eq!(s.take(8, 11), Some((21, 0)));
        assert_eq!(s.take(40, 4), None);
        assert_eq!(s.take(4, 20), None);
    }
}
