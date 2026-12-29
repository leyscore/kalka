// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
//! The live backgrounds: drawings that move, worked out by the card at each frame.
//!
//! Ported from Paper Shaders (Apache License 2.0, see `paper-shaders.LICENSE` and `paper-shaders.NOTICE`), changed.
use crate::scene::{Rect, Scene};
use bytemuck::{Pod, Zeroable};
use std::f32::consts::TAU;
use std::sync::{Mutex, OnceLock};

#[derive(Clone, Copy, PartialEq, Eq, Debug, Hash)]
#[repr(u32)]
pub enum Pattern {
    Mesh,
    Grain,
    Warp,
    Swirl,
    Bands,
    Balls,
    Rays,
    Smoke,
    Border,
    Neuro,
    Waves,
    Spiral,
    Dither,
}

/// A live background at one moment. Colours are red, green, blue and opacity, from 0 to 1.
#[derive(Clone, Debug, PartialEq)]
pub struct Ground {
    pub pattern: Pattern,
    /// What the others are drawn on.
    pub back: [f32; 4],
    /// Eleven at most.
    pub colors: Vec<[f32; 4]>,
    /// The settings of the pattern, in its own order.
    pub settings: [f32; 4],
    /// Of the layer, in pixels of the page.
    pub size: (f32, f32),
    /// Seconds since it started, times its speed.
    pub time: f32,
}

/// Where a ground is drawn.
#[derive(Clone, Copy, Debug)]
pub struct Spot {
    /// From the layer's own pixels to points on screen, as CSS writes it: `x' = ax + cy + e`, `y' = bx + dy + f`.
    pub to: [f32; 6],
    /// Of the layer: top left, top right, bottom right, bottom left, in its own pixels.
    pub radii: [f32; 4],
    /// What the layers around cut, in points, and how round its corners are.
    pub cut: Option<(Rect, f32)>,
}

const COLORS: usize = 11;
const SPOTS: usize = 24;

/// What the shader reads.
#[repr(C)]
#[derive(Clone, Copy, Pod, Zeroable)]
pub(crate) struct Told {
    turn: [f32; 4],
    start: [f32; 4],
    size: [f32; 4],
    part: [f32; 4],
    radii: [f32; 4],
    cut: [f32; 4],
    more: [f32; 4],
    p: [f32; 4],
    back: [f32; 4],
    c: [[f32; 4]; COLORS],
    spots: [[f32; 4]; SPOTS],
    /// How its colours are seen, first.
    seen: [f32; 4],
}

/// A hundred by a hundred, red, green, blue and opacity: the noise of Paper Shaders where they read it.
const NOISE: &[u8] = include_bytes!("noise.bin");
const SIDE: u32 = 100;

fn place(v: f32) -> usize {
    (v.rem_euclid(100.0) as usize).min(99)
}
fn noise(x: usize, y: usize, k: usize) -> f32 {
    NOISE[(y * SIDE as usize + x) * 4 + k] as f32 / 255.0
}
/// The noise along its first line, between whole points.
fn along(x: f32) -> f32 {
    let f = x - x.floor();
    let u = f * f * (3.0 - 2.0 * f);
    let (a, b) = (noise(place(x.floor()), 0, 0), noise(place(x.floor() + 1.0), 0, 0));
    a + (b - a) * u
}
fn fract(v: f32) -> f32 {
    v - v.floor()
}
fn mix(a: f32, b: f32, t: f32) -> f32 {
    a + (b - a) * t
}
fn beat(t: f32) -> f32 {
    ((t * TAU).sin().abs().powi(10) + 0.6 * ((t - 0.15) * TAU).sin().abs().powi(10)).clamp(0.0, 1.0)
}

impl Ground {
    /// Whether it changes with time: the others are drawn once.
    pub fn moves(&self) -> bool {
        self.pattern != Pattern::Waves
    }
    /// Whether something behind it shows.
    pub fn lets_through(&self) -> bool {
        let all = |c: &[f32; 4]| c[3] >= 1.0;
        match self.pattern {
            // The shape of the grain fades to nothing.
            Pattern::Grain => true,
            Pattern::Mesh | Pattern::Warp | Pattern::Bands => !self.colors.iter().all(all),
            _ => !all(&self.back),
        }
    }

