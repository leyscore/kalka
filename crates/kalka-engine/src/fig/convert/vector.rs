//! A vector layer's network and outlines: `resolveVectorNetwork`, `resolveGeometryPaths` and
//! `alignGeometryWindingRules` in `packages/fig/src/node-change/vector/geometry.ts`.
//!
//! The network blob is read where it lies, checked once for its length, then written straight
//! to the answer; the outlines' command blobs are named by index, not copied, unless a text on a
//! path moved them.

use super::paint::write_fills;
use super::record::Record;
use crate::json::Json;
use crate::kiwi::{Object, Value};

/// The style overrides of a vector, by style id: per-vertex handles, caps, joins and corners,
/// and the fill of a region. A later entry with the same id wins, as a `Map` built in order.
pub struct Styles<'a> {
    entries: Vec<(f64, Object<'a>)>,
}

impl<'a> Styles<'a> {
    pub fn of(vector_data: Option<&Value<'a>>) -> Self {
        let entries = vector_data
            .and_then(|data| data.get("styleOverrideTable"))
            .and_then(|table| table.items())
            .into_iter()
            .flatten()
            .filter_map(|entry| {
                let entry = entry.object()?;
                let id = entry.get("styleID")?.number()?;
                Some((id, entry))
            })
            .collect();
        Styles { entries }
    }

    fn get(&self, id: u32) -> Option<&Object<'a>> {
        let id = f64::from(id);
        self.entries
            .iter()
            .rev()
            .find(|(entry_id, _)| *entry_id == id)
            .map(|(_, entry)| entry)
    }

    /// The paints the override for `id` fills its region with, an empty list included.
    fn region_paints(&self, id: u32) -> Option<Value<'a>> {
        self.get(id)?.get("fillPaints")
    }

    /// The paints an outline styled `id` takes: from the last override with that id that has
    /// any, as `resolveStyleOverrideFills` keeps them. Id 0 names no override.
    fn outline_paints(&self, id: u32) -> Option<Value<'a>> {
        if id == 0 {
            return None;
        }
        let id = f64::from(id);
        self.entries
            .iter()
            .rev()
            .filter(|(entry_id, _)| *entry_id == id)
            .find_map(|(_, entry)| entry.get("fillPaints"))
    }

    fn text(&self, id: u32, field: &'static str) -> Option<&'a str> {
        self.get(id)?
            .get(field)?
            .text()
            .filter(|text| !text.is_empty())
    }
}

const VERTEX_BYTES: usize = 12;
const SEGMENT_BYTES: usize = 28;

/// A vector network blob that holds every vertex, segment and region its header counts. The
/// JavaScript decoder throws on a shorter one and the layer gets no network.
pub struct Network<'a> {
    data: &'a [u8],
    vertices: usize,
    segments: usize,
    regions: usize,
    /// Where the regions start.
    regions_at: usize,
}

fn u32_at(data: &[u8], at: usize) -> Option<u32> {
    let bytes = data.get(at..at.checked_add(4)?)?;
    Some(u32::from_le_bytes([bytes[0], bytes[1], bytes[2], bytes[3]]))
}

fn f32_at(data: &[u8], at: usize) -> f64 {
    f64::from(f32::from_bits(u32_at(data, at).unwrap_or(0)))
}

impl<'a> Network<'a> {
    pub fn parse(data: &'a [u8]) -> Option<Self> {
        let vertices = u32_at(data, 0)? as usize;
        let segments = u32_at(data, 4)? as usize;
        let regions = u32_at(data, 8)? as usize;
        let regions_at = vertices
            .checked_mul(VERTEX_BYTES)?
            .checked_add(segments.checked_mul(SEGMENT_BYTES)?)?
            .checked_add(12)?;
        let network = Network {
            data,
            vertices,
            segments,
            regions,
            regions_at,
        };
        if regions_at > data.len() {
            return None;
        }
        // Walk the regions once: each holds its loops, each loop its segment indices.
        let mut at = regions_at;
        for _ in 0..regions {
            let loops = u32_at(data, at.checked_add(4)?)?;
            at += 8;
            for _ in 0..loops {
                let count = u32_at(data, at)? as usize;
                at = at.checked_add(4)?.checked_add(count.checked_mul(4)?)?;
                if at > data.len() {
                    return None;
                }
            }
        }
        Some(network)
    }

