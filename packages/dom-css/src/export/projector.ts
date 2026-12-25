import {
  drawsImage,
  imageDescription,
  readIcon,
  type SceneGraph,
  type SceneNode
} from '@kalka/scene-graph'
import { lineEndCaps } from '@kalka/scene-graph/arrow-caps'
import type { WriteContext } from '@kalka/scene-graph/css-model'

import { DesignTokens, type CSSModes } from '../tokens/references'
import type { DesignElement, DesignNode, DesignStyleDeclaration } from '../types'
import { imageDataURL } from './data-url'
import { withFontFallbacks } from './font-fallbacks'
import { hairlineStyle } from './hairlines'
import { layerStyle, withoutBoxPaint } from './layer-style'
import { maskStyle } from './masks'
import { paintLayers } from './paint-layers'
import type { ProjectionOptions } from './projection'
import { asAutoLayoutSizes, asSavedSizes, flowPlacement } from './sizing'
import {
  imageSourceURL,
  INTERACTIVE_TAGS,
  nestedTag,
  photoDescription,
  VECTOR_SHAPES,
  withBlockDisplay,
  defaultTagForNode
} from './tags'
import { textRunChildren } from './text-runs'

/** What an element has from those around it. */
interface Surroundings {
  modes: CSSModes
  /** Whether it is in a link or a button, where HTML allows no other. */
  interactive: boolean
}

/** A layer on its way to being an element, with what was worked out about it so far. */
interface Pending extends WriteContext {
  layer: SceneNode
  attrs: Record<string, string>
  inside: Surroundings
}

/** What the layers in a parent ask of one another. */
interface SiblingTraits {
  /** One is placed freely, over or under those in the flow. */
  absolute: boolean
  masks: boolean
}

/**
 * Whether only a drawing shows a shape's stroke as it is. CSS outlines have one color and even
 * width, and a line there is a box, so gradients, brushes and arrowheads are beyond it. A shape
 * that has a tag of its own is to stay an element all the same.
 */
function hasDrawnStroke(layer: SceneNode): boolean {
  const isLine = layer.type === 'LINE'
  if (!isLine && layer.type !== 'RECTANGLE' && layer.type !== 'ELLIPSE') return false
  if (layer.htmlTag || layer.childIds.length > 0) return false
  const stroke = layer.strokes.find(({ visible }) => visible)
  if (!stroke) return false
  if (stroke.type !== 'SOLID') return true
  if (!isLine) return false
  if (layer.strokeBrush !== null || layer.strokeWidthProfile.length > 0) return true
  const ends = lineEndCaps(stroke.cap ?? layer.strokeCap, layer.vectorNetwork)
  return [ends.start, ends.end].some((cap) => cap !== 'NONE' && cap !== 'SQUARE')
}

/** How a layer's element tells people who can't see it what it shows. */
function descriptionAttributes(layer: SceneNode): Record<string, string> {
  const description = imageDescription(layer)
  if (description === undefined) return {}
  if (defaultTagForNode(layer) === 'img') return { alt: description }
  return description ? { role: 'img', 'aria-label': description } : { 'aria-hidden': 'true' }
}

/**
 * Projects layers to DOM elements, all of them from the same graph and with the same options. The
 * graph must not change meanwhile: what is found out about a parent holds for all of its layers.
 */
export class LayerProjector {
  readonly tokens: DesignTokens | undefined
  readonly #graph: SceneGraph
  readonly #options: ProjectionOptions
  readonly #traits = new Map<string, SiblingTraits>()

  constructor(graph: SceneGraph, options: ProjectionOptions) {
    const { tokens = true } = options
    this.#graph = graph
    this.#options = options
    if (tokens) this.tokens = tokens instanceof DesignTokens ? tokens : new DesignTokens(graph)
  }

  /** Projects a layer to go at the top of a document, or null for one that is not shown. */
  root(layer: SceneNode): DesignNode | null {
    const modes: CSSModes = this.tokens?.defaultModes ?? new Map<string, string>()
    return this.#project(layer, { modes, interactive: false }, true)
  }

  #project(layer: SceneNode, around: Surroundings, isRoot: boolean): DesignElement | null {
    const { shown, internal = false, masks = true, vectorElement, hairlineScale } = this.#options
    if (!layer.visible && !shown?.has(layer.id)) return null
    if (layer.internalOnly && !internal) return null
    const graph = this.#graph
    const parent = layer.parentId ? graph.getNode(layer.parentId) : undefined
    const entered = this.tokens?.enter(layer, isRoot ? null : around.modes)
    const modes = entered?.modes ?? around.modes
    const element = this.#element(
      {
        layer,
        parent,
        css: (field, literal) => this.tokens?.reference(layer, field, modes) ?? literal,
        attrs: { ...this.#attributes(layer), ...entered?.attrs },
        inside: { ...around, modes }
      },
      isRoot
    )

    const masked = masks && (layer.isMask || this.#traitsIn(parent).masks)
    const placed = {
      ...flowPlacement(graph, layer),
      ...(masked ? maskStyle(graph, layer, vectorElement) : {}),
      ...hairlineStyle(layer, element.inlineStyle, hairlineScale)
    }
    if (Object.keys(placed).length > 0) element.inlineStyle = { ...element.inlineStyle, ...placed }
    return element
  }

