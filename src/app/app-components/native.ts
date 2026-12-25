import * as v from 'valibot'

// What the desktop app does with a project of the person's own: it runs the project's tools in a
// process apart, draws its components in a hidden window and writes in its files
// (`electron/src/handlers/app-components.ts`).

const text = v.string()
const propBase = {
  name: text,
  required: v.boolean(),
  fallback: v.optional(v.union([text, v.number(), v.boolean()]))
}
const ComponentPropSchema = v.variant('kind', [
  v.object({ ...propBase, kind: v.literal('choice'), options: v.array(text) }),
  v.object({ ...propBase, kind: v.picklist(['flag', 'text', 'number', 'other']) })
])
const AppComponentSchema = v.object({
  id: text,
  name: text,
  file: text,
  props: v.array(ComponentPropSchema),
  holdsContent: v.boolean()
})
const AppProjectSchema = v.object({
  name: text,
  framework: v.picklist(['react', 'vue']),
  hasTailwind: v.boolean(),
  colors: v.record(text, text),
  components: v.array(AppComponentSchema)
})
const DrawnSchema = v.object({
  html: text,
  width: v.number(),
  height: v.number(),
  picture: v.optional(text)
})
const WrittenLineSchema = v.object({ file: text, line: v.number(), before: text, after: text })
const WriteAnswerSchema = v.union([
  v.object({ refused: v.picklist(['computed', 'outdated']) }),
  v.object({ id: v.number(), lines: v.array(WrittenLineSchema) })
])

export type ComponentProp = v.InferOutput<typeof ComponentPropSchema>
export type AppComponent = v.InferOutput<typeof AppComponentSchema>
export type AppProject = v.InferOutput<typeof AppProjectSchema>
export type DrawnComponent = v.InferOutput<typeof DrawnSchema>
export type WrittenLine = v.InferOutput<typeof WrittenLineSchema>
export type PropValue = string | number | boolean
export type PropValues = Record<string, PropValue>

export interface Declaration {
  name: string
  value: string
}

/** A change of one element, as the process that knows the project's files takes it. */
export interface SourceChange {
  marks: number[]
  component: string
  classes: string[]
  utilities?: { remove: string[]; near: string[]; add: string[] }
  declarations?: Declaration[]
  rule?: string
  words?: { from: string; to: string }
}

async function ask<T>(
  command: string,
  args: Record<string, unknown>,
  answer: v.GenericSchema<unknown, T>
): Promise<T> {
  const { invoke } = await import('@tauri-apps/api/core')
  return v.parse(answer, await invoke<unknown>(command, args))
}

export const native = {
  open: (folder: string) => ask('open_app_project', { folder }, AppProjectSchema),
  close: (folder: string) => ask('close_app_project', { folder }, v.unknown()),
  list: (folder: string) =>
    ask('list_app_components', { folder }, v.object({ components: v.array(AppComponentSchema) })),
  draw: (folder: string, id: string, props: PropValues, picture = false) =>
    ask('draw_app_component', { folder, id, props, picture }, DrawnSchema),
  write: (folder: string, changes: SourceChange[]) =>
    ask('write_app_components', { folder, changes }, WriteAnswerSchema),
  swap: (folder: string, written: number, to: 'before' | 'after') =>
    ask('swap_app_change', { folder, written, to }, v.object({ done: v.boolean() }))
}

/** Hears of a project's files changing, and of its tools stopping. */
export async function listenToProjects(on: {
  changed: (folder: string) => void
  stopped: (folder: string) => void
}): Promise<void> {
  const { listen } = await import('@tauri-apps/api/event')
  const About = v.object({ folder: text })
  await listen<unknown>('app-project-changed', ({ payload }) =>
    on.changed(v.parse(About, payload).folder)
  )
  await listen<unknown>('app-project-stopped', ({ payload }) =>
    on.stopped(v.parse(About, payload).folder)
  )
}
