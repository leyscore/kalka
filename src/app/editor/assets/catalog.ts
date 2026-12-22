import { FRESH_LIBRARY_ID, isHiddenFromPublishing } from '@kalka/core/library'
import type { SceneNode, SymbolLink } from '@kalka/scene-graph'

import { pageOf } from '@/app/editor/design-check/pages'
import type { EditorStore } from '@/app/editor/session'
import { libraryAssetId, type EnabledLibraryAsset } from '@/app/libraries'

/** The heading assets are listed under: a page of the document, or a library. */
type AssetShelf = Pick<SceneNode, 'id' | 'name'>

interface AssetFacts {
  id: string
  name: string
  type: 'COMPONENT' | 'COMPONENT_SET'
  shelf: AssetShelf
  description: string
  /** What names the component in the library it came from or belongs to. */
  libraryKey: string | null
  /** The page about it: its documentation or, with `madeFrom`, the work it was made from. */
  link: SymbolLink | null
  /** Whose work it was made from. Only Kalka's own library says so by its links. */
  madeFrom: string | null
}

interface VariantProperty {
  name: string
  values: string[]
}

/** A component or set drawn in this document. */
export interface DocumentAsset extends AssetFacts {
  origin: 'document'
  /** The component an instance is made of: a set's default variant, null while it has none. */
  componentId: string | null
  variants: { count: number; properties: VariantProperty[]; conflicting: boolean }
  hidden: boolean
}

/** A component of an enabled library, which joins the document once it is used. */
export interface SharedAsset extends AssetFacts {
  origin: 'library'
  libraryId: string
  revisionId: string
  key: string
}

export type Asset = DocumentAsset | SharedAsset

/** Links come with files and libraries from anyone, so only an address of the web is followed. */
function webLink(link: SymbolLink | null | undefined): SymbolLink | null {
  return link && /^https?:\/\//i.test(link.uri) ? link : null
}

function isVariant({ graph }: EditorStore, { parentId }: SceneNode): boolean {
  return parentId !== null && graph.getNode(parentId)?.type === 'COMPONENT_SET'
}

const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name)

function variantsOf(editor: EditorStore, set: SceneNode): DocumentAsset['variants'] {
  const options = editor.collectVariantOptions(set.id)
  return {
    count: set.childIds.length,
    properties: Array.from(options, ([name, values]) => ({
      name,
      values: [...values].toSorted((a, b) => a.localeCompare(b))
    })),
    conflicting: editor.getComponentSetVariantConflicts(set.id).length > 0
  }
}

function describeComponent(
  editor: EditorStore,
  node: SceneNode,
  unplaced: AssetShelf
): DocumentAsset {
  const isSet = node.type === 'COMPONENT_SET'
  const page = editor.graph.getNode(pageOf(editor.graph, node.id) ?? '')
  return {
    origin: 'document',
    id: node.id,
    name: node.name,
    type: isSet ? 'COMPONENT_SET' : 'COMPONENT',
    shelf: page ? { id: page.id, name: page.name } : unplaced,
    description: node.symbolDescription,
    libraryKey: node.sourceLibraryKey,
    link: webLink(node.symbolLinks.at(0)),
    madeFrom: null,
    componentId: isSet ? (editor.getDefaultVariantForComponentSet(node.id)?.id ?? null) : node.id,
    variants: isSet ? variantsOf(editor, node) : { count: 0, properties: [], conflicting: false },
    hidden: isHiddenFromPublishing(node)
  }
}

/**
 * The document's own components by name, a set standing for its variants. What a library brought in
 * is left out, as the library lists it. `unplaced` is the shelf of a component on no page.
 */
export function documentAssets(editor: EditorStore, unplaced: AssetShelf): DocumentAsset[] {
  return editor.graph
    .nodesOfType('COMPONENT', 'COMPONENT_SET')
    .filter((node) => !node.librarySource?.readOnly && !isVariant(editor, node))
    .map((node) => describeComponent(editor, node, unplaced))
    .toSorted(byName)
}

export function sharedAsset(entry: EnabledLibraryAsset): SharedAsset {
  const { libraryId, libraryName, revisionId, asset, link } = entry
  return {
    origin: 'library',
    id: libraryAssetId(libraryId, asset.key),
    name: asset.name,
    type: asset.type,
    shelf: { id: `library:${libraryId}`, name: libraryName },
    description: asset.description,
    libraryKey: asset.key,
    link: webLink(link),
    madeFrom: libraryId === FRESH_LIBRARY_ID ? (link?.displayName ?? null) : null,
    libraryId,
    revisionId,
    key: asset.key
  }
}

/** The assets whose name holds `query`, under their shelves by name. */
export function shelveAssets(assets: readonly Asset[], query: string) {
  const wanted = query.trim().toLowerCase()
  const shelves = new Map<string, AssetShelf & { assets: Asset[] }>()
  for (const asset of assets) {
    if (!asset.name.toLowerCase().includes(wanted)) continue
    const shelf = shelves.get(asset.shelf.id)
    if (shelf) shelf.assets.push(asset)
    else shelves.set(asset.shelf.id, { ...asset.shelf, assets: [asset] })
  }
  return [...shelves.values()].toSorted(byName)
}
