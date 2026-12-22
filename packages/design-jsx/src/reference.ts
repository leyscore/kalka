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

const ELEMENTS = DESIGN_JSX_ELEMENTS.map(({ name }) => name)

/** Controls and their parts are written with a dot, as `Switch.Thumb`. */
const isControlPart = (name: string) => name.includes('.')

/** How to write design JSX: what the assistant is told, and what the installable skill says. */
export const JSX_REFERENCE = [
  authoringGuide.trim(),
  ...AUTHORING_EXAMPLES.flatMap(({ title, jsx }) => [`## ${title}`, `\`\`\`jsx\n${jsx}\n\`\`\``]),
  '## Everything there is',
  'These lists come from the renderer. Another prop is ignored, with a warning.',
  inventory(
    'Elements',
    ELEMENTS.filter((name) => !isControlPart(name))
  ),
  inventory('Controls', ELEMENTS.filter(isControlPart)),
  inventory(
    'Helpers',
    DESIGN_JSX_HELPERS.map((helper) => helper.name)
  ),
  inventory('Properties', DESIGN_JSX_SUPPORTED_PROPERTY_NAMES)
].join('\n\n')
