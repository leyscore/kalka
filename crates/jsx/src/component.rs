// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! A component as one piece of code: a function whose parameters are its properties and that returns its
//! layers. It says itself which properties it has and what they can be, from their types, their defaults
//! and what the code does with them.
use crate::look::{Given, read_component};
use crate::parts::{Document, Parts};
use crate::run::component_in;
use crate::syntax::{Expr, Function, Node, Op, Pattern, Problem, Reader, Sort, Step, is_name};
use crate::{Drawn, Layer, Spot, Token, draw};
use kalka_doc::{Doc, Id, NONE, Page, name};
use kalka_parts::code::{Asked, Holds, Runs, Sketch, code_property, put_code};
use kalka_parts::{Property, PropertyKind};
use kalka_style::Rgba;
use kalka_style::props::{self, Members};
use serde_json::{Value as Json, json};
use std::collections::{HashMap, HashSet};
use std::rc::Rc;

/// Has the instances of a document follow their components, those that code draws included.
pub fn watch(d: &mut Doc) {
    kalka_parts::watch_with(d, Runs { draw: sketch, take: crate::back::take })
}

/// What the code of a component says of itself.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct About {
    /// The name of its function; empty for code without one.
    pub name: String,
    pub properties: Vec<Property>,
    /// The components it is made of, by name, and where it first asks for each.
    pub uses: Vec<(String, usize)>,
    /// The icons it can ask for.
    pub icons: Vec<String>,
    /// Where it has the default of each property that has one.
    defaults: Vec<(String, (usize, usize))>,
    /// The texts that are a property and nothing else, by the places of their elements.
    said: Vec<(usize, String)>,
}

/// Reads code on a stack of its own: a stranger's can be nested deep.
fn apart<T: Send>(code: &str, f: impl FnOnce() -> Result<T, Problem> + Send) -> Result<T, Problem> {
    let failed = || Problem::new(code, 0, "The code could not be read.");
    kalka_here::thread::scope(|s| kalka_here::thread::Builder::new().name("component-code".into()).stack_size(32 << 20).spawn_scoped(s, f).map_err(|_| failed())?.join().map_err(|_| failed())?)
}

/// What code says of the component it is. It is read, and not run.
pub fn about(code: &str) -> Result<About, Problem> {
    apart(code, || {
        let mut r = Reader::new(code);
        let steps = r.program()?;
        let mut out = About { icons: icons_named(code), ..About::default() };
        let made: HashSet<&str> = steps.iter().filter_map(|s| if let Step::Let(Pattern::Name(n), Node { is: Expr::Function(_), .. }) = s { Some(&**n) } else { None }).collect();
        for s in &steps {
            s.walk(&mut |n| {
                if let Expr::Element(e) = &n.is
                    && e.tag.starts_with(|c: char| c.is_uppercase())
                    && !made.contains(&*e.tag)
                    && !is_layer(&e.tag)
                    && out.uses.iter().all(|u| u.0 != *e.tag)
                {
                    out.uses.push((e.tag.to_string(), n.at))
                }
                true
            })
        }
        let Some((name, f)) = component_in(&steps) else { return Ok(out) };
        out.name = name.map(|n| n.to_string()).unwrap_or_default();
        let Some(first) = f.params.first() else { return Ok(out) };
        let sort = f.takes.as_ref().map(|s| known(s, &r.sorts));
        let types: &[(Rc<str>, Sort)] = if let Some(Sort::Members(m)) = sort { m } else { &[] };
        let sort_of = |n: &str| types.iter().find(|t| &*t.0 == n).map(|t| known(&t.1, &r.sorts));
        let Pattern::Object(members, _) = &first.to else {
            // `function Button(props: Props)`: only the types say what there is.
            out.properties = types.iter().filter_map(|(n, s)| property(n, Some(known(s, &r.sorts)), None, &Use::default())).collect();
            return Ok(out);
        };
        for (n, p) in members {
            let Pattern::Name(local) = &p.to else { continue };
            let used = Use::of(f, local, &steps);
            let Some(new) = property(n, sort_of(n), p.or.as_ref(), &used) else { continue };
            if p.or.is_some() {
                out.defaults.push((n.to_string(), p.or_at))
            }
            if new.kind == PropertyKind::Text {
                out.said.extend(used.said.iter().map(|at| (*at, n.to_string())))
            }
            out.properties.push(new)
        }
        Ok(out)
    })
}

