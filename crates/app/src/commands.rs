// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Everything the app can be asked for, once: its words, its keys, when it can be done and what it does.
//! The menus, the shortcuts, the Mac's menu bar and the command palette all read this table.
use crate::build::Stepped;
use crate::design::{self, Act, List};
use crate::fill::{self, With};
use crate::marks::Show;
use crate::parts::{self, Deed};
use crate::{Kalka, agent, left, people, proto, rail, settings, t};
use crate::with_ai::{self, Wish};
use kalka_edit::{Axis, Dress as D, List as L, Mend, Order, PasteTo, Reach, Same, Side, Step as P, Tool};
use kalka_prefs::{Outline, Theme};
use crate::draw::service::Kind;
use crate::export::As;
use kalka_export::site::Target;
use kalka_export::Format;
use kalka_gfx::Vision;
use kalka_ui::{Cx, Icon, Item, Key, Mods, theme::COMPONENT};
use kalka_vector::Join as J;
use std::sync::LazyLock;

#[derive(Clone, Copy, PartialEq, Eq, Debug, Hash)]
pub enum Command {
    New,
    Open,
    OpenFolder,
    OpenDesign,
    /// Puts pictures and videos on the canvas.
    Place,
    Save,
    SaveAs,
    OpenStorage,
    SaveToStorage,
    Revert,
    AutoSave,
    CloseTab,
    Reopen,
    Settings,
    Undo,
    Redo,
    Duplicate,
    /// The whole document, in another tab.
    DuplicateFile,
    Delete,
    /// Shows the canvas as someone color-blind sees it.
    See(Vision),
    PickColor,
    Rename,
    /// Find and replace.
    Find,
    /// Real products of a shop, put in the design.
    Products,
    /// Asks what a service should draw.
    Draw(Kind),
    /// The selected picture becomes shapes.
    Vectorize,
    /// The language of the interface, `fr`; empty for the computer's.
    Speak(&'static str),
    SelectAll,
    Zoom100,
    Zoom50,
    Zoom200,
    ZoomFit,
    ZoomPicked,
    ZoomIn,
    ZoomOut,
    FrameBefore,
    FrameAfter,
    SplitRight,
    SplitDown,
    CloseView,
    PageBefore,
    PageAfter,
    Show(Show),
    Theme(Theme),
    Docs,
    /// The page of variables, in the panel at the left.
    Variables,
    Bare,
    /// Comments left by a press on the canvas.
    Comment,
    /// One where the menu was asked for.
    CommentHere,
    CommentOnLayer,
    /// For developers: a note on the layer, the frame around it given to them, or taken back.
    Annotate,
    HandOver,
    /// What the agent does with a ready frame.
    Automations,
    Brief,
    AutoAgents,
    PointForAgent,
    Prepare,
    BackToDraft,
    /// The prototype, played.
    Play,
    PlayApart,
    /// The keys of the layers, under the canvas.
    Timeline,
    /// The canvas over the whole window.
    Wide,
    ResetWidths,
    /// Another window is the app started again: one that fails does not take the others with it.
    NewWindow,
    /// The chat, ready to be written in.
    Ask,
    /// What is said is done on the canvas at once.
    Live,
    /// By a second agent.
    Review,
    /// Asked of the agent in ready words.
    WithAi(with_ai::Wish),
    /// A tablet's and a phone's version of the screens selected.
    SmallScreens,
    /// Examples in the selection, or the person's own data.
    Fill(fill::With),
    /// Shows or hides the chat.
    Agent,
    TabToWindow,
    About,
    Order(Order),
    Hide,
    Lock,
    Collapse,
    Tool(Tool),
    Palette,
    Keys,
    Group,
    FrameSelection,
    Ungroup,
    RemoveFrame,
    ResizeToFit,
    AutoLayout,
    HideOthers,
    Mask,
    Join(kalka_vector::Join),
    Flatten,
    OutlineText,
    OutlineStroke,
    ReversePath,
    SimplifyVector,
    OffsetPath,
    SwapInk,
    BareFill,
    BareStroke,
    FlipAcross,
    FlipDown,
    /// In degrees, clockwise.
    Turn(i16),
    Copy,
    Cut,
    Paste,
    PasteOver,
    PasteReplace,
    /// Where the other button was pressed.
    PasteHere,
    CopyLook,
    PasteLook,
    /// What is drawn from now on looks like the selection.
    KeepLook,
    SelectParent,
    SelectChild,
    Dress(D),
    Link,
    List(L),
    /// Text to the left, in the middle, to the right, to both sides.
    AlignWords(u8),
    StepWords(P, bool),
    SelectInverse,
    SelectMatching,
    SelectSame(Same),
    Align(Axis, Side),
    Distribute(Axis),
    TidyUp,
    /// Of the points that are picked.
    Mend(Mend),
    SnapToPoints,
    SnapToObjects,
    SnapToPixels,
    KeepTool,
    /// How far an arrow key goes.
    Nudge,
    NumberCopies,
    /// The picked layers in a file.
    ExportAs(Format),
    /// The same as a file of Figma.
    ExportFig,
    /// Every frame of the document, a page each.
    ExportFrames,
    /// Frames as a web site.
    ExportSite(Target),
    /// What is selected, or the whole design, goes on a site that is there.
    SendToSite,
    MakeProject,
    /// What the site says of itself in search results and shared links.
    Launch,
    /// The picked layers in the clipboard, as something else.
    CopyAs(As),
    Rasterize,
    /// The picked frame stands for the document, or no longer.
    Thumbnail,
    /// On components.
    Part(Deed),
    InsertIcon,
    /// Opens the shapes and the files of objects in space.
    InsertSolid,
    /// An icon becomes a drawing like any other.
    DetachIcon,
    /// Asks to which page; menus list them instead.
    MoveToPage,
    ToPage(usize),
}
use Command::*;

/// A command as menus show it.
pub struct Line {
    pub command: Command,
    /// In English; `t` gives the person's words.
    pub words: &'static str,
    /// `Mod` is ⌘ on a Mac and Ctrl elsewhere. Several ways are separated by spaces, the first is shown.
    pub keys: &'static str,
}
/// What a menu holds.
pub enum Entry {
    Do(Line),
    Rule,
    Sub(&'static str, &'static [Entry]),
}
use Entry::{Rule, Sub};
const fn line(command: Command, words: &'static str, keys: &'static str) -> Entry {
    Entry::Do(Line { command, words, keys })
}

/// The menus of the app, in the official order.
pub const MENUS: &[(&str, &[Entry])] = &[("File", FILE), ("Edit", EDIT), ("View", VIEW), ("Object", OBJECT), ("Vector", VECTOR), ("Text", TEXT), ("Arrange", ARRANGE), ("Preferences", PREFERENCES), ("Help", HELP)];

const FILE: &[Entry] = &[
    line(New, "New", "Mod+N Mod+T"),
    line(NewWindow, "New window", "Mod+Shift+N"),
    line(Open, "Open…", "Mod+O"),
    line(OpenFolder, "Open a folder…", ""),
    line(OpenStorage, "Open shared storage…", ""),
    line(OpenDesign, "Import Claude Design project…", ""),
    line(Place, "Place image/video…", ""),
    Rule,
    line(Save, "Save", "Mod+S"),
    line(SaveAs, "Save as…", "Mod+Shift+S"),
    line(SaveToStorage, "Save to shared storage…", ""),
    line(DuplicateFile, "Duplicate file", ""),
    line(Part(Deed::MakeSystem), "Make design system", ""),
    line(Part(Deed::NameVersion), "Save to version history…", "Mod+Alt+S"),
    line(Revert, "Revert to saved", ""),
    Rule,
    Sub("Export selection…", &[line(ExportAs(Format::Png), "PNG", "Mod+Shift+E"), line(ExportAs(Format::Svg), "SVG", ""), line(ExportAs(Format::Pptx), "PPTX", ""), line(ExportFig, ".fig", "")]),
    line(ExportFrames, "Export frames to PDF…", ""),
    Sub("Export as a website…", &[line(ExportSite(Target::Astro), "Astro", ""), line(ExportSite(Target::React), "React", ""), line(ExportSite(Target::Shopify), "Shopify", ""), line(ExportSite(Target::WordPress), "WordPress", "")]),
    line(SendToSite, "Send to a website…", ""),
    line(MakeProject, "Turn into a project…", ""),
    line(Launch, "Launch details", ""),
    Rule,
    line(AutoSave, "Save to the local file automatically", ""),
    line(CloseTab, "Close tab", "Mod+W"),
    line(TabToWindow, "Move tab to new window", ""),
    line(Reopen, "Reopen closed tab", "Mod+Shift+T"),
];
const EDIT: &[Entry] = &[
    line(Undo, "Undo", "Mod+Z"),
    line(Redo, "Redo", "Mod+Shift+Z Mod+Y"),
    Rule,
    line(Copy, "Copy", "Mod+C"),
    line(Cut, "Cut", "Mod+X"),
    line(Paste, "Paste", "Mod+V"),
    line(PasteOver, "Paste over selection", "Mod+Shift+V"),
    line(PasteReplace, "Paste to replace", "Mod+Shift+R"),
    line(CopyLook, "Copy properties", "Mod+Alt+C"),
    line(PasteLook, "Paste properties", "Mod+Alt+V"),
    line(KeepLook, "Set default properties", ""),
    line(PickColor, "Pick color", "I"),
    line(CopyAs(As::Png), "Copy as PNG", "Mod+Shift+C"),
    line(Duplicate, "Duplicate", "Mod+D"),
    line(Delete, "Delete", "Backspace Delete"),
    line(Rename, "Rename selection…", "Mod+R"),
    line(Find, "Find and replace…", "Mod+F"),
    Rule,
    line(SelectAll, "Select all", "Mod+A"),
    line(SelectParent, "Select parent", "Shift+Enter \\"),
    line(SelectChild, "Select child", "Enter"),
    line(SelectInverse, "Select inverse", "Mod+Shift+A"),
    line(SelectMatching, "Select matching layers", "Mod+Alt+A"),
    Sub(
        "Select all with same",
        &[
            line(SelectSame(Same::Fill), "Select all with same fill", ""),
            line(SelectSame(Same::Stroke), "Select all with same stroke", ""),
            line(SelectSame(Same::Effect), "Select all with same effect", ""),
            line(SelectSame(Same::Words), "Select all with same text properties", ""),
            line(SelectSame(Same::Font), "Select all with same font", ""),
            line(SelectSame(Same::Instance), "Select all with same instance", ""),
            line(SelectSame(Same::Everything), "Select all with same properties", ""),
        ],
    ),
];
const VIEW: &[Entry] = &[
    Sub(
        "Zoom",
        &[
            line(ZoomIn, "Zoom in", "Mod+= Mod++ Shift+= Mod+Shift+="),
            line(ZoomOut, "Zoom out", "Mod+- -"),
            Rule,
            line(ZoomFit, "Zoom to fit", "Shift+1 Mod+1"),
            line(ZoomPicked, "Zoom to selection", "Shift+2 Mod+2"),
            line(FrameBefore, "Zoom to previous frame", "Shift+N"),
            line(FrameAfter, "Zoom to next frame", "N"),
            Rule,
            line(Zoom50, "Zoom to 50%", ""),
            line(Zoom100, "Zoom to 100%", "Shift+0 Mod+0"),
            line(Zoom200, "Zoom to 200%", ""),
        ],
    ),
    Sub("Split view", &[line(SplitRight, "Split right", ""), line(SplitDown, "Split down", ""), line(CloseView, "Close view", "")]),
    line(PageBefore, "Previous page", "PageUp"),
    line(PageAfter, "Next page", "PageDown"),
    Rule,
    line(Variables, "Variables", ""),
    Rule,
    line(Show(Show::Rulers), "Rulers", "Shift+R"),
    line(Show(Show::PixelGrid), "Pixel grid", "Shift+'"),
    line(Show(Show::LayoutGrids), "Layout grids", "Mod+Shift+4"),
    line(Show(Show::Issues), "Design issues", ""),
    line(Show(Show::Arrows), "Arrows between screens", "Alt+X"),
    line(Show(Show::Agents), "Agents on the canvas", ""),
    Sub(
        "Outlines",
        &[
            line(Show(Show::Outlines(Outline::All)), "Show outlines", ""),
            line(Show(Show::Outlines(Outline::Selection)), "Show outlines for selection", ""),
            Rule,
            line(Show(Show::HiddenLayers), "Include hidden layers", ""),
            line(Show(Show::ObjectBounds), "Include object bounds", ""),
            Rule,
            line(Show(Show::MaskOutlines), "Mask outlines", ""),
            line(Show(Show::FrameOutlines), "Frame outlines", ""),
        ],
    ),
    Sub(
        "Pixel preview",
        &[line(Show(Show::Pixels(kalka_prefs::Preview::Off)), "Off", ""), line(Show(Show::Pixels(kalka_prefs::Preview::One)), "1x", ""), line(Show(Show::Pixels(kalka_prefs::Preview::Two)), "2x", "")],
    ),
    Sub(
        "Color blindness",
        &[
            line(See(Vision::Whole), "Off", ""),
            line(See(Vision::NoGreen), "Without green (deuteranopia)", ""),
            line(See(Vision::NoRed), "Without red (protanopia)", ""),
            line(See(Vision::NoBlue), "Without blue (tritanopia)", ""),
            line(See(Vision::NoColor), "Without color (achromatopsia)", ""),
        ],
    ),
    line(Show(Show::Others), "Multiplayer cursors", "Mod+Alt+\\"),
    Rule,
    line(Bare, "Toggle UI", "Mod+\\"),
    line(Wide, "Full-screen canvas", "Mod+Shift+\\"),
    line(ResetWidths, "Reset panel widths", ""),
    line(Play, "Preview", "Mod+Alt+Enter"),
    line(PlayApart, "Preview in New Window", ""),
    line(Timeline, "Animate on a timeline", ""),
];
const PREFERENCES: &[Entry] = &[
    Sub("Theme", &[line(Theme(Theme::Light), "Light", ""), line(Theme(Theme::Dark), "Dark", ""), line(Theme(Theme::Auto), "Auto", "")]),
    Sub(
        "Language",
        &[
            line(Speak(""), "Same as the computer", ""),
            Rule,
            line(Speak("en"), "English", ""),
            line(Speak("de"), "Deutsch", ""),
            line(Speak("es"), "Español", ""),
            line(Speak("fr"), "Français", ""),
            line(Speak("it"), "Italiano", ""),
            line(Speak("ja"), "日本語", ""),
            line(Speak("pl"), "Polski", ""),
            line(Speak("ru"), "Русский", ""),
            line(Speak("zh"), "中文", ""),
        ],
    ),
    Rule,
    line(SnapToPoints, "Snap to geometry", ""),
    line(SnapToObjects, "Snap to objects", ""),
    line(SnapToPixels, "Snap to pixel grid", "Mod+Shift+'"),
    Rule,
    line(KeepTool, "Keep tool selected after use", ""),
    line(NumberCopies, "Rename duplicated layers", ""),
    line(Nudge, "Nudge amount…", ""),
    Rule,
    line(Settings, "Settings…", "Mod+,"),
];
const HELP: &[Entry] = &[
    line(Keys, "Keyboard Shortcuts", "Mod+Shift+? Mod+/"),
    line(Docs, "Documentation", ""),
    line(About, "About Kalka", ""),
];
const OBJECT: &[Entry] = &[
    line(Group, "Group selection", "Mod+G"),
    line(FrameSelection, "Frame selection", "Mod+Alt+G"),
    line(Ungroup, "Ungroup", "Mod+Shift+G"),
    line(RemoveFrame, "Remove frame", ""),
    line(ResizeToFit, "Resize to fit", "Mod+Alt+Shift+R"),
    Rule,
    line(InsertIcon, "Insert Icon…", ""),
    line(InsertSolid, "3D object…", ""),
    line(Draw(Kind::Image), "Generate Image…", ""),
    line(Draw(Kind::Svg), "Generate SVG…", ""),
    line(Vectorize, "Vectorize image", ""),
    // Here comes `Products`, "Products from your shop…", when `Kalka::sites` goes away.
    Rule,
    line(Mask, "Use as mask", "Mod+Alt+M"),
    line(Hide, "Show/Hide", "Mod+Shift+H"),
    line(Lock, "Lock/Unlock", "Mod+Shift+L"),
    line(HideOthers, "Hide other layers", ""),
    line(Collapse, "Collapse layers", "Alt+L"),
    Rule,
    line(FlipAcross, "Flip horizontal", "Shift+H"),
    line(FlipDown, "Flip vertical", "Shift+V"),
    line(Turn(180), "Rotate 180°", ""),
    line(Turn(-90), "Rotate 90° left", ""),
    line(Turn(90), "Rotate 90° right", ""),
    Rule,
    line(SwapInk, "Swap fill and stroke", "Shift+X"),
    line(BareFill, "Remove fill", "Alt+/"),
    line(BareStroke, "Remove stroke", "Shift+/"),
    Rule,
    line(Join(J::Union), "Union selection", "Alt+Shift+U"),
    line(Join(J::Subtract), "Subtract selection", "Alt+Shift+S"),
    line(Join(J::Intersect), "Intersect selection", "Alt+Shift+I"),
    line(Join(J::Exclude), "Exclude selection", "Alt+Shift+E"),
    line(Flatten, "Flatten", "Mod+E Alt+Shift+F"),
    line(OutlineText, "Outline text", ""),
    line(OutlineStroke, "Outline stroke", "Mod+Alt+O"),
    line(Rasterize, "Rasterize selection", ""),
    line(Thumbnail, "Set as thumbnail", ""),
    Rule,
    line(Part(Deed::Create), "Create component", "Mod+Alt+K"),
    line(Part(Deed::CreateMany), "Create multiple components", ""),
    line(Part(Deed::CreateSet), "Create component set", "Mod+Shift+K"),
    line(Part(Deed::AddVariant), "Add variant", ""),
    line(Part(Deed::Instance), "Create instance", ""),
    line(Part(Deed::Slot), "Create slot", ""),
    line(Part(Deed::GoToMain), "Go to main component", ""),
    line(Part(Deed::ResetAll), "Reset all changes", ""),
    line(Part(Deed::Push), "Push changes to main component", ""),
    line(Part(Deed::Restore), "Restore main component", ""),
    line(Part(Deed::Detach), "Detach instance", "Mod+Alt+B"),
    line(Part(Deed::EditCode), "Edit its code", ""),
    line(Part(Deed::ToCode), "Turn into code", ""),
    line(Part(Deed::DropCode), "Turn back into layers", ""),
    line(Part(Deed::Libraries), "Libraries", ""),
    line(DetachIcon, "Detach icon", ""),
    Rule,
    line(MoveToPage, "Move to page", ""),
    line(Order(Order::Forward), "Bring forward", "Mod+]"),
    line(Order(Order::Front), "Bring to front", "] Mod+Alt+]"),
    line(Order(Order::Backward), "Send backward", "Mod+["),
    line(Order(Order::Back), "Send to back", "[ Mod+Alt+["),
];
const VECTOR: &[Entry] = &[
    // They serve while points are edited; elsewhere ⌘J is the key of the chat.
    line(Mend(Mend::Join), "Join selection", "Mod+J"),
    line(Mend(Mend::SmoothJoin), "Smooth join selection", "Mod+Shift+J"),
    line(Mend(Mend::Heal), "Delete and heal selection", "Shift+Backspace Shift+Delete"),
    Rule,
    line(SimplifyVector, "Simplify vector…", ""),
    line(ReversePath, "Reverse path direction", ""),
    line(OffsetPath, "Offset path…", ""),
];
const TEXT: &[Entry] = &[
    line(Dress(D::Bold), "Bold", "Mod+B"),
    line(Dress(D::Italic), "Italic", "Mod+I"),
    line(Dress(D::Underline), "Underline", "Mod+U"),
    line(Dress(D::Strike), "Strikethrough", "Mod+Shift+X"),
    line(Link, "Create link", "Mod+K"),
    Rule,
    line(List(L::Bullets), "Bulleted list", "Mod+Shift+8"),
    line(List(L::Numbers), "Numbered list", "Mod+Shift+7"),
    Rule,
    Sub(
        "Alignment",
        &[line(AlignWords(0), "Text align left", "Mod+Alt+L"), line(AlignWords(1), "Text align center", "Mod+Alt+T"), line(AlignWords(2), "Text align right", "Mod+Alt+R"), line(AlignWords(3), "Text align justified", "Mod+Alt+J")],
    ),
    Sub(
        "Adjust",
        &[
            line(StepWords(P::Size, true), "Increase font size", "Mod+Shift+."),
            line(StepWords(P::Size, false), "Decrease font size", "Mod+Shift+,"),
            line(StepWords(P::Weight, true), "Increase font weight", "Mod+Alt+."),
            line(StepWords(P::Weight, false), "Decrease font weight", "Mod+Alt+,"),
            line(StepWords(P::LineHeight, true), "Increase line height", "Alt+Shift+."),
            line(StepWords(P::LineHeight, false), "Decrease line height", "Alt+Shift+,"),
            line(StepWords(P::Spacing, true), "Increase letter spacing", "Alt+."),
            line(StepWords(P::Spacing, false), "Decrease letter spacing", "Alt+,"),
        ],
    ),
];
const ARRANGE: &[Entry] = &[
    line(AutoLayout, "Add auto layout", "Shift+A"),
    Rule,
    line(Align(Axis::X, Side::Start), "Align left", "Alt+A"),
    line(Align(Axis::X, Side::Middle), "Align center", "Alt+H"),
    line(Align(Axis::X, Side::End), "Align right", "Alt+D"),
    Rule,
    line(Align(Axis::Y, Side::Start), "Align top", "Alt+W"),
    line(Align(Axis::Y, Side::Middle), "Align middle", "Alt+V"),
    line(Align(Axis::Y, Side::End), "Align bottom", "Alt+S"),
    Rule,
    line(Distribute(Axis::X), "Distribute horizontal spacing", "Alt+Shift+H"),
    line(Distribute(Axis::Y), "Distribute vertical spacing", "Alt+Shift+V"),
    line(TidyUp, "Tidy up", TIDY),
];
/// It is the key that centers a text too, where Ctrl is `Mod`.
const TIDY: &str = if cfg!(target_os = "macos") { "Ctrl+Alt+T" } else { "Mod+Alt+T" };

/// The tools, by the button of the tool bar they stand behind. They have keys, and no line in the menus.
pub const TOOLS: &[&[(Icon, Line)]] = &[
    &[(Icon::Pointer, tool(Tool::Move, "Move", "V")), (Icon::Hand, tool(Tool::Hand, "Hand", "H")), (Icon::Resize, tool(Tool::Scale, "Scale", "K"))],
    &[(Icon::Frame, tool(Tool::Frame, "Frame", "F A")), (Icon::LayoutGrid, tool(Tool::Section, "Section", "S"))],
    &[
        (Icon::Square, tool(Tool::Rectangle, "Rectangle", "R")),
        (Icon::Minus, tool(Tool::Line, "Line", "L")),
        (Icon::ArrowUpRight, tool(Tool::Arrow, "Arrow", "Shift+L")),
        (Icon::Circle, tool(Tool::Ellipse, "Ellipse", "O")),
        (Icon::Triangle, tool(Tool::Polygon, "Polygon", "")),
        (Icon::Star, tool(Tool::Star, "Star", "")),
        (Icon::Shapes, tool(Tool::Builder, "Shape builder", "Shift+M")),
    ],
    &[(Icon::Pen, tool(Tool::Pen, "Pen", "P")), (Icon::Pencil, tool(Tool::Pencil, "Pencil", "Shift+P")), (Icon::PaintBrush, tool(Tool::Width, "Variable width", "Shift+W"))],
    &[(Icon::Letter, tool(Tool::Text, "Text", "T"))],
    &[(Icon::Flowchart, tool(Tool::Link, "Link screens", "X"))],
];
const fn tool(t: Tool, words: &'static str, keys: &'static str) -> Line {
    Line { command: Tool(t), words, keys }
}
/// What other menus than the app's have.
pub const OTHERS: &[Entry] = &[
    line(Palette, "Commands", "Mod+K"),
    line(PasteHere, "Paste here", ""),
    line(Ask, "Ask Pebble about this", "/"),
    line(Live, "Talk to Pebble", "Shift+J"),
    line(Review, "Review the design with a second agent", ""),
    line(Agent, "Show or hide AI", "Mod+J"),
    line(Comment, "Comment", "C"),
    line(CommentHere, "Comment here", ""),
    line(CommentOnLayer, "Leave comment on layer", ""),
    line(Annotate, "Add annotation", "Shift+T"),
    line(HandOver, "Mark ready for dev", ""),
    line(Automations, "Automations…", ""),
    line(Brief, "Record a brief", ""),
    line(AutoAgents, "Automatic agents…", ""),
    line(PointForAgent, "Point on the canvas", ""),
    line(Prepare, "Prepare for developers", ""),
    line(BackToDraft, "Move to draft", ""),
    line(WithAi(Wish::Versions), "Make 3 versions of this", ""),
    line(WithAi(Wish::States), "Make its states: empty, loading, error, long text", ""),
    line(SmallScreens, "Make its tablet and phone versions", ""),
    line(Fill(With::Realistic), "Fill with realistic examples", ""),
    line(Fill(With::Hard), "Fill with hard cases", ""),
    line(Fill(With::Empty), "Fill as an empty list", ""),
    line(Fill(With::Yours), "Fill with your own data…", ""),
];

/// Every command, in the order of the menus.
pub fn lines() -> &'static [&'static Line] {
    static ALL: LazyLock<Vec<&'static Line>> = LazyLock::new(|| {
        fn under(entries: &'static [Entry], out: &mut Vec<&'static Line>) {
            for e in entries {
                match e {
                    Entry::Do(l) => out.push(l),
                    Rule => {}
                    Sub(_, v) => under(v, out),
                }
            }
        }
        let mut v = vec![];
        for (_, m) in MENUS {
            under(m, &mut v)
        }
        v.extend(TOOLS.iter().flat_map(|g| g.iter().map(|t| &t.1)));
        under(OTHERS, &mut v);
        v
    });
    &ALL
}
pub fn line_of(c: Command) -> Option<&'static Line> {
    lines().iter().find(|l| l.command == c).copied()
}

