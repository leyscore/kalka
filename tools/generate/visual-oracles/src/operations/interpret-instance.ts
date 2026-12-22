import path from 'node:path'

import { askFigma } from '#visual/figma'
import { numberOption, REQUIRED_OUTPUT, writeJSON } from '#visual/options'
import { defineCommand } from 'citty'
import { toUint8Array } from 'js-base64'
import * as v from 'valibot'

import { SkiaRenderer } from '@kalka/core/canvas'
import { initCanvasKit, renderNodesToImage } from '@kalka/core/io'
import { prepareGraphFonts } from '@kalka/core/text'
import { parseFigBuffer } from '@kalka/fig'
import {
  interpretInstance,
  materializeInstance,
  type InstanceOccurrence,
  type InstancePathDiagnostic
} from '@kalka/fig/instance-overrides'
import { nodeChangeToProps } from '@kalka/fig/node-change'
import { guidToString } from '@kalka/kiwi/fig/guid'
import { SceneGraph } from '@kalka/scene-graph'

function componentsOf(occurrence: InstanceOccurrence): Set<string> {
  const own = occurrence.mainComponentId ? [occurrence.mainComponentId] : []
  return new Set([...own, ...occurrence.children.flatMap((child) => [...componentsOf(child)])])
}

/** The interpreter's own output on a graph, without the document import or a layout pass. */
async function interpret(file: string, node: string) {
  const { nodeChanges, blobs, images } = parseFigBuffer(await Bun.file(file).arrayBuffer())
  const diagnostics: InstancePathDiagnostic[] = []
  const occurrence = interpretInstance(nodeChanges, node, {
    derivedBounds: true,
    onUnresolvedProperty: (diagnostic) => diagnostics.push(diagnostic)
  })

  const graph = new SceneGraph()
  const [page] = graph.getPages()
  for (const [hash, bytes] of images) graph.images.set(hash, bytes)

  const records = new Map(
    nodeChanges.flatMap((record) => (record.guid ? [[guidToString(record.guid), record]] : []))
  )
  const components = new Map<string, string>()
  for (const id of componentsOf(occurrence)) {
    const record = records.get(id)
    if (!record) throw new Error(`The file lacks the component ${id}`)
    const { nodeType, ...props } = nodeChangeToProps(record, blobs)
    if (nodeType !== 'COMPONENT') throw new Error(`${id} is not a component`)
    components.set(id, graph.createNode(nodeType, page.id, props).id)
  }
  const { root, nodes } = materializeInstance(graph, page.id, occurrence, components, { blobs })
  const bounds = () =>
    [...nodes.values()].map(({ id, x, y, width, height }) => [id, x, y, width, height])
  return { graph, page, root, bounds, diagnostics }
}

const exportScript = (fileKey: string, node: string, scale: number) => `
if (figma.fileKey !== ${JSON.stringify(fileKey)}) throw new Error('Wrong Figma document');
const node = await figma.getNodeByIdAsync(${JSON.stringify(node)});
if (!node || !('exportAsync' in node)) throw new Error('Missing export node');
const bytes = await node.exportAsync({ format: 'PNG', constraint: { type: 'SCALE', value: ${scale} } });
return { png: figma.base64Encode(bytes), bounds: node.absoluteRenderBounds };`

export default defineCommand({
  meta: {
    name: 'interpret-instance',
    description: 'Draw an interpreted instance with Skia, beside the one Figma exports'
  },
  args: {
    file: { type: 'string', required: true, description: 'The .fig file' },
    node: { type: 'string', required: true, description: 'Id of the instance' },
    output: REQUIRED_OUTPUT,
    scale: { type: 'string', default: '2', description: 'Export scale, up to 8' },
    'figma-key': { type: 'string', description: 'Also export from this open Figma document' }
  },
  async run({ args }) {
    const { file, node, output } = args
    const scale = numberOption('scale', args.scale, { upTo: 8 })
    const { graph, page, root, bounds, diagnostics } = await interpret(file, node)
    const interpreted = JSON.stringify(bounds())

    const kit = await initCanvasKit()
    const surface = kit.MakeSurface(1, 1)
    if (!surface) throw new Error('No Skia surface')
    const renderer = new SkiaRenderer(kit, surface)
    try {
      await renderer.loadFonts()
      const fonts = await prepareGraphFonts(graph, [root.id])
      if (!fonts.faithful) throw new Error(`Missing fonts: ${JSON.stringify(fonts)}`)
      const png = renderNodesToImage(kit, renderer, graph, page.id, [root.id], {
        scale,
        format: 'PNG',
        trimTransparent: false
      })
      if (!png) throw new Error('No rendered image')
      if (JSON.stringify(bounds()) !== interpreted)
        throw new Error('Preparing the render moved the interpreted layers')
      await Bun.write(path.join(output, 'interpreted.png'), png)
      const report = { file, node, scale, fonts, diagnostics, bounds: bounds() }
      await writeJSON(path.join(output, 'report.json'), report)
    } finally {
      renderer.destroy()
    }

    if (args['figma-key']) {
      const exported = await askFigma(
        exportScript(args['figma-key'], node, scale),
        v.object({ png: v.string(), bounds: v.unknown() })
      )
      await Bun.write(path.join(output, 'figma.png'), toUint8Array(exported.png))
      await writeJSON(path.join(output, 'figma-bounds.json'), exported.bounds)
    }
    console.log(`Wrote the drawn instance to ${output}`)
  }
})
