// This Source Code Form is subject to the terms of the Mozilla Public License, v. 2.0. If a copy of the MPL was not
// distributed with this file, You can obtain one at https://mozilla.org/MPL/2.0/.
use crate::atlas::{LAYER, Room, Slot};
use crate::ground::Kiln;
use crate::scene::{Color, Kind, Quad, Rect, Scene};
use crate::text::{MASKS, Text};
use bytemuck::Zeroable;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};

/// A picture kept on the graphics card, named by its place. 1024 pixels a side at most: larger ones
/// are cut by who owns them.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Picture {
    slot: Slot,
    pub w: u32,
    pub h: u32,
}

/// A small square of the window as it was shown, to say the colours it has.
#[derive(Clone, Debug, PartialEq)]
pub struct Glimpse {
    /// Its middle, in physical pixels from the window's corner.
    pub at: (i32, i32),
    /// An odd number of pixels.
    pub side: u32,
    /// RGBA, line after line.
    pub pixels: Vec<u8>,
}
impl Glimpse {
    /// A pixel, counted from the middle.
    pub fn pixel(&self, dx: i32, dy: i32) -> Option<Color> {
        let half = self.side as i32 / 2;
        let (x, y) = (dx + half, dy + half);
        let i = (0..self.side as i32).contains(&x).then_some(((y * self.side as i32 + x) * 4) as usize)?;
        Some(Color(u32::from_be_bytes(self.pixels.get(i..i + 4)?.try_into().ok()?)))
    }
}
/// One on its way back from the card.
struct Awaited {
    at: (i32, i32),
    side: u32,
    buffer: wgpu::Buffer,
    here: Arc<AtomicBool>,
}

/// The graphics card, and what it keeps from one frame to the next.
pub struct Gpu {
    device: wgpu::Device,
    queue: wgpu::Queue,
    instance: wgpu::Instance,
    adapter: wgpu::Adapter,
    surface: Option<Sheet>,
    /// The other windows drawn with the same pictures, each with its number.
    others: Vec<(u32, Sheet)>,
    /// The window it draws in now.
    on: u32,
    /// What is drawn into without a window, for tests and pictures of the app.
    plain: Option<wgpu::Texture>,
    pipeline: wgpu::RenderPipeline,
    layout: wgpu::BindGroupLayout,
    sampler: wgpu::Sampler,
    uniform: wgpu::Buffer,
    masks: wgpu::Texture,
    pictures: wgpu::Texture,
    bind: wgpu::BindGroup,
    /// Made when a first live background is drawn.
    kiln: Option<Kiln>,
    quads: wgpu::Buffer,
    all: Vec<Quad>,
    /// What the last frame was drawn over.
    back: Color,
    glimpse: Option<Awaited>,
    format: wgpu::TextureFormat,
    room: Room,
    /// Bytes of pictures sent since they were last handed to the card.
    sent: usize,
    /// The most layers of 4 MB the pictures may take.
    pub most_layers: u32,
    size: (u32, u32),
}