fn known<'a>(s: &'a Sort, all: &'a [(Rc<str>, Sort)]) -> &'a Sort {
    let mut at = s;
    for _ in 0..8 {
        match at {
            Sort::Named(n) => match all.iter().find(|x| x.0 == *n) {
                Some(x) => at = &x.1,
                None => return &Sort::Other,
            },
            _ => return at,
        }
    }
    &Sort::Other
}
pub(crate) fn is_layer(tag: &str) -> bool {
    const ALL: [&str; 17] = ["Frame", "View", "Text", "Rectangle", "Rect", "Ellipse", "Line", "Star", "Polygon", "Group", "Section", "Component", "ComponentSet", "Instance", "Icon", "Vector", "Fragment"];
    ALL.contains(&tag) || tag.contains('.')
}

/// What a function does with one of its parameters.
#[derive(Default)]
struct Use {
    /// The words it is looked up by or compared with.
    words: Vec<String>,
    /// It decides whether something is so.
    asks: bool,
    said: Vec<usize>,
}
impl Use {
    fn of(f: &Function, name: &str, steps: &[Step]) -> Use {
        let mut out = Use::default();
        let is = |n: &Node| matches!(&n.is, Expr::Name(x) if **x == *name);
        // The objects that names stand for, in the module and in the function.
        let mut tables: HashMap<&str, Vec<String>> = HashMap::new();
        let table = |all: &'_ [Step]| -> Vec<(String, Vec<String>)> {
            all.iter()
                .filter_map(|s| match s {
                    Step::Let(Pattern::Name(n), Node { is: Expr::Object(m), .. }) => Some((n.to_string(), keys(m))),
                    _ => None,
                })
                .collect()
        };
        let mut known = table(steps);
        if let crate::syntax::Body::Block(b) = &f.body {
            known.extend(table(b))
        }
        for (n, k) in &known {
            tables.insert(n, k.clone());
        }
        let mut words: Vec<String> = vec![];
        let mut add = |w: String| {
            if !words.contains(&w) {
                words.push(w)
            }
        };
        f.walk(&mut |n| {
            match &n.is {
                Expr::Index { of, by, .. } if is(by) => match &of.is {
                    Expr::Object(m) => keys(m).into_iter().for_each(&mut add),
                    Expr::Name(t) => tables.get(&**t).into_iter().flatten().cloned().for_each(&mut add),
                    _ => {}
                },
                Expr::Two(Op::Same | Op::Differs, a, b) => match (&a.is, &b.is) {
                    (_, Expr::Str(s)) if is(a) => add(s.to_string()),
                    (Expr::Str(s), _) if is(b) => add(s.to_string()),
                    _ => {}
                },
                Expr::Two(Op::And, a, _) if is(a) => out.asks = true,
                Expr::If(a, ..) | Expr::Not(a) if is(a) => out.asks = true,
                Expr::Element(e) => {
                    if let [one] = &e.kids[..]
                        && !one.spread
                        && is(&one.node)
                        && (matches!(&*e.tag, "Text" | "text" | "span" | "p") || e.tag.len() == 2 && e.tag.starts_with('h'))
                    {
                        out.said.push(n.at)
                    }
                }
                // A function in it can have a parameter by the same name.
                Expr::Function(g) => return !g.params.iter().any(|p| names(&p.to).contains(&name)),
                _ => {}
            }
            true
        });
        out.words = words;
        out
    }
}
fn names(p: &Pattern) -> Vec<&str> {
    match p {
        Pattern::Name(n) => vec![n],
        Pattern::Object(m, rest) => m.iter().flat_map(|x| names(&x.1.to)).chain(rest.as_deref()).collect(),
        Pattern::List(l, rest) => l.iter().flatten().flat_map(|x| names(&x.to)).chain(rest.as_deref()).collect(),
    }
}
fn keys(m: &[(crate::syntax::Key, Node)]) -> Vec<String> {
    m.iter().filter_map(|x| if let crate::syntax::Key::Name(n) = &x.0 { Some(n.to_string()) } else { None }).collect()
}

