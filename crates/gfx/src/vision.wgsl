// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
// Colours as someone sees them who lacks one kind of cone. The numbers are those of Machado, Oliveira and
// Fernandes, "A Physiologically-based Model for Simulation of Color Vision Deficiency", 2009, for linear light;
// the last way only keeps how bright a colour is. `c` is multiplied by its opacity, and so is the answer.
fn as_seen(c: vec4f, way: u32) -> vec4f {
  if (way == 0u || c.a <= 0.0) { return c; }
  let s = clamp(c.rgb / c.a, vec3f(0.0), vec3f(1.0));
  let light = select(pow((s + 0.055) / 1.055, vec3f(2.4)), s / 12.92, s <= vec3f(0.04045));
  var r = vec3f(0.2126, 0.7152, 0.0722);
  var g = r;
  var b = r;
  if (way == 1u) {
    r = vec3f(0.367322, 0.860646, -0.227968);
    g = vec3f(0.280085, 0.672501, 0.047413);
    b = vec3f(-0.01182, 0.04294, 0.968881);
  } else if (way == 2u) {
    r = vec3f(0.152286, 1.052583, -0.204868);
    g = vec3f(0.114503, 0.786281, 0.099216);
    b = vec3f(-0.003882, -0.048116, 1.051998);
  } else if (way == 3u) {
    r = vec3f(1.255528, -0.076749, -0.178779);
    g = vec3f(-0.078411, 0.930809, 0.147602);
    b = vec3f(0.004733, 0.691367, 0.3039);
  }
  let m = clamp(vec3f(dot(r, light), dot(g, light), dot(b, light)), vec3f(0.0), vec3f(1.0));
  let back = select(1.055 * pow(m, vec3f(1.0 / 2.4)) - 0.055, m * 12.92, m <= vec3f(0.0031308));
  return vec4f(back * c.a, c.a);
}
