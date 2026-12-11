import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'

import {
  BUILTIN_IO_FORMATS,
  computeContentBounds,
  IORegistry,
  renderNodesToHTML
} from '@kalka/core/io'
import type { SceneGraph } from '@kalka/scene-graph'

/** One artboard written as a standalone page, with the files it refers to beside it. */
export interface ArtboardPage {
  /** A folder name of its own: the artboard's place on its page and its name. */
  name: string
  dir: string
  file: string
  /** The page's size in CSS pixels: what the artboard draws, shadows and strokes included. */
  width: number
  height: number
  /** The font files the page embeds, as its stylesheet declares them. */
  fonts: { family: string; weight: number; italic: boolean; path: string }[]
}

export async function loadGraph(path: string): Promise<SceneGraph> {
  const io = new IORegistry(BUILTIN_IO_FORMATS)
  const data = new Uint8Array(await readFile(path))
  return (await io.readDocument({ name: path, data })).graph
}

const FONT_FACE = /@font-face\s*\{([^}]*)\}/g

/** A font file a stylesheet declares: its address as written, and what the rule names it. */
export interface DeclaredFont {
  family: string
  weight: number
  italic: boolean
  url: string
}

/** The font files a stylesheet declares, by the family, weight and slant it gives each. */
export function declaredFonts(css: string): DeclaredFont[] {
  const fonts: DeclaredFont[] = []
  for (const [, body] of css.matchAll(FONT_FACE)) {
    const value = (name: string) => new RegExp(`${name}\\s*:\\s*([^;]+)`).exec(body)?.[1].trim()
    const url = /url\(\s*["']?([^"')]+)["']?\s*\)/.exec(value('src') ?? '')?.[1]
    const family = value('font-family')?.replace(/^["']|["']$/g, '')
    if (!url || !family) continue
    fonts.push({
      family,
      weight: Number(value('font-weight')) || 400,
      italic: (value('font-style') ?? 'normal') !== 'normal',
      url
    })
  }
  return fonts
}

/** The visible top-level layers of a document's first page, at most `limit`, spread over it. */
export function artboardsOf(
  graph: SceneGraph,
  limit: number
): { id: string; index: number; name: string }[] {
  const page = graph.getPages().at(0)
  const all = (page?.childIds ?? []).flatMap((id, index) => {
    const node = graph.getNode(id)
    return node?.visible ? [{ id, index, name: node.name }] : []
  })
  if (limit <= 0 || limit >= all.length) return all
  const picked = new Set<number>()
  for (let step = 0; step < limit; step++) {
    picked.add(Math.floor((step * (all.length - 1)) / Math.max(1, limit - 1)))
  }
  return all.filter((_, index) => picked.has(index))
}

/** Writes an artboard as the standalone page the CLI's image exports draw. */
export async function writeArtboardPage(
  graph: SceneGraph,
  artboard: { id: string; index: number; name: string },
  out: string
): Promise<ArtboardPage | null> {
  const bounds = computeContentBounds(graph, [artboard.id])
  if (!bounds) return null
  const name = `${String(artboard.index).padStart(4, '0')}-${artboard.name.replace(/[^\w-]+/g, '_').slice(0, 40)}`
  const dir = join(out, name)
  const { html, assets } = await renderNodesToHTML(
    graph,
    [artboard.id],
    { html: 'standalone', assets: 'external', fonts: 'loaded', pretty: false },
    'page.html'
  )
  await mkdir(dir, { recursive: true })
  const file = join(dir, 'page.html')
  await writeFile(file, html)
  const fonts: ArtboardPage['fonts'] = []
  for (const asset of assets) {
    const path = join(dir, asset.path)
    await mkdir(dirname(path), { recursive: true })
    await writeFile(path, asset.content)
    if (!asset.path.endsWith('.css')) continue
    const css =
      typeof asset.content === 'string' ? asset.content : new TextDecoder().decode(asset.content)
    for (const { url, ...font } of declaredFonts(css)) {
      fonts.push({ ...font, path: join(dirname(path), url) })
    }
  }
  return {
    name,
    dir,
    file,
    width: Math.max(1, Math.ceil(bounds.maxX - bounds.minX)),
    height: Math.max(1, Math.ceil(bounds.maxY - bounds.minY)),
    fonts
  }
}
