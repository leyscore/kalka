import { deflateSync, inflateSync } from 'fflate'
import { fromUint8Array, isValid, toUint8Array } from 'js-base64'
import * as v from 'valibot'

import {
  commentThreadsSchema,
  createInstanceOverrideState,
  deserializeInstanceOverrideState,
  handoffThreadsOn,
  serializeInstanceOverrideState,
  setInstanceOverride,
  type SceneGraph,
  type SceneNode
} from '@kalka/scene-graph'

import type {
  ClipboardNeeds,
  ClipboardNodeTree,
  ClipboardSnapshot
} from '#core/editor/clipboard/snapshot'
import { LAYER_TYPES } from '#core/io/formats/kalka/constants'

/**
 * Kalka's own clipboard format: the copied layers and their images as deflated JSON, in Base64,
 * inside an HTML comment that other applications ignore.
 */
const FORMAT = 'kalka/v1'

/** The first group names the marker: designs copied before the app was called Kalka have another. */
const PAYLOAD = /<!--\((kalka|openpencil)\)(.*?)\(\/\1\)-->/s

/** The layers of a copy and the pictures they show: another document may not have the rest. */
export type KalkaClipboardData = Pick<ClipboardSnapshot, 'nodes' | 'handoff'> &
  Pick<ClipboardNeeds, 'images'>

/** Draws a text layer's picture, for one that has none yet. */
export type TextPictureBuilder = (node: SceneNode) => Uint8Array | null

/* Reading. Any application can write the clipboard, so nothing in it is trusted. */

function decodeBase64(text: string): Uint8Array {
  // The decoder skips characters it does not know, and would return garbage.
  if (!isValid(text)) throw new TypeError('Invalid Base64 string')
  return toUint8Array(text)
}

/** Bytes as JSON writes a `Uint8Array`: an object from each index to its byte. */
const bytesSchema = v.pipe(
  v.record(v.string(), v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(255))),
  v.transform((byIndex) => Uint8Array.from(Object.values(byIndex)))
)

const geometrySchema = v.optional(
  v.array(
    v.looseObject({ windingRule: v.picklist(['NONZERO', 'EVENODD']), commandsBlob: bytesSchema })
  ),
  []
)

/** Copies from before positions were always written land at the origin. */
const positionSchema = v.optional(v.pipe(v.number(), v.finite()), 0)

/** The fields a paste reads into are checked and restored; the layer's others pass as they are. */
const layerSchema = v.pipe(
  v.looseObject({
    id: v.string(),
    type: v.picklist(['CANVAS', ...LAYER_TYPES]),
    x: positionSchema,
    y: positionSchema,
    fillGeometry: geometrySchema,
    strokeGeometry: geometrySchema,
    textPicture: v.optional(v.nullable(v.string())),
    instanceOverrides: v.optional(v.unknown()),
    overrides: v.optional(v.record(v.string(), v.unknown())),
    children: v.optional(
      v.array(v.lazy((): v.GenericSchema<unknown, ClipboardNodeTree> => layerSchema))
    )
  }),
  v.transform(({ overrides, instanceOverrides, textPicture, ...layer }): ClipboardNodeTree => {
    const restored: Partial<ClipboardNodeTree> = {
      ...layer,
      textPicture: typeof textPicture === 'string' ? decodeBase64(textPicture) : textPicture,
      instanceOverrides: instanceOverrides
        ? deserializeInstanceOverrideState(instanceOverrides)
        : flatOverrides(layer.id, overrides)
    }
    // A copy may predate some fields; pasting fills those in from the defaults.
    return restored as ClipboardNodeTree
  })
)

const payloadSchema = v.pipe(
  v.string(),
  v.parseJson(),
  v.object({
    format: v.picklist([FORMAT, 'openpencil/v1']),
    nodes: v.array(layerSchema),
    images: v.optional(v.record(v.string(), v.unknown()), {}),
    // Notes that cannot be read are left out; the layers they were on still paste.
    handoff: v.optional(v.fallback(commentThreadsSchema, []), [])
  })
)

