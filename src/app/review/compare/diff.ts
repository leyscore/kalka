import type { Rect } from '@kalka/scene-graph/primitives'

/** Pixels as a canvas holds them: RGBA bytes, row after row. */
export interface Pixels {
  width: number
  height: number
  data: Uint8ClampedArray
}

export interface DiffOptions {
  /** The side of the square cells the images are compared in, in pixels. */
  cell?: number
  /** How far apart two channels may be and still count as the same, from 0 to 255. */
  tolerance?: number
  /** The share of a cell's pixels that must differ for the cell to differ. */
  share?: number
}

/** Antialiasing and image resampling move a channel by a few steps without anything changing. */
const DEFAULT_TOLERANCE = 24
const DEFAULT_CELL = 12
const DEFAULT_SHARE = 0.02

/**
 * The areas where two renders differ, as rectangles in their pixels: cells where enough pixels
 * changed, joined with their neighbours into one area each, largest first. Where only one image
 * reaches, as when one page is taller, everything differs.
 */
export function differingAreas(a: Pixels, b: Pixels, options: DiffOptions = {}): Rect[] {
  const cell = options.cell ?? DEFAULT_CELL
  const tolerance = options.tolerance ?? DEFAULT_TOLERANCE
  const share = options.share ?? DEFAULT_SHARE
  const width = Math.max(a.width, b.width)
  const height = Math.max(a.height, b.height)
  const columns = Math.ceil(width / cell)
  const rows = Math.ceil(height / cell)
  const counts = new Uint32Array(columns * rows)

  for (let y = 0; y < height; y++) {
    const row = Math.floor(y / cell) * columns
    for (let x = 0; x < width; x++) {
      if (!samePixel(a, b, x, y, tolerance)) counts[row + Math.floor(x / cell)]++
    }
  }

  const differs = new Uint8Array(columns * rows)
  for (let index = 0; index < counts.length; index++) {
    const column = index % columns
    const row = Math.floor(index / columns)
    const area =
      (Math.min(cell, width - column * cell) || cell) *
      (Math.min(cell, height - row * cell) || cell)
    if (counts[index] > 0 && counts[index] >= area * share) differs[index] = 1
  }
  return joinCells(differs, columns, rows, cell, width, height)
}

function samePixel(a: Pixels, b: Pixels, x: number, y: number, tolerance: number): boolean {
  const inA = x < a.width && y < a.height
  const inB = x < b.width && y < b.height
  if (!inA || !inB) return !inA && !inB
  const i = (y * a.width + x) * 4
  const j = (y * b.width + x) * 4
  return (
    Math.abs(a.data[i] - b.data[j]) <= tolerance &&
    Math.abs(a.data[i + 1] - b.data[j + 1]) <= tolerance &&
    Math.abs(a.data[i + 2] - b.data[j + 2]) <= tolerance &&
    Math.abs(a.data[i + 3] - b.data[j + 3]) <= tolerance
  )
}

/** Differing cells that touch, by side or corner, become one rectangle around them. */
function joinCells(
  differs: Uint8Array,
  columns: number,
  rows: number,
  cell: number,
  width: number,
  height: number
): Rect[] {
  const seen = new Uint8Array(differs.length)
  const areas: Rect[] = []
  for (let start = 0; start < differs.length; start++) {
    if (!differs[start] || seen[start]) continue
    let left = columns
    let top = rows
    let right = -1
    let bottom = -1
    const stack = [start]
    seen[start] = 1
    while (stack.length > 0) {
      const index = stack.pop() ?? 0
      const column = index % columns
      const row = Math.floor(index / columns)
      left = Math.min(left, column)
      right = Math.max(right, column)
      top = Math.min(top, row)
      bottom = Math.max(bottom, row)
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const c = column + dx
          const r = row + dy
          if (c < 0 || r < 0 || c >= columns || r >= rows) continue
          const next = r * columns + c
          if (differs[next] && !seen[next]) {
            seen[next] = 1
            stack.push(next)
          }
        }
      }
    }
    const x = left * cell
    const y = top * cell
    areas.push({
      x,
      y,
      width: Math.min(width, (right + 1) * cell) - x,
      height: Math.min(height, (bottom + 1) * cell) - y
    })
  }
  return areas.sort((p, q) => q.width * q.height - p.width * p.height)
}
