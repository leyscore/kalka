import path from 'node:path'

import {
  clipboardHTML,
  exportFromFigma,
  pressInFigma,
  requireFigma,
  runInFigma,
  selectedInFigma
} from '#visual/figma'
import { areaOf, differentPixels, drawDifference, fitImage, imageSize } from '#visual/images'
import { numberOption, outputOption, writeJSON } from '#visual/options'
import { $ } from 'bun'
import { defineCommand } from 'citty'

import { SkiaRenderer } from '@kalka/core/canvas'
import { importClipboardNodes, parseFigmaClipboard } from '@kalka/core/clipboard'
import { initCanvasKit, renderNodesToImage } from '@kalka/core/io'
import { computeAllLayouts } from '@kalka/core/layout'
import { fontManager } from '@kalka/core/text'
import { SceneGraph } from '@kalka/scene-graph'

const SCRATCH_PAGE = '__visual_compare__'

/** Draws what Figma put on the clipboard, as pasting it into an empty document would. */
async function drawClipboard(scale: number): Promise<Uint8Array> {
  const html = await clipboardHTML()
  const copied = html === null ? null : await parseFigmaClipboard(html)
  if (!copied) throw new Error('The clipboard holds no Figma layer. Copy one in Figma first.')
  console.log(`   ${copied.nodes.length} node changes, ${copied.blobs.length} blobs`)

  const graph = new SceneGraph()
  const [page] = graph.getPages()
  const ids = importClipboardNodes(copied, { graph, parentId: page.id })
  if (ids.length === 0) throw new Error('No layer came out of the clipboard')
  computeAllLayouts(graph)
  const families = new Set([...graph.getAllNodes()].map((node) => node.fontFamily))
  for (const family of families) if (family) await fontManager.loadFont(family)

  const kit = await initCanvasKit()
  const surface = kit.MakeSurface(1, 1)
  if (!surface) throw new Error('No CanvasKit surface')
  try {
    const renderer = new SkiaRenderer(kit, surface)
    renderer.dpr = 1
    const image = renderNodesToImage(
      renderer,
      { graph, pageId: page.id, nodeIds: ids },
      { scale, format: 'PNG' }
    )
    if (!image) throw new Error('Kalka drew nothing')
    return image
  } finally {
    surface.delete()
  }
}

async function copyFromFigma(nodeId: string): Promise<void> {
  await runInFigma(`
const node = figma.getNodeById(${JSON.stringify(nodeId)});
let page = node?.parent;
while (page && page.type !== 'PAGE') page = page.parent;
if (page) { await figma.setCurrentPageAsync(page); page.selection = [node]; }`)
  await pressInFigma('c', 1000)
}

/** Pastes on a page of its own, so the open document keeps nothing of it. */
async function exportPasted(file: string, scale: number): Promise<void> {
  await runInFigma(`
const page = figma.createPage();
page.name = ${JSON.stringify(SCRATCH_PAGE)};
await figma.setCurrentPageAsync(page);`)
  try {
    await pressInFigma('v', 2000)
    const pasted = await selectedInFigma()
    if (!pasted) throw new Error('Figma pasted nothing. Is a Figma layer on the clipboard?')
    await exportFromFigma(pasted, file, scale)
  } finally {
    await runInFigma(`
const scratch = figma.root.children.find((page) => page.name === ${JSON.stringify(SCRATCH_PAGE)});
const other = figma.root.children.find((page) => page !== scratch);
if (scratch && other) { await figma.setCurrentPageAsync(other); scratch.remove(); }`)
  }
}

/** How much two transparencies differ, whatever the colors do. */
async function compareAlpha(figma: string, kalka: string, folder: string) {
  const alpha = (name: string) => path.join(folder, `${name}-alpha.png`)
  await $`magick ${figma} -alpha extract ${alpha('figma')}`.quiet()
  await $`magick ${kalka} -alpha extract ${alpha('ours')}`.quiet()
  await drawDifference(alpha('figma'), alpha('ours'), alpha('diff'), { alone: true })
  return {
    path: alpha('diff'),
    differentPixels: await differentPixels(alpha('figma'), alpha('ours'), '0')
  }
}

export default defineCommand({
  meta: {
    name: 'node',
    description: 'Compare one Figma layer, by id or from the clipboard, with how Kalka draws it'
  },
  args: {
    node: { type: 'string', alias: 'n', description: 'Id of a layer; else what Figma copied' },
    output: outputOption('/tmp/visual-compare'),
    scale: { type: 'string', default: '2', description: 'Export scale' },
    fuzz: { type: 'string', default: '1%', description: 'Color gap that does not count' },
    resize: { type: 'boolean', default: false, description: 'Scale to fit rather than pad' },
    'alpha-diff': { type: 'boolean', default: false, description: 'Compare transparency too' },
    'metrics-json': { type: 'string', description: 'Where to write the numbers' }
  },
  async run({ args }) {
    const { output, fuzz } = args
    const scale = numberOption('scale', args.scale)
    const image = (name: string) => path.join(output, `${name}.png`)
    await $`mkdir -p ${output}`
    await requireFigma()

    if (args.node) {
      console.log(`Exporting ${args.node} from Figma…`)
      await exportFromFigma(args.node, image('figma'), scale)
      await copyFromFigma(args.node)
    }
    console.log('Rendering the clipboard with Kalka…')
    await Bun.write(image('ours'), await drawClipboard(scale))
    if (!args.node) {
      console.log('Pasting into Figma and exporting…')
      await exportPasted(image('figma'), scale)
    }

    const figmaSize = await imageSize(image('figma'))
    const kalkaSize = await imageSize(image('ours'))
    const normalized = figmaSize !== kalkaSize
    const compared = image(normalized ? 'ours-normalized' : 'ours')
    if (normalized) {
      console.log(`Sizes differ: Figma ${figmaSize}, Kalka ${kalkaSize}`)
      if (args.resize) await $`magick ${image('ours')} -resize ${figmaSize}! ${compared}`.quiet()
      else await fitImage(image('ours'), figmaSize, compared)
    }

    const total = areaOf(figmaSize)
    const share = (pixels: number) => Number(((pixels / total) * 100).toFixed(2))
    await drawDifference(image('figma'), compared, image('diff'), { alone: true })
    const exact = await differentPixels(image('figma'), compared, '0')
    const visible = await differentPixels(image('figma'), compared, fuzz)
    const rmse = await $`magick compare -metric RMSE ${image('figma')} ${compared} null:`
      .quiet()
      .nothrow()
    const alpha = args['alpha-diff'] ? await compareAlpha(image('figma'), compared, output) : null
    const metrics = {
      figmaSize,
      kalkaSize,
      comparedKalkaPath: compared,
      resized: normalized && args.resize,
      normalized,
      differentPixels: exact,
      differentPercent: share(exact),
      fuzz,
      fuzzDifferentPixels: visible,
      fuzzDifferentPercent: share(visible),
      rmse: rmse.stderr.toString().trim(),
      alpha: alpha && { ...alpha, differentPercent: (alpha.differentPixels / total) * 100 }
    }
    const metricsFile = args['metrics-json'] ?? path.join(output, 'metrics.json')
    await writeJSON(metricsFile, metrics)

    console.log(`${exact} different pixels (${metrics.differentPercent}% of ${total})`)
    console.log(`${visible} with ${fuzz} fuzz (${metrics.fuzzDifferentPercent}%)`)
    console.log(`RMSE ${metrics.rmse}`)
    if (alpha) console.log(`${alpha.differentPixels} pixels differ in transparency`)
    console.log(`Images in ${output}, numbers in ${metricsFile}`)
  }
})
