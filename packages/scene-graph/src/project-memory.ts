import * as v from 'valibot'

import type { SceneGraph } from './index'
import { randomHex } from './random'

/**
 * What a project's agents know about it: the brief, the rules they must respect, the decisions
 * taken along the way, the references the design follows, and how each component is meant to be
 * used. It lives on the document's root, is saved with the document (a Kalka folder keeps it in
 * `kalka.json`, readable in Git), and is changed outside the undo history, as comments are: a
 * design undo never takes back a rule or a decision.
 */

export const PROJECT_DECISION_SOURCES = [
  'versions',
  'review',
  'compare',
  'agent',
  'person'
] as const
/** What took a decision: keeping a version, a review, a comparison, an agent, or a person by hand. */
export type ProjectDecisionSource = (typeof PROJECT_DECISION_SOURCES)[number]

export const PROJECT_REFERENCE_KINDS = ['site', 'image', 'link'] as const
/** A site imported by its link, an image, or a plain link. */
export type ProjectReferenceKind = (typeof PROJECT_REFERENCE_KINDS)[number]

export interface ProjectBrief {
  /** Who the design is for. */
  audience: string
  /** The problem it solves for them. */
  problem: string
  /** What it should make them do. */
  goal: string
}

export interface ProjectRule {
  id: string
  text: string
  /** Milliseconds since the epoch. */
  at: number
}

export interface ProjectDecision {
  id: string
  /** What was decided about: `Versions of “Home”`. */
  title: string
  /** What was kept. */
  chosen: string
  /** What was set aside, each once. */
  rejected: string[]
  /** Why, when someone said. */
  why?: string
  /** Artboards the entry is about; the first is the one it opens. */
  nodeIds: string[]
  source: ProjectDecisionSource
  /** Who decided: a person's name or an agent's. */
  by: string
  /** Milliseconds since the epoch. */
  at: number
}

export interface ProjectReference {
  id: string
  kind: ProjectReferenceKind
  title: string
  url?: string
  /** An image kept in the document's images, by hash. */
  imageHash?: string
  /** The artboard a site was imported into. */
  nodeId?: string
  at: number
}

/** How a component is meant to be used, written for people and read by agents. */
export interface ComponentUsage {
  when: string
  avoid: string
  accessibility: string
}

export interface ProjectMemory {
  brief: ProjectBrief
  rules: ProjectRule[]
  /** Oldest first, as a journal. */
  decisions: ProjectDecision[]
  references: ProjectReference[]
  /** By component id. */
  components: Record<string, ComponentUsage>
}

/** Bounds that keep the memory small enough to be read with every conversation. */
export const PROJECT_MEMORY_LIMITS = {
  text: 2000,
  rules: 200,
  decisions: 500,
  references: 200
} as const

const text = (max: number = PROJECT_MEMORY_LIMITS.text) =>
  v.pipe(
    v.string(),
    v.transform((value) => value.slice(0, max))
  )
const id = v.pipe(v.string(), v.nonEmpty(), v.maxLength(64))
const time = v.pipe(v.number(), v.finite())

const briefSchema = v.object({
  audience: v.optional(text(), ''),
  problem: v.optional(text(), ''),
  goal: v.optional(text(), '')
})

const ruleSchema = v.object({ id, text: v.pipe(text(), v.nonEmpty()), at: time })

const decisionSchema = v.object({
  id,
  title: text(200),
  chosen: text(400),
  rejected: v.optional(v.array(text(400)), []),
  why: v.optional(text()),
  nodeIds: v.optional(v.array(id), []),
  source: v.optional(v.picklist(PROJECT_DECISION_SOURCES), 'person'),
  by: v.optional(text(80), ''),
  at: time
})

const referenceSchema = v.object({
  id,
  kind: v.picklist(PROJECT_REFERENCE_KINDS),
  title: text(200),
  url: v.optional(text()),
  imageHash: v.optional(id),
  nodeId: v.optional(id),
  at: time
})

const usageSchema = v.object({
  when: v.optional(text(), ''),
  avoid: v.optional(text(), ''),
  accessibility: v.optional(text(), '')
})

/** Keeps the items of a list that read, drops the others, and keeps each id once. */
function lenientList<T extends { id: string }>(schema: v.GenericSchema<unknown, T>, max: number) {
  return v.pipe(
    v.optional(v.array(v.unknown()), []),
    v.transform((items) => {
      const kept: T[] = []
      for (const item of items) {
        const parsed = v.safeParse(schema, item)
        if (parsed.success && !kept.some((known) => known.id === parsed.output.id))
          kept.push(parsed.output)
      }
      return kept.slice(-max)
    })
  )
}

