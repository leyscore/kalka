import type {
  Canvas,
  CanvasKit,
  Font,
  Image,
  Paint,
  Shader,
  Typeface,
  TypefaceFontProvider
} from 'canvaskit-wasm'

import { mapRadii } from './css'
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

/** A font file a list's text can be drawn with, as the page that was captured embedded it. */
export interface DisplayFontFile {
  family: string
  weight: number
  italic: boolean
  data: ArrayBuffer | Uint8Array
}

/** A font file as the resources hold it: its typeface, and the name it is shaped under. */
interface LoadedFace {
  weight: number
  italic: boolean
  /** A family name of its own, so shaping uses this very file. */
  alias: string
  typeface: Typeface
}

/**
 * The face CSS font matching picks for a weight among a family's: the weight itself, else the
 * nearest on the side CSS looks first, lighter below 400 and bolder above 500.
 */
export function matchFontWeight<Face extends { weight: number }>(
  faces: readonly Face[],
  weight: number
): Face | undefined {
  const order = (face: Face): number => {
    const distance = Math.abs(face.weight - weight)
    if (face.weight === weight) return 0
    if (weight >= 400 && weight <= 500) {
      if (face.weight > weight && face.weight <= 500) return distance
      return face.weight < weight ? 1000 + distance : 2000 + distance
    }
    const preferred = weight < 400 ? face.weight < weight : face.weight > weight
    return preferred ? distance : 1000 + distance
  }
  return [...faces].sort((a, b) => order(a) - order(b)).at(0)
}

/** A line of text shaped as the browser shapes it: glyphs, and where each sits on the line. */
interface ShapedText {
  family: string
  font: Font
  runs: { glyphs: Uint16Array; positions: Float32Array }[]
  /** From the top of the line down to its baseline, before the browser rounds it. */
  ascent: number
  width: number
  /** Whether the family's file lacks a glyph the text needs. */
  unresolved: boolean
}

/**
 * The font files and decoded images lists are replayed with, held for one CanvasKit. Fonts are
 * matched by family, weight and slant as the browser matches them, among the files registered.
 */
export class DisplayResources {
  private readonly provider: TypefaceFontProvider
  private readonly faces = new Map<string, LoadedFace[]>()
  private readonly registered = new WeakSet<object>()
  private readonly images = new Map<string, Image>()
  private readonly sized = new Map<string, Font>()
  private shapes = new WeakMap<DisplayList, Map<DisplayOp, ShapedText | null>>()
  private aliases = 0

  constructor(private readonly ck: CanvasKit) {
    this.provider = ck.TypefaceFontProvider.Make()
  }

  /** Registers a font file, false when it cannot be read; the same buffer is registered once. */
  addFont(file: DisplayFontFile): boolean {
    if (this.registered.has(file.data)) return true
    const bytes = file.data instanceof Uint8Array ? file.data : new Uint8Array(file.data)
    const copy = bytes.slice()
    const typeface = this.ck.Typeface.MakeTypefaceFromData(copy.buffer)
    if (!typeface) return false
    this.registered.add(file.data)
    const alias = `kalka-face-${this.aliases++}`
    this.provider.registerFont(copy, alias)
    const family = file.family.toLowerCase()
    const faces = this.faces.get(family) ?? []
    faces.push({ weight: file.weight, italic: file.italic, alias, typeface })
    this.faces.set(family, faces)
    // A new file can change which one a style matches.
    this.shapes = new WeakMap()
    return true
  }

  /** The file a style draws with: the first family held, then slant, then weight, as CSS. */
  private face(style: {
    families: string[]
    weight: number
    italic: boolean
  }): LoadedFace | undefined {
    for (const family of style.families) {
      const faces = this.faces.get(family.toLowerCase())
      if (!faces) continue
      const slanted = faces.filter((face) => face.italic === style.italic)
      return matchFontWeight(slanted.length > 0 ? slanted : faces, style.weight)
    }
    return undefined
  }

  /** Decodes an image and keeps it under the address lists name it by; false when it cannot. */
  addImage(source: string, bytes: Uint8Array): boolean {
    if (this.images.has(source)) return true
    const image = this.ck.MakeImageFromEncoded(bytes)
    if (!image) return false
    this.images.set(source, image)
    return true
  }

