import authoringGuide from './reference/authoring.md?raw'
import { AUTHORING_EXAMPLES } from './reference/examples'
import {
  DESIGN_JSX_ELEMENTS,
  DESIGN_JSX_HELPERS,
  DESIGN_JSX_SUPPORTED_PROPERTY_NAMES
} from './schema'

export { AUTHORING_EXAMPLES, type AuthoringExample } from './reference/examples'

function inventory(title: string, names: readonly string[]): string {
  return `**${title}:** ${names.map((name) => `\`${name}\``).join(', ')}.`
}

/** How to write design JSX: what the assistant is told, and what the installable skill says. */
export const JSX_REFERENCE = [
  authoringGuide.trim(),
  ...AUTHORING_EXAMPLES.flatMap(({ title, jsx }) => [`## ${title}`, `\`\`\`jsx\n${jsx}\n\`\`\``]),
  '## Supported syntax inventory',
  'Generated from the renderer metadata. This inventory lists accepted names, not arbitrary browser CSS support.',
  inventory(
    'Elements',
    DESIGN_JSX_ELEMENTS.map((element) => element.name)
  ),
  inventory(
    'Helpers',
    DESIGN_JSX_HELPERS.map((helper) => helper.name)
  ),
  inventory('Properties', DESIGN_JSX_SUPPORTED_PROPERTY_NAMES)
].join('\n\n')