/// The keys of a command as the person reads them: `⌘⇧Z` on a Mac, `Ctrl+Shift+Z` elsewhere.
pub fn keys_of(c: Command) -> String {
    let first = line_of(c).and_then(|l| l.keys.split(' ').next()).unwrap_or("");
    caps(first).join(if kalka_here::is_mac() { "" } else { "+" })
}
/// Each key of `Mod+Shift+Z`, as keyboards of this system write it.
pub fn caps(keys: &str) -> Vec<&str> {
    let mac = kalka_here::is_mac();
    parts(keys)
        .map(|k| match (k, mac) {
            ("Mod", true) => "⌘",
            ("Mod", false) => "Ctrl",
            ("Ctrl", true) => "⌃",
            ("Shift", true) => "⇧",
            ("Alt", true) => "⌥",
            ("Backspace", _) => "⌫",
            ("Enter", _) => "↩",
            (k, _) => k,
        })
        .collect()
}
/// `Mod+=` is `Mod` and `=`; `Mod++` is `Mod` and `+`.
pub(crate) fn parts(keys: &str) -> impl Iterator<Item = &str> {
    let cut = keys.trim_end_matches('+');
    let plus = (cut.len() < keys.len()).then_some("+");
    cut.split('+').filter(|k| !k.is_empty()).chain(plus)
}
fn read_keys(keys: &str) -> Option<(Key, Mods)> {
    let mut m = Mods::NONE;
    let mut key = None;
    for k in parts(keys) {
        match k {
            "Mod" => m.cmd = true,
            "Ctrl" => m.ctrl = true,
            "Shift" => m.shift = true,
            "Alt" => m.alt = true,
            "Backspace" => key = Some(Key::Backspace),
            "Delete" => key = Some(Key::Delete),
            "Enter" => key = Some(Key::Enter),
            "PageUp" => key = Some(Key::PageUp),
            "PageDown" => key = Some(Key::PageDown),
            _ => key = k.to_lowercase().chars().next().map(Key::Char),
        }
    }
    Some((key?, m))
}
/// Shift makes another sign of a key, which one depends on the keyboard: these are the signs of the
/// American one, that most others follow for some.
const SHIFTED: &[(char, char)] = &[
    (')', '0'),
    ('!', '1'),
    ('@', '2'),
    ('$', '4'),
    ('&', '7'),
    ('*', '8'),
    ('+', '='),
    ('?', '/'),
    ('<', ','),
    ('>', '.'),
    ('"', '\''),
    ('|', '\\'),
];
/// The key a sign of Shift is on.
pub(crate) fn unshifted(c: char) -> char {
    SHIFTED.iter().find(|s| s.0 == c).map_or(c, |s| s.1)
}
/// The command these keys ask for now. The same keys can serve several, one at a time: with a text
/// selected, they are those of texts.
pub fn asked(k: &Kalka, key: Key, mods: Mods) -> Option<Command> {
    let with = |key: Key| lines().iter().filter(move |l| l.keys.split(' ').filter_map(read_keys).any(|k| k == (key, mods))).map(|l| l.command).find(|c| can(k, *c));
    with(key).or_else(|| match key {
        Key::Char(c) if mods.shift => with(Key::Char(unshifted(c))),
        _ => None,
    })
}

