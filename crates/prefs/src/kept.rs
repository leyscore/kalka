// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! Values that go to JSON and come back.
use serde_json::Value;
use std::collections::BTreeMap;

/// Something kept in the settings. What is not as expected reads as `None`: the setting then has its
/// usual value, and the others are not lost with it.
pub trait Kept: Sized {
    fn read(v: &Value) -> Option<Self>;
    fn write(&self) -> Value;
}

macro_rules! plain {
    ($($t:ty: $v:ident => $read:expr;)*) => {$(
        impl Kept for $t {
            fn read($v: &Value) -> Option<$t> {
                $read
            }
            fn write(&self) -> Value {
                self.clone().into()
            }
        }
    )*};
}
plain! {
    bool: v => v.as_bool();
    String: v => v.as_str().map(Into::into);
    u32: v => v.as_u64()?.try_into().ok();
    i64: v => v.as_i64();
    f32: v => v.as_f64().map(|v| v as f32).filter(|v| v.is_finite());
}

/// One that cannot be read is left out.
impl<T: Kept> Kept for Vec<T> {
    fn read(v: &Value) -> Option<Self> {
        Some(v.as_array()?.iter().filter_map(T::read).collect())
    }
    fn write(&self) -> Value {
        self.iter().map(T::write).collect()
    }
}
impl<T: Kept> Kept for BTreeMap<String, T> {
    fn read(v: &Value) -> Option<Self> {
        Some(v.as_object()?.iter().filter_map(|(k, v)| Some((k.clone(), T::read(v)?))).collect())
    }
    fn write(&self) -> Value {
        Value::Object(self.iter().map(|(k, v)| (k.clone(), v.write())).collect())
    }
}

/// A struct kept as an object. Each field says its value when nothing was kept.
macro_rules! kept {
    ($(#[$doc:meta])* pub struct $name:ident { $($(#[$fdoc:meta])* pub $f:ident: $t:ty = $usual:expr,)* }) => {
        $(#[$doc])*
        #[derive(Clone, PartialEq, Debug)]
        pub struct $name { $($(#[$fdoc])* pub $f: $t,)* }
        impl Default for $name {
            fn default() -> $name {
                $name { $($f: $usual,)* }
            }
        }
        impl $name {
            pub(crate) fn from_map(m: &Map<String, Value>) -> $name {
                $name { $($f: m.get(stringify!($f)).and_then(<$t>::read).unwrap_or_else(|| $usual),)* }
            }
        }
        impl Kept for $name {
            fn read(v: &Value) -> Option<$name> {
                v.as_object().map($name::from_map)
            }
            fn write(&self) -> Value {
                let mut m = Map::new();
                $(m.insert(stringify!($f).into(), self.$f.write());)*
                Value::Object(m)
            }
        }
    };
}
/// A choice kept as a word. The first one is the usual one.
macro_rules! words {
    ($(#[$doc:meta])* pub enum $name:ident { $(#[$fdoc:meta])* $first:ident = $fw:literal, $($(#[$vdoc:meta])* $v:ident = $w:literal,)* }) => {
        $(#[$doc])*
        #[derive(Clone, Copy, PartialEq, Eq, Hash, Debug, Default)]
        pub enum $name { $(#[$fdoc])* #[default] $first, $($(#[$vdoc])* $v,)* }
        impl $name {
            /// As it is written in the settings.
            pub fn word(self) -> &'static str {
                match self {
                    $name::$first => $fw,
                    $($name::$v => $w,)*
                }
            }
        }
        impl Kept for $name {
            fn read(v: &Value) -> Option<$name> {
                match v.as_str()? {
                    $fw => Some($name::$first),
                    $($w => Some($name::$v),)*
                    _ => None,
                }
            }
            fn write(&self) -> Value {
                self.word().into()
            }
        }
    };
}
pub(crate) use {kept, words};
