import * as v from 'valibot'

import { number, text } from '#core/tools/input'
import { messageOf } from '#core/tools/layers'
import { RUN, defineTool } from '#core/tools/schema'
import { queryByXPath } from '#core/xpath'

export const queryNodes = defineTool({
  name: 'query_nodes',
  description: `Query nodes using XPath selectors. Returns id, name, and type, plus text for TEXT nodes. Node types are element names (FRAME, TEXT, RECTANGLE, ELLIPSE, etc.). Attributes: id, name, width, height, x, y, visible, opacity, cornerRadius, fontSize, fontFamily, fontWeight, layoutMode, itemSpacing, paddingTop/Right/Bottom/Left, strokeWeight, rotation, locked, blendMode, text, lineHeight, letterSpacing.

Examples:
//FRAME — all frames
//FRAME[@width < 300] — frames narrower than 300px
//COMPONENT[starts-with(@name, 'Button')] — components starting with "Button"
//SECTION/FRAME — direct frame children of sections
//SECTION//TEXT — all text nodes inside sections
//*[@cornerRadius > 0] — any node with corner radius
//TEXT[contains(@text, 'Hello')] — text nodes containing "Hello"
//*[@id='1:2']//TEXT[not(ancestor-or-self::*[@visible='false'])] — visible text inside a frame, in layer order`,
  execution: RUN.readAsync,
  exposure: { webmcp: false },
  input: v.strictObject({
    selector: text('XPath selector'),
    page: v.optional(text('Page name (default: current page)')),
    limit: v.optional(number('Max results (default: 1000)'))
  }),
  async execute(figma, { selector, page = figma.currentPage.name, limit }) {
    try {
      const found = await queryByXPath(figma.graph, selector, { page, limit })
      const nodes = found.map(({ id, name, type, text: characters }) => ({
        id,
        name,
        type,
        ...(type === 'TEXT' && { text: characters })
      }))
      return { count: nodes.length, nodes }
    } catch (error) {
      return { error: `XPath error: ${messageOf(error)}` }
    }
  }
})
