// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
// The thirteen live backgrounds, ported from the fragment shaders of Paper Shaders (Copyright 2026 Paper, Apache
// License 2.0, see paper-shaders.LICENSE and paper-shaders.NOTICE) and changed: one shader for all, what moves worked
// out beforehand, only the settings Kalka gives.
struct Screen { size: vec2f, first: vec2f }
struct Ground {
  // From a physical pixel to pixels of the page from the middle of the layer, up being more.
  turn: vec4f,
  // Where that starts, then the preset and how many colours blend.
  start: vec4f,
  // Width, height, the shorter one, and how much of the page a pixel is.
  size: vec4f,
  // What is drawn on, in physical pixels: left, top, right, bottom.
  part: vec4f,
  radii: vec4f,
  // What the layers around cut, in physical pixels, and how round its corners are.
  cut: vec4f,
  // That roundness, opacity, time, how strong the whole beats.
  more: vec4f,
  p: vec4f,
  back: vec4f,
  c: array<vec4f, 11>,
  spots: array<vec4f, 24>,
  // How its colours are seen.
  seen: vec4f,
}
@group(0) @binding(0) var<uniform> screen: Screen;
@group(0) @binding(1) var<uniform> b: Ground;
@group(0) @binding(2) var table: texture_2d<f32>;

const PI = 3.14159265;
const TURN = 6.28318530;

struct Out { @builtin(position) pos: vec4f, @location(0) at: vec2f }

@vertex
fn vs(@builtin(vertex_index) i: u32) -> Out {
  let at = mix(b.part.xy, b.part.zw, vec2f(f32(i & 1u), f32(i >> 1u)));
  var o: Out;
  o.at = at;
  o.pos = vec4f((at - screen.first) / screen.size * vec2f(2.0, -2.0) + vec2f(-1.0, 1.0), 0.0, 1.0);
  return o;
}

fn pow_(a: f32, k: f32) -> f32 { return pow(max(a, 0.0), k); }
fn cut01(v: f32) -> f32 { return clamp(v, 0.0, 1.0); }
fn ease(a: f32, z: f32, v: f32) -> f32 {
  if (a >= z) { return select(1.0, 0.0, v < a); }
  let t = cut01((v - a) / (z - a));
  return t * t * (3.0 - 2.0 * t);
}
fn turned(p: vec2f, th: f32) -> vec2f {
  let s = sin(th);
  let c = cos(th);
  return vec2f(c * p.x - s * p.y, s * p.x + c * p.y);
}
fn atan_(y: f32, x: f32) -> f32 {
  // Not defined at the middle.
  return select(atan2(y, x), 0.0, x == 0.0 && y == 0.0);
}
fn hash11(v: f32) -> f32 {
  var p = fract(v * 0.3183099) + 0.1;
  p *= p + 19.19;
  return fract(p * p);
}
fn hash21(at: vec2f) -> f32 {
  let q = fract(at * vec2f(0.3183099, 0.3678794)) + 0.1;
  let d = dot(q, q + 19.19);
  return fract((q.x + d) * (q.y + d));
}

// Noise between whole points of a table that repeats after a hundred.
fn place(v: vec2f) -> vec2i { return clamp(vec2i(v - floor(v / 100.0) * 100.0), vec2i(0), vec2i(99)); }
fn grid(p: vec2f) -> vec2f {
  let i = floor(p);
  let f = p - i;
  let a = place(i);
  let z = place(i + 1.0);
  let u = f * f * (3.0 - 2.0 * f);
  let top = mix(textureLoad(table, a, 0).rg, textureLoad(table, vec2i(z.x, a.y), 0).rg, u.x);
  let low = mix(textureLoad(table, vec2i(a.x, z.y), 0).rg, textureLoad(table, z, 0).rg, u.x);
  return mix(top, low, u.y);
}
fn grid_r(x: f32, y: f32) -> f32 { return grid(vec2f(x, y)).r; }
fn grid_hash(p: vec2f) -> f32 {
  let i = floor(p);
  let f = p - i;
  let u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2f(1.0, 0.0)), u.x), mix(hash21(i + vec2f(0.0, 1.0)), hash21(i + 1.0), u.x), u.y);
}

