import * as v from 'valibot'

import { prepareSlotInsert } from '#core/figma-api/slots'
import { createSVGNodesFromImport, prepareSVGImport, svgImportFonts } from '#core/io/formats/svg'
import { number, text } from '#core/tools/input'
import { nodeSummary } from '#core/tools/layers'
import { defineTool, RUN } from '#core/tools/schema'

const NOTHING_TO_IMPORT = { error: 'No supported SVG elements found in the markup' }

export const importSVG = defineTool({
  name: 'import_svg',
  description:
    'Import raw SVG markup onto the canvas as editable layers: a frame (a group when the SVG ' +
    'has no width, height, or viewBox) with a group per <g>, a vector per shape, and a text ' +
    'layer per <text>, named by their ids, and a mask group around clipped content. Supports ' +
    'common SVG shapes, text with <tspan> styles, inherited presentation attributes, opacity, ' +
    'transforms, gradients, clip paths, and internal <use> references.',
  execution: RUN.editAsync,
  input: v.strictObject({
    svg: text('SVG markup string (e.g. \'<svg viewBox="0 0 24 24"><path d="M..."/></svg>\')'),
    name: v.optional(
      text(
        'Name for the created frame or group (default: the root <svg> id, else "Frame" or "Group")'
      )
    ),
    color: v.optional(text('Default color for currentColor fills/strokes (default: #000000)')),
    parent_id: v.optional(text('Parent node ID')),
    x: v.optional(number('X position')),
    y: v.optional(number('Y position'))
  }),
  async execute(figma, { svg, color, parent_id: parentId, ...root }) {
    if (!svg) return { error: 'svg parameter is required' }
    const drawing = prepareSVGImport(svg, { defaultColor: color })
    if (!drawing) return NOTHING_TO_IMPORT
    // A text layer is measured as it is made, so its font has to be there first.
    await Promise.all(
      svgImportFonts(drawing).map(({ family, style }) => figma.loadFontAsync({ family, style }))
    )
    const parent = parentId ?? figma.currentPage.id
    prepareSlotInsert(figma.graph, parent)
    const layer = createSVGNodesFromImport(figma.graph, parent, drawing, root)
    return layer ? nodeSummary(layer) : NOTHING_TO_IMPORT
  }
})
