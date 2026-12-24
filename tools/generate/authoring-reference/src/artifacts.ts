import path from 'node:path'

import { cliReference } from '#authoring-reference/cli'
import { cssReference } from '#authoring-reference/css'
import { mcpToolReference } from '#authoring-reference/mcp'
import { shortcutReference } from '#authoring-reference/shortcuts'

import { ANTI_SLOP_GUIDE } from '@kalka/core/tools'
import { JSX_REFERENCE } from '@kalka/design-jsx'

const COMMAND = 'bun run generate:authoring-reference'
const SKILL_REFERENCES = 'plugins/kalka/skills/kalka/references'

const generatedFrom = (source: string, text: string) =>
  `<!-- Generated from ${source}. Do not edit; run ${COMMAND}. -->\n\n${text}`

const authoring = generatedFrom('design-jsx reference and renderer metadata', JSX_REFERENCE)
const antiSlop = generatedFrom(
  'packages/core/src/tools/prompts/anti-slop.md',
  `${ANTI_SLOP_GUIDE}\n`
)

/** A page of the documentation. Its front matter has to come first, so it names no source. */
const DOCS = 'packages/docs/reference'

/** The committed references and their text, by path in the repository. */
export const REFERENCES: ReadonlyMap<string, string> = new Map([
  [`${DOCS}/cli.md`, await cliReference()],
  [`${DOCS}/dom-css-mapping.md`, cssReference()],
  [`${DOCS}/keyboard-shortcuts.md`, shortcutReference()],
  [`${DOCS}/mcp-tools.md`, await mcpToolReference()],
  [`${SKILL_REFERENCES}/design-authoring.md`, authoring],
  [`${DOCS}/design-authoring.md`, authoring],
  [`${SKILL_REFERENCES}/anti-slop.md`, antiSlop]
])

export async function writeReferences(root: string): Promise<void> {
  await Promise.all([...REFERENCES].map(([file, text]) => Bun.write(path.join(root, file), text)))
}

/** The references that are missing or no longer say what the code does. */
export async function staleReferences(root: string): Promise<string[]> {
  const stale: string[] = []
  for (const [name, text] of REFERENCES) {
    const file = Bun.file(path.join(root, name))
    if (!(await file.exists()) || (await file.text()) !== text) stale.push(name)
  }
  return stale
}

/** What the check prints, or null when every reference is current. */
export function staleMessage(stale: readonly string[]): string | null {
  if (stale.length === 0) return null
  return ['Stale authoring references:', ...stale, `Run ${COMMAND}.`].join('\n')
}