/// It is of the document or of the app, not of the layers: it can be asked where one does not see them.
fn is_of_all(c: Command) -> bool {
    let of_file = matches!(c, Undo | Redo | Revert | DuplicateFile | ExportFrames | ExportSite(_) | Launch | SendToSite | MakeProject | OpenDesign | PageBefore | PageAfter);
    of_file || crate::folder::stands(c) || matches!(c, Variables | Agent | Automations | AutoAgents | Prepare | Nudge | SnapToPoints | SnapToObjects | SnapToPixels | KeepTool | NumberCopies | Part(Deed::MakeSystem | Deed::NameVersion | Deed::Libraries))
}
/// It makes sense now. A menu shows the others greyed.
pub fn can(k: &Kalka, c: Command) -> bool {
    // Behind the settings, the document is not touched.
    if k.settings.is_open() {
        return matches!(c, New | Open | OpenStorage | Settings | Theme(_) | Speak(_) | Docs) || c == Reopen && !k.shut.is_empty();
    }
    // Nor is the one behind the first questions.
    if k.is_home() || k.welcome.is_open() {
        return matches!(c, New | Open | OpenFolder | OpenStorage | Settings | Theme(_) | Speak(_) | Docs | NewWindow | About) || c == Reopen && !k.shut.is_empty();
    }
    // Nor behind the page of the variables, but for what is of the whole document.
    if (k.sees_variables() || k.sees_contents()) && !is_of_all(c) {
        return false;
    }
    // The contents of a site are only looked at: what would be undone is on a page one does not see.
    if k.sees_contents() && matches!(c, Undo | Redo) {
        return false;
    }
    // Before a site is open, there is nothing to change. And one goes nowhere but to its site.
    if k.at_door() && !matches!(c, New | Open | OpenFolder | OpenStorage | Reopen | CloseTab | Settings | Theme(_) | Speak(_) | Docs | NewWindow | About) || k.site().is_some() && matches!(c, SaveAs | AutoSave | Revert) {
        return false;
    }
    if k.is_reading() && !crate::folder::stands(c) {
        return false;
    }
    if is_left_out(k.has_ai(), c) || is_switched_off(k, c) {
        return false;
    }
    // A page of a site has no tool bar: a tool armed there would draw unseen.
    if k.site().is_some() && matches!(c, Tool(t) if !matches!(t, kalka_edit::Tool::Move | kalka_edit::Tool::Hand)) {
        return false;
    }
    if k.site().is_some() && matches!(c, Play | PlayApart) {
        return c == Play && crate::build::can_visit(k);
    }
    let e = &k.now().edit;
    match c {
        Ask | Live | Agent | Review | Automations | AutoAgents | PointForAgent | Brief => true,
        WithAi(w) => with_ai::can(k, w),
        SmallScreens => agent::after::can(k),
        Fill(_) => fill::can(k),
        Undo => crate::design::retouch::has_strokes(k) || e.doc.can_undo() || e.trace().is_some(),
        SelectChild => !e.picked().is_empty() || e.trace().is_some(),
        Mend(how) => e.can_mend(how),
        Redo => e.doc.can_redo(),
        Delete => !e.picked().is_empty() || e.picked_guide().is_some() || crate::screens::picked(k).is_some(),
        CommentOnLayer => e.one().is_some(),
        Annotate => !e.picked().is_empty(),
        HandOver => k.given_developers().is_some_and(|h| !h.1),
        BackToDraft => k.given_developers().is_some_and(|h| h.1),
        Duplicate | Rename | ZoomPicked | Order(_) | Hide | Lock => !e.picked().is_empty(),
        AutoSave => k.now().path.is_some(),
        TabToWindow => k.can_move_out(k.tab),
        Revert => k.now().path.is_some() && !e.doc.is_saved(),
        Copy | Cut | CopyLook | SelectParent | SelectInverse | SelectMatching | SelectSame(_) => !e.picked().is_empty(),
        PasteOver | PasteReplace | ExportAs(_) | ExportFig | CopyAs(_) => !e.picked().is_empty(),
        SendToSite => crate::build::send::can(k),
        MakeProject => crate::build::make::can(k),
        ExportFrames | ExportSite(_) | Launch => crate::export::frames(&e.doc).next().is_some(),
        PasteLook => k.look.is_some() && !e.picked().is_empty(),
        Align(..) if e.points().is_some() => e.points().is_some_and(|p| p.picked.len() > 1),
        Align(..) => e.picked().iter().any(|p| kalka_edit::floats(&e.doc, *p) && (e.picked().len() > 1 || !e.doc.is_artboard(*p))),
        Distribute(_) => e.can_spread(),
        TidyUp => e.picked().len() > 1,
        FlipAcross | FlipDown | Turn(_) | AutoLayout | FrameSelection | HideOthers | SwapInk | BareFill | BareStroke => !e.picked().is_empty(),
        Mask => e.can_mask(),
        Join(_) => kalka_edit::can_join(e),
        Flatten => e.can_flatten(),
        Rasterize => e.can_rasterize(),
        Thumbnail => !e.picked().is_empty(),
        OutlineText => e.can_outline_text(),
        OutlineStroke => e.can_outline_stroke(),
        ReversePath | SimplifyVector => e.can_rewrite(),
        OffsetPath => e.can_offset(),
        Group => !e.picked().is_empty() && !e.picked().iter().any(|p| e.doc.is_artboard(*p)),
        Ungroup => e.picked().iter().any(|p| e.can_ungroup(*p) && e.is_group(*p)),
        RemoveFrame => e.picked().iter().any(|p| e.can_ungroup(*p) && !e.is_group(*p)),
        ResizeToFit => e.picked().iter().any(|p| kalka_edit::is_frame(&e.doc, *p) && e.doc.layers(*p).next().is_some()),
        SplitRight | SplitDown => k.now().panes.count() < crate::panes::MOST,
        Vectorize => crate::draw::can_trace(k),
        CloseView => k.now().panes.count() > 1,
        PageBefore => left::beside(e, false).is_some(),
        PageAfter => left::beside(e, true).is_some(),
        FrameBefore | FrameAfter => e.doc.layers(e.body()).next().is_some(),
        Reopen => !k.shut.is_empty(),
        Part(d) => parts::can(k, d),
        Dress(_) | List(_) | AlignWords(_) | StepWords(..) => e.can_dress(),
        Link => e.can_link(),
        KeepLook => e.can_keep_look(),
        DetachIcon => e.picked().iter().any(|p| !kalka_style::icon::icon_of(&e.doc, *p).is_empty()),
        MoveToPage => !e.picked().is_empty() && left::seen(&e.doc).len() > 1,
        DuplicateFile => k.site().is_none(),
        _ => true,
    }
}
/// A tick before it.
fn is_on(k: &Kalka, c: Command) -> bool {
    match c {
        Show(s) => s.is_on(k),
        AutoSave | Dress(_) | Tool(_) if k.is_home() => false,
        Theme(t) => k.own.prefs.theme == t,
        AutoSave => k.now().care.auto,
        Speak(l) => k.own.prefs.language == l,
        SnapToPoints => k.own.prefs.snap_points,
        SnapToObjects => k.own.prefs.snap_objects,
        SnapToPixels => k.own.prefs.snap_pixels,
        KeepTool => k.own.prefs.keep_tool,
        NumberCopies => k.own.prefs.number_copies,
        Dress(d) => k.now().edit.is_dressed(d),
        List(l) => k.now().edit.is_list(l),
        Tool(t) => k.now().edit.tool == t,
        Wide => k.is_wide(),
        Timeline => k.timeline().is_some(),
        See(v) => k.vision == v,
        _ => false,
    }
}

