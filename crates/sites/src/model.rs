// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! A site made elsewhere, said the same way whatever made it: its pages, its contents, what can be changed
//! and where that is written. The screens only know this file; each tool puts it in its own words.
//!
//! It always goes the same way: [`Platform::open`] a page, [`Platform::plan`] what the person does, which
//! answers at once and sends nothing, [`Platform::send`] it where visitors do not see it, then
//! [`Platform::publish`] and, if need be, [`Platform::undo`].
use crate::{Money, Trouble};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

/// The attributes an element of a page carries to say where it comes from, whatever the tool.
/// One may carry both: its words are then those of the field, and its looks and its place those of the piece.
pub const FROM: &str = "data-kalka-from";
pub const FIELD: &str = "data-kalka-field";
/// The entry of a list an element is drawn for, said as a field is: the code draws it once for each, so copying it,
/// moving it or taking it away is only possible there.
pub const ENTRY: &str = "data-kalka-entry";

/// What the site is, and what the account that is connected may do there: asked again at each opening.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Site {
    /// `wordpress`, `shopify`…
    pub tool: String,
    pub name: String,
    pub address: String,
    pub person: String,
    pub may: May,
    pub lists: Vec<List>,
    pub colors: Vec<Token>,
    pub fonts: Vec<Token>,
    /// The builders a new page can be made with beside the tool itself, as lists for `create`, by their names.
    pub makers: Vec<(String, String)>,
    /// What the site has made to be used again and one can put on a page: [`What::Place`].
    pub components: Vec<Component>,
}
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Component {
    pub id: String,
    pub name: String,
    /// Where it is kept: `sections`, `ui`.
    pub folder: String,
    /// It goes from one side of a page to the other: a section, a header.
    pub wide: bool,
    /// How many times the site shows it, in what it is made of.
    pub uses: usize,
}
#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct May {
    pub write: bool,
    pub publish: bool,
    pub upload: bool,
    /// The colours and styles of the whole site.
    pub restyle: bool,
}
/// A colour or a font the site names once.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Token {
    pub id: String,
    pub name: String,
    pub value: String,
    /// How a style says it, so that it follows when the site changes it.
    pub used: String,
}
/// Contents of one kind: pages, articles, products, a collection.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct List {
    pub id: String,
    pub name: String,
    pub count: usize,
    /// Whether one can add to it.
    pub grows: bool,
}
/// One line of a list.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Brief {
    pub id: String,
    pub title: String,
    pub draft: bool,
    /// Its page, when it has one.
    pub address: String,
    pub picture: String,
    pub price: Option<Money>,
    /// Something prepared for it is not published yet.
    pub waiting: bool,
    /// The one it is written in, by its own name, when the site has several.
    pub language: String,
}
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Briefs {
    pub items: Vec<Brief>,
    pub pages: usize,
}
/// One content whole, with what waits for it.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Item {
    pub id: String,
    pub list: String,
    pub title: String,
    pub address: String,
    /// Where its own tool opens it to write it; nothing when it has no such page.
    pub edit: String,
    /// The state it was read in: a change made on another is refused.
    pub version: String,
    pub fields: Vec<Field>,
    pub options: Vec<Options>,
    pub variants: Vec<Variant>,
    /// The one it is written in, by its own name, when the site has several.
    pub language: String,
    /// The same content in the others: each is an item of its own, and changing one leaves the rest.
    pub translations: Vec<Brief>,
}
/// What a product comes in: its sizes, its colours. Not every combination has its variant.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Options {
    pub name: String,
    pub values: Vec<String>,
}
/// One of the forms a product is sold in. It is an item too, with its fields: [`Platform::add`] brings them to a page.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Variant {
    pub id: String,
    /// The value it has for each option; an empty one is for any of them.
    pub options: Vec<(String, String)>,
    pub price: Option<Money>,
    /// Before the sale, when there is one.
    pub before: Option<Money>,
    pub picture: Option<There>,
    pub sku: String,
    /// Nothing when the site does not count.
    pub stock: Option<i64>,
    pub sold_out: bool,
    /// Visitors do not see it.
    pub hidden: bool,
    /// The fields it does not have and takes from its product: another value there changes it too.
    pub inherits: Vec<String>,
    pub waiting: bool,
}
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Field {
    pub id: String,
    /// Those of a group say it first: `Card, Top`.
    pub name: String,
    pub value: Value,
    /// It is only changed on the site: shown with what it holds, never written.
    pub fixed: bool,
    /// It cannot be left empty.
    pub needed: bool,
    /// The lists its contents are chosen from, for [`Platform::list`]; none for any.
    pub from: Vec<String>,
    /// How many contents, pictures or letters it takes.
    pub most: Option<usize>,
    pub least: Option<f64>,
    pub greatest: Option<f64>,
    /// How many of its contents this account does not see, or are gone.
    pub lost: usize,
    /// In a translation: what is shown as long as this one is empty.
    pub instead: Option<Value>,
    /// In a translation: what it translates has changed since.
    pub late: bool,
    /// An element of the page can show it: [`What::Show`].
    pub binds: bool,
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub enum Value {
    Text(String),
    /// Words with markup.
    Rich(String),
    Number(Option<f64>),
    /// As the site writes it, `19.90`, and its currency.
    Price(String, String),
    /// `2026-12-31`, or nothing.
    Date(String),
    /// `2026-12-31 18:30:00`, in the time of the site, or nothing.
    Moment(String),
    Picture(Option<There>),
    /// In their order.
    Pictures(Vec<There>),
    Link(String),
    /// As CSS says it, or nothing.
    Color(String),
    /// What is chosen, and what can be: what is kept, and its name.
    Choice(String, Vec<(String, String)>),
    /// The same with several of them at once.
    Several(Vec<String>, Vec<(String, String)>),
    Yes(bool),
    /// Other contents or categories in their order, by what they are called and their title.
    Items(Vec<(String, String)>),
    /// A kind this does not know: shown as it is, never written.
    Other(String),
}
impl Default for Value {
    fn default() -> Value {
        Value::Text(String::new())
    }
}
/// A picture of the library of the site.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct There {
    pub id: String,
    pub address: String,
    pub alt: String,
}

