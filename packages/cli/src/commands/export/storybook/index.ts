import { basename, dirname, extname, isAbsolute, relative, resolve, sep } from 'node:path'

import { vectorElement } from '@kalka/core/io'
import { exportStorybook, STORYBOOK_FRAMEWORKS, type StorybookFramework } from '@kalka/dom-css'
import type { SceneGraph } from '@kalka/scene-graph'

import { applyFontPolicy, type ExportTarget } from '#cli/commands/export/font-policy'
import type { ExportArgs } from '#cli/commands/export/options'
import { ok } from '#cli/format'
import { io, loadPages, loadDocument, requirePage } from '#cli/headless'
import { orStop, print, printError, stop } from '#cli/output'
import { useBrowserLayout } from '#cli/render/layout'

import { findDocuments, watchDocuments } from './documents'
import { documentFolder, storyFonts } from './fonts'
import { writeStoryFiles } from './output'
import { readStoryRules, storyPlan } from './rules'

interface StorybookArgs extends ExportArgs {
  /** The documents: a pattern that the shell expands arrives as several files. */
  _: string[]
}

/** The path from a folder to a file, as links and manifests write it. */
function pathFrom(folder: string, file: string): string {
  return relative(folder, resolve(file)).replaceAll(sep, '/')
}

/** The document's path in the repository, for `kalka://` links, when it is under this folder. */
function linkPath(file: string): string | undefined {
  const path = pathFrom(process.cwd(), file)
  return path.startsWith('../') || isAbsolute(path) ? undefined : path
}

const nameOf = (file: string) => basename(file, extname(file))

/** Draws a variant for the Design panel, at twice its size. */
async function drawVariant(graph: SceneGraph, nodeId: string): Promise<Uint8Array> {
  const content = { graph, target: { scope: 'node', nodeId } } as const
  const { data } = await io.exportContent('png', content, { format: 'PNG', scale: 2 })
  if (data instanceof Uint8Array) return data
  throw new Error('PNG export returned text.')
}

/** Writes the stories of a document to `output`, and returns how many story files they take. */
async function exportStories(
  file: string,
  output: string,
  framework: StorybookFramework,
  args: StorybookArgs
): Promise<number> {
  useBrowserLayout()
  const graph = await loadDocument(file)
  const { page } = args
  const pageId = page ? requirePage(graph, page).id : undefined
  await loadPages(graph)
  const drawsImages = args['design-images']
  if (drawsImages) {
    const target: ExportTarget = pageId ? { scope: 'page', pageId } : { scope: 'document' }
    await applyFontPolicy(args['font-policy'], { graph, target, format: 'PNG' })
  }

  // Read for each export, so that a watch follows changes to them.
  const rules = await readStoryRules(args.rules)
  // From the output, the path tells apart the documents that are exported there.
  const source = pathFrom(output, file)
  const files = await exportStorybook(graph, {
    framework,
    pageId,
    plan: rules ? storyPlan(rules) : undefined,
    fonts: args.fonts === 'none' ? undefined : storyFonts(graph.interVersion),
    folder: documentFolder(source, page),
    // Its name in the titles keeps apart the stories of documents exported together.
    document: nameOf(file),
    linkPath: linkPath(file),
    vectorElement,
    renderDesignImage: drawsImages ? (nodeId) => drawVariant(graph, nodeId) : undefined
  })
  if (files.length === 0) {
    throw new Error(`No components found in ${page ? `page "${page}"` : 'the document'}.`)
  }
  await writeStoryFiles(output, { source, page }, files)
  return files.filter(({ path }) => path.endsWith('.stories.ts')).length
}

function frameworkNamed(name: string): StorybookFramework {
  const framework = STORYBOOK_FRAMEWORKS.find((candidate) => candidate === name)
  if (framework) return framework
  return stop(`Invalid Storybook framework "${name}". Use ${STORYBOOK_FRAMEWORKS.join(', ')}.`)
}

/** The documents to export; ends the run when the other options do not fit them. */
async function documentsFor(args: StorybookArgs): Promise<string[]> {
  const documents = await orStop(() => findDocuments(args._))
  if (documents.length === 1) return documents
  if (!args.beside && !args.output) {
    stop(`${documents.length} documents need --beside, to write stories next to each, or --output.`)
  }
  if (args.page) {
    stop('--page names a page of one document; export a single document with it.')
  }
  return documents
}

export async function exportStorybookFromFile(args: StorybookArgs): Promise<void> {
  if (args.node) {
    stop('--node is not supported for Storybook export. Use --page to limit it to one page.')
  }
  if (args.beside && args.output) stop('--beside and --output cannot be used together.')
  const framework = frameworkNamed(args.framework)
  const documents = await documentsFor(args)

  let failures = 0
  const run = async (file: string) => {
    const output = args.beside
      ? dirname(resolve(file))
      : resolve(args.output || `${nameOf(file)}-stories`)
    try {
      const count = await exportStories(file, output, framework, args)
      print(ok(`Exported ${count} story files from ${file} to ${output}`))
    } catch (error) {
      failures++
      printError(`${file}: ${error instanceof Error ? error.message : String(error)}`)
    }
  }

  // In turn: documents that go to the same folder share its manifest.
  for (const document of documents) await run(document)
  if (args.watch) {
    // A document may be saved broken; the watch says so and waits for the next save.
    watchDocuments(documents, run)
    const watched = documents.length === 1 ? documents[0] : `${documents.length} documents`
    print(ok(`Watching ${watched} for changes`))
  } else if (failures > 0) process.exit(1)
}