    fn vertex_at(&self, index: usize) -> usize {
        12 + index * VERTEX_BYTES
    }

    fn vertex_style(&self, index: usize) -> u32 {
        u32_at(self.data, self.vertex_at(index)).unwrap_or(0)
    }

    /// Each region's style word: its winding rule in the low bit, its style id above.
    fn region_words(&self) -> impl Iterator<Item = (usize, u32)> + '_ {
        let mut at = self.regions_at;
        (0..self.regions).map(move |_| {
            let start = at;
            let word = u32_at(self.data, at).unwrap_or(0);
            let loops = u32_at(self.data, at + 4).unwrap_or(0);
            at += 8;
            for _ in 0..loops {
                at += 4 + u32_at(self.data, at).unwrap_or(0) as usize * 4;
            }
            (start, word)
        })
    }

    /// The first join a vertex's style sets, for a layer that sets none of its own.
    pub fn first_vertex_join(&self, styles: &Styles<'a>) -> Option<&'a str> {
        (0..self.vertices).find_map(|index| styles.text(self.vertex_style(index), "strokeJoin"))
    }

    /// Writes the network as `decodeVectorNetworkBlob` decodes it, scaled by `sx` and `sy`.
    fn write(&self, json: &mut Json, styles: &Styles, sx: f64, sy: f64) {
        let data = self.data;
        json.begin_object();
        json.key("vertices").begin_array();
        for index in 0..self.vertices {
            let at = self.vertex_at(index);
            let style = styles.get(self.vertex_style(index));
            let field = |name: &'static str| style.and_then(|style| style.get(name));
            let text =
                |name: &'static str| field(name).and_then(|v| v.text()).filter(|t| !t.is_empty());
            json.begin_object();
            json.key("x").number(f32_at(data, at + 4) * sx);
            json.key("y").number(f32_at(data, at + 8) * sy);
            json.key("handleMirroring").string(
                field("handleMirroring")
                    .and_then(|v| v.text())
                    .unwrap_or("NONE"),
            );
            if let Some(cap) = text("strokeCap") {
                json.key("strokeCap").string(cap);
            }
            if let Some(join) = text("strokeJoin") {
                json.key("strokeJoin").string(join);
            }
            if let Some(radius) = field("cornerRadius") {
                json.key("cornerRadius")
                    .number(radius.number().unwrap_or(f64::NAN));
            }
            json.end_object();
        }
        json.end_array();
        json.key("segments").begin_array();
        let segments_at = self.vertex_at(self.vertices);
        for index in 0..self.segments {
            let at = segments_at + index * SEGMENT_BYTES;
            let index_at = |offset: usize| f64::from(u32_at(data, at + offset).unwrap_or(0));
            json.begin_object();
            json.key("start").number(index_at(4));
            json.key("end").number(index_at(16));
            json.key("tangentStart").begin_object();
            json.key("x").number(f32_at(data, at + 8) * sx);
            json.key("y").number(f32_at(data, at + 12) * sy);
            json.end_object();
            json.key("tangentEnd").begin_object();
            json.key("x").number(f32_at(data, at + 20) * sx);
            json.key("y").number(f32_at(data, at + 24) * sy);
            json.end_object();
            json.end_object();
        }
        json.end_array();
        json.key("regions").begin_array();
        for (start, word) in self.region_words() {
            json.begin_object();
            json.key("windingRule").string(winding_rule(word));
            json.key("loops").begin_array();
            let loops = u32_at(data, start + 4).unwrap_or(0);
            let mut at = start + 8;
            for _ in 0..loops {
                let count = u32_at(data, at).unwrap_or(0) as usize;
                at += 4;
                json.begin_array();
                for _ in 0..count {
                    json.number(f64::from(u32_at(data, at).unwrap_or(0)));
                    at += 4;
                }
                json.end_array();
            }
            json.end_array();
            if let Some(paints) = styles.region_paints(word >> 1) {
                json.key("fills");
                write_fills(json, Some(paints));
            }
            json.end_object();
        }
        json.end_array();
        json.end_object();
    }
}

fn winding_rule(word: u32) -> &'static str {
    if word & 1 == 1 {
        "NONZERO"
    } else {
        "EVENODD"
    }
}

/// The record's vector network blob and its style overrides, when it names a blob there is.
pub struct VectorData<'a> {
    pub network: Option<Network<'a>>,
    pub styles: Styles<'a>,
}