/// What a window gives to draw in.
type Sheet = (wgpu::Surface<'static>, wgpu::SurfaceConfiguration);

/// Most bytes of pictures that wait to be sent.
const SENT: usize = 16 << 20;

fn pictures_texture(device: &wgpu::Device, layers: u32) -> wgpu::Texture {
    device.create_texture(&wgpu::TextureDescriptor {
        label: Some("pictures"),
        size: wgpu::Extent3d { width: LAYER, height: LAYER, depth_or_array_layers: layers },
        mip_level_count: 1,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format: wgpu::TextureFormat::Rgba8Unorm,
        usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST | wgpu::TextureUsages::COPY_SRC,
        view_formats: &[],
        // Said for OpenGL, which must know when there is a single layer.
        texture_binding_view_dimension: Some(wgpu::TextureViewDimension::D2Array),
    })
}

/// Makes a window ready to be drawn in. All of them take the same colours, those the card was made ready for.
fn sheet(s: wgpu::Surface<'static>, adapter: &wgpu::Adapter, device: &wgpu::Device, format: Option<wgpu::TextureFormat>, size: (u32, u32)) -> Result<Sheet, String> {
    let caps = s.get_capabilities(adapter);
    // Not an sRGB one: colours blend as they are written, as in a browser.
    let plain = |f: &wgpu::TextureFormat| format.map_or(matches!(f, wgpu::TextureFormat::Bgra8Unorm | wgpu::TextureFormat::Rgba8Unorm), |w| *f == w);
    let format = caps.formats.iter().copied().find(plain).ok_or("this screen takes no plain 8-bit colours")?;
    let mut config = s.get_default_config(adapter, size.0, size.1).ok_or("this graphics card cannot draw in this window")?;
    config.format = format;
    config.present_mode = wgpu::PresentMode::AutoVsync;
    config.desired_maximum_frame_latency = 1;
    config.view_formats = vec![];
    s.configure(device, &config);
    Ok((s, config))
}

impl Gpu {
    /// For a window. `size` is in physical pixels. What the system prefers comes first; where its driver fails, the
    /// other ways to the same card are tried.
    pub fn for_window<W: Into<wgpu::SurfaceTarget<'static>> + Clone>(target: W, size: (u32, u32)) -> Result<Gpu, String> {
        let on = |backends: Option<wgpu::Backends>| {
            let mut d = wgpu::InstanceDescriptor::new_without_display_handle_from_env();
            d.backends = backends.unwrap_or(d.backends);
            let instance = wgpu::Instance::new(d);
            let surface = instance.create_surface(target.clone()).map_err(|e| e.to_string())?;
            pollster::block_on(Gpu::start(instance, Some(surface), size))
        };
        on(None).or_else(|e| {
            let others = [wgpu::Backends::DX12, wgpu::Backends::VULKAN, wgpu::Backends::GL];
            others.into_iter().filter(|_| !cfg!(target_os = "macos")).find_map(|b| on(Some(b)).ok()).ok_or(e)
        })
    }
    /// For the canvas of a page: a browser says later whether it lets one draw.
    #[cfg(target_arch = "wasm32")]
    pub async fn for_page(canvas: web_sys::HtmlCanvasElement, size: (u32, u32)) -> Result<Gpu, String> {
        // Not WebGPU: far fewer browsers have it, and one way to draw is enough to look after.
        let mut d = wgpu::InstanceDescriptor::new_without_display_handle();
        d.backends = wgpu::Backends::GL;
        let instance = wgpu::Instance::new(d);
        let surface = instance.create_surface(wgpu::SurfaceTarget::Canvas(canvas)).map_err(|e| e.to_string())?;
        Gpu::start(instance, Some(surface), size).await
    }
    /// Without a window: `read` gives the pixels.
    pub fn plain(size: (u32, u32)) -> Result<Gpu, String> {
        pollster::block_on(Gpu::start(wgpu::Instance::new(wgpu::InstanceDescriptor::new_without_display_handle_from_env()), None, size))
    }

    async fn start(instance: wgpu::Instance, surface: Option<wgpu::Surface<'static>>, size: (u32, u32)) -> Result<Gpu, String> {
        let adapter = instance.request_adapter(&wgpu::RequestAdapterOptions {
            power_preference: wgpu::PowerPreference::LowPower,
            compatible_surface: surface.as_ref(),
            ..Default::default()
        })
        .await
        .map_err(|e| e.to_string())?;
        let (device, queue) = adapter.request_device(&wgpu::DeviceDescriptor {
            label: Some("kalka"),
            // The largest window follows the largest screen.
            required_limits: if cfg!(target_arch = "wasm32") { adapter.limits() } else { wgpu::Limits::default().using_resolution(adapter.limits()) },
            memory_hints: wgpu::MemoryHints::MemoryUsage,
            ..Default::default()
        })
        .await
        .map_err(|e| e.to_string())?;

        let size = (size.0.max(1), size.1.max(1));
        let mut format = wgpu::TextureFormat::Rgba8Unorm;
        let surface = match surface {
            None => None,
            Some(s) => {
                let s = sheet(s, &adapter, &device, None, size)?;
                format = s.1.format;
                Some(s)
            }
        };

        let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor { label: Some("quads"), source: wgpu::ShaderSource::Wgsl(concat!(include_str!("vision.wgsl"), include_str!("shader.wgsl")).into()) });
        let texture = |binding, dim| wgpu::BindGroupLayoutEntry {
            binding,
            visibility: wgpu::ShaderStages::FRAGMENT,
            ty: wgpu::BindingType::Texture { sample_type: wgpu::TextureSampleType::Float { filterable: true }, view_dimension: dim, multisampled: false },
            count: None,
        };
        let layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: None,
            entries: &[
                wgpu::BindGroupLayoutEntry {
                    binding: 0,
                    visibility: wgpu::ShaderStages::VERTEX,
                    ty: wgpu::BindingType::Buffer { ty: wgpu::BufferBindingType::Uniform, has_dynamic_offset: false, min_binding_size: None },
                    count: None,
                },
                texture(1, wgpu::TextureViewDimension::D2),
                texture(2, wgpu::TextureViewDimension::D2Array),
                wgpu::BindGroupLayoutEntry { binding: 3, visibility: wgpu::ShaderStages::FRAGMENT, ty: wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Filtering), count: None },
            ],
        });
        let pipeline_layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor { label: None, bind_group_layouts: &[Some(&layout)], immediate_size: 0 });
        const FIELDS: [wgpu::VertexAttribute; 10] =
            wgpu::vertex_attr_array![0 => Float32x4, 1 => Float32x4, 2 => Float32x4, 3 => Float32x4, 4 => Float32x4, 5 => Unorm8x4, 6 => Unorm8x4, 7 => Unorm8x4, 8 => Uint32, 9 => Uint32];
        let pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("quads"),
            layout: Some(&pipeline_layout),
            vertex: wgpu::VertexState {
                module: &shader,
                entry_point: Some("vs"),
                compilation_options: Default::default(),
                buffers: &[Some(wgpu::VertexBufferLayout { array_stride: size_of::<Quad>() as u64, step_mode: wgpu::VertexStepMode::Instance, attributes: &FIELDS })],
            },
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
        let sampler = device.create_sampler(&wgpu::SamplerDescriptor { mag_filter: wgpu::FilterMode::Linear, min_filter: wgpu::FilterMode::Linear, ..Default::default() });
        let uniform = device.create_buffer(&wgpu::BufferDescriptor { label: None, size: 16, usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST, mapped_at_creation: false });
        let masks = device.create_texture(&wgpu::TextureDescriptor {
            label: Some("masks"),
            size: wgpu::Extent3d { width: MASKS, height: MASKS, depth_or_array_layers: 1 },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: wgpu::TextureFormat::R8Unorm,
            usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
            view_formats: &[],
            texture_binding_view_dimension: None,
        });
        let pictures = pictures_texture(&device, 1);
        let mut room = Room::default();
        room.add_layer();
        let bind = bind_group(&device, &layout, &uniform, &masks, &pictures, &sampler);
        let quads = quads_buffer(&device, 4096);
        let plain = surface.is_none().then(|| plain_texture(&device, size));
        Ok(Gpu { device, queue, instance, adapter, surface, others: vec![], on: 0, plain, pipeline, layout, sampler, uniform, masks, pictures, bind, kiln: None, quads, all: vec![], back: Color::BLACK, glimpse: None, format, room, sent: 0, most_layers: 128, size })
    }

    /// One more window, drawn with the same card and the same pictures. The first one is 0.
    pub fn add_window(&mut self, on: u32, target: impl Into<wgpu::SurfaceTarget<'static>>, size: (u32, u32)) -> Result<(), String> {
        let s = self.instance.create_surface(target).map_err(|e| e.to_string())?;
        let s = sheet(s, &self.adapter, &self.device, Some(self.format), (size.0.max(1), size.1.max(1)))?;
        self.others.push((on, s));
        Ok(())
    }
    /// What is drawn from now on is in this window.
    pub fn turn_to(&mut self, on: u32) {
        if let Some(i) = self.others.iter().position(|o| o.0 == on)
            && let Some(now) = &mut self.surface
        {
            std::mem::swap(&mut self.others[i].1, now);
            self.others[i].0 = std::mem::replace(&mut self.on, on);
            self.size = (now.1.width, now.1.height);
            // What was looked at was in the other one.
            self.glimpse = None
        }
    }
    /// A window that closed, not the one drawn in.
    pub fn drop_window(&mut self, on: u32) {
        self.others.retain(|o| o.0 != on)
    }

    pub fn size(&self) -> (u32, u32) {
        self.size
    }
    pub fn resize(&mut self, w: u32, h: u32) {
        if w == 0 || h == 0 || (w, h) == self.size {
            return;
        }
        self.size = (w, h);
        if let Some((s, c)) = &mut self.surface {
            (c.width, c.height) = (w, h);
            s.configure(&self.device, c)
        } else {
            self.plain = Some(plain_texture(&self.device, self.size))
        }
    }

    /// Keeps a picture: RGBA, its colours multiplied by their opacity. `None` when there is no room
    /// left within `most_layers`: free some and ask again.
    pub fn add(&mut self, w: u32, h: u32, pixels: &[u8]) -> Option<Picture> {
        debug_assert_eq!(pixels.len(), (w * h * 4) as usize);
        if w == 0 || h == 0 || w > LAYER || h > LAYER {
            return None;
        }
        let slot = match self.room.take(w, h) {
            Some(s) => s,
            None => {
                self.grow()?;
                self.room.take(w, h)?
            }
        };
        let p = Picture { slot, w, h };
        self.write(&self.pictures, (slot.x, slot.y, slot.layer), (w, h), 4, pixels);
        self.sent += pixels.len();
        if self.sent > SENT {
            // What is sent waits in memory for the next frame, that may not come while the window is hidden.
            self.queue.submit([]);
            // Only frees what is done with: that it fails changes nothing.
            let _ = self.device.poll(wgpu::PollType::Poll);
            self.sent = 0
        }
        Some(p)
    }
    pub fn free(&mut self, p: Picture) {
        self.room.give_back(p.slot)
    }
    /// Texels the pictures take, 4 bytes each: less than the card keeps for them.
    pub fn picture_texels(&self) -> u64 {
        self.room.used
    }
    /// Gives the card back what pictures no longer need, when it is worth the copy. Not in the middle of
    /// a gesture.
    pub fn tidy(&mut self) {
        let (had, spare) = (self.room.layers(), self.room.spare());
        if spare < 4 || spare * 3 < had {
            return;
        }
        // One stays for what comes next.
        self.room.drop_layers(spare - 1);
        self.resize_pictures(had - spare + 1)
    }
    /// Megabytes the pictures take on the card.
    pub fn picture_megabytes(&self) -> u32 {
        self.room.layers() * 4
    }

    fn write(&self, texture: &wgpu::Texture, at: (u32, u32, u32), size: (u32, u32), depth: u32, bytes: &[u8]) {
        self.queue.write_texture(
            wgpu::TexelCopyTextureInfo { texture, mip_level: 0, origin: wgpu::Origin3d { x: at.0, y: at.1, z: at.2 }, aspect: wgpu::TextureAspect::All },
            bytes,
            wgpu::TexelCopyBufferLayout { offset: 0, bytes_per_row: Some(size.0 * depth), rows_per_image: None },
            wgpu::Extent3d { width: size.0, height: size.1, depth_or_array_layers: 1 },
        )
    }

    /// Adds layers: as many again, eight at most.
    fn grow(&mut self) -> Option<()> {
        let had = self.room.layers();
        let more = had.clamp(1, 8).min(self.most_layers.saturating_sub(had));
        if more == 0 {
            return None;
        }
        self.resize_pictures(had + more);
        for _ in 0..more {
            self.room.add_layer()
        }
        Some(())
    }
    fn resize_pictures(&mut self, layers: u32) {
        let to = pictures_texture(&self.device, layers);
        let both = layers.min(self.pictures.depth_or_array_layers());
        let mut e = self.device.create_command_encoder(&Default::default());
        e.copy_texture_to_texture(self.pictures.as_image_copy(), to.as_image_copy(), wgpu::Extent3d { width: LAYER, height: LAYER, depth_or_array_layers: both });
        self.queue.submit([e.finish()]);
        self.pictures = to;
        self.bind = bind_group(&self.device, &self.layout, &self.uniform, &self.masks, &self.pictures, &self.sampler)
    }

    /// Draws a frame. `false` when the window took none: hidden, or being resized.
    pub fn draw(&mut self, scene: &Scene, text: &mut Text, back: Color) -> bool {
        for m in text.uploads() {
            self.write(&self.masks, (m.x, m.y, 0), (m.w, m.h), 1, &m.bytes)
        }
        self.back = back;
        self.all.clear();
        for l in &scene.levels {
            self.all.extend_from_slice(l)
        }
        if self.quads.size() < (self.all.len() * size_of::<Quad>()) as u64 {
            self.quads = quads_buffer(&self.device, self.all.len().next_power_of_two())
        }
        self.queue.write_buffer(&self.quads, 0, bytemuck::cast_slice(&self.all));
        if !scene.grounds.is_empty() {
            self.kiln.get_or_insert_with(|| Kiln::new(&self.device, &self.queue, self.format)).send(&scene.grounds)
        }
        self.queue.write_buffer(&self.uniform, 0, bytemuck::cast_slice(&[self.size.0 as f32, self.size.1 as f32, 0.0, 0.0]));

        let frame = self.surface.as_ref().and_then(|(s, c)| match s.get_current_texture() {
            wgpu::CurrentSurfaceTexture::Success(t) | wgpu::CurrentSurfaceTexture::Suboptimal(t) => Some(t),
            wgpu::CurrentSurfaceTexture::Outdated | wgpu::CurrentSurfaceTexture::Lost => {
                s.configure(&self.device, c);
                match s.get_current_texture() {
                    wgpu::CurrentSurfaceTexture::Success(t) | wgpu::CurrentSurfaceTexture::Suboptimal(t) => Some(t),
                    _ => None,
                }
            }
            _ => None,
        });
        let Some(target) = frame.as_ref().map(|f| &f.texture).or(self.plain.as_ref()) else {
            // What was written waits for a submission, its memory with it: a window out of sight would fill the card.
            self.queue.submit([]);
            return false;
        };
        let mut e = self.device.create_command_encoder(&Default::default());
        self.pass(&mut e, target, &self.bind, &self.uniform);
        self.queue.submit([e.finish()]);
        if let Some(f) = frame {
            self.queue.present(f)
        }
        true
    }

    /// Draws the quads that were sent.
    fn pass(&self, e: &mut wgpu::CommandEncoder, target: &wgpu::Texture, bind: &wgpu::BindGroup, screen: &wgpu::Buffer) {
        let view = target.create_view(&Default::default());
        let c = self.back.0.to_be_bytes().map(|v| v as f64 / 255.0);
        let mut pass = e.begin_render_pass(&wgpu::RenderPassDescriptor {
            label: None,
            color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                view: &view,
                resolve_target: None,
                depth_slice: None,
                ops: wgpu::Operations { load: wgpu::LoadOp::Clear(wgpu::Color { r: c[0], g: c[1], b: c[2], a: c[3] }), store: wgpu::StoreOp::Store },
            })],
            depth_stencil_attachment: None,
            timestamp_writes: None,
            occlusion_query_set: None,
            multiview_mask: None,
        });
        pass.set_vertex_buffer(0, self.quads.slice(..));
        let run = |pass: &mut wgpu::RenderPass, from: usize, to: usize| {
            if from < to {
                pass.set_pipeline(&self.pipeline);
                pass.set_bind_group(0, bind, &[]);
                pass.draw(0..4, from as u32..to as u32)
            }
        };
        let mut from = 0;
        if let Some(kiln) = &self.kiln {
            let mut of = None;
            for (i, q) in self.all.iter().enumerate().filter(|(_, q)| q.kind == Kind::Ground as u32) {
                run(&mut pass, from, i);
                kiln.draw(&mut pass, of.get_or_insert_with(|| kiln.bind(screen)), q.params[0] as usize);
                from = i + 1
            }
        }
        run(&mut pass, from, self.all.len())
    }

    /// Asks for the pixels around a place of the last frame drawn. The window itself cannot be read: this
    /// part of it is drawn again, and `glimpse` gives it once the card is done. One at a time: a new one
    /// takes the place of the last.
    pub fn look_at(&mut self, at: (i32, i32), side: u32) {
        let side = side | 1;
        let from = [at.0 - side as i32 / 2, at.1 - side as i32 / 2].map(|v| v as f32);
        let screen = self.device.create_buffer(&wgpu::BufferDescriptor { label: None, size: 16, usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST, mapped_at_creation: false });
        self.queue.write_buffer(&screen, 0, bytemuck::cast_slice(&[side as f32, side as f32, from[0], from[1]]));
        let bind = bind_group(&self.device, &self.layout, &screen, &self.masks, &self.pictures, &self.sampler);
        let to = drawn_texture(&self.device, (side, side), self.format);
        let row = (side * 4).next_multiple_of(wgpu::COPY_BYTES_PER_ROW_ALIGNMENT);
        let buffer = self.device.create_buffer(&wgpu::BufferDescriptor { label: None, size: (row * side) as u64, usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ, mapped_at_creation: false });
        let mut e = self.device.create_command_encoder(&Default::default());
        self.pass(&mut e, &to, &bind, &screen);
        e.copy_texture_to_buffer(
            to.as_image_copy(),
            wgpu::TexelCopyBufferInfo { buffer: &buffer, layout: wgpu::TexelCopyBufferLayout { offset: 0, bytes_per_row: Some(row), rows_per_image: None } },
            to.size(),
        );
        self.queue.submit([e.finish()]);
        let here = Arc::new(AtomicBool::new(false));
        let done = here.clone();
        buffer.slice(..).map_async(wgpu::MapMode::Read, move |r| done.store(r.is_ok(), Ordering::Release));
        self.glimpse = Some(Awaited { at, side, buffer, here })
    }
    pub fn is_looking(&self) -> bool {
        self.glimpse.is_some()
    }
    /// What `look_at` asked for, once. Never waits.
    pub fn glimpse(&mut self) -> Option<Glimpse> {
        self.glimpse.as_ref()?;
        // Only runs what is done with: that it fails changes nothing.
        let _ = self.device.poll(wgpu::PollType::Poll);
        let g = self.glimpse.take_if(|g| g.here.load(Ordering::Acquire))?;
        let all = g.buffer.slice(..).get_mapped_range().ok()?;
        let line = (g.side * 4) as usize;
        let mut pixels: Vec<u8> = all.chunks((line as u32).next_multiple_of(wgpu::COPY_BYTES_PER_ROW_ALIGNMENT) as usize).flat_map(|r| &r[..line]).copied().collect();
        if self.format == wgpu::TextureFormat::Bgra8Unorm {
            pixels.as_chunks_mut::<4>().0.iter_mut().for_each(|p| p.swap(0, 2))
        }
        Some(Glimpse { at: g.at, side: g.side, pixels })
    }

    /// The pixels of the last frame drawn without a window, RGBA.
    pub fn read(&self) -> Option<Vec<u8>> {
        read_texture(&self.device, &self.queue, self.plain.as_ref()?)
    }
}

