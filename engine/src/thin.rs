//! A list almost always empty: eight bytes as long as it is.
use std::ops::{Deref, DerefMut};
#[allow(clippy::box_collection)]
#[derive(Clone, Debug)]
pub struct Thin<T>(Option<Box<Vec<T>>>);
impl<T> Default for Thin<T> {
    fn default() -> Self {
        Thin(None)
    }
}
impl<T> Deref for Thin<T> {
    type Target = [T];
    fn deref(&self) -> &[T] {
        self.0.as_deref().map_or(&[], |v| v)
    }
}
impl<T> DerefMut for Thin<T> {
    fn deref_mut(&mut self) -> &mut [T] {
        self.0.as_deref_mut().map_or(&mut [], |v| v)
    }
}
impl<T> From<Vec<T>> for Thin<T> {
    fn from(v: Vec<T>) -> Self {
        Thin((!v.is_empty()).then(|| Box::new(v)))
    }
}
impl<T> Thin<T> {
    pub fn push(&mut self, x: T) {
        self.0.get_or_insert_default().push(x)
    }
    pub fn into_vec(self) -> Vec<T> {
        self.0.map_or(vec![], |v| *v)
    }
}
impl<T> Extend<T> for Thin<T> {
    fn extend<I: IntoIterator<Item = T>>(&mut self, i: I) {
        for x in i {
            self.push(x)
        }
    }
}
impl<T> IntoIterator for Thin<T> {
    type Item = T;
    type IntoIter = std::vec::IntoIter<T>;
    fn into_iter(self) -> Self::IntoIter {
        self.into_vec().into_iter()
    }
}
impl<'a, T> IntoIterator for &'a Thin<T> {
    type Item = &'a T;
    type IntoIter = std::slice::Iter<'a, T>;
    fn into_iter(self) -> Self::IntoIter {
        self.iter()
    }
}
/// A computation kept until it is given back.
pub struct Slot<T>(std::cell::RefCell<Option<std::rc::Rc<T>>>);
impl<T> Default for Slot<T> {
    fn default() -> Self {
        Slot(None.into())
    }
}
impl<T> Slot<T> {
    pub fn get_or_init(&self, f: impl FnOnce() -> std::rc::Rc<T>) -> std::rc::Rc<T> {
        if let Some(v) = &*self.0.borrow() {
            return v.clone();
        }
        let v = f();
        *self.0.borrow_mut() = Some(v.clone());
        v
    }
    pub fn clear(&self) {
        self.0.take();
    }
}
