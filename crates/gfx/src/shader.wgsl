// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
// `first` is the corner of what is drawn: the window's, or that of a part of it that is looked at.
struct Screen { size: vec2f, first: vec2f }
@group(0) @binding(0) var<uniform> screen: Screen;
@group(0) @binding(1) var masks: texture_2d<f32>;
@group(0) @binding(2) var pictures: texture_2d_array<f32>;
@group(0) @binding(3) var smooth_: sampler;

struct In {
  @location(0) rect: vec4f,
  @location(1) clip: vec4f,
  @location(2) radii: vec4f,
  @location(3) uv: vec4f,
  @location(4) params: vec4f,
  @location(5) color: vec4f,
  @location(6) color2: vec4f,
  @location(7) border: vec4f,
  @location(8) kind: u32,
  // How its colours are seen.
  @location(9) seen: u32,
}
struct Out {
  @builtin(position) pos: vec4f,
  @location(0) at: vec2f,
  @location(1) @interpolate(flat) rect: vec4f,
  @location(2) @interpolate(flat) radii: vec4f,
  @location(3) @interpolate(flat) uv: vec4f,
  @location(4) @interpolate(flat) params: vec4f,
  @location(5) @interpolate(flat) color: vec4f,
  @location(6) @interpolate(flat) color2: vec4f,
  @location(7) @interpolate(flat) border: vec4f,
  @location(8) @interpolate(flat) kind: u32,
  @location(9) @interpolate(flat) clip: vec4f,
  @location(10) @interpolate(flat) seen: u32,
}

@vertex
fn vs(@builtin(vertex_index) i: u32, q: In) -> Out {
  let corner = vec2f(f32(i & 1u), f32(i >> 1u));
  var lo = q.rect.xy;
  var hi = q.rect.xy + q.rect.zw;
  if (q.kind == 1u) { let r = q.params.y * 3.0; lo -= r; hi += r; }
  if (q.kind == 3u && q.params.z != 0.0) {
    // What it covers once turned.
    let mid = (lo + hi) * 0.5;
    let c = abs(cos(q.params.z));
    let s = abs(sin(q.params.z));
    let r = vec2f(c * q.rect.z + s * q.rect.w, s * q.rect.z + c * q.rect.w) * 0.5;
    lo = mid - r;
    hi = mid + r;
  }
  if (q.kind == 4u) { let r = q.params.x * 0.5 + 1.0; lo -= r; hi += r; }
  // Clipping is cutting the rectangle: the shader finds its place from the pixel, not the corner.
  lo = max(lo, q.clip.xy);
  hi = max(lo, min(hi, q.clip.xy + q.clip.zw));
  let at = mix(lo, hi, corner);
  var o: Out;
  o.pos = vec4f((at - screen.first) / screen.size * vec2f(2.0, -2.0) + vec2f(-1.0, 1.0), 0.0, 1.0);
  o.at = at;
  o.rect = q.rect;
  o.radii = q.radii;
  o.uv = q.uv;
  o.params = q.params;
  o.color = q.color;
  o.color2 = q.color2;
  o.border = q.border;
  o.kind = q.kind;
  o.clip = q.clip;
  o.seen = q.seen;
  return o;
}

// How far `p`, from the centre, is outside a rounded box.
fn away(p: vec2f, half: vec2f, radii: vec4f) -> f32 {
  let side = select(radii.xw, radii.yz, p.x > 0.0);
  let r = min(select(side.x, side.y, p.y > 0.0), min(half.x, half.y));
  let q = abs(p) - half + r;
  return min(max(q.x, q.y), 0.0) + length(max(q, vec2f(0.0))) - r;
}
fn erf2(x: vec2f) -> vec2f {
  let s = sign(x);
  let a = abs(x);
  var r = 1.0 + (0.278393 + (0.230389 + 0.078108 * (a * a)) * a) * a;
  r *= r;
  return s - s / (r * r);
}
fn over(top: vec4f, under: vec4f) -> vec4f { return top + under * (1.0 - top.a); }
fn pm(c: vec4f) -> vec4f { return vec4f(c.rgb * c.a, c.a); }

@fragment
fn fs(o: Out) -> @location(0) vec4f { return as_seen(paint(o), o.seen); }

