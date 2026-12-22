import type { Page } from '@playwright/test'

import type { SceneNode } from '@kalka/scene-graph'

import { editorStore } from './editor/store'

/** What specs look at in a layer. The rest stays in the page, where some of it cannot leave. */
const FIELDS = [
  ...(['id', 'type', 'name', 'text', 'visible', 'childIds', 'vectorNetwork'] as const),
  ...(['x', 'y', 'width', 'height', 'rotation', 'flipX', 'clipsContent'] as const),
  ...(['minWidth', 'maxWidth', 'minHeight', 'maxHeight'] as const),
  ...(['layoutMode', 'layoutWrap', 'layoutGrow', 'layoutAlignSelf', 'layoutPositioning'] as const),
  ...(['primaryAxisSizing', 'counterAxisSizing'] as const),
  ...(['primaryAxisAlign', 'counterAxisAlign', 'itemSpacing', 'counterAxisSpacing'] as const),
  ...(['paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft'] as const),
  ...(['fills', 'strokes', 'independentStrokeWeights'] as const),
  ...(['cornerRadius', 'independentCorners'] as const),
  ...(['fontFamily', 'fontSize', 'fontWeight', 'italic', 'textAutoResize', 'styleRuns'] as const)
] satisfies (keyof SceneNode)[]

export type LayerFields = Pick<SceneNode, (typeof FIELDS)[number]>

/** The fields of the layers with these ids, null for one that is gone. */
async function readLayers(page: Page, ids: string[]): Promise<(LayerFields | null)[]> {
  const store = await editorStore(page)
  const read = await store.evaluate(
    ({ graph }, { wanted, fields }) =>
      wanted.map((id) => {
        const layer = graph.getNode(id)
        return layer && Object.fromEntries(fields.map((field) => [field, layer[field]]))
      }),
    { wanted: ids, fields: FIELDS }
  )
  return read.map((layer) => (layer as LayerFields | undefined) ?? null)
}

async function selection(page: Page): Promise<string[]> {
  return (await editorStore(page)).evaluate(({ state }) => [...state.selectedIds])
}

const existing = (layers: (LayerFields | null)[]) => layers.filter((layer) => layer !== null)

/** How many layers are selected. */
export const getSelectedIds = async (page: Page) => (await selection(page)).length

/** The first selected layer, or null when there is none. */
export async function getSelectedNode(page: Page): Promise<LayerFields | null> {
  const [first] = await readLayers(page, (await selection(page)).slice(0, 1))
  return first ?? null
}

export const getSelectedNodes = async (page: Page) =>
  existing(await readLayers(page, await selection(page)))

export async function getNodeById(page: Page, id: string): Promise<LayerFields | null> {
  const [layer] = await readLayers(page, [id])
  return layer
}

/** The layers directly on the current page. */
export async function getPageChildren(page: Page): Promise<LayerFields[]> {
  const store = await editorStore(page)
  const ids = await store.evaluate(
    ({ graph, state }) => graph.getNode(state.currentPageId)?.childIds.slice() ?? []
  )
  return existing(await readLayers(page, ids))
}

/** The current page's artboards, each with its texts in order and how many images it shows. */
export async function getArtboardContents(page: Page) {
  const store = await editorStore(page)
  return store.evaluate(({ graph, state }) => {
    const inside = (id: string): string[] => [
      id,
      ...(graph.getNode(id)?.childIds ?? []).flatMap(inside)
    ]
    return graph.getChildren(state.currentPageId).map((artboard) => {
      const layers = inside(artboard.id).flatMap((id) => graph.getNode(id) ?? [])
      const { name, type, x, y, width, height } = artboard
      const texts = layers.filter((layer) => layer.type === 'TEXT').map(({ text }) => text)
      const images = layers.flatMap(({ fills }) => fills.filter(({ type: of }) => of === 'IMAGE'))
      return { name, type, x, y, width, height, texts, images: images.length }
    })
  })
}

/** The text layer being typed in, or null. */
export const getEditingTextId = async (page: Page) =>
  (await editorStore(page)).evaluate(({ state }) => state.editingTextId)
