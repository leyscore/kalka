// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Kiwi, the binary format inside a `.fig`: a schema, then one message written with it. Nothing is
//! turned into objects: a value is its place in the message, read when asked for, so a file of 100,000
//! layers costs little more than its bytes. `Kiwi::open` goes over the whole message once, so what comes
//! after never leaves it.
use kalka_files::Bad;
use std::borrow::Cow;
use std::io::Read;

/// The most a message may hold once unpacked, below what a `u32` counts, and how deep values may nest.
const MOST: usize = 4_000_000_000;
const DEEPEST: u32 = 200;

/// A field this crate knows. Schemas give their fields the numbers they want: each definition says once
/// which of its fields is which of these, and nothing compares names after that.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub struct Key(u16);

macro_rules! keys {
    ($($id:ident)*) => {
        const KEYS: &[&str] = &[$(stringify!($id)),*];
        #[allow(non_camel_case_types)]
        enum Order { $($id),* }
        /// The fields read, under their own names.
        #[allow(non_upper_case_globals)]
        pub mod key {
            use super::{Key, Order};
            $(pub const $id: Key = Key(Order::$id as u16);)*
        }
    };
}
keys! {
    a actions alias arcData assetRef autoplay b backgroundColor backgroundPaints backgroundType baselines blendMode blobs
    boolValue borderBottomWeight borderLeftWeight borderRightWeight borderStrokeWeightsIndependent borderTopWeight
    bordersTakeSpace bytes characterStyleIDs characters color colorValue colorVar commandsBlob componentPropAssignments
    componentPropDefs componentPropNodeField componentPropRefs condition conditionalActions connectionType connectionURL
    cornerRadius dashPattern dataType defID defId derivedSymbolData derivedTextData description documentColorProfile
    easingFunction easingType effects endTimeMs endingAngle entries event expressionArguments expressionFunction
    expressionValue family fillGeometry fillPaints floatValue fontName fontSize frameMaskDisabled g
    gridChildHorizontalAlign gridChildVerticalAlign gridColumnAnchor gridColumnGap gridColumnSpan gridColumns
    gridColumnsSizing gridRowAnchor gridRowGap gridRowSpan gridRows gridRowsSizing guid guidPath guidValue guids hash
    horizontalConstraint hyperlink id image imageScaleMode indentationLevel initialValue innerRadius interactionType
    internalOnly isDeleted isSoftDeletedStyle key keyCodes keyTrigger letterSpacing lineHeight lineType lines listSpacing
    localID locked m00 m01 m02 m10 m11 m12 mask maxLines maxSize maxSizing mediaAction mediaHitTime mediaLoop
    mediaSkipByAmount mediaSkipToTime minSize minSizing modeID muted name navigationType nodeChanges normalizedSize offset
    opacity openUrlInNewTab originalImageHeight originalImageWidth overlayBackgroundAppearance
    overlayBackgroundInteraction overlayPositionType overlayRelativePosition overriddenSymbolID overrideKey
    paragraphIndent paragraphSpacing parameterConsumptionMap parentIndex phase pluginData pluginID position
    presetIdentifier propDefId propRefValue property prototypeBackgroundColor prototypeDevice prototypeInteractions
    prototypeStartNodeID prototypeStartingPoint r radius rectangleBottomLeftCornerRadius rectangleBottomRightCornerRadius
    rectangleTopLeftCornerRadius rectangleTopRightCornerRadius resizeToFit resolvedDataType rotation scale scrollBehavior
    scrollDirection sessionID showControls size sortPosition spread stackChildAlignSelf stackChildPrimaryGrow
    stackCounterAlign stackCounterAlignContent stackCounterAlignItems stackCounterSizing stackCounterSpacing
    stackHorizontalPadding stackJustify stackMode stackPadding stackPaddingBottom stackPaddingRight stackPositioning
    stackPrimaryAlignItems stackPrimarySizing stackReverseZIndex stackSpacing stackVerticalPadding stackWrap startTimeMs
    startingAngle stateGroupPropertyValueOrders stops strokeAlign strokeCap strokeGeometry strokeJoin strokePaints
    strokeWeight style styleID styleIdForEffect styleIdForFill styleIdForGrid styleIdForStrokeFill styleIdForText
    styleOverrideTable styleType symbolData symbolDescription symbolID symbolIdValue symbolOverrides targetVariable
    targetVariableData targetVariableID targetVariableModeID targetVariableSetID textAlignHorizontal textAlignVertical
    textAutoResize textCase textData textDataValue textDecoration textTruncation textValue trackSize transform
    transitionDuration transitionNodeID transitionPreserveScroll transitionResetScrollPosition
    transitionShouldSmartAnimate transitionTimeout transitionType r#type units url value values varValue
    variableConsumptionMap variableData variableDataValues variableField variableResolvedType variableScopes variableSetID
    variableSetModes variantPropSpecs vectorData vectorNetworkBlob verticalConstraint video videoPlayback visible
    windingRule x y
}

