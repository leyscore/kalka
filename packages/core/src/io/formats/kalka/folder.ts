import { omit } from 'es-toolkit/object'

import { tokenStylesheet } from '@kalka/dom-css/export'
import {
  createDefaultNode,
  DEFAULT_INTER_VERSION,
  doubleBlurRadii,
  generateId,
  moveStylesToInternalPage,
  projectFontFiles,
  readProjectFontFiles,
  SceneGraph,
  type EnabledLibraryBinding,
  type SceneNode
} from '@kalka/scene-graph'

import { withEveryPage } from '#core/io/every-page'
import { withPagesClosed } from '#core/io/pages-closed'

import { imageFilePath, imageHashFromPath, imageSourceResolver } from './assets'
import { readClassRules, reconcileClasses, stylesFile } from './classes'
import {
  ATTR,
  KALKA_FORMAT_ID,
  KALKA_FORMAT_VERSION,
  PAGES_DIR,
  PROJECT_FILE,
  STYLES_FILE,
  TOKENS_CSS_FILE,
  TOKENS_FILE
} from './constants'
import { readPageLayers } from './layers-read'
import { artboardPositions, pageWriteContext, writePageHTML, writePageSteps } from './layers-write'
import { parseProject, type Project, type SavedPage } from './project'
import { decodeResidual, layerResidual, parseResidualAttribute, type Residual } from './residual'
import { readTokensFile, tokensDocument } from './tokens-file'
import { decodeValue, encodeValue } from './values'
import { readVariables, savedCollections } from './variables'

/** A file of a Kalka folder: its path inside the folder, `/`-separated, and its content. */
export interface KalkaFile {
  path: string
  content: Uint8Array
}

const encoder = new TextEncoder()
const decoder = new TextDecoder()

/** Disks refuse a file name past 255 bytes; this leaves room for a number and `.html`. */
const MAX_PAGE_FILE_BYTES = 200
/** Names Windows keeps for devices and refuses for a file, whatever its extension. */
const WINDOWS_DEVICES = /^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])$/

function json(value: unknown): string {
  return `${JSON.stringify(value, null, 2)}\n`
}

/**
 * A page name as a file name: lowercase words joined by `-`, Latin letters without their accents,
 * other scripts as they are, so `日本語` stays a name rather than becoming `page`.
 */
function slug(name: string): string {
  const words = name
    .normalize('NFKD')
    .replaceAll(/(?<=[a-z])[̀-ͯ]+/gi, '')
    .normalize('NFC')
    .toLowerCase()
    .replaceAll(/[^\p{L}\p{N}]+/gu, '-')
  const kept = startWithin(words, MAX_PAGE_FILE_BYTES).replaceAll(/^-+|-+$/g, '')
  if (!kept) return 'page'
  return WINDOWS_DEVICES.test(kept) ? `${kept}-page` : kept
}

/** The start of `text` that fits in `bytes` of UTF-8, cut between characters. */
function startWithin(text: string, bytes: number): string {
  const { read } = encoder.encodeInto(text, new Uint8Array(bytes))
  return text.slice(0, read)
}

function pageFiles(pages: readonly SceneNode[]): string[] {
  const taken = new Set<string>()
  return pages.map((page) => {
    const base = slug(page.name)
    let name = base
    for (let count = 2; taken.has(name); count++) name = `${base}-${count}`
    taken.add(name)
    return `${PAGES_DIR}/${name}.html`
  })
}

/** A page as `project.json` makes it before its props: what reading and writing both start from. */
function pageNode(id: string, name: string, internal: boolean): SceneNode {
  return createDefaultNode(() => id, 'CANVAS', {
    name,
    internalOnly: internal,
    width: 0,
    height: 0
  })
}

/** The document root as a new graph makes it. */
function rootNode(id: string): SceneNode {
  return createDefaultNode(() => id, 'FRAME', { name: 'Document', width: 0, height: 0 })
}

const PAGE_FLAGS = ['visible', 'locked'] as const

function pageResidual(page: SceneNode) {
  const read = pageNode(page.id, page.name, page.internalOnly)
  const residual = layerResidual(page, read) ?? {}
  for (const flag of PAGE_FLAGS) if (page[flag] !== read[flag]) residual[flag] = page[flag]
  return Object.keys(residual).length > 0 ? residual : null
}

function propsOf(residual: Record<string, unknown> | null) {
  const encoded = residual && encodeValue(residual)
  return encoded && typeof encoded === 'object' && !Array.isArray(encoded) ? encoded : undefined
}

