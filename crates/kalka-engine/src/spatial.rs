//! Where layers sit on the canvas: an R-tree of their boxes, so the editor finds the few layers
//! under a point or inside a rectangle without walking the whole document.
//!
//! Each layer is a slot number the caller hands out and a box in canvas units. The index keeps
//! the box of each slot, so a layer can move or leave by its slot alone. Boxes go in and out in
//! batches, as JavaScript sends them: one record of five numbers per slot, `slot, min x, min y,
//! max x, max y`, where a NaN `min x` removes the slot.

use rstar::primitives::{GeomWithData, Rectangle};
use rstar::{RTree, AABB};

type Entry = GeomWithData<Rectangle<[f64; 2]>, u32>;

/// Numbers in one record of a batch.
pub const RECORD: usize = 5;

/// A batch larger than this share of the index rebuilds the tree in one bulk load, which is
/// several times faster than as many removals and insertions.
const REBUILD_SHARE: usize = 4;

#[derive(Default)]
pub struct SpatialIndex {
    tree: RTree<Entry>,
    /// The box of each slot in the tree, by slot number, so a slot leaves by its number alone.
    boxes: Vec<Option<[f64; 4]>>,
}

fn entry(slot: u32, b: [f64; 4]) -> Entry {
    GeomWithData::new(Rectangle::from_corners([b[0], b[1]], [b[2], b[3]]), slot)
}

/// A box only when its four numbers are finite and in order; anything else cannot be found.
fn valid(b: [f64; 4]) -> Option<[f64; 4]> {
    (b.iter().all(|v| v.is_finite()) && b[0] <= b[2] && b[1] <= b[3]).then_some(b)
}

impl SpatialIndex {
    pub fn new() -> Self {
        Self::default()
    }

    /// How many slots the index holds.
    pub fn len(&self) -> usize {
        self.tree.size()
    }

    pub fn is_empty(&self) -> bool {
        self.tree.size() == 0
    }

    /// Replaces everything with the records of `batch`, in one bulk load.
    pub fn load(&mut self, batch: &[f64]) -> Result<(), String> {
        self.boxes.clear();
        self.write_boxes(batch)?;
        self.rebuild();
        Ok(())
    }

    /// Sets or removes the slots of `batch`, leaving the others as they are.
    pub fn update(&mut self, batch: &[f64]) -> Result<(), String> {
        if batch.len() / RECORD > self.len() / REBUILD_SHARE {
            self.write_boxes(batch)?;
            self.rebuild();
            return Ok(());
        }
        for record in records(batch)? {
            let (slot, next) = record;
            if let Some(previous) = self.boxes.get(slot as usize).copied().flatten() {
                self.tree.remove(&entry(slot, previous));
            }
            self.set_box(slot, next);
            if let Some(b) = next {
                self.tree.insert(entry(slot, b));
            }
        }
        Ok(())
    }

    /// The slots whose boxes touch the rectangle, edges included, in no particular order.
    pub fn query(&self, min_x: f64, min_y: f64, max_x: f64, max_y: f64, found: &mut Vec<u32>) {
        found.clear();
        if !(min_x <= max_x && min_y <= max_y) {
            return;
        }
        let area = AABB::from_corners([min_x, min_y], [max_x, max_y]);
        found.extend(
            self.tree
                .locate_in_envelope_intersecting(area)
                .map(|item| item.data),
        );
    }

    fn write_boxes(&mut self, batch: &[f64]) -> Result<(), String> {
        for (slot, next) in records(batch)? {
            self.set_box(slot, next);
        }
        Ok(())
    }

    fn set_box(&mut self, slot: u32, b: Option<[f64; 4]>) {
        let index = slot as usize;
        if index >= self.boxes.len() {
            if b.is_none() {
                return;
            }
            self.boxes.resize(index + 1, None);
        }
        self.boxes[index] = b;
    }

    fn rebuild(&mut self) {
        let entries = self
            .boxes
            .iter()
            .enumerate()
            .filter_map(|(slot, b)| b.map(|b| entry(slot as u32, b)))
            .collect();
        self.tree = RTree::bulk_load(entries);
    }
}