/// What a value is: one of the schema's definitions from zero on, or one of the format's own.
pub(crate) type Kind = i32;
pub(crate) const BOOL: Kind = -1;
pub(crate) const BYTE: Kind = -2;
pub(crate) const INT: Kind = -3;
pub(crate) const UINT: Kind = -4;
pub(crate) const FLOAT: Kind = -5;
pub(crate) const STRING: Kind = -6;
pub(crate) const INT64: Kind = -7;
pub(crate) const UINT64: Kind = -8;
/// Of what is not there.
const NOTHING: Kind = Kind::MIN;

#[derive(PartialEq, Clone, Copy)]
pub(crate) enum Form {
    /// A list of names.
    Enum,
    /// All its fields, one after the other.
    Struct,
    /// The fields that are set, each after its number.
    Message,
}

pub(crate) struct Field {
    pub name: Box<str>,
    pub kind: Kind,
    pub many: bool,
    /// What the message writes before its value; for an enum, the value itself.
    pub number: u32,
}

pub(crate) const NO_FIELD: u16 = u16::MAX;

pub(crate) struct Def {
    pub name: Box<str>,
    pub form: Form,
    pub fields: Vec<Field>,
    /// The field under each number, and the one of each `Key`: `NO_FIELD` for none.
    by_number: Vec<u16>,
    by_key: Vec<u16>,
}

pub struct Kiwi {
    b: Vec<u8>,
    defs: Vec<Def>,
}

/// A value: where it starts and what it is.
#[derive(Clone, Copy)]
pub struct Val<'a> {
    k: &'a Kiwi,
    at: u32,
    kind: Kind,
    many: bool,
}

fn damaged<T>() -> Result<T, Bad> {
    Err(Bad("This .fig file is damaged or was not copied whole.".into()))
}

pub fn is_kiwi(b: &[u8]) -> bool {
    b.starts_with(b"fig-kiwi") || b.starts_with(b"fig-jam.")
}

fn u32_at(b: &[u8], at: usize) -> Option<u32> {
    Some(u32::from_le_bytes(b.get(at..at + 4)?.try_into().ok()?))
}

pub(crate) fn unpack(b: &[u8]) -> Option<Vec<u8>> {
    if !b.starts_with(&[0x28, 0xb5, 0x2f, 0xfd]) {
        return miniz_oxide::inflate::decompress_to_vec_with_limit(b, MOST).ok();
    }
    let mut out = vec![];
    let mut r = ruzstd::decoding::StreamingDecoder::new(b).ok()?;
    r.by_ref().take(MOST as u64 + 1).read_to_end(&mut out).ok()?;
    (out.len() <= MOST).then_some(out)
}

/// A number of seven bits a byte, low ones first, and where it ends; past the end when it is cut.
#[inline]
fn number(b: &[u8], mut at: usize) -> (u64, usize) {
    let mut n = 0;
    let mut shift = 0;
    while let Some(&c) = b.get(at) {
        at += 1;
        // The ninth byte of the longest numbers gives all its eight bits.
        if shift == 56 {
            return (n | (c as u64) << 56, at);
        }
        n |= (c as u64 & 127) << shift;
        if c < 128 {
            return (n, at);
        }
        shift += 7
    }
    (n, b.len() + 1)
}
/// The number a zigzag stands for: 0, -1, 1, -2…
fn signed(n: u64) -> i64 {
    (n >> 1) as i64 ^ -((n & 1) as i64)
}
/// Where a text that ends with a zero ends.
fn text_end(b: &[u8], at: usize) -> usize {
    b.get(at..).and_then(|b| b.iter().position(|c| *c == 0)).map_or(b.len() + 1, |n| at + n + 1)
}