function settings(graph: SceneGraph): NonNullable<Project['settings']> {
  const saved: NonNullable<Project['settings']> = {
    colorSpace: graph.documentColorSpace,
    activeModes: Object.fromEntries(graph.activeMode),
    blurRadius: 'figma'
  }
  if (graph.enabledLibraries.size > 0) saved.libraries = encodeValue(graph.enabledLibraries)
  if (graph.interVersion !== DEFAULT_INTER_VERSION) saved.interVersion = graph.interVersion
  if (graph.thumbnailNodeId && graph.hasNode(graph.thumbnailNodeId))
    saved.thumbnail = graph.thumbnailNodeId
  return saved
}

/** How a document is written when the caller shares its thread with a person at work. */
export interface KalkaWriteOptions {
  /**
   * Awaited between two artboards of a page, so a frame can go through: a large document is
   * otherwise written in one stretch of several seconds. It rejects to give the write up, as
   * it must when the document changed meanwhile: a page is written from layers that hold still.
   */
  pause?: () => Promise<void>
}

/** Lets the objects of the layers read so far go, which stay until a task ends. */
const nextTask = () =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, 0)
  })

async function pageHTML(
  graph: SceneGraph,
  page: SceneNode,
  context: ReturnType<typeof pageWriteContext>,
  pause: KalkaWriteOptions['pause']
): Promise<string> {
  if (!pause) return writePageHTML(graph, page, context)
  const steps = writePageSteps(graph, page, context)
  for (;;) {
    const step = steps.next()
    if (step.done) return step.value
    await pause()
  }
}

/**
 * The document as a Kalka folder: a page of HTML per page, `styles.css`, the variables as W3C
 * design tokens and the CSS variables they make, the images, the fonts it carries with their
 * licences, and `project.json` tying them together. Files come sorted by path, and saving an unchanged document writes the same bytes.
 */
export async function writeKalkaFolder(
  source: SceneGraph,
  options: KalkaWriteOptions = {}
): Promise<KalkaFile[]> {
  const graph = withPagesClosed(await withEveryPage(source), source)
  const files: KalkaFile[] = []
  const text = (path: string, content: string) =>
    files.push({ path, content: encoder.encode(content) })

  const context = pageWriteContext(graph)
  const pages = graph.getPages(true)
  const paths = pageFiles(pages)
  for (const [index, page] of pages.entries()) {
    text(paths[index], await pageHTML(graph, page, context, options.pause))
    // Only in a copy: someone could edit the document itself meanwhile.
    if (graph !== source) await nextTask()
  }
  await options.pause?.()
  const savedPages: SavedPage[] = pages.map((page, index) => {
    const artboards = [...artboardPositions(graph, page)].map(([id, { x, y }]) => ({ id, x, y }))
    const saved: SavedPage = { id: page.id, name: page.name, file: paths[index] }
    if (page.internalOnly) saved.internal = true
    if (artboards.length > 0) saved.artboards = artboards
    const props = propsOf(pageResidual(page))
    if (props) saved.props = props
    return saved
  })

  const tokens = json(tokensDocument(graph))
  text(TOKENS_FILE, tokens)
  text(TOKENS_CSS_FILE, (await tokenStylesheet(graph, { format: 'css' })).css)
  text(STYLES_FILE, stylesFile(graph))

  for (const [hash, bytes] of graph.images)
    files.push({ path: imageFilePath(hash, bytes), content: bytes })
  files.push(...projectFontFiles(graph.fonts))

  const root = graph.getNode(graph.rootId)
  const variables = savedCollections(graph, readTokensFile(tokens), new SceneGraph())
  const project: Project = {
    format: KALKA_FORMAT_ID,
    version: KALKA_FORMAT_VERSION,
    root: { id: graph.rootId },
    pages: savedPages,
    settings: settings(graph)
  }
  const rootProps = propsOf(root ? layerResidual(root, rootNode(root.id)) : null)
  if (rootProps) project.root.props = rootProps
  if (variables.length > 0) project.variables = variables
  text(PROJECT_FILE, json(project))
  return files.sort((a, b) => a.path.localeCompare(b.path, 'en'))
}

