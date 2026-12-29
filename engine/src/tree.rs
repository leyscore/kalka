//! Place of each box in the tree: its parent and its rank, kept up to date without going through everything again.
use crate::boxes::{B, K, row};
use crate::style::Style;
use std::rc::Rc;

#[derive(Default)]
struct Rank {
    /// Parent (number), its own style, child of a flex or a grid
    up: Option<(u64, Rc<Style>, bool)>,
    /// Rank: from the parent if `Tree::near`, otherwise from the root
    at: u32,
    /// Number of ranks it takes, itself included
    size: u32,
}
#[derive(Default)]
pub struct Tree {
    v: Vec<Rank>,
    near: bool,
}
fn at(t: &mut Vec<Rank>, id: u64) -> &mut Rank {
    let id = row(id);
    if t.len() <= id {
        t.resize_with(id + 1, Rank::default)
    }
    &mut t[id]
}
/// The children of a box in the order in which they are painted.
fn each(b: &B, mut f: impl FnMut(&B)) {
    if (b.st.display.is_flex() || b.st.display.is_grid()) && b.kids.iter().any(|k| k.st.order != 0) {
        let mut v: Vec<&B> = b.marker.iter().chain(b.kids.iter()).collect();
        v.sort_by_key(|k| if k.oof() { 0 } else { k.st.order });
        v.into_iter().for_each(f)
    } else {
        b.marker.iter().chain(b.kids.iter()).for_each(|k| f(k))
    }
}
impl Tree {
    /// `old` and `fresh`: the previous tree, and its new boxes, each after its parent.
    pub fn new(root: &B, old: Option<(Tree, &[B])>) -> Tree {
        if let Some((mut t, fresh)) = old {
            if t.near && fresh.iter().all(|b| b.wrap.is_empty()) {
                t.renew(root, fresh);
                return t;
            }
        }
        let mut t = Tree { v: vec![], near: true };
        let mut all = vec![];
        fn list(b: &B, v: &mut Vec<B>) -> bool {
            v.push(b.clone());
            b.wrap.is_empty() && b.kids.iter().chain(&b.marker).all(|k| list(k, v))
        }
        if list(root, &mut all) {
            t.renew(root, &all);
            return t;
        }
        t.near = false;
        fn go(b: &B, t: &mut Vec<Rank>) {
            let item = b.st.display.is_flex() || b.st.display.is_grid();
            for k in b.kids.iter().chain(b.marker.iter()) {
                at(t, k.id).up = Some((b.id, k.st.clone(), item && !matches!(k.k, K::Text(_))));
                for w in &k.wrap {
                    at(t, w.id).up.get_or_insert_with(|| (b.id, w.st.clone(), false));
                }
                if let Some(w) = k.wrap.last() {
                    at(t, k.id).up = Some((w.id, k.st.clone(), false))
                }
                go(k, t)
            }
        }
        fn rank(b: &B, t: &mut Vec<Rank>, n: &mut u32) {
            for id in b.wrap.iter().map(|w| w.id).chain([b.id]) {
                let r = at(t, id);
                if r.at == 0 {
                    *n += 1;
                    r.at = *n
                }
            }
            each(b, |k| rank(k, t, n));
            let r = at(t, b.id);
            r.size = *n + 1 - r.at
        }
        go(root, &mut t.v);
        rank(root, &mut t.v, &mut 0);
        t.top(root);
        t
    }
    fn renew(&mut self, root: &B, fresh: &[B]) {
        // Sizes first, from the leaves to the root
        for b in fresh.iter().rev() {
            let item = b.st.display.is_flex() || b.st.display.is_grid();
            let mut n = 1;
            each(b, |k| {
                let r = at(&mut self.v, k.id);
                r.up = Some((b.id, k.st.clone(), item && !matches!(k.k, K::Text(_))));
                r.at = n;
                n += r.size
            });
            at(&mut self.v, b.id).size = n
        }
        self.v[row(root.id)].at = 1;
        self.top(root)
    }
    /// The window is the parent of the root.
    fn top(&mut self, root: &B) {
        self.v[row(root.id)].up = Some((u64::MAX >> 1, root.st.clone(), false))
    }
    pub fn up(&self, id: u64) -> Option<&(u64, Rc<Style>, bool)> {
        self.v.get(row(id))?.up.as_ref()
    }
    /// First and last ranks of a box and of what it contains.
    pub fn rank(&self, id: u64) -> (u32, u32) {
        let Some(r) = self.v.get(row(id)).filter(|r| r.size > 0) else { return (0, 0) };
        let mut n = r.at;
        let mut u = r;
        while let Some(p) = u.up.as_ref().filter(|_| self.near).and_then(|p| self.v.get(row(p.0))) {
            n += p.at;
            u = p
        }
        (n, n + r.size - 1)
    }
}