fn paint(o: Out) -> vec4f {
  let half = o.rect.zw * 0.5;
  let p = o.at - o.rect.xy - half;
  switch (o.kind) {
    case 0u: {
      let t = clamp((o.at.y - o.rect.y) / o.rect.w, 0.0, 1.0);
      let fill = mix(pm(o.color), pm(o.color2), t);
      let square = all(o.radii == vec4f(0.0));
      let d = away(p, half, o.radii);
      let shape = select(clamp(0.5 - d, 0.0, 1.0), 1.0, square);
      let w = o.params.x;
      if (w <= 0.0) { return fill * shape; }
      let edge = clamp(d + w + 0.5, 0.0, 1.0);
      return mix(fill, over(pm(o.border), fill), edge) * shape;
    }
    case 1u: {
      // A Gaussian of the box along y, of its rounded width at each step.
      let s = o.params.y;
      let r = min(o.radii.x, min(half.x, half.y));
      let lo = clamp(-3.0 * s, p.y - half.y, p.y + half.y);
      let hi = clamp(3.0 * s, p.y - half.y, p.y + half.y);
      let step = (hi - lo) / 6.0;
      var y = lo + step * 0.5;
      var v = 0.0;
      for (var i = 0; i < 6; i++) {
        let d = min(half.y - r - abs(p.y - y), 0.0);
        let c = half.x - r + sqrt(max(0.0, r * r - d * d));
        let e = 0.5 + 0.5 * erf2((p.x + vec2f(-c, c)) * (0.7071068 / s));
        v += (e.y - e.x) * exp(-(y * y) / (2.0 * s * s)) / (2.5066283 * s) * step;
        y += step;
      }
      return pm(o.color) * v;
    }
    case 2u: {
      var t = (o.at - o.rect.xy) / o.rect.zw;
      // Words that read upwards.
      if (o.params.x > 0.0) { t = vec2f(1.0 - t.y, t.x); }
      let at = o.uv.xy + t * (o.uv.zw - o.uv.xy);
      let a = textureLoad(masks, vec2i(at), 0).r;
      return pm(o.color) * a;
    }
    case 3u: {
      let size = vec2f(textureDimensions(pictures));
      // Where it is in the picture before it was turned.
      let c0 = cos(o.params.z);
      let s0 = sin(o.params.z);
      let back = vec2f(c0 * p.x + s0 * p.y, c0 * p.y - s0 * p.x);
      if (o.params.z != 0.0 && any(abs(back) > half)) { return vec4f(0.0); }
      let t = o.uv.xy + (back + half) / o.rect.zw * (o.uv.zw - o.uv.xy);
      // The middle of a texel, when its pixels show as squares.
      let texel = select(t, floor(t) + 0.5, o.params.x > 0.0);
      let at = clamp(texel, o.uv.xy + 0.5, max(o.uv.zw - 0.5, o.uv.xy + 0.5));
      let c = textureSampleLevel(pictures, smooth_, at / size, i32(o.params.w), 0.0);
      var a = o.color.a;
      if (any(o.radii > vec4f(0.0))) { a *= clamp(0.5 - away(p, half, o.radii), 0.0, 1.0); }
      // The rounded corners of what clips it.
      let bend = o.params.y;
      if (bend > 0.0) {
        let mid = o.clip.zw * 0.5;
        a *= clamp(0.5 - away(o.at - o.clip.xy - mid, mid, vec4f(bend)), 0.0, 1.0);
      }
      return c * a;
    }
    case 7u: {
      // An emoji: four planes of the masks, reds, greens, blues and alphas, already multiplied.
      var t = (o.at - o.rect.xy) / o.rect.zw;
      if (o.params.x > 0.0) { t = vec2f(1.0 - t.y, t.x); }
      let size = vec2f(textureDimensions(masks));
      let at = clamp(mix(o.uv.xy, o.uv.zw, t), o.uv.xy + 0.5, o.uv.zw - 0.5);
      let next = vec2f(o.uv.z - o.uv.x, 0.0);
      let c = vec4f(
        textureSampleLevel(masks, smooth_, at / size, 0.0).r,
        textureSampleLevel(masks, smooth_, (at + next) / size, 0.0).r,
        textureSampleLevel(masks, smooth_, (at + next * 2.0) / size, 0.0).r,
        textureSampleLevel(masks, smooth_, (at + next * 3.0) / size, 0.0).r);
      return c * o.color.a;
    }
    case 6u: {
      let size = vec2f(textureDimensions(pictures));
      let t = (o.at - o.rect.xy) / o.rect.zw;
      let a = clamp(mix(o.uv.xy, o.uv.zw, t), o.uv.xy + 0.5, max(o.uv.zw - 0.5, o.uv.xy + 0.5));
      let b = clamp(mix(o.radii.xy, o.radii.zw, t), o.radii.xy + 0.5, max(o.radii.zw - 0.5, o.radii.xy + 0.5));
      let layers = i32(o.params.z);
      let c = textureSampleLevel(pictures, smooth_, a / size, layers % 256, 0.0) * o.params.x + textureSampleLevel(pictures, smooth_, b / size, layers / 256, 0.0) * o.params.w;
      let bend = o.params.y;
      if (bend <= 0.0) { return c; }
      let mid = o.clip.zw * 0.5;
      return c * clamp(0.5 - away(o.at - o.clip.xy - mid, mid, vec4f(bend)), 0.0, 1.0);
    }
    default: {
      let ab = o.uv.zw - o.uv.xy;
      let len = max(length(ab), 1e-4);
      let dir = ab / len;
      let v = o.at - o.uv.xy;
      let along = dot(v, dir);
      let across = abs(dot(v, vec2f(-dir.y, dir.x)));
      var a = clamp(o.params.x * 0.5 + 0.5 - across, 0.0, 1.0);
      a *= clamp(along + 0.5, 0.0, 1.0) * clamp(len - along + 0.5, 0.0, 1.0);
      if (o.params.y > 0.0) {
        let k = along % (o.params.y + o.params.z);
        a *= clamp(o.params.y - k + 0.5, 0.0, 1.0);
      }
      return pm(o.color) * a;
    }
  }
}
