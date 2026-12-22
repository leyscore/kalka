import * as v from 'valibot'

import {
  ANNOTATION_CATEGORIES,
  ANNOTATION_PROPERTIES,
  addAnnotation,
  canHaveDevStatus,
  documentAnnotationCategories,
  frameReview,
  handoffLabel,
  inheritedDevResources,
  isDevResourceURL,
  setFrameDevStatus,
  type DevResource,
  type SceneGraph
} from '@kalka/scene-graph'

import type { MethodTable, PropertyTable } from './property'

/**
 * Handoff through the Plugin API: a layer's `annotations`, a frame's or a section's `devStatus`,
 * and its dev resources (`getDevResourcesAsync` and the calls that add, edit and delete one), in
 * Figma's shapes. An annotation's `categoryId` names a preset (`accessibility`...) or the ID of
 * one of the document's own categories.
 */

/** Who a script's annotations and statuses are from. */
const SCRIPT_AUTHOR = { kind: 'agent' as const, name: 'Script' }

const annotationSchema = v.object({
  label: v.optional(v.string()),
  labelMarkdown: v.optional(v.string()),
  properties: v.optional(v.array(v.object({ type: v.picklist(ANNOTATION_PROPERTIES) }))),
  categoryId: v.optional(v.string())
})

const devStatusSchema = v.nullable(
  v.object({
    type: v.picklist(['READY_FOR_DEV', 'COMPLETED']),
    description: v.optional(v.string())
  })
)

function annotationsOf(scene: SceneGraph, nodeId: string) {
  return (scene.getNode(scene.rootId)?.comments ?? []).filter(
    (thread) => thread.anchor.nodeId === nodeId && thread.annotation
  )
}

function setAnnotations(scene: SceneGraph, nodeId: string, value: unknown): void {
  const parsed = v.safeParse(v.array(annotationSchema), value)
  if (!parsed.success) throw new Error(`Invalid annotations: ${v.summarize(parsed.issues)}`)
  const kept = (scene.getNode(scene.rootId)?.comments ?? []).filter(
    (thread) => !(thread.anchor.nodeId === nodeId && thread.annotation)
  )
  const known = new Set<string>([
    ...ANNOTATION_CATEGORIES,
    ...documentAnnotationCategories(scene).map((category) => category.id)
  ])
  const unknown = parsed.output.find(
    (annotation) => annotation.categoryId !== undefined && !known.has(annotation.categoryId)
  )
  if (unknown) throw new Error(`Unknown annotation category: ${unknown.categoryId}`)
  scene.updateNode(scene.rootId, { comments: kept })
  for (const annotation of parsed.output)
    addAnnotation(scene, nodeId, SCRIPT_AUTHOR, {
      label: annotation.label ?? annotation.labelMarkdown ?? '',
      category: annotation.categoryId,
      properties: (annotation.properties ?? []).map((property) => property.type)
    })
}

export interface FigmaDevResource extends DevResource {
  nodeId: string
  /** The main component or set a link on an instance comes from. */
  inheritedNodeId?: string
}

function resourcesWithChildren(
  scene: SceneGraph,
  nodeId: string,
  includeChildren: boolean
): FigmaDevResource[] {
  const node = scene.getNode(nodeId)
  if (!node) return []
  const own = [
    ...node.devResources.map((resource) => ({ ...resource, nodeId })),
    ...inheritedDevResources(scene, node).map(({ resource, from }) => ({
      ...resource,
      nodeId,
      inheritedNodeId: from.id
    }))
  ]
  if (!includeChildren) return own
  return [
    ...own,
    ...scene.getChildren(nodeId).flatMap((child) => resourcesWithChildren(scene, child.id, true))
  ]
}

function checkedURL(url: unknown): string {
  if (typeof url !== 'string' || !isDevResourceURL(url.trim()))
    throw new Error('A dev resource is a web link that starts with http:// or https://')
  return url.trim()
}

export interface FigmaDevStatus {
  type: 'READY_FOR_DEV' | 'COMPLETED'
  description?: string
}

export const handoffProperties = {
  annotations: {
    get: ({ scene, node }): readonly unknown[] =>
      Object.freeze(
        annotationsOf(scene, node.id).map((thread) => ({
          label: handoffLabel(thread),
          properties: (thread.annotation?.properties ?? []).map((type) => ({ type })),
          ...(thread.annotation?.category ? { categoryId: thread.annotation.category } : {})
        }))
      ),
    set(layer, annotations: readonly unknown[]) {
      layer.requireEditable()
      setAnnotations(layer.scene, layer.node.id, annotations)
    }
  },
  devStatus: {
    get({ scene, node }): FigmaDevStatus | null {
      const review = frameReview(scene, node.id)
      if (!review) return null
      return {
        // Changed since it was marked ready is still ready, with a change to look at.
        type: review.status === 'completed' ? 'COMPLETED' : 'READY_FOR_DEV',
        ...(review.description ? { description: review.description } : {})
      }
    },
    set(layer, value: FigmaDevStatus | null) {
      const parsed = v.safeParse(devStatusSchema, value)
      if (!parsed.success) throw new Error('devStatus takes { type, description } or null')
      const { id } = layer.node
      if (!canHaveDevStatus(layer.scene, id)) {
        throw new Error('Only a top-level frame or a section takes a dev status')
      }
      layer.requireEditable()
      const status = parsed.output && (parsed.output.type === 'COMPLETED' ? 'completed' : 'ready')
      const note = { description: parsed.output?.description }
      setFrameDevStatus(layer.scene, id, status, SCRIPT_AUTHOR.name, note)
    }
  }
} satisfies PropertyTable

export const handoffMethods = {
  getDevResourcesAsync: async (
    { scene, node },
    options: { includeChildren?: boolean } = {}
  ): Promise<FigmaDevResource[]> =>
    resourcesWithChildren(scene, node.id, options.includeChildren === true),
  async addDevResourceAsync(layer, link: string, name?: string): Promise<void> {
    const url = checkedURL(link)
    const { devResources } = layer.node
    if (devResources.some((resource) => resource.url === url)) {
      throw new Error(`The layer already links to ${url}`)
    }
    const added = { url, name: typeof name === 'string' ? name.trim() : '' }
    layer.change({ devResources: [...devResources, added] })
  },
  async editDevResourceAsync(
    layer,
    link: string,
    next: { name?: string; url?: string }
  ): Promise<void> {
    const { devResources } = layer.node
    const current = requireResource(devResources, link)
    const edited = {
      url: next.url === undefined ? current.url : checkedURL(next.url),
      name: typeof next.name === 'string' ? next.name.trim() : current.name
    }
    layer.change({
      devResources: devResources.map((resource) => (resource === current ? edited : resource))
    })
  },
  async deleteDevResourceAsync(layer, link: string): Promise<void> {
    const { devResources } = layer.node
    const { url } = requireResource(devResources, link)
    layer.change({ devResources: devResources.filter((resource) => resource.url !== url) })
  }
} satisfies MethodTable

function requireResource(resources: readonly DevResource[], url: unknown): DevResource {
  const found = resources.find((resource) => resource.url === url)
  if (found) return found
  throw new Error(`The layer has no dev resource at ${String(url)}`)
}