/// Where an element of a page comes from.
#[derive(Clone, Debug, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
pub enum Origin {
    /// A piece of an item: a block of a page or of a template, a line of a file. With an empty place it is the page
    /// itself, where the first piece of an empty one is added.
    Piece { item: String, at: String },
    /// A field of a content: its title, its price.
    Field { item: String, field: String },
    /// Nothing says it: it cannot be changed.
    Unknown,
}
impl Origin {
    /// From the attributes of an element: what it says comes from a field when it names one. How it looks,
    /// and where it is, only belong to the piece that shows it: give no field then.
    pub fn of(from: Option<&str>, field: Option<&str>) -> Origin {
        if let Some((item, field)) = field.and_then(|f| f.split_once('#')).filter(|(i, f)| !i.is_empty() && !f.is_empty()) {
            return Origin::Field { item: item.into(), field: field.into() };
        }
        match from.and_then(|f| f.rsplit_once('@')).filter(|(i, _)| !i.is_empty()) {
            Some((item, at)) => Origin::Piece { item: item.into(), at: at.into() },
            None => Origin::Unknown,
        }
    }
    pub fn item(&self) -> Option<&str> {
        match self {
            Origin::Piece { item, .. } | Origin::Field { item, .. } => Some(item),
            Origin::Unknown => None,
        }
    }
}

