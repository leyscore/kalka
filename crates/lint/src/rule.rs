// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The rules, and which of them apply.

/// How serious an issue is, the worst first.
#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Debug)]
pub enum Level {
    Error,
    Warning,
    Info,
}

macro_rules! rules {
    ($($rule:ident $id:literal $level:ident $access:literal $title:literal $about:literal)*) => {
        /// In the order a layer's issues come in.
        #[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Debug)]
        pub enum Rule { $($rule),* }
        impl Rule {
            pub const ALL: &[Rule] = &[$(Rule::$rule),*];
            /// What settings and agents call it.
            pub fn id(self) -> &'static str { match self { $(Rule::$rule => $id),* } }
            pub fn title(self) -> &'static str { match self { $(Rule::$rule => $title),* } }
            /// Why it matters, in a sentence.
            pub fn about(self) -> &'static str { match self { $(Rule::$rule => $about),* } }
            /// How serious it is in the usual preset.
            fn level(self) -> Level { match self { $(Rule::$rule => Level::$level),* } }
            /// Whether it keeps people from reading or using a design.
            pub fn is_access(self) -> bool { match self { $(Rule::$rule => $access),* } }
        }
    };
}
rules! {
    Colors "no-hardcoded-colors" Info false "Color without its variable" "A color written by hand stays behind when its variable changes."
    Names "no-default-names" Info false "Default layer name" "A name that says what the layer is for helps people and agents find it."
    Layout "prefer-auto-layout" Info false "Layers placed by hand" "With auto layout the frame follows its content."
    Order "reading-order" Info true "Reading order" "The keyboard and screen readers follow the order of the layers, not their places."
    Spacing "consistent-spacing" Info false "Spacing off the scale" "Spaces taken from one scale make a page look calm."
    Radius "consistent-radius" Info false "Radius off the scale" "Corners taken from one scale look like one family."
    Height "consistent-height" Info false "Height unlike its component" "Buttons and fields of one height line up from one screen to the next."
    TextSize "consistent-font-size" Info false "Text size off the scale" "Your variables give the sizes of text."
    Contrast "color-contrast" Error true "Low contrast" "Text needs a contrast of 4.5 to 1 with what is behind it, large text 3 to 1."
    Target "touch-target-size" Warning true "Small touch target" "Something to press needs room for a finger."
    Near "touch-target-spacing" Warning true "Targets too close" "Two small things to press side by side: a finger takes one for the other."
    TextVariable "text-style-required" Info false "Text without variables" "Text that follows variables changes everywhere at once."
    SmallText "min-text-size" Warning true "Small text" "Under 12 pixels, many people cannot read."
    Hidden "no-hidden-layers" Info false "Hidden layer" "A hidden layer that nothing shows is only weight."
    Deep "no-deeply-nested" Info false "Too many levels" "Layers many levels deep are hard to select and to change."
    Empty "no-empty-frames" Info false "Empty frame" "A frame with nothing in it and no fill shows nothing."
    Pixels "pixel-perfect" Info false "Between two pixels" "Edges that fall between two pixels look blurred."
    Groups "no-groups" Info false "Group" "A frame does what a group does, and can lay out its layers."
    EffectStyle "effect-style-required" Info false "Effect without a style" "A shared style keeps shadows and blurs alike."
    Mixed "no-mixed-styles" Info false "Mixed text styles" "A text with several looks follows no single style."
    Copies "no-detached-instances" Info false "Copy of a component" "A copy does not change with its component."
    Eyebrow "tracked-caps-eyebrow" Info false "Spaced capitals above a heading" "This small label is on every generated page. The heading says enough."
    Heading "heading-tracking" Info false "Tight heading" "Large letters set too tight touch each other."
    Picture "broken-image" Warning false "Image that does not load" "People will see an empty box."
    Described "image-description" Warning true "Image without a description" "People who do not see it are told what it shows."
    Glow "button-glow" Info false "Glowing button" "A colored shadow under a button looks generated."
}
impl Rule {
    pub fn named(id: &str) -> Option<Rule> {
        Rule::ALL.iter().copied().find(|r| r.id() == id)
    }
}

/// Which rules apply, and how hard.
#[derive(Clone, Copy, PartialEq, Eq, Debug, Default)]
pub enum Preset {
    #[default]
    Recommended,
    Strict,
    Accessibility,
}
impl Preset {
    pub const ALL: [Preset; 3] = [Preset::Recommended, Preset::Strict, Preset::Accessibility];
    pub fn name(self) -> &'static str {
        ["Recommended", "Strict", "Accessibility"][self as usize]
    }
    /// What settings and agents call it.
    pub fn id(self) -> &'static str {
        ["recommended", "strict", "accessibility"][self as usize]
    }
    /// The preset of that name; the usual one for any other.
    pub fn named(id: &str) -> Preset {
        Preset::ALL.into_iter().find(|p| p.id() == id).unwrap_or_default()
    }
}

/// The rules chosen: a preset without those in `off`, and only those in `only` when it names some.
#[derive(Clone, PartialEq, Debug, Default)]
pub struct Setup {
    pub preset: Preset,
    pub off: Vec<Rule>,
    pub only: Vec<Rule>,
}
impl Setup {
    /// How serious a rule is with this choice; `None` when it does not apply.
    pub fn level_of(&self, r: Rule) -> Option<Level> {
        if self.off.contains(&r) || !self.only.is_empty() && !self.only.contains(&r) {
            return None;
        }
        match self.preset {
            Preset::Recommended => Some(r.level()),
            Preset::Strict => Some(r.level().min(Level::Warning)),
            Preset::Accessibility => r.is_access().then_some(Level::Error),
        }
    }
}