/** A stored memory, from a file or a peer: what does not read is dropped, never the whole. */
export const projectMemorySchema: v.GenericSchema<unknown, ProjectMemory> = v.object({
  brief: v.optional(briefSchema, { audience: '', problem: '', goal: '' }),
  rules: lenientList(ruleSchema, PROJECT_MEMORY_LIMITS.rules),
  decisions: lenientList(decisionSchema, PROJECT_MEMORY_LIMITS.decisions),
  references: lenientList(referenceSchema, PROJECT_MEMORY_LIMITS.references),
  components: v.pipe(
    v.optional(v.record(v.string(), v.unknown()), {}),
    v.transform((entries) => {
      const kept: Record<string, ComponentUsage> = {}
      for (const [key, value] of Object.entries(entries)) {
        const parsed = v.safeParse(usageSchema, value)
        if (parsed.success) kept[key] = parsed.output
      }
      return kept
    })
  )
})

export function emptyProjectMemory(): ProjectMemory {
  return {
    brief: { audience: '', problem: '', goal: '' },
    rules: [],
    decisions: [],
    references: [],
    components: {}
  }
}

/** The document's memory, read leniently: a document without one has an empty one. */
export function projectMemoryOf(graph: SceneGraph): ProjectMemory {
  const stored = graph.getNode(graph.rootId)?.projectMemory
  if (!stored) return emptyProjectMemory()
  const parsed = v.safeParse(projectMemorySchema, stored)
  return parsed.success ? parsed.output : emptyProjectMemory()
}

/** Whether a memory says anything at all. */
export function isProjectMemoryEmpty(memory: ProjectMemory): boolean {
  return (
    !hasBrief(memory.brief) &&
    memory.rules.length === 0 &&
    memory.decisions.length === 0 &&
    memory.references.length === 0 &&
    Object.values(memory.components).every((usage) => !hasComponentUsage(usage))
  )
}

export function hasBrief(brief: ProjectBrief): boolean {
  return Boolean(brief.audience.trim() || brief.problem.trim() || brief.goal.trim())
}

export function hasComponentUsage(usage: ComponentUsage | undefined): boolean {
  return Boolean(usage && (usage.when.trim() || usage.avoid.trim() || usage.accessibility.trim()))
}

/** Replaces the memory with a changed copy; an empty memory leaves the root without one. */
export function updateProjectMemory(
  graph: SceneGraph,
  change: (memory: ProjectMemory) => ProjectMemory
): ProjectMemory {
  const next = change(structuredClone(projectMemoryOf(graph)))
  graph.updateNode(graph.rootId, { projectMemory: isProjectMemoryEmpty(next) ? null : next })
  return next
}

function newId(): string {
  return randomHex(8)
}

export function setProjectBrief(graph: SceneGraph, brief: Partial<ProjectBrief>): ProjectBrief {
  return updateProjectMemory(graph, (memory) => ({
    ...memory,
    brief: { ...memory.brief, ...brief }
  })).brief
}

/** Adds a rule of one line; a blank one or one already there adds nothing and returns null. */
export function addProjectRule(
  graph: SceneGraph,
  ruleText: string,
  now = Date.now()
): ProjectRule | null {
  const clean = ruleText.trim().slice(0, PROJECT_MEMORY_LIMITS.text)
  if (!clean) return null
  const memory = projectMemoryOf(graph)
  if (memory.rules.some((rule) => rule.text.toLowerCase() === clean.toLowerCase())) return null
  const rule: ProjectRule = { id: newId(), text: clean, at: now }
  updateProjectMemory(graph, (current) => ({
    ...current,
    rules: [...current.rules, rule].slice(-PROJECT_MEMORY_LIMITS.rules)
  }))
  return rule
}

export function editProjectRule(graph: SceneGraph, ruleId: string, ruleText: string): void {
  const clean = ruleText.trim().slice(0, PROJECT_MEMORY_LIMITS.text)
  updateProjectMemory(graph, (memory) => ({
    ...memory,
    rules: clean
      ? memory.rules.map((rule) => (rule.id === ruleId ? { ...rule, text: clean } : rule))
      : memory.rules.filter((rule) => rule.id !== ruleId)
  }))
}

/** Removes a rule and returns it with its place, so a toast can put it back. */
export function removeProjectRule(
  graph: SceneGraph,
  ruleId: string
): { rule: ProjectRule; index: number } | null {
  const memory = projectMemoryOf(graph)
  const index = memory.rules.findIndex((rule) => rule.id === ruleId)
  const rule = memory.rules[index]
  if (!rule) return null
  updateProjectMemory(graph, (current) => ({
    ...current,
    rules: current.rules.filter((candidate) => candidate.id !== ruleId)
  }))
  return { rule, index }
}

/** Puts a removed rule back where it was. */
export function restoreProjectRule(graph: SceneGraph, rule: ProjectRule, index: number): void {
  updateProjectMemory(graph, (memory) => {
    if (memory.rules.some((known) => known.id === rule.id)) return memory
    const rules = [...memory.rules]
    rules.splice(Math.min(index, rules.length), 0, rule)
    return { ...memory, rules }
  })
}