fn property(name: &str, sort: Option<&Sort>, default: Option<&Node>, used: &Use) -> Option<Property> {
    let acts = name.strip_prefix("on").is_some_and(|r| r.starts_with(|c: char| c.is_ascii_uppercase()));
    if sort == Some(&Sort::Work) || acts || matches!(name, "key" | "ref" | "className" | "style") {
        return None;
    }
    let is_color = |s: &str| Rgba::parse(s).is_some() && !s.trim().is_empty();
    let first = match default.map(|n| &n.is) {
        Some(Expr::Str(s)) => Some(s.to_string()),
        Some(Expr::Num(n)) => Some(crate::run::shown(*n)),
        Some(Expr::Minus(n)) => if let Expr::Num(n) = n.is { Some(crate::run::shown(-n)) } else { None },
        Some(Expr::Bool(b)) => Some(b.to_string()),
        _ => None,
    };
    let plain = |kind, or: &str| (kind, first.clone().unwrap_or_else(|| or.into()), vec![]);
    let choice = |mut all: Vec<String>| {
        if let Some(f) = first.clone().filter(|f| !all.contains(f)) {
            all.insert(0, f)
        }
        (PropertyKind::Choice, first.clone().unwrap_or_default(), all)
    };
    let text = |s: &str| plain(if is_color(s) { PropertyKind::Color } else { PropertyKind::Text }, "");
    let (kind, default, options) = match (sort, default.map(|n| &n.is)) {
        (Some(Sort::One(all)), _) => choice(all.clone()),
        (Some(Sort::Layers), _) => (PropertyKind::Slot, String::new(), vec![]),
        (Some(Sort::Number), _) => plain(PropertyKind::Number, ""),
        (Some(Sort::Flag), _) => plain(PropertyKind::Boolean, "false"),
        (Some(Sort::Text), d) => text(if let Some(Expr::Str(s)) = d { s } else { "" }),
        (Some(Sort::Members(_)), _) => return None,
        (_, Some(Expr::Bool(_))) => plain(PropertyKind::Boolean, "false"),
        (_, Some(Expr::Num(_) | Expr::Minus(_))) => plain(PropertyKind::Number, ""),
        (_, Some(Expr::Str(s))) if used.words.is_empty() => text(s),
        (_, Some(Expr::Str(_))) => choice(used.words.clone()),
        (_, Some(Expr::Element(_))) => (PropertyKind::Slot, String::new(), vec![]),
        // Lists and objects are for code to give.
        (_, Some(Expr::List(_) | Expr::Object(_) | Expr::Function(_))) => return None,
        (_, _) if name == "children" => (PropertyKind::Slot, String::new(), vec![]),
        (_, _) if !used.words.is_empty() => choice(used.words.clone()),
        (_, _) if used.asks && used.said.is_empty() => plain(PropertyKind::Boolean, "false"),
        _ => plain(PropertyKind::Text, ""),
    };
    Some(code_property(kind, name, &default, options))
}

/// The icons that some code names: any text in it such as `lucide:heart`.
fn icons_named(code: &str) -> Vec<String> {
    let mut out: Vec<String> = vec![];
    for s in code.split(['"', '\'', '`']) {
        let part = |s: &str| !s.is_empty() && s.bytes().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == b'-');
        if s.len() < 80 && s.split_once(':').is_some_and(|(a, b)| part(a) && part(b) && a.starts_with(|c: char| c.is_ascii_lowercase()) && b.starts_with(|c: char| c.is_ascii_lowercase())) && !out.iter().any(|o| o == s) {
            out.push(s.into())
        }
    }
    out
}

/// The same code with another default for a property, when it has one written there.
pub fn with_default(code: &str, property: &str, value: &str) -> Option<String> {
    let a = about(code).ok()?;
    let p = a.properties.iter().find(|p| p.name == property)?;
    let new = match p.kind {
        PropertyKind::Number => crate::run::shown(value.trim().parse::<f64>().ok().filter(|n| n.is_finite())?),
        PropertyKind::Boolean => (value == "true").to_string(),
        PropertyKind::Text | PropertyKind::Color | PropertyKind::Choice => Json::from(value).to_string(),
        _ => return None,
    };
    if let Some((_, (from, to))) = a.defaults.iter().find(|d| d.0 == property) {
        return Some(format!("{}{new}{}", code.get(..*from)?, code.get(*to..)?));
    }
    // It has none yet: right after its name among the parameters.
    let at = apart(code, || {
        let steps = Reader::new(code).program()?;
        let from = component_in(&steps).map(|(n, _)| n.and_then(|n| code.find(&format!("function {n}")).or_else(|| code.find(&format!("{n} =")))).unwrap_or(0)).unwrap_or(0);
        Ok(place_of(code, from, property))
    });
    let at = at.ok()??;
    let out = format!("{} = {new}{}", &code[..at], &code[at..]);
    about(&out).ok().filter(|b| b.properties.iter().any(|q| q.name == property && q.default == value)).map(|_| out)
}
/// Where a word ends, the first time it stands alone after a place.
fn place_of(code: &str, from: usize, word: &str) -> Option<usize> {
    let b = code.as_bytes();
    let mut at = from;
    while let Some(i) = code.get(at..)?.find(word) {
        let (a, z) = (at + i, at + i + word.len());
        if !b.get(z).is_some_and(|c| is_name(*c, false)) && !(a > 0 && is_name(b[a - 1], false)) {
            return Some(z);
        }
        at = z
    }
    None
}

