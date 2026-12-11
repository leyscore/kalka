import type { Canvas, CanvasKit, Paint, Shader } from 'canvaskit-wasm'

import { mapRadii } from './css'
import type { DisplayResources } from './resources'
import type {
  DisplayColor,
  DisplayGradient,
  DisplayImageFit,
  DisplayList,
  DisplayOp,
  DisplayPaint,
  DisplayRadii,
  DisplayRect
} from './types'

/** How much macOS thickens dark text, in device pixels, measured against Chromium's glyphs. */
export const MACOS_TEXT_DILATION = 0.3

export interface DrawDisplayListOptions {
  /**
   * Device pixels per CSS pixel the canvas is drawn at. Box edges snap to device pixels at this
   * scale, as the browser snaps them, so they stay crisp; 0 leaves them where they are.
   */
  snapScale?: number
  /**
   * How much thicker the browser draws dark glyphs than their outlines, in device pixels: macOS
   * thickens the dark text it smooths, {@link MACOS_TEXT_DILATION}, which a replay there
   * matches. 0 draws the outlines as they are.
   */
  textDilation?: number
}

/** What a replay could not draw as the browser did. */
export interface DrawDisplayListResult {
  /** Fonts and images the list names that the resources lack, each once. */
  missing: string[]
  /** The most a line of text came out wider or narrower than the browser drew it, in pixels. */
  textDrift: number
}

/** A box with rounded corners as CanvasKit takes it. */
function roundRect(
  [x, y, width, height]: DisplayRect,
  radii: DisplayRadii | undefined
): Float32Array {
  const rrect = new Float32Array(12)
  rrect[0] = x
  rrect[1] = y
  rrect[2] = x + width
  rrect[3] = y + height
  if (radii) rrect.set(radii, 4)
  return rrect
}

class Player {
  private readonly missing = new Set<string>()
  private textDrift = 0
  /** A device pixel in the list's units; 0 where nothing is snapped. */
  private readonly pixel: number
  private readonly paint: Paint
  private readonly snap: (value: number) => number
  /** The stroke that thickens glyphs, in CSS pixels; 0 for none. */
  private readonly textStroke: number

  constructor(
    private readonly ck: CanvasKit,
    private readonly canvas: Canvas,
    private readonly list: DisplayList,
    private readonly resources: DisplayResources,
    options: DrawDisplayListOptions
  ) {
    this.paint = new ck.Paint()
    this.paint.setAntiAlias(true)
    const scale = options.snapScale ?? 0
    this.textStroke = (options.textDilation ?? 0) / (scale > 0 ? scale : 1)
    this.snap = scale > 0 ? (value) => Math.round(value * scale) / scale : (value) => value
    this.pixel = scale > 0 ? 1 / scale : 0
  }

  play(): DrawDisplayListResult {
    let depth = 0
    try {
      for (const op of this.list.ops) {
        if (op.op === 'restore') {
          if (depth > 0) {
            this.canvas.restore()
            depth--
          }
          continue
        }
        if (op.op === 'clip' || op.op === 'group') depth++
        this.draw(op)
      }
    } finally {
      while (depth-- > 0) this.canvas.restore()
      this.paint.delete()
    }
    return { missing: [...this.missing].sort(), textDrift: this.textDrift }
  }

  /** A box with its edges on device pixels, as the browser places backgrounds and borders. */
  private snapped([x, y, width, height]: DisplayRect): DisplayRect {
    const left = this.snap(x)
    const top = this.snap(y)
    return [left, top, this.snap(x + width) - left, this.snap(y + height) - top]
  }

  /**
   * The inner box of a border whose outer box is snapped. A side thinner than a device pixel
   * is drawn one device pixel wide, as the browser draws a border when a page is zoomed out;
   * snapped by its own edges it vanished on some sides.
   */
  private ringInner(
    outer: DisplayRect,
    inner: DisplayRect,
    snappedOuter: DisplayRect
  ): DisplayRect {
    const { pixel } = this
    const snapped = this.snapped(inner)
    if (pixel === 0) return snapped
    const side = (width: number, drawn: number) => (width > 0 && drawn < pixel ? pixel : drawn)
    const left = side(inner[0] - outer[0], snapped[0] - snappedOuter[0])
    const top = side(inner[1] - outer[1], snapped[1] - snappedOuter[1])
    const right = side(
      outer[0] + outer[2] - inner[0] - inner[2],
      snappedOuter[0] + snappedOuter[2] - snapped[0] - snapped[2]
    )
    const bottom = side(
      outer[1] + outer[3] - inner[1] - inner[3],
      snappedOuter[1] + snappedOuter[3] - snapped[1] - snapped[3]
    )
    return [
      snappedOuter[0] + left,
      snappedOuter[1] + top,
      Math.max(0, snappedOuter[2] - left - right),
      Math.max(0, snappedOuter[3] - top - bottom)
    ]
  }