pub(crate) fn read_schema(b: &[u8]) -> Option<Vec<Def>> {
    let (count, mut at) = number(b, 0);
    if count > b.len() as u64 {
        return None;
    }
    let mut defs = vec![];
    let word = |at: &mut usize| {
        let end = text_end(b, *at);
        let s = String::from_utf8_lossy(b.get(*at..end - 1)?).into_owned();
        *at = end;
        (end <= b.len()).then(|| s.into_boxed_str())
    };
    for _ in 0..count {
        let name = word(&mut at)?;
        let form = match b.get(at)? {
            0 => Form::Enum,
            1 => Form::Struct,
            2 => Form::Message,
            _ => return None,
        };
        let (n, next) = number(b, at + 1);
        at = next;
        if n >= NO_FIELD as u64 || n > b.len() as u64 {
            return None;
        }
        let mut d = Def { name, form, fields: vec![], by_number: vec![], by_key: vec![NO_FIELD; KEYS.len()] };
        for i in 0..n as u16 {
            let name = word(&mut at)?;
            let (kind, next) = number(b, at);
            let many = b.get(next)? & 1 == 1;
            let (id, next) = number(b, next + 1);
            at = next;
            if id > 100_000 {
                return None;
            }
            let id = id as usize;
            if d.by_number.len() <= id {
                d.by_number.resize(id + 1, NO_FIELD)
            }
            d.by_number[id] = i;
            if let Some(k) = KEYS.iter().position(|k| k.strip_prefix("r#").unwrap_or(k) == &*name) {
                d.by_key[k] = i
            }
            d.fields.push(Field { name, kind: signed(kind).try_into().ok()?, many, number: id as u32 })
        }
        defs.push(d)
    }
    // A value takes a byte at least: a small file could else hold more of them than there is time for.
    if defs.iter().any(|d| d.form == Form::Struct && d.fields.is_empty()) {
        return None;
    }
    let known = |k: Kind| (UINT64..defs.len() as Kind).contains(&k);
    defs.iter().all(|d| d.form == Form::Enum || d.fields.iter().all(|f| known(f.kind))).then_some(defs)
}