// Simplex noise, from -1 to 1.
fn rem289(v: vec3f) -> vec3f { return v - floor(v / 289.0) * 289.0; }
fn permute(v: vec3f) -> vec3f { return rem289((v * 34.0 + 1.0) * v); }
fn simplex(p: vec2f) -> f32 {
  let i = floor(p + dot(p, vec2f(0.366025403784439)));
  let a = p - i + dot(i, vec2f(0.211324865405187));
  let side = select(vec2f(0.0, 1.0), vec2f(1.0, 0.0), a.x > a.y);
  let z = a + 0.211324865405187 - side;
  let c = a - 0.577350269189626;
  let j = i - floor(i / 289.0) * 289.0;
  let h = permute(permute(j.y + vec3f(0.0, side.y, 1.0)) + j.x + vec3f(0.0, side.x, 1.0));
  var m = max(0.5 - vec3f(dot(a, a), dot(z, z), dot(c, c)), vec3f(0.0));
  m *= m;
  m *= m;
  let x = 2.0 * fract(h * 0.024390243902439) - 1.0;
  let k = abs(x) - 0.5;
  let q = x - floor(x + 0.5);
  m *= 1.79284291400159 - 0.85373472095314 * (q * q + k * k);
  return 130.0 * dot(m, q * vec3f(a.x, z.x, c.x) + k * vec3f(a.y, z.y, c.y));
}

fn count() -> i32 { return i32(b.start.w); }
fn time() -> f32 { return b.more.z; }
fn over(c: vec4f, back: vec4f) -> vec4f { return c + back * (1.0 - c.a); }
// How much of the measure of a preset one pixel is.
fn step_(k: f32) -> f32 { return k * b.size.w; }

fn half_(a: f32) -> f32 { return ease(0.0, 0.5, a); }
fn layers(p: vec2f) -> f32 {
  var q = p;
  var sum = 0.0;
  var k = 0.2;
  for (var i = 0; i < 3; i++) {
    let a = turned(q, 0.3);
    sum += grid(a).r * k;
    q = a * 1.99;
    k *= 0.6;
  }
  return sum;
}
fn grain(at: vec2f, g: vec2f) -> f32 {
  let p = at * 0.6;
  let t = time();
  let n = b.start.w;
  var shape = 1.0 - half_(p.x + 0.1 + 0.1 * sin(3.0 * t)) * half_(p.y + 0.2 - 0.1 * sin(5.25 * t)) * half_(1.0 - p.x) * half_(1.0 - p.y);
  shape -= half_(0.1 - p.x + 0.1 * sin(3.0 * t)) * half_(0.2 - p.y - 0.1 * cos(5.25 * t)) * half_(1.0 + p.x) * half_(1.0 + p.y);
  shape = 1.0 - ease(0.0, 1.0, shape);
  let base = simplex(g * 0.5);
  let fine = base * simplex(g * 0.2) - layers(0.002 * g + 10.0) - layers(0.003 * g);
  let raw = 0.75 * base - layers(0.001 * g) - layers(turned(0.4 * g, 2.0));
  return shape + b.p.y * 2.0 / n * (fine + 0.5) + b.p.z * 10.0 / n * cut01(raw);
}
fn warp(at: vec2f) -> f32 {
  var p = at;
  let t = time();
  let angle = grid(p + t).g * TURN;
  let far = 4.0 * b.p.z * grid(p * 2.0 - t).g;
  p += far * vec2f(cos(angle), sin(angle));
  for (var i = 1; i < 10; i++) {
    let k = f32(i);
    p.x += b.p.w / k * cos(t + k * 1.5 * p.y);
    p.y += b.p.w / k * cos(t + k * p.x);
  }
  let off = b.p.x - 0.5;
  return 0.5 + 0.5 * sin(p.x * 0.85) * cos(p.y * 0.85) + 0.48 * sign(off) * sqrt(abs(off));
}
fn ball(i: i32, at: vec2f) -> f32 {
  let s = 1.0 - cut01(0.5 * distance(at, b.spots[i].xy));
  return ease(0.0, 1.0, pow_(s, 45.0 - 30.0 * b.p.y) * pow_(b.p.y, 0.2));
}