/** Overrides as older copies list them: `layer:field`, or the field alone for the instance's own. */
function flatOverrides(instanceId: string, overrides: Record<string, unknown> = {}) {
  const state = createInstanceOverrideState()
  for (const [path, value] of Object.entries(overrides)) {
    const fieldAt = path.lastIndexOf(':') + 1
    const layerId = fieldAt === 0 ? instanceId : path.slice(0, fieldAt - 1)
    setInstanceOverride(state, instanceId, layerId, path.slice(fieldAt), value)
  }
  return state
}

/** The bytes of the JSON a payload holds, which the first versions did not compress. */
function payloadJSON(payload: string): Uint8Array {
  const bytes = decodeBase64(payload)
  try {
    return inflateSync(bytes)
  } catch {
    return bytes
  }
}

function readPayload(payload: string): KalkaClipboardData | null {
  const read = v.safeParse(payloadSchema, new TextDecoder().decode(payloadJSON(payload)))
  if (!read.success) {
    console.warn('Ignoring malformed Kalka clipboard data:', v.summarize(read.issues))
    return null
  }
  const { nodes, handoff } = read.output
  const images = new Map<string, Uint8Array>()
  for (const [hash, image] of Object.entries(read.output.images))
    if (typeof image === 'string') images.set(hash, decodeBase64(image))
  return handoff.length > 0 ? { nodes, images, handoff } : { nodes, images }
}

/** The layers a Kalka copy left in clipboard HTML; null when there are none it can read. */
export function parseKalkaClipboard(html: string): KalkaClipboardData | null {
  const payload = PAYLOAD.exec(html)?.[2]
  if (payload === undefined) return null
  try {
    return readPayload(payload)
  } catch (error) {
    console.warn('Failed to parse Kalka clipboard data:', error)
    return null
  }
}

/* Writing. */

/** Turns layers into JSON, noting on the way which layers and images went in. */
class LayerWriter {
  readonly written = new Set<string>()
  readonly images: Record<string, string> = {}

  constructor(
    private readonly graph: SceneGraph,
    private readonly drawText: TextPictureBuilder | undefined
  ) {}

  write(node: SceneNode): Record<string, unknown> {
    this.written.add(node.id)
    for (const { imageHash } of node.fills) this.addImage(imageHash)
    const children = this.graph.getChildren(node.id).map((child) => this.write(child))
    return {
      ...node,
      instanceOverrides: serializeInstanceOverrideState(node.instanceOverrides),
      textPicture: this.textPicture(node),
      // JSON leaves out what is undefined.
      children: children.length > 0 ? children : undefined
    }
  }

  private addImage(hash: string | undefined): void {
    const bytes = hash ? this.graph.images.get(hash) : undefined
    if (hash && bytes) this.images[hash] ??= fromUint8Array(bytes)
  }

  private textPicture(node: SceneNode): string | null | undefined {
    if (node.type !== 'TEXT' || !node.text || !this.drawText) return undefined
    const picture = node.textPicture ?? this.drawText(node)
    return picture ? fromUint8Array(picture) : null
  }
}

export function buildKalkaClipboardHTML(
  nodes: SceneNode[],
  graph: SceneGraph,
  textPictureBuilder?: TextPictureBuilder
): string {
  const writer = new LayerWriter(graph, textPictureBuilder)
  const layers = nodes.map((node) => writer.write(node))
  // A copied layer brings its annotations and measurements along, as in Figma.
  const handoff = handoffThreadsOn(graph, writer.written)
  const json = JSON.stringify({
    format: FORMAT,
    nodes: layers,
    images: writer.images,
    handoff: handoff.length > 0 ? handoff : undefined
  })
  const payload = fromUint8Array(deflateSync(new TextEncoder().encode(json)))
  return `<!--(kalka)${payload}(/kalka)-->`
}