// ---- drawing

/// The parts of the real document, for code drawn in one of its own.
struct Real<'a> {
    d: &'a Doc,
    find: &'a dyn Fn(&str) -> Option<Id>,
}
impl Parts for Real<'_> {
    fn component(&self, _: &Doc, of: &str) -> Option<Id> {
        (self.find)(of).or_else(|| self.d.by_kalka_id(of).filter(|c| kalka_parts::is_component(self.d, *c)))
    }
    /// Only says which instance there is: the document makes it.
    fn instance(&self, d: &mut Doc, mut of: Id, given: &[(String, String)]) -> Option<Id> {
        let mut values = Members::new();
        for (name, value) in given {
            let Some(p) = kalka_parts::properties(self.d, of).into_iter().find(|p| p.name == *name || p.id == *name) else { continue };
            match p.kind {
                PropertyKind::Variant => of = kalka_parts::variant_like(self.d, of, &p.name, value).unwrap_or(of),
                PropertyKind::Swap => {
                    if let Some(c) = self.component(d, value) {
                        values.insert(p.id, self.d.attr(c, name::KALKA_ID).into());
                    }
                }
                PropertyKind::Slot | PropertyKind::Other(_) => {}
                _ => drop(values.insert(p.id, value.as_str().into())),
            }
        }
        let new = d.create("div");
        props::set(d, new, [(OF, Some(of.into())), (GIVES, Some(Json::Object(values)))]);
        Some(new)
    }
}
const OF: &str = "of";
const GIVES: &str = "gives";

fn given(p: &Property, value: &str) -> Option<Given> {
    Some(match p.kind {
        PropertyKind::Number => Given::Number(value.trim().parse().ok().filter(|n: &f64| n.is_finite())?),
        PropertyKind::Boolean => Given::Flag(value == "true"),
        PropertyKind::Slot => Given::Slot(p.id.clone()),
        _ => Given::Text(value.into()),
    })
}

