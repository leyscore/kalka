import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { basename, dirname, extname, resolve } from 'node:path'

import { defineCommand } from 'citty'
import { compact } from 'es-toolkit/array'

import {
  createHeadlessCSSRuntime,
  htmlToDesignDocument,
  htmlToSceneGraph,
  tailwindHTMLToDesignDocument,
  tailwindHTMLToSceneGraph
} from '@kalka/dom-css'

import { list, ok } from '#cli/format'
import { print, printJSON, stop } from '#cli/output'
import { saveAs } from '#cli/save-document'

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
  const runtime = createHeadlessCSSRuntime()
  if (classes.length > 0) {
    const options = { css, runtime, pageName }
    return {
      document: await tailwindHTMLToDesignDocument(html, classes, options),
      graph: await tailwindHTMLToSceneGraph(html, classes, options)
    }
  }
  const options = { cssText: css, runtime, pageName }
  return {
    document: await htmlToDesignDocument(html, options),
    graph: await htmlToSceneGraph(html, options)
  }
}

export default defineCommand({
  meta: { description: 'Import HTML/CSS/Tailwind into an Kalka document' },
  args: {
    file: {
      type: 'positional',
      description: 'Input HTML file path',
      required: true
    },
    output: {
      type: 'string',
      alias: 'o',
      description: 'Output file path (default: <name>.<format>)',
      required: false
    },
    format: {
      type: 'string',
      alias: 'f',
      description: 'Output format: fig or json (default: fig)',
      default: 'fig'
    },
    css: {
      type: 'string',
      description: 'CSS file to apply before conversion',
      required: false
    },
    cssText: {
      type: 'string',
      description: 'Inline CSS text to apply before conversion',
      required: false
    },
    tailwind: {
      type: 'string',
      description: 'Tailwind utility candidates to compile and apply',
      required: false
    },
    tailwindFile: {
      type: 'string',
      description: 'File containing Tailwind utility candidates',
      required: false
    },
    pageName: {
      type: 'string',
      description: 'Scene graph page name (default: DOM/CSS)',
      default: 'DOM/CSS'
    },
    json: {
      type: 'boolean',
      description: 'Print a machine-readable summary to stdout'
    }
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