  private draw(op: Exclude<DisplayOp, { op: 'restore' }>): void {
    const { ck, canvas, paint } = this
    switch (op.op) {
      case 'fill': {
        this.setPaint(op.paint)
        canvas.drawRRect(roundRect(this.snapped(op.rect), op.radii), paint)
        paint.setShader(null)
        break
      }
      case 'ring': {
        this.setPaint(op.color)
        const outer = this.snapped(op.outer)
        canvas.drawDRRect(
          roundRect(outer, op.outerRadii),
          roundRect(this.ringInner(op.outer, op.inner, outer), op.innerRadii),
          paint
        )
        break
      }
      case 'shadow':
        this.drawShadow(op)
        break
      case 'text':
        this.drawText(op)
        break
      case 'image':
        this.drawImage(op)
        break
      case 'clip':
        canvas.save()
        canvas.clipRRect(roundRect(this.snapped(op.rect), op.radii), ck.ClipOp.Intersect, true)
        break
      case 'group': {
        const layer = new ck.Paint()
        layer.setAlphaf(op.opacity)
        canvas.saveLayer(layer)
        layer.delete()
        break
      }
    }
  }

  private setPaint(fill: DisplayPaint): void {
    const { ck, paint } = this
    if ('kind' in fill) {
      const shader = this.shader(fill)
      paint.setColor(ck.Color4f(0, 0, 0, 1))
      paint.setShader(shader)
      shader.delete()
      return
    }
    paint.setColor(ck.Color4f(...fill))
  }

  private shader(gradient: DisplayGradient): Shader {
    const { ck } = this
    const colors = gradient.stops.map(([, r, g, b, a]) => ck.Color4f(r, g, b, a))
    const places = gradient.stops.map(([place]) => place)
    // CSS blends gradient colors premultiplied.
    const premultiplied = 1
    if (gradient.kind === 'linear') {
      return ck.Shader.MakeLinearGradient(
        [...gradient.from],
        [...gradient.to],
        colors,
        places,
        ck.TileMode.Clamp,
        undefined,
        premultiplied
      )
    }
    const [x, y] = gradient.center
    if (gradient.kind === 'radial') {
      // A circle of the horizontal radius, squeezed or stretched to the vertical one.
      const matrix = ck.Matrix.multiply(
        ck.Matrix.translated(x, y),
        ck.Matrix.scaled(1, gradient.radiusY / gradient.radiusX),
        ck.Matrix.translated(-x, -y)
      )
      return ck.Shader.MakeRadialGradient(
        [x, y],
        gradient.radiusX,
        colors,
        places,
        ck.TileMode.Clamp,
        matrix,
        premultiplied
      )
    }
    // CSS starts a conic gradient at the top; Skia starts a sweep at the right.
    const matrix = ck.Matrix.rotated(((gradient.angle - 90) * Math.PI) / 180, x, y)
    return ck.Shader.MakeSweepGradient(
      x,
      y,
      colors,
      places,
      ck.TileMode.Clamp,
      matrix,
      premultiplied
    )
  }

  private drawShadow(op: Extract<DisplayOp, { op: 'shadow' }>): void {
    const { ck, canvas } = this
    const paint = new ck.Paint()
    paint.setAntiAlias(true)
    paint.setColor(ck.Color4f(...op.color))
    // A CSS blur radius is twice the standard deviation of the blur it names.
    const sigma = op.blur / 2
    const filter = sigma > 0 ? ck.MaskFilter.MakeBlur(ck.BlurStyle.Normal, sigma, true) : null
    if (filter) paint.setMaskFilter(filter)
    const box = roundRect(this.snapped(op.rect), op.radii)
    const [x, y, width, height] = op.rect
    canvas.save()
    if (op.inset) {
      // Drawn inside the box, by the frame around the hole the shadow leaves.
      canvas.clipRRect(box, ck.ClipOp.Intersect, true)
      const shrink = (radius: number) => Math.max(0, radius - op.spread)
      const hole = roundRect(
        [
          x + op.x + op.spread,
          y + op.y + op.spread,
          Math.max(0, width - op.spread * 2),
          Math.max(0, height - op.spread * 2)
        ],
        op.radii ? mapRadii(op.radii, shrink) : undefined
      )
      const reach = Math.abs(op.x) + Math.abs(op.y) + op.blur * 2 + Math.abs(op.spread) + 1
      const frame = roundRect(
        [x - reach, y - reach, width + reach * 2, height + reach * 2],
        undefined
      )
      canvas.drawDRRect(frame, hole, paint)
    } else {
      // Drawn outside the box only: what the box covers shows through where it is transparent.
      canvas.clipRRect(box, ck.ClipOp.Difference, true)
      const grow = (radius: number) => (radius > 0 ? Math.max(0, radius + op.spread) : 0)
      const cast = roundRect(
        [
          x + op.x - op.spread,
          y + op.y - op.spread,
          Math.max(0, width + op.spread * 2),
          Math.max(0, height + op.spread * 2)
        ],
        op.radii ? mapRadii(op.radii, grow) : undefined
      )
      canvas.drawRRect(cast, paint)
    }
    canvas.restore()
    filter?.delete()
    paint.delete()
  }

