import * as v from 'valibot'

import {
  addProjectRule,
  AGENT_DECISIONS,
  componentNameIn,
  projectMemoryOf,
  projectMemorySections,
  projectPagesFrom,
  PROJECT_KINDS,
  PROJECT_PLAN_LIMITS,
  recordProjectDecision,
  setComponentUsage,
  setProjectBrief,
  setProjectKind,
  setProjectPages,
  type SceneGraph
} from '@kalka/scene-graph'

import { RUN, defineTool } from '#core/tools/schema'

import { DEFAULT_COMMENT_AGENT_NAME } from './comments'

/**
 * The project's memory for agents: the brief, the pages planned, the rules every design here respects, the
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
    "Read what this project's people told Kalka about it: the brief (what it is, who it is for, the problem, the goal), the pages planned with their sections in order, the rules every design here must respect, the latest decisions (what was kept, what was set aside, why), the references, and how each component is meant to be used. Read it before you design in a document you did not start, and respect every rule.",
  execution: RUN.read,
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
    'Write to the project\'s memory what the person told you that should last beyond this conversation: the brief, the pages to draw with their sections, a rule ("never a purple gradient"), a decision they took and why, or how a component is meant to be used. Only what the person said or confirmed; never invent rules. Each rule is one short line.',
  execution: RUN.read,
  exposure: { webmcp: false },
  input: v.strictObject({
    kind: v.optional(v.pipe(v.picklist(PROJECT_KINDS), v.description('What is being made'))),
    brief: v.optional(
      v.strictObject({
        about: v.optional(text('What it is, in a sentence or two')),
        audience: v.optional(text('Who the design is for')),
        problem: v.optional(text('The problem it solves for them')),
        goal: v.optional(text('What it should make them do'))
      })
    ),
    pages: v.optional(
      v.pipe(
        v.array(
          v.strictObject({
            name: v.pipe(
              text('The name of the page, which its artboard takes'),
              v.minLength(1),
              v.maxLength(PROJECT_PLAN_LIMITS.name)
            ),
            sections: v.optional(
              v.pipe(
                v.array(v.pipe(v.string(), v.maxLength(PROJECT_PLAN_LIMITS.name))),
                v.maxLength(PROJECT_PLAN_LIMITS.sections),
                v.description('Its sections from top to bottom, a few words each')
              ),
              []
            )
          })
        ),
        v.maxLength(PROJECT_PLAN_LIMITS.pages),
        v.description(
          'The whole plan of the project, which replaces the one there: include the pages that stay'
        )
      )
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
  execute: (figma, { kind, brief, pages, add_rules, decision, component_usage }) => {
    const graph = figma.graph
    const name = figma.commentAuthorName ?? DEFAULT_COMMENT_AGENT_NAME
    if (kind) setProjectKind(graph, kind)
    if (brief) setProjectBrief(graph, brief)
    if (pages) setProjectPages(graph, projectPagesFrom(pages, projectMemoryOf(graph).pages))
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
      decision_id: recorded?.id,
      pages: pages ? memory.pages.length : undefined,
      rules: memory.rules.length,
      decisions: memory.decisions.length
    }
  }
})
