import { createDesignJSXRenderer, type DesignJSXRenderer, type TreeNode } from '@kalka/design-jsx'

import { iconify, placeIcon, type IconProvider } from '#core/icons'
import type { IconData } from '#core/icons/types'
import { computeAllLayouts } from '#core/layout'

import { INLINE_SVG, inlineSVG } from './artwork'

/** Runs design JSX somewhere else than here, and gives back the elements it makes. */
export type DesignJSXEvaluator = (jsx: string) => Promise<TreeNode[]>

let installed: DesignJSXEvaluator | undefined

/**
 * Makes every design JSX string run in `evaluate`. The app needs this: its page may not run code
 * from a string, but its sandbox may. Returns a function that undoes it.
 */
export function installDesignJSXEvaluator(evaluate: DesignJSXEvaluator): () => void {
  installed = evaluate
  return () => {
    // Another may have been installed since.
    if (installed === evaluate) installed = undefined
  }
}

function rendererWith(icons: IconProvider): DesignJSXRenderer {
  return createDesignJSXRenderer<IconData>({
    icon: async (name, size) => {
      const found = await icons.icons([name], size)
      const icon = found.get(name)
      return icon?.paths.length ? icon : null
    },
    svg: inlineSVG,
    createArtwork(graph, icon, { parentId, ...placement }) {
      // Only an icon from a set can be found there again, to be swapped or updated.
      const identity = icon.prefix !== INLINE_SVG
      return placeIcon(graph, parentId, icon, { ...placement, identity })
    },
    layout: computeAllLayouts,
    evaluate: async (jsx) => (installed ? installed(jsx) : null)
  })
}

const byIcons = new WeakMap<IconProvider, DesignJSXRenderer>()

/**
 * Renders design JSX with Kalka's layout and SVG paths. `<Icon>` is looked up in `icons`, so a
 * host that has icons of its own, such as `FigmaAPI`'s, gets them in JSX too.
 */
export function designJSXRenderer(icons: IconProvider = iconify): DesignJSXRenderer {
  const known = byIcons.get(icons)
  if (known) return known
  const renderer = rendererWith(icons)
  byIcons.set(icons, renderer)
  return renderer
}

/** The renderer with Iconify's icons. */
export const { renderJSX, renderTree } = designJSXRenderer()
