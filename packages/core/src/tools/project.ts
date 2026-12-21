import * as v from 'valibot'

import {
  addProjectRule,
  AGENT_DECISIONS,
  componentNameIn,
  projectMemoryOf,
  projectMemorySections,
  recordProjectDecision,
  setComponentUsage,
  setProjectBrief,
  type SceneGraph
} from '@kalka/scene-graph'

import { DEFAULT_COMMENT_AGENT_NAME } from './comments'
import { defineTool } from './schema'

/**
 * The project's memory for agents: the brief, the rules every design here respects, the
 * decisions taken so far, the references, and how each component is meant to be used. People
 * keep it in the Project panel; agents read it before they design and write to it when the
 * person tells them something that should last. It is a note about the project, outside the
 * design's undo history.
 */

const text = (description: string) =>
  v.pipe(v.string(), v.maxLength(2000), v.description(description))

/** The memory as Markdown, as agents read it; empty when nobody wrote any. */
export function projectMemoryText(graph: SceneGraph): string {
  return projectMemorySections(projectMemoryOf(graph), {
    componentName: componentNameIn(graph),
    decisions: AGENT_DECISIONS
  })
    .map((section) => `## ${section.title}\n${section.text}`)
    .join('\n\n')
}

export const getProjectMemory = defineTool({
  name: 'get_project_memory',
  description:
    "Read what this project's people told Kalka about it: the brief (who it is for, the problem, the goal), the rules every design here must respect, the latest decisions (what was kept, what was set aside, why), the references, and how each component is meant to be used. Read it before you design in a document you did not start, and respect every rule.",
  execution: { kind: 'sync', mutation: 'none' },
  exposure: { webmcp: false },
  input: v.strictObject({}),
  execute: (figma) => {
    const memory = projectMemoryText(figma.graph)
    return memory
      ? { memory }
      : { memory, note: 'Nobody has written a brief, rules or decisions for this project yet.' }
  }
})

export const updateProjectMemory = defineTool({
  name: 'update_project_memory',
  description:
    'Write to the project\'s memory what the person told you that should last beyond this conversation: the brief, a rule ("never a purple gradient"), a decision they took and why, or how a component is meant to be used. Only what the person said or confirmed; never invent rules. Each rule is one short line.',
  execution: { kind: 'sync', mutation: 'none' },
  exposure: { webmcp: false },
  input: v.strictObject({
    brief: v.optional(
      v.strictObject({
        audience: v.optional(text('Who the design is for')),
        problem: v.optional(text('The problem it solves for them')),
        goal: v.optional(text('What it should make them do'))
      })
    ),
    add_rules: v.optional(
      v.pipe(v.array(text('One rule, one line')), v.maxLength(20), v.description('Rules to add'))
    ),
    decision: v.optional(
      v.strictObject({
        title: text('What was decided about'),
        chosen: text('What was kept'),
        rejected: v.optional(v.array(text('What was set aside'))),
        why: v.optional(text('Why, in the person’s words')),
        node_ids: v.optional(v.array(v.string()))
      })
    ),
    component_usage: v.optional(
      v.strictObject({
        component_id: v.pipe(v.string(), v.minLength(1)),
        when: v.optional(text('When to use it')),
        avoid: v.optional(text('When not to')),
        accessibility: v.optional(text('What it needs to stay accessible'))
      })
    )
  }),
  execute: (figma, { brief, add_rules, decision, component_usage }) => {
    const graph = figma.graph
    const name = figma.commentAuthorName ?? DEFAULT_COMMENT_AGENT_NAME
    if (brief) setProjectBrief(graph, brief)
    const added = (add_rules ?? []).flatMap((rule) => addProjectRule(graph, rule) ?? [])
    const recorded = decision
      ? recordProjectDecision(graph, {
          title: decision.title,
          chosen: decision.chosen,
          rejected: decision.rejected,
          why: decision.why,
          nodeIds: decision.node_ids,
          source: 'agent',
          by: name
        })
      : null
    if (component_usage) {
      const component = graph.getNode(component_usage.component_id)
      if (component?.type !== 'COMPONENT' && component?.type !== 'COMPONENT_SET')
        return { error: `"${component_usage.component_id}" is not a component.` }
      const { component_id, ...usage } = component_usage
      setComponentUsage(graph, component_id, usage)
    }
    const memory = projectMemoryOf(graph)
    return {
      rules_added: added.map((rule) => rule.text),
      ...(recorded ? { decision_id: recorded.id } : {}),
      rules: memory.rules.length,
      decisions: memory.decisions.length
    }
  }
})