function applySettings(graph: SceneGraph, saved: Project['settings']): void {
  if (!saved) return
  if (saved.colorSpace) graph.documentColorSpace = saved.colorSpace
  if (saved.interVersion) graph.interVersion = saved.interVersion
  if (saved.thumbnail) graph.thumbnailNodeId = saved.thumbnail
  for (const [collectionId, modeId] of Object.entries(saved.activeModes ?? {}))
    if (graph.variableCollections.has(collectionId)) graph.activeMode.set(collectionId, modeId)
  const libraries = saved.libraries === undefined ? undefined : decodeValue(saved.libraries)
  if (libraries instanceof Map)
    for (const [key, binding] of libraries)
      if (typeof key === 'string') graph.enabledLibraries.set(key, binding as EnabledLibraryBinding)
}

/** Pages a folder holds that `project.json` does not list, such as one written by hand. */
function unlistedPages(files: ReadonlyMap<string, Uint8Array>, project: Project): SavedPage[] {
  const listed = new Set(project.pages.map((page) => page.file))
  return [...files.keys()]
    .filter((path) => /^pages\/[^/]+\.html$/i.test(path) && !listed.has(path))
    .sort()
    .map((file) => ({ id: '', name: file.slice(PAGES_DIR.length + 1, -'.html'.length), file }))
}

function addPage(graph: SceneGraph, saved: SavedPage): SceneNode {
  const node = pageNode(saved.id, saved.name, saved.internal ?? false)
  if (saved.props) {
    Object.assign(node, decodeResidual(saved.props, node))
    // A page has no element to carry these flags, so its props hold them.
    for (const flag of PAGE_FLAGS) {
      const value = saved.props[flag]
      if (typeof value === 'boolean') node[flag] = value
    }
  }
  const fields = omit(node, ['id', 'childIds', 'parentId'])
  if (saved.id && !graph.getNode(saved.id))
    return graph.createNodeWithId(saved.id, 'CANVAS', graph.rootId, fields)
  return graph.createNode('CANVAS', graph.rootId, fields)
}

/**
 * Opens a Kalka folder from its files, by path relative to the folder. Pages are read from their
 * HTML, so edits made to it outside Kalka, and pages added by hand, open too.
 */
export function readKalkaFolder(files: ReadonlyMap<string, Uint8Array>): SceneGraph {
  const textOf = (path: string): string | undefined => {
    const bytes = files.get(path)
    return bytes && decoder.decode(bytes)
  }
  const projectText = textOf(PROJECT_FILE)
  if (projectText === undefined) throw new Error('Not a Kalka folder: project.json is missing')
  const project = parseProject(projectText)

  let rootPending = true
  const graph = new SceneGraph(() => {
    if (!rootPending) return generateId()
    rootPending = false
    return project.root.id
  })
  for (const page of graph.getPages(true)) graph.deleteNode(page.id)
  const root = graph.getNode(graph.rootId)
  if (root && project.root.props)
    graph.setNodeFieldsRaw(root.id, decodeResidual(project.root.props, root))

  for (const [path, bytes] of files) {
    const hash = imageHashFromPath(path)
    if (hash !== null) graph.images.set(hash, bytes)
  }
  graph.fonts = readProjectFontFiles(files)

  readVariables(graph, readTokensFile(textOf(TOKENS_FILE) ?? '{}'), project.variables ?? [])
  applySettings(graph, project.settings)

  // The CSS of a page still draws the blurs it holds as it did; those in props need twice the radius.
  const withFigmaBlurs = (residual: Residual): Residual => {
    if (project.settings?.blurRadius === undefined) doubleBlurRadii(residual)
    return residual
  }
  const resolveImage = imageSourceResolver(graph.images)
  const classRules = readClassRules(textOf(STYLES_FILE))
  for (const saved of [...project.pages, ...unlistedPages(files, project)]) {
    // The page's bytes go to the parser as they are, which decodes them as `TextDecoder` does.
    const html = files.get(saved.file)
    if (html === undefined) throw new Error(`A page is missing: ${saved.file}`)
    const page = addPage(graph, saved)
    readPageLayers(graph, page, html, {
      artboards: new Map((saved.artboards ?? []).map(({ id, x, y }) => [id, { x, y }])),
      resolveImage,
      classRules,
      residual: (node, element) => {
        if (element.props !== undefined) return withFigmaBlurs(decodeResidual(element.props, node))
        return ATTR.props in element.attrs
          ? withFigmaBlurs(parseResidualAttribute(element.attrs[ATTR.props], node))
          : null
      }
    })
  }
  reconcileClasses(graph, classRules)
  // Documents saved before styles had a page of their own kept them among a page's layers.
  moveStylesToInternalPage(graph)
  return graph
}
