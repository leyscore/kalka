import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

import * as v from 'valibot'

import { resolveWorkspaceRoot } from '@kalka/package-artifacts-tools'

const Report = v.pipe(
  v.string(),
  v.parseJson(),
  v.object({
    diagnostics: v.array(
      v.object({
        /** Left out when Oxlint could not read the file at all. */
        code: v.optional(v.string()),
        filename: v.optional(v.string()),
        message: v.string()
      })
    )
  })
)

export interface Finding {
  rule: string
  /** The path the file was given in `sources`. */
  file: string
  message: string
}

/**
 * Runs rules of the plugin over files written to a temporary folder. A run costs a process and a
 * plugin load, so callers with many cases should lint them all at once.
 */
export async function lint(rules: string[], sources: Record<string, string>): Promise<Finding[]> {
  const root = await resolveWorkspaceRoot(import.meta.dir)
  const folder = await mkdtemp(join(tmpdir(), 'kalka-oxlint-'))
  try {
    for (const [path, source] of Object.entries(sources)) {
      const target = join(folder, path)
      await mkdir(dirname(target), { recursive: true })
      await writeFile(target, source)
    }
    const config = join(folder, 'config.json')
    await writeFile(
      config,
      JSON.stringify({
        jsPlugins: [join(root, 'tools/checks/lint/src/plugin.ts')],
        categories: { correctness: 'off' },
        rules: Object.fromEntries(rules.map((rule) => [`kalka/${rule}`, setting(rule)]))
      })
    )
    const run = Bun.spawn(
      [join(root, 'node_modules/.bin/oxlint'), '--config', config, '--format=json', '.'],
      { cwd: folder, stdout: 'pipe', stderr: 'pipe' }
    )
    const [output, errors, status] = await Promise.all([
      new Response(run.stdout).text(),
      new Response(run.stderr).text(),
      run.exited
    ])
    const report = v.safeParse(Report, output)
    if (status > 1 || !report.success) throw new Error(`Oxlint failed: ${errors}${output}`)
    return report.output.diagnostics.map(({ code, filename, message }) => {
      const rule = /^kalka\((.+)\)$/.exec(code ?? '')?.[1]
      if (!rule || !filename) throw new Error(`Oxlint could not check ${filename}: ${message}`)
      return { rule, file: filename, message }
    })
  } finally {
    await rm(folder, { recursive: true, force: true })
  }
}

/** The one rule that does nothing without options is given two shared types to look for. */
function setting(rule: string): unknown {
  return rule === 'no-inline-named-types'
    ? ['error', { Vector: 'x:number,y:number', Labeled: 'label:string,value:unknown' }]
    : 'error'
}