    fn told(&self) -> Told {
        let over = |c: [f32; 4]| [c[0] * c[3], c[1] * c[3], c[2] * c[3], c[3]];
        let mut t = Told::zeroed();
        let n = self.colors.len().min(COLORS);
        for (i, c) in self.colors.iter().take(COLORS).enumerate() {
            t.c[i] = over(*c)
        }
        t.back = over(self.back);
        t.p = self.settings;
        let now = self.time;
        let mut pulse = 0.0;
        let time = match self.pattern {
            Pattern::Mesh => {
                let time = 0.5 * (now + 41.5);
                for i in 0..n {
                    let (k, a) = (i as f32, i as f32 * 0.37);
                    t.spots[i] = [0.5 + 0.5 * (time * (0.6 + fract(k / 3.0) * 0.9) + a).sin(), 0.5 + 0.5 * (time * (0.8 + fract((k + 1.0) / 4.0)) + a * 1.5).cos(), 0.0, 0.0]
                }
                time
            }
            Pattern::Grain => 0.1 * (now + 7.0),
            Pattern::Warp => 0.0625 * (now + 118.0),
            Pattern::Bands | Pattern::Rays => 0.2 * now,
            Pattern::Balls => {
                let time = 0.2 * (now + 2503.4);
                t.p[0] = t.p[0].clamp(1.0, 20.0);
                for i in 0..t.p[0] as usize {
                    let (k, part) = (i as f32, i as f32 / 20.0);
                    let (angle, speed) = (TAU * part, 1.0 - 0.2 * part);
                    t.spots[i] = [0.5001 + 0.9 * (along(angle * 10.0 + k + time * speed) - 0.5), 0.5001 + 0.9 * (along(angle * 20.0 + k - time * speed) - 0.5), 0.0, 0.0]
                }
                time
            }
            Pattern::Border => {
                let time = 1.2 * (now + 109.0);
                pulse = beat(0.18 * now) * 0.25;
                for i in 0..n.min(SPOTS / 4) {
                    for k in 0..4 {
                        let (c, s) = (i as f32, k as f32);
                        let (x, y) = (place(s * 10.0 + 2.0), place(40.0 + c));
                        let (r0, r1) = (noise(x, y, 1), noise(x, y, 2));
                        let when = (0.1 + 0.15 * ((s * (2.0 + c)).sin() * (s * (2.0 + 2.5 * c)).cos()).abs()) * time + r0 * 3.0;
                        let mask = 0.5 + 0.5 * if i % 2 == 1 { (time + s * (5.0 - 1.5 * c)).sin() } else { (time + s * (3.0 + 1.3 * c)).cos() };
                        let p = (0.5 - r0).clamp(0.0, 1.0);
                        t.spots[i * 4 + k] = [if r1 >= 0.5 { -when } else { when }, mix(mask, pulse, p), mix(0.2 + 0.05 * r0, 0.1, p).max(0.001), 0.0]
                    }
                }
                time
            }
            Pattern::Neuro | Pattern::Dither => 0.5 * now,
            Pattern::Swirl | Pattern::Smoke | Pattern::Waves | Pattern::Spiral => now,
        };
        t.start = [0.0, 0.0, self.pattern as u32 as f32, n.max(1) as f32];
        t.size = [self.size.0, self.size.1, self.size.0.min(self.size.1).max(0.001), 1.0];
        t.more = [0.0, 1.0, time, pulse];
        t
    }
}

impl Told {
    /// Puts it on the physical pixels of `part`, through `to`.
    fn put(&mut self, to: [f32; 6], part: Rect) -> bool {
        let [a, b, c, d, e, f] = to;
        let det = a * d - b * c;
        if !det.is_finite() || det.abs() < 1e-9 {
            return false;
        }
        // Back to the layer's own pixels, then from its middle, up being more.
        let (ia, ib, ic, id) = (d / det, -b / det, -c / det, a / det);
        let (x, y) = (-(ia * e + ic * f), -(ib * e + id * f));
        self.turn = [ia, ic, -ib, -id];
        self.start[0] = x - self.size[0] / 2.0;
        self.start[1] = self.size[1] / 2.0 - y;
        self.size[3] = det.abs().sqrt().recip();
        self.part = [part.x, part.y, part.right(), part.bottom()];
        true
    }
}