pub(crate) fn read_texture(device: &wgpu::Device, queue: &wgpu::Queue, t: &wgpu::Texture) -> Option<Vec<u8>> {
    let (w, h) = (t.width(), t.height());
    let row = (w * 4).next_multiple_of(wgpu::COPY_BYTES_PER_ROW_ALIGNMENT);
    let buffer = device.create_buffer(&wgpu::BufferDescriptor { label: None, size: (row * h) as u64, usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ, mapped_at_creation: false });
    let mut e = device.create_command_encoder(&Default::default());
    e.copy_texture_to_buffer(
        t.as_image_copy(),
        wgpu::TexelCopyBufferInfo { buffer: &buffer, layout: wgpu::TexelCopyBufferLayout { offset: 0, bytes_per_row: Some(row), rows_per_image: None } },
        wgpu::Extent3d { width: w, height: h, depth_or_array_layers: 1 },
    );
    queue.submit([e.finish()]);
    buffer.slice(..).map_async(wgpu::MapMode::Read, |_| {});
    device.poll(wgpu::PollType::wait_indefinitely()).ok()?;
    let all = buffer.slice(..).get_mapped_range().ok()?;
    let mut out = Vec::with_capacity((w * h * 4) as usize);
    for r in all.chunks_exact(row as usize) {
        out.extend_from_slice(&r[..(w * 4) as usize])
    }
    Some(out)
}