impl<'a> VectorData<'a> {
    pub fn of(record: &Record<'a>, blobs: &[&'a [u8]]) -> Self {
        let vector_data = record.get("vectorData");
        let styles = Styles::of(vector_data.as_ref());
        let network = vector_data
            .as_ref()
            .and_then(|data| data.get("vectorNetworkBlob"))
            .and_then(|index| index.number())
            .filter(|index| *index >= 0.0)
            .and_then(|index| blobs.get(index as usize))
            .and_then(|blob| Network::parse(blob));
        VectorData { network, styles }
    }

    /// Whether there is nothing of it, as for a layer that is no vector.
    pub fn is_empty(&self) -> bool {
        self.network.is_none() && self.styles.entries.is_empty()
    }
}

/// `resolveVectorNetwork`: the network scaled from the size it was drawn at to the layer's,
/// each axis on its own, as a straight line has no extent across it to scale.
pub fn write_network(json: &mut Json, record: &Record, vector: &VectorData) {
    json.key("vectorNetwork");
    let Some(network) = &vector.network else {
        json.null();
        return;
    };
    let normalized = record
        .get("vectorData")
        .and_then(|data| data.get("normalizedSize"));
    let normalized_axis = |axis: &'static str| {
        normalized
            .as_ref()
            .and_then(|size| size.get(axis))
            .and_then(|value| value.number())
    };
    let layer_axis = |axis: &'static str| record.nested_number("size", axis).unwrap_or(0.0);
    let scale = |axis: &'static str| match (normalized_axis(axis), layer_axis(axis)) {
        (Some(drawn), layer) if drawn > 0.0 && layer > 0.0 => layer / drawn,
        _ => 1.0,
    };
    network.write(json, &vector.styles, scale("x"), scale("y"));
}

/// `convertTextPathData`: the path a text follows, its network as drawn (not scaled to the
/// layer), the size it was drawn at, and where along it the text starts.
pub fn write_text_path_data(json: &mut Json, record: &Record, vector: &VectorData) {
    let Some(network) = &vector.network else {
        return;
    };
    let data = record.get("vectorData");
    let size = |axis: &'static str| {
        data.as_ref()
            .and_then(|data| data.get("normalizedSize")?.get(axis)?.number())
            .unwrap_or(f64::NAN)
    };
    let start = record.get("textPathStart");
    let start_field = |name: &'static str| start.as_ref().and_then(|start| start.get(name));
    json.key("textPathData").begin_object();
    json.key("network");
    network.write(json, &vector.styles, 1.0, 1.0);
    json.key("normalizedSize").begin_object();
    json.key("x").number(size("x"));
    json.key("y").number(size("y"));
    json.end_object();
    json.key("tValue")
        .number(start_field("tValue").map_or(0.0, |value| value.number().unwrap_or(f64::NAN)));
    json.key("forward").bool(
        start_field("forward")
            .and_then(|value| value.boolean())
            .unwrap_or(true),
    );
    json.end_object();
}

/// A geometry path whose commands blob exists and is not empty.
struct GeometryPath<'b> {
    winding_rule: &'static str,
    blob: usize,
    bytes: &'b [u8],
    style_id: u32,
}

fn geometry_paths<'b>(
    record: &Record,
    field: &'static str,
    blobs: &[&'b [u8]],
) -> Vec<GeometryPath<'b>> {
    record
        .get(field)
        .and_then(|paths| paths.items())
        .into_iter()
        .flatten()
        .filter_map(|path| {
            let path = path.object()?;
            let blob = path.get("commandsBlob")?.number()?;
            if blob < 0.0 {
                return None;
            }
            let bytes = *blobs.get(blob as usize).filter(|bytes| !bytes.is_empty())?;
            let winding_rule = match path.get("windingRule").and_then(|rule| rule.text()) {
                Some("ODD") | Some("EVENODD") => "EVENODD",
                _ => "NONZERO",
            };
            // A `styleID` too large for the blob's ids names no override.
            let style_id = path
                .get("styleID")
                .and_then(|id| id.number())
                .filter(|id| *id >= 0.0 && *id <= f64::from(u32::MAX))
                .map_or(0, |id| id as u32);
            Some(GeometryPath {
                winding_rule,
                blob: blob as usize,
                bytes,
                style_id,
            })
        })
        .collect()
}

