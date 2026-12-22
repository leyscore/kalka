import { solid } from '#core-tests/helpers/canvas/stage'
import { unzipSync } from 'fflate'
import { toUint8Array } from 'js-base64'

import { SceneGraph, type SceneNode } from '@kalka/scene-graph'

import { renderNodesToPPTX } from '#core/io/formats/pptx'
import type { PPTXExportStats } from '#core/io/formats/pptx'

/** The smallest PNG, for the layers a slide shows as pictures. */
const DOT = toUint8Array(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='
)

const EMU_PER_INCH = 914_400
export const WIDE = 13.333

/** A length on a slide drawn from a frame of 1280 pixels, in inches. */
export const inches = (px: number) => (px * WIDE) / 1280

/** A page with one frame the size of a slide, `root`, whose layers become the slide's elements. */
export function slideFrame(props: Partial<SceneNode> = {}) {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const root = graph.createNode('FRAME', page, {
    width: 1280,
    height: 720,
    fills: [solid({ r: 1, g: 1, b: 1, a: 1 })],
    ...props
  })
  return { graph, page, root }
}

/** Where an element sits on its slide: its middle and size in inches, its turn in degrees. */
function placed(xfrm: RegExpMatchArray) {
  const [turn, x, y, width, height] = xfrm.slice(1).map((value) => Number(value || 0))
  return {
    middle: [(x + width / 2) / EMU_PER_INCH, (y + height / 2) / EMU_PER_INCH],
    size: [width / EMU_PER_INCH, height / EMU_PER_INCH],
    turn: turn / 60_000
  }
}

const XFRM =
  /<a:xfrm(?: rot="(-?\d+)")?><a:off x="(-?\d+)" y="(-?\d+)"\/><a:ext cx="(\d+)" cy="(\d+)"\/><\/a:xfrm>/g

/** Opens a file back: the XML of each slide, and how many pictures it holds. */
export function openDeck(bytes: Uint8Array) {
  const files = unzipSync(bytes)
  const slides: string[] = []
  while (files[`ppt/slides/slide${slides.length + 1}.xml`])
    slides.push(new TextDecoder().decode(files[`ppt/slides/slide${slides.length + 1}.xml`]))
  return {
    slides,
    elements: slides.map((xml) => [...xml.matchAll(XFRM)].map(placed)),
    pictures: Object.keys(files).filter((path) => /^ppt\/media\/.+/.test(path)).length
  }
}

/** Exports layers and opens the file, with the layers that were drawn as pictures on the way. */
export async function exportDeck(graph: SceneGraph, ...layers: SceneNode[]) {
  const drawn: Array<{ ids: string[]; paintOnly?: boolean }> = []
  const counted: PPTXExportStats[] = []
  const bytes = await renderNodesToPPTX(
    graph,
    graph.getPages()[0].id,
    layers.map(({ id }) => id),
    {
      rasterize: async (ids, _scale, options) => {
        drawn.push({ ids, ...options })
        return DOT
      },
      onStats: (stats) => counted.push(stats)
    }
  )
  if (!bytes) return null
  return { ...openDeck(bytes), drawn, stats: counted[0] }
}