  #element(pending: Pending, isRoot: boolean): DesignElement {
    const { layer } = pending
    if (layer.type === 'TEXT') return this.#text(pending)
    // An icon is drawn whole, whatever it is made of.
    if (VECTOR_SHAPES.has(layer.type) || readIcon(layer) || hasDrawnStroke(layer)) {
      const drawing = this.#drawing(pending, () => layerStyle(layer, pending))
      if (drawing) return drawing
    }
    const isPage = layer.type === 'CANVAS'
    const tagName = nestedTag(this.#graph, layer, pending.inside)
    const inside = INTERACTIVE_TAGS.has(tagName)
      ? { ...pending.inside, interactive: true }
      : pending.inside
    const layers = this.#options.shallow && isRoot ? [] : this.#graph.getChildren(layer.id)
    const children = layers.flatMap((child) => this.#project(child, inside, false) ?? [])
    return {
      type: 'element',
      tagName: isPage ? 'main' : tagName,
      attrs: pending.attrs,
      ...(isPage ? {} : { inlineStyle: this.#boxStyle(pending, tagName) }),
      sourceSceneNodeId: layer.id,
      sourceSceneNode: layer,
      children
    }
  }

  #attributes(layer: SceneNode): Record<string, string> {
    const attrs: Record<string, string> = {}
    if (this.#options.includeSourceIds !== false) attrs['data-kalka-node-id'] = layer.id
    const url = imageSourceURL(layer)
    if (url) attrs.src = url
    const photo = photoDescription(layer)
    if (photo !== undefined) attrs['data-photo'] = photo
    if (layer.htmlClasses.length > 0) attrs.class = layer.htmlClasses.join(' ')
    if (layer.shader) {
      // Paper Shaders looks for the first to know what to draw on, and the second says what.
      attrs['data-paper-shader'] = ''
      attrs['data-kalka-shader'] = JSON.stringify(layer.shader)
    }
    const fill = defaultTagForNode(layer) === 'img' ? layer.fills.at(0) : undefined
    const hash = fill && drawsImage(fill) ? fill.imageHash : undefined
    const image = hash ? this.#graph.images.get(hash) : undefined
    if (image) attrs.src = imageDataURL(image)
    return { ...attrs, ...descriptionAttributes(layer) }
  }

  /** The layer as the engine draws it, in the place its box would have. */
  #drawing({ layer, attrs }: Pending, style: () => DesignStyleDeclaration): DesignElement | null {
    const drawn = this.#options.vectorElement?.(this.#graph, layer)
    if (!drawn) return null
    return {
      ...drawn,
      attrs: { ...drawn.attrs, ...attrs },
      inlineStyle: { ...drawn.inlineStyle, ...withoutBoxPaint(style()) },
      sourceSceneNodeId: layer.id,
      sourceSceneNode: layer
    }
  }

  #text(pending: Pending): DesignElement {
    const { layer, parent, attrs, inside } = pending
    const style = layerStyle(layer, pending)
    if (this.#traitsIn(parent).absolute) style.position ||= 'relative'
    // CSS has no way to set text on a path, but the file has the outlines of its glyphs.
    const curved = layer.textPathData === null ? null : this.#drawing(pending, () => style)
    if (curved) return curved
    const tagName = nestedTag(this.#graph, layer, inside)
    const links = !inside.interactive && !INTERACTIVE_TAGS.has(tagName)
    const element: DesignElement = {
      type: 'element',
      tagName,
      attrs,
      inlineStyle: style,
      sourceSceneNodeId: layer.id,
      sourceSceneNode: layer,
      children: textRunChildren(layer, { links })
    }
    return withFontFallbacks(element, this.#options.fontFallbacks ?? [])
  }

  #boxStyle({ layer, parent, css }: Pending, tagName: string): DesignStyleDeclaration {
    const graph = this.#graph
    const { derivedSizes, tiles = true, vectorElement } = this.#options
    const sized = asAutoLayoutSizes(graph, derivedSizes ? asSavedSizes(layer) : layer)
    const style = withBlockDisplay(tagName, layerStyle(sized, { parent, css }))
    if (tiles) Object.assign(style, paintLayers(graph, layer, { css, style, vectorElement }))
    // Absolute layers are placed from the nearest positioned box, which has to be their parent.
    // They also paint over anything not positioned, so next to one, all layers are.
    if (this.#traitsIn(layer).absolute || this.#traitsIn(parent).absolute)
      style.position ||= 'relative'
    return style
  }

  /** Asked for each layer about its parent, which may have thousands, so it is worked out once. */
  #traitsIn(parent: SceneNode | undefined): SiblingTraits {
    if (!parent) return { absolute: false, masks: false }
    let traits = this.#traits.get(parent.id)
    if (!traits) {
      const layers = this.#graph.getChildren(parent.id)
      traits = {
        absolute: layers.some(({ layoutPositioning }) => layoutPositioning === 'ABSOLUTE'),
        masks: layers.some(({ isMask }) => isMask)
      }
      this.#traits.set(parent.id, traits)
    }
    return traits
  }
}
