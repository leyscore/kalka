import * as v from 'valibot'

/**
 * Where opening a `.fig` spends its time, read from a Bun `--cpu-prof` profile. Each sample is
 * charged to the deepest frame of its stack that belongs to a known module, so time spent in
 * the engine's builtins (Map, Array, the garbage collector) counts for the code that asked for
 * it. Only samples taken while a document opens count: their stack holds an `OPEN_MARKERS` frame.
 */
export const STAGES = ['zip', 'zstd', 'kiwi', 'conversion', 'graph', 'other'] as const
export type Stage = (typeof STAGES)[number]

/** First match wins, so a package name is tried before the folders that could contain it. */
const STAGE_SOURCES: ReadonlyArray<readonly [Stage, RegExp]> = [
  ['zip', /\/fflate\//],
  ['zstd', /\/fzstd\//],
  ['kiwi', /\/packages\/kiwi\//],
  ['graph', /\/packages\/scene-graph\//],
  ['conversion', /\/packages\/(fig|core)\//],
  ['conversion', /\/crates\//]
]

/** Frames a document open runs under, in the worker and the packages it calls. */
const OPEN_MARKERS = new Set(['createFigDocumentSession', 'loadPage'])

const CallFrameSchema = v.object({ functionName: v.string(), url: v.string() })
const ProfileNodeSchema = v.object({
  id: v.number(),
  callFrame: CallFrameSchema,
  children: v.optional(v.array(v.number()))
})
export const CpuProfileSchema = v.object({
  nodes: v.array(ProfileNodeSchema),
  samples: v.array(v.number()),
  timeDeltas: v.array(v.number())
})
export type CpuProfile = v.InferOutput<typeof CpuProfileSchema>
type CallFrame = v.InferOutput<typeof CallFrameSchema>

export function stageOf(url: string): Stage | null {
  for (const [stage, source] of STAGE_SOURCES) if (source.test(url)) return stage
  return null
}

/** Milliseconds per stage and the busiest source files, for the samples taken while opening. */
export interface StageBreakdown {
  totalMs: number
  stages: Record<Stage, number>
  /** `stage file` → milliseconds, the heaviest first, at most `topFiles` of them. */
  files: Array<{ stage: Stage; file: string; ms: number }>
}

/** A file's path from its package or dependency folder on, which reads the same on any machine. */
function shortFile(url: string): string {
  const match =
    /\/(packages\/[^/]+\/.*|crates\/.*|node_modules\/(?:\.bun\/[^/]+\/node_modules\/)?(.*))$/.exec(
      url
    )
  return match?.[2] ?? match?.[1] ?? url
}

export function attributeProfile(profile: CpuProfile, topFiles = 12): StageBreakdown {
  const frames = new Map<number, CallFrame>()
  const parents = new Map<number, number>()
  for (const node of profile.nodes) {
    frames.set(node.id, node.callFrame)
    for (const child of node.children ?? []) parents.set(child, node.id)
  }
  // Each leaf resolves to the same answer every time it is sampled, so resolve it once.
  const charged = new Map<number, { stage: Stage; file: string } | null>()
  const chargeOf = (leaf: number) => {
    const cached = charged.get(leaf)
    if (cached !== undefined) return cached
    let owner: { stage: Stage; file: string } | null = null
    let open = false
    for (let id: number | undefined = leaf; id !== undefined; id = parents.get(id)) {
      const frame = frames.get(id)
      if (!frame) break
      if (OPEN_MARKERS.has(frame.functionName)) open = true
      const stage: Stage | null = owner ? null : stageOf(frame.url)
      if (stage) owner = { stage, file: shortFile(frame.url) }
    }
    const result = open ? (owner ?? { stage: 'other' as const, file: '(engine)' }) : null
    charged.set(leaf, result)
    return result
  }

  const stages = Object.fromEntries(STAGES.map((stage) => [stage, 0])) as Record<Stage, number>
  const files = new Map<string, { stage: Stage; file: string; ms: number }>()
  let totalMs = 0
  profile.samples.forEach((leaf, index) => {
    const owner = chargeOf(leaf)
    if (!owner) return
    const ms = (profile.timeDeltas[index] ?? 0) / 1000
    totalMs += ms
    stages[owner.stage] += ms
    const key = `${owner.stage} ${owner.file}`
    const entry = files.get(key) ?? { ...owner, ms: 0 }
    entry.ms += ms
    files.set(key, entry)
  })
  return {
    totalMs,
    stages,
    files: [...files.values()].sort((a, b) => b.ms - a.ms).slice(0, topFiles)
  }
}
