import type { CanvasKit, Path } from 'canvaskit-wasm'

/** What a path was drawn with, in SVG's letters; an arc is `A` with its circle and angles. */
export interface DrawnPath {
  commands: string[]
  fill: string | null
}

class RecordingBuilder {
  private readonly drawn: DrawnPath = { commands: [], fill: null }

  private record(letter: string, ...numbers: number[]) {
    this.drawn.commands.push(`${letter}${numbers.join(',')}`)
  }

  moveTo(...point: number[]) {
    this.record('M', ...point)
  }

  lineTo(...point: number[]) {
    this.record('L', ...point)
  }

  quadTo(...points: number[]) {
    this.record('Q', ...points)
  }

  cubicTo(...points: number[]) {
    this.record('C', ...points)
  }

  addArc(circle: number[], start: number, sweep: number) {
    this.record('A', ...[...circle, start, sweep].map(Math.round))
  }

  close() {
    this.record('Z')
  }

  setFillType(fill: string) {
    this.drawn.fill = fill
  }

  detachAndDelete(): DrawnPath {
    return this.drawn
  }
}

const building: object = {
  PathBuilder: RecordingBuilder,
  FillType: { Winding: 'NONZERO', EvenOdd: 'EVENODD' },
  LTRBRect: (...edges: number[]) => edges
}

/** Only the parts of CanvasKit that build paths, recording what they are asked to draw. */
export const recordingCanvasKit = building as CanvasKit

export function drawnPath(path: Path): DrawnPath {
  const drawn: object = path
  return drawn as DrawnPath
}
