import * as v from 'valibot'

import { number, text } from '#core/tools/input'
import { messageOf } from '#core/tools/layers'
import { RUN, defineTool } from '#core/tools/schema'
import { queryByXPath } from '#core/xpath'

const ATTRIBUTES = [
  'id, name, text, x, y, width, height, rotation',
  'visible, locked, opacity, blendMode, cornerRadius, strokeWeight',
  'fontFamily, fontSize, fontWeight, lineHeight, letterSpacing',
  'layoutMode, itemSpacing, paddingTop, paddingRight, paddingBottom, paddingLeft'
].join(', ')

const EXAMPLES = {
  "//TEXT[contains(@text, 'Sign up')]": 'text layers that say "Sign up"',
  "//INSTANCE[starts-with(@name, 'Icon')]": 'instances named Icon and something',
  '//FRAME[@width < 300]': 'narrow frames',
  '//*[@cornerRadius > 0]': 'anything rounded',
  '//SECTION/FRAME': 'frames right inside a section; //SECTION//FRAME takes those deeper down too',
  "//*[@id='1:2']//TEXT[not(ancestor-or-self::*[@visible='false'])]":
    'the text that shows in one layer, from bottom to top'
}

export const queryNodes = defineTool({
  name: 'query_nodes',
  description: [
    'Find layers with an XPath selector. An element is a layer type in capitals (FRAME, TEXT, RECTANGLE, ELLIPSE, …) and holds the layers inside it. The answer has the id, name and type of each layer, and what a TEXT layer says.',
    `Attributes: ${ATTRIBUTES}.`,
    ...Object.entries(EXAMPLES).map(([selector, finds]) => `${selector} finds ${finds}.`)
  ].join('\n'),
  execution: RUN.readAsync,
  exposure: { webmcp: false },
  input: v.strictObject({
    selector: text('The XPath selector'),
    page: v.optional(text('Name of the page to search (default: the current one)')),
    limit: v.optional(number('How many layers to return (default: 1000)'))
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
