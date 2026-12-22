import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { basename, dirname, extname, resolve } from 'node:path'

import { defineCommand } from 'citty'
import { compact } from 'es-toolkit/array'

import { importWritten } from '@kalka/core/tools'
import { compileTailwindCSS, createHeadlessCSSRuntime, htmlToDesignDocument } from '@kalka/dom-css'
import { SceneGraph } from '@kalka/scene-graph'

import { list, ok } from '#cli/format'
import { layOutNew } from '#cli/headless'
import { flag, input, option } from '#cli/options'
import { print, printJSON, stop } from '#cli/output'
import { saveAs } from '#cli/save-document'

/** How wide the window is that the page is read in, as in the app. */
const WINDOW_WIDTH = 1440

/** What was given inline and in a file, whichever of them were. */
async function gather(file: string | undefined, inline: string | undefined): Promise<string[]> {
  return compact([file && (await readFile(file, 'utf8')), inline])
}

interface Stylesheet {
  css?: string
  /** Tailwind classes to compile, or none to leave Tailwind out. */
  classes: string[]
  pageName: string
}

/** The page as a design document, for JSON, and as a scene graph, for a `.fig`. */
async function convert(html: string, { css, classes, pageName }: Stylesheet) {
  // With Tailwind the stylesheet goes through its compiler, as it may hold a theme or `@apply`.
  const cssText = classes.length > 0 ? await compileTailwindCSS(classes, { css }) : css
  return {
    document: await htmlToDesignDocument(html, {
      cssText,
      runtime: createHeadlessCSSRuntime(),
      pageName
    }),
    graph: await drawPage(cssText ? `${html}<style>\n${cssText}\n</style>` : html, pageName)
  }
}

/** The page on a canvas, each layer where the browser puts its element. */
async function drawPage(html: string, pageName: string): Promise<SceneGraph> {
  const graph = new SceneGraph()
  const [page] = graph.getPages()
  graph.updateNode(page.id, { name: pageName })
  await importWritten(graph, page.id, html, { windowWidth: WINDOW_WIDTH })
  await layOutNew(graph)
  return graph
}

export default defineCommand({
  meta: { description: 'Import HTML/CSS/Tailwind into an Kalka document' },
  args: {
    file: input('Input HTML file path'),
    output: option('Output file path (default: <name>.<format>)', { alias: 'o' }),
    format: option('Output format: fig or json (default: fig)', { alias: 'f', default: 'fig' }),
    css: option('CSS file to apply before conversion'),
    cssText: option('Inline CSS text to apply before conversion'),
    tailwind: option('Tailwind utility candidates to compile and apply'),
    tailwindFile: option('File containing Tailwind utility candidates'),
    pageName: option('Scene graph page name (default: DOM/CSS)', { default: 'DOM/CSS' }),
    json: flag('Print a machine-readable summary to stdout')
  },
  async run({ args }) {
    const { file, pageName } = args
    const format = args.format.toLowerCase()
    if (format !== 'fig' && format !== 'json') {
      stop(`Invalid format "${args.format}". Use fig or json.`)
    }

    const html = await readFile(file, 'utf8')
    const css = await gather(args.css, args.cssText)
    const tailwind = await gather(args.tailwindFile, args.tailwind)
    const { document, graph } = await convert(html, {
      css: css.length > 0 ? css.join('\n') : undefined,
      classes: compact(tailwind.join(' ').split(/\s+/)),
      pageName
    })

    const output = resolve(args.output || `${basename(file, extname(file))}.${format}`)
    await mkdir(dirname(output), { recursive: true })
    if (format === 'fig') await saveAs(graph, 'fig', output)
    else await writeFile(output, `${JSON.stringify(document, null, 2)}\n`)

    const result = {
      input: file,
      output,
      format,
      pages: graph.getPages().length,
      rootElements: document.children.length
    }
    if (args.json) return printJSON(result)
    print(ok(`Converted ${file} → ${output}`))
    return print(list([{ header: 'HTML/CSS import', details: result }]))
  }
})