/// What a command does to the words being typed; `true` when that is all. The others end the typing,
/// unless they leave the layers alone.
fn run_on_words(k: &mut Kalka, c: Command, cx: &mut Cx) -> bool {
    let t = k.now_mut();
    if t.edit.typing().is_none() {
        return false;
    }
    match c {
        Copy | Cut => {
            let words = t.edit.chosen_words();
            if !words.is_empty() {
                cx.copy(&words);
                if c == Cut {
                    t.with_sight(|e, s| e.erase(true, Reach::One, s));
                }
            }
        }
        Paste | PasteHere | PasteOver | PasteReplace => t.edit.type_words(&cx.paste().unwrap_or_default()),
        SelectAll => t.edit.choose_all_words(),
        Dress(_) | Link | List(_) | AlignWords(_) | StepWords(..) | Undo | Redo | Save | SaveAs | OpenStorage | SaveToStorage | AutoSave | Show(_) | Theme(_) | Zoom50 | Zoom100 | Zoom200 | ZoomIn | ZoomOut | ZoomFit | ZoomPicked | Palette | Keys | Docs | Bare => return false,
        _ => {
            t.edit.end_typing();
            return false;
        }
    }
    true
}

pub fn run(k: &mut Kalka, c: Command, cx: &mut Cx) {
    if crate::fly::is_view(c) && k.here().next().is_some() {
        let calm = k.moves_nothing();
        // Out of the way for a moment: the command has the whole app at hand.
        let from = k.now_mut().take_off();
        run_now(k, c, cx);
        return k.now_mut().fly_from(from, cx, calm, crate::fly::TAKES);
    }
    run_now(k, c, cx)
}
fn run_now(k: &mut Kalka, c: Command, cx: &mut Cx) {
    if k.here().next().is_some() && run_on_words(k, c, cx) {
        return;
    }
    if matches!(c, Join(_) | Flatten | OutlineText | OffsetPath) && can(k, c) && !k.now_mut().knows_letters() {
        let t = k.now_mut();
        t.then = Some((c, t.edit.picked().to_vec()));
        return;
    }
    match c {
        // On the side one is on.
        New if k.site().is_some() && !k.is_home() => crate::build::update(k, crate::build::Msg::New),
        New => k.add(crate::Tab::new(kalka_files::blank(), None)),
        Open => k.ask_open(false),
        OpenFolder => k.ask_open(true),
        OpenDesign => k.ask_design(),
        Place => k.ask_placed(),
        Save if k.has_note_to_save() => k.save_note(),
        Save if k.site().is_some() => crate::build::update(k, crate::build::Msg::Review(true)),
        Save => k.save(false),
        SaveAs => k.save(true),
        OpenStorage => crate::home::update(k, crate::home::Msg::Show(crate::home::Place::Storage), cx),
        SaveToStorage => k.save_to_storage(),
        Revert => crate::files::ask_revert(k),
        AutoSave => k.now_mut().care.auto ^= true,
        CloseTab => k.close_tab(k.tab, cx),
        Rasterize => k.rasterize(),
        Thumbnail => k.turn_thumbnail(),
        SimplifyVector | OffsetPath => crate::reshape::open(k, c == OffsetPath),
        Rename if k.now().edit.one().is_none() => {
            k.turn_aside();
            k.rename.open()
        }
        Rename => {
            k.turn_aside();
            let t = k.now_mut();
            t.left.rename(t.edit.one())
        }
        Show(s) => s.flip(k),
        Find => {
            k.end_task();
            (k.panel, k.bare) = (Some(crate::rail::Panel::Layers), false);
            k.find.open()
        }
        Theme(t) => k.own.prefs.set(|p| p.theme = t),
        Speak(l) => k.own.prefs.set(|p| p.language = l.into()),
        SnapToPoints => k.own.prefs.set(|p| p.snap_points = !p.snap_points),
        SnapToObjects => k.own.prefs.set(|p| p.snap_objects = !p.snap_objects),
        SnapToPixels => k.own.prefs.set(|p| p.snap_pixels = !p.snap_pixels),
        KeepTool => k.own.prefs.set(|p| p.keep_tool = !p.keep_tool),
        NumberCopies => k.own.prefs.set(|p| p.number_copies = !p.number_copies),
        Copy | Cut => {
            if let Some(c) = k.now_mut().with_sight(|e, s| if c == Cut { e.cut(s) } else { e.copy(s) }).flatten() {
                cx.copy(&c.text);
                k.clips = (c, Some(k.now().files.clone()))
            }
        }
        Paste | PasteHere | PasteOver | PasteReplace => {
            let at = k.stage.asked;
            let spot = (c == PasteHere).then_some(at);
            // Files copied in the computer's own windows come with their names as words.
            if matches!(c, Paste | PasteHere) && k.paste_files(cx.pasted_files(), spot) {
                return;
            }
            let to = match c {
                PasteHere => PasteTo::Point(at.0, at.1),
                PasteOver => PasteTo::Over,
                PasteReplace => PasteTo::Replace,
                _ => PasteTo::Usual,
            };
            if k.paste_figma(cx.pasted_html(), to) {
                return;
            }
            let text = cx.paste().unwrap_or_default();
            if matches!(c, Paste | PasteHere) && text.trim().is_empty() && let Some(p) = cx.pasted_picture() {
                return k.paste_pixels(p, spot);
            }
            k.paste_clips(text, to)
        }
        ExportAs(f) => k.export_as(f),
        ExportFig => k.export_fig(),
        ExportFrames => k.export_frames(),
        ExportSite(to) => k.export_site(to),
        SendToSite => crate::build::update(k, crate::build::Msg::Sends(crate::build::send::Msg::Start)),
        MakeProject => crate::build::update(k, crate::build::Msg::Makes(crate::build::make::Msg::Start)),
        Launch => crate::export::launch::update(k, crate::export::launch::Msg::Open(true)),
        CopyAs(a) => k.copy_as(a, cx),
        CopyLook => k.look = k.now().edit.copy_look(),
        PasteLook => {
            if let Some(l) = k.look.take() {
                k.now_mut().edit.paste_look(&l);
                k.look = Some(l)
            }
        }
        SwapInk => design::update(k, design::Msg::Do(Act::Swap), cx),
        BareFill => design::update(k, design::Msg::Do(Act::Bare(List::Fills)), cx),
        BareStroke => design::update(k, design::Msg::Do(Act::Bare(List::Strokes)), cx),
        Reopen => k.reopen(),
        Palette => {
            k.palette = Default::default();
            k.pop = Some(crate::Pop::Palette)
        }
        Keys => {
            k.keys = Default::default();
            k.pop = Some(crate::Pop::Keys)
        }
        Docs => {
            kalka_sys::open_page(DOCS);
        }
        Variables => k.panel = Some(crate::Panel::Variables),
        Collapse => k.now_mut().left.collapse(),
        SplitRight | SplitDown => crate::panes::split(k, c == SplitDown),
        CloseView => crate::panes::close(k),
        PageBefore | PageAfter => {
            let t = k.now_mut();
            if let Some(i) = left::beside(&t.edit, c == PageAfter) {
                t.show_page(i)
            }
        }
        Settings => settings::open(k),
        Nudge => settings::open_at_hand(k),
        DuplicateFile => k.duplicate_file(),
        KeepLook => {
            k.now_mut().edit.keep_look();
            k.say_so(crate::bell::Tone::Done, t("What you draw next in this file will look like this.").into())
        }
        DetachIcon => crate::design::icons::update(k, crate::design::icons::Msg::Detach),
        MoveToPage => k.pop = Some(crate::Pop::Pages),
        PickColor => crate::design::dropper::start(k, None),
        InsertSolid => crate::design::space::open(k, false),
        InsertIcon => crate::design::icons::update(k, crate::design::icons::Msg::Open(false)),
        Bare => k.bare = !k.bare,
        Comment => people::update(k, people::Msg::Place, cx),
        CommentHere => k.comment_here(),
        CommentOnLayer => k.comment_on_layer(),
        Annotate => k.annotate(),
        Prepare => k.prepare(),
        Automations => k.open_automations(),
        Brief => k.brief(),
        AutoAgents => agent::autos::open(k),
        PointForAgent => agent::point::begin(k),
        HandOver | BackToDraft => k.give_developers(c == HandOver),
        Play if k.site().is_some() => crate::build::visit(k),
        Play => proto::play(k, cx),
        PlayApart => proto::play_apart(k),
        Timeline if k.timeline().is_some() => proto::timeline::close(k),
        Timeline => proto::timeline::open(k),
        Wide => k.go_wide(),
        NewWindow => k.new_window(),
        Ask => agent::here::open(k),
        Live => agent::live::flip(k),
        Review => agent::look::begin(k),
        WithAi(w) => with_ai::wish(k, w),
        SmallScreens => agent::after::by_hand(k),
        Fill(w) => fill::fill(k, w),
        Agent => rail::update(k, rail::Msg::Open(rail::Panel::Agent)),
        TabToWindow => k.move_tab_out(k.tab, kalka_ui::Opens::Beside),
        Products => crate::products::open(k, false),
        Draw(kind) => crate::draw::update(k, crate::draw::Msg::Open(kind)),
        Vectorize => crate::draw::update(k, crate::draw::Msg::Trace),
        About => k.pop = Some(crate::Pop::About),
        ResetWidths => k.reset_widths(),
        Part(d) => parts::run(k, d),
        Link => crate::link::open(k),
        See(v) => k.vision = v,
        Delete if crate::screens::delete(k) => {}
        // It would draw arrows nobody sees.
        Tool(kalka_edit::Tool::Link) if !crate::screens::are_shown(k) => {
            Show::Arrows.flip(k);
            run(k, c, cx)
        }
        Undo if crate::design::retouch::undo(k) => {}
        _ => {
            let t = k.now_mut();
            let e = &mut t.edit;
            match c {
                // The page on screen may have moved among the others.
                Undo | Redo => {
                    let body = e.body();
                    let stepped = if t.site.is_some() {
                        crate::build::step_back(e, c == Undo)
                    } else {
                        if c == Undo { e.undo() } else { e.redo() };
                        Stepped::Here
                    };
                    left::stay(e, body);
                    match stepped {
                        Stepped::Here => {}
                        Stepped::Size => crate::build::refit(t),
                        Stepped::Component => crate::build::cross(k, c == Undo),
                    }
                }
                SelectAll => e.pick_all(),
                SelectParent => e.pick_parent(),
                SelectChild if e.can_write() => e.write(),
                SelectChild if e.points().is_some() => e.leave_points(),
                SelectChild if !e.can_open_points() && e.trace().is_none() => e.pick_children(),
                SelectInverse => e.pick_inverse(),
                SelectMatching => e.pick_matching(),
                SelectSame(what) => e.pick_same(what),
                Dress(d) => e.flip_dress(d),
                List(l) => e.flip_list(l),
                AlignWords(at) => e.align_words(at),
                StepWords(what, up) => e.step_words(what, up),
                Order(o) => e.order(o),
                HideOthers => e.hide_others(),
                Zoom100 => e.zoom_to(1.0),
                Zoom50 => e.zoom_to(0.5),
                Zoom200 => e.zoom_to(2.0),
                ZoomIn => e.zoom_step(true),
                ZoomOut => e.zoom_step(false),
                Hide => e.picked().to_vec().into_iter().for_each(|i| e.hide(i)),
                Lock => e.picked().to_vec().into_iter().for_each(|i| e.lock(i)),
                _ => {
                    t.with_sight(|e, s| match c {
                        Tool(tool) => e.take_up(s, tool),
                        ToPage(i) => e.move_to_page(s, i),
                        SelectChild if e.trace().is_some() => e.end_pen(s, false),
                        SelectChild => e.open_points(s),
                        Mend(how) => e.mend(s, how),
                        Duplicate => e.duplicate(s),
                        Delete => e.delete(s),
                        Group => e.group(s),
                        FrameSelection => e.frame_selection(s),
                        Mask => e.toggle_mask(s),
                        Join(how) => e.join(s, how),
                        Flatten => e.flatten(s, "Flatten"),
                        OutlineText => e.flatten(s, "Outline text"),
                        OutlineStroke => e.outline_stroke(s),
                        ReversePath => e.reverse(s),
                        Ungroup | RemoveFrame => e.ungroup(s),
                        ResizeToFit => e.resize_to_fit(s),
                        AutoLayout => e.auto_layout(s),
                        FlipAcross => e.flip(s, true),
                        FlipDown => e.flip(s, false),
                        Align(a, side) => e.align(s, a, side),
                        Distribute(a) => e.distribute(s, a),
                        TidyUp => e.tidy_up(s),
                        Turn(by) => e.turn_by(s, by.into()),
                        ZoomFit => e.zoom_to_fit(s),
                        ZoomPicked => e.zoom_to_picked(s),
                        FrameBefore | FrameAfter => next_frame(e, s, c == FrameAfter),
                        _ => {}
                    });
                }
            }
        }
    }
}