/// Runs the code of a component with some values.
fn sketch(d: &Doc, asked: &Asked) -> Result<Sketch, String> {
    sketch_of(d, asked).map_err(|p| p.why)
}
fn sketch_of(d: &Doc, asked: &Asked) -> Result<Sketch, Problem> {
    sketch_at(d, asked).map(|s| s.0)
}
/// The same, with where the element of each layer begins, by its key.
pub(crate) fn sketch_at(d: &Doc, asked: &Asked) -> Result<(Sketch, HashMap<String, usize>), Problem> {
    let code = asked.code;
    let about = about(code)?;
    let tokens: Vec<Token> = Document.variables(d);
    let mut values: Vec<(String, Given)> = asked.given.iter().filter(|(p, _)| p.kind != PropertyKind::Slot).filter_map(|(p, v)| Some((p.name.clone(), given(p, v)?))).collect();
    values.extend(about.properties.iter().filter(|p| p.kind == PropertyKind::Slot).filter_map(|p| Some((p.name.clone(), given(p, "")?))));
    let mut to = read_component(code, &tokens, &values)?;
    let [root] = to.roots[..] else { return Err(Problem::new(code, 0, "A component returns one layer: put them all in a Frame.")) };
    if let Some(l) = to.layers.iter().enumerate().find(|(i, l)| matches!(l.kind, "component" | "component-set") && *i != root || l.control.is_some()).map(|x| x.1) {
        return Err(Problem::new(code, l.at, "A component cannot be made in another one."));
    }
    let top = &mut to.layers[root];
    if top.is_text() || top.tag == "svg" || top.kind == "instance" {
        return Err(Problem::new(code, top.at, "A component returns a Frame, with the rest in it."));
    }
    top.kind = "";
    let have: Vec<(String, String)> = asked.icons.iter().filter_map(|(n, s)| Some((n.clone(), s.as_str()?.to_string()))).collect();
    to.dress(&have);
    // An icon that is not there yet keeps its place.
    for l in to.layers.iter_mut().filter(|l| l.tag == "svg" && l.words.is_empty()) {
        l.words = "<svg viewBox=\"0 0 24 24\"></svg>".into()
    }

    let mut own = Doc::new();
    let (body, _) = own.read_page("<html><body></body></html>");
    own.read_in_page(Page { id: "code".into(), name: String::new(), file: String::new(), body, head: String::new(), internal: false });
    let real = Real { d, find: asked.find };
    if let Some((of, at)) = crate::missing(&own, &real, &to).into_iter().next() {
        return Err(Problem::new(code, at, format!("There is no component `{of}`.")));
    }
    own.begin("Draw");
    let (drawn, why) = draw(&mut own, &real, &Drawn::default(), to, Spot { parent: body, before: NONE, x: 0.0, y: 0.0 });
    own.commit();
    if let Some((why, at)) = why {
        return Err(Problem::new(code, at, why));
    }
    let mut w = Sketcher { d: &own, drawn: &drawn, places: places(code), about: &about, at: HashMap::new() };
    let s = w.layer(root, String::new()).ok_or_else(|| Problem::new(code, 0, "There is no layer in the code."))?;
    Ok((s, w.at))
}

/// What each element of the code is called there, and how many before it are called the same.
fn places(code: &str) -> HashMap<usize, String> {
    let mut r = Reader::new(code);
    // It was read before.
    let _ = r.program();
    let mut starts: Vec<usize> = r.spans.iter().map(|s| s.0).collect();
    starts.sort_unstable();
    starts.dedup();
    let mut seen: HashMap<&str, usize> = HashMap::new();
    let mut out = HashMap::new();
    for at in starts {
        let rest = &code[at + 1..];
        let tag = &rest[..rest.bytes().position(|c| !is_name(c, false) && c != b'.').unwrap_or(rest.len())];
        let n = seen.entry(tag).or_default();
        *n += 1;
        out.insert(at, if *n == 1 { tag.to_string() } else { format!("{tag}{n}") });
    }
    out
}

struct Sketcher<'a> {
    d: &'a Doc,
    drawn: &'a Drawn,
    places: HashMap<usize, String>,
    about: &'a About,
    at: HashMap<String, usize>,
}
impl Sketcher<'_> {
    fn layer(&mut self, me: usize, key: String) -> Option<Sketch> {
        let l: &Layer = &self.drawn.drawing.layers[me];
        let id = self.drawn.nodes[me]?;
        self.at.insert(key.clone(), l.at);
        let mut fields = props::read(self.d, id);
        let of = fields.remove(OF).and_then(|v| v.as_u64()).map(|v| v as Id);
        let given = match fields.remove(GIVES) {
            Some(Json::Object(m)) => m.into_iter().filter_map(|(k, v)| Some((k, v.as_str()?.to_string()))).collect(),
            _ => vec![],
        };
        if let Some((_, p)) = self.about.said.iter().find(|s| s.0 == l.at).filter(|_| l.is_text()) {
            fields.insert("componentPropertyReferences".into(), json!([{ "field": "TEXT", "propertyId": format!("code:{p}") }]));
        }
        let mut attrs: Vec<_> = self.d.node(id).attrs().iter().filter(|a| !matches!(a.name, name::KALKA_ID | name::KALKA_PROPS)).map(|a| (a.name, a.value.to_string())).collect();
        if key.is_empty() {
            attrs.retain(|a| a.0 != name::KALKA_TYPE)
        }
        let holds = if l.tag == "svg" {
            Holds::Drawing(self.d.outer_html(id))
        } else if l.is_text() && l.kids.is_empty() {
            Holds::Words(self.d.text_of(id))
        } else {
            let mut seen: HashMap<String, usize> = HashMap::new();
            let mut all = vec![];
            for k in l.kids.clone() {
                let at = self.drawn.drawing.layers[k].at;
                let place = if self.drawn.drawing.layers[k].fields.iter().any(|f| f.1.to_string().contains("SLOT_CONTENT")) { "slot".into() } else { self.places.get(&at).cloned().unwrap_or_else(|| "words".into()) };
                let n = seen.entry(place.clone()).or_default();
                *n += 1;
                let own = if *n == 1 { place } else { format!("{place}:{n}") };
                let key = if key.is_empty() { own } else { format!("{key}/{own}") };
                all.extend(self.layer(k, key))
            }
            Holds::Layers(all)
        };
        Some(Sketch { tag: self.d.node(id).tag().into(), key, attrs, fields, holds, of, given })
    }
}