// How far a pixel is from the edge of the layer, from its corners, and where these are.
fn rim(at: vec2f) -> vec4f {
  let inset = mix(0.25 * b.p.x, 0.0, b.p.z);
  let h = b.size.xy / b.size.z * 0.5 - inset;
  let radius = min(h.x, h.y) * b.p.y;
  let d = abs(at) - h + radius;
  let most = max(d.x, d.y);
  return vec4f(length(max(d, vec2f(0.0001))) - radius + min(most, 0.0001), abs(min(most - 0.45 * radius, 0.0)), h);
}

// The value whose changes from a pixel to the next soften the edges.
fn field(x: vec2f) -> f32 {
  let at = x / b.size.z;
  switch (i32(b.start.z)) {
    case 1: { return grain(at, x * 1.4); }
    case 2: { return warp(x * 0.005); }
    case 3: {
      let l = max(length(at), 0.0001);
      let twist = 3.0 * max(b.p.y, 0.0);
      var shape = fract(min(pow_(l, -twist), 10000.0) + (b.p.x * atan_(at.y, at.x) + time()) / TURN);
      shape = 1.0 - abs(2.0 * shape - 1.0);
      if (b.p.w > 0.0) { shape += b.p.w * simplex(2.4 * at); }
      return max(shape * ease(0.2, 0.36, pow_(l, twist)), 0.0);
    }
    case 4: {
      let p = x * 0.001 / 0.6;
      return 0.5 + 0.25 * (simplex(p - vec2f(0.0, 0.3 * time())) + simplex(2.0 * p + vec2f(0.0, 0.32 * time())));
    }
    case 5: {
      var sum = 0.0;
      for (var i = 0; i < i32(b.p.x); i++) { sum += ball(i, at + 0.5); }
      return sum;
    }
    case 8: { return rim(at).x; }
    case 10: {
      let p = x * 0.04 / 0.6;
      let zig = 4.0 * abs(fract(p.x * b.p.x * 2.0) - 0.5) * b.p.y;
      return 0.5 + 0.5 * sin((p.y + zig) * PI / (0.001 + b.p.z * 3.0));
    }
    case 11: {
      let p = x * 0.02;
      let l = pow_(max(length(p), 0.000001), cut01(b.p.x * 2.0));
      var o = l - time() / TURN - b.p.z * sin(4.0 * l - 0.5 * time()) * cos(PI + l + 0.5 * time());
      if (b.p.w > 0.0) { o += 0.125 * b.p.w * simplex(2.0 * p); }
      return o;
    }
    default: { return 0.0; }
  }
}

