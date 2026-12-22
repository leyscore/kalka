import { imageSourceURL, tagForNode } from '@kalka/dom-css/export'
import type { SceneNode } from '@kalka/scene-graph'

import type { Place } from '#core/lint/place'
import type { LintFix, Rule } from '#core/lint/types'
import { isDefaultName } from '#core/lint/utils'

import { numberOption } from './options'

/** Offers a fix that restructures, unless the layer is locked or its component decides. */
function restructure(layer: SceneNode, place: Place | null, fix: LintFix) {
  return layer.locked || place?.inComponent ? {} : { suggestions: [fix] }
}

export const noDefaultNames: Rule = {
  meta: {
    id: 'no-default-names',
    category: 'naming',
    description: 'Layers should have descriptive names'
  },
  severity: 'info',
  check({ name, type, width, height }) {
    if (!isDefaultName(name)) return null
    // A dot or a hairline says what it is by its shape.
    const isShape = type === 'RECTANGLE' || type === 'ELLIPSE' || type === 'LINE'
    if (isShape && Math.max(width, height) < 24) return null
    return {
      message: `Default layer name "${name}" is not descriptive`,
      suggest: 'Rename to describe the layer purpose',
      data: { name }
    }
  }
}

export const noHiddenLayers: Rule = {
  meta: {
    id: 'no-hidden-layers',
    category: 'structure',
    description: 'Hidden layers may indicate unused elements'
  },
  severity: 'info',
  check(layer, place) {
    if (layer.visible) return null
    return {
      message: 'Hidden layer detected',
      suggest: 'Delete if unused or keep only if required for component states',
      ...restructure(layer, place, { kind: 'delete' })
    }
  }
}

export const noDeeplyNested: Rule = {
  meta: {
    id: 'no-deeply-nested',
    category: 'structure',
    description: 'Avoid deeply nested layers'
  },
  severity: 'info',
  check(_layer, place, _system, options) {
    const maxDepth = numberOption(options, 'maxDepth', 6)
    // Only the first level past the limit: what is deeper follows from it.
    if ((place?.depth ?? 0) !== maxDepth + 1) return null
    const depth = maxDepth + 1
    return {
      message: `Layer nested ${depth} levels deep (max ${maxDepth})`,
      suggest: 'Flatten structure or extract a component',
      data: { depth, maxDepth }
    }
  }
}

export const noEmptyFrames: Rule = {
  meta: {
    id: 'no-empty-frames',
    category: 'structure',
    description: 'Frames should not be empty unless used as spacers'
  },
  severity: 'info',
  types: ['FRAME'],
  check({ name, width, height, childIds, fills }) {
    if (childIds.length > 0 || Math.min(width, height) <= 1) return null
    if (/spacer/i.test(name)) return null
    if (fills.some((fill) => fill.type === 'SOLID' && fill.visible)) return null
    return {
      message: 'Empty frame with no fill',
      suggest: 'Delete if unused, or add content/fill'
    }
  }
}

export const noGroups: Rule = {
  meta: {
    id: 'no-groups',
    category: 'structure',
    description: 'Use frames instead of groups for better layout control'
  },
  severity: 'info',
  types: ['GROUP'],
  check(layer, place) {
    return {
      message: 'Group should be converted to Frame',
      suggest: 'Groups cannot use auto layout. Convert to Frame for better control.',
      ...restructure(layer, place, { kind: 'convert-to-frame' })
    }
  }
}

/** How names of common components start. */
const COMPONENT_NAME =
  /^(?:avatar|badge|btn|button|card|chip|dialog|dropdown|field|footer|header|icon|input|item|label|list|menu|modal|nav|popover|row|sidebar|tab|tag|text-?field|tooltip)/i

/**
 * Finds frames that copy a local component's element, such as a button pasted from the site the
 * component was made from. The `byName` option adds frames merely named like a component.
 */
export const noDetachedInstances: Rule = {
  meta: {
    id: 'no-detached-instances',
    category: 'components',
    description: 'Copies of a component should be instances, not detached frames'
  },
  severity: 'info',
  // A name alone is a weak sign of a detached copy, so only Strict goes by it.
  presetOptions: { strict: { byName: true } },
  types: ['FRAME'],
  readsComponents: true,
  check(layer, place, system, options) {
    if (layer.componentId || place?.inComponent) return null
    const component = system.components?.copiedBy(layer)
    if (component)
      return {
        message: `Frame "${layer.name}" is a copy of component "${component.name}"`,
        suggest: `Use an instance of "${component.name}"`,
        data: { componentName: component.name },
        suggestions: [
          { kind: 'use-component', componentId: component.id, componentName: component.name }
        ]
      }
    if (!options.byName || layer.layoutMode === 'NONE' || layer.childIds.length === 0) return null
    if (!COMPONENT_NAME.test(layer.name)) return null
    return {
      message: `Frame "${layer.name}" looks like a component but isn't an instance`,
      suggest: 'Use a component instance instead of a detached frame'
    }
  }
}

export const brokenImage: Rule = {
  meta: {
    id: 'broken-image',
    category: 'structure',
    description: 'Images should show a picture, not an empty box'
  },
  severity: 'warning',
  check(layer) {
    // A layer that holds others is drawn as a box, whatever its image was.
    if (!layer.visible || (layer.childIds.length > 0 && !layer.htmlTag)) return null
    if (layer.fills.some(({ type }) => type === 'IMAGE' || type === 'VIDEO')) return null
    if (tagForNode(layer) !== 'img') return null
    const source = imageSourceURL(layer)?.trim()
    // Only a full address or inline data loads without files the document does not have.
    if (source && /^(?:https?|data|blob):/i.test(source)) return null
    return {
      message: source ? `Image source "${source}" does not load` : 'Image has no source',
      suggest:
        'Place a real image, draw the visual in CSS, or recompose the section without it; never leave a placeholder box',
      data: source ? { source } : undefined
    }
  }
}