pub(crate) fn plain_texture(device: &wgpu::Device, size: (u32, u32)) -> wgpu::Texture {
    drawn_texture(device, size, wgpu::TextureFormat::Rgba8Unorm)
}
/// One to draw into and read from.
fn drawn_texture(device: &wgpu::Device, size: (u32, u32), format: wgpu::TextureFormat) -> wgpu::Texture {
    device.create_texture(&wgpu::TextureDescriptor {
        label: Some("plain"),
        size: wgpu::Extent3d { width: size.0, height: size.1, depth_or_array_layers: 1 },
        mip_level_count: 1,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format,
        usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::COPY_SRC,
        view_formats: &[],
        texture_binding_view_dimension: None,
    })
}

fn quads_buffer(device: &wgpu::Device, n: usize) -> wgpu::Buffer {
    device.create_buffer(&wgpu::BufferDescriptor { label: Some("quads"), size: (n * size_of::<Quad>()) as u64, usage: wgpu::BufferUsages::VERTEX | wgpu::BufferUsages::COPY_DST, mapped_at_creation: false })
}

fn bind_group(device: &wgpu::Device, layout: &wgpu::BindGroupLayout, uniform: &wgpu::Buffer, masks: &wgpu::Texture, pictures: &wgpu::Texture, sampler: &wgpu::Sampler) -> wgpu::BindGroup {
    let masks = masks.create_view(&Default::default());
    let pictures = pictures.create_view(&wgpu::TextureViewDescriptor { dimension: Some(wgpu::TextureViewDimension::D2Array), ..Default::default() });
    let entry = |binding, resource| wgpu::BindGroupEntry { binding, resource };
    device.create_bind_group(&wgpu::BindGroupDescriptor {
        label: None,
        layout,
        entries: &[
            entry(0, uniform.as_entire_binding()),
            entry(1, wgpu::BindingResource::TextureView(&masks)),
            entry(2, wgpu::BindingResource::TextureView(&pictures)),
            entry(3, wgpu::BindingResource::Sampler(sampler)),
        ],
    })
}