impl Kiwi {
    /// Opens the `canvas.fig` of an archive, or a `.fig` from before Figma used archives.
    pub fn open(b: &[u8]) -> Result<Kiwi, Bad> {
        if b.len() < 12 || !is_kiwi(b) {
            return Err(Bad("This is not a .fig file.".into()));
        }
        let mut at = 12;
        let mut part = || {
            let n = u32_at(b, at)? as usize;
            let bytes = b.get(at + 4..at.checked_add(4 + n)?)?;
            at += 4 + n;
            unpack(bytes)
        };
        let (Some(schema), Some(message)) = (part(), part()) else { return damaged() };
        let Some(defs) = read_schema(&schema) else { return damaged() };
        let k = Kiwi { b: message, defs };
        let whole = k.root().kind != NOTHING && k.end(k.root(), 0).is_some();
        if whole { Ok(k) } else { damaged() }
    }
    pub fn root(&self) -> Val<'_> {
        let kind = self.def("Message").unwrap_or(NOTHING);
        Val { k: self, at: 0, kind, many: false }
    }
    pub fn def(&self, name: &str) -> Option<Kind> {
        self.defs.iter().position(|d| &*d.name == name).map(|i| i as Kind)
    }
    pub fn nothing(&self) -> Val<'_> {
        Val { k: self, at: 0, kind: NOTHING, many: false }
    }
    /// Where some bytes of the message are, to come back to them with `slice`.
    pub fn range_of(&self, part: &[u8]) -> std::ops::Range<usize> {
        let from = (part.as_ptr() as usize).saturating_sub(self.b.as_ptr() as usize);
        if part.is_empty() { 0..0 } else { from..from + part.len() }
    }
    pub fn slice(&self, r: std::ops::Range<usize>) -> &[u8] {
        self.b.get(r).unwrap_or_default()
    }
    /// The field of a definition, `NO_FIELD` when it has none.
    pub fn field_of(&self, def: Kind, k: Key) -> u16 {
        self.defs.get(def as usize).map_or(NO_FIELD, |d| d.by_key[k.0 as usize])
    }
    /// The value of a field that starts there.
    pub fn at(&self, def: Kind, field: u16, at: u32) -> Val<'_> {
        self.defs.get(def as usize).and_then(|d| d.fields.get(field as usize)).map_or(self.nothing(), |f| Val { k: self, at, kind: f.kind, many: f.many })
    }

    /// Where a value ends, `None` when it goes over the end or makes no sense.
    fn end(&self, v: Val, depth: u32) -> Option<u32> {
        let len = self.b.len();
        if v.at as usize > len || depth > DEEPEST {
            return None;
        }
        let fits = |at: usize| (at <= len).then_some(at as u32);
        if v.many {
            let (n, mut at) = number(&self.b, v.at as usize);
            if v.kind == BYTE {
                return fits(at.checked_add(n.try_into().ok()?)?);
            }
            if n > len as u64 {
                return None;
            }
            for _ in 0..n {
                at = self.end(Val { at: fits(at)?, many: false, ..v }, depth + 1)? as usize
            }
            return fits(at);
        }
        if v.kind < 0 {
            return fits(self.skip(v));
        }
        let d = &self.defs[v.kind as usize];
        let mut at = v.at;
        match d.form {
            Form::Enum => fits(number(&self.b, at as usize).1),
            Form::Struct => {
                for f in &d.fields {
                    at = self.end(Val { k: v.k, at, kind: f.kind, many: f.many }, depth + 1)?
                }
                Some(at)
            }
            Form::Message => loop {
                let (id, next) = number(&self.b, at as usize);
                at = fits(next)?;
                if id == 0 {
                    return Some(at);
                }
                let f = d.fields.get(*d.by_number.get(id as usize)? as usize)?;
                at = self.end(Val { k: v.k, at, kind: f.kind, many: f.many }, depth + 1)?
            },
        }
    }

    /// Where a value that `end` went over ends.
    fn skip(&self, v: Val) -> usize {
        let b = &self.b;
        let mut at = v.at as usize;
        if v.many {
            let (n, first) = number(b, at);
            if v.kind == BYTE {
                return first + n as usize;
            }
            at = first;
            for _ in 0..n {
                at = self.skip(Val { at: at as u32, many: false, ..v })
            }
            return at;
        }
        match v.kind {
            BOOL | BYTE => at + 1,
            FLOAT => at + if b.get(at) == Some(&0) { 1 } else { 4 },
            STRING => text_end(b, at),
            ..0 => number(b, at).1,
            _ => {
                let d = &self.defs[v.kind as usize];
                match d.form {
                    Form::Enum => number(b, at).1,
                    Form::Struct => {
                        for f in &d.fields {
                            at = self.skip(Val { k: v.k, at: at as u32, kind: f.kind, many: f.many })
                        }
                        at
                    }
                    Form::Message => loop {
                        let (id, next) = number(b, at);
                        if id == 0 {
                            return next;
                        }
                        let f = &d.fields[d.by_number[id as usize] as usize];
                        at = self.skip(Val { k: v.k, at: next as u32, kind: f.kind, many: f.many })
                    },
                }
            }
        }
    }
}

impl<'a> Val<'a> {
    pub fn is(self) -> bool {
        self.kind != NOTHING
    }
    /// Itself, or another when it is not there.
    pub fn or(self, other: impl FnOnce() -> Val<'a>) -> Val<'a> {
        if self.is() { self } else { other() }
    }
    pub fn place(self) -> u32 {
        self.at
    }
    /// It is what a schema calls that, and not a list of them.
    pub fn is_a(self, def: i32) -> bool {
        self.kind == def && !self.many
    }
    /// The same bytes mean the same as the two.
    pub fn is_like(self, other: Val) -> bool {
        self.kind == other.kind && self.many == other.many
    }
    fn def(self) -> Option<&'a Def> {
        if self.many { None } else { self.k.defs.get(usize::try_from(self.kind).ok()?) }
    }