  private drawText(op: Extract<DisplayOp, { op: 'text' }>): void {
    const { ck, canvas, paint } = this
    const shaped = this.resources.shape(this.list, op)
    if (!shaped) {
      this.missing.add(`font:${this.list.fonts.at(op.font)?.families.at(0) ?? op.font}`)
      return
    }
    if (shaped.unresolved) this.missing.add(`glyphs:${shaped.family}`)
    this.textDrift = Math.max(this.textDrift, Math.abs(shaped.width - op.width))
    // The browser rounds a font's ascent to whole pixels and sets the baseline that far down.
    const y = op.top + Math.round(shaped.ascent) - shaped.ascent
    paint.setColor(ck.Color4f(...op.color))
    const drawRuns = () => {
      for (const run of shaped.runs) {
        canvas.drawGlyphs(run.glyphs, run.positions, op.x, y, shaped.font, paint)
      }
    }
    if (shaped.variation) {
      // A variable font's line is drawn whole, at its weight; no stroke thickens it.
      const paragraph = this.resources.paragraph(op, shaped.variation, op.color)
      canvas.drawParagraph(paragraph, op.x, y)
      paragraph.delete()
    } else drawRuns()
    // Thickened by a stroke around each glyph; drawn twice, see-through text would darken.
    if (!shaped.variation && this.textStroke > 0 && op.color[3] === 1 && isDark(op.color)) {
      paint.setStyle(ck.PaintStyle.Stroke)
      paint.setStrokeWidth(this.textStroke)
      paint.setStrokeJoin(ck.StrokeJoin.Round)
      drawRuns()
      paint.setStyle(ck.PaintStyle.Fill)
    }
    if (!op.underline && !op.strike) return
    const thickness = Math.max(1, Math.round(op.size / 14))
    const baseline = op.top + Math.round(shaped.ascent)
    if (op.underline) {
      const top = baseline + Math.max(1, Math.round(op.size / 10))
      canvas.drawRect(ck.XYWHRect(op.x, top, op.width, thickness), paint)
    }
    if (op.strike) {
      const top = baseline - Math.round(op.size * 0.3)
      canvas.drawRect(ck.XYWHRect(op.x, top, op.width, thickness), paint)
    }
  }

  private drawImage(op: Extract<DisplayOp, { op: 'image' }>): void {
    const { ck, canvas } = this
    const source = this.list.images.at(op.image)
    const image = source === undefined ? undefined : this.resources.image(source)
    if (!image) {
      this.missing.add(`image:${op.image}`)
      return
    }
    const rect = this.snapped(op.rect)
    const [x, y, width, height] = rect
    const [drawnWidth, drawnHeight] = fitted(op.fit, image.width(), image.height(), width, height)
    const left = x + (width - drawnWidth) / 2
    const top = y + (height - drawnHeight) / 2
    canvas.save()
    canvas.clipRRect(roundRect(rect, op.radii), ck.ClipOp.Intersect, true)
    canvas.drawImageRectOptions(
      image,
      ck.XYWHRect(0, 0, image.width(), image.height()),
      ck.XYWHRect(left, top, drawnWidth, drawnHeight),
      ck.FilterMode.Linear,
      ck.MipmapMode.Linear,
      null
    )
    canvas.restore()
  }
}

/** Whether a color is dark enough that macOS thickens text drawn in it; light text stays thin. */
function isDark([r, g, b]: DisplayColor): boolean {
  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 0.5
}

/** The size an image is drawn at in a box, as CSS `object-fit` sizes it. */
export function fitted(
  fit: DisplayImageFit,
  imageWidth: number,
  imageHeight: number,
  width: number,
  height: number
): [number, number] {
  if (fit === 'fill' || imageWidth <= 0 || imageHeight <= 0) return [width, height]
  if (fit === 'none') return [imageWidth, imageHeight]
  const contain = Math.min(width / imageWidth, height / imageHeight)
  const cover = Math.max(width / imageWidth, height / imageHeight)
  const scales = { cover, contain, 'scale-down': Math.min(1, contain) }
  const scale = scales[fit]
  return [imageWidth * scale, imageHeight * scale]
}

/**
 * Replays a display list on a canvas, in CSS pixels from the canvas's origin: the caller scales
 * and places the canvas. Text is shaped with the font files in `resources`, at the places the
 * browser put each line.
 */
export function drawDisplayList(
  ck: CanvasKit,
  canvas: Canvas,
  list: DisplayList,
  resources: DisplayResources,
  options: DrawDisplayListOptions = {}
): DrawDisplayListResult {
  return new Player(ck, canvas, list, resources, options).play()
}