// ---- giving a component its code

/// The drawings of icons that a document has already, for `set_code`.
pub type Icons<'a> = &'a [(String, String)];

/// Makes a component what some code draws. Nothing changes when the code is wrong.
pub fn set_code(d: &mut Doc, component: Id, code: &str, icons: Icons) -> Result<About, Problem> {
    let wrong = |at: usize, why: String| Err(Problem::new(code, at, why));
    if !kalka_parts::is_component(d, component) || kalka_parts::set_of(d, component).is_some() {
        return wrong(0, "Only a component that is not a variant can have code.".into());
    }
    let mut a = about(code)?;
    let mut uses = vec![];
    for (name, at) in &a.uses {
        let Some(c) = Document.component(d, name) else { return wrong(*at, format!("There is no component `{name}`.")) };
        if c == component || !kalka_parts::can_hold(d, component, c) {
            return wrong(*at, format!("`{name}` holds this component: it cannot be in it."));
        }
        uses.push((name.clone(), c))
    }
    // Those it had before are known still.
    let mut have: Members = match props::member(d, component, "componentCodeIcons") {
        Some(Json::Object(m)) => m,
        _ => Members::new(),
    };
    have.extend(icons.iter().map(|(n, s)| (n.clone(), Json::from(s.as_str()))));
    have.retain(|n, _| a.icons.contains(n));
    let find = |n: &str| uses.iter().find(|u| u.0 == n).map(|u| u.1);
    sketch_of(d, &Asked { code, given: &[], find: &find, icons: have.clone() })?;
    // Each choice has to draw something too: better to hear of it now than on an instance.
    for p in a.properties.iter().filter(|p| p.kind == PropertyKind::Choice) {
        for o in &p.options {
            if let Err(e) = sketch_of(d, &Asked { code, given: &[(p.clone(), o.clone())], find: &find, icons: have.clone() }) {
                return Err(Problem { why: format!("With {} \"{o}\": {}", p.name, e.why), ..e });
            }
        }
    }
    put_code(d, component, Some(code), &a.properties, &uses, have);
    a.uses.clear();
    Ok(a)
}

/// The components that code is made of. None when one is not there.
pub(crate) fn find_uses(a: &About, find: &dyn Fn(&str) -> Option<Id>) -> Option<Vec<(String, Id)>> {
    a.uses.iter().map(|(n, _)| Some((n.clone(), find(n)?))).collect()
}

/// Has code draw a component from now on, as it is now. What its instances changed stays theirs.
pub fn from_layers(d: &mut Doc, component: Id) -> Result<(), Problem> {
    let wrong = |why: String| Problem::new("", 0, why);
    if !kalka_parts::is_component(d, component) || kalka_parts::set_of(d, component).is_some() || kalka_parts::code::is_coded(d, component) {
        return Err(wrong("Only a component that is not a variant can have code.".into()));
    }
    let (code, ids) = crate::back::code_for(d, component).map_err(|w| wrong(w.into()))?;
    let icons = crate::icons_in(d, [component]);
    let find = |n: &str| Document.component(d, n);
    let all: Members = icons.iter().map(|(n, s)| (n.clone(), Json::from(s.as_str()))).collect();
    let s = sketch_of(d, &Asked { code: &code, given: &[], find: &find, icons: all })?;
    let mut keys = vec![];
    crate::back::pair(d, component, &s, &mut keys);
    let own = !d.is_editing();
    if own {
        d.begin("Turn into code")
    }
    kalka_parts::code::adopt(d, component, &keys, &ids);
    let done = set_code(d, component, &code, &icons);
    if own {
        if done.is_ok() { d.commit() } else { d.cancel() }
    }
    done.map(|_| ())
}

