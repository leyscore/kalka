//! Computed style of an element and types of values.
use crate::maths::Maths;
use crate::color::{Color, Hue, Sp};
use crate::css::T;
use std::rc::Rc;

#[derive(Clone, Debug, PartialEq)]
pub enum Calc {
    Num(f32),
    Lp(f32, f32),
    Sum(Vec<Calc>),
    Prod(Vec<Calc>),
    Inv(Box<Calc>),
    Fn(&'static str, Vec<Calc>),
}
impl Calc {
    pub fn eval(&self, base: f32) -> f32 {
        match self {
            Calc::Num(v) => *v,
            Calc::Lp(p, q) => p + q * base / 100.0,
            Calc::Sum(v) => v.iter().map(|x| x.eval(base)).sum(),
            Calc::Prod(v) => v.iter().map(|x| x.eval(base)).product(),
            Calc::Inv(v) => 1.0 / v.eval(base),
            Calc::Fn(n, a) => {
                let v: Vec<f32> = a.iter().map(|x| x.eval(base)).collect();
                match *n {
                    "min" => v.iter().copied().fold(f32::INFINITY, f32::min),
                    "max" => v.iter().copied().fold(f32::NEG_INFINITY, f32::max),
                    "clamp" => v[1].min(v[2]).max(v[0]),
                    "abs" => v[0].abs(),
                    "sign" => {
                        if v[0] == 0.0 {
                            0.0
                        } else {
                            v[0].signum()
                        }
                    }
                    "mod" => {
                        if v[1].is_infinite() {
                            if (v[0] < 0.0) != (v[1] < 0.0) { f32::NAN } else { v[0] }
                        } else {
                            v[0] - v[1] * (v[0] / v[1]).floor()
                        }
                    }
                    "rem" => {
                        if v[1].is_infinite() {
                            v[0]
                        } else {
                            v[0] % v[1]
                        }
                    }
                    "nearest" | "up" | "down" | "to-zero" => {
                        let (a, b) = (v[0], v[1].abs());
                        if b.is_infinite() {
                            return match *n {
                                "up" if a > 0.0 => f32::INFINITY,
                                "down" if a < 0.0 => f32::NEG_INFINITY,
                                _ => 0.0,
                            };
                        }
                        let q = a / b;
                        b * match *n {
                            "nearest" => (q + 0.5).floor(),
                            "up" => q.ceil(),
                            "down" => q.floor(),
                            _ => q.trunc(),
                        }
                    }
                    "sin" => v[0].to_radians().sin_(),
                    "cos" => v[0].to_radians().cos_(),
                    "tan" => v[0].to_radians().tan_(),
                    "asin" => v[0].asin_().to_degrees(),
                    "acos" => v[0].acos_().to_degrees(),
                    "atan" => v[0].atan_().to_degrees(),
                    "atan2" => v[0].atan2_(v[1]).to_degrees(),
                    "pow" => v[0].powf_(v[1]),
                    "sqrt" => v[0].sqrt(),
                    "hypot" => v.iter().map(|x| x * x).sum::<f32>().sqrt(),
                    "log" => {
                        if v.len() > 1 {
                            v[0].ln_() / v[1].ln_()
                        } else {
                            v[0].ln_()
                        }
                    }
                    "exp" => v[0].exp_(),
                    _ => 0.0,
                }
            }
        }
    }
    pub fn has_pct(&self) -> bool {
        match self {
            Calc::Num(_) => false,
            Calc::Lp(_, q) => *q != 0.0,
            Calc::Sum(v) | Calc::Prod(v) | Calc::Fn(_, v) => v.iter().any(|x| x.has_pct()),
            Calc::Inv(v) => v.has_pct(),
        }
    }
}

/// Length or percentage.
#[derive(Clone, Debug, PartialEq)]
pub enum LP {
    Px(f32),
    Pct(f32),
    Calc(Rc<Calc>),
}
/// Rounded to 1/64 of a pixel, like Chromium.
pub fn q(x: f32) -> f32 {
    if !x.is_finite() {
        return if x.is_nan() { 0.0 } else { 33554430.0 * x.signum() };
    }
    // Going through an integer costs much less than `trunc`, which is a function call on old processors
    let y = x as f64 * 64.0;
    ((if y.abs() < 1e15 { y as i64 as f64 } else { y.trunc() }) / 64.0) as f32
}
/// Scroll snap: starting place of the scrolling areas.
#[derive(Clone, PartialEq, Debug, Default)]
pub struct Snap {
    /// 1 horizontal, 2 vertical, 4 block axis, 8 line axis, 16 mandatory
    pub kind: u8,
    /// Alignment on the block axis then the line axis: 0 none, 1 start, 2 end, 3 middle
    pub align: [u8; 2],
    pub margin: [f32; 4],
    pub pad: [Option<LP>; 4],
}
impl LP {
    pub const ZERO: LP = LP::Px(0.0);
    pub fn raw(&self, base: f32) -> f32 {
        match self {
            LP::Px(v) => *v,
            LP::Pct(p) => p * base / 100.0,
            LP::Calc(c) => {
                let v = c.eval(base);
                if v.is_nan() { 0.0 } else { v }
            }
        }
    }
    pub fn get(&self, base: f32) -> f32 {
        q(self.raw(base))
    }
    /// A percentage on an unknown base returns None.
    pub fn opt(&self, base: Option<f32>) -> Option<f32> {
        match base {
            Some(b) => Some(self.get(b)),
            None if self.has_pct() => None,
            None => Some(self.get(0.0)),
        }
    }
    pub fn has_pct(&self) -> bool {
        match self {
            LP::Px(_) => false,
            LP::Pct(_) => true,
            LP::Calc(c) => c.has_pct(),
        }
    }
    pub fn is_zero(&self) -> bool {
        matches!(self, LP::Px(v) if *v == 0.0) || matches!(self, LP::Pct(v) if *v == 0.0)
    }
    pub fn from_calc(c: Calc) -> LP {
        if c.has_pct() {
            if let Calc::Lp(a, b) = c {
                if a == 0.0 {
                    return LP::Pct(b);
                }
            }
            LP::Calc(Rc::new(c))
        } else {
            let v = c.eval(0.0);
            LP::Px(if v.is_nan() { 0.0 } else { v })
        }
    }
    pub fn as_calc(&self) -> Calc {
        match self {
            LP::Px(v) => Calc::Lp(*v, 0.0),
            LP::Pct(v) => Calc::Lp(0.0, *v),
            LP::Calc(c) => (**c).clone(),
        }
    }
    pub fn scale(&self, k: f32) -> LP {
        match self {
            LP::Px(v) => LP::Px(v * k),
            LP::Pct(v) => LP::Pct(v * k),
            LP::Calc(c) => LP::Calc(Rc::new(Calc::Prod(vec![(**c).clone(), Calc::Num(k)]))),
        }
    }
    pub fn add(&self, o: &LP) -> LP {
        match (self, o) {
            (LP::Px(a), LP::Px(b)) => LP::Px(a + b),
            (LP::Pct(a), LP::Pct(b)) => LP::Pct(a + b),
            _ => LP::from_calc(Calc::Sum(vec![self.as_calc(), o.as_calc()])),
        }
    }
    pub fn lerp(&self, o: &LP, t: f32) -> LP {
        self.scale(1.0 - t).add(&o.scale(t))
    }
}

#[derive(Clone, Debug, PartialEq)]
pub enum Size {
    Auto,
    None,
    Min,
    Max,
    Fit,
    FitLen(LP),
    Stretch,
    Content,
    Len(LP),
    /// calc-size(keyword, factor, addition)
    CalcSize(Box<Size>, Rc<Vec<T>>),
}
impl Size {
    pub fn is_auto(&self) -> bool {
        matches!(self, Size::Auto)
    }
    pub fn intrinsic(&self) -> bool {
        matches!(self, Size::Min | Size::Max | Size::Fit | Size::FitLen(_) | Size::Content | Size::CalcSize(..))
    }
}

macro_rules! kw {
    ($n:ident { $($v:ident = $s:literal $(| $s2:literal)*),* $(,)? }) => {
        #[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
        pub enum $n { $($v),* }
        impl $n {
            pub fn parse(t: &T) -> Option<$n> {
                $n::of(&t.ident()?.to_ascii_lowercase())
            }
            pub fn of(i: &str) -> Option<$n> {
                match i { $($s $(| $s2)* => Some($n::$v),)* _ => None }
            }
            pub fn name(self) -> &'static str {
                match self { $($n::$v => $s),* }
            }
        }
    };
}
kw!(Disp { None="none", Contents="contents", Block="block", Inline="inline", InlineBlock="inline-block"|"inline flow-root", ListItem="list-item", Flex="flex"|"-webkit-flex", InlineFlex="inline-flex"|"-webkit-inline-flex", Grid="grid", InlineGrid="inline-grid", GridLanes="grid-lanes", InlineGridLanes="inline-grid-lanes", Table="table", InlineTable="inline-table", RowGroup="table-row-group", HeaderGroup="table-header-group", FooterGroup="table-footer-group", Row="table-row", Cell="table-cell", Column="table-column", ColumnGroup="table-column-group", Caption="table-caption", FlowRoot="flow-root", Ruby="ruby", BlockRuby="block-ruby", RubyText="ruby-text", WebkitBox="-webkit-box", WebkitInlineBox="-webkit-inline-box", InlineListItem="inline list-item", InlineRootListItem="inline flow-root list-item", RootListItem="flow-root list-item", Math="math", BlockMath="block-math" });
impl Disp {
    pub fn list_item(self) -> bool {
        matches!(self, Disp::ListItem | Disp::RootListItem | Disp::InlineListItem | Disp::InlineRootListItem)
    }
    pub fn inline_level(self) -> bool {
        use Disp::*;
        matches!(self, Inline | InlineBlock | InlineFlex | InlineGrid | InlineGridLanes | InlineTable | Ruby | RubyText | WebkitInlineBox | InlineListItem | InlineRootListItem | Math)
    }
    pub fn inlinify(self) -> Disp {
        use Disp::*;
        match self {
            Block | FlowRoot => InlineBlock,
            ListItem | RootListItem => InlineRootListItem,
            Flex => InlineFlex,
            Grid => InlineGrid,
            Table => InlineTable,
            WebkitBox => WebkitInlineBox,
            BlockRuby => Ruby,
            BlockMath => Math,
            d => d,
        }
    }
    pub fn blockify(self) -> Disp {
        use Disp::*;
        match self {
            Inline | InlineBlock | RowGroup | HeaderGroup | FooterGroup | Row | Cell | Column | ColumnGroup | Caption | RubyText => Block,
            Ruby => BlockRuby,
            InlineListItem | InlineRootListItem => ListItem,
            InlineFlex => Flex,
            InlineGrid => Grid,
            InlineGridLanes => GridLanes,
            InlineTable => Table,
            WebkitInlineBox => WebkitBox,
            Math => BlockMath,
            x => x,
        }
    }
    pub fn table_part(self) -> bool {
        use Disp::*;
        matches!(self, RowGroup | HeaderGroup | FooterGroup | Row | Cell | Column | ColumnGroup | Caption)
    }
    pub fn is_flex(self) -> bool {
        matches!(self, Disp::Flex | Disp::InlineFlex | Disp::WebkitBox | Disp::WebkitInlineBox)
    }
    pub fn is_grid(self) -> bool {
        matches!(self, Disp::Grid | Disp::InlineGrid | Disp::GridLanes | Disp::InlineGridLanes)
    }
}
kw!(Pos { Static="static", Relative="relative", Absolute="absolute", Fixed="fixed", Sticky="sticky"|"-webkit-sticky" });
kw!(FloatK { None="none", Left="left", Right="right", InlineStart="inline-start", InlineEnd="inline-end" });
kw!(ClearK { None="none", Left="left", Right="right", Both="both", InlineStart="inline-start", InlineEnd="inline-end" });
kw!(Overflow { Visible="visible", Hidden="hidden", Scroll="scroll", Auto="auto"|"overlay", Clip="clip" });
kw!(BStyle { None="none", Hidden="hidden", Dotted="dotted", Dashed="dashed", Solid="solid"|"auto", Double="double", Groove="groove", Ridge="ridge", Inset="inset", Outset="outset" });
kw!(Vis { Visible="visible", Hidden="hidden", Collapse="collapse" });
kw!(Dir { Ltr="ltr", Rtl="rtl" });
kw!(Wm { Htb="horizontal-tb"|"lr"|"lr-tb"|"rl"|"rl-tb", Vrl="vertical-rl"|"tb"|"tb-rl", Vlr="vertical-lr", Srl="sideways-rl", Slr="sideways-lr" });
kw!(TextOrient { Mixed="mixed", Upright="upright", Sideways="sideways"|"sideways-right" });
kw!(WsCollapse { Collapse="collapse", Preserve="preserve", PreserveBreaks="preserve-breaks", PreserveSpaces="preserve-spaces", BreakSpaces="break-spaces" });
kw!(WrapStyle { Auto="auto", Balance="balance", Pretty="pretty", Stable="stable" });
kw!(WordBreak { Normal="normal", BreakAll="break-all", KeepAll="keep-all", BreakWord="break-word", AutoPhrase="auto-phrase" });
kw!(OvWrap { Normal="normal", BreakWord="break-word", Anywhere="anywhere" });
kw!(LineBreak { Auto="auto", Loose="loose", Normal="normal", Strict="strict", Anywhere="anywhere" });
kw!(Hyphens { None="none", Manual="manual", Auto="auto" });
kw!(TAlign { Start="start", End="end", Left="left", Right="right", Center="center", Justify="justify", MatchParent="match-parent"|"-webkit-match-parent", WLeft="-webkit-left", WRight="-webkit-right", WCenter="-webkit-center", ICenter="-internal-center", Auto="auto" });
kw!(TJustify { Auto="auto", None="none", InterWord="inter-word", InterChar="inter-character"|"distribute" });
kw!(BorderCollapse { Separate="separate", Collapse="collapse" });
kw!(FlexDir { Row="row", RowRev="row-reverse", Col="column", ColRev="column-reverse" });
kw!(FlexWrap { No="nowrap", Wrap="wrap", Rev="wrap-reverse", Bal="balance", BalRev="wrap-reverse balance" });
impl FlexWrap {
    pub fn rev(self) -> bool {
        matches!(self, FlexWrap::Rev | FlexWrap::BalRev)
    }
    pub fn balanced(self) -> bool {
        matches!(self, FlexWrap::Bal | FlexWrap::BalRev)
    }
    /// Words of the property, in any order.
    pub fn words(v: &[&str]) -> Option<FlexWrap> {
        let v: Vec<String> = v.iter().map(|w| w.to_ascii_lowercase()).collect();
        match &v.iter().map(|w| &**w).collect::<Vec<_>>()[..] {
            [w] if *w != "wrap-reverse balance" => FlexWrap::of(w),
            ["wrap", "balance"] | ["balance", "wrap"] => Some(FlexWrap::Bal),
            ["wrap-reverse", "balance"] | ["balance", "wrap-reverse"] => Some(FlexWrap::BalRev),
            _ => None,
        }
    }
}
kw!(Blend { Normal="normal", Multiply="multiply", Screen="screen", Overlay="overlay", Darken="darken", Lighten="lighten", ColorDodge="color-dodge", ColorBurn="color-burn", HardLight="hard-light", SoftLight="soft-light", Difference="difference", Exclusion="exclusion", Hue="hue", Saturation="saturation", Color="color", Luminosity="luminosity", PlusLighter="plus-lighter", PlusDarker="plus-darker" });
kw!(BoxRef { Border="border-box", Padding="padding-box", Content="content-box", Margin="margin-box", Fill="fill-box", Stroke="stroke-box", View="view-box", Text="text", BorderArea="border-area", BorderText="border-area text", NoClip="no-clip", HalfBorder="half-border-box" });
kw!(Fit { Fill="fill", Contain="contain", Cover="cover", None="none", ScaleDown="scale-down" });
// Layer mask: what the element lets through of its following siblings
kw!(KMask { None="none", Alpha="alpha", Luminance="luminance", Outline="outline" });
kw!(Isolation { Auto="auto", Isolate="isolate" });
kw!(UBidi { Normal="normal", Embed="embed", Isolate="isolate"|"-webkit-isolate", Override="bidi-override", IsolateOverride="isolate-override"|"-webkit-isolate-override", Plaintext="plaintext"|"-webkit-plaintext" });
kw!(DecoStyle { Solid="solid", Double="double", Dotted="dotted", Dashed="dashed", Wavy="wavy" });
kw!(ImgRender { Auto="auto"|"smooth"|"high-quality"|"optimizequality"|"optimizespeed", Pixelated="pixelated"|"crisp-edges"|"-webkit-optimize-contrast" });
kw!(BreakK { Auto="auto", Avoid="avoid", AvoidCol="avoid-column", AvoidPage="avoid-page", Column="column", Page="page"|"left"|"right"|"recto"|"verso", Always="always"|"all", AvoidRegion="avoid-region", Region="region" });

