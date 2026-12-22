import path from 'node:path'

import { findSuspects, type Suspect } from '#visual/document/halves'
import { askFigma, exportFromFigma, runInFigma } from '#visual/figma'
import { compareFiles, type PixelDistance } from '#visual/images'
import { numberOption, outputOption } from '#visual/options'
import { defineCommand } from 'citty'
import * as v from 'valibot'

import { headlessRenderNodes, parseFigFile } from '@kalka/core/io'
import { computeAllLayouts } from '@kalka/core/layout'
import type { SceneGraph } from '@kalka/scene-graph'
import { parseColor } from '@kalka/scene-graph/color'

interface Comparison {
  names: string[]
  distance: PixelDistance
  figma: string
  kalka: string
}

/** The children of a layer in the open Figma document, which can be shown a few at a time. */
function figmaChildren(parentId: string) {
  const parent = `
const parent = figma.getNodeById(${JSON.stringify(parentId)});
if (!parent || !('children' in parent)) throw new Error('No children in ' + ${JSON.stringify(parentId)});`
  return {
    visibility: () =>
      askFigma(
        `${parent}\nreturn parent.children.map((child) => child.visible);`,
        v.array(v.boolean())
      ),
    show: (visibility: readonly boolean[]) =>
      runInFigma(`${parent}
const visibility = ${JSON.stringify(visibility)};
parent.children.forEach((child, index) => { child.visible = visibility[index] ?? child.visible; });`)
  }
}

/** Draws a layer with only some of its children, then shows the others again. */
async function drawChildren(
  graph: SceneGraph,
  {
    pageId,
    parentId,
    indices,
    scale
  }: {
    pageId: string
    parentId: string
    indices: readonly number[]
    scale: number
  }
): Promise<Uint8Array> {
  const children = graph.getChildren(parentId).map(({ id, visible }) => ({ id, visible }))
  children.forEach(({ id }, index) => {
    graph.updateNode(id, { visible: indices.includes(index) })
  })
  try {
    // A page is no layer to draw, so its children are.
    const drawn = parentId === pageId ? indices.map((index) => children[index].id) : [parentId]
    const image = await headlessRenderNodes(
      { graph, pageId, nodeIds: drawn },
      {
        scale,
        format: 'PNG',
        trimTransparent: drawn.every((id) => graph.getNode(id)?.type === 'TEXT')
      }
    )
    if (!image) throw new Error(`Kalka drew nothing for ${indices.join(',')}`)
    return image
  } finally {
    for (const { id, visible } of children) graph.updateNode(id, { visible })
  }
}

const percent = (value: number) => `${value.toFixed(3)}%`

function reportRow({ depth, indices, result }: Suspect<Comparison>): string {
  const { names, distance, figma, kalka } = result
  const cells = [
    depth,
    indices.join(','),
    percent(distance.above[40]),
    percent(distance.above[20]),
    distance.mean.toFixed(3),
    names.map((name) => name.replaceAll('|', String.raw`\|`)).join('<br>'),
    `[figma](${figma}) / [kalka](${kalka})`
  ]
  return `| ${cells.join(' | ')} |`
}

export default defineCommand({
  meta: {
    name: 'bisect',
    description:
      "Find which of a page's layers draw differently: show half of them in both apps, compare, and halve again what still differs"
  },
  args: {
    file: { type: 'positional', required: true, description: 'The .fig file' },
    page: { type: 'string', alias: 'p', required: true, description: 'Name of the page' },
    'figma-page-id': { type: 'string', required: true, description: 'Id of the page in Figma' },
    output: outputOption('/tmp/kalka-visual-bisect'),
    scale: { type: 'string', default: '1', description: 'Export scale' },
    threshold: {
      type: 'string',
      default: '0.25',
      description: 'Percentage of pixels more than 40 levels apart that a group may have'
    },
    depth: { type: 'string', default: '8', description: 'How many times to halve' },
    'min-size': { type: 'string', default: '1', description: 'Smallest group to halve down to' },
    background: { type: 'string', default: '#f9f9f9', description: 'Color behind both images' },
    'root-node-id': { type: 'string', description: 'Look into this Kalka layer, not the page' },
    'figma-root-id': { type: 'string', description: 'The matching layer in Figma' }
  },
  async run({ args }) {
    const { file, output } = args
    const scale = numberOption('scale', args.scale)
    const threshold = Number(args.threshold)
    const { r, g, b } = parseColor(args.background)
    const background = [r * 255, g * 255, b * 255] as const

    const graph = await parseFigFile(await Bun.file(file).arrayBuffer(), { populate: 'all' })
    const page = graph.getPages().find((candidate) => candidate.name === args.page)
    if (!page) throw new Error(`${file} has no page named ${args.page}`)
    computeAllLayouts(graph, page.id)
    const parent = graph.getNode(args['root-node-id'] ?? page.id)
    if (!parent) throw new Error(`${file} has no layer ${args['root-node-id']}`)
    const names = graph.getChildren(parent.id).map((child) => child.name)

    console.log(`Visual bisect: ${path.basename(file)} / ${page.name}`)
    console.log(`Root: ${parent.name} (${parent.id}), ${names.length} children`)

    const figmaParent = args['figma-root-id'] ?? args['figma-page-id']
    const inFigma = figmaChildren(figmaParent)
    const visibility = await inFigma.visibility()

    const check = async (indices: number[], depth: number) => {
      const stem = `d${depth}-${indices[0]}-${indices.at(-1)}-${indices.length}`
      const figma = path.join(output, `${stem}-figma.png`)
      const kalka = path.join(output, `${stem}-kalka.png`)
      const picture = { pageId: page.id, parentId: parent.id, indices, scale }
      await Bun.write(kalka, await drawChildren(graph, picture))
      await inFigma.show(visibility.map((_, index) => indices.includes(index)))
      await exportFromFigma(figmaParent, figma, scale)
      const distance = await compareFiles(figma, kalka, background)
      const group = indices.map((index) => names[index])
      const far = distance.above[40]
      console.log(
        `[depth ${depth}] [${indices.join(',')}] >40=${percent(far)} ${group.join(' / ')}`
      )
      return { result: { names: group, distance, figma, kalka }, suspect: far > threshold }
    }

    const limits = { maxDepth: Number(args.depth), minSize: Number(args['min-size']) }
    const suspects = await findSuspects(names.length, limits, check).finally(() =>
      inFigma.show(visibility)
    )
    suspects.sort(
      (one, other) =>
        other.result.distance.above[40] - one.result.distance.above[40] ||
        one.indices.length - other.indices.length
    )

    const report = path.join(output, 'report.md')
    const lines = [
      '# Visual bisect report',
      '',
      `- File: ${file}`,
      `- Page: ${page.name}`,
      `- Figma page id: ${args['figma-page-id']}`,
      `- Scale: ${scale}`,
      `- Threshold (>40): ${threshold}%`,
      '',
      '| depth | indices | >40 | >20 | mean | names | images |',
      '|---:|---|---:|---:|---:|---|---|',
      ...suspects.map(reportRow)
    ]
    await Bun.write(report, `${lines.join('\n')}\n`)

    console.log('\nTop suspects:')
    for (const { indices, result } of suspects.slice(0, 12)) {
      const share = percent(result.distance.above[40])
      console.log(`${indices.join(',')} | >40 ${share} | ${result.names.join(' / ')}`)
    }
    console.log(`\nReport: ${report}`)
  }
})