/// Gives a component that code draws what one of its instances changed, in its code; its other instances follow.
/// What the code cannot say stays the instance's own. `false` when there was nothing it could say.
pub fn push(d: &mut Doc, instance: Id) -> bool {
    let Some(c) = kalka_parts::component_of(d, instance).filter(|c| kalka_parts::is_instance(d, instance) && !kalka_parts::is_borrowed(d, *c)) else { return false };
    let Some(code) = kalka_parts::code::code_of(d, c) else { return false };
    let given: Vec<(Property, String)> = kalka_parts::defined(d, c).into_iter().filter_map(|p| Some((kalka_parts::given_to(d, instance, &p)?, p))).map(|(v, p)| (p, v)).collect();
    let icons = match props::member(d, c, "componentCodeIcons") {
        Some(Json::Object(m)) => m,
        _ => Members::new(),
    };
    let Ok(a) = about(&code) else { return false };
    let uses: Vec<(String, Id)> = a.uses.iter().filter_map(|(n, _)| Some((n.clone(), Document.component(d, n)?))).collect();
    let find = |n: &str| uses.iter().find(|u| u.0 == n).map(|u| u.1);
    let own = !d.is_editing();
    if own {
        d.begin("Push changes to component")
    }
    let taken = crate::back::take_copy(d, instance, &Asked { code: &code, given: &given, find: &find, icons });
    let done = taken.is_some_and(|(code, whole)| {
        if set_code(d, c, &code, &[]).is_err() {
            return false;
        }
        let said: Vec<String> = whole.iter().map(|i| d.attr(*i, name::KALKA_ID).to_string()).collect();
        let kept: Vec<_> = kalka_parts::overrides(d, instance).into_iter().filter(|o| !said.contains(&o.node) || !kalka_parts::is_look(d, instance, o)).collect();
        kalka_parts::set_overrides(d, instance, &kept);
        true
    });
    if own {
        if done { d.commit() } else { d.cancel() }
    }
    done
}

/// The layer of a component that the element beginning at a place of its code draws.
pub fn layer_at(d: &Doc, component: Id, code: &str, at: usize) -> Option<Id> {
    let place = places(code).remove(&at)?;
    let is = |k: &str| {
        let last = k.rsplit('/').next().unwrap_or(k);
        last == place || last.strip_prefix(&place).is_some_and(|r| r.starts_with(':'))
    };
    let all = kalka_parts::code::places(d, component);
    all.iter().filter(|(k, _)| is(k)).min().map(|x| *x.1).or_else(|| (tag_of_root(code) == Some(at)).then_some(component))
}
/// Where the outermost element of the component begins.
fn tag_of_root(code: &str) -> Option<usize> {
    read_component(code, &[], &[]).ok().and_then(|to| Some(to.layers[*to.roots.first()?].at))
}

/// Makes a component from code, right on a page or in a layer. The caller gives it its place.
pub fn make(d: &mut Doc, parent: Id, code: &str, icons: Icons) -> Result<Id, Problem> {
    let a = about(code)?;
    let own = !d.is_editing();
    if own {
        d.begin("Create component")
    }
    let id = d.create("div");
    let new = d.fresh_id();
    d.set_attr(id, name::KALKA_ID, &new);
    d.set_attr(id, name::KALKA_TYPE, "component");
    d.set_attr(id, name::KALKA_NAME, if a.name.is_empty() { "Component" } else { &a.name });
    d.insert(id, parent, NONE);
    let done = set_code(d, id, code, icons);
    if done.is_err() {
        d.remove(id)
    }
    if own {
        if done.is_ok() { d.commit() } else { d.cancel() }
    }
    done.map(|_| id)
}

/// Why an instance does not show what it is given: its code fails with these values.
pub fn why_not(d: &Doc, instance: Id) -> Option<Problem> {
    let c = kalka_parts::component_of(d, instance)?;
    let code = kalka_parts::code::code_of(d, c)?;
    let given: Vec<(Property, String)> = kalka_parts::defined(d, c).into_iter().filter_map(|p| Some((kalka_parts::given_to(d, instance, &p)?, p))).map(|(v, p)| (p, v)).collect();
    sketch_of(d, &Asked { code: &code, given: &given, find: &|n| Document.component(d, n), icons: Members::new() }).err()
}

/// Where a problem is, for a person.
pub fn told(p: &Problem) -> String {
    format!("Line {}: {}", p.line, p.why)
}