/// A page open for changes.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Page {
    pub address: String,
    /// Where the page is read from, with what waits and the origin of each element. Whoever has it sees it:
    /// it is neither shown nor kept.
    pub read: String,
    /// The page itself, when its site cannot say all this of its elements: it is then drawn from here
    /// (`kalka_web::from_marked`), and `read` is only the address of what it names.
    pub html: Option<String>,
    /// The items it is made of.
    pub parts: BTreeMap<String, Part>,
    /// One more of an element can have words and looks of its own: [`What::Another`].
    pub copies: bool,
    /// Those it is made of too, which this account or this tool does not let one change.
    pub closed: Vec<String>,
    /// Its scripts put things in it that are not there yet: a browser at `read` would have them, for [`Platform::played`].
    pub plays: bool,
}
/// An item a page is made of: its own content, the header all pages share, a menu.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Part {
    pub title: String,
    /// The list it is of, when it is a content: what it says is written in the tool, not on the page.
    pub list: String,
    pub version: String,
    /// How many pages show it; nothing for all of them.
    pub touches: Option<usize>,
    pub pieces: BTreeMap<String, Piece>,
    /// The CSS properties its pieces can take, when the tool only has some of them; nothing for all.
    pub looks: Vec<String>,
    pub fields: Vec<Field>,
    pub options: Vec<Options>,
    pub variants: Vec<Variant>,
}
impl Part {
    /// The list this piece is drawn once for each entry of: how it looks is the same for all of them, what it says
    /// is that of an entry when it shows a field.
    pub fn list_of(&self, at: &str) -> Option<(&str, &Repeat)> {
        let mut at = at;
        while let Some((up, _)) = at.rsplit_once('.') {
            if let Some((k, r)) = self.pieces.get_key_value(up).and_then(|(k, p)| Some((k, p.repeats.as_ref()?))) {
                return Some((k, r));
            }
            at = up
        }
        None
    }
}
/// A list drawn on a page.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Repeat {
    /// The contents it takes.
    pub list: String,
    /// How many it shows, in what order.
    pub count: usize,
    pub by: String,
    pub down: bool,
    /// It is the list of the page itself, an archive or a search: the site decides its length and its order.
    pub page: bool,
    /// What narrows it, in the words of the tool.
    pub only: Vec<String>,
    /// How many of the first it leaves out.
    pub skips: usize,
    /// How many there are, when the site can say.
    pub total: Option<usize>,
    /// One can go on to the next ones.
    pub more: bool,
    /// It says something when there is nothing to show.
    pub none: bool,
}
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Piece {
    /// What the tool calls this kind of element.
    pub kind: String,
    /// The name the person gave it there.
    pub name: String,
    pub words: Option<String>,
    pub picture: Option<There>,
    pub link: Option<String>,
    /// The field it shows, of the entry it is about; empty when the site works it out and nobody writes it.
    pub shows: Option<String>,
    /// What it can take from a field one chooses, if anything.
    pub takes: Takes,
    /// It shows a field someone chose, and can be given words of its own again.
    pub frees: bool,
    pub repeats: Option<Repeat>,
    /// Locked on the site: it cannot be moved, or cannot be removed.
    pub stays: bool,
    pub kept: bool,
    /// It goes with others, so there is no second one of it.
    pub single: bool,
    /// Made with an older version of the tool: it is shown, and changed there only.
    pub dated: bool,
    /// What [`Reach::Everywhere`] changes from here: its kind, or a class of the site. Empty when nothing is shared.
    pub shared: String,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
pub enum Takes {
    #[default]
    Nothing,
    Words,
    Picture,
}

/// Something the person did, as they mean it: never in the words of a tool.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Edit {
    pub on: Origin,
    pub what: What,
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub enum What {
    /// New words, with their bold and their links.
    Words(String),
    Link(String),
    Picture { picture: Picture, alt: Option<String> },
    /// CSS properties; an empty value gives back what the site has.
    Style { style: Style, size: Size, state: State, reach: Reach },
    /// Another value for the field of a content.
    Value(Value),
    /// The field an element shows from now on; nothing for words of its own, which are first those one sees there.
    Show(Option<String>),
    Add { new: Vec<New>, side: Side },
    Copy,
    /// One more of this element beside another, with changes of its own: each is said of the one it is copied from.
    /// `or` is the same made anew, for a place where the site cannot say it.
    Another { edits: Vec<Edit>, or: Vec<New>, near: Origin, side: Side },
    /// A component of the site beside this element, or in it when nothing is there yet.
    Place { part: String, side: Side },
    Move { near: Origin, side: Side },
    Remove,
    /// Another length or another order for a list.
    Repeat { count: usize, by: String, down: bool },
    /// A colour of the whole site; the origin says nothing here.
    Color { id: String, value: String },
}
pub type Style = Vec<(String, String)>;
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
pub enum Size {
    #[default]
    All,
    Tablet,
    Phone,
}
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
pub enum State {
    #[default]
    Always,
    Hover,
    Focus,
    Pressed,
}
/// This one, or all of its kind on the site.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
pub enum Reach {
    #[default]
    Here,
    Everywhere,
}
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub enum Side {
    Before,
    After,
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub enum Picture {
    There(There),
    /// One of the design: it is added to the library as the change is sent.
    New {
        name: String,
        #[serde(with = "crate::far::packed")]
        bytes: Vec<u8>,
    },
}
/// The look of something new: what holds always, and what a size of screen or the pointer changes.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Dress {
    pub base: Style,
    pub looks: Vec<(Size, State, Style)>,
}
impl std::ops::Deref for Dress {
    type Target = Style;
    fn deref(&self) -> &Style {
        &self.base
    }
}
impl From<Style> for Dress {
    fn from(base: Style) -> Self {
        Dress { base, looks: vec![] }
    }
}
/// What a theme gives by itself to words, to a box or a picture, to what is a link and to a button, and that a design
/// did not ask for.
pub const PLAIN_WORDS: &[(&str, &str)] = &[("margin", "0"), ("line-height", "normal"), ("letter-spacing", "normal"), ("text-transform", "none"), ("font-style", "normal"), ("font-weight", "400")];
pub const PLAIN_BOX: &[(&str, &str)] = &[("margin", "0"), ("padding", "0")];
pub const PLAIN_PICTURE: &[(&str, &str)] = &[("margin", "0"), ("border-radius", "0")];
pub const PLAIN_LINK: &[(&str, &str)] = &[("text-decoration", "none")];
pub const PLAIN_BUTTON: &[(&str, &str)] = &[("background-color", "transparent"), ("padding", "0"), ("border-width", "0"), ("border-radius", "0"), ("box-shadow", "none")];

impl Dress {
    /// Nothing said: it is as the site makes such an element.
    pub fn is_none(&self) -> bool {
        self.base.is_empty() && self.looks.is_empty()
    }
    /// With only the properties that pass.
    pub fn only(&self, pass: impl Fn(&str) -> bool) -> Dress {
        let of = |s: &Style| s.iter().filter(|x| pass(&x.0)).cloned().collect::<Style>();
        Dress { base: of(&self.base), looks: self.looks.iter().map(|l| (l.0, l.1, of(&l.2))).filter(|l| !l.2.is_empty()).collect() }
    }
    pub fn get(&self, name: &str) -> Option<&str> {
        self.base.iter().find(|s| s.0 == name).map(|s| s.1.as_str())
    }
    /// What the site gives such an element by itself is not in the design: these values say so, unless it has its own.
    pub fn unless(mut self, all: &[(&str, &str)]) -> Self {
        let says = |have: &str, name: &str| have == name || name.strip_prefix(have).is_some_and(|r| r.starts_with('-')) || have.strip_prefix(name).is_some_and(|r| r.starts_with('-'));
        for (n, v) in all {
            // A side alone leaves the three others to be said.
            let sides = ["-top", "-right", "-bottom", "-left"];
            if matches!(*n, "padding" | "margin") && self.get(n).is_none() && self.base.iter().any(|s| says(&s.0, n)) {
                for side in sides.map(|s| format!("{n}{s}")) {
                    if self.get(&side).is_none() {
                        self.base.push((side, (*v).into()))
                    }
                }
            } else if !self.base.iter().any(|s| says(&s.0, n)) {
                self.base.push(((*n).into(), (*v).into()))
            }
        }
        self
    }
    /// For who makes what holds on a tablet hold on a phone too: there, the phone says again what a computer has.
    pub fn falling(mut self) -> Self {
        for state in [State::Always, State::Hover, State::Focus, State::Pressed] {
            let of = |size: Size, d: &Dress| d.looks.iter().filter(|l| l.0 == size && l.1 == state).flat_map(|l| l.2.clone()).collect::<Style>();
            let (all, tablet, phone) = (if state == State::Always { self.base.clone() } else { of(Size::All, &self) }, of(Size::Tablet, &self), of(Size::Phone, &self));
            let again: Style = tablet.iter().filter(|t| !phone.iter().any(|p| p.0 == t.0)).filter_map(|t| all.iter().find(|a| a.0 == t.0).cloned()).collect();
            if !again.is_empty() {
                match self.looks.iter_mut().find(|l| l.0 == Size::Phone && l.1 == state) {
                    Some(l) => l.2.extend(again),
                    None => self.looks.push((Size::Phone, state, again)),
                }
            }
        }
        self
    }
}
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub enum New {
    /// `link` is where the whole box leads, often nothing.
    Box { name: String, link: String, style: Dress, inner: Vec<New> },
    /// `level` 1 to 6 for a title, 0 for a paragraph.
    Words { level: u8, html: String, style: Dress },
    Picture { picture: Picture, alt: String, style: Dress },
    Button { html: String, link: String, style: Dress },
    /// An icon: its SVG, whole and without code.
    Drawing { svg: String, style: Dress },
}

/// What one edit comes to: known at once, before anything is sent.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Write {
    pub item: String,
    pub title: String,
    pub before: String,
    pub after: String,
    pub version: String,
    pub touches: Option<usize>,
}
/// Why an edit cannot be.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub enum Cannot {
    /// Nothing says where this element comes from.
    Unknown,
    /// The account may not.
    Rights,
    /// Locked on the site.
    Locked,
    /// The change would show on the ones it was copied from too.
    Shared,
    /// This tool has no such thing for this element.
    Kind,
    /// A price is on each of the variants, not on their product.
    Variants,
    /// It shows a field the site works out by itself, or the list of the page itself; or the field is only changed
    /// on the site.
    Given,
    /// It is what a content says, and that is written in its own tool.
    Written,
    /// The value does not fit there.
    Value,
    /// The site changed since it was read.
    Old,
    /// Made with an older version of the tool, which has to convert it first.
    Dated,
}
pub type Planned = Result<Write, Cannot>;

