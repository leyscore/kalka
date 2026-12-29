import type { GeometryPath, VectorNetwork, VectorRegion } from '@kalka/scene-graph'

import { drawLoop, drawOpenPaths, type PathSink } from './drawing'

const BYTES_PER_COORDINATE = 4

/** Collects a drawing as path commands in the `.fig` format: a code, then its coordinates. */
class OutlineRecorder implements PathSink {
  private readonly commands: Array<[code: number, ...coordinates: number[]]> = []

  close() {
    this.commands.push([0])
  }

  moveTo(x: number, y: number) {
    this.commands.push([1, x, y])
  }

  lineTo(x: number, y: number) {
    this.commands.push([2, x, y])
  }

  cubicTo(...points: Parameters<PathSink['cubicTo']>) {
    this.commands.push([4, ...points])
  }

  toBlob(): Uint8Array {
    const size = this.commands.reduce(
      (total, { length }) => total + 1 + (length - 1) * BYTES_PER_COORDINATE,
      0
    )
    const blob = new Uint8Array(size)
    const view = new DataView(blob.buffer)
    let at = 0
    for (const [code, ...coordinates] of this.commands) {
      blob[at++] = code
      for (const coordinate of coordinates) {
        view.setFloat32(at, coordinate, true)
        at += BYTES_PER_COORDINATE
      }
    }
    return blob
  }
}

function regionOutline(network: VectorNetwork, region: VectorRegion): GeometryPath {
  const recorder = new OutlineRecorder()
  for (const loop of region.loops) drawLoop(recorder, network, loop)
  return { windingRule: region.windingRule, commandsBlob: recorder.toBlob() }
}

/** A path without regions as one outline, in path commands. */
export function openOutline(network: VectorNetwork): Uint8Array {
  const recorder = new OutlineRecorder()
  drawOpenPaths(recorder, network)
  return recorder.toBlob()
}

/**
 * Redraws a layer's fill outlines from its edited path. An imported `.fig` layer has one outline
 * per region, in order, and one alone for an open path: those keep their own fills. When the counts
 * no longer match, as after a region is deleted, nothing tells which fills were whose, so the new
 * outlines carry none and take the layer's.
 */
export function regenerateFillGeometry(
  network: VectorNetwork,
  existing: GeometryPath[]
): GeometryPath[] {
  const { regions, segments } = network
  if (existing.length === 0) return existing
  if (regions.length > 0) {
    const outlines = regions.map((region) => regionOutline(network, region))
    if (regions.length !== existing.length) return outlines
    return outlines.map((outline, index) => ({ ...existing[index], ...outline }))
  }
  if (existing.length === 1) return [{ ...existing[0], commandsBlob: openOutline(network) }]
  return segments.length > 0 ? [{ windingRule: 'NONZERO', commandsBlob: openOutline(network) }] : []
}

/**
 * Fill outlines of a path whose regions have their own paints, one per region with its paints, as
 * Figma draws it. A Figma copy writes the regions' paints but no fill outlines.
 */
export function regionFillGeometry(network: VectorNetwork): GeometryPath[] {
  return network.regions.map((region) => {
    const outline = regionOutline(network, region)
    return region.fills ? { ...outline, fills: region.fills } : outline
  })
}
