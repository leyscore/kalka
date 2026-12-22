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

export const getFontStatus = defineTool({
  name: 'get_font_status',
  description:
    'Report whether fonts used on the current page are faithfully available. Returns requested ' +
    'faces, their loaded source, active substitutions, why an installed face could not be ' +
    'loaded, and affected nodes.',
  execution: RUN.read,
  exposure: { webmcp: false },
  input: v.strictObject({}),
  execute: (figma) => figma.getFontStatus()
})

export const listFonts = defineTool({
  name: 'list_fonts',
  description: 'List fonts used in the current page.',
  execution: RUN.read,
  exposure: { webmcp: false },
  input: v.strictObject({ family: v.optional(text('Filter by family name (substring)')) }),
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
    'List font families the host can render (system fonts on desktop plus any bundled fonts). ' +
    'Use this to discover what fonts are available to set on a text node — distinct from list_fonts ' +
    'which only reports families currently used in the page.',
  execution: RUN.readAsync,
  exposure: { webmcp: false },
  input: v.strictObject({
    family: v.optional(text('Filter by family name (substring, case-insensitive)'))
  }),
  async execute(figma, { family: part }) {
    const faces = await figma.listAvailableFontsAsync()
    const families = uniq(faces.map(({ fontName }) => fontName.family))
      .filter(familyFilter(part))
      .sort((one, other) => one.localeCompare(other))
    return { count: families.length, fonts: families }
  }
})
