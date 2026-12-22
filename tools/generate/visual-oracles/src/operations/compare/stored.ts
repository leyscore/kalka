import path from 'node:path'

import { layersScript, LayersSchema, movedLayers, type Layer } from '#visual/document/layers'
import { areaOf, differentPixels, drawDifference, fitImage, imageSize } from '#visual/images'
import { outputOption, writeJSON } from '#visual/options'
import { $ } from 'bun'
import { defineCommand } from 'citty'
import * as v from 'valibot'

import { BUILTIN_IO_FORMATS, computeContentBounds, IORegistry } from '@kalka/core/io'
import { populateAllFigPages } from '@kalka/core/io/formats/fig'
import type { SceneGraph } from '@kalka/scene-graph'

/** `stored` keeps the geometry Figma saved, `browser` lays the document out as the canvas does. */
const LAYOUTS = {
  stored: { ...process.env, KALKA_LAYOUT: 'stored', KALKA_RENDERER: 'canvaskit' },
  browser: { ...process.env }
}
type Layout = keyof typeof LAYOUTS

/** `kalka eval` prints the text the script returns as JSON, which holds JSON itself. */
const AnswerSchema = v.pipe(v.string(), v.parseJson(), v.string(), v.parseJson(), LayersSchema)

async function readLayers(file: string, node: string, layout: Layout): Promise<Layer[]> {
  const answer = await $`bun kalka eval ${file} --json -c ${layersScript(node)}`
    .env(LAYOUTS[layout])
    .quiet()
  const layers = v.safeParse(AnswerSchema, answer.stdout.toString())
  if (!layers.success) throw new Error(`kalka eval returned no layer list for ${node}`)
  if (layers.output.length === 0) throw new Error(`The document shows no layer ${node}`)
  return layers.output
}

async function exportLayer(file: string, node: string, layout: Layout, output: string) {
  await $`bun kalka export ${file} --node ${node} -f png -o ${output}`.env(LAYOUTS[layout]).quiet()
}

async function openStored(file: string): Promise<SceneGraph> {
  const { graph } = await new IORegistry(BUILTIN_IO_FORMATS).readDocument({
    name: file,
    data: await Bun.file(file).bytes()
  })
  populateAllFigPages(graph)
  return graph
}

/**
 * Compares both images cropped to the layer. An export with the saved geometry holds everything
 * inside the layer, clipped or not, so the layer sits somewhere in it; the browser's starts at
 * the layer. They keep their transparency, for a background would hide whatever matches it.
 */
async function compareImages(
  folder: string,
  fuzz: string,
  [stored]: readonly Layer[],
  [laidOut]: readonly Layer[],
  content: { minX: number; minY: number } | null
) {
  const image = (name: string) => path.join(folder, `${name}.png`)
  const crop = async (name: string, { width, height }: Layer, x = 0, y = 0) => {
    const area = `${Math.round(width)}x${Math.round(height)}+${x}+${y}`
    await $`magick ${image(name)} -crop ${area} +repage -alpha set ${image(`${name}-root`)}`.quiet()
    return imageSize(image(`${name}-root`))
  }
  const inset = (position: number, start = position) => Math.max(0, Math.round(position - start))
  const oracleSize = await crop(
    'oracle',
    stored,
    inset(stored.x, content?.minX),
    inset(stored.y, content?.minY)
  )
  const kalkaSize = await crop('kalka', laidOut)

  const oracle = image('oracle-root')
  const kalka = image('kalka-normalized')
  await fitImage(image('kalka-root'), oracleSize, kalka)
  await drawDifference(oracle, kalka, image('diff'), { fuzz })
  // On mid grey, both light and dark content show, and so does what is transparent.
  await $`magick ${oracle} ${image('kalka-root')} -background none -splice 8x0 +append -background '#808080' -flatten ${image('side')}`.quiet()
  const changed = await differentPixels(oracle, kalka, fuzz)
  return { oracleSize, kalkaSize, differentPercent: (changed / areaOf(oracleSize)) * 100 }
}

export default defineCommand({
  meta: {
    name: 'stored',
    description:
      'Compare the browser layout and paint of .fig frames with the geometry the file saved'
  },
  args: {
    file: { type: 'string', alias: 'f', required: true, description: 'The .fig file' },
    node: {
      type: 'string',
      alias: 'n',
      required: true,
      description: 'Id of a frame; repeat it for more'
    },
    output: outputOption('/tmp/kalka-stored-oracle'),
    top: { type: 'string', default: '25', description: 'How many moved layers to print' },
    fuzz: { type: 'string', default: '10%', description: 'Color gap that does not count' },
    'skip-oracle': {
      type: 'boolean',
      default: false,
      description: "Keep an earlier run's image of the saved geometry"
    },
    'skip-render': { type: 'boolean', default: false, description: 'Keep both earlier images' }
  },
  async run({ args }) {
    const { fuzz } = args
    const file = path.resolve(args.file)
    const output = path.resolve(args.output)
    const document = await openStored(file)
    const summary = []
    for (const node of [args.node].flat()) {
      const folder = path.join(output, node.replaceAll(/\W+/g, '_'))
      await $`mkdir -p ${folder}`
      if (!args['skip-render']) {
        if (!args['skip-oracle'])
          await exportLayer(file, node, 'stored', path.join(folder, 'oracle.png'))
        await exportLayer(file, node, 'browser', path.join(folder, 'kalka.png'))
      }

      const stored = await readLayers(file, node, 'stored')
      const laidOut = await readLayers(file, node, 'browser')
      const content = computeContentBounds(document, [node])
      const images = await compareImages(folder, fuzz, stored, laidOut, content)
      const moved = movedLayers(stored, laidOut)
      await writeJSON(path.join(folder, 'layers.json'), moved)
      summary.push({ node, ...images, movedLayers: moved.length })

      console.log(
        `${node}: ${images.differentPercent.toFixed(2)}% pixels differ (fuzz ${fuzz}), oracle ${images.oracleSize}, kalka ${images.kalkaSize}, ${moved.length} layers moved or resized`
      )
      for (const layer of moved.slice(0, Number(args.top))) {
        const change = `Δpos ${layer.offset.toFixed(0).padStart(5)} Δsize ${layer.size.toFixed(0).padStart(5)}`
        console.log(
          `  ${layer.id.padEnd(10)} ${layer.type.padEnd(10)} ${change}  ${layer.stored} → ${layer.laidOut}  ${layer.name.slice(0, 40)}`
        )
      }
    }
    await writeJSON(path.join(output, 'summary.json'), summary)
  }
})