impl Wm {
    pub fn vertical(self) -> bool {
        self != Wm::Htb
    }
    /// The block direction goes to the left.
    pub fn flipped(self) -> bool {
        matches!(self, Wm::Vrl | Wm::Srl)
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Al {
    Normal,
    Auto,
    Stretch,
    Start,
    End,
    FlexStart,
    FlexEnd,
    SelfStart,
    SelfEnd,
    Center,
    Left,
    Right,
    Baseline,
    LastBaseline,
    Between,
    Around,
    Evenly,
    AnchorCenter,
}
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Align {
    pub k: Al,
    pub safe: bool,
    /// "unsafe" is written
    pub hard: bool,
    pub legacy: bool,
}
pub const fn al(k: Al) -> Align {
    Align { k, safe: false, hard: false, legacy: false }
}

#[derive(Clone, Debug, PartialEq)]
pub enum Lh {
    Normal,
    Num(f32),
    Px(f32),
}
#[derive(Clone, Debug, PartialEq)]
pub enum VAlign {
    Baseline,
    Sub,
    Super,
    TextTop,
    TextBottom,
    Middle,
    Top,
    Bottom,
    Center,
    Len(LP),
}
#[derive(Clone, Debug, PartialEq)]
pub enum ZIndex {
    Auto,
    N(i32),
}
#[derive(Clone, Debug, PartialEq)]
pub enum Family {
    Name(Rc<str>),
    Generic(&'static str),
}

#[derive(Clone, Debug, PartialEq)]
pub struct Shadow {
    pub x: f32,
    pub y: f32,
    pub blur: f32,
    pub spread: f32,
    pub color: Color,
    /// Without a colour of its own: each text that inherits it puts its own
    pub own: bool,
    pub inset: bool,
}
impl Shadow {
    pub fn ink(&self, st: &Style) -> Color {
        if self.own { st.color } else { self.color }
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct Stop {
    /// None = interpolation hint
    pub color: Option<Color>,
    pub pos: Option<LP>,
}
#[derive(Clone, Debug, PartialEq)]
pub enum Extent {
    ClosestSide,
    FarthestSide,
    ClosestCorner,
    FarthestCorner,
    Len(LP),
}
#[derive(Clone, Debug, PartialEq)]
pub enum GKind {
    Angle(f32),
    /// To a corner: (right?, bottom?)
    Corner(f32, f32),
    /// circle, x and y sizes, centre
    Radial(bool, Extent, Extent, (LP, LP)),
    Conic(f32, (LP, LP)),
}
#[derive(Clone, Debug, PartialEq)]
pub struct Grad {
    pub kind: GKind,
    pub repeating: bool,
    pub stops: Vec<Stop>,
    pub space: Sp,
    pub hue: Hue,
}
#[derive(Clone, Debug, PartialEq)]
pub enum Img {
    None,
    Url(Rc<str>),
    Grad(Rc<Grad>),
    Color(Color),
    /// image-set: image and density
    Dense(Rc<Img>, f32),
    CrossFade(Rc<Vec<(Img, f32)>>),
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Rep {
    Repeat,
    No,
    Space,
    Round,
}
#[derive(Clone, Debug, PartialEq)]
pub enum BgSize {
    Cover,
    Contain,
    Len(Option<LP>, Option<LP>),
}
#[derive(Clone, Debug, PartialEq)]
pub struct BgLayer {
    pub image: Img,
    pub pos: (LP, LP),
    pub size: BgSize,
    pub repeat: (Rep, Rep),
    pub fixed: bool,
    /// Scrolls with the content
    pub local: bool,
    pub origin: BoxRef,
    pub clip: BoxRef,
    pub blend: Blend,
    /// Masks: compositing operator and luminance mode
    pub comp: MaskComp,
    pub lum: Option<bool>,
}
kw!(MaskComp { Add="add"|"source-over", Subtract="subtract"|"source-out", Intersect="intersect"|"source-in", Exclude="exclude"|"xor" });
impl Default for BgLayer {
    fn default() -> BgLayer {
        BgLayer {
            image: Img::None,
            pos: (LP::Pct(0.0), LP::Pct(0.0)),
            size: BgSize::Len(None, None),
            repeat: (Rep::Repeat, Rep::Repeat),
            fixed: false,
            local: false,
            origin: BoxRef::Padding,
            clip: BoxRef::Border,
            blend: Blend::Normal,
            comp: MaskComp::Add,
            lum: None,
        }
    }
}

#[derive(Clone, Debug, PartialEq)]
pub enum Ts {
    Auto,
    Min,
    Max,
    Len(LP),
    Fr(f32),
}
#[derive(Clone, Debug, PartialEq)]
pub struct Track {
    pub min: Ts,
    pub max: Ts,
    pub fit: Option<LP>,
    /// Tracks born from the same repetition: they are rounded together. 0 = single track
    pub grp: u32,
}
#[derive(Clone, Debug, PartialEq)]
pub enum Tl {
    Names(Vec<Rc<str>>),
    Track(Track),
    /// repetition: 0 = auto-fill, -1 = auto-fit
    Repeat(i32, Vec<Tl>),
}
#[derive(Clone, Debug, PartialEq, Default)]
pub struct Template {
    pub list: Vec<Tl>,
    pub subgrid: bool,
    pub masonry: bool,
}
#[derive(Clone, Debug, PartialEq)]
pub struct GridLine {
    pub n: i32,
    pub name: Option<Rc<str>>,
    pub span: bool,
}
impl GridLine {
    pub const AUTO: GridLine = GridLine { n: 0, name: None, span: false };
    pub fn is_auto(&self) -> bool {
        self.n == 0 && self.name.is_none()
    }
}

#[derive(Clone, Debug, PartialEq)]
pub enum Tf {
    Translate(LP, LP, f32),
    Scale(f32, f32, f32),
    Rotate(f32, f32, f32, f32),
    Skew(f32, f32),
    Matrix([f32; 16]),
    Perspective(Option<f32>),
}
#[derive(Clone, Debug, PartialEq)]
pub enum Filter {
    Blur(f32),
    Brightness(f32),
    Contrast(f32),
    Grayscale(f32),
    Hue(f32),
    Invert(f32),
    Opacity(f32),
    Saturate(f32),
    Sepia(f32),
    Drop(Shadow),
    Url(Rc<str>),
}
#[derive(Clone, Debug, PartialEq)]
pub enum Shape {
    Inset([LP; 4], [(LP, LP); 4]),
    Circle(Extent, Option<(LP, LP)>),
    Ellipse(Extent, Extent, Option<(LP, LP)>),
    /// Points, radius of the corners
    Polygon(bool, Vec<(LP, LP)>, LP),
    /// Path and enlargement
    Path(bool, Rc<str>, f32),
    /// shape(): commands already translated; after the points of a curve, the origin of each
    /// control point (0 that of the command, 1 start, 2 end, 3 corner); an arc that has only
    /// one radius carries one more value
    Cmds(bool, Rc<Vec<(char, Vec<LP>, bool)>>),
}
#[derive(Clone, Debug, PartialEq)]
pub enum ClipPath {
    None,
    Url(Rc<str>),
    Shape(Shape, BoxRef),
    Box(BoxRef),
}
#[derive(Clone, Debug, PartialEq)]
pub enum ShapeOut {
    None,
    Box(BoxRef),
    Shape(Shape, BoxRef),
    Image(Img),
}
#[derive(Clone, Debug, PartialEq)]
pub enum Content {
    Str(Rc<str>),
    Image(Img),
    Counter(Rc<str>, Rc<str>),
    Counters(Rc<str>, Rc<str>, Rc<str>),
    Attr(Rc<str>),
    OpenQuote,
    CloseQuote,
    NoOpen,
    NoClose,
}
#[derive(Clone, Debug, PartialEq)]
pub enum ContentV {
    Normal,
    None,
    List(Vec<Content>),
}
#[derive(Clone, Debug, PartialEq)]
pub enum ListStyle {
    None,
    Name(Rc<str>),
    Str(Rc<str>),
    /// symbols(type, symbols)
    Symbols(Rc<str>, Vec<Rc<str>>),
}
#[derive(Clone, Debug, PartialEq)]
pub enum SvgPaint {
    None,
    Color(Color),
    Current,
    Url(Rc<str>, Option<Color>),
    Context(bool),
}
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum FontStyle {
    Normal,
    Italic,
    Oblique(f32),
}
#[derive(Clone, Debug, PartialEq)]
pub struct Deco {
    pub under: bool,
    pub over: bool,
    pub through: bool,
    pub style: DecoStyle,
    pub color: Option<Color>,
    /// None = auto, Some(None) = from-font
    pub thick: Option<Option<LP>>,
    /// text-decoration-inset; None = auto
    pub inset: Option<[LP; 2]>,
}
#[derive(Clone, Debug, PartialEq)]
pub struct Anim {
    pub name: Rc<str>,
    pub dur: f32,
    pub delay: f32,
    pub iter: f32,
    pub dir: u8,
    pub fill: u8,
    pub paused: bool,
    pub timing: Timing,
}
#[derive(Clone, Debug, PartialEq)]
pub enum Timing {
    Bezier(f32, f32, f32, f32),
    Steps(u32, u8),
    Linear(Rc<Vec<(f32, f32)>>),
}
#[derive(Clone, Debug, PartialEq)]
pub struct BorderImage {
    pub src: Img,
    pub slice: [LP; 4],
    pub fill: bool,
    /// Widths: Ok(length) or Err(multiple); None = auto
    pub width: [Option<Result<LP, f32>>; 4],
    pub outset: [Result<LP, f32>; 4],
    pub repeat: (Rep, Rep, bool, bool),
}
impl Default for BorderImage {
    fn default() -> Self {
        BorderImage {
            src: Img::None,
            slice: [LP::Pct(100.0), LP::Pct(100.0), LP::Pct(100.0), LP::Pct(100.0)],
            fill: false,
            width: [Some(Err(1.0)), Some(Err(1.0)), Some(Err(1.0)), Some(Err(1.0))],
            outset: [Err(0.0), Err(0.0), Err(0.0), Err(0.0)],
            repeat: (Rep::No, Rep::No, true, true),
        }
    }
}
#[derive(Clone, Debug, PartialEq)]
pub struct Emphasis {
    pub mark: Option<Rc<str>>,
    pub color: Option<Color>,
    pub under: bool,
}

/// Border: top, right, bottom, left.
#[derive(Clone, Debug, PartialEq)]
pub struct Border {
    pub w: f32,
    pub s: BStyle,
    /// None = currentColor
    pub c: Option<Color>,
}
impl Border {
    pub fn width(&self) -> f32 {
        if matches!(self.s, BStyle::None | BStyle::Hidden) { 0.0 } else { self.w }
    }
}

pub use crate::vars::Vars;

/// Rare values, shared as long as nobody changes them.
#[derive(Debug)]
pub struct Cold<T>(Rc<T>);
impl<T> Clone for Cold<T> {
    fn clone(&self) -> Self {
        Cold(self.0.clone())
    }
}
impl<T> std::ops::Deref for Cold<T> {
    type Target = T;
    fn deref(&self) -> &T {
        &self.0
    }
}
impl<T: Clone> std::ops::DerefMut for Cold<T> {
    fn deref_mut(&mut self) -> &mut T {
        Rc::make_mut(&mut self.0)
    }
}

/// Properties of an element. The common ones are here, the rare ones in `Own` and `Inh`,
/// reached by the same name: `style.filter` reads `style.own.filter`.
#[derive(Clone, Debug)]
pub struct Style {
    /// Background or border chosen by the page: the field loses its original look
    pub themed: bool,
    pub ubidi: UBidi,
    // ---- inherited
    pub vars: Vars,
    pub color: Color,
    pub family: Rc<Vec<Family>>,
    pub font_size: f32,
    /// Size keyword (1 to 8, 4 = medium, 0 = none), absolute size
    pub fkw: u8,
    pub fabs: bool,
    /// Size requested before zoom or minimum size
    pub weight: f32,
    pub fstyle: FontStyle,
    pub stretch: f32,
    pub variations: Rc<Vec<([u8; 4], f32)>>,
    pub caps: u8,
    pub font_pos: u8,
    pub kerning: bool,
    pub optical: bool,
    pub line_height: Lh,
    pub letter: LP,
    pub word: LP,
    pub ws: WsCollapse,
    pub nowrap: bool,
    pub wrap_style: WrapStyle,
    pub word_break: WordBreak,
    pub ov_wrap: OvWrap,
    pub line_break: LineBreak,
    pub hyphens: Hyphens,
    pub tab_size: Result<f32, f32>,
    pub talign: TAlign,
    pub talign_last: TAlign,
    pub indent: (LP, bool, bool),
    pub ttransform: (u8, bool, bool),
    pub dir: Dir,
    pub wm: Wm,
    pub vis: Vis,
    pub lst: ListStyle,
    pub lst_in: bool,
    pub bcollapse: BorderCollapse,
    pub bspacing: (f32, f32),
    pub caption_bottom: bool,
    pub empty_hide: bool,
    pub tshadow: Rc<Vec<Shadow>>,
    /// 0: never, 1: except ideographs, 2: always
    pub skip_ink: u8,
    pub img_render: ImgRender,
    pub dark: bool,
    pub zoom: f32,
    /// Declarations that depend on currentcolor: a child that takes them over computes them with its colour
    pub cur_decls: Option<Rc<Vec<(Rc<str>, Rc<Vec<T>>)>>>,
    pub lang: Rc<str>,
    pub pointer_none: bool,
    // ---- not inherited
    pub display: Disp,
    pub orig_inline: bool,
    /// Without a box (display:contents) in a flex or grid container: its children are its items
    pub items: bool,
    /// Form control that is inline for the author, placed as an inline block
    pub faux: bool,
    pub pos: Pos,
    pub float: FloatK,
    pub clear: ClearK,
    pub ovx: Overflow,
    pub ovy: Overflow,
    pub inset: [Size; 4],
    pub margin: [Size; 4],
    /// Default margins of the browser, ignored in quirks mode at the edge of body and cells
    pub quirky: [bool; 4],
    pub padding: [LP; 4],
    pub border: [Border; 4],
    pub radius: [(LP, LP); 4],
    pub width: Size,
    pub height: Size,
    pub min_w: Size,
    pub min_h: Size,
    pub max_w: Size,
    pub max_h: Size,
    pub border_box: bool,
    pub fdir: FlexDir,
    pub fwrap: FlexWrap,
    /// Minimum number of lines of a balanced flex container
    pub flines: u32,
    pub grow: f32,
    pub shrink: f32,
    pub basis: Size,
    pub order: i32,
    pub jc: Align,
    pub ac: Align,
    pub ji: Align,
    pub ai: Align,
    pub js: Align,
    pub as_: Align,
    pub gap: (Option<LP>, Option<LP>),
    pub z: ZIndex,
    pub opacity: f32,
    pub transform: Rc<Vec<Tf>>,
    pub bg: Rc<Vec<BgLayer>>,
    pub bgc: Color,
    pub bshadow: Rc<Vec<Shadow>>,
    pub valign: VAlign,
    /// Bits: 1 size, 2 layout, 4 paint, 8 inline-size, 16 style
    pub contain: u8,
    pub ctype: u8,
    pub own: Cold<Own>,
}
impl std::ops::Deref for Style {
    type Target = Own;
    fn deref(&self) -> &Own {
        &self.own
    }
}
impl std::ops::DerefMut for Style {
    fn deref_mut(&mut self) -> &mut Own {
        &mut self.own
    }
}
impl std::ops::Deref for Own {
    type Target = Inh;
    fn deref(&self) -> &Inh {
        &self.inh
    }
}
impl std::ops::DerefMut for Own {
    fn deref_mut(&mut self) -> &mut Inh {
        &mut self.inh
    }
}
/// Rare properties, not inherited.
#[derive(Clone, Debug)]
pub struct Own {
    pub inh: Cold<Inh>,
    /// Reference box of "overflow: clip" and margin around it
    pub ov_clip_margin: (BoxRef, f32),
    pub snap: Snap,
    pub corner: [f32; 4],
    pub bimage: Rc<BorderImage>,
    /// (auto?, ratio)
    pub aspect: Option<(bool, Option<f32>)>,
    pub tcols: Rc<Template>,
    pub trows: Rc<Template>,
    pub acols: Rc<Vec<Track>>,
    pub arows: Rc<Vec<Track>>,
    pub areas: Rc<Vec<Vec<Rc<str>>>>,
    pub gflow_col: bool,
    pub gdense: bool,
    pub gline: [GridLine; 4],
    pub translate: Option<(LP, LP, f32)>,
    pub rotate: Option<(f32, f32, f32, f32)>,
    pub scale: Option<(f32, f32, f32)>,
    pub torigin: (LP, LP, f32),
    pub tbox: BoxRef,
    pub perspective: Option<f32>,
    pub porigin: (LP, LP),
    pub preserve3d: bool,
    pub backface_hidden: bool,
    pub filter: Rc<Vec<Filter>>,
    pub backdrop: Rc<Vec<Filter>>,
    pub blend: Blend,
    pub isolate: Isolation,
    pub kmask: KMask,
    /// `-kalka-hole: open`
    pub khole: bool,
    pub mask: Rc<Vec<BgLayer>>,
    pub mask_border: Rc<BorderImage>,
    pub clip_path: Rc<ClipPath>,
    pub clip: Option<[Option<f32>; 4]>,
    pub outline: Border,
    pub outline_off: f32,
    pub outline_auto: bool,
    pub deco: Deco,
    pub content: Rc<ContentV>,
    pub c_reset: Rc<Vec<(Rc<str>, i32, bool)>>,
    pub c_inc: Rc<Vec<(Rc<str>, i32)>>,
    pub c_set: Rc<Vec<(Rc<str>, i32)>>,
    pub tfixed: bool,
    pub col_count: Option<u32>,
    pub col_width: Option<f32>,
    pub col_height: Option<f32>,
    /// column-wrap: 0 auto, 1 wrap, 2 nowrap
    pub col_wrap: u8,
    pub col_rule: Border,
    pub row_rule: Border,
    pub gaps: Rc<crate::gaps::Deco>,
    pub col_fill_auto: bool,
    pub col_span: bool,
    pub br_before: BreakK,
    pub br_after: BreakK,
    pub br_inside: BreakK,
    pub fit: Fit,
    pub opos: (LP, LP),
    /// Part of the image used as the whole image
    pub oview: Option<Rc<Shape>>,
    pub cname: Rc<Vec<Rc<str>>>,
    pub ci_size: (Option<Option<f32>>, Option<Option<f32>>),
    pub content_vis: u8,
    pub anims: Rc<Vec<Anim>>,
    pub shape: Rc<ShapeOut>,
    pub shape_margin: LP,
    pub shape_thresh: f32,
    pub will_sc: bool,
    /// will-change: 1 and 2 containing block even for fixed ones (2 inline too), 4 for
    /// absolute ones, 8 a rank; 16: the element carries a transition name; 32: it starts from a whole pixel
    pub will_cb: u8,
    pub line_clamp: Option<u32>,
    pub text_overflow: Option<Rc<str>>,
    pub box_trim: (bool, bool),
    /// margin-trim: top, line end, bottom, line start (in the text direction)
    pub mtrim: [bool; 4],
    pub resize: bool,
    pub gutter: u8,
    /// `scroll-marker-group`: 1 before, 2 after; `scroll-target-group: auto`
    pub marks: u8,
    /// border-shape: one or two shapes and their box
    pub border_shape: Option<Rc<Vec<(Shape, BoxRef)>>>,
    pub targets: bool,
    pub sb_width: u8,
    pub appearance: bool,
    pub field_content: bool,
    /// appearance: base-select
    pub bare_sel: bool,
    /// baseline-source: first (1) or last (2) baseline
    pub base_src: u8,
    pub initial_letter: Option<(f32, f32)>,
    pub anchor_name: Rc<Vec<Rc<str>>>,
    pub pos_anchor: Option<Rc<str>>,
    pub pos_area: Option<(u8, u8)>,
    pub anchor_scope: Rc<Vec<Rc<str>>>,
    /// position-try-fallbacks and position-try-order
    pub pos_try: (Rc<Vec<Vec<Rc<str>>>>, u8),
    /// position-visibility: 1 no-overflow, 2 anchors-visible, 4 anchors-valid, 8 always
    pub pos_vis: u8,
    /// anchor() functions kept for layout: (property, tokens)
    pub anchored: Rc<Vec<(Rc<str>, Rc<Vec<T>>)>>,
    pub box_orient_v: bool,
    pub box_flex: f32,
    pub box_pack: u8,
    pub box_align: u8,
    pub box_reverse: bool,
    pub box_deco_clone: bool,
    pub stop_color: Color,
    pub stop_op: f32,
    pub flood: Color,
    pub flood_op: f32,
    /// Filter colour taken from currentcolor: the result cannot guide a displacement
    pub taint: bool,
    pub lighting: Color,
    pub x: Option<LP>,
    pub y: Option<LP>,
    pub cx: Option<LP>,
    pub cy: Option<LP>,
    pub r: Option<LP>,
    pub rx: Option<LP>,
    pub ry: Option<LP>,
    pub d: Option<Rc<str>>,
    pub mask_lum: bool,
    pub vec_effect: bool,
    pub alt_base: VAlign,
    pub offset_path: Option<Rc<(crate::motion::Way, BoxRef)>>,
    pub offset_pos: crate::motion::OffPos,
    pub offset_dist: LP,
    pub offset_rot: (bool, f32),
    pub offset_anchor: Option<(LP, LP)>,
    pub rule_break: u8,
}
/// Rare inherited properties.
#[derive(Clone, Debug)]
pub struct Inh {
    pub features: Rc<Vec<([u8; 4], u32)>>,
    pub feat_low: Rc<Vec<([u8; 4], u32)>>,
    pub ligatures: Rc<Vec<([u8; 4], u32)>>,
    pub numeric: Rc<Vec<([u8; 4], u32)>>,
    pub east_asian: Rc<Vec<([u8; 4], u32)>>,
    pub alternates: Rc<Vec<([u8; 4], u32)>>,
    /// font-variant-alternates by name: (kind, name)
    pub alt_names: Rc<Vec<(Rc<str>, Rc<str>)>>,
    pub lang_ov: Rc<str>,
    pub emoji_variant: u8,
    pub synth_weight: bool,
    pub synth_style: bool,
    pub synth_caps: bool,
    /// `text-rendering: geometricPrecision`
    pub geometric: bool,
    pub size_adjust: Option<(u8, f32)>,
    pub palette: Rc<str>,
    pub hyphen_char: Option<Rc<str>>,
    /// Length of the word, letters before, letters after
    pub hyph_lim: [u16; 3],
    pub tjustify: TJustify,
    pub orient: TextOrient,
    pub combine: bool,
    pub lst_img: Img,
    pub quotes: Option<Rc<Vec<(Rc<str>, Rc<str>)>>>,
    pub fill_color: Option<Color>,
    pub text_stroke: (f32, Option<Color>),
    pub emphasis: Option<Rc<Emphasis>>,
    pub emph_under: bool,
    pub under_pos: u8,
    pub under_off: Option<LP>,
    pub accent: Option<Color>,
    pub orphans: i32,
    pub widows: i32,
    pub hanging: u8,
    /// -webkit-text-security: sign that hides each letter
    pub veil: Option<char>,
    pub ruby_under: bool,
    pub ruby_align: u8,
    pub ruby_over: u8,
    pub in_ruby: bool,
    pub text_box_edge: (u8, u8),
    /// `text-fit`: 1 grow or 2 shrink, 0 together, 1 per line or 2 per line including the last, limit factor
    pub text_fit: (u8, u8, f32),
    /// Formulas: script level, display style, scripts at their normal height
    pub math_depth: i32,
    pub math_style: bool,
    pub math_shift: bool,
    pub autospace: bool,
    pub spacing_trim: u8,
    pub fill: SvgPaint,
    pub fill_op: f32,
    pub fill_even: bool,
    pub stroke: SvgPaint,
    pub stroke_op: f32,
    pub stroke_w: LP,
    pub line_cap: u8,
    pub line_join: u8,
    pub miter: f32,
    pub dash: Rc<Vec<LP>>,
    pub dash_off: LP,
    pub clip_even: bool,
    pub marker: [Option<Rc<str>>; 3],
    pub paint_order: [u8; 3],
    pub anchor: u8,
    pub dom_base: u8,
    pub cif_linear: bool,
    pub ci_linear: bool,
}

fn b0() -> Border {
    Border { w: 3.0, s: BStyle::None, c: None }
}

impl Default for Style {
    fn default() -> Style {
        Style {
            themed: false,
            ubidi: UBidi::Normal,
            vars: Vars::default(),
            color: Color::BLACK,
            family: Rc::new(vec![Family::Generic("serif")]),
            font_size: 16.0,
            fkw: 4,
            fabs: false,
            weight: 400.0,
            fstyle: FontStyle::Normal,
            stretch: 100.0,
            variations: Rc::default(),
            caps: 0,
            font_pos: 0,
            kerning: true,
            optical: true,
            line_height: Lh::Normal,
            letter: LP::ZERO,
            word: LP::ZERO,
            ws: WsCollapse::Collapse,
            nowrap: false,
            wrap_style: WrapStyle::Auto,
            word_break: WordBreak::Normal,
            ov_wrap: OvWrap::Normal,
            line_break: LineBreak::Auto,
            hyphens: Hyphens::Manual,
            tab_size: Ok(8.0),
            talign: TAlign::Start,
            talign_last: TAlign::Auto,
            indent: (LP::ZERO, false, false),
            ttransform: (0, false, false),
            dir: Dir::Ltr,
            wm: Wm::Htb,
            vis: Vis::Visible,
            lst: ListStyle::Name("disc".into()),
            lst_in: false,
            bcollapse: BorderCollapse::Separate,
            bspacing: (0.0, 0.0),
            caption_bottom: false,
            empty_hide: false,
            tshadow: Rc::default(),
            skip_ink: 1,
            img_render: ImgRender::Auto,
            dark: false,
            zoom: 1.0,
            cur_decls: None,
            lang: "".into(),
            pointer_none: false,
            display: Disp::Inline,
            orig_inline: true,
            items: false,
            faux: false,
            pos: Pos::Static,
            float: FloatK::None,
            clear: ClearK::None,
            ovx: Overflow::Visible,
            ovy: Overflow::Visible,
            inset: [Size::Auto, Size::Auto, Size::Auto, Size::Auto],
            margin: [Size::Len(LP::ZERO), Size::Len(LP::ZERO), Size::Len(LP::ZERO), Size::Len(LP::ZERO)],
            quirky: [false; 4],
            padding: [LP::ZERO, LP::ZERO, LP::ZERO, LP::ZERO],
            border: [b0(), b0(), b0(), b0()],
            radius: [(LP::ZERO, LP::ZERO), (LP::ZERO, LP::ZERO), (LP::ZERO, LP::ZERO), (LP::ZERO, LP::ZERO)],
            width: Size::Auto,
            height: Size::Auto,
            min_w: Size::Auto,
            min_h: Size::Auto,
            max_w: Size::None,
            max_h: Size::None,
            border_box: false,
            fdir: FlexDir::Row,
            fwrap: FlexWrap::No,
            flines: 1,
            grow: 0.0,
            shrink: 1.0,
            basis: Size::Auto,
            order: 0,
            jc: al(Al::Normal),
            ac: al(Al::Normal),
            ji: Align { k: Al::Normal, safe: false, hard: false, legacy: true },
            ai: al(Al::Normal),
            js: al(Al::Auto),
            as_: al(Al::Auto),
            gap: (None, None),
            z: ZIndex::Auto,
            opacity: 1.0,
            transform: Rc::default(),
            bg: Rc::new(vec![BgLayer::default()]),
            bgc: Color::CLEAR,
            bshadow: Rc::default(),
            valign: VAlign::Baseline,
            contain: 0,
            ctype: 0,
            own: Cold(Rc::new(Own {
            inh: Cold(Rc::new(Inh {
            features: Rc::default(),
            feat_low: Rc::default(),
            ligatures: Rc::default(),
            numeric: Rc::default(),
            east_asian: Rc::default(),
            alternates: Rc::default(),
            alt_names: Rc::default(),
            lang_ov: "".into(),
            emoji_variant: 0,
            synth_weight: true,
            synth_style: true,
            synth_caps: true,
            geometric: false,
            size_adjust: None,
            palette: "normal".into(),
            hyphen_char: None,
            hyph_lim: [5, 2, 2],
            tjustify: TJustify::Auto,
            orient: TextOrient::Mixed,
            combine: false,
            lst_img: Img::None,
            quotes: None,
            fill_color: None,
            text_stroke: (0.0, None),
            emphasis: None,
            emph_under: false,
            under_pos: 0,
            under_off: None,
            accent: None,
            orphans: 2,
            widows: 2,
            hanging: 0,
            veil: None,
            ruby_under: false,
            ruby_align: 0,
            ruby_over: 0,
            in_ruby: false,
            text_box_edge: (0, 0),
            text_fit: (0, 0, 0.0),
            math_depth: 0,
            math_style: true,
            math_shift: true,
            autospace: false,
            spacing_trim: 0,
            fill: SvgPaint::Color(Color::BLACK),
            fill_op: 1.0,
            fill_even: false,
            stroke: SvgPaint::None,
            stroke_op: 1.0,
            stroke_w: LP::Px(1.0),
            line_cap: 0,
            line_join: 0,
            miter: 4.0,
            dash: Rc::default(),
            dash_off: LP::ZERO,
            clip_even: false,
            marker: [None, None, None],
            paint_order: [0, 1, 2],
            anchor: 0,
            dom_base: 0,
            cif_linear: true,
            ci_linear: false,
            })),
            ov_clip_margin: (BoxRef::Padding, 0.0),
            snap: Snap::default(),
            corner: [2.0; 4],
            bimage: Rc::default(),
            aspect: None,
            tcols: Rc::default(),
            trows: Rc::default(),
            acols: Rc::default(),
            arows: Rc::default(),
            areas: Rc::default(),
            gflow_col: false,
            gdense: false,
            gline: [GridLine::AUTO, GridLine::AUTO, GridLine::AUTO, GridLine::AUTO],
            translate: None,
            rotate: None,
            scale: None,
            torigin: (LP::Pct(50.0), LP::Pct(50.0), 0.0),
            tbox: BoxRef::View,
            perspective: None,
            porigin: (LP::Pct(50.0), LP::Pct(50.0)),
            preserve3d: false,
            backface_hidden: false,
            filter: Rc::default(),
            backdrop: Rc::default(),
            blend: Blend::Normal,
            isolate: Isolation::Auto,
            kmask: KMask::None,
            khole: false,
            mask: Rc::new(vec![BgLayer { origin: BoxRef::Border, ..BgLayer::default() }]),
            mask_border: Rc::default(),
            clip_path: Rc::new(ClipPath::None),
            clip: None,
            outline: b0(),
            outline_off: 0.0,
            outline_auto: false,
            deco: Deco { under: false, over: false, through: false, style: DecoStyle::Solid, color: None, thick: None, inset: Some([LP::ZERO, LP::ZERO]) },
            content: Rc::new(ContentV::Normal),
            c_reset: Rc::default(),
            c_inc: Rc::default(),
            c_set: Rc::default(),
            tfixed: false,
            col_count: None,
            col_width: None,
            col_height: None,
            col_wrap: 0,
            col_rule: b0(),
            row_rule: b0(),
            gaps: Rc::new(crate::gaps::Deco::new()),
            col_fill_auto: false,
            col_span: false,
            br_before: BreakK::Auto,
            br_after: BreakK::Auto,
            br_inside: BreakK::Auto,
            fit: Fit::Fill,
            opos: (LP::Pct(50.0), LP::Pct(50.0)),
            oview: None,
            cname: Rc::default(),
            ci_size: (None, None),
            content_vis: 0,
            anims: Rc::default(),
            shape: Rc::new(ShapeOut::None),
            shape_margin: LP::ZERO,
            shape_thresh: 0.0,
            will_sc: false,
            will_cb: 0,
            line_clamp: None,
            text_overflow: None,
            box_trim: (false, false),
            mtrim: [false; 4],
            resize: false,
            gutter: 0,
            marks: 0,
            border_shape: None,
            targets: false,
            sb_width: 0,
            appearance: false,
            field_content: false,
            bare_sel: false,
            base_src: 0,
            initial_letter: None,
            anchor_name: Rc::default(),
            pos_anchor: None,
            pos_area: None,
            anchor_scope: Rc::default(),
            pos_try: Default::default(),
            pos_vis: 0,
            anchored: Rc::default(),
            box_orient_v: false,
            box_flex: 0.0,
            box_pack: 0,
            box_align: 0,
            box_reverse: false,
            box_deco_clone: false,
            stop_color: Color::BLACK,
            stop_op: 1.0,
            flood: Color::BLACK,
            flood_op: 1.0,
            taint: false,
            lighting: Color::rgb8(255, 255, 255),
            x: None,
            y: None,
            cx: None,
            cy: None,
            r: None,
            rx: None,
            ry: None,
            d: None,
            mask_lum: true,
            vec_effect: false,
            alt_base: VAlign::Baseline,
            offset_path: None,
            offset_pos: crate::motion::OffPos::Normal,
            offset_dist: LP::ZERO,
            offset_rot: (true, 0.0),
            offset_anchor: None,
            rule_break: 0,
            })),
        }
    }
}

/// Removes everything that would make a box a reference or a layer.
pub fn plain(s: &mut Style) {
    let d = Style::default();
    s.transform = d.transform.clone();
    s.filter = d.filter.clone();
    s.backdrop = d.backdrop.clone();
    s.clip_path = d.clip_path.clone();
    (s.translate, s.rotate, s.scale, s.perspective, s.opacity) = (None, None, None, None, 1.0);
    if s.offset_path.is_some() {
        s.own.offset_path = None
    }
}
impl Style {
    /// Starting style of a child: properties inherited from the parent, the others at their initial value.
    pub fn child_of(p: &Style, init: &Style) -> Style {
        let mut s = p.clone();
        s.reset_own(init);
        s
    }
    /// What the elements of a zoomed svg receive: their measures are those of the drawing, zoomed as a block.
    pub fn unzoomed(&self) -> Style {
        let mut s = self.scaled(1.0 / self.zoom);
        s.zoom = 1.0;
        s
    }
    /// Same style from the children's point of view: equal inherited properties.
    pub fn same_for_kids(&self, o: &Style) -> bool {
        macro_rules! r { ($($f:ident),*) => { $( (Rc::ptr_eq(&self.$f, &o.$f) || self.$f == o.$f) )&&* } }
        macro_rules! v { ($($f:ident),*) => { $( self.$f == o.$f )&&* } }
        self.display == o.display
            && self.ji == o.ji
            && v!(
            color, font_size, fkw, fabs, weight, fstyle, stretch, caps, font_pos, emoji_variant, kerning, optical, synth_weight, synth_style,
            synth_caps, geometric, size_adjust, line_height, letter, word, ws, nowrap, wrap_style, word_break, ov_wrap, line_break, hyphens, hyphen_char,
            hyph_lim, tab_size, talign, talign_last, tjustify, indent, ttransform, dir, wm, orient, combine, vis, lst, lst_in, lst_img, quotes,
            bcollapse, bspacing, caption_bottom, empty_hide, fill_color, text_stroke, emphasis, emph_under, under_pos, under_off, skip_ink,
            img_render, dark, accent, orphans, widows, hanging, veil, ruby_under, ruby_align, ruby_over, text_box_edge, text_fit, math_depth, math_style, math_shift, autospace, spacing_trim, zoom, pointer_none,
            fill, fill_op, fill_even, stroke, stroke_op, stroke_w, line_cap, line_join, miter, dash_off, clip_even, marker, paint_order, anchor,
            dom_base, cif_linear, ci_linear
            )
            && r!(
            family, features, feat_low, variations, ligatures, numeric, east_asian, alternates, alt_names, lang_ov, palette, tshadow, lang, dash
            )
            && self.vars.same(&o.vars)
    }
    /// Same layout: only colours or shadows differ.
    pub fn same_layout(&self, o: &Style) -> bool {
        if self.bgc.is_clear() != o.bgc.is_clear() || self.bshadow.is_empty() != o.bshadow.is_empty() {
            return false;
        }
        let mut s = self.clone();
        s.color = o.color.clone();
        s.bgc = o.bgc.clone();
        s.bshadow = o.bshadow.clone();
        for (a, b) in s.border.iter_mut().zip(&o.border) {
            a.c = b.c.clone()
        }
        // No field escapes being written in full, even if added later
        format!("{s:?}") == format!("{o:?}")
    }
    /// Resets the non-inherited properties to their initial value.
    pub fn reset_own(&mut self, i: &Style) {
        thread_local! {
            /// Last rare starting values, for the same inherited values
            static LAST: std::cell::RefCell<Option<(Cold<Own>, Cold<Own>)>> = const { std::cell::RefCell::new(None) };
        }
        macro_rules! r { ($($f:ident),*) => { $( self.$f = i.$f.clone(); )* } }
        r!(themed, ubidi, display, orig_inline, items, faux, pos, float, clear, ovx, ovy, inset, margin, padding, border, radius, width, height, min_w, min_h, max_w, max_h, border_box, fdir, fwrap, flines, grow, shrink, basis, order, jc, ac, ji, ai, js, as_, gap, z, opacity, transform, bg, bgc, bshadow, valign, contain, ctype);
        // Writing a rare value separates it from those of the other elements: only if it changes
        if self.in_ruby != i.in_ruby {
            self.in_ruby = i.in_ruby
        }
        let inh = &self.own.0.inh;
        if Rc::ptr_eq(&inh.0, &i.own.0.inh.0) {
            self.own = i.own.clone();
            return;
        }
        let kept = LAST.with(|l| l.borrow().as_ref().filter(|l| Rc::ptr_eq(&l.0.0, &i.own.0) && Rc::ptr_eq(&l.1.0.inh.0, &inh.0)).map(|l| l.1.clone()));
        self.own = kept.unwrap_or_else(|| {
            let o = Cold(Rc::new(Own { inh: inh.clone(), ..(*i.own.0).clone() }));
            LAST.with(|l| *l.borrow_mut() = Some((i.own.clone(), o.clone())));
            o
        })
    }
    /// "monospace" family alone: default size of 13 px
    pub fn mono(&self) -> bool {
        matches!(&self.family[..], [Family::Generic("monospace")])
    }
    pub fn is_abs(&self) -> bool {
        matches!(self.pos, Pos::Absolute | Pos::Fixed)
    }
    pub fn has_transform(&self) -> bool {
        !self.transform.is_empty() || self.translate.is_some() || self.rotate.is_some() || self.scale.is_some() || self.offset_path.is_some()
    }
    /// An effect that makes even an inline box a containing block.
    pub fn tinted(&self) -> bool {
        !self.filter.is_empty() || !self.backdrop.is_empty() || self.will_cb & 2 != 0
    }
    pub fn clips(&self) -> bool {
        self.ovx != Overflow::Visible || self.ovy != Overflow::Visible
    }
    pub fn scrolls(&self) -> bool {
        !matches!(self.ovx, Overflow::Visible | Overflow::Clip) || !matches!(self.ovy, Overflow::Visible | Overflow::Clip)
    }
    pub fn rtl(&self) -> bool {
        self.dir == Dir::Rtl
    }
}
#[test]
fn style_sizes() {
    // The size of a style matters: there are dozens of them per small page
    eprintln!("{} {} {}", size_of::<Style>(), size_of::<Own>(), size_of::<Inh>());
    assert!(size_of::<Style>() < 1200)
}
