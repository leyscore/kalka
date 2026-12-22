import { transformGeometryBlob } from '@kalka/scene-graph/copy'

/** One step of a glyph's outline as font readers give it, with Y going up. */
export interface OutlineCommand extends Partial<
  Record<'x' | 'y' | 'x1' | 'y1' | 'x2' | 'y2', number>
> {
  type: string
}

/** The commands of an outline blob: each is its code, then its points as 32-bit floats. */
const CLOSE = 0
const MOVE = 1
const LINE = 2
const CUBIC = 4

/** A code and its numbers, X then Y, still with Y going up. */
type Step = [code: number, ...numbers: Array<number | undefined>]

/** Where a cubic's handle is for a quadratic curve that leaves `end` towards `control`. */
function cubicHandle(end: number, control: number): number {
  return end + (2 / 3) * (control - end)
}

function outlineStep(command: OutlineCommand, fromX: number, fromY: number): Step | null {
  const { type, x, y, x1, y1, x2, y2 } = command
  if (type === 'M') return [MOVE, x, y]
  if (type === 'L') return [LINE, x, y]
  if (type === 'C') return [CUBIC, x1, y1, x2, y2, x, y]
  if (type === 'Z') return [CLOSE]
  if (type !== 'Q') return null
  const control = { x: x1 ?? 0, y: y1 ?? 0 }
  const end = { x: x ?? 0, y: y ?? 0 }
  return [
    CUBIC,
    cubicHandle(fromX, control.x),
    cubicHandle(fromY, control.y),
    cubicHandle(end.x, control.x),
    cubicHandle(end.y, control.y),
    end.x,
    end.y
  ]
}

/** An outline as the bytes a `.fig` file keeps it in: `scale` times smaller, with Y going down. */
export function encodePathCommandsBlob(commands: OutlineCommand[], scale = 1): Uint8Array {
  const steps: Step[] = []
  let [penX, penY] = [0, 0]
  for (const command of commands) {
    const step = outlineStep(command, penX, penY)
    if (!step) continue
    steps.push(step)
    if (step[0] !== CLOSE) [penX, penY] = [command.x ?? 0, command.y ?? 0]
  }

  const floats = steps.reduce((count, step) => count + step.length - 1, 0)
  const view = new DataView(new ArrayBuffer(steps.length + floats * 4))
  let at = 0
  for (const [code, ...numbers] of steps) {
    view.setUint8(at++, code)
    for (const [index, value = 0] of numbers.entries()) {
      // A number left out is a plain zero, while a zero Y turns into a negative one.
      const down = index % 2 === 1 && numbers[index] !== undefined
      view.setFloat32(at, (down ? -value : value) / scale, true)
      at += 4
    }
  }
  return new Uint8Array(view.buffer)
}

/**
 * Stretches a glyph's outline as resizing its text did. The file has no scale for a glyph, so
 * only its points can hold it; left out, text on a path opens again with its glyphs in place but
 * in their old shapes.
 *
 * The canvas turns a glyph by `rotation` and then stretches it along the layer's axes. Here the
 * stretch comes first, so it is along the same axes as the unturned glyph sees them.
 */
export function bakeGlyphScale(
  blob: Uint8Array,
  scaleX: number,
  scaleY: number,
  rotation: number
): Uint8Array {
  if (scaleX === 1 && scaleY === 1) return blob
  const [cos, sin] = [Math.cos(rotation), Math.sin(rotation)]
  const shear = (scaleY - scaleX) * sin * cos
  const along = scaleX * cos * cos + scaleY * sin * sin
  const across = scaleX * sin * sin + scaleY * cos * cos
  return transformGeometryBlob(blob, along, shear, shear, across)
}