  image(source: string): Image | undefined {
    return this.images.get(source)
  }

  /**
   * A line of text as glyphs at their places, shaped once for each operation of a list and kept
   * with the list: null when the resources hold no file for any family its font names.
   */
  shape(list: DisplayList, op: Extract<DisplayOp, { op: 'text' }>): ShapedText | null {
    let shapes = this.shapes.get(list)
    if (!shapes) {
      shapes = new Map()
      this.shapes.set(list, shapes)
    }
    let shaped = shapes.get(op)
    if (shaped === undefined) {
      shaped = this.shapeLine(list, op)
      shapes.set(op, shaped)
    }
    return shaped
  }

  private shapeLine(list: DisplayList, op: Extract<DisplayOp, { op: 'text' }>): ShapedText | null {
    const { ck } = this
    const style = list.fonts.at(op.font)
    const face = style ? this.face(style) : undefined
    if (!style || !face) return null
    const paragraphStyle = new ck.ParagraphStyle({
      // The browser draws glyphs where the font puts them, without fitting them to pixels.
      disableHinting: true,
      textStyle: {
        fontFamilies: [face.alias],
        fontSize: op.size,
        letterSpacing: op.letterSpacing ?? 0
      }
    })
    const builder = ck.ParagraphBuilder.MakeFromFontProvider(paragraphStyle, this.provider)
    builder.addText(op.text)
    const paragraph = builder.build()
    builder.delete()
    try {
      // One line, however long: the browser already broke the text into lines.
      paragraph.layout(1e7)
      const runs = paragraph
        .getShapedLines()
        .flatMap((line) => line.runs)
        .map((run) => ({ glyphs: run.glyphs.slice(), positions: run.positions.slice() }))
      return {
        family: style.families.at(0) ?? '',
        font: this.font(face, op.size),
        runs,
        ascent: paragraph.getAlphabeticBaseline(),
        width: paragraph.getMaxIntrinsicWidth() - (op.letterSpacing ?? 0),
        unresolved: paragraph.unresolvedCodepoints().length > 0
      }
    } finally {
      paragraph.delete()
    }
  }

  /** A face at a size, made once. */
  private font(face: LoadedFace, size: number): Font {
    const { ck } = this
    const key = `${face.alias}|${size}`
    let font = this.sized.get(key)
    if (!font) {
      font = new ck.Font(face.typeface, size)
      font.setSubpixel(true)
      font.setLinearMetrics(true)
      font.setHinting(ck.FontHinting.None)
      font.setEdging(ck.FontEdging.AntiAlias)
      this.sized.set(key, font)
    }
    return font
  }

  delete(): void {
    for (const image of this.images.values()) image.delete()
    this.images.clear()
    for (const font of this.sized.values()) font.delete()
    this.sized.clear()
    for (const faces of this.faces.values()) for (const face of faces) face.typeface.delete()
    this.faces.clear()
    this.provider.delete()
  }
}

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
        canvas.drawDRRect(
          roundRect(this.snapped(op.outer), op.outerRadii),
          roundRect(this.snapped(op.inner), op.innerRadii),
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
    for (const run of shaped.runs)
      canvas.drawGlyphs(run.glyphs, run.positions, op.x, y, shaped.font, paint)
    // Thickened by a stroke around each glyph; drawn twice, see-through text would darken.
    if (this.textStroke > 0 && op.color[3] === 1 && isDark(op.color)) {
      paint.setStyle(ck.PaintStyle.Stroke)
      paint.setStrokeWidth(this.textStroke)
      paint.setStrokeJoin(ck.StrokeJoin.Round)
      for (const run of shaped.runs)
        canvas.drawGlyphs(run.glyphs, run.positions, op.x, y, shaped.font, paint)
      paint.setStyle(ck.PaintStyle.Fill)
    }
    if (op.underline || op.strike) {
      const thickness = Math.max(1, Math.round(op.size / 14))
      const baseline = op.top + Math.round(shaped.ascent)
      const lines = [
        ...(op.underline ? [baseline + Math.max(1, Math.round(op.size / 10))] : []),
        ...(op.strike ? [baseline - Math.round(op.size * 0.3)] : [])
      ]
      for (const top of lines) canvas.drawRect(ck.XYWHRect(op.x, top, op.width, thickness), paint)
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