impl Scene {
    /// Draws a picture over `r`, in points.
    pub fn image(&mut self, r: Rect, p: Picture, radius: f32, alpha: f32) {
        self.place(r, p, radius, alpha, false)
    }
    /// The same, turned around the middle of `r`: `angle` in radians, clockwise.
    pub fn image_turned(&mut self, r: Rect, p: Picture, alpha: f32, angle: f32) {
        let (x, y) = (p.slot.x as f32, p.slot.y as f32);
        self.picture_turned(r, [x, y, x + p.w as f32, y + p.h as f32], p.slot.layer, alpha, angle)
    }
    /// The same, its pixels as squares when it is enlarged.
    pub fn pixels(&mut self, r: Rect, p: Picture) {
        self.place(r, p, 0.0, 1.0, true)
    }
    /// A picture turning into another, each where it goes and with its share. Where both are, they add up:
    /// one drawn over the other would let what is behind show through, or darken what is half clear.
    pub fn blend(&mut self, all: [(Rect, Picture, f32); 2]) {
        let part = |i: usize, r: &Rect| {
            let (at, p, _) = all[i];
            let (kx, ky) = (p.w as f32 / at.w, p.h as f32 / at.h);
            let (x, y) = (p.slot.x as f32 + (r.x - at.x) * kx, p.slot.y as f32 + (r.y - at.y) * ky);
            [x, y, x + r.w * kx, y + r.h * ky]
        };
        let both = all[0].0.cut(&all[1].0);
        if !both.is_empty() {
            self.pictures(both, [part(0, &both), part(1, &both)], all.map(|a| a.1.slot.layer), all.map(|a| a.2))
        }
        for (i, (at, p, share)) in all.into_iter().enumerate() {
            let rest = if both.is_empty() {
                vec![at]
            } else {
                let (low, right) = (both.bottom(), both.right());
                vec![Rect::new(at.x, at.y, at.w, both.y - at.y), Rect::new(at.x, low, at.w, at.bottom() - low), Rect::new(at.x, both.y, both.x - at.x, both.h), Rect::new(right, both.y, at.right() - right, both.h)]
            };
            for r in rest.iter().filter(|r| !r.is_empty()) {
                self.picture(*r, part(i, r), p.slot.layer, 0.0, share, false)
            }
        }
    }
    fn place(&mut self, r: Rect, p: Picture, radius: f32, alpha: f32, square: bool) {
        let (x, y) = (p.slot.x as f32, p.slot.y as f32);
        self.picture(r, [x, y, x + p.w as f32, y + p.h as f32], p.slot.layer, radius, alpha, square)
    }
}