/// Where the documentation is read.
const DOCS: &str = "https://kalka.design/docs";

/// Shows the frame that follows the one selected, or that comes before it; from none, the first or the last.
fn next_frame(e: &mut kalka_edit::Editor, s: &kalka_canvas::Canvas, after: bool) {
    let boards: Vec<_> = s.boards().map(|b| b.0).collect();
    if boards.is_empty() {
        return;
    }
    let n = boards.len();
    let now = e.picked().first().and_then(|p| boards.iter().position(|b| p == b || e.doc.is_inside(*p, *b)));
    let i = match (now, after) {
        (Some(i), true) => (i + 1) % n,
        (Some(i), false) => (i + n - 1) % n,
        (None, true) => 0,
        (None, false) => n - 1,
    };
    e.pick([boards[i]]);
    e.zoom_to_picked(s)
}

/// A command as a line of a menu.
pub fn item(k: &Kalka, c: Command) -> Item<crate::Msg> {
    let words = match (line_of(c), c) {
        (Some(l), _) => t(l.words),
        (None, CopyAs(a)) => t(a.words()),
        (None, _) => "",
    };
    Item::new(words, crate::Msg::Do(c)).keys(keys_of(c)).off(!can(k, c)).on(is_on(k, c))
}
/// The lines of a menu of the table.
pub fn items(k: &Kalka, entries: &'static [Entry]) -> Vec<Item<crate::Msg>> {
    let one = |e: &'static Entry| match e {
        Entry::Do(l) if l.command == MoveToPage && can(k, MoveToPage) => Item::sub(t(l.words), pages(k)),
        Entry::Do(l) => item(k, l.command),
        Rule => Item::LINE,
        Sub(words, v) => Item::sub(t(words), items(k, v)),
    };
    shown(k.has_ai(), entries).into_iter().map(one).collect()
}
/// What is not there for this person: what is of AI for who wants none, and what wants a computer in a page of a browser.
pub fn is_left_out(has_ai: bool, c: Command) -> bool {
    kalka_here::BROWSER && is_of_computer(c) || !has_ai && is_of_ai(c)
}
/// What has to be switched on in the settings first.
pub fn is_switched_off(k: &Kalka, c: Command) -> bool {
    c == Live && !k.own.prefs.voice_control
}
/// What is only there for those who want AI.
fn is_of_ai(c: Command) -> bool {
    matches!(c, Ask | Live | Agent | Review | Automations | AutoAgents | PointForAgent | Brief | WithAi(_) | Draw(_) | OpenDesign | Show(Show::Agents))
}
/// Another window, a folder, a server, a site: what a page of a browser cannot reach. In that of a Cloud, developers are
/// told of a file as on a computer.
fn is_of_computer(c: Command) -> bool {
    !crate::cloud::in_cloud() && matches!(c, HandOver | Prepare | BackToDraft) || matches!(c, Live | Automations | AutoAgents | Brief | Draw(_) | OpenDesign) || matches!(c, NewWindow | OpenFolder | OpenStorage | SaveToStorage | SendToSite | MakeProject | Launch | AutoSave | TabToWindow | PlayApart | ExportSite(_) | Part(Deed::Libraries))
}
/// The entries a menu shows: without AI, no line about it, no menu left empty and no two rules in a row.
fn shown(has_ai: bool, entries: &'static [Entry]) -> Vec<&'static Entry> {
    if has_ai && !kalka_here::BROWSER {
        return entries.iter().collect();
    }
    let mut out: Vec<&Entry> = vec![];
    for e in entries {
        let stays = match e {
            Entry::Do(l) => !is_left_out(has_ai, l.command),
            Rule => out.last().is_some_and(|o| !matches!(o, Rule)),
            Sub(_, v) => shown(has_ai, v).iter().any(|e| !matches!(e, Rule)),
        };
        if stays {
            out.push(e)
        }
    }
    if matches!(out.last(), Some(Rule)) {
        out.pop();
    }
    out
}
/// The other pages, to move the selection to one.
pub fn pages(k: &Kalka) -> Vec<Item<crate::Msg>> {
    let e = &k.now().edit;
    left::seen(&e.doc).into_iter().map(|i| Item::new(e.doc.pages()[i].name.clone(), crate::Msg::Do(ToPage(i))).off(i == e.page)).collect()
}
/// The menu behind the app's mark.
pub fn app_menu(k: &Kalka) -> Vec<Item<crate::Msg>> {
    MENUS.iter().map(|(words, v)| Item::sub(t(words), items(k, v))).collect()
}
/// The one behind the zoom, under the field where it is typed.
pub fn zoom_menu(k: &Kalka) -> Vec<Item<crate::Msg>> {
    let z = k.now().edit.camera.zoom;
    let one = |c, on| item(k, c).on(false).tick(on);
    let shown = |c| one(c, is_on(k, c));
    let mut all = vec![
        one(ZoomIn, false),
        one(ZoomOut, false),
        one(ZoomFit, false),
        one(ZoomPicked, false),
        one(Zoom50, z == 0.5),
        one(Zoom100, z == 1.0),
        one(Zoom200, z == 2.0),
        Item::LINE,
        shown(Show(Show::PixelGrid)),
        shown(SnapToPixels),
        shown(Show(Show::Rulers)),
        shown(Show(Show::Others)),
        shown(Show(Show::Issues)),
        shown(Show(Show::Arrows)),
    ];
    all.extend(k.has_ai().then(|| shown(Show(Show::Agents))));
    all.extend([Item::LINE, one(Bare, false), Item::sub(t("Layout"), crate::layout::menu(k))]);
    all
}
/// The one of the other button, on the canvas or in the layers.
pub fn context_menu(k: &Kalka) -> Vec<Item<crate::Msg>> {
    let has = !k.now().edit.picked().is_empty();
    let one = |icon, c| item(k, c).icon(icon);
    let plain = |v: &[Command]| -> Vec<Item<crate::Msg>> { v.iter().map(|c| item(k, *c)).collect() };
    let mut v = vec![];
    let examples = || Item::sub(t("Fill with examples"), fill::menu(k));
    if has && k.has_ai() {
        let mut with_ai = plain(&[WithAi(Wish::Versions), WithAi(Wish::States)]);
        with_ai.push(examples());
        with_ai.extend(plain(&[Part(Deed::MakeSystem)]));
        if !is_left_out(true, Automations) {
            with_ai.extend(plain(&[Automations]))
        }
        v.extend([
            one(Icon::Agent, Ask),
            one(Icon::Review, Review),
            Item::sub(t("With AI"), with_ai),
            Item::LINE,
        ])
    }
    v.extend([one(Icon::Copy, Copy), one(Icon::Cut, Cut), one(Icon::Paste, PasteHere).keys(keys_of(Paste))]);
    if has {
        let mut copy = plain(&[PasteReplace]);
        copy.push(Item::LINE);
        copy.extend(plain(&[CopyAs(As::Text), CopyAs(As::Css), CopyAs(As::Svg), CopyAs(As::Png), CopyAs(As::Jsx), CopyAs(As::Id), CopyAs(As::Path)]));
        copy.push(Item::LINE);
        copy.extend(plain(&[CopyLook, PasteLook]));
        v.push(Item::sub(t("Copy/Paste as"), copy));
        // It needs no AI: it stays for those who want none.
        if !k.has_ai() {
            v.push(examples())
        }
        // No model is asked for it either.
        if can(k, SmallScreens) {
            v.push(one(Icon::Phone, SmallScreens))
        }
    }
    v.extend([
        one(Icon::Duplicate, Duplicate),
        one(Icon::Trash, Delete),
        Item::LINE,
        one(Icon::Component, Part(Deed::Create)).ink(COMPONENT),
        one(Icon::AutoLayout, AutoLayout),
        one(Icon::Group, Group),
    ]);
    if has {
        let mut arrange = vec![];
        for (i, g) in [
            &[FrameSelection, Mask][..],
            &[Order(Order::Front), Order(Order::Forward), Order(Order::Backward), Order(Order::Back)],
            &[FlipAcross, FlipDown],
            &[Flatten, OutlineText, OutlineStroke],
        ]
        .into_iter()
        .enumerate()
        {
            if i > 0 {
                arrange.push(Item::LINE)
            }
            arrange.extend(plain(g))
        }
        v.push(Item::sub(t("Arrange and mask"), arrange));
        if can(k, MoveToPage) {
            v.push(Item::sub(t("Move to page"), pages(k)))
        }
        if can(k, DetachIcon) {
            v.push(item(k, DetachIcon))
        }
        let retouch = crate::design::retouch::menu(k);
        if !retouch.is_empty() {
            v.push(Item::sub(t("Edit image"), retouch).icon(Icon::Image))
        }
        if crate::draw::can_trace(k) {
            v.push(one(Icon::AiDrawing, Vectorize))
        }
    }
    let table = crate::design::element::menu(k);
    if !table.is_empty() {
        v.push(Item::sub(t("Table"), table))
    }
    v.extend([Item::LINE, one(Icon::Eye, Hide), one(Icon::Lock, Lock)]);
    if has {
        if can(k, SendToSite) {
            v.push(one(Icon::Globe, SendToSite))
        }
        v.extend([Item::LINE, one(Icon::Comment, CommentHere), Item::sub(t("For developers"), plain(&[Annotate, if can(k, BackToDraft) { BackToDraft } else { HandOver }]))])
    }
    v
}
/// The one behind the question mark.
pub fn help_menu(k: &Kalka) -> Vec<Item<crate::Msg>> {
    vec![Item::new(t("Notifications"), crate::Msg::Pop(Some(crate::Pop::Bell))), Item::LINE, item(k, Keys), item(k, Docs).away()]
}

/// The Mac's menu bar. Its lines are numbered by their place among [`lines`].
pub(crate) fn menu_bar(has_ai: bool) -> Vec<kalka_sys::Entry> {
    use kalka_sys::Entry as Bar;
    fn filled(has_ai: bool, entries: &'static [Entry]) -> Vec<Bar> {
        let one = |e: &Entry| match e {
            Rule => Bar::Line,
            Sub(words, v) => Bar::Menu { words: t(words).into(), entries: filled(has_ai, v) },
            Entry::Do(l) => {
                let keys = keys_of(l.command);
                let number = lines().iter().position(|x| std::ptr::eq(*x, l)).unwrap_or(0) as u32;
                Bar::Do { number, words: if keys.is_empty() { t(l.words).into() } else { format!("{}\t{keys}", t(l.words)) } }
            }
        };
        shown(has_ai, entries).into_iter().map(one).collect()
    }
    MENUS.iter().map(|(words, v)| Bar::Menu { words: t(words).into(), entries: filled(has_ai, v) }).collect()
}
pub(crate) fn bar_of_the_mac(k: &Kalka) -> Option<kalka_sys::MenuBar> {
    let own = kalka_sys::Own {
        about: t("About Kalka").into(),
        services: t("Services").into(),
        hide: t("Hide Kalka").into(),
        hide_others: t("Hide others").into(),
        show_all: t("Show all").into(),
        quit: t("Quit Kalka").into(),
    };
    kalka_sys::MenuBar::new("Kalka", &own, &menu_bar(k.has_ai()), k.waker())
}
pub(crate) fn numbered(n: u32) -> Option<Command> {
    lines().get(n as usize).map(|l| l.command)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_key_is_read_and_asks_for_one_thing() {
        let mut seen = std::collections::HashMap::new();
        for l in lines() {
            for keys in l.keys.split(' ').filter(|k| !k.is_empty()) {
                let read = read_keys(keys).unwrap_or_else(|| panic!("{keys}"));
                let had = seen.insert(read, l.words);
                // Whether a text is selected, or points are edited, tells these apart.
                assert!(had.is_none() || matches!(keys, "Mod+Alt+T" | "Mod+K" | "Mod+J"), "{keys}: {had:?} and {}", l.words)
            }
        }
        assert_eq!(read_keys("Mod++"), Some((Key::Char('+'), Mods::CMD)))
    }
    #[test]
    fn a_sign_of_shift_counts_for_its_key() {
        let mut k = Kalka::new(std::sync::Arc::new(|| {}));
        k.add(crate::Tab::new(kalka_files::blank(), None));
        assert_eq!(asked(&k, Key::Char('!'), Mods::SHIFT), Some(ZoomFit));
        assert_eq!(asked(&k, Key::Char('1'), Mods::SHIFT), Some(ZoomFit));
        assert_eq!(asked(&k, Key::Char('g'), Mods::CMD), None)
    }
    #[test]
    fn a_command_stands_once_in_the_table() {
        let mut seen = std::collections::HashSet::new();
        for l in lines() {
            assert!(seen.insert(l.command), "{}", l.words)
        }
    }
}