impl Scene {
    /// Draws a live background, within the clip.
    pub fn ground(&mut self, g: &Ground, at: Spot) {
        let k = self.scale;
        let to = at.to.map(|v| v * k);
        let [a, b, c, d, e, f] = to;
        let (w, h) = g.size;
        let corners = [(0.0, 0.0), (w, 0.0), (0.0, h), (w, h)].map(|(x, y)| (a * x + c * y + e, b * x + d * y + f));
        let around = corners.iter().fold(Rect::new(corners[0].0, corners[0].1, 0.0, 0.0), |r, p| r.around(&Rect::new(p.0, p.1, 0.0, 0.0)));
        // Whole pixels, so that it meets what is painted around it.
        let around = Rect::between((around.x.floor(), around.y.floor()), (around.right().ceil(), around.bottom().ceil()));
        let cut = at.cut.map(|(r, bend)| (r.scaled(k), bend * k));
        let part = around.cut(&self.clip()).cut(&cut.map_or(Rect::ALL, |c| c.0));
        let mut told = g.told();
        if part.is_empty() || !told.put(to, part) {
            return;
        }
        told.radii = at.radii;
        told.seen[0] = self.vision as u32 as f32;
        if let Some((r, bend)) = cut {
            told.cut = [r.x, r.y, r.w, r.h];
            told.more[0] = bend
        }
        self.put_ground(told, part)
    }
}

/// The pipeline of the grounds, for the window and for pictures.
pub(crate) struct Kiln {
    device: wgpu::Device,
    queue: wgpu::Queue,
    pipeline: wgpu::RenderPipeline,
    layout: wgpu::BindGroupLayout,
    table: wgpu::TextureView,
    told: wgpu::Buffer,
}

/// Bytes from one ground to the next: what every card takes.
const STRIDE: u64 = (size_of::<Told>() as u64).next_multiple_of(256);

impl Kiln {
    pub fn new(device: &wgpu::Device, queue: &wgpu::Queue, format: wgpu::TextureFormat) -> Kiln {
        let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor { label: Some("grounds"), source: wgpu::ShaderSource::Wgsl(concat!(include_str!("vision.wgsl"), include_str!("ground.wgsl")).into()) });
        let uniform = |binding, moving, size| wgpu::BindGroupLayoutEntry {
            binding,
            visibility: wgpu::ShaderStages::VERTEX_FRAGMENT,
            ty: wgpu::BindingType::Buffer { ty: wgpu::BufferBindingType::Uniform, has_dynamic_offset: moving, min_binding_size: std::num::NonZeroU64::new(size) },
            count: None,
        };
        let layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("grounds"),
            entries: &[
                uniform(0, false, 16),
                uniform(1, true, size_of::<Told>() as u64),
                wgpu::BindGroupLayoutEntry {
                    binding: 2,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Texture { sample_type: wgpu::TextureSampleType::Float { filterable: false }, view_dimension: wgpu::TextureViewDimension::D2, multisampled: false },
                    count: None,
                },
            ],
        });
        let pipeline_layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor { label: None, bind_group_layouts: &[Some(&layout)], immediate_size: 0 });
        let pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("grounds"),
            layout: Some(&pipeline_layout),
            vertex: wgpu::VertexState { module: &shader, entry_point: Some("vs"), compilation_options: Default::default(), buffers: &[] },
            primitive: wgpu::PrimitiveState { topology: wgpu::PrimitiveTopology::TriangleStrip, ..Default::default() },
            depth_stencil: None,
            multisample: Default::default(),
            fragment: Some(wgpu::FragmentState {
                module: &shader,
                entry_point: Some("fs"),
                compilation_options: Default::default(),
                targets: &[Some(wgpu::ColorTargetState { format, blend: Some(wgpu::BlendState::PREMULTIPLIED_ALPHA_BLENDING), write_mask: wgpu::ColorWrites::ALL })],
            }),
            multiview_mask: None,
            cache: None,
        });
        let size = wgpu::Extent3d { width: SIDE, height: SIDE, depth_or_array_layers: 1 };
        let table = device.create_texture(&wgpu::TextureDescriptor {
            label: Some("noise"),
            size,
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: wgpu::TextureFormat::Rgba8Unorm,
            usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
            view_formats: &[],
            texture_binding_view_dimension: None,
        });
        queue.write_texture(table.as_image_copy(), NOISE, wgpu::TexelCopyBufferLayout { offset: 0, bytes_per_row: Some(SIDE * 4), rows_per_image: None }, size);
        Kiln { device: device.clone(), queue: queue.clone(), pipeline, layout, table: table.create_view(&Default::default()), told: told_buffer(device, 4) }
    }

    /// Sends the grounds of a frame.
    pub fn send(&mut self, grounds: &[Told]) {
        if self.told.size() < STRIDE * grounds.len() as u64 {
            self.told = told_buffer(&self.device, grounds.len().next_power_of_two() as u64)
        }
        let mut bytes = vec![0; STRIDE as usize * grounds.len()];
        for (to, g) in bytes.chunks_exact_mut(STRIDE as usize).zip(grounds) {
            to[..size_of::<Told>()].copy_from_slice(bytemuck::bytes_of(g))
        }
        self.queue.write_buffer(&self.told, 0, &bytes)
    }
    pub fn bind(&self, screen: &wgpu::Buffer) -> wgpu::BindGroup {
        self.device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: None,
            layout: &self.layout,
            entries: &[
                wgpu::BindGroupEntry { binding: 0, resource: screen.as_entire_binding() },
                wgpu::BindGroupEntry { binding: 1, resource: wgpu::BindingResource::Buffer(wgpu::BufferBinding { buffer: &self.told, offset: 0, size: std::num::NonZeroU64::new(size_of::<Told>() as u64) }) },
                wgpu::BindGroupEntry { binding: 2, resource: wgpu::BindingResource::TextureView(&self.table) },
            ],
        })
    }
    /// Draws one of those that were sent.
    pub fn draw(&self, pass: &mut wgpu::RenderPass, bind: &wgpu::BindGroup, i: usize) {
        pass.set_pipeline(&self.pipeline);
        pass.set_bind_group(0, bind, &[(STRIDE * i as u64) as u32]);
        pass.draw(0..4, 0..1)
    }

    fn picture(&mut self, g: &Ground, w: u32, h: u32) -> Option<Vec<u8>> {
        let mut told = g.told();
        told.put([w as f32 / g.size.0, 0.0, 0.0, h as f32 / g.size.1, 0.0, 0.0], Rect::new(0.0, 0.0, w as f32, h as f32)).then_some(())?;
        self.send(&[told]);
        let screen = self.device.create_buffer(&wgpu::BufferDescriptor { label: None, size: 16, usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST, mapped_at_creation: false });
        self.queue.write_buffer(&screen, 0, bytemuck::cast_slice(&[w as f32, h as f32, 0.0, 0.0]));
        let to = crate::gpu::plain_texture(&self.device, (w, h));
        let bind = self.bind(&screen);
        let mut e = self.device.create_command_encoder(&Default::default());
        {
            let view = to.create_view(&Default::default());
            let mut pass = e.begin_render_pass(&wgpu::RenderPassDescriptor {
                label: None,
                color_attachments: &[Some(wgpu::RenderPassColorAttachment { view: &view, resolve_target: None, depth_slice: None, ops: wgpu::Operations { load: wgpu::LoadOp::Clear(wgpu::Color::TRANSPARENT), store: wgpu::StoreOp::Store } })],
                depth_stencil_attachment: None,
                timestamp_writes: None,
                occlusion_query_set: None,
                multiview_mask: None,
            });
            self.draw(&mut pass, &bind, 0)
        }
        self.queue.submit([e.finish()]);
        crate::gpu::read_texture(&self.device, &self.queue, &to)
    }
}