/// A change kept by the site, out of the sight of visitors, or published.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Change {
    pub id: String,
    pub item: String,
    pub title: String,
    pub person: String,
    pub live: bool,
}
/// What became of something sent, item by item: one can fail alone.
#[derive(Debug)]
pub struct Sent {
    pub item: String,
    pub title: String,
    /// Nothing when all is again as the site has it.
    pub done: Result<Option<Change>, Trouble>,
    /// The looks of a new design the tool has no place for: the rest is there.
    pub left: Vec<String>,
}

/// A tool that holds sites. Everything but `plan` waits for the network: call it from a thread of your own.
/// What one `send` did to the code of a site.
#[derive(Default)]
pub struct Crossing {
    /// Each file: what it says on this side, and on the other.
    pub(crate) files: Vec<(String, String, String)>,
    pub(crate) pictures: BTreeMap<String, Vec<u8>>,
    /// What the open pages are made of, on the other side.
    pub(crate) open: Vec<(String, crate::code::Seen)>,
    /// On the machine that holds the project, the one it is kept under there.
    pub(crate) far: Option<u64>,
}

pub trait Platform: Send {
    fn site(&mut self) -> Result<Site, Trouble>;
    /// Pages of a list count from 1.
    fn list(&mut self, list: &str, search: &str, page: usize) -> Result<Briefs, Trouble>;
    fn item(&mut self, id: &str) -> Result<Item, Trouble>;
    /// The page of an item, or the home page.
    fn open(&mut self, item: Option<&str>) -> Result<Page, Trouble>;
    /// Gives a page that `plays` as a browser has it, once its scripts have run. It is whole when it is opened again.
    fn played(&mut self, _: &Page, _: &str) {}
    /// Brings another item to an open page, to edit it from there: a variant, an entry one chose.
    fn add(&mut self, page: &mut Page, item: &str) -> Result<(), Trouble>;
    /// A new content in a list that `grows`, empty but for its title. Visitors see it once the change is published;
    /// `Change::item` says which it is.
    fn create(&mut self, list: &str, title: &str) -> Result<Change, Trouble>;
    /// One more variant of a product, with a value for each of its `options`: one of those there are, or a new one.
    /// It costs what the first does until it is changed.
    fn vary(&mut self, item: &str, options: &[(String, String)]) -> Result<Change, Trouble>;
    /// What these edits come to, one answer for each. It is fast enough for each move of the mouse.
    fn plan(&self, page: &Page, edits: &[Edit]) -> Vec<Planned>;
    /// The last answers of `plan` are not the real ones yet: whoever waits is woken when they are there, and asks again.
    fn pending(&self) -> bool {
        false
    }
    /// Prepares them on the site, where only the person sees them. Nothing is sent when one of them cannot be.
    fn send(&mut self, page: &Page, edits: &[Edit]) -> Result<Vec<Sent>, Trouble>;
    /// The way back from the last `send`, where the tool has one.
    fn way_back(&mut self) -> Option<Crossing> {
        None
    }
    /// To the other side of it: as the site was before that `send`, or again as after it. A page that was open then is
    /// good again. Nothing is done when someone else changed the same files since.
    fn cross(&mut self, _: &mut Crossing) -> Result<Vec<Sent>, Trouble> {
        Err(Trouble::Refused("gone".into(), String::new()))
    }
    fn changes(&mut self, live: bool) -> Result<Vec<Change>, Trouble>;
    /// `over`: even on what someone else wrote on the site since.
    fn publish(&mut self, change: &str, over: bool) -> Result<Change, Trouble>;
    fn undo(&mut self, change: &str, over: bool) -> Result<Change, Trouble>;
    /// Forgets a change that waits; a content it made goes away too, unless someone worked on it since.
    fn discard(&mut self, change: &str) -> Result<(), Trouble>;
    fn upload(&mut self, name: &str, bytes: &[u8], alt: &str) -> Result<There, Trouble>;
}

