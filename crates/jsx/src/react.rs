// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! React code as the elements it draws, whatever they are: code made for a page and not for Kalka, where a
//! `<div>` has a `style` and no props of a design. It runs in the same closed box as design JSX.
use crate::run::{Made, Run, Runner, Value};
use crate::syntax::{Problem, Reader};

/// An element of a page. A component that the code uses without having it keeps its name, `MeshGradient`.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Tag {
    pub name: String,
    pub props: Vec<(String, Prop)>,
    pub kids: Vec<Kid>,
}
#[derive(Clone, Debug, PartialEq)]
pub enum Kid {
    Tag(Tag),
    Words(String),
}
/// What a prop is worth. Functions are left out: nothing here answers a click.
#[derive(Clone, Debug, PartialEq)]
pub enum Prop {
    Words(String),
    Number(f64),
    Flag(bool),
    List(Vec<Prop>),
    Group(Vec<(String, Prop)>),
}

impl Tag {
    pub fn prop(&self, name: &str) -> Option<&Prop> {
        self.props.iter().find(|p| p.0 == name).map(|p| &p.1)
    }
}
impl Prop {
    pub fn words(&self) -> Option<&str> {
        if let Prop::Words(s) = self { Some(s) } else { None }
    }
    pub fn number(&self) -> Option<f64> {
        if let Prop::Number(n) = self { Some(*n) } else { None }
    }
}

/// How deep elements can stand in one another.
const DEEPEST: usize = 120;

/// What React code draws.
pub fn elements(code: &str) -> Result<Vec<Kid>, Problem> {
    // On a stack of its own, as for design JSX: the limits of the box always come before its end.
    kalka_here::thread::scope(|s| {
        let work = kalka_here::thread::Builder::new().name("react".into()).stack_size(32 << 20).spawn_scoped(s, || {
            let steps = Reader::new(code).program()?;
            let mut r = Runner::new(code, &[]);
            let shown = r.program(&steps)?;
            let mut out = vec![];
            add(&mut r, &shown, 0, &mut out)?;
            Ok(out)
        });
        let failed = || Problem::new(code, 0, "The code could not be read.");
        work.map_err(|_| failed())?.join().map_err(|_| failed())?
    })
}

fn add(r: &mut Runner, kids: &[Value], deep: usize, out: &mut Vec<Kid>) -> Run<()> {
    if deep > DEEPEST {
        return r.wrong("Elements are nested too deep.");
    }
    for k in kids {
        r.count(1)?;
        match k {
            Value::Element(e) if e.is.tag.is_empty() => add(r, &e.is.kids, deep + 1, out)?,
            Value::Element(e) => out.push(Kid::Tag(tag(r, &e.is, deep)?)),
            Value::List(l) => add(r, &l.is, deep + 1, out)?,
            Value::Str(_) | Value::Num(_) => match (k.text(), out.last_mut()) {
                (s, Some(Kid::Words(w))) => w.push_str(&s),
                (s, _) => out.push(Kid::Words(s)),
            },
            // React draws none of these.
            Value::Undefined | Value::Null | Value::Bool(_) | Value::Object(_) | Value::Function(..) | Value::Known(_) => {}
        }
    }
    Ok(())
}
fn tag(r: &mut Runner, made: &Made, deep: usize) -> Run<Tag> {
    let mut t = Tag { name: made.tag.to_string(), ..Tag::default() };
    for (name, v) in &made.props {
        if &**name == "children" {
            add(r, std::slice::from_ref(v), deep + 1, &mut t.kids)?
        } else if let Some(p) = prop(r, v)? {
            t.props.push((name.to_string(), p))
        }
    }
    add(r, &made.kids, deep + 1, &mut t.kids)?;
    Ok(t)
}
fn prop(r: &mut Runner, v: &Value) -> Run<Option<Prop>> {
    // A value used in many places is written out in each: the same count that ends a loop ends this.
    r.count(1)?;
    Ok(Some(match v {
        Value::Str(s) => Prop::Words(s.to_string()),
        Value::Num(n) if n.is_finite() => Prop::Number(*n),
        Value::Bool(b) => Prop::Flag(*b),
        Value::List(l) => {
            let mut all = vec![];
            for v in &l.is {
                all.extend(prop(r, v)?)
            }
            Prop::List(all)
        }
        Value::Object(o) => {
            let mut all = vec![];
            for (k, v) in &o.is {
                if let Some(p) = prop(r, v)? {
                    all.push((k.to_string(), p))
                }
            }
            Prop::Group(all)
        }
        _ => return Ok(None),
    }))
}