/// The records of a batch: each slot with its new box, or None to remove it.
fn records(batch: &[f64]) -> Result<impl Iterator<Item = (u32, Option<[f64; 4]>)> + '_, String> {
    if !batch.len().is_multiple_of(RECORD) {
        return Err(format!(
            "A batch of layer boxes holds {} numbers, not a multiple of {RECORD}",
            batch.len()
        ));
    }
    if let Some(bad) = batch
        .chunks_exact(RECORD)
        .map(|record| record[0])
        .find(|slot| !(slot.fract() == 0.0 && *slot >= 0.0 && *slot <= f64::from(u32::MAX)))
    {
        return Err(format!("{bad} is not a slot number"));
    }
    Ok(batch.chunks_exact(RECORD).map(|record| {
        let slot = record[0] as u32;
        let b = [record[1], record[2], record[3], record[4]];
        (slot, if record[1].is_nan() { None } else { valid(b) })
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn found(index: &SpatialIndex, area: [f64; 4]) -> Vec<u32> {
        let mut out = Vec::new();
        index.query(area[0], area[1], area[2], area[3], &mut out);
        out.sort_unstable();
        out
    }

    #[test]
    fn finds_boxes_under_a_point_and_inside_an_area() {
        let mut index = SpatialIndex::new();
        index
            .load(&[
                0.0, 0.0, 0.0, 100.0, 100.0, //
                1.0, 10.0, 10.0, 20.0, 20.0, //
                2.0, 500.0, 500.0, 600.0, 600.0,
            ])
            .unwrap();
        assert_eq!(found(&index, [15.0, 15.0, 15.0, 15.0]), [0, 1]);
        assert_eq!(found(&index, [50.0, 50.0, 50.0, 50.0]), [0]);
        // Edges count, as a click on a layer's edge hits it.
        assert_eq!(found(&index, [600.0, 600.0, 600.0, 600.0]), [2]);
        assert_eq!(found(&index, [99.0, 99.0, 501.0, 501.0]), [0, 2]);
        assert!(found(&index, [300.0, 300.0, 300.0, 300.0]).is_empty());
    }

    #[test]
    fn moves_and_removes_slots_by_number() {
        let mut index = SpatialIndex::new();
        index
            .load(&[0.0, 0.0, 0.0, 10.0, 10.0, 1.0, 20.0, 20.0, 30.0, 30.0])
            .unwrap();
        index
            .update(&[
                0.0,
                100.0,
                100.0,
                110.0,
                110.0,
                1.0,
                f64::NAN,
                0.0,
                0.0,
                0.0,
            ])
            .unwrap();
        assert!(found(&index, [5.0, 5.0, 5.0, 5.0]).is_empty());
        assert!(found(&index, [25.0, 25.0, 25.0, 25.0]).is_empty());
        assert_eq!(found(&index, [105.0, 105.0, 105.0, 105.0]), [0]);
        assert_eq!(index.len(), 1);
        // A new slot past the end, and removing a slot that was never there.
        index
            .update(&[7.0, 0.0, 0.0, 1.0, 1.0, 9.0, f64::NAN, 0.0, 0.0, 0.0])
            .unwrap();
        assert_eq!(found(&index, [0.5, 0.5, 0.5, 0.5]), [7]);
    }

    #[test]
    fn large_batches_rebuild_to_the_same_answers() {
        let mut index = SpatialIndex::new();
        let mut batch = Vec::new();
        for slot in 0..1000u32 {
            let x = f64::from(slot % 40) * 10.0;
            let y = f64::from(slot / 40) * 10.0;
            batch.extend_from_slice(&[f64::from(slot), x, y, x + 8.0, y + 8.0]);
        }
        index.load(&batch).unwrap();
        // Move every slot right by 1000: a batch as large as the index rebuilds it.
        for record in batch.chunks_exact_mut(RECORD) {
            record[1] += 1000.0;
            record[3] += 1000.0;
        }
        index.update(&batch).unwrap();
        assert_eq!(index.len(), 1000);
        assert!(found(&index, [4.0, 4.0, 4.0, 4.0]).is_empty());
        assert_eq!(found(&index, [1004.0, 4.0, 1004.0, 4.0]), [0]);
        // A small batch afterwards goes through removal and insertion.
        index.update(&[0.0, 0.0, 0.0, 1.0, 1.0]).unwrap();
        assert_eq!(found(&index, [0.5, 0.5, 0.5, 0.5]), [0]);
        assert!(found(&index, [1004.0, 4.0, 1004.0, 4.0]).is_empty());
    }

    #[test]
    fn refuses_broken_batches_and_skips_boxes_it_cannot_place() {
        let mut index = SpatialIndex::new();
        assert!(index.load(&[0.0, 1.0, 2.0]).is_err());
        assert!(index.load(&[-1.0, 0.0, 0.0, 1.0, 1.0]).is_err());
        assert!(index.load(&[0.5, 0.0, 0.0, 1.0, 1.0]).is_err());
        index
            .load(&[
                0.0,
                f64::INFINITY,
                0.0,
                1.0,
                1.0, //
                1.0,
                5.0,
                5.0,
                1.0,
                1.0, //
                2.0,
                0.0,
                0.0,
                1.0,
                1.0,
            ])
            .unwrap();
        assert_eq!(index.len(), 1);
        assert!(found(&index, [f64::NAN, 0.0, 1.0, 1.0]).is_empty());
    }
}