/// The name of one of these choices.
fn named(s: &str, all: &[(String, String)]) -> String {
    all.iter().find(|a| a.0 == s).map_or(s, |a| &a.1).into()
}
/// The words of an edit's value as one reads them.
pub(crate) fn shown(v: &Value) -> String {
    match v {
        Value::Text(s) | Value::Link(s) | Value::Date(s) | Value::Moment(s) | Value::Color(s) | Value::Other(s) => s.clone(),
        Value::Choice(s, all) => named(s, all),
        Value::Several(some, all) => some.iter().map(|s| named(s, all)).collect::<Vec<_>>().join(", "),
        Value::Rich(s) => crate::plain(s),
        Value::Number(n) => n.map(|n| n.to_string()).unwrap_or_default(),
        Value::Price(p, c) => format!("{p} {c}").trim().into(),
        Value::Picture(p) => p.as_ref().map(|p| p.address.clone()).unwrap_or_default(),
        Value::Pictures(all) => all.iter().map(|p| p.address.as_str()).collect::<Vec<_>>().join(", "),
        Value::Yes(y) => y.to_string(),
        Value::Items(all) => all.iter().map(|i| i.1.as_str()).collect::<Vec<_>>().join(", "),
    }
}
/// Words typed on the page as the value of the field they show.
pub(crate) fn typed(old: &Value, words: &str) -> Option<Value> {
    Some(match old {
        Value::Text(_) => Value::Text(crate::plain(words)),
        Value::Rich(_) => Value::Rich(words.into()),
        // `19,90 €` and `$1,234.50` as the site writes them.
        Value::Price(_, c) => Value::Price(crate::money::amount(&crate::plain(words))?, c.clone()),
        Value::Number(_) => Value::Number(Some(crate::plain(words).replace(',', ".").parse().ok()?)),
        _ => return None,
    })
}
fn is_day(d: &str) -> bool {
    d.len() == 10 && d.bytes().enumerate().all(|(i, b)| if i == 4 || i == 7 { b == b'-' } else { b.is_ascii_digit() })
}
fn is_time(t: &str) -> bool {
    t.len() == 8 && t.bytes().enumerate().all(|(i, b)| if i == 2 || i == 5 { b == b':' } else { b.is_ascii_digit() })
}
pub(crate) fn fits(f: &Field, new: &Value) -> Result<(), Cannot> {
    if f.fixed {
        return Err(Cannot::Given);
    }
    if std::mem::discriminant(&f.value) != std::mem::discriminant(new) {
        return Err(Cannot::Kind);
    }
    // How many there are of what the field counts, if it counts.
    let (good, count) = match new {
        Value::Text(t) => (true, t.chars().count()),
        Value::Rich(t) | Value::Link(t) | Value::Color(t) => (true, t.len()),
        Value::Price(p, _) => (p.is_empty() || p.parse::<f64>().is_ok_and(|p| p.is_finite() && p >= 0.0), p.len()),
        Value::Choice(c, _) => (matches!(&f.value, Value::Choice(_, all) if c.is_empty() || all.iter().any(|a| a.0 == *c)), c.len()),
        Value::Several(some, _) => (matches!(&f.value, Value::Several(_, all) if some.iter().all(|c| all.iter().any(|a| a.0 == *c))), some.len()),
        Value::Date(d) => (d.is_empty() || is_day(d), d.len()),
        Value::Moment(m) => (m.is_empty() || m.split_once(' ').is_some_and(|(d, t)| is_day(d) && is_time(t)), m.len()),
        Value::Number(n) => (n.is_none_or(|n| n.is_finite() && f.least.is_none_or(|l| n >= l) && f.greatest.is_none_or(|g| n <= g)), n.iter().count()),
        Value::Picture(p) => (true, p.iter().count()),
        Value::Pictures(all) => (true, all.len()),
        Value::Items(all) => (true, all.len()),
        Value::Yes(_) | Value::Other(_) => (true, 1),
    };
    let counted = matches!(new, Value::Text(_) | Value::Pictures(_) | Value::Items(_));
    if good && !(f.needed && count == 0) && !(counted && f.most.is_some_and(|m| count > m)) { Ok(()) } else { Err(Cannot::Value) }
}
/// How a refusal is named in what a tool answers.
pub(crate) fn code(c: Cannot) -> &'static str {
    match c {
        Cannot::Unknown | Cannot::Kind | Cannot::Variants | Cannot::Given | Cannot::Written => "place",
        Cannot::Rights => "rights",
        Cannot::Locked | Cannot::Shared => "locked",
        Cannot::Value => "value",
        Cannot::Old => "version",
        Cannot::Dated => "old",
    }
}
/// A picture by its address, or by its name until it has one.
pub(crate) fn called(p: &Picture) -> String {
    match p {
        Picture::There(p) => p.address.clone(),
        Picture::New { name, .. } => name.clone(),
    }
}