fn told_buffer(device: &wgpu::Device, n: u64) -> wgpu::Buffer {
    device.create_buffer(&wgpu::BufferDescriptor { label: Some("grounds"), size: STRIDE * n, usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST, mapped_at_creation: false })
}

/// The picture of a ground, `w` by `h` pixels, RGBA, its colours multiplied by their opacity: for what is not the
/// screen. Can be called from any thread, and waits for the card. `None` when the computer has none that answers.
pub fn picture_of(g: &Ground, w: u32, h: u32) -> Option<Vec<u8>> {
    // A page of a browser cannot wait for its card.
    if cfg!(target_arch = "wasm32") {
        return None;
    }
    static KILN: OnceLock<Option<Mutex<Kiln>>> = OnceLock::new();
    let kiln = KILN.get_or_init(|| {
        let instance = wgpu::Instance::new(wgpu::InstanceDescriptor::new_without_display_handle_from_env());
        let adapter = pollster::block_on(instance.request_adapter(&Default::default())).ok()?;
        let (device, queue) = pollster::block_on(adapter.request_device(&wgpu::DeviceDescriptor { memory_hints: wgpu::MemoryHints::MemoryUsage, ..Default::default() })).ok()?;
        Some(Mutex::new(Kiln::new(&device, &queue, wgpu::TextureFormat::Rgba8Unorm)))
    });
    let most = wgpu::Limits::default().max_texture_dimension_2d;
    if !(1..=most).contains(&w) || !(1..=most).contains(&h) || g.size.0 <= 0.0 || g.size.1 <= 0.0 {
        return None;
    }
    kiln.as_ref()?.lock().ok()?.picture(g, w, h)
}