    /// Goes over the fields of a message until `f` says to stop.
    pub fn each(self, mut f: impl FnMut(u16, Val<'a>) -> bool) {
        let Some(d) = self.def().filter(|d| d.form == Form::Message) else { return };
        let mut at = self.at as usize;
        loop {
            let (id, next) = number(&self.k.b, at);
            if id == 0 {
                return;
            }
            let i = d.by_number[id as usize];
            let v = self.k.at(self.kind, i, next as u32);
            if f(i, v) {
                return;
            }
            at = self.k.skip(v)
        }
    }
    /// A field of a struct or of a message.
    pub fn get(self, key: Key) -> Val<'a> {
        let none = self.k.nothing();
        let Some(d) = self.def() else { return none };
        let want = d.by_key[key.0 as usize];
        if want == NO_FIELD {
            return none;
        }
        match d.form {
            Form::Enum => none,
            Form::Struct => {
                let mut at = self.at;
                for i in 0..want {
                    at = self.k.skip(self.k.at(self.kind, i, at)) as u32
                }
                self.k.at(self.kind, want, at)
            }
            Form::Message => {
                let mut out = none;
                self.each(|i, v| {
                    if i == want {
                        out = v
                    }
                    i == want
                });
                out
            }
        }
    }
    /// Several fields of a message in one go.
    pub fn each_of<const N: usize>(self, mut want: [(Key, &mut Val<'a>); N]) {
        let Some(d) = self.def() else { return };
        self.each(|i, v| {
            if let Some(w) = want.iter_mut().find(|w| d.by_key[w.0.0 as usize] == i) {
                *w.1 = v
            }
            false
        })
    }
    /// The items of a list, none for what is not one.
    pub fn items(self) -> impl Iterator<Item = Val<'a>> {
        let (n, mut at) = if self.many { number(&self.k.b, self.at as usize) } else { (0, 0) };
        (0..n).map(move |_| {
            let v = Val { at: at as u32, many: false, ..self };
            at = self.k.skip(v);
            v
        })
    }
    pub fn has_items(self) -> bool {
        self.many && number(&self.k.b, self.at as usize).0 > 0
    }
    pub fn bytes(self) -> &'a [u8] {
        if !self.many || self.kind != BYTE {
            return &[];
        }
        let (n, at) = number(&self.k.b, self.at as usize);
        &self.k.b[at..at + n as usize]
    }
    /// A number, or `other` for what is not one.
    pub fn num(self, other: f64) -> f64 {
        if self.many {
            return other;
        }
        let at = self.at as usize;
        let n = || number(&self.k.b, at).0;
        match self.kind {
            // One zero byte, or the bits turned so that the exponent comes first.
            FLOAT if self.k.b[at] == 0 => 0.0,
            FLOAT => u32_at(&self.k.b, at).map(|x| f32::from_bits(x.rotate_left(23)) as f64).filter(|x| x.is_finite()).unwrap_or(other),
            BYTE => self.k.b[at] as f64,
            INT | INT64 => signed(n()) as f64,
            UINT | UINT64 => n() as f64,
            _ => other,
        }
    }
    pub fn yes(self, other: bool) -> bool {
        if self.kind == BOOL && !self.many { self.k.b[self.at as usize] != 0 } else { other }
    }
    /// A text, or the name of an enum's value; empty for anything else.
    pub fn text(self) -> Cow<'a, str> {
        if self.kind == STRING && !self.many { String::from_utf8_lossy(self.raw_text()) } else { Cow::Borrowed(self.word()) }
    }
    /// The bytes of a text, to compare.
    pub fn raw_text(self) -> &'a [u8] {
        if self.kind != STRING || self.many {
            return &[];
        }
        &self.k.b[self.at as usize..text_end(&self.k.b, self.at as usize) - 1]
    }
    /// The name of an enum's value, empty for anything else.
    pub fn word(self) -> &'a str {
        let Some(d) = self.def().filter(|d| d.form == Form::Enum) else { return "" };
        let n = number(&self.k.b, self.at as usize).0 as usize;
        d.by_number.get(n).and_then(|i| d.fields.get(*i as usize)).map_or("", |f| &f.name)
    }
    pub fn guid(self) -> Guid {
        Guid((self.get(key::sessionID).num(0.0) as u64) << 32 | self.get(key::localID).num(0.0) as u64)
    }
}

/// What Figma calls a record by, `session:local`; `0:0` is the document, and stands for none elsewhere.
#[derive(Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord, Debug, Default)]
pub struct Guid(pub u64);
impl Guid {
    /// Files say there is none with zeros, and also with all the bits set.
    pub fn is(self) -> bool {
        self.0 != 0 && self.0 != u64::MAX
    }
}
impl std::fmt::Display for Guid {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{}:{}", self.0 >> 32, self.0 as u32)
    }
}