/** What a feature gives to record a decision; the journal adds the id, the time and the author. */
export interface ProjectDecisionInput {
  title: string
  chosen: string
  rejected?: string[]
  why?: string
  nodeIds?: string[]
  source?: ProjectDecisionSource
  by?: string
}

/** Writes a decision at the end of the journal and returns it. */
export function recordProjectDecision(
  graph: SceneGraph,
  input: ProjectDecisionInput,
  now = Date.now()
): ProjectDecision {
  const parsed = v.parse(decisionSchema, {
    id: newId(),
    title: input.title.trim() || input.chosen.trim(),
    chosen: input.chosen.trim(),
    rejected: [...new Set((input.rejected ?? []).map((item) => item.trim()).filter(Boolean))],
    why: input.why?.trim() || undefined,
    nodeIds: input.nodeIds ?? [],
    source: input.source ?? 'person',
    by: input.by ?? '',
    at: now
  })
  updateProjectMemory(graph, (memory) => ({
    ...memory,
    decisions: [...memory.decisions, parsed].slice(-PROJECT_MEMORY_LIMITS.decisions)
  }))
  return parsed
}

/** Adds or changes why a decision was taken. */
export function explainProjectDecision(graph: SceneGraph, decisionId: string, why: string): void {
  const clean = why.trim().slice(0, PROJECT_MEMORY_LIMITS.text)
  updateProjectMemory(graph, (memory) => ({
    ...memory,
    decisions: memory.decisions.map((decision) =>
      decision.id === decisionId ? { ...decision, why: clean || undefined } : decision
    )
  }))
}

export function removeProjectDecision(
  graph: SceneGraph,
  decisionId: string
): ProjectDecision | null {
  const decision = projectMemoryOf(graph).decisions.find((entry) => entry.id === decisionId)
  if (!decision) return null
  updateProjectMemory(graph, (memory) => ({
    ...memory,
    decisions: memory.decisions.filter((entry) => entry.id !== decisionId)
  }))
  return decision
}

/** Puts a removed decision back in the journal, in time order. */
export function restoreProjectDecision(graph: SceneGraph, decision: ProjectDecision): void {
  updateProjectMemory(graph, (memory) => {
    if (memory.decisions.some((known) => known.id === decision.id)) return memory
    return {
      ...memory,
      decisions: [...memory.decisions, decision].toSorted((a, b) => a.at - b.at)
    }
  })
}

export type ProjectReferenceInput = Omit<ProjectReference, 'id' | 'at'>

/** Adds a reference; a link or an image already there is not added twice and returns the known one. */
export function addProjectReference(
  graph: SceneGraph,
  input: ProjectReferenceInput,
  now = Date.now()
): ProjectReference {
  const known = projectMemoryOf(graph).references.find(
    (reference) =>
      (input.url && reference.url === input.url && reference.kind === input.kind) ||
      (input.imageHash && reference.imageHash === input.imageHash)
  )
  if (known) return known
  const reference = v.parse(referenceSchema, { ...input, id: newId(), at: now })
  updateProjectMemory(graph, (memory) => ({
    ...memory,
    references: [...memory.references, reference].slice(-PROJECT_MEMORY_LIMITS.references)
  }))
  return reference
}

export function removeProjectReference(
  graph: SceneGraph,
  referenceId: string
): { reference: ProjectReference; index: number } | null {
  const memory = projectMemoryOf(graph)
  const index = memory.references.findIndex((reference) => reference.id === referenceId)
  const reference = memory.references[index]
  if (!reference) return null
  updateProjectMemory(graph, (current) => ({
    ...current,
    references: current.references.filter((candidate) => candidate.id !== referenceId)
  }))
  return { reference, index }
}

export function restoreProjectReference(
  graph: SceneGraph,
  reference: ProjectReference,
  index: number
): void {
  updateProjectMemory(graph, (memory) => {
    if (memory.references.some((known) => known.id === reference.id)) return memory
    const references = [...memory.references]
    references.splice(Math.min(index, references.length), 0, reference)
    return { ...memory, references }
  })
}

export function componentUsageOf(graph: SceneGraph, componentId: string): ComponentUsage {
  return (
    projectMemoryOf(graph).components[componentId] ?? { when: '', avoid: '', accessibility: '' }
  )
}

/** Sets how a component is meant to be used; an empty usage removes the entry. */
export function setComponentUsage(
  graph: SceneGraph,
  componentId: string,
  usage: Partial<ComponentUsage>
): void {
  updateProjectMemory(graph, (memory) => {
    const next = { ...componentUsageOf(graph, componentId), ...usage }
    const components = { ...memory.components }
    if (hasComponentUsage(next)) components[componentId] = next
    else delete components[componentId]
    return { ...memory, components }
  })
}
