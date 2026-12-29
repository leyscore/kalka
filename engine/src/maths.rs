//! The same maths on every system. The standard library asks the system for sines, powers and
//! logarithms, and their last digit changes between Linux, macOS and Windows.

pub trait Maths: Sized {
    fn sin_(self) -> Self;
    fn cos_(self) -> Self;
    fn tan_(self) -> Self;
    fn asin_(self) -> Self;
    fn acos_(self) -> Self;
    fn atan_(self) -> Self;
    fn atan2_(self, x: Self) -> Self;
    fn exp_(self) -> Self;
    fn ln_(self) -> Self;
    fn log2_(self) -> Self;
    fn log10_(self) -> Self;
    fn cbrt_(self) -> Self;
    fn powf_(self, p: Self) -> Self;
    fn hypot_(self, o: Self) -> Self;
    fn sin_cos_(self) -> (Self, Self);
}

macro_rules! maths {
    ($t:ty) => {
        impl Maths for $t {
            fn sin_(self) -> Self {
                libm::sin(self as f64) as $t
            }
            fn cos_(self) -> Self {
                libm::cos(self as f64) as $t
            }
            fn tan_(self) -> Self {
                libm::tan(self as f64) as $t
            }
            fn asin_(self) -> Self {
                libm::asin(self as f64) as $t
            }
            fn acos_(self) -> Self {
                libm::acos(self as f64) as $t
            }
            fn atan_(self) -> Self {
                libm::atan(self as f64) as $t
            }
            fn atan2_(self, x: Self) -> Self {
                libm::atan2(self as f64, x as f64) as $t
            }
            fn exp_(self) -> Self {
                libm::exp(self as f64) as $t
            }
            fn ln_(self) -> Self {
                libm::log(self as f64) as $t
            }
            fn log2_(self) -> Self {
                libm::log2(self as f64) as $t
            }
            fn log10_(self) -> Self {
                libm::log10(self as f64) as $t
            }
            fn cbrt_(self) -> Self {
                libm::cbrt(self as f64) as $t
            }
            fn powf_(self, p: Self) -> Self {
                libm::pow(self as f64, p as f64) as $t
            }
            fn hypot_(self, o: Self) -> Self {
                libm::hypot(self as f64, o as f64) as $t
            }
            fn sin_cos_(self) -> (Self, Self) {
                (self.sin_(), self.cos_())
            }
        }
    };
}

maths!(f32);
maths!(f64);
