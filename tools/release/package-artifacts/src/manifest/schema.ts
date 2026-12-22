import { readFile } from 'node:fs/promises'

import * as v from 'valibot'

import { parseAs } from '../json.ts'

/** What an entry of `exports` or `imports` points to: a file, fallbacks or conditions. */
export type Target = string | null | Target[] | { [condition: string]: Target }

const targetSchema: v.GenericSchema<Target> = v.lazy(() =>
  v.union([v.string(), v.null(), v.array(targetSchema), v.record(v.string(), targetSchema)])
)

const text = v.pipe(v.string(), v.nonEmpty())

/** Valibot's records accept arrays, which are never what a manifest means. */
function table<Value extends v.GenericSchema>(value: Value) {
  return v.pipe(
    v.unknown(),
    v.check((input) => !Array.isArray(input), 'Expected an object, not an array'),
    v.record(v.string(), value)
  )
}

const entrypoints = {
  main: v.optional(text),
  types: v.optional(text),
  bin: v.optional(v.union([text, table(v.string())])),
  exports: v.optional(targetSchema),
  imports: v.optional(table(targetSchema))
}

const manifestSchema = v.looseObject({
  ...entrypoints,
  name: text,
  version: text,
  private: v.optional(v.boolean()),
  files: v.optional(v.array(text)),
  scripts: v.optional(table(v.string())),
  dependencies: v.optional(table(v.string())),
  devDependencies: v.optional(table(v.string())),
  optionalDependencies: v.optional(table(v.string())),
  peerDependencies: v.optional(table(v.string())),
  publishConfig: v.optional(
    v.looseObject({
      ...entrypoints,
      access: v.optional(v.picklist(['public', 'restricted'])),
      provenance: v.optional(v.boolean()),
      registry: v.optional(text)
    })
  )
})

export type PackageManifest = v.InferOutput<typeof manifestSchema>

/** Reads the text of a `package.json`; `from` says where it was found. */
export function parseManifest(source: string, from: string): PackageManifest {
  return parseAs(manifestSchema, source, { from, expected: 'invalid package manifest' })
}

export async function readManifest(file: string): Promise<PackageManifest> {
  return parseManifest(await readFile(file, 'utf8'), file)
}
