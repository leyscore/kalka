import type { HandoffSummary } from './summary'

/** The handoff page's words, in the person's language (`collaboration` messages). */
export interface HandoffLabels {
  title: (values: { name: string }) => string
  intro: string
  screens: string
  components: string
  states: string
  allStates: string
  uses: (values: { count: number }) => string
  interactions: string
  goesBack: string
  opens: (values: { url: string }) => string
  goesTo: (values: { screen: string }) => string
  decisions: string
  files: string
  filesIntro: string
  none: string
  /** The version recording the handoff on its branch. */
  commit: (values: { name: string }) => string
}

/** Text a table cell or a list item can hold: no line breaks, no stray pipes. */
function cell(text: string): string {
  return text.replaceAll(/\s+/g, ' ').replaceAll('|', '\\|').trim()
}

/** What following an interaction does, in the page's words. */
function interactionText(
  interaction: HandoffSummary['interactions'][number],
  labels: HandoffLabels
): string {
  const target = interaction.target
  if (target.kind === 'back') return labels.goesBack
  if (target.kind === 'url') return labels.opens({ url: target.url })
  return labels.goesTo({ screen: cell(interaction.targetName ?? target.id) })
}

/**
 * The handoff page: one Markdown file a developer reads first, which links each screen's page.
 * `memory` is the project's brief, rules and decisions, already as Markdown, when it has any.
 */
export function handoffMarkdown(
  documentName: string,
  summary: HandoffSummary,
  labels: HandoffLabels,
  memory: string | null
): string {
  const lines: string[] = [`# ${labels.title({ name: cell(documentName) })}`, '', labels.intro, '']

  lines.push(`## ${labels.screens}`, '')
  if (summary.screens.length === 0) lines.push(labels.none, '')
  for (const screen of summary.screens)
    lines.push(`- [${cell(screen.name)}](${screen.file}) · ${screen.width} × ${screen.height}`)
  if (summary.screens.length > 0) lines.push('')

  lines.push(`## ${labels.components}`, '')
  if (summary.components.length === 0) lines.push(labels.none, '')
  for (const component of summary.components) {
    lines.push(`- **${cell(component.name)}** · ${labels.uses({ count: component.uses })}`)
    if (component.states.length > 0)
      lines.push(`  - ${labels.states} : ${component.states.map(cell).join(' · ')}`)
    const unused = component.allStates.filter((state) => !component.states.includes(state))
    if (unused.length > 0) lines.push(`  - ${labels.allStates} : ${unused.map(cell).join(' · ')}`)
  }
  if (summary.components.length > 0) lines.push('')

  lines.push(`## ${labels.interactions}`, '')
  if (summary.interactions.length === 0) lines.push(labels.none, '')
  for (const interaction of summary.interactions) {
    const does = interactionText(interaction, labels)
    lines.push(`- ${cell(interaction.screen)} › **${cell(interaction.layer)}** : ${does}`)
  }
  if (summary.interactions.length > 0) lines.push('')

  if (memory?.trim()) lines.push(`## ${labels.decisions}`, '', memory.trim(), '')

  lines.push(`## ${labels.files}`, '', labels.filesIntro, '')
  return `${lines.join('\n').trimEnd()}\n`
}
