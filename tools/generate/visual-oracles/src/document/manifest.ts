import * as v from 'valibot'

const text = v.pipe(v.string(), v.regex(/\S/, 'Expected some text'))
const amount = v.pipe(v.number(), v.finite())

const TargetSchema = v.object({
  page: text,
  node: text,
  figmaNodeId: text,
  kalkaNodeId: v.optional(v.string()),
  scale: v.optional(amount, 1),
  /** How different a color may be before the pixel counts, as ImageMagick writes it. */
  fuzz: v.optional(v.string(), '2%'),
  maximumDifferentPercent: v.optional(amount, 10),
  expectedWidth: v.optional(amount),
  expectedHeight: v.optional(amount),
  minimumPageRoots: v.optional(amount, 1)
})

const ManifestSchema = v.object({
  document: text,
  appURL: text,
  output: v.optional(v.string()),
  targets: v.array(TargetSchema)
})

export type Target = v.InferOutput<typeof TargetSchema>
export type Manifest = v.InferOutput<typeof ManifestSchema>

/** Reads which layers of a document to compare; a refusal names every field that is wrong. */
export function parseManifest(content: string): Manifest {
  const result = v.safeParse(v.pipe(v.string(), v.parseJson(), ManifestSchema), content)
  if (result.success) return result.output
  const problems = result.issues.map(
    (issue) => `  ${v.getDotPath(issue) ?? 'manifest'}: ${issue.message}`
  )
  throw new Error(`The visual oracle manifest is not valid:\n${problems.join('\n')}`)
}