fn mesh(at: vec2f) -> vec4f {
  var p = at;
  let g = p * 1000.0;
  let radius = ease(0.0, 1.0, distance(p, vec2f(0.5)));
  let t = time();
  for (var i = 1; i < 3; i++) {
    let k = f32(i);
    let e = ease(0.0, 1.0, p.y);
    p.x += b.p.x * (1.0 - radius) / k * sin(t + k * 0.4 * e) * cos(0.2 * t + k * 2.4 * e);
    p.y += b.p.x * (1.0 - radius) / k * cos(t + k * 2.0 * ease(0.0, 1.0, p.x));
  }
  let r = turned(p - 0.5, -3.0 * b.p.y * radius) + 0.5;
  var sum = vec4f(0.0);
  var all = 0.0;
  for (var i = 0; i < count(); i++) {
    let k = 1.0 / (pow_(distance(r, b.spots[i].xy), 3.5) + 0.001);
    sum += b.c[i] * k;
    all += k;
  }
  var c = sum / max(all, 0.0001);
  if (b.p.z > 0.0) {
    let n = pow_(mix(grid_hash(turned(g, 1.0) + 3.0), grid_hash(turned(g, 2.0) - 1.0), 0.5), 1.3) * 2.0 - 1.0;
    let k = pow_(b.p.z * abs(n), 0.8);
    c = vec4f(mix(c.rgb, vec3f(step(0.0, n)), min(1.0, 0.35 * k)), c.a + 0.5 * k);
  }
  return c;
}
fn bands(f: f32, wide: f32) -> vec4f {
  let n = b.start.w;
  let soft = b.p.x;
  let shape = cut01(f - 0.5 / n);
  var c = b.c[0];
  for (var i = 1; i < count(); i++) {
    c = mix(c, b.c[i], ease(0.5 - 0.5 * soft - wide, 0.5 + 0.5 * soft + wide, cut01(shape * (n - 1.0) - f32(i - 1))));
  }
  return c * ease(0.0, soft + 2.0 * wide, cut01(shape * n));
}
fn checks(f: f32, wide: f32) -> vec4f {
  let n = b.start.w;
  let soft = b.p.y;
  var c = b.c[0];
  for (var i = 1; i < count(); i++) {
    let k = cut01(f * (n - 1.0) - f32(i - 1));
    let s = 0.5 * soft + select(0.0, wide * (n - 1.0), k > 0.0 && k < 1.0);
    let low = floor(k);
    let stepped = low + ease(max(0.0, 0.5 - s - wide), min(1.0, 0.5 + s + wide), k - low);
    c = mix(c, b.c[i], mix(stepped, k, soft));
  }
  return c;
}
fn swirl(at: vec2f, f: f32, wide: f32) -> vec4f {
  let l = max(length(at), 0.0001);
  let twist = 3.0 * max(b.p.y, 0.0);
  let step1 = step_(1.0 / b.size.z);
  let run = step1 * (abs(at.x) + abs(at.y)) / l;
  let deep = pow_(l, -twist);
  let deep_wide = select(twist * deep / l * run, 0.0, deep >= 10000.0);
  let mid = pow_(l, twist);
  let mid_wide = twist * mid / l * run;
  var aa = max(2.0 * (deep_wide + b.p.x / TURN * run / l) * ease(0.2, 0.2 + max(0.16, mid_wide), mid), wide);
  aa = clamp(b.start.w * aa, 0.0001, 1.0);
  var c = b.c[0];
  var outer = 0.0;
  for (var i = 0; i < count(); i++) {
    let k = ease(0.5 - 0.5 * b.p.z - aa, 0.5 + 0.5 * b.p.z + aa, cut01(f * b.start.w - f32(i)));
    if (i == 0) { outer = k; }
    c = mix(c, b.c[i], k);
  }
  return over(c * outer * ease(0.2, 0.2 + 0.1 * deep_wide, mid), b.back);
}
fn stair(m: f32, wide: f32) -> f32 {
  let steps = max(1.0, b.p.x);
  let low = floor(m * steps);
  let f = m * steps - low;
  let s = clamp(b.p.y, 0.0, 0.5);
  let e = ease(0.5 - s, min(1.0, 0.5 + s + steps * wide), f);
  return (low + mix(e, f, cut01(2.0 * b.p.y - 1.0))) / steps;
}
fn contours(f: f32, slope: f32) -> vec4f {
  let n = b.start.w;
  let m = (f - 0.5 / n) * n;
  let wide = slope * n;
  var c = b.c[0];
  for (var i = 1; i < count(); i++) {
    let k = cut01(m - f32(i - 1));
    c = mix(c, b.c[i], stair(k, select(0.0, wide, k > 0.0 && k < 1.0)));
  }
  if (m < 0.0 || m > n - 1.0) {
    c = mix(b.c[count() - 1], b.c[0], stair(select(m + 1.0, m - (n - 1.0), m > n - 1.0), wide));
  }
  return c;
}
fn balls(at: vec2f, f: f32, wide: f32) -> vec4f {
  var sum = vec4f(0.0);
  for (var i = 0; i < i32(b.p.x); i++) { sum += b.c[i % count()] * ball(i, at + 0.5); }
  return over(sum * ease(0.4, 0.4 + wide, f) / max(f, 0.0001), b.back);
}
fn ray(p: vec2f, r: f32, freq: f32, power: f32) -> f32 {
  let a = atan_(p.y, p.x);
  let k = ease(-0.15, 0.15, p.x);
  return mix(pow_(grid_r(fract(a / TURN) * TURN * freq, r), power), pow_(grid_r(a * freq, r), power), k);
}
fn rays(at: vec2f) -> vec4f {
  let radius = length(at);
  let power = 4.0 - 3.0 * b.p.y;
  let middle = pow_(0.7596713 * (1.0 - ease(0.04, 2.0, 3.0 * radius)), 5.0);
  let density = 6.0 * b.p.x + pow_(4.5 * (b.p.x - 0.5), 4.0);
  let t = time();
  var sum = vec4f(0.0);
  for (var i = 1; i < count(); i++) {
    let k = f32(i - 1);
    let p = turned(at, k + 1.0);
    let f = mix(1.0, 3.0 + 0.5 * k, hash11(k * 15.0)) * density;
    var one = ray(p, radius * (1.0 + 0.4 * k) - 3.0 * t, 5.0 * f, power) * ray(p, 0.5 * radius * (1.0 + 6.5 * b.p.w) - 2.0 * t, 4.0 * f, power);
    one = cut01(one + (1.0 + 4.0 * one) * middle);
    sum += mix(1.0 - sum.a, 1.0, b.p.z) * b.c[i] * one;
  }
  sum += vec4f(b.p.z * sum.a * b.c[0].rgb, 0.0);
  return over(sum, b.back);
}
fn cloud(p: vec2f) -> f32 {
  var q = p;
  var sum = 0.0;
  var k = 0.4;
  for (var i = 0; i < 8; i++) {
    sum += grid(q).r * k;
    q *= 1.99;
    k *= 0.65;
  }
  return sum;
}
fn drift(u: f32, p: vec2f, size: f32, t: f32) -> f32 {
  let period = max(abs(size * TURN), 0.000001);
  let k = ease(-0.25, 0.25, u);
  var left = 0.0;
  var right = 0.0;
  if (k > 0.0) { left = cloud(p + 0.03 * t); }
  if (k < 1.0) { right = cloud(vec2f(fract(p.x / period) * period, p.y) + 0.03 * t); }
  return mix(right, left, k);
}
fn smoke(at: vec2f) -> vec4f {
  let t = time();
  let size = b.p.z * 5.0;
  let t1 = fract((0.1 * t + 3.0) / 6.0) * 6.0;
  let t2 = fract(0.1 * t / 6.0) * 6.0;
  let a = atan_(at.y, at.x) + 0.001;
  let l = length(at);
  let off = 0.5 * l - 1.0 / sqrt(max(0.0001, l));
  let k = 0.5 + 0.5 * sin(0.1 * t * PI / 3.0 - 0.5 * PI);
  let d = l * (0.8 + 1.2 * mix(drift(at.x, vec2f(a, t1 - off) * size, size, t), drift(at.x, vec2f(a, t2 - off) * size, size, t), k));
  let r = b.p.x;
  let ring = (1.0 - ease(r, r + b.p.y, d)) * ease(r - 0.343 * b.p.y, r, d);
  let last = count() - 1;
  var c = b.c[last];
  for (var i = 0; i < last; i++) { c = mix(c, b.c[last - 1 - i], cut01(ring * ring * f32(last) - f32(i))); }
  return over(c * ring, b.back);
}
fn rounded(at: vec2f, r: vec4f, thick: f32, soft: f32, aa: f32, step1: f32) -> f32 {
  let e = mix(thick, -thick, soft);
  let line = 1.0 - ease(min(e, thick + aa), max(e, thick + aa), abs(r.x));
  var far = 1.0;
  for (var i = 0; i < 4; i++) { far *= ease(0.0, 1.0, distance(at, r.zw * vec2f(f32(i & 1) * 2.0 - 1.0, f32(i >> 1) * 2.0 - 1.0)) / thick); }
  return line + ease(0.0, mix(select(0.0, step1, r.y > 0.0), thick, soft), r.y) * (1.0 - far);
}
fn border(at: vec2f, x: vec2f, wide: f32) -> vec4f {
  let soft = b.p.z;
  let thick = 0.25 * b.p.x;
  let r = rim(at);
  let aa = 2.0 * wide;
  let step1 = step_(1.0 / b.size.z);
  let t = time();
  var line = pow_(rounded(at, r, max(mix(thick, 3.0 * thick, soft), 0.00001), soft, aa, step1), 1.0 + soft);
  let s = 0.0018 * x;
  var fog = cut01(3.0 * grid(2.7 * s + 0.5 * t).g) - grid(3.4 * s - 0.5 * t).g;
  fog *= rounded(at, r, min(0.4, thick + 0.2), 1.0, aa, step1);
  line = cut01(line + cut01(1.35 * fog * fog * mix(1.0, b.more.w, 0.25)));
  var sum = vec4f(0.0);
  let strong = 1.0 + (1.0 + 4.0 * soft) * b.p.w;
  let angle = atan_(at.y, at.x) / TURN;
  for (var i = 0; i < count() * 4; i++) {
    let one = b.spots[i];
    let a = fract(angle + one.x);
    sum += b.c[i / 4] * cut01(ease(0.5 - one.z, 0.5, a) * (1.0 - ease(0.5, 0.5 + one.z, a)) * one.y * line * strong);
  }
  sum.a = cut01(sum.a);
  return over(sum, b.back);
}
fn neuro(at: vec2f) -> vec4f {
  var p = at;
  var a = vec2f(0.0);
  var r = vec2f(0.0);
  var scale = 8.0;
  for (var j = 0; j < 15; j++) {
    p = turned(p, 1.0);
    a = turned(a, 1.0);
    let l = p * scale + f32(j) + a - time();
    a += sin(l);
    r += (0.5 + 0.5 * cos(l)) / scale;
    scale *= 1.2;
  }
  var m = r.x + r.y;
  m = min(1.4, pow_((1.0 + b.p.x) * m * m, 0.7 + 6.0 * b.p.y));
  var c = mix(b.c[0], b.c[1], ease(0.7, 1.4, m)) * m;
  c.a = cut01(c.a);
  return over(c, b.back);
}
fn plain(c: vec4f) -> vec3f { return select(vec3f(0.0), c.rgb / max(c.a, 0.0001), c.a > 0.0); }
fn spiral(x: vec2f, f: f32, slope: vec2f) -> vec4f {
  let p = x * 0.02;
  let r = max(length(p), 0.001);
  // One pixel of the page is twice as far here as in the pattern.
  let step1 = step_(0.02) / r / r / TURN;
  let wide = length(slope + vec2f(-p.y, p.x) * step1);
  let shape = 2.0 * abs(fract(f + atan_(p.y, p.x) / TURN) - 0.5);
  let least = min(wide, 0.5);
  let stroke = cut01(b.p.y);
  let width = 1.0 - clamp(stroke, least, 1.0 - least);
  var k = cut01((shape - width + wide) / max(2.0 * wide, 0.000001));
  k = mix(k, 1.0, cut01(1.0 - width / max(wide, 0.0001)));
  k = mix(k, stroke, ease(0.3, 0.7, wide));
  // The edge mixes light, not numbers.
  let a = b.c[0].a * k;
  let under = b.back.a * (1.0 - a);
  let all = a + under;
  let light = pow(plain(b.c[0]), vec3f(2.2)) * a + pow(plain(b.back), vec3f(2.2)) * under;
  return vec4f(pow(light / max(all, 0.0001), vec3f(1.0 / 2.2)) * all, all);
}
fn dither(x: vec2f) -> vec4f {
  var bayer = array<f32, 16>(0.0, 8.0, 2.0, 10.0, 12.0, 4.0, 14.0, 6.0, 3.0, 11.0, 1.0, 9.0, 15.0, 7.0, 13.0, 5.0);
  let size = max(b.p.x, 1.0);
  let i = floor(x / size);
  let p = 2.0 * (i + 0.5) * size / b.size.z / 0.6;
  let d = 1.0 - dot(p, p);
  var shape = 0.0;
  if (d >= 0.0) { shape = 0.5 + 0.5 * dot(normalize(vec3f(cos(1.5 * time()), 0.8, sin(1.25 * time()))), vec3f(p, sqrt(d))); }
  let q = vec2i(i - floor(i / 4.0) * 4.0);
  if (shape + bayer[q.y * 4 + q.x] / 16.0 >= 1.0) { return over(b.c[0], b.back); }
  return b.back;
}

