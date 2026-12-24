import { uniq } from 'es-toolkit/array'
import * as v from 'valibot'

import { text } from '#core/tools/input'
import { pageLayers } from '#core/tools/layers'
import { defineTool, RUN } from '#core/tools/schema'

/** Whether a family holds the part of a name a call asks for; every family does when none is. */
const familyFilter = (part = '') => {
  const wanted = part.toLowerCase()
  return (family: string) => family.toLowerCase().includes(wanted)
}

/** Reads the page at once, and is of no use to a page in a browser. */
const LOOKUP = { execution: RUN.read, exposure: { webmcp: false } } as const

export const getFontStatus = defineTool({
  name: 'get_font_status',
  description:
    'Check that the text of the current page shows in the fonts it asks for. For each face: where ' +
    'it was loaded from or what stands in for it, why an installed one failed, and which layers ' +
    'are concerned.',
  ...LOOKUP,
  input: v.strictObject({}),
  execute: (figma) => figma.getFontStatus()
})

export const listFonts = defineTool({
  name: 'list_fonts',
  description: 'List the font families the text of the current page is set in, with their weights.',
  ...LOOKUP,
  input: v.strictObject({ family: v.optional(text('Only families with this in their name')) }),
  execute(figma, { family: part }) {
    const weights = new Map<string, Set<number>>()
    for (const { type, fontFamily, fontWeight } of pageLayers(figma)) {
      if (type !== 'TEXT') continue
      weights.set(fontFamily, (weights.get(fontFamily) ?? new Set<number>()).add(fontWeight))
    }
    const wanted = [...weights.keys()].filter(familyFilter(part)).map((family) => ({
      family,
      weights: [...(weights.get(family) ?? [])].sort((lighter, bolder) => lighter - bolder)
    }))
    return { count: wanted.length, fonts: wanted }
  }
})

export const listAvailableFonts = defineTool({
  name: 'list_available_fonts',
  description:
    'List the font families text can be set in here: those that come with Kalka and, in the ' +
    'desktop app, those installed on the computer. For the ones the page already uses, see ' +
    'list_fonts.',
  execution: RUN.readAsync,
  exposure: { webmcp: false },
  input: v.strictObject({
    family: v.optional(text('Only families with this in their name, in any case'))
  }),
  async execute(figma, { family: part }) {
    const faces = await figma.listAvailableFontsAsync()
    const families = uniq(faces.map(({ fontName }) => fontName.family))
      .filter(familyFilter(part))
      .sort((one, other) => one.localeCompare(other))
    return { count: families.length, fonts: families }
  }
})
