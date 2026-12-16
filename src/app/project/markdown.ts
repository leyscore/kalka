import { hasBrief, hasComponentUsage, type ProjectMemory } from '@kalka/scene-graph'

/** Decisions an agent is told about: the latest ones, which are the ones that still hold. */
export const AGENT_DECISIONS = 20

export interface ProjectMarkdownOptions {
  /** A component's name by id, for its usage; usages of components no longer there are left out. */
  componentName: (id: string) => string | undefined
  /** How many of the latest decisions to write; all of them when absent. */
  decisions?: number
}

function day(at: number): string {
  return new Date(at).toISOString().slice(0, 10)
}

export interface ProjectMemorySection {
  /** `Brief`, `Rules`, `Decisions`, `References`, `How to use the components`. */
  title: string
  text: string
}

/**
 * The memory as Markdown sections, the same for an agent and for the file a Kalka folder keeps
 * beside its instructions: the brief, the rules, the decisions newest last, the references and
 * how each component is used. Sections with nothing to say are left out.
 */
export function projectMemorySections(
  memory: ProjectMemory,
  options: ProjectMarkdownOptions
): ProjectMemorySection[] {
  const sections: ProjectMemorySection[] = []
  const { brief } = memory
  if (hasBrief(brief)) {
    const lines = [
      brief.audience.trim() && `- Who it is for: ${brief.audience.trim()}`,
      brief.problem.trim() && `- The problem it solves: ${brief.problem.trim()}`,
      brief.goal.trim() && `- What it should make them do: ${brief.goal.trim()}`
    ].filter(Boolean)
    sections.push({ title: 'Brief', text: lines.join('\n') })
  }
  if (memory.rules.length > 0) {
    sections.push({ title: 'Rules', text: memory.rules.map((rule) => `- ${rule.text}`).join('\n') })
  }
  const decisions =
    options.decisions === undefined ? memory.decisions : memory.decisions.slice(-options.decisions)
  if (decisions.length > 0) {
    const entries = decisions.map((decision) => {
      const lines = [`**${day(decision.at)} · ${decision.title}**`, `- Kept: ${decision.chosen}`]
      if (decision.rejected.length > 0) lines.push(`- Set aside: ${decision.rejected.join(', ')}`)
      if (decision.why) lines.push(`- Why: ${decision.why}`)
      return lines.join('\n')
    })
    sections.push({ title: 'Decisions', text: entries.join('\n\n') })
  }
  if (memory.references.length > 0) {
    const lines = memory.references.map((reference) =>
      reference.url ? `- ${reference.title}: ${reference.url}` : `- ${reference.title}`
    )
    sections.push({ title: 'References', text: lines.join('\n') })
  }
  const components = Object.entries(memory.components).flatMap(([id, usage]) => {
    const name = options.componentName(id)
    if (!name || !hasComponentUsage(usage)) return []
    const lines = [`**${name}**`]
    if (usage.when.trim()) lines.push(`- Use it: ${usage.when.trim()}`)
    if (usage.avoid.trim()) lines.push(`- Avoid: ${usage.avoid.trim()}`)
    if (usage.accessibility.trim()) lines.push(`- Accessibility: ${usage.accessibility.trim()}`)
    return [lines.join('\n')]
  })
  if (components.length > 0)
    sections.push({ title: 'How to use the components', text: components.join('\n\n') })
  return sections
}

/** The sections as one Markdown file; empty when the memory says nothing. */
export function projectMemoryMarkdown(
  memory: ProjectMemory,
  options: ProjectMarkdownOptions
): string {
  return projectMemorySections(memory, options)
    .map((section) => `## ${section.title}\n${section.text}`)
    .join('\n\n')
}