fn away(p: vec2f, half: vec2f, radii: vec4f) -> f32 {
  let side = select(radii.xw, radii.yz, p.x > 0.0);
  let r = min(select(side.x, side.y, p.y > 0.0), min(half.x, half.y));
  let q = abs(p) - half + r;
  return min(max(q.x, q.y), 0.0) + length(max(q, vec2f(0.0))) - r;
}

@fragment
fn fs(o: Out) -> @location(0) vec4f {
  let x = vec2f(dot(b.turn.xy, o.at), dot(b.turn.zw, o.at)) + b.start.xy;
  let f = field(x);
  let slope = vec2f(dpdx(f), -dpdy(f));
  let wide = abs(slope.x) + abs(slope.y);
  let at = x / b.size.z;
  let kind = i32(b.start.z);
  var c: vec4f;
  switch (kind) {
    case 0: { c = mesh(at + 0.5); }
    case 1: { c = bands(f, wide); }
    case 2: { c = checks(f, wide); }
    case 3: { c = swirl(at, f, wide); }
    case 4: { c = contours(f, wide); }
    case 5: { c = balls(at, f, wide); }
    // The light comes from above the layer.
    case 6: { c = rays(at - vec2f(0.0, 0.55)); }
    case 7: { c = smoke(at / 0.8); }
    case 8: { c = border(at, x, wide); }
    case 9: { c = neuro(x * 0.0013); }
    case 10: {
      let edge = 1.0 - cut01(b.p.w);
      c = over(b.c[0] * ease(edge - 0.0001 - wide, edge + 0.0001 + wide, f), b.back);
    }
    case 11: { c = spiral(x, f, slope); }
    default: { c = dither(x); }
  }
  // Breaks up the bands a soft gradient shows.
  if (kind > 1 && kind != 10 && kind != 12) { c = vec4f(c.rgb + (hash21(floor(o.at)) - 0.5) / 256.0, c.a); }
  c = clamp(c, vec4f(0.0), vec4f(1.0));
  var a = b.more.y;
  if (any(b.radii > vec4f(0.0))) { a *= cut01(0.5 - away(x * vec2f(1.0, -1.0), b.size.xy * 0.5, b.radii) / b.size.w); }
  if (b.more.x > 0.0) {
    let mid = b.cut.zw * 0.5;
    a *= cut01(0.5 - away(o.at - b.cut.xy - mid, mid, vec4f(b.more.x)));
  }
  return as_seen(c * a, u32(b.seen.x));
}