const _: () = assert!(size_of::<Quad>() == 100);
#[allow(dead_code)]
fn quads_are_plain() -> Quad {
    Quad::zeroed()
}

#[cfg(all(test, target_os = "linux"))]
mod tests {
    use super::*;
    use crate::Rect;

    fn megabytes() -> usize {
        let all = std::fs::read_to_string("/proc/self/statm").unwrap();
        all.split(' ').nth(1).unwrap().parse::<usize>().unwrap() * 4 / 1024
    }

    #[test]
    fn a_window_out_of_sight_keeps_no_memory() {
        let Ok(mut g) = Gpu::plain((64, 64)) else { return };
        let (mut s, mut text) = (Scene::new(1.0), Text::new());
        for i in 0..2000 {
            s.fill(Rect::new(i as f32, 0.0, 4.0, 4.0), Color::WHITE)
        }
        assert!(g.draw(&s, &mut text, Color::BLACK));
        // What a window gives when nothing of it is seen: nowhere to draw.
        g.plain = None;
        let had = megabytes();
        for _ in 0..1000 {
            assert!(!g.draw(&s, &mut text, Color::BLACK))
        }
        let more = megabytes().saturating_sub(had);
        assert!(more < 40, "{more} MB more after 1000 frames that nobody saw")
    }
}