/// A commands blob with every point moved by `shift`, as `transformGeometryBlob` moves it: each
/// coordinate in single precision, a command it does not know ending the walk.
fn moved_commands(blob: &[u8], [dx, dy]: [f64; 2]) -> Vec<u8> {
    let mut out = blob.to_vec();
    let mut offset = 0;
    while offset < out.len() {
        let command = out[offset];
        offset += 1;
        let points = match command {
            0 => 0,
            1 | 2 => 1,
            3 => 2,
            4 => 3,
            _ => break,
        };
        for _ in 0..points {
            if offset + 8 > out.len() {
                break;
            }
            for (at, delta) in [(offset, dx), (offset + 4, dy)] {
                let value = f32_at(&out, at) + delta;
                out[at..at + 4].copy_from_slice(&(value as f32).to_le_bytes());
            }
            offset += 8;
        }
    }
    out
}

fn write_paths(
    json: &mut Json,
    paths: &[GeometryPath],
    styles: Option<&Styles>,
    shift: [f64; 2],
    rule: impl Fn(usize) -> &'static str,
) {
    json.begin_array();
    for (index, path) in paths.iter().enumerate() {
        json.begin_object();
        json.key("windingRule").string(rule(index));
        json.key("commandsBlob");
        if shift == [0.0, 0.0] {
            json.blob(path.blob);
        } else {
            // Moved outlines are new bytes, written out whole.
            json.bytes(&moved_commands(path.bytes, shift));
        }
        if let Some(paints) = styles.and_then(|styles| styles.outline_paints(path.style_id)) {
            json.key("fills");
            write_fills(json, Some(paints));
        }
        json.end_object();
    }
    json.end_array();
}

/// `fillGeometry` with each path's winding rule taken from its region, and `strokeGeometry`.
pub fn write_geometry(
    json: &mut Json,
    record: &Record,
    vector: &VectorData,
    blobs: &[&[u8]],
    shift: [f64; 2],
) {
    let fills = geometry_paths(record, "fillGeometry", blobs);
    let rules: Vec<&'static str> = vector
        .network
        .as_ref()
        .map(|network| {
            network
                .region_words()
                .map(|(_, word)| winding_rule(word))
                .collect()
        })
        .unwrap_or_default();
    let one_rule = rules
        .first()
        .filter(|first| rules.iter().all(|rule| rule == *first));
    json.key("fillGeometry");
    let styles = Some(&vector.styles);
    if fills.len() == rules.len() {
        write_paths(json, &fills, styles, shift, |index| rules[index]);
    } else if let (1, Some(rule)) = (fills.len(), one_rule) {
        write_paths(json, &fills, styles, shift, |_| rule);
    } else {
        write_paths(json, &fills, styles, shift, |index| {
            fills[index].winding_rule
        });
    }
    let strokes = geometry_paths(record, "strokeGeometry", blobs);
    json.key("strokeGeometry");
    write_paths(json, &strokes, None, shift, |index| {
        strokes[index].winding_rule
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A network blob: one vertex, no segment, one region with one loop of `loop_len` indices.
    fn blob(loop_len: u32, indices: usize) -> Vec<u8> {
        let mut bytes = Vec::new();
        for word in [1u32, 0, 1, 0] {
            bytes.extend(word.to_le_bytes());
        }
        bytes.extend(2.5f32.to_le_bytes());
        bytes.extend((-1.0f32).to_le_bytes());
        for word in [3u32, 1, loop_len] {
            bytes.extend(word.to_le_bytes());
        }
        for index in 0..indices {
            bytes.extend((index as u32).to_le_bytes());
        }
        bytes
    }

    #[test]
    fn reads_a_whole_network() {
        let data = blob(2, 2);
        let network = Network::parse(&data).expect("a whole network");
        let mut json = Json::new();
        network.write(&mut json, &Styles { entries: vec![] }, 2.0, 1.0);
        assert_eq!(
            json.finish(),
            r#"{"vertices":[{"x":5,"y":-1,"handleMirroring":"NONE"}],"segments":[],"regions":[{"windingRule":"NONZERO","loops":[[0,1]]}]}"#
        );
    }

    #[test]
    fn refuses_a_network_shorter_than_its_counts() {
        assert!(Network::parse(&blob(3, 2)).is_none());
        assert!(Network::parse(&blob(2, 2)[..20]).is_none());
        assert!(Network::parse(&[0xff; 12]).is_none());
    }
}
